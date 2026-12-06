const express = require('express');
const { successResponse } = require('../utils/response');

function createApiRouter() {
  const router = express.Router();

  router.get('/health', (req, res) => {
    return successResponse(res, 200, 'Backend AK Bakery API is running perfectly!', {
      service: 'ak_bakery_backend',
      version: '1.0.0',
      timestamp: new Date().toISOString(),
    });
  });

  return router;
}

module.exports = createApiRouter;