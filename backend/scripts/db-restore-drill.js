const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { Pool } = require('pg');
const { isProductionEnv } = require('../src/utils/env.util');
const { buildPgEnv, computeFileSha256, runBackup } = require('./db-backup');

const DB_NAME_REGEX = /^[a-z][a-z0-9_]{2,62}$/;
const TABLE_NAME_REGEX = /^[a-z0-9_]+$/;
const SYSTEM_DBS = new Set(['postgres', 'template0', 'template1']);

function validateTargetDatabaseName(targetDb, sourceDb) {
    if (typeof targetDb !== 'string' || !DB_NAME_REGEX.test(targetDb)) {
        throw new Error('Nama target database drill tidak valid (wajib lowercase [a-z0-9_], 3-63 karakter).');
    }
    if (SYSTEM_DBS.has(targetDb)) {
        throw new Error(`Database sistem "${targetDb}" dilarang sebagai target restore drill.`);
    }
    if (sourceDb && targetDb === sourceDb) {
        throw new Error('Target restore drill tidak boleh sama dengan database sumber.');
    }
    return targetDb;
}

async function collectDatabaseInventory(client) {
    const { rows: [versionRow] } = await client.query('SELECT version() AS pg_version');
    const { rows: tableRows } = await client.query(
        `SELECT tablename
         FROM pg_tables
         WHERE schemaname = 'public'
         ORDER BY tablename`
    );

    const tables = [];
    const rowCounts = {};
    for (const row of tableRows) {
        if (!TABLE_NAME_REGEX.test(row.tablename)) {
            throw new Error(`Nama tabel tidak valid ditemukan: ${row.tablename}`);
        }
        tables.push(row.tablename);
        const { rows: [cntRow] } = await client.query(
            `SELECT COUNT(*)::bigint AS cnt FROM public."${row.tablename}"`
        );
        rowCounts[row.tablename] = Number(cntRow.cnt);
    }

    let migrations = [];
    if (tables.includes('schema_migrations')) {
        const { rows: migRows } = await client.query(
            'SELECT name, checksum FROM public.schema_migrations ORDER BY name'
        );
        migrations = migRows.map((m) => ({ name: m.name, checksum: m.checksum }));
    }

    const { rows: triggerRows } = await client.query(
        `SELECT c.relname || '.' || t.tgname AS trigger_key
         FROM pg_trigger t
         JOIN pg_class c ON c.oid = t.tgrelid
         JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public'
           AND NOT t.tgisinternal
         ORDER BY c.relname, t.tgname`
    );

    const { rows: indexRows } = await client.query(
        `SELECT tablename || '.' || indexname AS index_key
         FROM pg_indexes
         WHERE schemaname = 'public'
         ORDER BY tablename, indexname`
    );

    return {
        pg_version: versionRow.pg_version,
        table_count: tables.length,
        tables,
        migration_count: migrations.length,
        migrations,
        trigger_count: triggerRows.length,
        triggers: triggerRows.map((r) => r.trigger_key),
        index_count: indexRows.length,
        indexes: indexRows.map((r) => r.index_key),
        row_counts: rowCounts,
    };
}

function compareInventories(source, restored) {
    const assertEqual = (label, a, b) => {
        if (JSON.stringify(a) !== JSON.stringify(b)) {
            throw new Error(`Ketidakcocokan verifikasi restore drill pada ${label}.`);
        }
    };

    assertEqual('tables', source.tables, restored.tables);
    assertEqual('migrations', source.migrations, restored.migrations);
    assertEqual('triggers', source.triggers, restored.triggers);
    assertEqual('indexes', source.indexes, restored.indexes);
    assertEqual('row_counts', source.row_counts, restored.row_counts);
}

function createTargetPool(dbConfig, targetDb) {
    const targetPool = new Pool({
        host: dbConfig.host,
        port: dbConfig.port,
        database: targetDb,
        user: dbConfig.user,
        password: dbConfig.password,
        ssl: dbConfig.ssl,
        max: 2,
        connectionTimeoutMillis: 10000,
    });
    targetPool.on('error', () => {});
    return targetPool;
}

