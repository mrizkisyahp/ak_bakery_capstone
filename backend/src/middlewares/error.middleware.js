const { isProductionEnv, isDevelopmentEnv } = require('../utils/env.util');

const errorHandler = (err, req, res, next) => {
  const isProd = isProductionEnv(process.env);
  const isDev = isDevelopmentEnv(process.env);
  let statusCode = err.statusCode || (typeof err.status === 'number' ? err.status : 500);
  let message = err.message || 'Terjadi kesalahan internal pada server';
  const hasExplicitStatus = Boolean(err.statusCode) || typeof err.status === 'number';

  if (err.isJoi) {
    statusCode = 400;
    message = err.details ? err.details.map((d) => d.message).join(', ') : err.message;
  } else if (err.type === 'entity.too.large') {
    statusCode = 413;
    message = 'Ukuran payload terlalu besar.';
  } else if (err.type === 'entity.parse.failed') {
    statusCode = 400;
    message = 'Format JSON tidak valid.';
  } else if (err.type === 'charset.unsupported' || err.type === 'encoding.unsupported') {
    statusCode = 415;
    message = 'Tipe konten atau encoding tidak didukung.';
  } else if (!err.isOperational && !hasExplicitStatus && err.code === '57014') {
    statusCode = 504;
    message = 'Permintaan ke database melewati batas waktu. Silakan coba lagi.';
  } else if (!err.isOperational && !hasExplicitStatus && err.code === '25P03') {
    statusCode = 504;
    message = 'Transaksi database melewati batas waktu diam. Silakan coba lagi.';
  } else if (!err.isOperational && !hasExplicitStatus && err.code === '55P03') {
    statusCode = 503;
    message = 'Resource sedang diproses oleh permintaan lain. Silakan coba lagi.';
  } else if (!err.isOperational && !hasExplicitStatus && err.message === 'Query read timeout') {
    statusCode = 504;
    message = 'Permintaan ke database melewati batas waktu. Silakan coba lagi.';
  } else if (
    !err.isOperational &&
    !hasExplicitStatus &&
    /timeout exceeded when trying to connect/i.test(String(err.message || ''))
  ) {
    statusCode = 503;
    message = 'Koneksi ke database melewati batas waktu. Silakan coba lagi.';
  } else if (!err.isOperational && statusCode >= 400 && statusCode < 500) {
    message = 'Request tidak valid.';
  } else if (
    statusCode >= 500 &&
    (isProd || !isDev) &&
    (!err.isOperational || statusCode === 500)
  ) {
    message = 'Terjadi kesalahan internal pada server';
  }

  const status = statusCode >= 400 && statusCode < 500 ? 'fail' : 'error';

  const response = {
    status,
    message,
  };

  if (isDev && String(process.env.APP_DEBUG || '').trim().toLowerCase() === 'true') {
    response.stack = err.stack;
  }

  return res.status(statusCode).json(response);
};

module.exports = errorHandler;
