const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const helmet = require('helmet');

const TEST_ENV_DEFAULTS = Object.freeze({
  CORS_ORIGIN: 'http://localhost:3000',
  TRUST_PROXY: '0',
  SESSION_COOKIE_NAME: 'ak_session',
  SESSION_TTL_DAYS: '7',
  COOKIE_SECURE: 'false',
  COOKIE_SAME_SITE: 'lax',
  AUTH_RATE_LIMIT_WINDOW_MS: '60000',
  AUTH_RATE_LIMIT_MAX: '20',
  AUTH_RATE_LIMIT_IP_MAX: '60',
});

function ensureTestAppEnvDefaults() {
  const snapshot = {};
  for (const [key, value] of Object.entries(TEST_ENV_DEFAULTS)) {
    const hadKey = Object.prototype.hasOwnProperty.call(process.env, key);
    snapshot[key] = { hadKey, value: process.env[key] };
    if (!process.env[key]) {
      process.env[key] = value;
    }
  }
  return snapshot;
}

function restoreTestAppEnvSnapshot(snapshot) {
  for (const [key, entry] of Object.entries(snapshot)) {
    if (entry.hadKey) {
      process.env[key] = entry.value;
    } else {
      delete process.env[key];
    }
  }
}

const envSnapshot = ensureTestAppEnvDefaults();

const appModule = require('../../src/app');
const { mountApiDocs } = require('../../src/middlewares/docs.middleware');
const { loadAuthConfig } = require('../../src/config/auth.config');
const { loadMailConfig } = require('../../src/config/mail.config');
const { createRateLimitStore } = require('../../src/services/rateLimitStore.service');
const { buildOpenApiSpec, collectExpressRoutes, countMountedExpressRoutes } = require('../../src/openapi');

function createStubDb() {
  return {
    query: async () => ({ rows: [] }),
    connect: async () => {
      throw new Error('Stub DB connect tidak digunakan dalam unit test docs.');
    },
  };
}

function buildTestAuthConfig(overrides = {}) {
  return loadAuthConfig({
    ...TEST_ENV_DEFAULTS,
    ...overrides,
  });
}

async function startEphemeralServer(appInstance, { initAuth = true } = {}) {
  if (initAuth && typeof appInstance.init === 'function') {
    await appInstance.init();
  }
  const server = http.createServer(appInstance);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address();
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    async close() {
      await new Promise((resolve) => server.close(() => resolve()));
      if (typeof appInstance.shutdown === 'function') {
        await appInstance.shutdown();
      }
    },
  };
}

