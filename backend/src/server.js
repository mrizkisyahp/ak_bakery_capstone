if (process.env.AK_TEST_DB_MODE !== '1') {
  require('dotenv').config();
}

const { validateProductionRuntimeConfig } = require('./config/runtime.config');
const { pool } = require('./config/db');
const { createGracefulShutdown } = require('./utils/gracefulShutdown.util');
const { createLogger, extractSafeErrorCode } = require('./utils/logger.util');

const { runtimeConfig } = validateProductionRuntimeConfig(process.env);
const app = require('./app');
const serverLogger = app.locals.logger || createLogger({ level: runtimeConfig.logLevel });

let server = null;
const shutdown = createGracefulShutdown({
  server: {
    get listening() {
      return Boolean(server && server.listening);
    },
    close: (cb) => {
      if (!server) return cb();
      return server.close(cb);
    },
    closeIdleConnections: () => {
      server?.closeIdleConnections?.();
    },
  },
  onShutdownStart: () => {
    app.setShuttingDown?.(true);
    serverLogger.info('server.shutdown.draining');
  },
  flushPendingTasks: () => app.locals.flushPendingMailTasks?.(),
  closeRateLimitStore: () => app.locals.rateLimitStore?.close?.(),
  closeDatabase: () => pool.end(),
  timeoutMs: runtimeConfig.shutdownTimeoutMs,
  logger: {
    error: (msg, detail) =>
      serverLogger.error('server.shutdown.error', {
        msg: detail ? `${msg} ${detail}` : msg,
      }),
  },
});

async function startServer() {
  await app.init();

  await new Promise((resolve, reject) => {
    const httpServer = app.listen(runtimeConfig.port, runtimeConfig.host, () => {
      server = httpServer;
      server.keepAliveTimeout = 65000;
      server.headersTimeout = 66000;
      serverLogger.info('server.started', {
        host: runtimeConfig.host,
        port: runtimeConfig.port,
      });
      resolve();
    });
    httpServer.on('error', reject);
  });
}

process.on('SIGTERM', () => {
  serverLogger.info('server.shutdown.signal', { signal: 'SIGTERM' });
  shutdown({ signal: 'SIGTERM', exitCode: 0 });
});

process.on('SIGINT', () => {
  serverLogger.info('server.shutdown.signal', { signal: 'SIGINT' });
  shutdown({ signal: 'SIGINT', exitCode: 0 });
});

process.on('unhandledRejection', (err) => {
  const safeCode = extractSafeErrorCode(err);
  serverLogger.error('server.fatal', {
    signal: 'unhandledRejection',
    error_name: err?.name || 'Error',
    ...(safeCode ? { error_code: safeCode } : {}),
  });
  shutdown({ signal: 'unhandledRejection', exitCode: 1 });
});

process.on('uncaughtException', (err) => {
  const safeCode = extractSafeErrorCode(err);
  serverLogger.error('server.fatal', {
    signal: 'uncaughtException',
    error_name: err?.name || 'Error',
    ...(safeCode ? { error_code: safeCode } : {}),
  });
  shutdown({ signal: 'uncaughtException', exitCode: 1 });
});

startServer().catch((err) => {
  const safeCode = extractSafeErrorCode(err);
  serverLogger.error('server.startup_failed', {
    signal: 'startupFailure',
    error_name: err?.name || 'Error',
    ...(safeCode ? { error_code: safeCode } : {}),
  });
  shutdown({ signal: 'startupFailure', exitCode: 1 });
});
