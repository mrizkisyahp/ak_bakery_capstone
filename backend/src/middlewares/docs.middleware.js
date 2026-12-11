const express = require('express');
const { buildOpenApiSpec } = require('../openapi');

const DOCS_CSP_HEADER = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "form-action 'self'",
].join('; ');

const BLOCKED_DOCS_PATHS = new Set([
  '/index.html',
  '/swagger-initializer.js',
  '/package.json',
]);

function mountApiDocs(
  app,
  { logger, loadSwaggerUi = () => require('swagger-ui-express') } = {}
) {
  const spec = buildOpenApiSpec();
  const specJson = JSON.stringify(spec);

  app.use('/api/v1/openapi.json', (req, res, next) => {
    if ((req.method !== 'GET' && req.method !== 'HEAD') || (req.path !== '/' && req.path !== '')) {
      return next();
    }
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    if (req.method === 'HEAD') {
      return res.status(200).end();
    }
    return res.status(200).send(specJson);
  });

  let swaggerUi;
  try {
    swaggerUi = loadSwaggerUi();
  } catch (err) {
    logger?.warn?.('api_docs.swagger_ui_unavailable', {
      error_name: err?.name || 'Error',
    });
    return;
  }

  const docsUiOptions = {
    swaggerUrl: '/api/v1/openapi.json',
    customSiteTitle: 'AK Bakery API Docs',
    customRobots: 'noindex, nofollow',
    swaggerOptions: {
      persistAuthorization: true,
      displayRequestDuration: true,
      docExpansion: 'list',
    },
  };

  const docsRouter = express.Router();
  docsRouter.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return next('router');
    }

    if (BLOCKED_DOCS_PATHS.has(req.path.toLowerCase())) {
      return next('router');
    }

    const pathWithoutQuery = req.originalUrl.split('?')[0];
    if (req.path === '/' && !pathWithoutQuery.endsWith('/')) {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
      const queryIndex = req.originalUrl.indexOf('?');
      const search = queryIndex >= 0 ? req.originalUrl.slice(queryIndex) : '';
      return res.redirect(301, `${req.baseUrl}/${search}`);
    }

    res.locals._docsOriginalCsp = res.getHeader('Content-Security-Policy');
    res.setHeader('Content-Security-Policy', DOCS_CSP_HEADER);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');

    return next();
  });

  docsRouter.use(swaggerUi.serveFiles(null, docsUiOptions));

  const swaggerHtmlHandler = swaggerUi.setup(null, docsUiOptions);
  docsRouter.use((req, res, next) => {
    if (req.path !== '/' && req.path !== '') {
      if (res.locals._docsOriginalCsp !== undefined) {
        res.setHeader('Content-Security-Policy', res.locals._docsOriginalCsp);
      } else {
        res.removeHeader('Content-Security-Policy');
      }
      return next('router');
    }
    return swaggerHtmlHandler(req, res, next);
  });

  app.use('/api/v1/docs', docsRouter);
}

module.exports = {
  DOCS_CSP_HEADER,
  BLOCKED_DOCS_PATHS,
  mountApiDocs,
};
