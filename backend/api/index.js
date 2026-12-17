'use strict';

if (process.env.AK_TEST_DB_MODE !== '1') {
  require('dotenv').config();
}

const { validateProductionRuntimeConfig } = require('../src/config/runtime.config');

validateProductionRuntimeConfig(process.env);
const app = require('../src/app');

let initPromise = null;

function ensureInitialized() {
  if (!initPromise) {
    initPromise = app.init().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

module.exports = async function vercelHandler(req, res) {
  await ensureInitialized();

  await new Promise((resolve, reject) => {
    const onDone = () => {
      res.removeListener('finish', onDone);
      res.removeListener('close', onDone);
      res.removeListener('error', onError);
      resolve();
    };
    const onError = (err) => {
      res.removeListener('finish', onDone);
      res.removeListener('close', onDone);
      res.removeListener('error', onError);
      reject(err);
    };

    res.on('finish', onDone);
    res.on('close', onDone);
    res.on('error', onError);

    app(req, res);
  });

  if (typeof app.locals.flushPendingMailTasks === 'function') {
    await app.locals.flushPendingMailTasks();
  }
};
