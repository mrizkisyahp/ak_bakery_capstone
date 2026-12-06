if (process.env.AK_TEST_DB_MODE !== '1') {
  require('dotenv').config();
}

const { validateProductionRuntimeConfig } = require('./config/runtime.config');
const { pool } = require('./config/db');
const { createGracefulShutdown } = require('./utils/gracefulShutdown.util');

const { runtimeConfig } = validateProductionRuntimeConfig(process.env);
const app = require('./app');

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
  flushPendingTasks: () => app.locals.flushPendingMailTasks?.(),
  closeRateLimitStore: () => app.locals.rateLimitStore?.close?.(),
  closeDatabase: () => pool.end(),
  timeoutMs: runtimeConfig.shutdownTimeoutMs,
});

async function startServer() {
  await app.init();

  await new Promise((resolve, reject) => {
    const httpServer = app.listen(runtimeConfig.port, runtimeConfig.host, () => {
      server = httpServer;
      server.keepAliveTimeout = 65000;
      server.headersTimeout = 66000;
      console.log(`Backend AK Bakery berjalan pada ${runtimeConfig.host}:${runtimeConfig.port}`);
      console.log(`Health check siap di /api/v1/health`);
      resolve();
    });
    httpServer.on('error', reject);
  });
}

process.on('SIGTERM', () => {
  console.log('SIGTERM diterima. Memulai graceful shutdown...');
  shutdown({ signal: 'SIGTERM', exitCode: 0 });
});

process.on('SIGINT', () => {
  console.log('SIGINT diterima. Memulai graceful shutdown...');
  shutdown({ signal: 'SIGINT', exitCode: 0 });
});

process.on('unhandledRejection', (err) => {
  console.error('UNHANDLED REJECTION! Memulai shutdown...', err?.name || 'Error', err?.message || '');
  shutdown({ signal: 'unhandledRejection', exitCode: 1 });
});

process.on('uncaughtException', (err) => {
  console.error('UNCAUGHT EXCEPTION! Memulai shutdown...', err?.name || 'Error', err?.message || '');
  shutdown({ signal: 'uncaughtException', exitCode: 1 });
});

startServer().catch((err) => {
  console.error('STARTUP FAILED! Shutting down...', err?.name || 'Error', err?.message || '');
  shutdown({ signal: 'startupFailure', exitCode: 1 });
});
