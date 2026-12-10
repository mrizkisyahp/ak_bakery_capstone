const defaultDb = require('../config/db');
const { createAuditService } = require('./audit.service');
const AppError = require('../utils/appError');
const { verifyActorInTx } = require('../utils/actorTx.util');
const { CHANNEL_KINDS } = require('../validators/channel.validator');
const {
    normalizeUuid,
    isValidUuid,
    escapeLikePattern,
    buildPaginationMeta,
    resolveWhitelistedSort,
} = require('../utils/query.util');

const SALES_CHANNEL_COLUMNS =
    'version, id, name, channel_kind, is_active, created_at, updated_at';

const SALES_CHANNEL_SORT_COLUMNS = Object.freeze({
    name: 'name',
    channel_kind: 'channel_kind',
    created_at: 'created_at',
    updated_at: 'updated_at',
});

function formatSalesChannel(row) {
    return {
        id: row.id,
        name: row.name,
        channel_kind: row.channel_kind,
        is_active: row.is_active,
        version: Number(row.version),
        created_at: row.created_at,
        updated_at: row.updated_at,
    };
}

function normalizeRequiredName(rawName, label = 'Nama kanal penjualan') {
    if (typeof rawName !== 'string') {
        throw new AppError(`${label} wajib berupa teks.`, 400);
    }
    const trimmed = rawName.trim();
    if (trimmed.length === 0) {
        throw new AppError(`${label} wajib diisi.`, 400);
    }
    return trimmed;
}

function validateChannelKind(channelKind) {
    if (!CHANNEL_KINDS.includes(channelKind)) {
        throw new AppError(
            `Jenis kanal (channel_kind) harus salah satu dari ${CHANNEL_KINDS.join(', ')}.`,
            400
        );
    }
    return channelKind;
}

function buildSalesChannelAuditSnapshot(row) {
    return {
        name: row.name,
        channel_kind: row.channel_kind,
        is_active: row.is_active,
        version: Number(row.version),
    };
}

function mapPgSalesChannelError(error) {
    if (!error) return error;

    if (error.code === '23505') {
        if (error.constraint === 'uq_sales_channels_name_ci') {
            return new AppError('Nama kanal penjualan sudah digunakan.', 409);
        }
        return new AppError('Data kanal penjualan bentrok dengan data yang sudah ada.', 409);
    }

    if (error.code === '22P02' || error.code === '23514') {
        return new AppError('Data kanal penjualan tidak memenuhi aturan validasi.', 400);
    }

    return error;
}

async function defaultCheckChannelReferencedInFinance(client, channelId) {
    const { rows: [regRow] } = await client.query(
        `SELECT to_regclass('public.sales') IS NOT NULL AS has_sales`
    );
    if (!regRow || !regRow.has_sales) {
        return false;
    }

    const { rows: [refRow] } = await client.query(
        `SELECT EXISTS (
            SELECT 1
            FROM public.sales
            WHERE channel_id = $1
         ) AS is_referenced`,
        [channelId]
    );
    return Boolean(refRow && refRow.is_referenced);
}

