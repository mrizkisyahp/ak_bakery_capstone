const { createHash } = require('node:crypto');
const Redis = require('ioredis');
const AppError = require('../utils/appError');
const { defaultLogger } = require('../utils/logger.util');
const { readBoundedResponseBody } = require('../utils/httpClient.util');

const MAX_UPSTASH_RESPONSE_BYTES = 64 * 1024;

const DUAL_RATE_LIMIT_LUA = `
local ipKey = KEYS[1]
local accKey = KEYS[2]
local maxIp = tonumber(ARGV[1])
local maxAcc = tonumber(ARGV[2])
local windowMs = tonumber(ARGV[3])

local ipCount = tonumber(redis.call('GET', ipKey) or '0')
if ipCount >= maxIp then
  local pttl = redis.call('PTTL', ipKey)
  if pttl == -1 then
    redis.call('PEXPIRE', ipKey, windowMs)
    pttl = windowMs
  elseif pttl < 0 then
    pttl = windowMs
  end
  return {0, 1, pttl}
end

local accCount = tonumber(redis.call('GET', accKey) or '0')
if accCount >= maxAcc then
  local pttl = redis.call('PTTL', accKey)
  if pttl == -1 then
    redis.call('PEXPIRE', accKey, windowMs)
    pttl = windowMs
  elseif pttl < 0 then
    pttl = windowMs
  end
  return {0, 2, pttl}
end

local newIp = redis.call('INCR', ipKey)
if newIp == 1 then
  redis.call('PEXPIRE', ipKey, windowMs)
else
  local pttlIp = redis.call('PTTL', ipKey)
  if pttlIp < 0 then redis.call('PEXPIRE', ipKey, windowMs) end
end

local newAcc = redis.call('INCR', accKey)
if newAcc == 1 then
  redis.call('PEXPIRE', accKey, windowMs)
else
  local pttlAcc = redis.call('PTTL', accKey)
  if pttlAcc < 0 then redis.call('PEXPIRE', accKey, windowMs) end
end

return {1, 0, 0}
`.trim();

function hashRateLimitKey(rawKey) {
    return createHash('sha256').update(String(rawKey), 'utf8').digest('hex');
}

function buildRedisKey(keyPrefix, namespace, bucketType, rawKey) {
    return `${keyPrefix}:${namespace}:${bucketType}:${hashRateLimitKey(rawKey)}`;
}

function parseEvalResult(rawResult, windowMs) {
    if (!Array.isArray(rawResult) || rawResult.length < 3) {
        throw new Error('Respons rate limiter Redis tidak valid.');
    }
    const allowedCode = Number(rawResult[0]);
    const blockedCode = Number(rawResult[1]);
    const pttlRaw = Number(rawResult[2]);

    if (allowedCode === 1) {
        return {
            allowed: true,
            blockedBucket: null,
            retryAfterMs: 0,
        };
    }

    if (allowedCode === 0 && (blockedCode === 1 || blockedCode === 2)) {
        const retryAfterMs =
            Number.isFinite(pttlRaw) && pttlRaw > 0 ? pttlRaw : windowMs;
        return {
            allowed: false,
            blockedBucket: blockedCode === 1 ? 'ip' : 'account',
            retryAfterMs,
        };
    }

    throw new Error('Kode status rate limiter Redis tidak dikenali.');
}

