const { Pool } = require('pg');
if (process.env.AK_TEST_DB_MODE !== '1') {
  require('dotenv').config();
}

const { loadTestDatabaseConfig } = require('./testDb.config');
const { defaultLogger, extractSafeErrorCode } = require('../utils/logger.util');

function parseBoundedPoolInt(raw, fallback, { name, min, max }) {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return fallback;
  }
  const str = String(raw).trim();
  if (!/^\d+$/.test(str)) {
    throw new Error(`${name} harus berupa bilangan bulat ${min}-${max}.`);
  }
  const value = Number.parseInt(str, 10);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${name} harus berada di antara ${min} dan ${max}.`);
  }
  return value;
}

function resolveFallbackPoolerMode(env = {}) {
  const normalized = typeof env.DB_POOLER_MODE === 'string'
    ? env.DB_POOLER_MODE.trim().toLowerCase()
    : '';
  if (normalized === 'direct' || normalized === 'transaction') {
    return normalized;
  }
  const candidate = String(env.DATABASE_URL || env.DB_HOST || '');
  return /-pooler\./i.test(candidate) ? 'transaction' : 'direct';
}

function parsePoolerMode(raw, host = '') {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return /-pooler\./i.test(String(host || '')) ? 'transaction' : 'direct';
  }
  const normalized = String(raw).trim().toLowerCase();
  if (normalized === 'auto') {
    return /-pooler\./i.test(String(host || '')) ? 'transaction' : 'direct';
  }
  if (normalized === 'direct' || normalized === 'transaction') {
    return normalized;
  }
  throw new Error('DB_POOLER_MODE harus bernilai "auto", "direct", atau "transaction".');
}

function parseSslRejectUnauthorized(raw) {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return true;
  }
  const normalized = String(raw).trim().toLowerCase();
  if (normalized === 'true') return true;
  if (normalized === 'false') return false;
  throw new Error('DB_SSL_REJECT_UNAUTHORIZED harus bernilai "true" atau "false".');
}

function parseAppSslOption({ sslRaw, sslParam, rejectUnauthorizedRaw }) {
  const rejectUnauthorized = parseSslRejectUnauthorized(rejectUnauthorizedRaw);

  const normalizedRaw = typeof sslRaw === 'string' ? sslRaw.trim().toLowerCase() : '';
  if (normalizedRaw === 'true') {
    return { rejectUnauthorized };
  }
  if (normalizedRaw === 'false') {
    return false;
  }
  if (normalizedRaw) {
    throw new Error('DB_SSL harus bernilai "true" atau "false".');
  }

  const mode = typeof sslParam === 'string' ? sslParam.trim().toLowerCase() : '';
  if (mode === 'require' || mode === 'verify-ca' || mode === 'verify-full') {
    return { rejectUnauthorized };
  }
  if (mode === 'disable') {
    return false;
  }
  return false;
}

function parseAppDatabaseUrl(rawUrl, env) {
  const trimmed = String(rawUrl || '').trim();
  if (/[\u0000\r\n]/.test(trimmed)) {
    throw new Error('DATABASE_URL tidak boleh mengandung karakter kontrol.');
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Format DATABASE_URL tidak valid.');
  }

  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new Error('DATABASE_URL wajib menggunakan protokol postgres:// atau postgresql://.');
  }
  if (!parsed.hostname) {
    throw new Error('DATABASE_URL wajib mencantumkan hostname.');
  }

  const port = parsed.port
    ? parseBoundedPoolInt(parsed.port, 5432, { name: 'DATABASE_URL port', min: 1, max: 65535 })
    : 5432;

  const database = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
  if (!database || database.includes('/')) {
    throw new Error('DATABASE_URL wajib mencantumkan nama database yang valid.');
  }

  const user = decodeURIComponent(parsed.username || '');
  if (!user) {
    throw new Error('DATABASE_URL wajib mencantumkan username.');
  }
  const password = decodeURIComponent(parsed.password || '');

  const ssl = parseAppSslOption({
    sslRaw: env.DB_SSL,
    sslParam: parsed.searchParams.get('sslmode'),
    rejectUnauthorizedRaw: env.DB_SSL_REJECT_UNAUTHORIZED,
  });

  return {
    source: 'DATABASE_URL',
    host: parsed.hostname.replace(/^\[|\]$/g, ''),
    port,
    database,
    user,
    password,
    ssl,
  };
}

function parseDatabaseConfig(env = process.env) {
  const max = parseBoundedPoolInt(env.DB_POOL_MAX, 10, {
    name: 'DB_POOL_MAX',
    min: 1,
    max: 100,
  });
  const defaultIdleTimeoutMs = env.AK_TEST_DB_MODE === '1' ? 10000 : 30000;
  const idleTimeoutMillis = parseBoundedPoolInt(env.DB_IDLE_TIMEOUT_MS, defaultIdleTimeoutMs, {
    name: 'DB_IDLE_TIMEOUT_MS',
    min: 1000,
    max: 300000,
  });
  const connectionTimeoutMillis = parseBoundedPoolInt(env.DB_CONNECTION_TIMEOUT_MS, 10000, {
    name: 'DB_CONNECTION_TIMEOUT_MS',
    min: 500,
    max: 60000,
  });
  const statementTimeoutMs = parseBoundedPoolInt(env.DB_STATEMENT_TIMEOUT_MS, 15000, {
    name: 'DB_STATEMENT_TIMEOUT_MS',
    min: 1000,
    max: 120000,
  });
  const defaultQueryTimeoutMs = Math.max(20000, statementTimeoutMs + 5000);
  const queryTimeoutMs = parseBoundedPoolInt(env.DB_QUERY_TIMEOUT_MS, defaultQueryTimeoutMs, {
    name: 'DB_QUERY_TIMEOUT_MS',
    min: 1000,
    max: 180000,
  });
  if (queryTimeoutMs < statementTimeoutMs) {
    throw new Error('DB_QUERY_TIMEOUT_MS tidak boleh lebih kecil dari DB_STATEMENT_TIMEOUT_MS.');
  }
  const idleInTransactionTimeoutMs = parseBoundedPoolInt(
    env.DB_IDLE_IN_TRANSACTION_TIMEOUT_MS,
    30000,
    {
      name: 'DB_IDLE_IN_TRANSACTION_TIMEOUT_MS',
      min: 1000,
      max: 300000,
    }
  );

  if (env.AK_TEST_DB_MODE === '1') {
    const testConfig = loadTestDatabaseConfig(env);
    return {
      ...testConfig,
      max,
      idleTimeoutMillis,
      connectionTimeoutMillis,
      statementTimeoutMs,
      queryTimeoutMs,
      idleInTransactionTimeoutMs,
      poolerMode: parsePoolerMode(env.DB_POOLER_MODE, testConfig.host),
      allowExitOnIdle: true,
    };
  }

  if (typeof env.DATABASE_URL === 'string' && env.DATABASE_URL.trim()) {
    const parsedUrl = parseAppDatabaseUrl(env.DATABASE_URL, env);
    return {
      ...parsedUrl,
      max,
      idleTimeoutMillis,
      connectionTimeoutMillis,
      statementTimeoutMs,
      queryTimeoutMs,
      idleInTransactionTimeoutMs,
      poolerMode: parsePoolerMode(env.DB_POOLER_MODE, parsedUrl.host),
    };
  }

  if (env.DB_CONNECTION !== 'pgsql') {
    throw new Error('DB_CONNECTION harus diisi pgsql (atau gunakan DATABASE_URL).');
  }

  for (const name of ['DB_HOST', 'DB_DATABASE', 'DB_USERNAME']) {
    if (!env[name]?.trim()) {
      throw new Error(`${name} belum diisi.`);
    }
  }

  const host = env.DB_HOST.trim().replace(/^\[|\]$/g, '');
  const port = parseBoundedPoolInt(env.DB_PORT, 5432, {
    name: 'DB_PORT',
    min: 1,
    max: 65535,
  });
  const ssl = parseAppSslOption({
    sslRaw: env.DB_SSL,
    sslParam: '',
    rejectUnauthorizedRaw: env.DB_SSL_REJECT_UNAUTHORIZED,
  });

  return {
    source: 'DB_ENV',
    host,
    port,
    database: env.DB_DATABASE.trim(),
    user: env.DB_USERNAME.trim(),
    password: env.DB_PASSWORD ?? '',
    ssl,
    max,
    idleTimeoutMillis,
    connectionTimeoutMillis,
    statementTimeoutMs,
    queryTimeoutMs,
    idleInTransactionTimeoutMs,
    poolerMode: parsePoolerMode(env.DB_POOLER_MODE, host),
  };
}

function validateDatabaseConfig(env = process.env) {
  return parseDatabaseConfig(env);
}

function createDbPool(env = process.env, overrides = {}) {
  let poolOptions;
  if (env.AK_TEST_DB_MODE === '1') {
    poolOptions = parseDatabaseConfig(env);
  } else if (
    (typeof env.DATABASE_URL === 'string' && env.DATABASE_URL.trim()) ||
    env.DB_CONNECTION === 'pgsql'
  ) {
    try {
      poolOptions = parseDatabaseConfig(env);
    } catch {
      poolOptions = {
        host: env.DB_HOST,
        port: Number(env.DB_PORT || 5432),
        database: env.DB_DATABASE,
        user: env.DB_USERNAME,
        password: env.DB_PASSWORD,
        ssl: env.DB_SSL === 'true' ? { rejectUnauthorized: env.DB_SSL_REJECT_UNAUTHORIZED !== 'false' } : false,
        max: 10,
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 10000,
        statementTimeoutMs: 15000,
        queryTimeoutMs: 20000,
        idleInTransactionTimeoutMs: 30000,
        poolerMode: resolveFallbackPoolerMode(env),
      };
    }
  } else {
    poolOptions = {
      host: env.DB_HOST,
      port: Number(env.DB_PORT || 5432),
      database: env.DB_DATABASE,
      user: env.DB_USERNAME,
      password: env.DB_PASSWORD,
      ssl: env.DB_SSL === 'true' ? { rejectUnauthorized: env.DB_SSL_REJECT_UNAUTHORIZED !== 'false' } : false,
      max: 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000,
      statementTimeoutMs: 15000,
      queryTimeoutMs: 20000,
      idleInTransactionTimeoutMs: 30000,
      poolerMode: resolveFallbackPoolerMode(env),
    };
  }

  return new Pool({
    host: poolOptions.host,
    port: poolOptions.port,
    database: poolOptions.database,
    user: poolOptions.user,
    password: poolOptions.password,
    ssl: poolOptions.ssl,
    max: poolOptions.max,
    idleTimeoutMillis: poolOptions.idleTimeoutMillis,
    connectionTimeoutMillis: poolOptions.connectionTimeoutMillis,
    query_timeout: poolOptions.queryTimeoutMs,
    ...(poolOptions.poolerMode !== 'transaction'
      ? {
          statement_timeout: poolOptions.statementTimeoutMs,
          idle_in_transaction_session_timeout: poolOptions.idleInTransactionTimeoutMs,
        }
      : {}),
    ...(poolOptions.allowExitOnIdle ? { allowExitOnIdle: true } : {}),
    ...overrides,
  });
}

const pool = createDbPool(process.env);

pool.on('error', (err) => {
  const safeCode = extractSafeErrorCode(err);
  defaultLogger.error('db.pool_idle_error', {
    error_name: err?.name || 'Error',
    ...(safeCode ? { error_code: safeCode } : {}),
  });
});

module.exports = {
  query: (text, params) => pool.query(text, params),
  pool,
  validateDatabaseConfig,
  parseDatabaseConfig,
  parsePoolerMode,
  createDbPool,
};