function createSalesChannelService({
    db = defaultDb,
    auditService = createAuditService({ db }),
    checkChannelReferencedInFinance = defaultCheckChannelReferencedInFinance,
} = {}) {
    async function listSalesChannels({
        page = 1,
        limit = 20,
        isActive,
        channelKind,
        search,
        sortBy = 'name',
        sortOrder = 'ASC',
    } = {}) {
        if (!Number.isInteger(page) || page < 1 || page > 10000) {
            throw new AppError('Parameter page wajib berupa bilangan bulat 1-10000.', 400);
        }
        if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
            throw new AppError('Parameter limit wajib berupa bilangan bulat 1-100.', 400);
        }
        if (isActive !== undefined && typeof isActive !== 'boolean') {
            throw new AppError('Parameter is_active wajib berupa boolean.', 400);
        }
        if (channelKind !== undefined) {
            validateChannelKind(channelKind);
        }

        const normalizedDir = String(sortOrder || 'ASC').toUpperCase();
        const sort = resolveWhitelistedSort({
            sortBy,
            sortOrder,
            allowedColumns: SALES_CHANNEL_SORT_COLUMNS,
            defaultSortBy: 'name',
            defaultSortOrder: 'ASC',
            tieBreakerSql: normalizedDir === 'ASC' ? 'id ASC' : 'id DESC',
        });

        const conditions = [];
        const params = [];

        if (isActive !== undefined) {
            params.push(isActive);
            conditions.push(`is_active = $${params.length}`);
        }

        if (channelKind !== undefined) {
            params.push(channelKind);
            conditions.push(`channel_kind = $${params.length}`);
        }

        if (typeof search === 'string' && search.trim().length > 0) {
            params.push(`%${escapeLikePattern(search.trim())}%`);
            conditions.push(`name ILIKE $${params.length} ESCAPE '\\'`);
        }

        const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
        const countSql = `SELECT count(*)::int AS total FROM public.sales_channels ${whereClause}`;
        const { rows: [countRow] } = await db.query(countSql, params);
        const total = countRow ? countRow.total : 0;

        const offset = (page - 1) * limit;
        const dataParams = [...params, limit, offset];
        const listSql = `
            SELECT ${SALES_CHANNEL_COLUMNS}
            FROM public.sales_channels
            ${whereClause}
            ORDER BY ${sort.orderClause}
            LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}
        `;

        const { rows } = await db.query(listSql, dataParams);

        return {
            sales_channels: rows.map(formatSalesChannel),
            pagination: buildPaginationMeta({ page, limit, total }),
        };
    }

    async function getSalesChannelById(channelId) {
        if (!isValidUuid(channelId)) {
            throw new AppError('Format ID kanal penjualan harus berupa UUID yang valid.', 400);
        }

        const normalizedChannelId = normalizeUuid(channelId);
        const { rows } = await db.query(
            `SELECT ${SALES_CHANNEL_COLUMNS}
             FROM public.sales_channels
             WHERE id = $1`,
            [normalizedChannelId]
        );

        const channel = rows[0];
        if (!channel) {
            throw new AppError('Kanal penjualan tidak ditemukan.', 404);
        }

        return formatSalesChannel(channel);
    }

    async function createSalesChannel({ actorId, actorSessionId, data }) {
        if (!data || typeof data !== 'object') {
            throw new AppError('Data kanal penjualan wajib diisi.', 400);
        }

        const channelName = normalizeRequiredName(data.name, 'Nama kanal penjualan');
        const channelKind = validateChannelKind(data.channel_kind);
        if (data.is_active !== undefined && typeof data.is_active !== 'boolean') {
            throw new AppError('Status is_active wajib berupa boolean.', 400);
        }
        const isActive = data.is_active !== undefined ? data.is_active : true;

        let client = null;
        let inTransaction = false;
        let rollbackError;

        try {
            client = await db.pool.connect();
            await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
            inTransaction = true;

            const actor = await verifyActorInTx(client, {
                actorId,
                actorSessionId,
                allowedRoles: ['SUPERADMIN'],
            });

            const { rows: [inserted] } = await client.query(
                `INSERT INTO public.sales_channels (name, channel_kind, is_active)
                 VALUES ($1, $2, $3)
                 RETURNING ${SALES_CHANNEL_COLUMNS}`,
                [channelName, channelKind, isActive]
            );

            await auditService.recordAuditLog(client, {
                actorId: actor.id,
                action: 'SALES_CHANNEL_CREATED',
                entityType: 'SALES_CHANNEL',
                entityId: inserted.id,
                beforeData: null,
                afterData: buildSalesChannelAuditSnapshot(inserted),
            });

            await client.query('COMMIT');
            inTransaction = false;

            return formatSalesChannel(inserted);
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw mapPgSalesChannelError(error);
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }
    }

    async function updateSalesChannel({ actorId, actorSessionId, channelId, data }) {
        if (!isValidUuid(channelId)) {
            throw new AppError('Format ID kanal penjualan harus berupa UUID yang valid.', 400);
        }
        if (!data || typeof data !== 'object') {
            throw new AppError('Data pembaruan kanal penjualan wajib diisi.', 400);
        }

        const requestedName =
            data.name !== undefined
                ? normalizeRequiredName(data.name, 'Nama kanal penjualan')
                : undefined;
        const requestedChannelKind =
            data.channel_kind !== undefined
                ? validateChannelKind(data.channel_kind)
                : undefined;
        if (data.is_active !== undefined && typeof data.is_active !== 'boolean') {
            throw new AppError('Status is_active wajib berupa boolean.', 400);
        }

        const normalizedChannelId = normalizeUuid(channelId);
        let client = null;
        let inTransaction = false;
        let rollbackError;

        try {
            client = await db.pool.connect();
            await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
            inTransaction = true;

            const actor = await verifyActorInTx(client, {
                actorId,
                actorSessionId,
                allowedRoles: ['SUPERADMIN'],
            });

            const { rows } = await client.query(
                `SELECT ${SALES_CHANNEL_COLUMNS}
                 FROM public.sales_channels
                 WHERE id = $1
                 FOR UPDATE`,
                [normalizedChannelId]
            );
            const target = rows[0];

            if (!target) {
                throw new AppError('Kanal penjualan tidak ditemukan.', 404);
            }

            if (data.version === undefined || String(target.version) !== String(data.version)) {
                throw new AppError(
                    'Data kanal penjualan telah berubah oleh proses lain. Muat ulang dan coba lagi.',
                    409,
                    'STALE_VERSION'
                );
            }

            if (
                requestedChannelKind !== undefined &&
                requestedChannelKind !== target.channel_kind
            ) {
                const isReferenced = await checkChannelReferencedInFinance(
                    client,
                    normalizedChannelId
                );
                if (isReferenced) {
                    throw new AppError(
                        'Kanal penjualan sudah digunakan pada transaksi keuangan sehingga channel_kind tidak dapat diubah. Buat kanal penjualan baru sebagai gantinya.',
                        409
                    );
                }
            }

            const nextName = requestedName !== undefined ? requestedName : target.name;
            const nextChannelKind =
                requestedChannelKind !== undefined ? requestedChannelKind : target.channel_kind;
            const nextIsActive = data.is_active !== undefined ? data.is_active : target.is_active;

            const { rows: [updated] } = await client.query(
                `UPDATE public.sales_channels
                 SET name = $1,
                     channel_kind = $2,
                     is_active = $3,
                     version = version + 1,
                     updated_at = now()
                 WHERE id = $4
                 RETURNING ${SALES_CHANNEL_COLUMNS}`,
                [nextName, nextChannelKind, nextIsActive, normalizedChannelId]
            );

            await auditService.recordAuditLog(client, {
                actorId: actor.id,
                action: 'SALES_CHANNEL_UPDATED',
                entityType: 'SALES_CHANNEL',
                entityId: updated.id,
                beforeData: buildSalesChannelAuditSnapshot(target),
                afterData: buildSalesChannelAuditSnapshot(updated),
            });

            await client.query('COMMIT');
            inTransaction = false;

            return formatSalesChannel(updated);
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw mapPgSalesChannelError(error);
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }
    }

    return {
        listSalesChannels,
        getSalesChannelById,
        createSalesChannel,
        updateSalesChannel,
    };
}

module.exports = {
    createSalesChannelService,
    defaultCheckChannelReferencedInFinance,
};