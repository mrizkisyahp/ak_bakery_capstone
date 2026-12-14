const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
if (process.env.AK_TEST_DB_MODE !== '1') {
  require('dotenv').config();
}

const { loadAuthConfig } = require('./config/auth.config');
const { loadAiConfig } = require('./config/ai.config');
const { loadMailConfig } = require('./config/mail.config');
const { loadFeedbackConfig } = require('./config/feedback.config');
const { loadDsConfig } = require('./config/ds.config');
const { loadRedisConfig } = require('./config/redis.config');
const defaultDb = require('./config/db');
const { createRateLimitStore } = require('./services/rateLimitStore.service');
const { createOriginCheck } = require('./middlewares/origin.middleware');
const {
  createLoginRateLimiter,
  createChangePasswordRateLimiter,
  createForgotPasswordRateLimiter,
  createResetPasswordRateLimiter,
  createAdminPasswordResetRateLimiter,
  createPublicChatRateLimiter,
  createPublicChatReadRateLimiter,
  createPublicFeedbackRateLimiter,
  createPublicFeedbackReadRateLimiter,
  createPublicFeedbackLinkReadRateLimiter,
  createDsReadRateLimiter,
  createPublicContentReadRateLimiter,
} = require('./middlewares/rateLimit.middleware');
const { createMailProvider } = require('./services/mailProvider.service');
const { createAuthService } = require('./services/auth.service');
const { createUserService } = require('./services/user.service');
const { createAuditService } = require('./services/audit.service');
const { createIdempotencyService } = require('./services/idempotency.service');
const { createProductCategoryService } = require('./services/productCategory.service');
const { createProductService } = require('./services/product.service');
const { createPriceHistoryService } = require('./services/priceHistory.service');
const { createSnackboxService } = require('./services/snackbox.service');
const { createMediaStorageService } = require('./services/mediaStorage.service');
const { createMediaService } = require('./services/media.service');
const { createPublicCatalogService } = require('./services/publicCatalog.service');
const { createSalesChannelService } = require('./services/salesChannel.service');
const { createConsignmentService } = require('./services/consignment.service');
const { createEventService } = require('./services/event.service');
const { createEventAssignmentService } = require('./services/eventAssignment.service');
const { createEventStockService } = require('./services/eventStock.service');
const { createSaleService } = require('./services/sale.service');
const { createFinanceCategoryService } = require('./services/financeCategory.service');
const { createFinanceService } = require('./services/finance.service');
const { createAiSyncClient } = require('./services/aiSyncClient.service');
const { createAiChatClient } = require('./services/aiChatClient.service');
const { createSyncJobService } = require('./services/syncJob.service');
const { createFaqService } = require('./services/faq.service');
const { createChatService } = require('./services/chat.service');
const { createReportService } = require('./services/report.service');
const { createDashboardReportService } = require('./services/dashboardReport.service');
const { createFeedbackService } = require('./services/feedback.service');
const { createWebsiteSettingService } = require('./services/websiteSetting.service');
const { createServiceCredentialService } = require('./services/serviceCredential.service');
const { createDsDatasetService } = require('./services/dsDataset.service');
const { createDsForecastClient } = require('./services/dsForecastClient.service');
const { createForecastService } = require('./services/forecast.service');
const { createAuthMiddleware } = require('./middlewares/auth.middleware');
const { createServiceAuthMiddleware } = require('./middlewares/serviceAuth.middleware');
const { createEventAssignmentMiddleware } = require('./middlewares/eventAssignment.middleware');
const { createAuthRouter } = require('./routes/auth.routes');
const { createUsersRouter } = require('./routes/user.routes');
const { createAuditRouter } = require('./routes/audit.routes');
const { createProductCategoriesRouter } = require('./routes/productCategory.routes');
const { createProductsRouter } = require('./routes/product.routes');
const { createSnackboxesRouter } = require('./routes/snackbox.routes');
const { createMediaUploadRouter } = require('./routes/mediaUpload.routes');
const { createPublicCatalogRouter } = require('./routes/publicCatalog.routes');
const { createSalesChannelsRouter } = require('./routes/salesChannel.routes');
const { createConsignmentPartnersRouter } = require('./routes/consignmentPartner.routes');
const { createConsignmentBranchesRouter } = require('./routes/consignmentBranch.routes');
const { createEventsRouter } = require('./routes/event.routes');
const { createEventPeriodsRouter } = require('./routes/eventPeriod.routes');
const { createEventAssignmentsRouter } = require('./routes/eventAssignment.routes');
const { createEventDailyStocksRouter } = require('./routes/eventDailyStock.routes');
const { createStockDeliveriesRouter } = require('./routes/stockDelivery.routes');
const { createStockDeliveryItemsRouter } = require('./routes/stockDeliveryItem.routes');
const { createSalesRouter } = require('./routes/sale.routes');
const { createIncomeCategoriesRouter } = require('./routes/incomeCategory.routes');
const { createExpenseCategoriesRouter } = require('./routes/expenseCategory.routes');
const { createIncomesRouter } = require('./routes/income.routes');
const { createExpensesRouter } = require('./routes/expense.routes');
const { createFaqsRouter } = require('./routes/faq.routes');
const { createSyncJobsRouter } = require('./routes/syncJob.routes');
const { createInternalSyncJobsRouter } = require('./routes/internalSyncJob.routes');
const { createPublicChatRouter } = require('./routes/publicChat.routes');
const {
  createChatSessionsRouter,
  createChatRequestsRouter,
} = require('./routes/chatAdmin.routes');
const { createInternalChatRouter } = require('./routes/internalChat.routes');
const { createInternalIdempotencyRouter } = require('./routes/internalIdempotency.routes');
const { createReportsRouter } = require('./routes/report.routes');
const { createSpgRouter } = require('./routes/spg.routes');
const { createFeedbackLinksRouter } = require('./routes/feedbackLink.routes');
const { createFeedbacksRouter } = require('./routes/feedback.routes');
const { createWebsiteSettingsRouter } = require('./routes/websiteSetting.routes');
const { createPublicFeedbackRouter } = require('./routes/publicFeedback.routes');
const { createPublicEventsRouter } = require('./routes/publicEvent.routes');
const { createPublicFaqsRouter } = require('./routes/publicFaq.routes');
const { createServiceCredentialsRouter } = require('./routes/serviceCredential.routes');
const { createDsRouter } = require('./routes/ds.routes');
const { createForecastsRouter } = require('./routes/forecast.routes');
const createApiRouter = require('./routes');
const { createErrorHandler } = require('./middlewares/error.middleware');
const { createRequestLoggerMiddleware } = require('./middlewares/requestLogger.middleware');
const { createProxySecretGuard } = require('./middlewares/proxySecret.middleware');
const { mountApiDocs } = require('./middlewares/docs.middleware');
const { createLogger } = require('./utils/logger.util');
const AppError = require('./utils/appError');