function createMemoryRateLimitStore({ maxEntries = 10000, now = () => Date.now() } = {}) {
    const namespaces = new Map();

    function getBuckets(namespace = 'default') {
        let entry = namespaces.get(namespace);
        if (!entry) {
            entry = {
                ipBuckets: new Map(),
                accountBuckets: new Map(),
            };
            namespaces.set(namespace, entry);
        }
        return entry;
    }

    function pruneIfNeeded(map, currentTime) {
        if (map.size < maxEntries) return;
        for (const [key, entry] of map) {
            if (entry.resetAt <= currentTime) {
                map.delete(key);
            }
        }
        while (map.size >= maxEntries) {
            const oldestKey = map.keys().next().value;
            map.delete(oldestKey);
        }
    }

    function checkBucket(map, key, limit, currentTime) {
        const existing = map.get(key);
        if (!existing || existing.resetAt <= currentTime) {
            return { allowed: true, entry: null, retryAfterMs: 0 };
        }
        if (existing.count >= limit) {
            return {
                allowed: false,
                entry: existing,
                retryAfterMs: Math.max(1, existing.resetAt - currentTime),
            };
        }
        return { allowed: true, entry: existing, retryAfterMs: 0 };
    }

    function recordHit(map, key, existingEntry, currentTime, windowMs) {
        if (existingEntry) {
            existingEntry.count += 1;
            return;
        }
        pruneIfNeeded(map, currentTime);
        map.set(key, { count: 1, resetAt: currentTime + windowMs });
    }

    function consume({
        namespace = 'default',
        ipKey,
        accountKey,
        maxPerIp,
        maxPerKey,
        windowMs,
    }) {
        const currentTime = now();
        const { ipBuckets, accountBuckets } = getBuckets(namespace);

        const ipCheck = checkBucket(ipBuckets, ipKey, maxPerIp, currentTime);
        if (!ipCheck.allowed) {
            return {
                allowed: false,
                blockedBucket: 'ip',
                retryAfterMs: ipCheck.retryAfterMs,
            };
        }

        const accountCheck = checkBucket(accountBuckets, accountKey, maxPerKey, currentTime);
        if (!accountCheck.allowed) {
            return {
                allowed: false,
                blockedBucket: 'account',
                retryAfterMs: accountCheck.retryAfterMs,
            };
        }

        recordHit(ipBuckets, ipKey, ipCheck.entry, currentTime, windowMs);
        recordHit(accountBuckets, accountKey, accountCheck.entry, currentTime, windowMs);
        return {
            allowed: true,
            blockedBucket: null,
            retryAfterMs: 0,
        };
    }

    function clearAccount(namespace = 'default', accountKey) {
        const entry = namespaces.get(namespace);
        if (entry) {
            entry.accountBuckets.delete(accountKey);
        }
    }

    function reset(namespace) {
        if (namespace) {
            const entry = namespaces.get(namespace);
            if (entry) {
                entry.ipBuckets.clear();
                entry.accountBuckets.clear();
            }
            return;
        }
        for (const entry of namespaces.values()) {
            entry.ipBuckets.clear();
            entry.accountBuckets.clear();
        }
    }

    async function ping() {
        return {
            status: 'ok',
            store: 'memory',
            latency_ms: 0,
        };
    }

    async function close() {
        namespaces.clear();
    }

    return {
        type: 'memory',
        consume,
        clearAccount,
        reset,
        ping,
        close,
    };
}

function createThrottledErrorReporter(storeType, onStoreError) {
    let lastLoggedAt = 0;
    return (err) => {
        const name = err?.name || 'Error';
        const safeCode =
            typeof err?.code === 'string' && /^[A-Z0-9_]{1,40}$/.test(err.code)
                ? err.code
                : null;
        if (typeof onStoreError === 'function') {
            onStoreError({ store: storeType, errorName: name, ...(safeCode ? { errorCode: safeCode } : {}) });
            return;
        }
        const nowMs = Date.now();
        if (nowMs - lastLoggedAt >= 30000) {
            lastLoggedAt = nowMs;
            defaultLogger.warn('ratelimit.store_error', {
                store: storeType,
                error_name: name,
                ...(safeCode ? { error_code: safeCode } : {}),
            });
        }
    };
}

