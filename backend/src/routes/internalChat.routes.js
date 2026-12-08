const express = require('express');
const validate = require('../middlewares/validate.middleware');
const { retentionCleanupSchema } = require('../validators/chat.validator');
const { requireCronSecret, prepareProcessBody } = require('./internalSyncJob.routes');
const { successResponse } = require('../utils/response');

function createInternalChatRouter({ chatService, aiConfig }) {
    const router = express.Router();

    router.post(
        '/retention/cleanup',
        requireCronSecret(aiConfig, 'retensi chat'),
        express.json({ limit: '4kb' }),
        prepareProcessBody,
        validate(retentionCleanupSchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const summary = await chatService.runRetentionCleanup();
                return successResponse(res, 200, 'Pembersihan retensi chat selesai.', summary);
            } catch (error) {
                return next(error);
            }
        }
    );

    return router;
}

module.exports = {
    createInternalChatRouter,
};
