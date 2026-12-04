const http = require('node:http');
const app = require('../../src/app');
const { pool, validateDatabaseConfig } = require('../../src/config/db');

async function assertSafeTestTarget() {
    if (process.env.APP_ENV === 'production') {
        throw new Error('Integration test dilarang berjalan saat production');
    }

    validateDatabaseConfig();

    const { rows: [info] } = await pool.query(
        'SELECT current_database() AS database, current_user AS username'
    );

    if (info.database !== process.env.DB_DATABASE) {
        throw new Error(
            `Target DB tidak cocok: koneksi ke "${info.database}", env "${process.env.DB_DATABASE}".`
        );
    }

    return info;
}

async function startTestServer(targetApp = app) {
    const dbInfo = await assertSafeTestTarget();

    if (typeof targetApp.init === 'function') {
        await targetApp.init();
    }

    const server = http.createServer(targetApp);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;

    async function close() {
        await new Promise((resolve, reject) => {
            server.close((err) => (err ? reject(err) : resolve()));
        });
    }

    return { baseUrl, dbInfo, close };
}

module.exports = { startTestServer, pool };