async function runRestoreDrill({
    sourceConfig,
    targetDb = 'ak_bakery_restore_drill',
    outDir = path.resolve(__dirname, '../backups/drill-tmp'),
    keepBackup = false,
    pgDumpBin = process.env.PG_DUMP_BIN || 'pg_dump',
    pgRestoreBin = process.env.PG_RESTORE_BIN || 'pg_restore',
} = {}) {
    if (isProductionEnv(process.env)) {
        throw new Error('Restore drill dilarang dijalankan pada environment production.');
    }

    validateTargetDatabaseName(targetDb, sourceConfig?.database);

    const sourcePool = createTargetPool(sourceConfig, sourceConfig.database);
    const targetPool = createTargetPool(sourceConfig, targetDb);
    let backupResult = null;
    const drillStartedAt = Date.now();

    try {
        const sourceClient = await sourcePool.connect();
        let sourceInventory;
        try {
            sourceInventory = await collectDatabaseInventory(sourceClient);
        } finally {
            sourceClient.release();
        }

        const preTargetClient = await targetPool.connect();
        try {
            const { rows: existingTables } = await preTargetClient.query(
                `SELECT tablename FROM pg_tables WHERE schemaname = 'public'`
            );
            if (existingTables.length > 0) {
                throw new Error(
                    `Target database "${targetDb}" tidak kosong (${existingTables.length} tabel ditemukan). Gunakan database uji kosong.`
                );
            }
        } finally {
            preTargetClient.release();
        }

        backupResult = runBackup({
            dbConfig: sourceConfig,
            outDir,
            prefix: 'drill',
            retentionDays: 1,
            pgDumpBin,
        });

        const verifiedSha256 = computeFileSha256(backupResult.dumpPath);
        if (verifiedSha256 !== backupResult.manifest.sha256) {
            throw new Error('Checksum SHA-256 file dump tidak cocok dengan manifest sebelum restore.');
        }

        const targetConfig = { ...sourceConfig, database: targetDb };
        const restoreStartedAt = Date.now();
        execFileSync(
            pgRestoreBin,
            [
                '--no-owner',
                '--no-privileges',
                '--single-transaction',
                '--exit-on-error',
                '--dbname',
                targetDb,
                backupResult.dumpPath,
            ],
            {
                env: buildPgEnv(targetConfig, process.env),
                encoding: 'utf8',
                stdio: ['ignore', 'pipe', 'pipe'],
            }
        );
        const restoreDurationMs = Math.max(0, Date.now() - restoreStartedAt);

        const postTargetClient = await targetPool.connect();
        let restoredInventory;
        try {
            restoredInventory = await collectDatabaseInventory(postTargetClient);
        } finally {
            postTargetClient.release();
        }

        compareInventories(sourceInventory, restoredInventory);

        return {
            status: 'ok',
            executed_at: new Date().toISOString(),
            pg_version: restoredInventory.pg_version,
            source_database: sourceConfig.database,
            target_database: targetDb,
            backup_duration_ms: backupResult.manifest.duration_ms,
            restore_duration_ms: restoreDurationMs,
            total_duration_ms: Math.max(0, Date.now() - drillStartedAt),
            dump_size_bytes: backupResult.manifest.size_bytes,
            sha256_verified: true,
            verified_tables: restoredInventory.table_count,
            verified_migrations: restoredInventory.migration_count,
            verified_triggers: restoredInventory.trigger_count,
            verified_indexes: restoredInventory.index_count,
            row_counts_matched: true,
        };
    } finally {
        await sourcePool.end();
        await targetPool.end();

        if (!keepBackup && backupResult) {
            if (fs.existsSync(backupResult.dumpPath)) {
                fs.unlinkSync(backupResult.dumpPath);
            }
            if (fs.existsSync(backupResult.manifestPath)) {
                fs.unlinkSync(backupResult.manifestPath);
            }
            if (fs.existsSync(outDir) && fs.readdirSync(outDir).length === 0) {
                fs.rmdirSync(outDir);
            }
        }
    }
}

function parseCliArgs(argv) {
    const isTestDbMode = argv.includes('--test-db');
    const targetArg = argv.find((a) => a.startsWith('--target-db='));
    const keepBackup = argv.includes('--keep-backup');
    return {
        isTestDbMode,
        targetDb: targetArg ? targetArg.slice('--target-db='.length) : 'ak_bakery_restore_drill',
        keepBackup,
    };
}

async function main() {
    const opts = parseCliArgs(process.argv.slice(2));
    if (isProductionEnv(process.env)) {
        throw new Error('Restore drill dilarang dijalankan pada environment production.');
    }

    let sourceConfig;
    if (opts.isTestDbMode) {
        const {
            loadTestEnvFile,
            loadTestDatabaseConfig,
            verifyTestDatabaseConnection,
        } = require('../src/config/testDb.config');
        loadTestEnvFile();
        process.env.AK_TEST_DB_MODE = '1';
        const testDbConfig = loadTestDatabaseConfig(process.env);
        const { pool, validateDatabaseConfig, parseDatabaseConfig } = require('../src/config/db');
        try {
            validateDatabaseConfig();
            await verifyTestDatabaseConnection(pool, testDbConfig);
        } finally {
            await pool.end();
        }
        sourceConfig = parseDatabaseConfig(process.env);
    } else {
        if (process.env.AK_TEST_DB_MODE !== '1') {
            require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
        }
        const { validateDatabaseConfig, parseDatabaseConfig } = require('../src/config/db');
        validateDatabaseConfig();
        sourceConfig = parseDatabaseConfig(process.env);
    }

    const report = await runRestoreDrill({
        sourceConfig,
        targetDb: opts.targetDb,
        keepBackup: opts.keepBackup,
    });
    console.log(JSON.stringify(report, null, 2));
}

if (require.main === module) {
    main().catch((err) => {
        console.error('Restore drill gagal:', err.message);
        process.exitCode = 1;
    });
}

module.exports = {
    validateTargetDatabaseName,
    collectDatabaseInventory,
    compareInventories,
    runRestoreDrill,
};
