const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomBytes } = require('node:crypto');
const { execFileSync } = require('node:child_process');

const PREFIX_REGEX = /^[a-z0-9_-]{2,40}$/i;

function sanitizePrefix(raw = 'ak_bakery') {
    const value = String(raw || '').trim();
    if (!PREFIX_REGEX.test(value)) {
        throw new Error('Prefix backup harus 2-40 karakter [a-zA-Z0-9_-].');
    }
    return value;
}

function formatUtcTimestampSlug(date = new Date()) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}_${pad(
        date.getUTCHours()
    )}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}`;
}

function parseRetentionDays(raw, fallback = 14) {
    if (raw === undefined || raw === null || String(raw).trim() === '') {
        return fallback;
    }
    const str = String(raw).trim();
    if (!/^\d+$/.test(str)) {
        throw new Error('retentionDays harus bilangan bulat >= 1.');
    }
    const value = Number.parseInt(str, 10);
    if (!Number.isInteger(value) || value < 1) {
        throw new Error('retentionDays harus bilangan bulat >= 1.');
    }
    return value;
}

function buildPgEnv(dbConfig, baseEnv = process.env) {
    if (!dbConfig || !dbConfig.database || !dbConfig.user) {
        throw new Error('Konfigurasi database tidak lengkap untuk utilitas pg_dump/pg_restore.');
    }

    const rawHost = String(dbConfig.host || '127.0.0.1');
    if (/-pooler\./i.test(rawHost)) {
        throw new Error(
            'pg_dump/pg_restore tidak boleh diarahkan ke host Neon -pooler.; gunakan direct connection host non-pooler.'
        );
    }

    const sslMode = dbConfig.ssl
        ? dbConfig.ssl.rejectUnauthorized
            ? 'verify-full'
            : 'require'
        : 'disable';

    const childEnv = {};
    for (const key of [
        'PATH',
        'Path',
        'SystemRoot',
        'APPDATA',
        'SSL_CERT_FILE',
        'SSL_CERT_DIR',
        'PGSSLROOTCERT',
        'TEMP',
        'TMP',
        'HOME',
        'USERPROFILE',
        'LANG',
        'LC_ALL',
    ]) {
        if (baseEnv[key] !== undefined) {
            childEnv[key] = baseEnv[key];
        }
    }

    childEnv.PGHOST = String(dbConfig.host || '127.0.0.1');
    childEnv.PGPORT = String(dbConfig.port || 5432);
    childEnv.PGDATABASE = String(dbConfig.database);
    childEnv.PGUSER = String(dbConfig.user);
    if (dbConfig.password) {
        childEnv.PGPASSWORD = String(dbConfig.password);
    }
    childEnv.PGSSLMODE = sslMode;
    if (sslMode === 'verify-full') {
        childEnv.PGSSLROOTCERT = baseEnv.PGSSLROOTCERT || 'system';
    }

    return childEnv;
}

function computeFileSha256(filePath) {
    const hash = createHash('sha256');
    const data = fs.readFileSync(filePath);
    hash.update(data);
    return hash.digest('hex');
}

function pruneExpiredBackups({ outDir, prefix, retentionDays = 14, nowMs = Date.now() }) {
    if (!Number.isInteger(retentionDays) || retentionDays < 1) {
        throw new Error('retentionDays harus bilangan bulat >= 1.');
    }
    if (!fs.existsSync(outDir)) {
        return [];
    }
    const cutoffMs = nowMs - retentionDays * 86400 * 1000;
    const deleted = [];
    const safePrefix = `${sanitizePrefix(prefix)}_`;

    for (const entry of fs.readdirSync(outDir)) {
        if (!entry.startsWith(safePrefix) || !entry.endsWith('.dump')) {
            continue;
        }
        const dumpPath = path.join(outDir, entry);
        const stat = fs.statSync(dumpPath);
        if (stat.isFile() && stat.mtimeMs < cutoffMs) {
            fs.unlinkSync(dumpPath);
            deleted.push(entry);
            const manifestPath = `${dumpPath.slice(0, -5)}.manifest.json`;
            if (fs.existsSync(manifestPath)) {
                fs.unlinkSync(manifestPath);
                deleted.push(path.basename(manifestPath));
            }
        }
    }

    return deleted;
}

function runBackup({
    dbConfig,
    outDir = path.resolve(__dirname, '../backups'),
    prefix = 'ak_bakery',
    retentionDays = 14,
    pgDumpBin = process.env.PG_DUMP_BIN || 'pg_dump',
    execFileImpl = execFileSync,
    baseEnv = process.env,
} = {}) {
    const safePrefix = sanitizePrefix(prefix);
    const validatedRetentionDays = parseRetentionDays(retentionDays);
    fs.mkdirSync(outDir, { recursive: true });

    const slug = `${safePrefix}_${formatUtcTimestampSlug()}_${randomBytes(2).toString('hex')}`;
    const dumpPath = path.join(outDir, `${slug}.dump`);
    const manifestPath = path.join(outDir, `${slug}.manifest.json`);
    const pgEnv = buildPgEnv(dbConfig, baseEnv);

    const startedAt = Date.now();
    let manifest;
    try {
        execFileImpl(
            pgDumpBin,
            ['--format=custom', '--no-owner', '--no-privileges', '--file', dumpPath],
            {
                env: pgEnv,
                encoding: 'utf8',
                stdio: ['ignore', 'pipe', 'pipe'],
            }
        );

        const sha256 = computeFileSha256(dumpPath);
        const sizeBytes = fs.statSync(dumpPath).size;
        const durationMs = Math.max(0, Date.now() - startedAt);
        const createdAt = new Date().toISOString();

        manifest = {
            format: 'pg_custom',
            prefix: safePrefix,
            database: dbConfig.database,
            created_at: createdAt,
            duration_ms: durationMs,
            size_bytes: sizeBytes,
            sha256,
        };

        fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    } catch (err) {
        fs.rmSync(dumpPath, { force: true });
        fs.rmSync(manifestPath, { force: true });
        throw err;
    }

    const prunedFiles = pruneExpiredBackups({
        outDir,
        prefix: safePrefix,
        retentionDays: validatedRetentionDays,
    });

    return {
        dumpPath,
        manifestPath,
        manifest,
        prunedFiles,
    };
}

function parseCliArgs(argv) {
    const isTestDbMode = argv.includes('--test-db');
    const outDirArg = argv.find((a) => a.startsWith('--out-dir='));
    const retentionArg = argv.find((a) => a.startsWith('--retention-days='));
    const prefixArg = argv.find((a) => a.startsWith('--prefix='));

    const retentionDays = retentionArg
        ? parseRetentionDays(retentionArg.slice('--retention-days='.length))
        : 14;

    return {
        isTestDbMode,
        outDir: outDirArg
            ? path.resolve(outDirArg.slice('--out-dir='.length))
            : path.resolve(__dirname, '../backups'),
        retentionDays,
        prefix: prefixArg ? prefixArg.slice('--prefix='.length) : 'ak_bakery',
    };
}

async function main() {
    const opts = parseCliArgs(process.argv.slice(2));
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
        const result = runBackup({
            dbConfig: parseDatabaseConfig(process.env),
            outDir: opts.outDir,
            retentionDays: opts.retentionDays,
            prefix: opts.prefix,
        });
        console.log(JSON.stringify({ status: 'ok', ...result.manifest, pruned: result.prunedFiles }));
        return;
    }

    if (process.env.AK_TEST_DB_MODE !== '1') {
        require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
    }
    const { parseDatabaseConfig, validateDatabaseConfig } = require('../src/config/db');
    validateDatabaseConfig();
    const result = runBackup({
        dbConfig: parseDatabaseConfig(process.env),
        outDir: opts.outDir,
        retentionDays: opts.retentionDays,
        prefix: opts.prefix,
    });
    console.log(JSON.stringify({ status: 'ok', ...result.manifest, pruned: result.prunedFiles }));
}

if (require.main === module) {
    main().catch((err) => {
        console.error('Backup DB gagal:', err.message);
        process.exitCode = 1;
    });
}

module.exports = {
    sanitizePrefix,
    parseRetentionDays,
    formatUtcTimestampSlug,
    buildPgEnv,
    computeFileSha256,
    pruneExpiredBackups,
    runBackup,
};
