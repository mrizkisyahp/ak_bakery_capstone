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
const { pool, validateDatabaseConfig } = require('../src/config/db');

async function showStatus() {
    validateDatabaseConfig();
    if (isTestDbMode) {
        await verifyTestDatabaseConnection(pool, testDbConfig);
    }

    const directory = path.join(__dirname, '../migrations');
    const files = (await fs.readdir(directory)).filter((file) => /^\d{3}_.+\.sql$/.test(file) && !file.endsWith('.down.sql')).sort();

    const { rows: [database] } = await pool.query(`
        SELECT current_database() AS name,
               to_regclass('public.schema_migrations') IS NOT NULL AS has_tracker
    `);

    console.log('Database', database.name);

    const applied = new Set();

    if (database.has_tracker) {
        const { rows } = await pool.query(
            'SELECT name FROM public.schema_migrations ORDER BY name'
        );

        for (const row of rows) {
            applied.add(row.name);
        }
    }

    const status = files.map((file) => ({
        migration: file,
        status: applied.has(file) ? 'Applied' : 'Pending',
    }));

    for (const name of applied) {
        if (!files.includes(name)) {
            status.push({ migration: name, status: 'File hilang' });
        }
    }

    console.table(status);
}

async function main() {
    try {
        await showStatus();
    } finally {
        await pool.end();
    }
}

main().catch((error) => {
    console.error('Gagal membaca status migration.', error.message);
    process.exitCode = 1;
});
