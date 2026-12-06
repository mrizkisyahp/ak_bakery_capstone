const express = require('express');
const defaultDb = require('../config/db');
const { successResponse } = require('../utils/response');

const SERVICE_NAME = 'ak_bakery_backend';
const SERVICE_VERSION = '1.0.0';

function setNoStoreHeaders(res) {
  res.set('Cache-Control', 'no-store');
  res.set('Pragma', 'no-cache');
}

function withTimeout(promise, timeoutMs) {
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error('Health check timed out');
      err.code = 'HEALTH_CHECK_TIMEOUT';
      reject(err);
    }, timeoutMs);
    timer.unref?.();
  });

  return Promise.race([Promise.resolve(promise), timeoutPromise]).finally(() => {
    clearTimeout(timer);
  });
}

function createApiRouter({
  db = defaultDb,
  rateLimitStore = null,
  redisConfig = null,
  isShuttingDown = () => false,
  healthCheckTimeoutMs = 3000,
} = {}) {
  const router = express.Router();

  router.get('/health', (req, res) => {
    setNoStoreHeaders(res);
    return successResponse(res, 200, 'Backend AK Bakery API is running perfectly!', {
      service: SERVICE_NAME,
      version: SERVICE_VERSION,
      timestamp: new Date().toISOString(),
    });
  });

  router.get('/health/live', (req, res) => {
    setNoStoreHeaders(res);
    return successResponse(res, 200, 'Backend AK Bakery API hidup.', {
      service: SERVICE_NAME,
      version: SERVICE_VERSION,
      status: 'ok',
      uptime_seconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  });

  router.get('/health/ready', async (req, res) => {
    setNoStoreHeaders(res);
    const timestamp = new Date().toISOString();

    if (Boolean(isShuttingDown?.())) {
      return res.status(503).json({
        status: 'error',
        message: 'Backend sedang melakukan shutdown.',
        data: {
          service: SERVICE_NAME,
          version: SERVICE_VERSION,
          status: 'draining',
          checks: {
            database: { status: 'skipped' },
            rate_limit_store: { status: 'skipped' },
          },
          timestamp,
        },
      });
    }

    let dbCheck;
    const dbStartedAt = Date.now();
    try {
      await withTimeout(db.query('SELECT 1 AS ok'), healthCheckTimeoutMs);
      dbCheck = {
        status: 'ok',
        latency_ms: Math.max(0, Date.now() - dbStartedAt),
      };
    } catch {
      dbCheck = {
        status: 'error',
        latency_ms: Math.max(0, Date.now() - dbStartedAt),
      };
    }

    let storeCheck;
    if (!rateLimitStore || typeof rateLimitStore.ping !== 'function') {
      storeCheck = {
        status: 'skipped',
        store: rateLimitStore?.type || 'none',
      };
    } else if (rateLimitStore.type === 'memory') {
      storeCheck = {
        status: 'ok',
        store: 'memory',
        latency_ms: 0,
      };
    } else {
      const storeStartedAt = Date.now();
      const storeTimeoutMs = Math.min(
        healthCheckTimeoutMs,
        redisConfig?.commandTimeoutMs || 2000
      );
      try {
        const pingResult = await withTimeout(rateLimitStore.ping(), storeTimeoutMs);
        storeCheck = {
          status: 'ok',
          store: pingResult?.store || rateLimitStore.type,
          latency_ms:
            typeof pingResult?.latency_ms === 'number'
              ? pingResult.latency_ms
              : Math.max(0, Date.now() - storeStartedAt),
        };
      } catch {
        const isFailClosed = redisConfig?.failureMode === 'fail_closed';
        storeCheck = {
          status: isFailClosed ? 'error' : 'degraded',
          store: rateLimitStore.type,
          latency_ms: Math.max(0, Date.now() - storeStartedAt),
        };
      }
    }

    if (dbCheck.status === 'error' || storeCheck.status === 'error') {
      return res.status(503).json({
        status: 'error',
        message: 'Backend belum siap melayani permintaan.',
        data: {
          service: SERVICE_NAME,
          version: SERVICE_VERSION,
          status: 'not_ready',
          checks: {
            database: dbCheck,
            rate_limit_store: storeCheck,
          },
          timestamp,
        },
      });
    }

    if (storeCheck.status === 'degraded') {
      return successResponse(res, 200, 'Backend siap dengan mode degradasi rate limiter.', {
        service: SERVICE_NAME,
        version: SERVICE_VERSION,
        status: 'degraded',
        checks: {
          database: dbCheck,
          rate_limit_store: storeCheck,
        },
        timestamp,
      });
    }

    return successResponse(res, 200, 'Backend siap melayani permintaan.', {
      service: SERVICE_NAME,
      version: SERVICE_VERSION,
      status: 'ready',
      checks: {
        database: dbCheck,
        rate_limit_store: storeCheck,
      },
      timestamp,
    });
  });

  return router;
}

module.exports = createApiRouter;
