const { getRequestId, getRequestOperationIds } = require('./requestContext.util');

const LOG_LEVELS = Object.freeze({
    debug: 10,
    info: 20,
    warn: 30,
    error: 40,
    silent: 50,
});

const SAFE_LOG_KEYS = new Set([
    'timestamp',
    'level',
    'service',
    'event',
    'msg',
    'requestid',
    'operationid',
    'operationids',
    'method',
    'path',
    'statuscode',
    'durationms',
    'actorrole',
    'actorid',
    'authtype',
    'errorname',
    'errorcode',
    'isoperational',
    'signal',
    'exitcode',
    'host',
    'port',
    'store',
    'aborted',
    'dbstatus',
    'redisstatus',
    'latencyms',
    'status',
    'checks',
    'database',
    'ratelimitstore',
    'namespace',
    'bucket',
    'retryaftersec',
    'action',
    'phase',
]);

const FORBIDDEN_KEY_PATTERN =
    /password|passwd|secret|token|apikey|privatekey|authorization|cookie|credential|publiccode|email|phone|whatsapp|address|fullname|customername|prompt|answer|messages|reviewtext|comment/;

const MAX_LOG_DEPTH = 6;
const MAX_STRING_LENGTH = 500;

function parseLogLevel(raw, fallback = 'info') {
    if (raw === undefined || raw === null || String(raw).trim() === '') {
        return fallback;
    }
    const normalized = String(raw).trim().toLowerCase();
    if (Object.prototype.hasOwnProperty.call(LOG_LEVELS, normalized)) {
        return normalized;
    }
    throw new Error('LOG_LEVEL harus bernilai "debug", "info", "warn", "error", atau "silent".');
}

function resolveDefaultLogLevel(env = process.env) {
    if (env && env.LOG_LEVEL !== undefined && env.LOG_LEVEL !== null && String(env.LOG_LEVEL).trim() !== '') {
        return parseLogLevel(env.LOG_LEVEL);
    }
    if (env && env.AK_TEST_DB_MODE === '1') {
        return 'silent';
    }
    return 'info';
}

function extractSafeErrorCode(err) {
    const code = err?.errorCode || err?.code;
    if (typeof code === 'string' && /^[A-Z0-9_]{1,40}$/.test(code)) {
        return code;
    }
    return null;
}

function scrubSensitiveString(value, maxLength = MAX_STRING_LENGTH) {
    let text = String(value).replace(/[\u0000\r\n]+/g, ' ');
    text = text.replace(
        /(postgres(?:ql)?|rediss?|https?):\/\/[^:\s/@]+:[^@\s/]+@/gi,
        '$1://[REDACTED]:[REDACTED]@'
    );
    text = text.replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]');
    text = text.replace(/\bak_ds_[0-9a-f]{16,}\b/gi, '[REDACTED_TOKEN]');
    text = text.replace(/\bxkeysib-[A-Za-z0-9._-]+\b/gi, '[REDACTED_KEY]');
    text = text.replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[REDACTED_EMAIL]');

    if (text.length > maxLength) {
        return `${text.slice(0, Math.max(0, maxLength - 3))}...`;
    }
    return text;
}

function normalizeLogKey(key) {
    return String(key).toLowerCase().replace(/[-_]/g, '');
}

function isForbiddenLogKey(key) {
    const normalized = normalizeLogKey(key);
    if (SAFE_LOG_KEYS.has(normalized)) {
        return false;
    }
    return FORBIDDEN_KEY_PATTERN.test(normalized);
}

