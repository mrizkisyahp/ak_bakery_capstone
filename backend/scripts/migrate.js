const isTestDbMode = process.argv.includes('--test-db');
let testDbConfig = null;
const { loadTestEnvFile, loadTestDatabaseConfig, verifyTestDatabaseConnection } = require('../src/config/testDb.config');

if (isTestDbMode) {
    loadTestEnvFile();
    process.env.AK_TEST_DB_MODE = '1';
    testDbConfig = loadTestDatabaseConfig(process.env);
}

const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { parse } = require('pgsql-parser');
const { pool, validateDatabaseConfig } = require('../src/config/db');

async function validateMigrationSql(sql, label) {
    let parsed;

    try {
        parsed = await parse(sql);
    } catch (error) {
        throw new Error(`[${label}] SQL tidak valid. ${error.message}`, {
            cause: error,
        });
    }

    if (parsed.stmts.length === 0) {
        throw new Error(`[${label}] Bagian SQL kosong.`);
    }

    if (parsed.stmts.some(({ stmt }) => stmt.TransactionStmt)) {
        throw new Error(`[${label}] Runner yang mengatur transaksi.`);
    }
}

async function readMigrations() {
    const directory = path.join(__dirname, '../migrations');
    const filenames = await fs.readdir(directory);
    const migrations = new Map();
    const usedNumbers = new Set();

    for (const filename of filenames.sort()) {
        if (!filename.endsWith('.sql') || filename.endsWith('.down.sql')) {
            continue;
        }

        const match = /^(\d{3})_.+\.sql$/.exec(filename);

        if (!match) {
            throw new Error(`[${filename}] Gunakan format 001_nama.sql.`);
        }

        const number = Number(match[1]);

        if (usedNumbers.has(number)) {
            throw new Error(`[${filename}] Nomor ${match[1]} sudah dipakai.`);
        }

        usedNumbers.add(number);

        const content = await fs.readFile(path.join(directory, filename), 'utf8');
        const normalized = content.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');

        const parts = normalized.split(/\n-- migrate:down[ \t]*(?:\n|$)/);

        if (parts.length > 2) {
            throw new Error(`[${filename}] Gunakan satu penanda down saja.`);
        }

        const [sql, downSql] = parts;

        await validateMigrationSql(sql, `${filename} up`);

        if (downSql !== undefined) {
            await validateMigrationSql(downSql, `${filename} down`);
        }

        const checksum = createHash('sha256').update(sql).digest('hex');
        migrations.set(filename, { number, sql, downSql, checksum });
    }

    return migrations;
}

async function readAppliedMigrations(client) {
    try {
        const { rows } = await client.query(
            'SELECT name, checksum FROM public.schema_migrations'
        );

        return rows;
    } catch (error) {
        if (error.code === '42703') {
            throw new Error(
                'Periksa riwayat schema_migrations lama sebelum backfill checksum.',
                { cause: error }
            );
        }

        throw error;
    }
}

async function rollbackLatest(client, appliedNames, migrations) {
    const name = [...appliedNames].sort().at(-1);
    if (!name) return null;

    const { downSql } = migrations.get(name);

    if (downSql === undefined) {
        throw new Error(`[${name}] Bagian -- migrate:down belum ada.`);
    }

    try {
        await client.query(downSql);
        await client.query(
            'DELETE FROM public.schema_migrations WHERE name = $1',
            [name]
        );
    } catch (error) {
        throw new Error(`[${name} down] ${error.message}`, { cause: error });
    }

    return name;
}

function parseTargetMigrationNumber(argv) {
    const rawArg = argv.find((arg) => arg === '--to' || arg.startsWith('--to='));
    if (!rawArg) {
        return null;
    }
    const match = /^--to=(\d{1,3})$/.exec(rawArg);
    if (!match) {
        throw new Error(`Argumen "${rawArg}" tidak valid. Gunakan format --to=NNN.`);
    }
    const num = Number.parseInt(match[1], 10);
    if (!Number.isInteger(num) || num < 0) {
        throw new Error(`Nomor target migration tidak valid: "${rawArg}".`);
    }
    return num;
}

