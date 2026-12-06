const express = require('express');
const cors = require('cors');
require('dotenv').config();

const { loadAuthConfig } = require('./config/auth.config');
const defaultDb = require('./config/db');
const { createOriginCheck } = require('./middlewares/origin.middleware');
const {
  createLoginRateLimiter,
  createChangePasswordRateLimiter,
} = require('./middlewares/rateLimit.middleware');
const { createAuthService } = require('./services/auth.service');
const { createUserService } = require('./services/user.service');
const { createAuthMiddleware } = require('./middlewares/auth.middleware');
const { createAuthRouter } = require('./routes/auth.routes');
const { createUsersRouter } = require('./routes/user.routes');
const createApiRouter = require('./routes');
const errorHandler = require('./middlewares/error.middleware');
const AppError = require('./utils/appError');

function createApp({
  authConfig = loadAuthConfig(),
  db = defaultDb,
  passwordUtil,
  tokenUtil,
  loginRateLimiter,
  changePasswordRateLimiter,
  onConfigureRoutes,
} = {}) {
  const app = express();

  app.set('trust proxy', authConfig.trustProxy);

  const originCheck = createOriginCheck(authConfig.corsOrigins);
  const limiter =
    loginRateLimiter ||
    createLoginRateLimiter({
      windowMs: authConfig.rateLimitWindowMs,
      maxPerKey: authConfig.rateLimitMax,
      maxPerIp: authConfig.rateLimitIpMax,
    });
  const cpLimiter =
    changePasswordRateLimiter ||
    createChangePasswordRateLimiter({
      windowMs: authConfig.rateLimitWindowMs,
      maxPerKey: authConfig.rateLimitMax,
      maxPerIp: authConfig.rateLimitIpMax,
    });

  const authService = createAuthService({
    authConfig,
    db,
    passwordUtil,
    tokenUtil,
  });
  const userService = createUserService({
    db,
    passwordUtil,
  });
  const authMiddleware = createAuthMiddleware({ authService, authConfig });

  app.use('/api/v1/auth', authMiddleware.noStoreAuthHeaders);
  app.use('/api/v1/users', authMiddleware.noStoreAuthHeaders);
  app.use(
    cors({
      origin: authConfig.corsOrigins,
      credentials: true,
    })
  );

  app.use(
    '/api/v1/auth',
    createAuthRouter({
      authConfig,
      authService,
      authMiddleware,
      originCheck,
      loginRateLimiter: limiter,
      changePasswordRateLimiter: cpLimiter,
    })
  );

  app.use(
    '/api/v1/users',
    createUsersRouter({
      authConfig,
      userService,
      authMiddleware,
      originCheck,
    })
  );

  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));

  app.get('/', (req, res) => {
    res.status(200).json({
      status: 'success',
      message: 'Welcome to Adiskirani Bakery (AK) API. Use /api/v1/health to check service status.',
    });
  });

  app.use('/api/v1', createApiRouter());

  if (typeof onConfigureRoutes === 'function') {
    onConfigureRoutes(app, { authMiddleware, authConfig, authService });
  }

  app.use((req, res, next) => {
    next(new AppError(`Endpoint ${req.originalUrl} tidak ditemukan pada server ini.`, 404));
  });

  app.use(errorHandler);
  app.init = () => authService.init();
  app.locals.authMiddleware = authMiddleware;
  app.locals.loginRateLimiter = limiter;
  app.locals.changePasswordRateLimiter = cpLimiter;

  return app;
}

const app = createApp();
app.createApp = createApp;

module.exports = app;