function sanitizeLogValue(value, seen, depth) {
    if (depth > MAX_LOG_DEPTH) {
        return '[TRUNCATED]';
    }
    if (value === null || value === undefined) {
        return null;
    }
    if (value instanceof Date) {
        return Number.isNaN(value.getTime()) ? null : value.toISOString();
    }
    if (value instanceof Error) {
        const safeCode = extractSafeErrorCode(value);
        return {
            name: value.name || 'Error',
            ...(safeCode ? { code: safeCode } : {}),
        };
    }
    if (typeof value === 'string') {
        return scrubSensitiveString(value);
    }
    if (typeof value === 'boolean') {
        return value;
    }
    if (typeof value === 'number') {
        return Number.isFinite(value) ? value : null;
    }
    if (typeof value === 'bigint') {
        return value.toString();
    }
    if (typeof value !== 'object') {
        return null;
    }

    if (seen.has(value)) {
        return '[CIRCULAR]';
    }
    seen.add(value);

    try {
        if (Array.isArray(value)) {
            return value.slice(0, 50).map((item) => sanitizeLogValue(item, seen, depth + 1));
        }

        const out = {};
        for (const [k, v] of Object.entries(value)) {
            if (v === undefined || typeof v === 'function' || typeof v === 'symbol') {
                continue;
            }
            const cleanValue = isForbiddenLogKey(k)
                ? '[REDACTED]'
                : sanitizeLogValue(v, seen, depth + 1);
            Object.defineProperty(out, k, {
                value: cleanValue,
                enumerable: true,
                writable: true,
                configurable: true,
            });
        }
        return out;
    } finally {
        seen.delete(value);
    }
}

function sanitizeLogMeta(meta) {
    if (!meta || typeof meta !== 'object' || Array.isArray(meta)) {
        return {};
    }
    return sanitizeLogValue(meta, new WeakSet(), 0) || {};
}

function createLogger({
    level,
    service = 'ak_bakery_backend',
    writeStdout = (line) => process.stdout.write(line),
    writeStderr = (line) => process.stderr.write(line),
    env = process.env,
} = {}) {
    const resolvedLevel = level !== undefined ? parseLogLevel(level) : resolveDefaultLogLevel(env);
    const threshold = LOG_LEVELS[resolvedLevel];

    function emit(entryLevel, event, meta = {}) {
        const levelWeight = LOG_LEVELS[entryLevel];
        if (!levelWeight || levelWeight < threshold) {
            return null;
        }

        const sanitizedMeta = sanitizeLogMeta(meta);
        const contextRequestId = getRequestId();
        const contextOperationIds = getRequestOperationIds();

        const effectiveRequestId =
            sanitizedMeta.request_id !== undefined ? sanitizedMeta.request_id : contextRequestId;
        const effectiveOperationId =
            sanitizedMeta.operation_id !== undefined
                ? sanitizedMeta.operation_id
                : contextOperationIds[0] || null;
        const effectiveOperationIds =
            sanitizedMeta.operation_ids !== undefined
                ? sanitizedMeta.operation_ids
                : contextOperationIds.length > 1
                  ? contextOperationIds
                  : null;

        const record = {
            timestamp: new Date().toISOString(),
            level: entryLevel,
            service,
            event: scrubSensitiveString(String(event || 'app.log'), 120),
            ...(effectiveRequestId ? { request_id: effectiveRequestId } : {}),
            ...(effectiveOperationId ? { operation_id: effectiveOperationId } : {}),
            ...(effectiveOperationIds ? { operation_ids: effectiveOperationIds } : {}),
            ...sanitizedMeta,
        };

        const line = `${JSON.stringify(record)}\n`;
        if (entryLevel === 'warn' || entryLevel === 'error') {
            writeStderr(line);
        } else {
            writeStdout(line);
        }
        return record;
    }

    return {
        level: resolvedLevel,
        debug: (event, meta) => emit('debug', event, meta),
        info: (event, meta) => emit('info', event, meta),
        warn: (event, meta) => emit('warn', event, meta),
        error: (event, meta) => emit('error', event, meta),
    };
}

const defaultLogger = createLogger();

module.exports = {
    LOG_LEVELS,
    parseLogLevel,
    resolveDefaultLogLevel,
    extractSafeErrorCode,
    scrubSensitiveString,
    sanitizeLogMeta,
    createLogger,
    defaultLogger,
};