async function migrate() {
    const isDown = process.argv.includes('--down');
    const targetNumber = parseTargetMigrationNumber(process.argv);
    if (isDown && targetNumber !== null) {
        throw new Error('Opsi --down dan --to=NNN tidak boleh digabung.');
    }
    validateDatabaseConfig();
    if (isTestDbMode) {
        await verifyTestDatabaseConnection(pool, testDbConfig);
    }

    const migrations = await readMigrations();
    const newlyApplied = [];
    const client = await pool.connect();
    let rollbackError;

    try {
        await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');

        await client.query("SET LOCAL lock_timeout = '30s'");
        await client.query('SELECT pg_advisory_xact_lock($1)', [982347102]);
        await client.query('SET LOCAL search_path TO public');

        await client.query(`
            CREATE TABLE IF NOT EXISTS public.schema_migrations (
                name TEXT PRIMARY KEY,
                checksum TEXT NOT NULL,
                applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
            )
        `);

        const rows = await readAppliedMigrations(client);
        const appliedNames = new Set();
        let lastAppliedNumber = -1;

        for (const { name, checksum } of rows) {
            const migration = migrations.get(name);

            if (!migration) {
                throw new Error(`[${name}] Sudah diterapkan, tetapi file hilang.`);
            }

            if (migration.checksum !== checksum) {
                throw new Error(`[${name}] Isi file berubah setelah diterapkan.`);
            }

            appliedNames.add(name);
            lastAppliedNumber = Math.max(lastAppliedNumber, migration.number);
        }

        if (isDown) {
            const name = await rollbackLatest(client, appliedNames, migrations);
            await client.query('COMMIT');

            console.log(
                name ? `Rolled back: ${name}` : 'Tidak ada migration untuk di-rollback.'
            );
            return;
        }

        const targetNumberExists =
            targetNumber === null ||
            [...migrations.values()].some(({ number }) => number === targetNumber);
        if (!targetNumberExists) {
            throw new Error(`Target migration --to=${targetNumber} tidak ditemukan.`);
        }

        if (targetNumber !== null && targetNumber < lastAppliedNumber) {
            throw new Error(
                `Target migration --to=${targetNumber} lebih kecil dari migration terakhir yang sudah diterapkan (${lastAppliedNumber}).`
            );
        }

        const pending = [...migrations].filter(
            ([filename, { number }]) =>
                !appliedNames.has(filename) && (targetNumber === null || number <= targetNumber)
        );

        for (const [filename, { number }] of pending) {
            if (number <= lastAppliedNumber) {
                throw new Error(
                    `[${filename}] Nomornya harus lebih besar dari migration terakhir (${lastAppliedNumber}).`
                );
            }
        }

        for (const [filename, { sql, checksum }] of pending) {
            try {
                await client.query(sql);
                await client.query(
                    'INSERT INTO public.schema_migrations (name, checksum) VALUES ($1, $2)',
                    [filename, checksum]
                );

                newlyApplied.push(filename);
            } catch (error) {
                throw new Error(`[${filename}] ${error.message}`, { cause: error });
            }
        }

        await client.query('COMMIT');
    } catch (error) {
        await client.query('ROLLBACK').catch((failure) => {
            rollbackError = failure;
        });

        throw error;
    } finally {
        client.release(rollbackError);
    }

    if (newlyApplied.length === 0) {
        console.log('Tidak ada migration baru');
    }

    for (const filename of newlyApplied) {
        console.log(`Applied: ${filename}`);
    }
}

async function main() {
    try {
        await migrate();
    } finally {
        await pool.end();
    }
}

main().catch((error) => {
    const original = error.cause ?? error;
    const code = original.code ? `(${original.code})` : '';

    console.error('Migration gagal.', error.message, code);

    if (process.env.MIGRATION_DEBUG === '1') {
        if (original.detail) console.error('Detail', original.detail);
        if (original.hint) console.error('Hint', original.hint);
        if (original.position) console.error('Posisi karakter', original.position);
    }

    process.exitCode = 1;
});
