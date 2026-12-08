const isTestDbMode = process.argv.includes('--test-db');
const {
    loadTestEnvFile,
    loadTestDatabaseConfig,
    verifyTestDatabaseConnection,
} = require('../src/config/testDb.config');

let testDbConfig = null;
if (isTestDbMode) {
    loadTestEnvFile();
    process.env.AK_TEST_DB_MODE = '1';
    testDbConfig = loadTestDatabaseConfig(process.env);
}

const { pool, validateDatabaseConfig } = require('../src/config/db');
const { isProductionEnv } = require('../src/utils/env.util');
const { DEFAULT_DATASET_DIR, importDsRelationalDataset } = require('../src/utils/dsCsvImport.util');

function getFlagValue(prefix) {
    const match = process.argv.find((arg) => arg.startsWith(`${prefix}=`));
    return match ? match.slice(prefix.length + 1) : null;
}

async function main() {
    const dryRun = process.argv.includes('--dry-run');
    const unpublishProducts = process.argv.includes('--unpublish-products');
    const confirmProduction = process.argv.includes('--confirm-production');
    const datasetDir = getFlagValue('--dir') || DEFAULT_DATASET_DIR;
    const actorEmail = getFlagValue('--actor-email');

    try {
        if (isTestDbMode) {
            await verifyTestDatabaseConnection(pool, testDbConfig);
        } else {
            if (isProductionEnv(process.env) && !confirmProduction && !dryRun) {
                throw new Error(
                    'Menulis import ke environment production mewajibkan flag eksplisit --confirm-production (atau gunakan --dry-run terlebih dahulu).'
                );
            }
            validateDatabaseConfig();
        }

        const result = await importDsRelationalDataset({
            pool,
            datasetDir,
            actorEmail,
            dryRun,
            publishProducts: !unpublishProducts,
        });
        console.log(JSON.stringify(result, null, 2));
    } finally {
        await pool.end();
    }
}

main().catch((error) => {
    const code = error.code ? ` (${error.code})` : '';
    console.error(`Import dataset DS gagal${code}:`, error.message);
    process.exitCode = 1;
});