function createUpstashRedisRateLimitStore({
    restUrl,
    restToken,
    keyPrefix = 'ak_bakery:rl',
    commandTimeoutMs = 2000,
    failureMode = 'fallback_memory',
    fetchImpl = global.fetch,
    fallbackStore,
    maxEntries = 10000,
    now = () => Date.now(),
    onStoreError,
} = {}) {
    if (!restUrl || !restToken) {
        throw new Error('Konfigurasi Upstash REST URL dan token wajib tersedia.');
    }
    if (typeof fetchImpl !== 'function') {
        throw new Error('fetch API tidak tersedia untuk Upstash Redis rate limiter.');
    }

    const memoryFallback = fallbackStore || createMemoryRateLimitStore({ maxEntries, now });
    const reportError = createThrottledErrorReporter('upstash_rest', onStoreError);

    async function executeCommand(command) {
        const response = await fetchImpl(restUrl, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${restToken}`,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(command),
            redirect: 'error',
            signal: AbortSignal.timeout(commandTimeoutMs),
        });

        if (!response || !response.ok) {
            await response?.body?.cancel?.().catch(() => {});
            throw new Error(`Upstash REST status ${response ? response.status : 'unknown'}`);
        }

        const { json: payload } = await readBoundedResponseBody(response, {
            maxBytes: MAX_UPSTASH_RESPONSE_BYTES,
        });
        if (!payload || typeof payload !== 'object' || payload.error || !('result' in payload)) {
            throw new Error('Respons Upstash REST tidak valid.');
        }

        return payload.result;
    }

    async function consume(params) {
        const {
            namespace = 'default',
            ipKey,
            accountKey,
            maxPerIp,
            maxPerKey,
            windowMs,
        } = params;

        const redisIpKey = buildRedisKey(keyPrefix, namespace, 'ip', ipKey);
        const redisAccKey = buildRedisKey(keyPrefix, namespace, 'acc', accountKey);

        try {
            const result = await executeCommand([
                'EVAL',
                DUAL_RATE_LIMIT_LUA,
                '2',
                redisIpKey,
                redisAccKey,
                String(maxPerIp),
                String(maxPerKey),
                String(windowMs),
            ]);
            return parseEvalResult(result, windowMs);
        } catch (err) {
            reportError(err);
            if (failureMode === 'fail_closed') {
                throw new AppError('Layanan pembatasan permintaan sementara tidak tersedia. Coba lagi nanti.', 503);
            }
            return memoryFallback.consume(params);
        }
    }

    async function clearAccount(namespace = 'default', accountKey) {
        memoryFallback.clearAccount(namespace, accountKey);
        const redisAccKey = buildRedisKey(keyPrefix, namespace, 'acc', accountKey);
        try {
            await executeCommand(['DEL', redisAccKey]);
        } catch (err) {
            reportError(err);
        }
    }

    function reset(namespace) {
        memoryFallback.reset(namespace);
    }

    async function ping() {
        const startedAt = Date.now();
        const result = await executeCommand(['PING']);
        if (String(result).toUpperCase() !== 'PONG' && result !== true) {
            throw new Error('Unexpected Upstash PING response');
        }
        return {
            status: 'ok',
            store: 'upstash_rest',
            latency_ms: Math.max(0, Date.now() - startedAt),
        };
    }

    async function close() {
        await memoryFallback.close();
    }

    return {
        type: 'upstash_rest',
        consume,
        clearAccount,
        reset,
        ping,
        close,
    };
}

function createRedisRateLimitStore({
    redisConfig,
    client: injectedClient,
    fallbackStore,
    maxEntries = 10000,
    now = () => Date.now(),
    onStoreError,
} = {}) {
    if (!injectedClient && (!redisConfig || (!redisConfig.redisUrl && !redisConfig.host))) {
        throw new Error('Konfigurasi koneksi Redis wajib tersedia.');
    }

    const keyPrefix = redisConfig?.keyPrefix || 'ak_bakery:rl';
    const commandTimeoutMs = redisConfig?.commandTimeoutMs || 2000;
    const failureMode = redisConfig?.failureMode || 'fallback_memory';
    const memoryFallback = fallbackStore || createMemoryRateLimitStore({ maxEntries, now });
    const reportError = createThrottledErrorReporter('redis', onStoreError);

    let client = injectedClient;
    if (!client) {
        const baseOptions = {
            lazyConnect: true,
            enableOfflineQueue: false,
            maxRetriesPerRequest: 1,
            connectTimeout: commandTimeoutMs,
            commandTimeout: commandTimeoutMs,
            tls: redisConfig.tls ? {} : undefined,
            retryStrategy: (times) => Math.min(times * 200, 2000),
        };

        client = redisConfig.redisUrl
            ? new Redis(redisConfig.redisUrl, {
                  ...baseOptions,
                  ...(!redisConfig.hasUrlPassword && redisConfig.password
                      ? { password: redisConfig.password }
                      : {}),
              })
            : new Redis({
                  ...baseOptions,
                  host: redisConfig.host,
                  port: redisConfig.port,
                  password: redisConfig.password || undefined,
              });
    }

    if (typeof client.on === 'function') {
        client.on('error', (err) => {
            reportError(err);
        });
    }

    let connectPromise = null;
    async function ensureConnected() {
        if (client.status === 'wait' && typeof client.connect === 'function') {
            if (!connectPromise) {
                connectPromise = client.connect().finally(() => {
                    connectPromise = null;
                });
            }
            await connectPromise;
        }
    }

    async function consume(params) {
        const {
            namespace = 'default',
            ipKey,
            accountKey,
            maxPerIp,
            maxPerKey,
            windowMs,
        } = params;

        const redisIpKey = buildRedisKey(keyPrefix, namespace, 'ip', ipKey);
        const redisAccKey = buildRedisKey(keyPrefix, namespace, 'acc', accountKey);

        try {
            await ensureConnected();
            const result = await client.eval(
                DUAL_RATE_LIMIT_LUA,
                2,
                redisIpKey,
                redisAccKey,
                String(maxPerIp),
                String(maxPerKey),
                String(windowMs)
            );
            return parseEvalResult(result, windowMs);
        } catch (err) {
            reportError(err);
            if (failureMode === 'fail_closed') {
                throw new AppError('Layanan pembatasan permintaan sementara tidak tersedia. Coba lagi nanti.', 503);
            }
            return memoryFallback.consume(params);
        }
    }

    async function clearAccount(namespace = 'default', accountKey) {
        memoryFallback.clearAccount(namespace, accountKey);
        const redisAccKey = buildRedisKey(keyPrefix, namespace, 'acc', accountKey);
        try {
            await ensureConnected();
            await client.del(redisAccKey);
        } catch (err) {
            reportError(err);
        }
    }

    function reset(namespace) {
        memoryFallback.reset(namespace);
    }

    async function ping() {
        const startedAt = Date.now();
        await ensureConnected();
        const result = await client.ping();
        if (String(result).toUpperCase() !== 'PONG' && result !== true) {
            throw new Error('Unexpected Redis PING response');
        }
        return {
            status: 'ok',
            store: 'redis',
            latency_ms: Math.max(0, Date.now() - startedAt),
        };
    }

    async function close() {
        await memoryFallback.close();
        if (!client) return;
        if (client.status === 'end') return;
        if (typeof client.quit === 'function') {
            let timer;
            try {
                await Promise.race([
                    client.quit(),
                    new Promise((_, reject) => {
                        timer = setTimeout(() => reject(new Error('Redis quit timeout')), 1500);
                        timer.unref?.();
                    }),
                ]);
            } catch {
                client.disconnect?.();
            } finally {
                clearTimeout(timer);
            }
        } else {
            client.disconnect?.();
        }
    }

    return {
        type: 'redis',
        consume,
        clearAccount,
        reset,
        ping,
        close,
    };
}

function createRateLimitStore({
    redisConfig,
    fetchImpl,
    redisClient,
    maxEntries = 10000,
    now = () => Date.now(),
    onStoreError,
} = {}) {
    const storeType = redisConfig?.store || 'memory';

    if (storeType === 'upstash_rest') {
        return createUpstashRedisRateLimitStore({
            restUrl: redisConfig.upstashRestUrl,
            restToken: redisConfig.upstashRestToken,
            keyPrefix: redisConfig.keyPrefix,
            commandTimeoutMs: redisConfig.commandTimeoutMs,
            failureMode: redisConfig.failureMode,
            fetchImpl,
            maxEntries,
            now,
            onStoreError,
        });
    }

    if (storeType === 'redis') {
        return createRedisRateLimitStore({
            redisConfig,
            client: redisClient,
            maxEntries,
            now,
            onStoreError,
        });
    }

    return createMemoryRateLimitStore({ maxEntries, now });
}

module.exports = {
    DUAL_RATE_LIMIT_LUA,
    hashRateLimitKey,
    buildRedisKey,
    parseEvalResult,
    createMemoryRateLimitStore,
    createUpstashRedisRateLimitStore,
    createRedisRateLimitStore,
    createRateLimitStore,
};