describe('Dev-only API Docs & OpenAPI JSON Middleware', () => {
  after(async () => {
    restoreTestAppEnvSnapshot(envSnapshot);
    await appModule.shutdown();
  });

  it('menyajikan /api/v1/docs dan /api/v1/openapi.json di mode non-production tanpa memengaruhi CSP global atau jumlah route Express', async () => {
    const expectedSpec = buildOpenApiSpec();
    const expectedPathCount = Object.keys(expectedSpec.paths).length;

    const devApp = appModule.createApp({
      authConfig: buildTestAuthConfig(),
      mailConfig: loadMailConfig({}),
      redisConfig: {
        isProd: false,
        store: 'memory',
        keyPrefix: 'ak_bakery:rl',
        commandTimeoutMs: 2000,
        failureMode: 'fallback_memory',
      },
      rateLimitStore: createRateLimitStore({ redisConfig: { store: 'memory' } }),
      db: createStubDb(),
      enableApiDocs: true,
    });

    assert.equal(collectExpressRoutes().length, countMountedExpressRoutes(devApp));

    const srv = await startEphemeralServer(devApp);
    try {
      const jsonRes = await fetch(`${srv.baseUrl}/api/v1/openapi.json`);
      assert.equal(jsonRes.status, 200);
      assert.match(jsonRes.headers.get('content-type') || '', /application\/json/i);
      assert.equal(jsonRes.headers.get('cache-control'), 'no-store');
      assert.equal(jsonRes.headers.get('x-robots-tag'), 'noindex, nofollow');
      assert.match(jsonRes.headers.get('content-security-policy') || '', /default-src 'none'/);
      const specBody = await jsonRes.json();
      assert.equal(specBody.openapi, '3.0.3');
      assert.equal(Object.keys(specBody.paths).length, expectedPathCount);

      const headJsonRes = await fetch(`${srv.baseUrl}/api/v1/openapi.json`, { method: 'HEAD' });
      assert.equal(headJsonRes.status, 200);
      assert.equal(await headJsonRes.text(), '');

      const extraJsonRes = await fetch(`${srv.baseUrl}/api/v1/openapi.json/extra`);
      assert.equal(extraJsonRes.status, 404);

      const postJsonRes = await fetch(`${srv.baseUrl}/api/v1/openapi.json`, { method: 'POST' });
      assert.equal(postJsonRes.status, 404);

      const docsSlashRes = await fetch(`${srv.baseUrl}/api/v1/docs/`);
      assert.equal(docsSlashRes.status, 200);
      assert.match(docsSlashRes.headers.get('content-type') || '', /text\/html/i);
      assert.equal(docsSlashRes.headers.get('cache-control'), 'no-store');
      assert.equal(docsSlashRes.headers.get('x-robots-tag'), 'noindex, nofollow');
      const docsCsp = docsSlashRes.headers.get('content-security-policy') || '';
      assert.match(docsCsp, /default-src 'self'/);
      assert.match(docsCsp, /frame-ancestors 'none'/);
      const docsHtml = await docsSlashRes.text();
      assert.match(docsHtml, /swagger-ui/i);

      const headDocsSlashRes = await fetch(`${srv.baseUrl}/api/v1/docs/`, { method: 'HEAD' });
      assert.equal(headDocsSlashRes.status, 200);
      assert.equal(await headDocsSlashRes.text(), '');

      const docsManualRedirect = await fetch(`${srv.baseUrl}/api/v1/docs`, { redirect: 'manual' });
      assert.equal(docsManualRedirect.status, 301);
      assert.equal(docsManualRedirect.headers.get('location'), '/api/v1/docs/');
      assert.equal(docsManualRedirect.headers.get('cache-control'), 'no-store');
      assert.equal(docsManualRedirect.headers.get('x-robots-tag'), 'noindex, nofollow');
      assert.match(
        docsManualRedirect.headers.get('content-security-policy') || '',
        /default-src 'none'/
      );

      const headDocsManualRedirect = await fetch(`${srv.baseUrl}/api/v1/docs`, {
        method: 'HEAD',
        redirect: 'manual',
      });
      assert.equal(headDocsManualRedirect.status, 301);
      assert.equal(headDocsManualRedirect.headers.get('location'), '/api/v1/docs/');

      const evilQueryRedirect = await fetch(`${srv.baseUrl}/api/v1/docs?//evil.com`, {
        redirect: 'manual',
      });
      assert.equal(evilQueryRedirect.status, 301);
      assert.equal(evilQueryRedirect.headers.get('location'), '/api/v1/docs/?//evil.com');

      const docsFollowRes = await fetch(`${srv.baseUrl}/api/v1/docs`, { redirect: 'follow' });
      assert.equal(docsFollowRes.status, 200);
      assert.match(docsFollowRes.headers.get('content-type') || '', /text\/html/i);
      assert.match(await docsFollowRes.text(), /swagger-ui/i);

      const initJsRes = await fetch(`${srv.baseUrl}/api/v1/docs/swagger-ui-init.js`);
      assert.equal(initJsRes.status, 200);
      assert.match(await initJsRes.text(), /\/api\/v1\/openapi\.json/);

      const cssRes = await fetch(`${srv.baseUrl}/api/v1/docs/swagger-ui.css`);
      assert.equal(cssRes.status, 200);

      for (const blockedOrMissingPath of [
        '/api/v1/docs/index.html',
        '/api/v1/docs/swagger-initializer.js',
        '/api/v1/docs/package.json',
        '/api/v1/docs/nonexistent-path',
      ]) {
        const res = await fetch(`${srv.baseUrl}${blockedOrMissingPath}`);
        assert.equal(res.status, 404, `Expected 404 for ${blockedOrMissingPath}`);
        assert.match(
          res.headers.get('content-security-policy') || '',
          /default-src 'none'/,
          `Expected strict CSP on 404 for ${blockedOrMissingPath}`
        );
      }

      const postDocsRes = await fetch(`${srv.baseUrl}/api/v1/docs/`, { method: 'POST' });
      assert.equal(postDocsRes.status, 404);
      assert.match(postDocsRes.headers.get('content-security-policy') || '', /default-src 'none'/);

      const rootRes = await fetch(`${srv.baseUrl}/`);
      assert.equal(rootRes.status, 200);
      assert.match(rootRes.headers.get('content-security-policy') || '', /default-src 'none'/);
    } finally {
      await srv.close();
    }
  });

  it('menonaktifkan /api/v1/docs dan /api/v1/openapi.json sepenuhnya saat mode production (APP_ENV atau NODE_ENV)', async () => {
    for (const prodFlag of [{ APP_ENV: 'production' }, { NODE_ENV: 'production' }]) {
      const prodEnv = {
        ...prodFlag,
        CORS_ORIGIN: 'https://akbakery.example.com',
        TRUST_PROXY: '1',
        SESSION_COOKIE_NAME: '__Host-ak_session',
        COOKIE_SECURE: 'true',
      };

      const prodApp = appModule.createApp({
        authConfig: buildTestAuthConfig(prodEnv),
        mailConfig: loadMailConfig({
          ...prodFlag,
          MAIL_PROVIDER: 'brevo',
          BREVO_API_KEY: 'ci-dummy-brevo-key',
          MAIL_FROM_ADDRESS: 'no-reply@example.com',
          FRONTEND_BASE_URL: 'https://akbakery.example.com',
        }),
        redisConfig: {
          isProd: true,
          store: 'memory',
          keyPrefix: 'ak_bakery:rl',
          commandTimeoutMs: 2000,
          failureMode: 'fallback_memory',
        },
        rateLimitStore: createRateLimitStore({ redisConfig: { store: 'memory' } }),
        db: createStubDb(),
        enableApiDocs: true,
      });

      const srv = await startEphemeralServer(prodApp);
      try {
        const docsNoSlash = await fetch(`${srv.baseUrl}/api/v1/docs`, { redirect: 'manual' });
        assert.equal(docsNoSlash.status, 404);

        const docsSlash = await fetch(`${srv.baseUrl}/api/v1/docs/`);
        assert.equal(docsSlash.status, 404);

        const jsonRes = await fetch(`${srv.baseUrl}/api/v1/openapi.json`);
        assert.equal(jsonRes.status, 404);
      } finally {
        await srv.close();
      }
    }
  });

  it('tetap melayani /api/v1/openapi.json (200) dan log peringatan bila swagger-ui-express tidak tersedia', async () => {
    const warnings = [];
    const fallbackApp = express();
    fallbackApp.use(
      helmet({
        contentSecurityPolicy: {
          directives: { defaultSrc: ["'none'"] },
        },
      })
    );
    mountApiDocs(fallbackApp, {
      logger: {
        warn(event, meta) {
          warnings.push({ event, meta });
        },
      },
      loadSwaggerUi: () => {
        const err = new Error("Cannot find module 'swagger-ui-express'");
        err.code = 'MODULE_NOT_FOUND';
        throw err;
      },
    });
    fallbackApp.use((req, res) => {
      res.status(404).json({ status: 'fail', message: 'Not found' });
    });

    const srv = await startEphemeralServer(fallbackApp, { initAuth: false });
    try {
      assert.equal(warnings.length, 1);
      assert.equal(warnings[0].event, 'api_docs.swagger_ui_unavailable');

      const jsonRes = await fetch(`${srv.baseUrl}/api/v1/openapi.json`);
      assert.equal(jsonRes.status, 200);
      const body = await jsonRes.json();
      assert.equal(body.openapi, '3.0.3');

      const docsRes = await fetch(`${srv.baseUrl}/api/v1/docs/`);
      assert.equal(docsRes.status, 404);
    } finally {
      await srv.close();
    }
  });
});