function createApp({
  authConfig = loadAuthConfig(),
  aiConfig = loadAiConfig(),
  mailConfig = loadMailConfig(),
  feedbackConfig = loadFeedbackConfig(),
  dsConfig = loadDsConfig(),
  redisConfig = loadRedisConfig(),
  db = defaultDb,
  rateLimitStore,
  passwordUtil,
  tokenUtil,
  mediaStorage,
  logger,
  healthCheckTimeoutMs = 3000,
  mailProvider: customMailProvider,
  aiSyncClient: customAiSyncClient,
  aiChatClient: customAiChatClient,
  dsForecastClient: customDsForecastClient,
  forecastService: customForecastService,
  checkChannelReferencedInFinance,
  checkBranchReferencedInFinance,
  checkPeriodExternalDependencies,
  generateFeedbackPublicCode,
  generateServiceToken,
  loginRateLimiter,
  changePasswordRateLimiter,
  forgotPasswordRateLimiter,
  resetPasswordRateLimiter,
  adminPasswordResetRateLimiter,
  publicChatRateLimiter,
  publicChatReadRateLimiter,
  publicFeedbackRateLimiter,
  publicFeedbackReadRateLimiter,
  publicFeedbackLinkReadRateLimiter,
  dsReadRateLimiter,
  publicContentReadRateLimiter,
  enableApiDocs = true,
  onConfigureRoutes,
} = {}) {
  if (aiConfig.chatCookieName === authConfig.sessionCookieName) {
    throw new Error('CHAT_COOKIE_NAME tidak boleh sama dengan SESSION_COOKIE_NAME.');
  }
  if (aiConfig.chatCookieName.startsWith('__Host-') && !authConfig.cookieSecure) {
    throw new Error('CHAT_COOKIE_NAME dengan prefix __Host- wajib disertai COOKIE_SECURE="true".');
  }

  const app = express();

  app.disable('x-powered-by');
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'none'"],
          baseUri: ["'none'"],
          frameAncestors: ["'none'"],
          formAction: ["'none'"],
        },
      },
      frameguard: { action: 'deny' },
      noSniff: true,
      referrerPolicy: { policy: 'no-referrer' },
      crossOriginOpenerPolicy: { policy: 'same-origin' },
      crossOriginResourcePolicy: { policy: 'same-origin' },
      xPermittedCrossDomainPolicies: { permittedPolicies: 'none' },
      hsts: authConfig.isProd
        ? { maxAge: 31536000, includeSubDomains: true, preload: false }
        : false,
    })
  );

  app.set('trust proxy', authConfig.trustProxy);

  const appLogger = logger || createLogger();
  let shuttingDown = false;
  let lastRateLimitLogAt = 0;

  app.use(createRequestLoggerMiddleware({ logger: appLogger }));
  app.use(createProxySecretGuard(authConfig.proxySharedSecret));

  const sharedRateLimitStore =
    rateLimitStore ||
    createRateLimitStore({
      redisConfig,
      onStoreError: ({ store, errorName, errorCode }) => {
        const nowMs = Date.now();
        if (nowMs - lastRateLimitLogAt >= 30000) {
          lastRateLimitLogAt = nowMs;
          appLogger.warn('ratelimit.store_error', {
            store,
            error_name: errorName,
            ...(errorCode ? { error_code: errorCode } : {}),
          });
        }
      },
    });
  const originCheck = createOriginCheck(authConfig.corsOrigins);
  const limiter =
    loginRateLimiter ||
    createLoginRateLimiter({
      store: sharedRateLimitStore,
      windowMs: authConfig.rateLimitWindowMs,
      maxPerKey: authConfig.rateLimitMax,
      maxPerIp: authConfig.rateLimitIpMax,
    });
  const cpLimiter =
    changePasswordRateLimiter ||
    createChangePasswordRateLimiter({
      store: sharedRateLimitStore,
      windowMs: authConfig.rateLimitWindowMs,
      maxPerKey: authConfig.rateLimitMax,
      maxPerIp: authConfig.rateLimitIpMax,
    });
  const fpLimiter =
    forgotPasswordRateLimiter ||
    createForgotPasswordRateLimiter({
      store: sharedRateLimitStore,
      windowMs: authConfig.passwordResetRateLimitWindowMs,
      maxPerKey: authConfig.passwordResetRateLimitMax,
      maxPerIp: authConfig.passwordResetRateLimitIpMax,
    });
  const rpLimiter =
    resetPasswordRateLimiter ||
    createResetPasswordRateLimiter({
      store: sharedRateLimitStore,
      windowMs: authConfig.passwordResetRateLimitWindowMs,
      maxPerKey: authConfig.passwordResetRateLimitMax,
      maxPerIp: authConfig.passwordResetRateLimitIpMax,
    });
  const adminRpLimiter =
    adminPasswordResetRateLimiter ||
    createAdminPasswordResetRateLimiter({
      store: sharedRateLimitStore,
      windowMs: authConfig.passwordResetRateLimitWindowMs,
      maxPerKey: authConfig.passwordResetRateLimitMax,
      maxPerIp: authConfig.passwordResetRateLimitIpMax,
    });
  const chatLimiter =
    publicChatRateLimiter ||
    createPublicChatRateLimiter({
      store: sharedRateLimitStore,
      cookieName: aiConfig.chatCookieName,
      windowMs: aiConfig.chatRateLimitWindowMs,
      maxPerKey: aiConfig.chatRateLimitMax,
      maxPerIp: aiConfig.chatRateLimitIpMax,
    });
  const chatReadLimiter =
    publicChatReadRateLimiter ||
    createPublicChatReadRateLimiter({
      store: sharedRateLimitStore,
      cookieName: aiConfig.chatCookieName,
      windowMs: aiConfig.chatRateLimitWindowMs,
      maxPerKey: aiConfig.chatReadRateLimitMax,
      maxPerIp: aiConfig.chatReadRateLimitIpMax,
    });
  const feedbackSubmitLimiter =
    publicFeedbackRateLimiter ||
    createPublicFeedbackRateLimiter({
      store: sharedRateLimitStore,
      windowMs: feedbackConfig.submitRateLimitWindowMs,
      maxPerKey: feedbackConfig.submitRateLimitMax,
      maxPerIp: feedbackConfig.submitRateLimitIpMax,
    });
  const feedbackReadLimiter =
    publicFeedbackReadRateLimiter ||
    createPublicFeedbackReadRateLimiter({
      store: sharedRateLimitStore,
      windowMs: feedbackConfig.readRateLimitWindowMs,
      maxPerKey: feedbackConfig.readRateLimitMax,
      maxPerIp: feedbackConfig.readRateLimitIpMax,
    });
  const feedbackLinkReadLimiter =
    publicFeedbackLinkReadRateLimiter ||
    createPublicFeedbackLinkReadRateLimiter({
      store: sharedRateLimitStore,
      windowMs: feedbackConfig.readRateLimitWindowMs,
      maxPerKey: feedbackConfig.readRateLimitMax,
      maxPerIp: feedbackConfig.readRateLimitIpMax,
    });
  const dsLimiter =
    dsReadRateLimiter ||
    createDsReadRateLimiter({
      store: sharedRateLimitStore,
      windowMs: dsConfig.rateLimitWindowMs,
      maxPerKey: dsConfig.rateLimitMax,
      maxPerIp: dsConfig.rateLimitIpMax,
    });
  const contentReadLimiter =
    publicContentReadRateLimiter ||
    createPublicContentReadRateLimiter({
      store: sharedRateLimitStore,
      windowMs: feedbackConfig.readRateLimitWindowMs,
      maxPerKey: feedbackConfig.readRateLimitMax,
      maxPerIp: feedbackConfig.readRateLimitIpMax,
    });

  const auditService = createAuditService({ db });
  const idempotencyService = createIdempotencyService({ db });
  const productCategoryService = createProductCategoryService({ db, auditService });
  const productService = createProductService({ db, auditService });
  const priceHistoryService = createPriceHistoryService({ db });
  const snackboxService = createSnackboxService({ db, auditService });
  const mediaStorageService = mediaStorage || createMediaStorageService();
  const mediaService = createMediaService({ db, auditService, mediaStorage: mediaStorageService });
  const publicCatalogService = createPublicCatalogService({ db });
  const salesChannelService = createSalesChannelService({
    db,
    auditService,
    checkChannelReferencedInFinance,
  });
  const consignmentService = createConsignmentService({
    db,
    auditService,
    checkBranchReferencedInFinance,
  });
  const eventService = createEventService({
    db,
    auditService,
    checkPeriodExternalDependencies,
  });
  const eventAssignmentService = createEventAssignmentService({
    db,
    auditService,
  });
  const eventStockService = createEventStockService({
    db,
    auditService,
    idempotencyService,
    eventAssignmentService,
  });
  const saleService = createSaleService({
    db,
    auditService,
    idempotencyService,
    eventAssignmentService,
    priceHistoryService,
    snackboxService,
  });
  const financeCategoryService = createFinanceCategoryService({
    db,
    auditService,
  });
  const financeService = createFinanceService({
    db,
    auditService,
    idempotencyService,
  });
  const aiSyncClient = customAiSyncClient || createAiSyncClient({ aiConfig });
  const aiChatClient = customAiChatClient || createAiChatClient({ aiConfig });
  const syncJobService = createSyncJobService({
    db,
    auditService,
    aiSyncClient,
    aiConfig,
  });
  const faqService = createFaqService({
    db,
    auditService,
    syncJobService,
  });
  const chatService = createChatService({
    db,
    aiChatClient,
    aiConfig,
    tokenUtil,
  });
  const reportService = createReportService({ db });
  const dashboardReportService = createDashboardReportService({ db });
  const feedbackService = createFeedbackService({
    db,
    auditService,
    generatePublicCode: generateFeedbackPublicCode,
  });
  const websiteSettingService = createWebsiteSettingService({ db, auditService });
  const serviceCredentialService = createServiceCredentialService({
    db,
    auditService,
    dsConfig,
    generateServiceToken,
  });
  const dsDatasetService = createDsDatasetService({ db });
  const dsForecastClient = customDsForecastClient || createDsForecastClient({ dsConfig });
  const forecastService = customForecastService || createForecastService({ db, dsForecastClient });

  const mailProvider = customMailProvider || createMailProvider({ mailConfig });
  const authService = createAuthService({
    authConfig,
    db,
    passwordUtil,
    tokenUtil,
    auditService,
    mailProvider,
  });
  const userService = createUserService({
    db,
    passwordUtil,
    auditService,
  });
  const authMiddleware = createAuthMiddleware({ authService, authConfig });
  const serviceAuthMiddleware = createServiceAuthMiddleware({ serviceCredentialService });
  const eventAssignmentMiddleware = createEventAssignmentMiddleware({
    eventAssignmentService,
  });

  app.use('/api/v1/auth', authMiddleware.noStoreAuthHeaders);
  app.use('/api/v1/users', authMiddleware.noStoreAuthHeaders);
  app.use('/api/v1/audit-logs', authMiddleware.noStoreAuthHeaders);
  app.use('/api/v1/product-categories', authMiddleware.noStoreAuthHeaders);
  app.use('/api/v1/products', authMiddleware.noStoreAuthHeaders);
  app.use('/api/v1/snackboxes', authMiddleware.noStoreAuthHeaders);
  app.use('/api/v1/media', authMiddleware.noStoreAuthHeaders);
  app.use('/api/v1/sales-channels', authMiddleware.noStoreAuthHeaders);
  app.use('/api/v1/consignment-partners', authMiddleware.noStoreAuthHeaders);
  app.use('/api/v1/consignment-branches', authMiddleware.noStoreAuthHeaders);
  app.use('/api/v1/events', authMiddleware.noStoreAuthHeaders);
  app.use('/api/v1/event-periods', authMiddleware.noStoreAuthHeaders);
  app.use('/api/v1/event-assignments', authMiddleware.noStoreAuthHeaders);
  app.use('/api/v1/event-daily-stocks', authMiddleware.noStoreAuthHeaders);
  app.use('/api/v1/stock-deliveries', authMiddleware.noStoreAuthHeaders);
  app.use('/api/v1/stock-delivery-items', authMiddleware.noStoreAuthHeaders);
  app.use('/api/v1/sales', authMiddleware.noStoreAuthHeaders);
  app.use('/api/v1/income-categories', authMiddleware.noStoreAuthHeaders);
  app.use('/api/v1/expense-categories', authMiddleware.noStoreAuthHeaders);
  app.use('/api/v1/incomes', authMiddleware.noStoreAuthHeaders);
  app.use('/api/v1/expenses', authMiddleware.noStoreAuthHeaders);
  app.use('/api/v1/faqs', authMiddleware.noStoreAuthHeaders);
  app.use('/api/v1/sync-jobs', authMiddleware.noStoreAuthHeaders);
  app.use('/api/v1/internal', authMiddleware.noStoreAuthHeaders);
  app.use('/api/v1/public/chat', authMiddleware.noStoreAuthHeaders);
  app.use('/api/v1/chat-sessions', authMiddleware.noStoreAuthHeaders);
  app.use('/api/v1/chat-requests', authMiddleware.noStoreAuthHeaders);
  app.use('/api/v1/reports', authMiddleware.noStoreAuthHeaders);
  app.use('/api/v1/spg', authMiddleware.noStoreAuthHeaders);
  app.use('/api/v1/feedback-links', authMiddleware.noStoreAuthHeaders);
  app.use('/api/v1/feedbacks', authMiddleware.noStoreAuthHeaders);
  app.use('/api/v1/website-settings', authMiddleware.noStoreAuthHeaders);
  app.use('/api/v1/public/feedback-links', authMiddleware.noStoreAuthHeaders);
  app.use('/api/v1/public/catalog', authMiddleware.noStoreAuthHeaders);
  app.use('/api/v1/public/events', authMiddleware.noStoreAuthHeaders);
  app.use('/api/v1/public/faqs', authMiddleware.noStoreAuthHeaders);
  app.use('/api/v1/service-credentials', authMiddleware.noStoreAuthHeaders);
  app.use('/api/v1/ds', authMiddleware.noStoreAuthHeaders);
  app.use('/api/v1/forecasts', authMiddleware.noStoreAuthHeaders);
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
      forgotPasswordRateLimiter: fpLimiter,
      resetPasswordRateLimiter: rpLimiter,
    })
  );

  app.use(
    '/api/v1/users',
    createUsersRouter({
      authConfig,
      userService,
      authService,
      authMiddleware,
      originCheck,
      adminPasswordResetRateLimiter: adminRpLimiter,
    })
  );

  app.use(
    '/api/v1/audit-logs',
    createAuditRouter({
      auditService,
      authMiddleware,
      originCheck,
    })
  );

  app.use(
    '/api/v1/product-categories',
    createProductCategoriesRouter({
      productCategoryService,
      authMiddleware,
      originCheck,
    })
  );

  app.use(
    '/api/v1/products',
    createProductsRouter({
      productService,
      priceHistoryService,
      mediaService,
      authMiddleware,
      originCheck,
    })
  );

  app.use(
    '/api/v1/snackboxes',
    createSnackboxesRouter({
      snackboxService,
      mediaService,
      authMiddleware,
      originCheck,
    })
  );

  app.use(
    '/api/v1/public/catalog',
    createPublicCatalogRouter({
      publicCatalogService,
      publicContentReadRateLimiter: contentReadLimiter,
    })
  );

  app.use(
    '/api/v1/sales-channels',
    createSalesChannelsRouter({
      salesChannelService,
      authMiddleware,
      originCheck,
    })
  );

  app.use(
    '/api/v1/consignment-partners',
    createConsignmentPartnersRouter({
      consignmentService,
      authMiddleware,
      originCheck,
    })
  );

  app.use(
    '/api/v1/consignment-branches',
    createConsignmentBranchesRouter({
      consignmentService,
      authMiddleware,
      originCheck,
    })
  );

  app.use(
    '/api/v1/events',
    createEventsRouter({
      eventService,
      authMiddleware,
      originCheck,
    })
  );

  app.use(
    '/api/v1/event-periods',
    createEventPeriodsRouter({
      eventService,
      authMiddleware,
      originCheck,
    })
  );

  app.use(
    '/api/v1/event-assignments',
    createEventAssignmentsRouter({
      eventAssignmentService,
      authMiddleware,
      originCheck,
    })
  );

  app.use(
    '/api/v1/event-daily-stocks',
    createEventDailyStocksRouter({
      eventStockService,
      authMiddleware,
      eventAssignmentMiddleware,
      originCheck,
    })
  );

  app.use(
    '/api/v1/stock-deliveries',
    createStockDeliveriesRouter({
      eventStockService,
      authMiddleware,
      eventAssignmentMiddleware,
      originCheck,
    })
  );

  app.use(
    '/api/v1/stock-delivery-items',
    createStockDeliveryItemsRouter({
      eventStockService,
      authMiddleware,
      eventAssignmentMiddleware,
      originCheck,
    })
  );

  app.use(
    '/api/v1/sales',
    createSalesRouter({
      saleService,
      authMiddleware,
      eventAssignmentMiddleware,
      originCheck,
    })
  );

  app.use(
    '/api/v1/income-categories',
    createIncomeCategoriesRouter({
      financeCategoryService,
      authMiddleware,
      originCheck,
    })
  );

  app.use(
    '/api/v1/expense-categories',
    createExpenseCategoriesRouter({
      financeCategoryService,
      authMiddleware,
      originCheck,
    })
  );

  app.use(
    '/api/v1/incomes',
    createIncomesRouter({
      financeService,
      authMiddleware,
      originCheck,
    })
  );

  app.use(
    '/api/v1/expenses',
    createExpensesRouter({
      financeService,
      authMiddleware,
      originCheck,
    })
  );

  app.use(
    '/api/v1/faqs',
    createFaqsRouter({
      faqService,
      authMiddleware,
      originCheck,
    })
  );

  app.use(
    '/api/v1/sync-jobs',
    createSyncJobsRouter({
      syncJobService,
      authMiddleware,
      originCheck,
    })
  );

  app.use(
    '/api/v1/internal/sync-jobs',
    createInternalSyncJobsRouter({
      syncJobService,
      aiConfig,
    })
  );

  app.use(
    '/api/v1/public/chat',
    createPublicChatRouter({
      chatService,
      authConfig,
      aiConfig,
      originCheck,
      publicChatRateLimiter: chatLimiter,
      publicChatReadRateLimiter: chatReadLimiter,
    })
  );

  app.use(
    '/api/v1/chat-sessions',
    createChatSessionsRouter({
      chatService,
      authMiddleware,
      originCheck,
    })
  );

  app.use(
    '/api/v1/chat-requests',
    createChatRequestsRouter({
      chatService,
      authMiddleware,
      originCheck,
    })
  );

  app.use(
    '/api/v1/internal/chat',
    createInternalChatRouter({
      chatService,
      aiConfig,
    })
  );

  app.use(
    '/api/v1/internal/idempotency',
    createInternalIdempotencyRouter({
      idempotencyService,
      aiConfig,
    })
  );

  app.use(
    '/api/v1/reports',
    createReportsRouter({
      reportService,
      dashboardReportService,
      authMiddleware,
      originCheck,
    })
  );

  app.use(
    '/api/v1/spg',
    createSpgRouter({
      eventAssignmentService,
      authMiddleware,
      originCheck,
    })
  );

  app.use(
    '/api/v1/feedback-links',
    createFeedbackLinksRouter({
      feedbackService,
      authMiddleware,
      originCheck,
    })
  );

  app.use(
    '/api/v1/feedbacks',
    createFeedbacksRouter({
      feedbackService,
      authMiddleware,
      originCheck,
    })
  );

  app.use(
    '/api/v1/website-settings',
    createWebsiteSettingsRouter({
      websiteSettingService,
      authMiddleware,
      originCheck,
    })
  );

  app.use(
    '/api/v1/public/events',
    createPublicEventsRouter({
      eventService,
      publicContentReadRateLimiter: contentReadLimiter,
    })
  );

  app.use(
    '/api/v1/public/faqs',
    createPublicFaqsRouter({
      faqService,
      publicContentReadRateLimiter: contentReadLimiter,
    })
  );

  app.use(
    '/api/v1/public',
    createPublicFeedbackRouter({
      feedbackService,
      websiteSettingService,
      authMiddleware,
      originCheck,
      publicFeedbackRateLimiter: feedbackSubmitLimiter,
      publicFeedbackReadRateLimiter: feedbackReadLimiter,
      publicFeedbackLinkReadRateLimiter: feedbackLinkReadLimiter,
    })
  );

  app.use(
    '/api/v1/service-credentials',
    createServiceCredentialsRouter({
      serviceCredentialService,
      dsConfig,
      authMiddleware,
      originCheck,
    })
  );

  app.use(
    '/api/v1/ds',
    createDsRouter({
      dsDatasetService,
      serviceAuthMiddleware,
      dsReadRateLimiter: dsLimiter,
    })
  );

  app.use(
    '/api/v1/forecasts',
    createForecastsRouter({
      forecastService,
      authMiddleware,
      originCheck,
    })
  );

  app.use(
    '/api/v1/media',
    createMediaUploadRouter({
      mediaService,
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

  if (!authConfig.isProd && enableApiDocs !== false) {
    mountApiDocs(app, { logger: appLogger });
  }

  app.use(
    '/api/v1',
    createApiRouter({
      db,
      rateLimitStore: sharedRateLimitStore,
      redisConfig,
      isShuttingDown: () => shuttingDown,
      healthCheckTimeoutMs,
    })
  );

  if (typeof onConfigureRoutes === 'function') {
    onConfigureRoutes(app, {
      authMiddleware,
      authConfig,
      authService,
      auditService,
      idempotencyService,
      productCategoryService,
      productService,
      priceHistoryService,
      snackboxService,
      mediaService,
      publicCatalogService,
      mediaStorageService,
      salesChannelService,
      consignmentService,
      eventService,
      eventAssignmentService,
      eventAssignmentMiddleware,
      eventStockService,
      saleService,
      financeCategoryService,
      financeService,
      aiSyncClient,
      aiChatClient,
      syncJobService,
      faqService,
      chatService,
      reportService,
      dashboardReportService,
      feedbackService,
      websiteSettingService,
      feedbackConfig,
      dsConfig,
      serviceCredentialService,
      dsDatasetService,
      dsForecastClient,
      forecastService,
      serviceAuthMiddleware,
      mailProvider,
      forgotPasswordRateLimiter: fpLimiter,
      resetPasswordRateLimiter: rpLimiter,
      adminPasswordResetRateLimiter: adminRpLimiter,
      publicChatRateLimiter: chatLimiter,
      publicChatReadRateLimiter: chatReadLimiter,
      publicFeedbackRateLimiter: feedbackSubmitLimiter,
      publicFeedbackReadRateLimiter: feedbackReadLimiter,
      publicFeedbackLinkReadRateLimiter: feedbackLinkReadLimiter,
      dsReadRateLimiter: dsLimiter,
      publicContentReadRateLimiter: contentReadLimiter,
      rateLimitStore: sharedRateLimitStore,
      redisConfig,
    });
  }

  app.use((req, res, next) => {
    next(new AppError('Endpoint tidak ditemukan pada server ini.', 404));
  });

  app.use(createErrorHandler({ logger: appLogger }));
  app.init = () => authService.init();
  app.setShuttingDown = (value = true) => {
    shuttingDown = Boolean(value);
  };
  app.isShuttingDown = () => shuttingDown;
  app.shutdown = async () => {
    shuttingDown = true;
    await authService.flushPendingMailTasks();
    await sharedRateLimitStore.close();
  };
  app.locals.logger = appLogger;
  app.locals.authMiddleware = authMiddleware;
  app.locals.authService = authService;
  app.locals.flushPendingMailTasks = () => authService.flushPendingMailTasks();
  app.locals.rateLimitStore = sharedRateLimitStore;
  app.locals.redisConfig = redisConfig;
  app.locals.loginRateLimiter = limiter;
  app.locals.changePasswordRateLimiter = cpLimiter;
  app.locals.forgotPasswordRateLimiter = fpLimiter;
  app.locals.resetPasswordRateLimiter = rpLimiter;
  app.locals.adminPasswordResetRateLimiter = adminRpLimiter;
  app.locals.mailProvider = mailProvider;
  app.locals.publicChatRateLimiter = chatLimiter;
  app.locals.publicChatReadRateLimiter = chatReadLimiter;
  app.locals.publicFeedbackRateLimiter = feedbackSubmitLimiter;
  app.locals.publicFeedbackReadRateLimiter = feedbackReadLimiter;
  app.locals.publicFeedbackLinkReadRateLimiter = feedbackLinkReadLimiter;
  app.locals.dsReadRateLimiter = dsLimiter;
  app.locals.publicContentReadRateLimiter = contentReadLimiter;
  app.locals.feedbackConfig = feedbackConfig;
  app.locals.dsConfig = dsConfig;
  app.locals.serviceAuthMiddleware = serviceAuthMiddleware;
  app.locals.auditService = auditService;
  app.locals.idempotencyService = idempotencyService;
  app.locals.productCategoryService = productCategoryService;
  app.locals.productService = productService;
  app.locals.priceHistoryService = priceHistoryService;
  app.locals.snackboxService = snackboxService;
  app.locals.mediaService = mediaService;
  app.locals.publicCatalogService = publicCatalogService;
  app.locals.mediaStorageService = mediaStorageService;
  app.locals.salesChannelService = salesChannelService;
  app.locals.consignmentService = consignmentService;
  app.locals.eventService = eventService;
  app.locals.eventAssignmentService = eventAssignmentService;
  app.locals.eventAssignmentMiddleware = eventAssignmentMiddleware;
  app.locals.eventStockService = eventStockService;
  app.locals.saleService = saleService;
  app.locals.financeCategoryService = financeCategoryService;
  app.locals.financeService = financeService;
  app.locals.aiSyncClient = aiSyncClient;
  app.locals.aiChatClient = aiChatClient;
  app.locals.syncJobService = syncJobService;
  app.locals.faqService = faqService;
  app.locals.chatService = chatService;
  app.locals.reportService = reportService;
  app.locals.dashboardReportService = dashboardReportService;
  app.locals.feedbackService = feedbackService;
  app.locals.websiteSettingService = websiteSettingService;
  app.locals.serviceCredentialService = serviceCredentialService;
  app.locals.dsDatasetService = dsDatasetService;
  app.locals.dsForecastClient = dsForecastClient;
  app.locals.forecastService = forecastService;

  return app;
}

const app = createApp();
app.createApp = createApp;

module.exports = app;