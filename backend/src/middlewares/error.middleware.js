const { isProductionEnv, isDevelopmentEnv } = require('../utils/env.util');
const { defaultLogger, extractSafeErrorCode } = require('../utils/logger.util');
const { resolveSafeRequestPath } = require('./requestLogger.middleware');

function createErrorHandler({ logger = defaultLogger } = {}) {
  return function errorHandler(err, req, res, next) {
    const isProd = isProductionEnv(process.env);
    const isDev = isDevelopmentEnv(process.env);
    let statusCode = err.statusCode || (typeof err.status === 'number' ? err.status : 500);
    let message = err.message || 'Terjadi kesalahan internal pada server';
    const hasExplicitStatus = Boolean(err.statusCode) || typeof err.status === 'number';
    let isMappedSafeMessage = false;

    if (err.isJoi) {
      statusCode = 400;
      message = err.details ? err.details.map((d) => d.message).join(', ') : err.message;
      isMappedSafeMessage = true;
    } else if (err.type === 'entity.too.large') {
      statusCode = 413;
      message = 'Ukuran payload terlalu besar.';
      isMappedSafeMessage = true;
    } else if (err.type === 'entity.parse.failed') {
      statusCode = 400;
      message = 'Format JSON tidak valid.';
      isMappedSafeMessage = true;
    } else if (err.type === 'charset.unsupported' || err.type === 'encoding.unsupported') {
      statusCode = 415;
      message = 'Tipe konten atau encoding tidak didukung.';
      isMappedSafeMessage = true;
    } else if (!err.isOperational && !hasExplicitStatus && err.code === '57014') {
      statusCode = 504;
      message = 'Permintaan ke database melewati batas waktu. Silakan coba lagi.';
      isMappedSafeMessage = true;
    } else if (!err.isOperational && !hasExplicitStatus && err.code === '25P03') {
      statusCode = 504;
      message = 'Transaksi database melewati batas waktu diam. Silakan coba lagi.';
      isMappedSafeMessage = true;
    } else if (!err.isOperational && !hasExplicitStatus && err.code === '55P03') {
      statusCode = 503;
      message = 'Resource sedang diproses oleh permintaan lain. Silakan coba lagi.';
      isMappedSafeMessage = true;
    } else if (!err.isOperational && !hasExplicitStatus && err.code === '40P01') {
      statusCode = 503;
      message = 'Terjadi konflik transaksi bersamaan di database. Silakan coba lagi.';
      isMappedSafeMessage = true;
    } else if (!err.isOperational && !hasExplicitStatus && err.message === 'Query read timeout') {
      statusCode = 504;
      message = 'Permintaan ke database melewati batas waktu. Silakan coba lagi.';
      isMappedSafeMessage = true;
    } else if (
      !err.isOperational &&
      !hasExplicitStatus &&
      /timeout exceeded when trying to connect/i.test(String(err.message || ''))
    ) {
      statusCode = 503;
      message = 'Koneksi ke database melewati batas waktu. Silakan coba lagi.';
      isMappedSafeMessage = true;
    } else if (!err.isOperational && statusCode >= 400 && statusCode < 500) {
      message = 'Request tidak valid.';
      isMappedSafeMessage = true;
    } else if (
      statusCode >= 500 &&
      (isProd || !isDev) &&
      (!err.isOperational || statusCode === 500)
    ) {
      message = 'Terjadi kesalahan internal pada server';
      isMappedSafeMessage = true;
    }

    const status = statusCode >= 400 && statusCode < 500 ? 'fail' : 'error';
    const safeLogMessage =
      statusCode >= 500 && !isMappedSafeMessage && (!err.isOperational || statusCode === 500)
        ? 'Terjadi kesalahan internal pada server'
        : message;

    const logMeta = {
      ...(req?.requestId ? { request_id: req.requestId } : {}),
      ...(req?.method ? { method: req.method.toUpperCase() } : {}),
      ...(req ? { path: resolveSafeRequestPath(req) } : {}),
      status_code: statusCode,
      error_name: err?.name || 'Error',
      ...(extractSafeErrorCode(err) ? { error_code: extractSafeErrorCode(err) } : {}),
      is_operational: Boolean(err?.isOperational),
      msg: safeLogMessage,
    };

    if (statusCode >= 500) {
      logger.error('http.error', logMeta);
    } else {
      logger.debug('http.error', logMeta);
    }

    const response = {
      status,
      message,
    };

    if (err?.isOperational && typeof err.errorCode === 'string' && err.errorCode.trim().length > 0) {
      response.code = err.errorCode.trim();
    }

    if (isDev && String(process.env.APP_DEBUG || '').trim().toLowerCase() === 'true') {
      response.stack = err.stack;
    }

    return res.status(statusCode).json(response);
  };
}

const errorHandler = createErrorHandler();
errorHandler.createErrorHandler = createErrorHandler;

module.exports = errorHandler;
