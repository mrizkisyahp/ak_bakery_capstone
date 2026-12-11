const express = require('express');
const validate = require('../middlewares/validate.middleware');
const { validateQuery, validateUuidParam, emptyQuerySchema } = validate;
const {
    createSalesChannelSchema,
    updateSalesChannelSchema,
    listSalesChannelsQuerySchema,
} = require('../validators/channel.validator');
const { successResponse } = require('../utils/response');

function createSalesChannelsRouter({
    salesChannelService,
    authMiddleware,
    originCheck,
}) {
    const router = express.Router();
    const { requireAuth, requireRole } = authMiddleware;

    router.use(originCheck);

    router.get(
        '/',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateQuery(listSalesChannelsQuerySchema),
        async (req, res, next) => {
            try {
                const {
                    page,
                    limit,
                    is_active: rawIsActive,
                    channel_kind: channelKind,
                    search,
                    sort_by,
                    sort_order,
                } = req.validatedQuery;

                const isActive =
                    rawIsActive === 'true' ? true : rawIsActive === 'false' ? false : undefined;

                const data = await salesChannelService.listSalesChannels({
                    page,
                    limit,
                    isActive,
                    channelKind,
                    search,
                    sortBy: sort_by,
                    sortOrder: sort_order.toUpperCase(),
                });

                return successResponse(res, 200, 'Daftar kanal penjualan.', data);
            } catch (error) {
                return next(error);
            }
        }
    );

    router.get(
        '/:id',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateUuidParam('id', 'kanal penjualan'),
        validateQuery(emptyQuerySchema),
        async (req, res, next) => {
            try {
                const salesChannel = await salesChannelService.getSalesChannelById(req.params.id);
                return successResponse(res, 200, 'Detail kanal penjualan.', {
                    sales_channel: salesChannel,
                });
            } catch (error) {
                return next(error);
            }
        }
    );

    router.post(
        '/',
        requireAuth(),
        requireRole('SUPERADMIN'),
        express.json({ limit: '10kb' }),
        validate(createSalesChannelSchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const salesChannel = await salesChannelService.createSalesChannel({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    data: req.body,
                });

                return successResponse(res, 201, 'Kanal penjualan berhasil dibuat.', {
                    sales_channel: salesChannel,
                });
            } catch (error) {
                return next(error);
            }
        }
    );

    router.patch(
        '/:id',
        requireAuth(),
        requireRole('SUPERADMIN'),
        validateUuidParam('id', 'kanal penjualan'),
        express.json({ limit: '10kb' }),
        validate(updateSalesChannelSchema, { stripUnknown: false }),
        async (req, res, next) => {
            try {
                const salesChannel = await salesChannelService.updateSalesChannel({
                    actorId: req.auth.user.id,
                    actorSessionId: req.auth.sessionId,
                    channelId: req.params.id,
                    data: req.body,
                });

                return successResponse(res, 200, 'Kanal penjualan berhasil diperbarui.', {
                    sales_channel: salesChannel,
                });
            } catch (error) {
                return next(error);
            }
        }
    );

    return router;
}

module.exports = { createSalesChannelsRouter };