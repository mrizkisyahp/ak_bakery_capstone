const defaultDb = require('../config/db');
const { createAuditService } = require('./audit.service');
const AppError = require('../utils/appError');
const { verifyActorInTx } = require('../utils/actorTx.util');
const {
    normalizeInstantForSql,
    getWibDayStart,
    getNextWibMidnight,
} = require('../utils/wibDate.util');
const {
    normalizeUuid,
    isValidUuid,
    buildPaginationMeta,
    resolveWhitelistedSort,
} = require('../utils/query.util');

const DAILY_STOCK_SORT_COLUMNS = Object.freeze({
    stock_date: 'ds.stock_date',
    product_name: 'pr.name',
    initial_stock: 'ds.initial_stock',
    real_time_stock: 'ds.real_time_stock',
    created_at: 'ds.created_at',
    updated_at: 'ds.updated_at',
});

const DELIVERY_SORT_COLUMNS = Object.freeze({
    sent_at: 'sd.sent_at',
    created_at: 'sd.created_at',
});

function deriveDeliveryStatusFromCounts(counts = {}) {
    const input = counts && typeof counts === 'object' ? counts : {};
    const safeCounts = {
        total: Number(input.total || 0),
        in_transit: Number(input.in_transit || 0),
        needs_review: Number(input.needs_review || 0),
        received: Number(input.received || 0),
        cancelled: Number(input.cancelled || 0),
    };

    let status = 'IN_TRANSIT';
    if (safeCounts.total === 0) {
        status = 'EMPTY';
    } else if (safeCounts.received === safeCounts.total) {
        status = 'RECEIVED';
    } else if (safeCounts.cancelled === safeCounts.total) {
        status = 'CANCELLED';
    } else if (safeCounts.needs_review > 0) {
        status = 'NEEDS_REVIEW';
    } else if (safeCounts.received > 0) {
        status = 'PARTIALLY_RECEIVED';
    }

    return {
        status,
        item_counts: safeCounts,
    };
}

function deriveDeliveryStatus(items = []) {
    const counts = {
        total: items.length,
        in_transit: 0,
        needs_review: 0,
        received: 0,
        cancelled: 0,
    };

    for (const item of items) {
        if (item.status === 'IN_TRANSIT') counts.in_transit += 1;
        else if (item.status === 'NEEDS_REVIEW') counts.needs_review += 1;
        else if (item.status === 'RECEIVED') counts.received += 1;
        else if (item.status === 'CANCELLED') counts.cancelled += 1;
    }

    return deriveDeliveryStatusFromCounts(counts);
}

function formatDailyStock(row) {
    return {
        id: row.id,
        period_id: row.period_id,
        event_id: row.event_id !== undefined ? row.event_id : undefined,
        event_name: row.event_name !== undefined ? row.event_name : undefined,
        period_location: row.period_location !== undefined ? row.period_location : undefined,
        stock_date: row.stock_date,
        product_id: row.product_id,
        product_name: row.product_name !== undefined ? row.product_name : undefined,
        retail_price:
            row.retail_price !== undefined && row.retail_price !== null
                ? String(row.retail_price)
                : row.retail_price === null
                  ? null
                  : undefined,
        category_name:
            row.category_name !== undefined ? (row.category_name ?? null) : undefined,
        primary_image_url:
            row.primary_image_url !== undefined ? (row.primary_image_url ?? null) : undefined,
        initial_stock: Number(row.initial_stock),
        real_time_stock: Number(row.real_time_stock),
        version: Number(row.version),
        created_at: row.created_at,
        updated_at: row.updated_at,
    };
}

function formatDeliveryItem(row) {
    return {
        id: row.id,
        delivery_id: row.delivery_id,
        daily_stock_id: row.daily_stock_id,
        period_id: row.period_id,
        stock_date: row.stock_date,
        product_id: row.product_id,
        product_name: row.product_name,
        quantity: Number(row.quantity),
        status: row.status,
        reported_quantity:
            row.reported_quantity !== null && row.reported_quantity !== undefined
                ? Number(row.reported_quantity)
                : null,
        review_note: row.review_note ?? null,
        received_on: row.received_on ?? null,
        received_at: row.received_at ?? null,
        confirmed_by: row.confirmed_by ?? null,
        confirmed_by_username: row.confirmed_by_username ?? null,
        confirmed_at: row.confirmed_at ?? null,
        confirmation_reason: row.confirmation_reason ?? null,
        cancelled_by: row.cancelled_by ?? null,
        cancelled_by_username: row.cancelled_by_username ?? null,
        cancelled_at: row.cancelled_at ?? null,
        cancel_reason: row.cancel_reason ?? null,
        daily_stock:
            row.daily_stock_initial_stock !== undefined
                ? {
                      id: row.daily_stock_id,
                      stock_date: row.stock_date,
                      initial_stock: Number(row.daily_stock_initial_stock),
                      real_time_stock: Number(row.daily_stock_real_time_stock),
                      version: Number(row.daily_stock_version),
                  }
                : undefined,
        version: Number(row.version),
        created_at: row.created_at,
        updated_at: row.updated_at,
    };
}

function formatDeliveryHeader(row, items = [], countsOverride = null) {
    const derived =
        items === null
            ? deriveDeliveryStatusFromCounts(countsOverride)
            : deriveDeliveryStatus(items);
    return {
        id: row.id,
        period_id: row.period_id,
        event_id: row.event_id !== undefined ? row.event_id : undefined,
        event_name: row.event_name !== undefined ? row.event_name : undefined,
        period_location: row.period_location !== undefined ? row.period_location : undefined,
        sent_by: row.sent_by,
        sent_by_username: row.sent_by_username ?? null,
        sent_at: row.sent_at,
        dispatch_note: row.dispatch_note ?? null,
        status: derived.status,
        item_counts: derived.item_counts,
        ...(items === null ? {} : { items }),
        version: Number(row.version),
        created_at: row.created_at,
    };
}

function formatStockHistory(row) {
    return {
        id: row.id,
        daily_stock_id: row.daily_stock_id,
        delivery_item_id: row.delivery_item_id ?? null,
        sale_id: row.sale_id ?? null,
        action: row.action,
        initial_before: Number(row.initial_before),
        initial_after: Number(row.initial_after),
        available_before: Number(row.available_before),
        available_after: Number(row.available_after),
        actor_id: row.actor_id,
        actor_username: row.actor_username ?? null,
        reason: row.reason ?? null,
        occurred_at: row.occurred_at,
        operation_key: row.operation_key,
        created_at: row.created_at,
    };
}

function formatStockHistoryForSpg(row, actorId) {
    const normalizedActorId = actorId ? normalizeUuid(actorId) : null;
    const isOwnEntry = Boolean(
        normalizedActorId && row.actor_id && normalizeUuid(row.actor_id) === normalizedActorId
    );
    const isSuperadminEntry = row.actor_role === 'SUPERADMIN';

    return {
        id: row.id,
        daily_stock_id: row.daily_stock_id,
        delivery_item_id: row.delivery_item_id ?? null,
        sale_id: isOwnEntry ? (row.sale_id ?? null) : null,
        action: row.action,
        initial_before: Number(row.initial_before),
        initial_after: Number(row.initial_after),
        available_before: Number(row.available_before),
        available_after: Number(row.available_after),
        actor_id: isOwnEntry ? row.actor_id : null,
        actor_username: isOwnEntry && !isSuperadminEntry ? (row.actor_username ?? null) : null,
        reason: isOwnEntry && !isSuperadminEntry ? (row.reason ?? null) : null,
        occurred_at: row.occurred_at,
        created_at: row.created_at,
    };
}

function buildDailyStockAuditSnapshot(row) {
    return {
        period_id: row.period_id,
        stock_date: row.stock_date,
        product_id: row.product_id,
        initial_stock: Number(row.initial_stock),
        real_time_stock: Number(row.real_time_stock),
        version: Number(row.version),
    };
}

function buildDeliveryItemAuditSnapshot(row) {
    return {
        delivery_id: row.delivery_id,
        daily_stock_id: row.daily_stock_id,
        quantity: Number(row.quantity),
        status: row.status,
        reported_quantity:
            row.reported_quantity !== null && row.reported_quantity !== undefined
                ? Number(row.reported_quantity)
                : null,
        review_note: row.review_note ?? null,
        received_on: row.received_on ?? null,
        received_at: row.received_at ?? null,
        confirmed_by: row.confirmed_by ?? null,
        confirmed_at: row.confirmed_at ?? null,
        confirmation_reason: row.confirmation_reason ?? null,
        cancelled_by: row.cancelled_by ?? null,
        cancelled_at: row.cancelled_at ?? null,
        cancel_reason: row.cancel_reason ?? null,
        version: Number(row.version),
    };
}

function mapPgStockError(error) {
    if (!error) return error;

    if (error.code === '23505') {
        return new AppError(
            'Konflik keunikan data stok atau pengiriman terdeteksi. Silakan muat ulang dan coba lagi.',
            409
        );
    }

    if (error.code === '23503') {
        return new AppError(
            'Referensi data periode, produk, atau pengiriman tidak ditemukan.',
            404
        );
    }

    if (error.code === '22P02' || error.code === '23514') {
        return new AppError('Data stok atau pengiriman tidak memenuhi aturan validasi.', 400);
    }

    return error;
}

function createEventStockService({
    db = defaultDb,
    auditService = createAuditService({ db }),
    idempotencyService,
    eventAssignmentService,
} = {}) {
    if (!idempotencyService || typeof idempotencyService.executeIdempotent !== 'function') {
        throw new Error('idempotencyService wajib tersedia untuk eventStockService.');
    }
    if (
        !eventAssignmentService ||
        typeof eventAssignmentService.verifyActiveEventAssignmentInTx !== 'function'
    ) {
        throw new Error('eventAssignmentService wajib tersedia untuk eventStockService.');
    }

    async function loadDailyStockById(executor, dailyStockId) {
        const { rows } = await executor.query(
            `SELECT ds.id, ds.period_id, p.event_id, e.name AS event_name,
                    p.location AS period_location,
                    to_char(ds.stock_date, 'YYYY-MM-DD') AS stock_date,
                    ds.product_id, pr.name AS product_name,
                    pr.retail_price,
                    pc.name AS category_name,
                    img.url AS primary_image_url,
                    ds.initial_stock, ds.real_time_stock, ds.version,
                    ds.created_at, ds.updated_at
             FROM public.event_daily_stocks ds
             JOIN public.event_periods p ON p.id = ds.period_id
             JOIN public.events e ON e.id = p.event_id
             JOIN public.products pr ON pr.id = ds.product_id
             LEFT JOIN public.product_categories pc ON pc.id = pr.product_category_id
             LEFT JOIN LATERAL (
                 SELECT pi.url
                 FROM public.product_images pi
                 WHERE pi.product_id = pr.id
                 ORDER BY pi.is_primary DESC, pi.position ASC, pi.id ASC
                 LIMIT 1
             ) img ON true
             WHERE ds.id = $1`,
            [dailyStockId]
        );
        return rows[0] ? formatDailyStock(rows[0]) : null;
    }

    async function loadDeliveryItemCountsByDeliveryIds(executor, deliveryIds) {
        if (!Array.isArray(deliveryIds) || deliveryIds.length === 0) {
            return new Map();
        }

        const { rows } = await executor.query(
            `SELECT sdi.delivery_id,
                    COUNT(*)::int AS total,
                    COUNT(*) FILTER (WHERE sdi.status = 'IN_TRANSIT')::int AS in_transit,
                    COUNT(*) FILTER (WHERE sdi.status = 'NEEDS_REVIEW')::int AS needs_review,
                    COUNT(*) FILTER (WHERE sdi.status = 'RECEIVED')::int AS received,
                    COUNT(*) FILTER (WHERE sdi.status = 'CANCELLED')::int AS cancelled
             FROM public.stock_delivery_items sdi
             WHERE sdi.delivery_id = ANY($1::uuid[])
             GROUP BY sdi.delivery_id`,
            [deliveryIds]
        );

        const countsByDeliveryId = new Map();
        for (const row of rows) {
            countsByDeliveryId.set(row.delivery_id, {
                total: Number(row.total),
                in_transit: Number(row.in_transit),
                needs_review: Number(row.needs_review),
                received: Number(row.received),
                cancelled: Number(row.cancelled),
            });
        }
        return countsByDeliveryId;
    }

    async function loadDeliveryItemsByDeliveryIds(executor, deliveryIds) {
        if (!Array.isArray(deliveryIds) || deliveryIds.length === 0) {
            return new Map();
        }

        const { rows } = await executor.query(
            `SELECT sdi.id, sdi.delivery_id, sdi.daily_stock_id,
                    ds.period_id,
                    to_char(ds.stock_date, 'YYYY-MM-DD') AS stock_date,
                    ds.product_id, pr.name AS product_name,
                    ds.initial_stock AS daily_stock_initial_stock,
                    ds.real_time_stock AS daily_stock_real_time_stock,
                    ds.version AS daily_stock_version,
                    sdi.quantity, sdi.status, sdi.reported_quantity, sdi.review_note,
                    to_char(sdi.received_on, 'YYYY-MM-DD') AS received_on,
                    sdi.received_at, sdi.confirmed_by, cb.username AS confirmed_by_username,
                    sdi.confirmed_at, sdi.confirmation_reason,
                    sdi.cancelled_by, xb.username AS cancelled_by_username,
                    sdi.cancelled_at, sdi.cancel_reason,
                    sdi.version, sdi.created_at, sdi.updated_at
             FROM public.stock_delivery_items sdi
             JOIN public.event_daily_stocks ds ON ds.id = sdi.daily_stock_id
             JOIN public.products pr ON pr.id = ds.product_id
             LEFT JOIN public.users cb ON cb.id = sdi.confirmed_by
             LEFT JOIN public.users xb ON xb.id = sdi.cancelled_by
             WHERE sdi.delivery_id = ANY($1::uuid[])
             ORDER BY ds.stock_date ASC, pr.name ASC, sdi.id ASC`,
            [deliveryIds]
        );

        const grouped = new Map();
        for (const row of rows) {
            if (!grouped.has(row.delivery_id)) {
                grouped.set(row.delivery_id, []);
            }
            grouped.get(row.delivery_id).push(formatDeliveryItem(row));
        }
        return grouped;
    }

    async function loadDeliveryById(executor, deliveryId) {
        const { rows } = await executor.query(
            `SELECT sd.id, sd.period_id, sd.sent_by, su.username AS sent_by_username,
                    sd.sent_at, sd.dispatch_note, sd.version, sd.created_at,
                    p.event_id, e.name AS event_name, p.location AS period_location
             FROM public.stock_deliveries sd
             JOIN public.event_periods p ON p.id = sd.period_id
             JOIN public.events e ON e.id = p.event_id
             JOIN public.users su ON su.id = sd.sent_by
             WHERE sd.id = $1`,
            [deliveryId]
        );
        const header = rows[0];
        if (!header) return null;

        const itemsMap = await loadDeliveryItemsByDeliveryIds(executor, [header.id]);
        return formatDeliveryHeader(header, itemsMap.get(header.id) || []);
    }

    async function loadDeliveryItemById(executor, itemId) {
        const { rows } = await executor.query(
            `SELECT sdi.id, sdi.delivery_id, sdi.daily_stock_id,
                    ds.period_id,
                    to_char(ds.stock_date, 'YYYY-MM-DD') AS stock_date,
                    ds.product_id, pr.name AS product_name,
                    ds.initial_stock AS daily_stock_initial_stock,
                    ds.real_time_stock AS daily_stock_real_time_stock,
                    ds.version AS daily_stock_version,
                    sdi.quantity, sdi.status, sdi.reported_quantity, sdi.review_note,
                    to_char(sdi.received_on, 'YYYY-MM-DD') AS received_on,
                    sdi.received_at, sdi.confirmed_by, cb.username AS confirmed_by_username,
                    sdi.confirmed_at, sdi.confirmation_reason,
                    sdi.cancelled_by, xb.username AS cancelled_by_username,
                    sdi.cancelled_at, sdi.cancel_reason,
                    sdi.version, sdi.created_at, sdi.updated_at
             FROM public.stock_delivery_items sdi
             JOIN public.event_daily_stocks ds ON ds.id = sdi.daily_stock_id
             JOIN public.products pr ON pr.id = ds.product_id
             LEFT JOIN public.users cb ON cb.id = sdi.confirmed_by
             LEFT JOIN public.users xb ON xb.id = sdi.cancelled_by
             WHERE sdi.id = $1`,
            [itemId]
        );
        return rows[0] ? formatDeliveryItem(rows[0]) : null;
    }

    async function loadPeriodWibMetadata(client, periodId, { forShare = false } = {}) {
        const lockSql = forShare ? 'FOR SHARE' : '';
        const { rows: periodRows } = await client.query(
            `SELECT id, event_id, starts_at, ends_at, location,
                    to_char((starts_at AT TIME ZONE 'Asia/Jakarta')::date, 'YYYY-MM-DD') AS period_start_wib_date,
                    to_char(((ends_at - interval '1 microsecond') AT TIME ZONE 'Asia/Jakarta')::date, 'YYYY-MM-DD') AS period_end_wib_date,
                    (starts_at <= statement_timestamp() AND ends_at > statement_timestamp()) AS is_currently_open,
                    (ends_at <= statement_timestamp()) AS has_ended,
                    (starts_at > statement_timestamp()) AS not_started_yet,
                    to_char((statement_timestamp() AT TIME ZONE 'Asia/Jakarta')::date, 'YYYY-MM-DD') AS today_wib_date
             FROM public.event_periods
             WHERE id = $1
             ${lockSql}`,
            [periodId]
        );
        const period = periodRows[0];
        if (!period) {
            throw new AppError('Periode event tidak ditemukan.', 404);
        }
        return period;
    }

    async function lockEventAndPeriodForShare(client, { eventId, periodId }) {
        const { rows: eventRows } = await client.query(
            `SELECT id, name, is_active
             FROM public.events
             WHERE id = $1
             FOR SHARE`,
            [eventId]
        );
        const event = eventRows[0];
        if (!event) {
            throw new AppError('Event tidak ditemukan.', 404);
        }

        const period = await loadPeriodWibMetadata(client, periodId, { forShare: true });

        return { event, period };
    }

    async function assertActorAuthorizedForSuperadminIdempotent({
        txClient,
        actorId,
        actorSessionId,
    }) {
        if (txClient) {
            return verifyActorInTx(txClient, {
                actorId,
                actorSessionId,
                allowedRoles: ['SUPERADMIN'],
            });
        }

        if (!isValidUuid(actorId) || !isValidUuid(actorSessionId)) {
            throw new AppError('Sesi tidak valid.', 401);
        }

        const { rows } = await db.query(
            `SELECT u.id, u.role, u.is_active, s.revoked_at,
                    (s.expires_at > clock_timestamp()) AS is_unexpired
             FROM public.users u
             JOIN public.user_sessions s ON s.user_id = u.id
             WHERE u.id = $1
               AND s.id = $2`,
            [normalizeUuid(actorId), normalizeUuid(actorSessionId)]
        );
        const row = rows[0];
        if (!row || !row.is_active || row.revoked_at !== null || !row.is_unexpired) {
            throw new AppError('Sesi tidak valid atau telah berakhir.', 401);
        }
        if (row.role !== 'SUPERADMIN') {
            throw new AppError('Anda tidak memiliki izin untuk mengakses resource ini.', 403);
        }
        return null;
    }

    async function createDelivery({ actorId, actorSessionId, idempotencyKey, data } = {}) {
        if (!isValidUuid(data?.period_id)) {
            throw new AppError('Format period_id harus berupa UUID yang valid.', 400);
        }

        const normalizedPeriodId = normalizeUuid(data.period_id);
        const targetDate = data.target_date;
        const dispatchNote = data.dispatch_note ?? null;
        const normalizedSentAt =
            data.sent_at !== null && data.sent_at !== undefined
                ? normalizeInstantForSql(data.sent_at)
                : null;

        const rawItems = Array.isArray(data.items) ? data.items : [];
        const sortedItems = [];
        const seenProducts = new Set();
        for (const item of rawItems) {
            const productId = normalizeUuid(item.product_id);
            if (seenProducts.has(productId)) {
                throw new AppError('Tidak boleh ada product_id duplikat dalam satu pengiriman.', 400);
            }
            seenProducts.add(productId);
            sortedItems.push({
                product_id: productId,
                quantity: Number(item.quantity),
            });
        }
        sortedItems.sort((a, b) =>
            a.product_id < b.product_id ? -1 : a.product_id > b.product_id ? 1 : 0
        );

        const canonicalPayload = {
            period_id: normalizedPeriodId,
            target_date: targetDate,
            dispatch_note: dispatchNote,
            sent_at: normalizedSentAt,
            items: sortedItems,
        };

        let verifiedActor = null;

        try {
            const outcome = await idempotencyService.executeIdempotent({
                actorScope: `user:${normalizeUuid(actorId)}`,
                action: 'STOCK_DELIVERY_CREATE',
                key: idempotencyKey,
                payload: canonicalPayload,
                authorize: async (txClient) => {
                    const actor = await assertActorAuthorizedForSuperadminIdempotent({
                        txClient,
                        actorId,
                        actorSessionId,
                    });
                    if (actor) {
                        verifiedActor = actor;
                    }
                },
                execute: async (client) => {
                  try {
                    const actor =
                        verifiedActor ||
                        (await verifyActorInTx(client, {
                            actorId,
                            actorSessionId,
                            allowedRoles: ['SUPERADMIN'],
                        }));

                    const { rows: prePeriodRows } = await client.query(
                        `SELECT id, event_id
                         FROM public.event_periods
                         WHERE id = $1`,
                        [normalizedPeriodId]
                    );
                    const prePeriod = prePeriodRows[0];
                    if (!prePeriod) {
                        throw new AppError('Periode event tidak ditemukan.', 404);
                    }

                    const { event, period } = await lockEventAndPeriodForShare(client, {
                        eventId: prePeriod.event_id,
                        periodId: prePeriod.id,
                    });

                    if (!event.is_active) {
                        throw new AppError(
                            'Pengiriman stok tidak dapat dibuat karena event tidak aktif.',
                            400
                        );
                    }

                    if (
                        targetDate < period.period_start_wib_date ||
                        targetDate > period.period_end_wib_date
                    ) {
                        throw new AppError(
                            'Tanggal target stok (target_date) berada di luar rentang periode event (WIB).',
                            400
                        );
                    }

                    if (normalizedSentAt !== null) {
                        const { rows: [sentCheck] } = await client.query(
                            `SELECT ($1::timestamptz <= statement_timestamp()) AS not_future`,
                            [normalizedSentAt]
                        );
                        if (!sentCheck || !sentCheck.not_future) {
                            throw new AppError('Waktu kirim (sent_at) tidak boleh di masa depan.', 400);
                        }
                    }

                    const productIds = sortedItems.map((item) => item.product_id);
                    const { rows: productRows } = await client.query(
                        `SELECT id, name, is_active, can_sell_individually
                         FROM public.products
                         WHERE id = ANY($1::uuid[])
                         ORDER BY id ASC
                         FOR SHARE`,
                        [productIds]
                    );

                    const productById = new Map(productRows.map((p) => [p.id, p]));
                    for (const item of sortedItems) {
                        const product = productById.get(item.product_id);
                        if (!product) {
                            throw new AppError(
                                `Produk dengan ID ${item.product_id} tidak ditemukan.`,
                                404
                            );
                        }
                        if (!product.is_active) {
                            throw new AppError(
                                `Produk "${product.name}" tidak aktif dan tidak dapat dikirim ke event.`,
                                400
                            );
                        }
                        if (!product.can_sell_individually) {
                            throw new AppError(
                                `Produk "${product.name}" tidak dapat dijual satuan sehingga tidak dapat dialokasikan ke stok event.`,
                                400
                            );
                        }
                    }

                    for (const item of sortedItems) {
                        await client.query(
                            `INSERT INTO public.event_daily_stocks (
                                period_id, stock_date, product_id, initial_stock, real_time_stock
                             )
                             VALUES ($1, $2::date, $3, 0, 0)
                             ON CONFLICT (period_id, stock_date, product_id) DO NOTHING`,
                            [period.id, targetDate, item.product_id]
                        );
                    }

                    const { rows: lockedStockRows } = await client.query(
                        `SELECT id, period_id, to_char(stock_date, 'YYYY-MM-DD') AS stock_date,
                                product_id, initial_stock, real_time_stock, version
                         FROM public.event_daily_stocks
                         WHERE period_id = $1
                           AND stock_date = $2::date
                           AND product_id = ANY($3::uuid[])
                         ORDER BY stock_date ASC, product_id ASC, id ASC
                         FOR UPDATE`,
                        [period.id, targetDate, productIds]
                    );

                    const stockByProductId = new Map(
                        lockedStockRows.map((row) => [row.product_id, row])
                    );

                    const { rows: [delivery] } = await client.query(
                        `INSERT INTO public.stock_deliveries (
                            period_id, sent_by, sent_at, dispatch_note
                         )
                         VALUES ($1, $2, COALESCE($3::timestamptz, statement_timestamp()), $4)
                         RETURNING version, id, period_id, sent_by, sent_at, dispatch_note, created_at`,
                        [period.id, actor.id, normalizedSentAt, dispatchNote]
                    );

                    const operationKey = `DELIVERY_DISPATCH:${delivery.id}`;
                    const auditItemsSummary = [];

                    for (const item of sortedItems) {
                        const lockedStock = stockByProductId.get(item.product_id);
                        if (!lockedStock) {
                            throw new AppError('Gagal mengunci baris stok harian event.', 500);
                        }

                        const { rows: [insertedItem] } = await client.query(
                            `INSERT INTO public.stock_delivery_items (
                                delivery_id, daily_stock_id, quantity, status
                             )
                             VALUES ($1, $2, $3, 'IN_TRANSIT')
                             RETURNING id, delivery_id, daily_stock_id, quantity, status, version`,
                            [delivery.id, lockedStock.id, item.quantity]
                        );

                        const initialBefore = Number(lockedStock.initial_stock);
                        const initialAfter = initialBefore + item.quantity;
                        const availableBefore = Number(lockedStock.real_time_stock);
                        const availableAfter = availableBefore;

                        await client.query(
                            `UPDATE public.event_daily_stocks
                             SET initial_stock = $1,
                                 version = version + 1,
                                 updated_at = now()
                             WHERE id = $2`,
                            [initialAfter, lockedStock.id]
                        );

                        await client.query(
                            `INSERT INTO public.stock_history (
                                daily_stock_id, delivery_item_id, sale_id, action,
                                initial_before, initial_after, available_before, available_after,
                                actor_id, reason, occurred_at, operation_key
                             )
                             VALUES ($1, $2, NULL, 'DELIVERY_DISPATCH', $3, $4, $5, $6, $7, $8, $9, $10)`,
                            [
                                lockedStock.id,
                                insertedItem.id,
                                initialBefore,
                                initialAfter,
                                availableBefore,
                                availableAfter,
                                actor.id,
                                dispatchNote,
                                delivery.sent_at,
                                operationKey,
                            ]
                        );

                        auditItemsSummary.push({
                            delivery_item_id: insertedItem.id,
                            daily_stock_id: lockedStock.id,
                            product_id: item.product_id,
                            quantity: item.quantity,
                            initial_before: initialBefore,
                            initial_after: initialAfter,
                        });
                    }

                    await auditService.recordAuditLog(client, {
                        actorId: actor.id,
                        action: 'STOCK_DELIVERY_CREATE',
                        entityType: 'STOCK_DELIVERY',
                        entityId: delivery.id,
                        afterData: {
                            period_id: delivery.period_id,
                            target_date: targetDate,
                            sent_at:
                                delivery.sent_at instanceof Date
                                    ? delivery.sent_at.toISOString()
                                    : delivery.sent_at,
                            dispatch_note: delivery.dispatch_note,
                            items: auditItemsSummary,
                            version: Number(delivery.version),
                        },
                        reason: dispatchNote,
                    });

                    const enrichedDelivery = await loadDeliveryById(client, delivery.id);

                    return {
                        statusCode: 201,
                        resourceId: delivery.id,
                        resourceVersion: Number(delivery.version),
                        data: { delivery: enrichedDelivery },
                    };
                  } catch (executeError) {
                    throw mapPgStockError(executeError);
                  }
                },
                loadReplayResponse: async ({ resourceId }) => {
                    const enrichedDelivery = await loadDeliveryById(db, resourceId);
                    return { delivery: enrichedDelivery };
                },
            });

            return outcome;
        } catch (error) {
            throw mapPgStockError(error);
        }
    }

    async function confirmDeliveryItem({ actorId, actorSessionId, itemId, data } = {}) {
        if (!isValidUuid(itemId)) {
            throw new AppError('Format ID item pengiriman tidak valid.', 400);
        }

        const normalizedItemId = normalizeUuid(itemId);
        const expectedVersion = Number(data?.version);
        const rawConfirmationReason = data?.confirmation_reason;
        const confirmationReason =
            typeof rawConfirmationReason === 'string' && rawConfirmationReason.trim().length > 0
                ? rawConfirmationReason.trim()
                : null;
        const normalizedReceivedAt =
            data?.received_at !== null && data?.received_at !== undefined
                ? normalizeInstantForSql(data.received_at)
                : null;

        let client;
        let inTransaction = false;
        let rollbackError;

        try {
            client = await db.pool.connect();
            await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
            inTransaction = true;

            const actor = await verifyActorInTx(client, {
                actorId,
                actorSessionId,
                allowedRoles: ['SUPERADMIN', 'SPG'],
            });

            const { rows: preRows } = await client.query(
                `SELECT sdi.id, sdi.delivery_id, sdi.daily_stock_id,
                        ds.period_id, p.event_id
                 FROM public.stock_delivery_items sdi
                 JOIN public.stock_deliveries sd ON sd.id = sdi.delivery_id
                 JOIN public.event_daily_stocks ds ON ds.id = sdi.daily_stock_id
                 JOIN public.event_periods p ON p.id = ds.period_id
                 WHERE sdi.id = $1`,
                [normalizedItemId]
            );
            const pre = preRows[0];

            if (!pre) {
                if (actor.role === 'SPG') {
                    await eventAssignmentService.verifyActiveEventAssignmentInTx(client, {
                        userId: actor.id,
                    });
                }
                throw new AppError('Item pengiriman stok tidak ditemukan.', 404);
            }

            let period;
            if (actor.role === 'SPG') {
                await eventAssignmentService.verifyActiveEventAssignmentInTx(client, {
                    userId: actor.id,
                    periodId: pre.period_id,
                });
                period = await loadPeriodWibMetadata(client, pre.period_id, { forShare: false });
            } else {
                ({ period } = await lockEventAndPeriodForShare(client, {
                    eventId: pre.event_id,
                    periodId: pre.period_id,
                }));
            }

            const { rows: stockRows } = await client.query(
                `SELECT id, period_id, to_char(stock_date, 'YYYY-MM-DD') AS stock_date,
                        product_id, initial_stock, real_time_stock, version
                 FROM public.event_daily_stocks
                 WHERE id = $1
                 FOR UPDATE`,
                [pre.daily_stock_id]
            );
            const lockedStock = stockRows[0];
            if (!lockedStock) {
                throw new AppError('Data stok harian event tidak ditemukan.', 404);
            }

            await client.query(
                `SELECT id
                 FROM public.stock_deliveries
                 WHERE id = $1
                 FOR SHARE`,
                [pre.delivery_id]
            );

            const { rows: itemRows } = await client.query(
                `SELECT id, delivery_id, daily_stock_id, quantity, status,
                        reported_quantity, review_note,
                        to_char(received_on, 'YYYY-MM-DD') AS received_on,
                        received_at, confirmed_by, confirmed_at, confirmation_reason,
                        cancelled_by, cancelled_at, cancel_reason, version
                 FROM public.stock_delivery_items
                 WHERE id = $1
                 FOR UPDATE`,
                [normalizedItemId]
            );
            const lockedItem = itemRows[0];
            if (!lockedItem) {
                throw new AppError('Item pengiriman stok tidak ditemukan.', 404);
            }

            if (lockedItem.daily_stock_id !== lockedStock.id) {
                throw new AppError(
                    'Target stok harian item pengiriman berubah oleh proses lain. Muat ulang dan coba lagi.',
                    409
                );
            }

            if (lockedItem.status === 'RECEIVED') {
                throw new AppError('Item pengiriman ini sudah dikonfirmasi diterima.', 409);
            }
            if (lockedItem.status === 'NEEDS_REVIEW') {
                throw new AppError(
                    'Item pengiriman berstatus NEEDS_REVIEW dan harus direvisi oleh owner sebelum dikonfirmasi.',
                    409
                );
            }
            if (lockedItem.status === 'CANCELLED') {
                throw new AppError('Item pengiriman yang telah dibatalkan tidak dapat dikonfirmasi.', 409);
            }
            if (lockedItem.status !== 'IN_TRANSIT') {
                throw new AppError('Status item pengiriman tidak valid untuk konfirmasi.', 409);
            }

            if (Number(lockedItem.version) !== expectedVersion) {
                throw new AppError(
                    'Data item pengiriman telah berubah oleh proses lain. Muat ulang dan coba lagi.',
                    409,
                    'STALE_VERSION'
                );
            }

            if (period.not_started_yet) {
                throw new AppError(
                    'Periode event belum dimulai sehingga penerimaan belum dapat dikonfirmasi.',
                    400
                );
            }

            if (lockedStock.stock_date > period.today_wib_date) {
                throw new AppError(
                    'Tanggal target stok berada di masa depan dan belum dapat dikonfirmasi.',
                    400
                );
            }

            const isHistorical = Boolean(
                period.has_ended || lockedStock.stock_date < period.today_wib_date
            );

            if (isHistorical) {
                if (actor.role !== 'SUPERADMIN') {
                    throw new AppError(
                        'Konfirmasi penerimaan historis hanya dapat dilakukan oleh owner (SUPERADMIN).',
                        403
                    );
                }
                if (!confirmationReason) {
                    throw new AppError(
                        'Konfirmasi penerimaan historis wajib menyertakan confirmation_reason.',
                        400
                    );
                }
            }

            if (normalizedReceivedAt !== null) {
                const { rows: [receivedAtCheck] } = await client.query(
                    `SELECT
                        ($1::timestamptz <= statement_timestamp()) AS not_future,
                        ($1::timestamptz >= $2::timestamptz AND $1::timestamptz < $3::timestamptz) AS inside_period,
                        to_char(($1::timestamptz AT TIME ZONE 'Asia/Jakarta')::date, 'YYYY-MM-DD') AS received_wib_date`,
                    [normalizedReceivedAt, period.starts_at, period.ends_at]
                );
                if (!receivedAtCheck || !receivedAtCheck.not_future) {
                    throw new AppError('Waktu penerimaan (received_at) tidak boleh di masa depan.', 400);
                }
                if (!receivedAtCheck.inside_period) {
                    throw new AppError(
                        'Waktu penerimaan (received_at) harus berada dalam rentang periode event.',
                        400
                    );
                }
                if (receivedAtCheck.received_wib_date !== lockedStock.stock_date) {
                    throw new AppError(
                        'Tanggal WIB dari received_at harus sesuai dengan stock_date item pengiriman.',
                        400
                    );
                }
            }

            const receivedOn = lockedStock.stock_date;
            const availableBefore = Number(lockedStock.real_time_stock);
            const availableAfter = availableBefore + Number(lockedItem.quantity);
            const initialBefore = Number(lockedStock.initial_stock);

            await client.query(
                `UPDATE public.event_daily_stocks
                 SET real_time_stock = $1,
                     version = version + 1,
                     updated_at = now()
                 WHERE id = $2`,
                [availableAfter, lockedStock.id]
            );

            const receivedAtExpr = isHistorical
                ? '$3::timestamptz'
                : 'COALESCE($3::timestamptz, statement_timestamp())';

            const { rows: [updatedItem] } = await client.query(
                `UPDATE public.stock_delivery_items
                 SET status = 'RECEIVED',
                     received_on = $2::date,
                     received_at = ${receivedAtExpr},
                     confirmed_by = $4,
                     confirmed_at = statement_timestamp(),
                     confirmation_reason = $5,
                     version = version + 1,
                     updated_at = now()
                 WHERE id = $1
                 RETURNING id, delivery_id, daily_stock_id, quantity, status,
                           reported_quantity, review_note,
                           to_char(received_on, 'YYYY-MM-DD') AS received_on,
                           received_at, confirmed_by, confirmed_at, confirmation_reason,
                           cancelled_by, cancelled_at, cancel_reason, version`,
                [
                    lockedItem.id,
                    receivedOn,
                    normalizedReceivedAt,
                    actor.id,
                    confirmationReason,
                ]
            );

            await client.query(
                `INSERT INTO public.stock_history (
                    daily_stock_id, delivery_item_id, sale_id, action,
                    initial_before, initial_after, available_before, available_after,
                    actor_id, reason, occurred_at, operation_key
                 )
                 VALUES ($1, $2, NULL, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
                [
                    lockedStock.id,
                    lockedItem.id,
                    isHistorical ? 'DELIVERY_RECEIVE_HISTORICAL' : 'DELIVERY_RECEIVE',
                    initialBefore,
                    initialBefore,
                    availableBefore,
                    availableAfter,
                    actor.id,
                    confirmationReason,
                    updatedItem.confirmed_at,
                    `DELIVERY_RECEIVE:${lockedItem.id}`,
                ]
            );

            await auditService.recordAuditLog(client, {
                actorId: actor.id,
                action: isHistorical
                    ? 'STOCK_DELIVERY_ITEM_CONFIRM_HISTORICAL'
                    : 'STOCK_DELIVERY_ITEM_CONFIRM',
                entityType: 'STOCK_DELIVERY_ITEM',
                entityId: updatedItem.id,
                beforeData: buildDeliveryItemAuditSnapshot(lockedItem),
                afterData: buildDeliveryItemAuditSnapshot(updatedItem),
                reason: confirmationReason,
            });

            const enriched = await loadDeliveryItemById(client, updatedItem.id);

            await client.query('COMMIT');
            inTransaction = false;

            return enriched;
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw mapPgStockError(error);
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }
    }

    async function reportDeliveryItemDiscrepancy({ actorId, actorSessionId, itemId, data } = {}) {
        if (!isValidUuid(itemId)) {
            throw new AppError('Format ID item pengiriman tidak valid.', 400);
        }

        const normalizedItemId = normalizeUuid(itemId);
        const expectedVersion = Number(data?.version);
        const reportedQuantity = Number(data?.reported_quantity);
        const reviewNote = String(data?.review_note || '').trim();

        let client;
        let inTransaction = false;
        let rollbackError;

        try {
            client = await db.pool.connect();
            await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
            inTransaction = true;

            const actor = await verifyActorInTx(client, {
                actorId,
                actorSessionId,
                allowedRoles: ['SUPERADMIN', 'SPG'],
            });

            const { rows: preRows } = await client.query(
                `SELECT sdi.id, sdi.delivery_id, sdi.daily_stock_id,
                        ds.period_id, p.event_id
                 FROM public.stock_delivery_items sdi
                 JOIN public.event_daily_stocks ds ON ds.id = sdi.daily_stock_id
                 JOIN public.event_periods p ON p.id = ds.period_id
                 WHERE sdi.id = $1`,
                [normalizedItemId]
            );
            const pre = preRows[0];

            if (!pre) {
                if (actor.role === 'SPG') {
                    await eventAssignmentService.verifyActiveEventAssignmentInTx(client, {
                        userId: actor.id,
                    });
                }
                throw new AppError('Item pengiriman stok tidak ditemukan.', 404);
            }

            let period;
            if (actor.role === 'SPG') {
                await eventAssignmentService.verifyActiveEventAssignmentInTx(client, {
                    userId: actor.id,
                    periodId: pre.period_id,
                });
                period = await loadPeriodWibMetadata(client, pre.period_id, { forShare: false });
            } else {
                ({ period } = await lockEventAndPeriodForShare(client, {
                    eventId: pre.event_id,
                    periodId: pre.period_id,
                }));
            }

            const { rows: stockRows } = await client.query(
                `SELECT id, to_char(stock_date, 'YYYY-MM-DD') AS stock_date
                 FROM public.event_daily_stocks
                 WHERE id = $1
                 FOR SHARE`,
                [pre.daily_stock_id]
            );
            const lockedStock = stockRows[0];
            if (!lockedStock) {
                throw new AppError('Data stok harian event tidak ditemukan.', 404);
            }

            await client.query(
                `SELECT id
                 FROM public.stock_deliveries
                 WHERE id = $1
                 FOR SHARE`,
                [pre.delivery_id]
            );

            const { rows: itemRows } = await client.query(
                `SELECT id, delivery_id, daily_stock_id, quantity, status,
                        reported_quantity, review_note,
                        to_char(received_on, 'YYYY-MM-DD') AS received_on,
                        received_at, confirmed_by, confirmed_at, confirmation_reason,
                        cancelled_by, cancelled_at, cancel_reason, version
                 FROM public.stock_delivery_items
                 WHERE id = $1
                 FOR UPDATE`,
                [normalizedItemId]
            );
            const lockedItem = itemRows[0];
            if (!lockedItem) {
                throw new AppError('Item pengiriman stok tidak ditemukan.', 404);
            }

            if (lockedItem.daily_stock_id !== lockedStock.id) {
                throw new AppError(
                    'Target stok harian item pengiriman berubah oleh proses lain. Muat ulang dan coba lagi.',
                    409
                );
            }

            if (lockedItem.status !== 'IN_TRANSIT') {
                throw new AppError(
                    'Laporan selisih hanya dapat dikirim saat item berstatus IN_TRANSIT.',
                    409
                );
            }

            if (Number(lockedItem.version) !== expectedVersion) {
                throw new AppError(
                    'Data item pengiriman telah berubah oleh proses lain. Muat ulang dan coba lagi.',
                    409,
                    'STALE_VERSION'
                );
            }

            if (period.not_started_yet) {
                throw new AppError(
                    'Periode event belum dimulai sehingga selisih belum dapat dilaporkan.',
                    400
                );
            }

            if (actor.role === 'SPG' && lockedStock.stock_date > period.today_wib_date) {
                throw new AppError(
                    'Tanggal target stok berada di masa depan dan belum dapat dilaporkan.',
                    400
                );
            }

            if (actor.role === 'SPG' && lockedStock.stock_date < period.today_wib_date) {
                throw new AppError(
                    'SPG hanya dapat melaporkan selisih pengiriman untuk tanggal hari ini (WIB). Hubungi owner untuk tindakan historis.',
                    403
                );
            }

            const { rows: [updatedItem] } = await client.query(
                `UPDATE public.stock_delivery_items
                 SET status = 'NEEDS_REVIEW',
                     reported_quantity = $2,
                     review_note = $3,
                     version = version + 1,
                     updated_at = now()
                 WHERE id = $1
                 RETURNING id, delivery_id, daily_stock_id, quantity, status,
                           reported_quantity, review_note,
                           to_char(received_on, 'YYYY-MM-DD') AS received_on,
                           received_at, confirmed_by, confirmed_at, confirmation_reason,
                           cancelled_by, cancelled_at, cancel_reason, version`,
                [lockedItem.id, reportedQuantity, reviewNote]
            );

            await auditService.recordAuditLog(client, {
                actorId: actor.id,
                action: 'STOCK_DELIVERY_ITEM_REPORT_DISCREPANCY',
                entityType: 'STOCK_DELIVERY_ITEM',
                entityId: updatedItem.id,
                beforeData: buildDeliveryItemAuditSnapshot(lockedItem),
                afterData: buildDeliveryItemAuditSnapshot(updatedItem),
                reason: reviewNote,
            });

            const enriched = await loadDeliveryItemById(client, updatedItem.id);

            await client.query('COMMIT');
            inTransaction = false;

            return enriched;
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw mapPgStockError(error);
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }
    }

    async function reviseDeliveryItem({ actorId, actorSessionId, itemId, data } = {}) {
        if (!isValidUuid(itemId)) {
            throw new AppError('Format ID item pengiriman tidak valid.', 400);
        }

        const normalizedItemId = normalizeUuid(itemId);
        const expectedVersion = Number(data?.version);
        const newQuantity = Number(data?.quantity);
        const reason = String(data?.reason || '').trim();

        let client;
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

            const { rows: preRows } = await client.query(
                `SELECT sdi.id, sdi.delivery_id, sdi.daily_stock_id,
                        ds.period_id, p.event_id
                 FROM public.stock_delivery_items sdi
                 JOIN public.event_daily_stocks ds ON ds.id = sdi.daily_stock_id
                 JOIN public.event_periods p ON p.id = ds.period_id
                 WHERE sdi.id = $1`,
                [normalizedItemId]
            );
            const pre = preRows[0];
            if (!pre) {
                throw new AppError('Item pengiriman stok tidak ditemukan.', 404);
            }

            await lockEventAndPeriodForShare(client, {
                eventId: pre.event_id,
                periodId: pre.period_id,
            });

            const { rows: stockRows } = await client.query(
                `SELECT id, initial_stock, real_time_stock, version
                 FROM public.event_daily_stocks
                 WHERE id = $1
                 FOR UPDATE`,
                [pre.daily_stock_id]
            );
            const lockedStock = stockRows[0];
            if (!lockedStock) {
                throw new AppError('Data stok harian event tidak ditemukan.', 404);
            }

            await client.query(
                `SELECT id
                 FROM public.stock_deliveries
                 WHERE id = $1
                 FOR SHARE`,
                [pre.delivery_id]
            );

            const { rows: itemRows } = await client.query(
                `SELECT id, delivery_id, daily_stock_id, quantity, status,
                        reported_quantity, review_note,
                        to_char(received_on, 'YYYY-MM-DD') AS received_on,
                        received_at, confirmed_by, confirmed_at, confirmation_reason,
                        cancelled_by, cancelled_at, cancel_reason, version
                 FROM public.stock_delivery_items
                 WHERE id = $1
                 FOR UPDATE`,
                [normalizedItemId]
            );
            const lockedItem = itemRows[0];
            if (!lockedItem) {
                throw new AppError('Item pengiriman stok tidak ditemukan.', 404);
            }

            if (lockedItem.daily_stock_id !== lockedStock.id) {
                throw new AppError(
                    'Target stok harian item pengiriman berubah oleh proses lain. Muat ulang dan coba lagi.',
                    409
                );
            }

            if (lockedItem.status !== 'NEEDS_REVIEW') {
                throw new AppError(
                    'Revisi item pengiriman hanya dapat dilakukan pada status NEEDS_REVIEW.',
                    409
                );
            }

            if (Number(lockedItem.version) !== expectedVersion) {
                throw new AppError(
                    'Data item pengiriman telah berubah oleh proses lain. Muat ulang dan coba lagi.',
                    409,
                    'STALE_VERSION'
                );
            }

            const oldQuantity = Number(lockedItem.quantity);
            const delta = newQuantity - oldQuantity;
            const initialBefore = Number(lockedStock.initial_stock);
            const initialAfter = initialBefore + delta;
            if (initialAfter < 0) {
                throw new AppError(
                    'Revisi jumlah tidak dapat diterapkan karena akan membuat alokasi stok harian menjadi negatif.',
                    409
                );
            }

            const availableBefore = Number(lockedStock.real_time_stock);

            await client.query(
                `UPDATE public.event_daily_stocks
                 SET initial_stock = $1,
                     version = version + 1,
                     updated_at = now()
                 WHERE id = $2`,
                [initialAfter, lockedStock.id]
            );

            const { rows: [updatedItem] } = await client.query(
                `UPDATE public.stock_delivery_items
                 SET quantity = $2,
                     status = 'IN_TRANSIT',
                     reported_quantity = NULL,
                     review_note = NULL,
                     version = version + 1,
                     updated_at = now()
                 WHERE id = $1
                 RETURNING id, delivery_id, daily_stock_id, quantity, status,
                           reported_quantity, review_note,
                           to_char(received_on, 'YYYY-MM-DD') AS received_on,
                           received_at, confirmed_by, confirmed_at, confirmation_reason,
                           cancelled_by, cancelled_at, cancel_reason, version, updated_at`,
                [lockedItem.id, newQuantity]
            );

            await client.query(
                `INSERT INTO public.stock_history (
                    daily_stock_id, delivery_item_id, sale_id, action,
                    initial_before, initial_after, available_before, available_after,
                    actor_id, reason, occurred_at, operation_key
                 )
                 VALUES ($1, $2, NULL, 'DELIVERY_REVISE', $3, $4, $5, $6, $7, $8, statement_timestamp(), $9)`,
                [
                    lockedStock.id,
                    lockedItem.id,
                    initialBefore,
                    initialAfter,
                    availableBefore,
                    availableBefore,
                    actor.id,
                    reason,
                    `DELIVERY_REVISE:${lockedItem.id}:v${updatedItem.version}`,
                ]
            );

            await auditService.recordAuditLog(client, {
                actorId: actor.id,
                action: 'STOCK_DELIVERY_ITEM_REVISE',
                entityType: 'STOCK_DELIVERY_ITEM',
                entityId: updatedItem.id,
                beforeData: buildDeliveryItemAuditSnapshot(lockedItem),
                afterData: buildDeliveryItemAuditSnapshot(updatedItem),
                reason,
            });

            const enriched = await loadDeliveryItemById(client, updatedItem.id);

            await client.query('COMMIT');
            inTransaction = false;

            return enriched;
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw mapPgStockError(error);
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }
    }

    async function cancelDeliveryItem({ actorId, actorSessionId, itemId, data } = {}) {
        if (!isValidUuid(itemId)) {
            throw new AppError('Format ID item pengiriman tidak valid.', 400);
        }

        const normalizedItemId = normalizeUuid(itemId);
        const expectedVersion = Number(data?.version);
        const cancelReason = String(data?.cancel_reason || '').trim();

        let client;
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

            const { rows: preRows } = await client.query(
                `SELECT sdi.id, sdi.delivery_id, sdi.daily_stock_id,
                        ds.period_id, p.event_id
                 FROM public.stock_delivery_items sdi
                 JOIN public.event_daily_stocks ds ON ds.id = sdi.daily_stock_id
                 JOIN public.event_periods p ON p.id = ds.period_id
                 WHERE sdi.id = $1`,
                [normalizedItemId]
            );
            const pre = preRows[0];
            if (!pre) {
                throw new AppError('Item pengiriman stok tidak ditemukan.', 404);
            }

            await lockEventAndPeriodForShare(client, {
                eventId: pre.event_id,
                periodId: pre.period_id,
            });

            const { rows: stockRows } = await client.query(
                `SELECT id, initial_stock, real_time_stock, version
                 FROM public.event_daily_stocks
                 WHERE id = $1
                 FOR UPDATE`,
                [pre.daily_stock_id]
            );
            const lockedStock = stockRows[0];
            if (!lockedStock) {
                throw new AppError('Data stok harian event tidak ditemukan.', 404);
            }

            await client.query(
                `SELECT id
                 FROM public.stock_deliveries
                 WHERE id = $1
                 FOR SHARE`,
                [pre.delivery_id]
            );

            const { rows: itemRows } = await client.query(
                `SELECT id, delivery_id, daily_stock_id, quantity, status,
                        reported_quantity, review_note,
                        to_char(received_on, 'YYYY-MM-DD') AS received_on,
                        received_at, confirmed_by, confirmed_at, confirmation_reason,
                        cancelled_by, cancelled_at, cancel_reason, version
                 FROM public.stock_delivery_items
                 WHERE id = $1
                 FOR UPDATE`,
                [normalizedItemId]
            );
            const lockedItem = itemRows[0];
            if (!lockedItem) {
                throw new AppError('Item pengiriman stok tidak ditemukan.', 404);
            }

            if (lockedItem.daily_stock_id !== lockedStock.id) {
                throw new AppError(
                    'Target stok harian item pengiriman berubah oleh proses lain. Muat ulang dan coba lagi.',
                    409
                );
            }

            if (lockedItem.status === 'RECEIVED') {
                throw new AppError(
                    'Item pengiriman yang sudah diterima bersifat immutable dan tidak dapat dibatalkan melalui alur pending.',
                    409
                );
            }
            if (lockedItem.status === 'CANCELLED') {
                throw new AppError('Item pengiriman ini sudah dibatalkan.', 409);
            }
            if (lockedItem.status !== 'IN_TRANSIT' && lockedItem.status !== 'NEEDS_REVIEW') {
                throw new AppError('Status item pengiriman tidak dapat dibatalkan.', 409);
            }

            if (Number(lockedItem.version) !== expectedVersion) {
                throw new AppError(
                    'Data item pengiriman telah berubah oleh proses lain. Muat ulang dan coba lagi.',
                    409,
                    'STALE_VERSION'
                );
            }

            const initialBefore = Number(lockedStock.initial_stock);
            const initialAfter = initialBefore - Number(lockedItem.quantity);
            if (initialAfter < 0) {
                throw new AppError(
                    'Pembatalan gagal karena alokasi stok harian akan menjadi negatif.',
                    409
                );
            }
            const availableBefore = Number(lockedStock.real_time_stock);

            await client.query(
                `UPDATE public.event_daily_stocks
                 SET initial_stock = $1,
                     version = version + 1,
                     updated_at = now()
                 WHERE id = $2`,
                [initialAfter, lockedStock.id]
            );

            const { rows: [updatedItem] } = await client.query(
                `UPDATE public.stock_delivery_items
                 SET status = 'CANCELLED',
                     cancelled_by = $2,
                     cancelled_at = statement_timestamp(),
                     cancel_reason = $3,
                     version = version + 1,
                     updated_at = now()
                 WHERE id = $1
                 RETURNING id, delivery_id, daily_stock_id, quantity, status,
                           reported_quantity, review_note,
                           to_char(received_on, 'YYYY-MM-DD') AS received_on,
                           received_at, confirmed_by, confirmed_at, confirmation_reason,
                           cancelled_by, cancelled_at, cancel_reason, version`,
                [lockedItem.id, actor.id, cancelReason]
            );

            await client.query(
                `INSERT INTO public.stock_history (
                    daily_stock_id, delivery_item_id, sale_id, action,
                    initial_before, initial_after, available_before, available_after,
                    actor_id, reason, occurred_at, operation_key
                 )
                 VALUES ($1, $2, NULL, 'DELIVERY_CANCEL', $3, $4, $5, $6, $7, $8, $9, $10)`,
                [
                    lockedStock.id,
                    lockedItem.id,
                    initialBefore,
                    initialAfter,
                    availableBefore,
                    availableBefore,
                    actor.id,
                    cancelReason,
                    updatedItem.cancelled_at,
                    `DELIVERY_CANCEL:${lockedItem.id}`,
                ]
            );

            await auditService.recordAuditLog(client, {
                actorId: actor.id,
                action: 'STOCK_DELIVERY_ITEM_CANCEL',
                entityType: 'STOCK_DELIVERY_ITEM',
                entityId: updatedItem.id,
                beforeData: buildDeliveryItemAuditSnapshot(lockedItem),
                afterData: buildDeliveryItemAuditSnapshot(updatedItem),
                reason: cancelReason,
            });

            const enriched = await loadDeliveryItemById(client, updatedItem.id);

            await client.query('COMMIT');
            inTransaction = false;

            return enriched;
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw mapPgStockError(error);
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }
    }

    async function rescheduleDeliveryItem({ actorId, actorSessionId, itemId, data } = {}) {
        if (!isValidUuid(itemId)) {
            throw new AppError('Format ID item pengiriman tidak valid.', 400);
        }

        const normalizedItemId = normalizeUuid(itemId);
        const expectedVersion = Number(data?.version);
        const targetDate = data?.target_date;
        const reason = String(data?.reason || '').trim();

        let client;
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

            const { rows: preRows } = await client.query(
                `SELECT sdi.id, sdi.delivery_id, sdi.daily_stock_id,
                        ds.period_id, ds.product_id,
                        to_char(ds.stock_date, 'YYYY-MM-DD') AS old_stock_date,
                        p.event_id
                 FROM public.stock_delivery_items sdi
                 JOIN public.event_daily_stocks ds ON ds.id = sdi.daily_stock_id
                 JOIN public.event_periods p ON p.id = ds.period_id
                 WHERE sdi.id = $1`,
                [normalizedItemId]
            );
            const pre = preRows[0];
            if (!pre) {
                throw new AppError('Item pengiriman stok tidak ditemukan.', 404);
            }

            const { period } = await lockEventAndPeriodForShare(client, {
                eventId: pre.event_id,
                periodId: pre.period_id,
            });

            if (targetDate < period.period_start_wib_date || targetDate > period.period_end_wib_date) {
                throw new AppError(
                    'Tanggal target baru berada di luar rentang periode event yang sama (WIB).',
                    400
                );
            }

            if (targetDate === pre.old_stock_date) {
                throw new AppError(
                    'Tanggal target baru harus berbeda dari tanggal target item saat ini.',
                    400
                );
            }

            await client.query(
                `INSERT INTO public.event_daily_stocks (
                    period_id, stock_date, product_id, initial_stock, real_time_stock
                 )
                 VALUES ($1, $2::date, $3, 0, 0)
                 ON CONFLICT (period_id, stock_date, product_id) DO NOTHING`,
                [pre.period_id, targetDate, pre.product_id]
            );

            const targetDates = [pre.old_stock_date, targetDate].sort();
            const { rows: lockedStockRows } = await client.query(
                `SELECT id, period_id, to_char(stock_date, 'YYYY-MM-DD') AS stock_date,
                        product_id, initial_stock, real_time_stock, version
                 FROM public.event_daily_stocks
                 WHERE period_id = $1
                   AND product_id = $2
                   AND stock_date = ANY($3::date[])
                 ORDER BY stock_date ASC, product_id ASC, id ASC
                 FOR UPDATE`,
                [pre.period_id, pre.product_id, targetDates]
            );

            const originStock = lockedStockRows.find((r) => r.id === pre.daily_stock_id);
            const destStock = lockedStockRows.find((r) => r.stock_date === targetDate);
            if (!originStock || !destStock) {
                throw new AppError('Data stok harian asal atau tujuan tidak ditemukan.', 404);
            }

            await client.query(
                `SELECT id
                 FROM public.stock_deliveries
                 WHERE id = $1
                 FOR SHARE`,
                [pre.delivery_id]
            );

            const { rows: itemRows } = await client.query(
                `SELECT id, delivery_id, daily_stock_id, quantity, status,
                        reported_quantity, review_note,
                        to_char(received_on, 'YYYY-MM-DD') AS received_on,
                        received_at, confirmed_by, confirmed_at, confirmation_reason,
                        cancelled_by, cancelled_at, cancel_reason, version
                 FROM public.stock_delivery_items
                 WHERE id = $1
                 FOR UPDATE`,
                [normalizedItemId]
            );
            const lockedItem = itemRows[0];
            if (!lockedItem) {
                throw new AppError('Item pengiriman stok tidak ditemukan.', 404);
            }

            if (lockedItem.daily_stock_id !== originStock.id) {
                throw new AppError(
                    'Target stok harian item pengiriman berubah oleh proses lain. Muat ulang dan coba lagi.',
                    409
                );
            }

            if (lockedItem.status === 'RECEIVED') {
                throw new AppError(
                    'Item pengiriman yang sudah diterima bersifat immutable dan tidak dapat dipindahkan tanggalnya.',
                    409
                );
            }
            if (lockedItem.status === 'CANCELLED') {
                throw new AppError(
                    'Item pengiriman yang telah dibatalkan tidak dapat dipindahkan tanggalnya.',
                    409
                );
            }
            if (lockedItem.status !== 'IN_TRANSIT' && lockedItem.status !== 'NEEDS_REVIEW') {
                throw new AppError('Status item pengiriman tidak dapat dipindahkan tanggalnya.', 409);
            }

            if (Number(lockedItem.version) !== expectedVersion) {
                throw new AppError(
                    'Data item pengiriman telah berubah oleh proses lain. Muat ulang dan coba lagi.',
                    409,
                    'STALE_VERSION'
                );
            }

            const { rows: siblingRows } = await client.query(
                `SELECT id
                 FROM public.stock_delivery_items
                 WHERE delivery_id = $1
                   AND daily_stock_id = $2
                   AND id <> $3`,
                [lockedItem.delivery_id, destStock.id, lockedItem.id]
            );
            if (siblingRows.length > 0) {
                throw new AppError(
                    'Pengiriman ini sudah memiliki item untuk produk dan tanggal tujuan tersebut.',
                    409
                );
            }

            const qty = Number(lockedItem.quantity);
            const originInitialBefore = Number(originStock.initial_stock);
            const originInitialAfter = originInitialBefore - qty;
            if (originInitialAfter < 0) {
                throw new AppError(
                    'Pemindahan gagal karena alokasi stok harian asal akan menjadi negatif.',
                    409
                );
            }
            const originAvailable = Number(originStock.real_time_stock);

            const destInitialBefore = Number(destStock.initial_stock);
            const destInitialAfter = destInitialBefore + qty;
            const destAvailable = Number(destStock.real_time_stock);

            await client.query(
                `UPDATE public.event_daily_stocks
                 SET initial_stock = $1,
                     version = version + 1,
                     updated_at = now()
                 WHERE id = $2`,
                [originInitialAfter, originStock.id]
            );

            await client.query(
                `UPDATE public.event_daily_stocks
                 SET initial_stock = $1,
                     version = version + 1,
                     updated_at = now()
                 WHERE id = $2`,
                [destInitialAfter, destStock.id]
            );

            const { rows: [updatedItem] } = await client.query(
                `UPDATE public.stock_delivery_items
                 SET daily_stock_id = $2,
                     version = version + 1,
                     updated_at = now()
                 WHERE id = $1
                 RETURNING id, delivery_id, daily_stock_id, quantity, status,
                           reported_quantity, review_note,
                           to_char(received_on, 'YYYY-MM-DD') AS received_on,
                           received_at, confirmed_by, confirmed_at, confirmation_reason,
                           cancelled_by, cancelled_at, cancel_reason, version`,
                [lockedItem.id, destStock.id]
            );

            const operationKey = `DELIVERY_RESCHEDULE:${lockedItem.id}:v${updatedItem.version}`;

            await client.query(
                `INSERT INTO public.stock_history (
                    daily_stock_id, delivery_item_id, sale_id, action,
                    initial_before, initial_after, available_before, available_after,
                    actor_id, reason, occurred_at, operation_key
                 )
                 VALUES
                    ($1, $2, NULL, 'DELIVERY_RESCHEDULE_OUT', $3, $4, $5, $5, $6, $7, statement_timestamp(), $8),
                    ($9, $2, NULL, 'DELIVERY_RESCHEDULE_IN', $10, $11, $12, $12, $6, $7, statement_timestamp(), $8)`,
                [
                    originStock.id,
                    lockedItem.id,
                    originInitialBefore,
                    originInitialAfter,
                    originAvailable,
                    actor.id,
                    reason,
                    operationKey,
                    destStock.id,
                    destInitialBefore,
                    destInitialAfter,
                    destAvailable,
                ]
            );

            await auditService.recordAuditLog(client, {
                actorId: actor.id,
                action: 'STOCK_DELIVERY_ITEM_RESCHEDULE',
                entityType: 'STOCK_DELIVERY_ITEM',
                entityId: updatedItem.id,
                beforeData: {
                    ...buildDeliveryItemAuditSnapshot(lockedItem),
                    stock_date: originStock.stock_date,
                },
                afterData: {
                    ...buildDeliveryItemAuditSnapshot(updatedItem),
                    stock_date: destStock.stock_date,
                },
                reason,
            });

            const deliveryItem = await loadDeliveryItemById(client, updatedItem.id);
            const originDailyStock = await loadDailyStockById(client, originStock.id);
            const destinationDailyStock = await loadDailyStockById(client, destStock.id);

            await client.query('COMMIT');
            inTransaction = false;

            return {
                delivery_item: deliveryItem,
                origin_daily_stock: originDailyStock,
                destination_daily_stock: destinationDailyStock,
            };
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw mapPgStockError(error);
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }
    }

    async function correctDailyStock({ actorId, actorSessionId, dailyStockId, data } = {}) {
        if (!isValidUuid(dailyStockId)) {
            throw new AppError('Format ID stok harian tidak valid.', 400);
        }

        const normalizedStockId = normalizeUuid(dailyStockId);
        const expectedVersion = Number(data?.version);
        const reason = String(data?.reason || '').trim();

        let client;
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

            const { rows: preRows } = await client.query(
                `SELECT ds.id, ds.period_id, p.event_id
                 FROM public.event_daily_stocks ds
                 JOIN public.event_periods p ON p.id = ds.period_id
                 WHERE ds.id = $1`,
                [normalizedStockId]
            );
            const pre = preRows[0];
            if (!pre) {
                throw new AppError('Stok harian event tidak ditemukan.', 404);
            }

            await lockEventAndPeriodForShare(client, {
                eventId: pre.event_id,
                periodId: pre.period_id,
            });

            const { rows: stockRows } = await client.query(
                `SELECT id, period_id, to_char(stock_date, 'YYYY-MM-DD') AS stock_date,
                        product_id, initial_stock, real_time_stock, version
                 FROM public.event_daily_stocks
                 WHERE id = $1
                 FOR UPDATE`,
                [normalizedStockId]
            );
            const lockedStock = stockRows[0];
            if (!lockedStock) {
                throw new AppError('Stok harian event tidak ditemukan.', 404);
            }

            if (Number(lockedStock.version) !== expectedVersion) {
                throw new AppError(
                    'Data stok harian telah berubah oleh proses lain. Muat ulang dan coba lagi.',
                    409,
                    'STALE_VERSION'
                );
            }

            const initialBefore = Number(lockedStock.initial_stock);
            const availableBefore = Number(lockedStock.real_time_stock);
            const initialAfter =
                data.initial_stock !== undefined ? Number(data.initial_stock) : initialBefore;
            const availableAfter =
                data.real_time_stock !== undefined
                    ? Number(data.real_time_stock)
                    : availableBefore;

            if (initialAfter < 0 || availableAfter < 0) {
                throw new AppError('Saldo stok hasil koreksi tidak boleh negatif.', 400);
            }

            if (initialAfter === initialBefore && availableAfter === availableBefore) {
                throw new AppError('Nilai koreksi stok sama dengan saldo saat ini.', 400);
            }

            const { rows: [updatedStock] } = await client.query(
                `UPDATE public.event_daily_stocks
                 SET initial_stock = $2,
                     real_time_stock = $3,
                     version = version + 1,
                     updated_at = now()
                 WHERE id = $1
                 RETURNING id, period_id, to_char(stock_date, 'YYYY-MM-DD') AS stock_date,
                           product_id, initial_stock, real_time_stock, version`,
                [lockedStock.id, initialAfter, availableAfter]
            );

            await client.query(
                `INSERT INTO public.stock_history (
                    daily_stock_id, delivery_item_id, sale_id, action,
                    initial_before, initial_after, available_before, available_after,
                    actor_id, reason, occurred_at, operation_key
                 )
                 VALUES ($1, NULL, NULL, 'STOCK_CORRECTION', $2, $3, $4, $5, $6, $7, statement_timestamp(), $8)`,
                [
                    lockedStock.id,
                    initialBefore,
                    initialAfter,
                    availableBefore,
                    availableAfter,
                    actor.id,
                    reason,
                    `STOCK_CORRECTION:${lockedStock.id}:v${updatedStock.version}`,
                ]
            );

            await auditService.recordAuditLog(client, {
                actorId: actor.id,
                action: 'EVENT_DAILY_STOCK_CORRECT',
                entityType: 'EVENT_DAILY_STOCK',
                entityId: updatedStock.id,
                beforeData: buildDailyStockAuditSnapshot(lockedStock),
                afterData: buildDailyStockAuditSnapshot(updatedStock),
                reason,
            });

            const enriched = await loadDailyStockById(client, updatedStock.id);

            await client.query('COMMIT');
            inTransaction = false;

            return enriched;
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw mapPgStockError(error);
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }
    }

    async function listDailyStocks({
        page = 1,
        limit = 20,
        periodId,
        productId,
        stockDate,
        fromDate,
        toDate,
        sortBy = 'stock_date',
        sortOrder = 'DESC',
        enforcedPeriodId,
    } = {}) {
        let effectivePeriodId = periodId !== undefined ? normalizeUuid(periodId) : undefined;
        if (enforcedPeriodId !== undefined) {
            const normalizedEnforced = normalizeUuid(enforcedPeriodId);
            if (effectivePeriodId !== undefined && effectivePeriodId !== normalizedEnforced) {
                throw new AppError(
                    'Anda tidak memiliki izin mengakses data stok periode event lain.',
                    403
                );
            }
            effectivePeriodId = normalizedEnforced;
        }

        const conditions = [];
        const params = [];

        if (effectivePeriodId !== undefined) {
            params.push(effectivePeriodId);
            conditions.push(`ds.period_id = $${params.length}`);
        }
        if (productId !== undefined) {
            params.push(normalizeUuid(productId));
            conditions.push(`ds.product_id = $${params.length}`);
        }
        if (stockDate !== undefined) {
            params.push(stockDate);
            conditions.push(`ds.stock_date = $${params.length}::date`);
        }
        if (fromDate !== undefined) {
            params.push(fromDate);
            conditions.push(`ds.stock_date >= $${params.length}::date`);
        }
        if (toDate !== undefined) {
            params.push(toDate);
            conditions.push(`ds.stock_date <= $${params.length}::date`);
        }

        const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
        const { orderClause } = resolveWhitelistedSort({
            sortBy,
            sortOrder,
            allowedColumns: DAILY_STOCK_SORT_COLUMNS,
            defaultSortBy: 'stock_date',
            defaultSortOrder: 'DESC',
            tieBreakerSql: 'ds.id ASC',
        });

        const { rows: [countRow] } = await db.query(
            `SELECT count(*)::int AS total
             FROM public.event_daily_stocks ds
             ${whereClause}`,
            params
        );
        const total = countRow ? countRow.total : 0;

        const offset = (page - 1) * limit;
        const { rows } = await db.query(
            `SELECT ds.id, ds.period_id, p.event_id, e.name AS event_name,
                    p.location AS period_location,
                    to_char(ds.stock_date, 'YYYY-MM-DD') AS stock_date,
                    ds.product_id, pr.name AS product_name,
                    pr.retail_price,
                    pc.name AS category_name,
                    img.url AS primary_image_url,
                    ds.initial_stock, ds.real_time_stock, ds.version,
                    ds.created_at, ds.updated_at
             FROM public.event_daily_stocks ds
             JOIN public.event_periods p ON p.id = ds.period_id
             JOIN public.events e ON e.id = p.event_id
             JOIN public.products pr ON pr.id = ds.product_id
             LEFT JOIN public.product_categories pc ON pc.id = pr.product_category_id
             LEFT JOIN LATERAL (
                 SELECT pi.url
                 FROM public.product_images pi
                 WHERE pi.product_id = pr.id
                 ORDER BY pi.is_primary DESC, pi.position ASC, pi.id ASC
                 LIMIT 1
             ) img ON true
             ${whereClause}
             ORDER BY ${orderClause}
             LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
            [...params, limit, offset]
        );

        return {
            daily_stocks: rows.map(formatDailyStock),
            pagination: buildPaginationMeta({ page, limit, total }),
        };
    }

    async function getDailyStockById(dailyStockId, { enforcedPeriodId } = {}) {
        if (!isValidUuid(dailyStockId)) {
            throw new AppError('Format ID stok harian tidak valid.', 400);
        }
        const stock = await loadDailyStockById(db, normalizeUuid(dailyStockId));
        if (!stock) {
            throw new AppError('Stok harian event tidak ditemukan.', 404);
        }
        if (
            enforcedPeriodId !== undefined &&
            stock.period_id !== normalizeUuid(enforcedPeriodId)
        ) {
            throw new AppError(
                'Anda tidak memiliki izin mengakses data stok periode event lain.',
                403
            );
        }
        return stock;
    }

    async function listStockHistory({
        dailyStockId,
        page = 1,
        limit = 20,
        sortOrder = 'DESC',
        enforcedPeriodId,
        actorRole,
        actorId,
    } = {}) {
        if (!isValidUuid(dailyStockId)) {
            throw new AppError('Format ID stok harian tidak valid.', 400);
        }
        if (enforcedPeriodId !== undefined && !isValidUuid(enforcedPeriodId)) {
            throw new AppError('Format period_id harus berupa UUID yang valid.', 400);
        }
        const normalizedStockId = normalizeUuid(dailyStockId);
        const dailyStock = await loadDailyStockById(db, normalizedStockId);
        if (!dailyStock) {
            throw new AppError('Stok harian event tidak ditemukan.', 404);
        }
        if (
            enforcedPeriodId !== undefined &&
            dailyStock.period_id !== normalizeUuid(enforcedPeriodId)
        ) {
            throw new AppError(
                'Anda tidak memiliki izin mengakses riwayat stok periode event lain.',
                403
            );
        }

        const orderDirection = sortOrder === 'ASC' ? 'ASC' : 'DESC';

        const { rows: [countRow] } = await db.query(
            `SELECT count(*)::int AS total
             FROM public.stock_history
             WHERE daily_stock_id = $1`,
            [normalizedStockId]
        );
        const total = countRow ? countRow.total : 0;

        const offset = (page - 1) * limit;
        const { rows } = await db.query(
            `SELECT h.id, h.daily_stock_id, h.delivery_item_id, h.sale_id,
                    h.action, h.initial_before, h.initial_after,
                    h.available_before, h.available_after,
                    h.actor_id, u.username AS actor_username, u.role AS actor_role,
                    h.reason, h.occurred_at, h.operation_key, h.created_at
             FROM public.stock_history h
             JOIN public.users u ON u.id = h.actor_id
             WHERE h.daily_stock_id = $1
             ORDER BY h.occurred_at ${orderDirection}, h.created_at ${orderDirection}, h.id ASC
             LIMIT $2 OFFSET $3`,
            [normalizedStockId, limit, offset]
        );

        const isSpgActor = actorRole === 'SPG';
        return {
            daily_stock: dailyStock,
            history: rows.map((row) =>
                isSpgActor ? formatStockHistoryForSpg(row, actorId) : formatStockHistory(row)
            ),
            pagination: buildPaginationMeta({ page, limit, total }),
        };
    }

    async function listDeliveries({
        page = 1,
        limit = 20,
        periodId,
        itemStatus,
        fromDate,
        toDate,
        sortBy = 'sent_at',
        sortOrder = 'DESC',
        enforcedPeriodId,
        includeItems = true,
    } = {}) {
        let effectivePeriodId = periodId !== undefined ? normalizeUuid(periodId) : undefined;
        if (enforcedPeriodId !== undefined) {
            const normalizedEnforced = normalizeUuid(enforcedPeriodId);
            if (effectivePeriodId !== undefined && effectivePeriodId !== normalizedEnforced) {
                throw new AppError(
                    'Anda tidak memiliki izin mengakses data pengiriman periode event lain.',
                    403
                );
            }
            effectivePeriodId = normalizedEnforced;
        }

        const conditions = [];
        const params = [];

        if (effectivePeriodId !== undefined) {
            params.push(effectivePeriodId);
            conditions.push(`sd.period_id = $${params.length}`);
        }
        if (itemStatus !== undefined) {
            params.push(itemStatus);
            conditions.push(
                `EXISTS (SELECT 1 FROM public.stock_delivery_items sdi_f WHERE sdi_f.delivery_id = sd.id AND sdi_f.status = $${params.length})`
            );
        }
        if (fromDate !== undefined) {
            params.push(getWibDayStart(fromDate).toISOString());
            conditions.push(`sd.sent_at >= $${params.length}::timestamptz`);
        }
        if (toDate !== undefined) {
            params.push(getNextWibMidnight(toDate).toISOString());
            conditions.push(`sd.sent_at < $${params.length}::timestamptz`);
        }

        const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
        const { orderClause } = resolveWhitelistedSort({
            sortBy,
            sortOrder,
            allowedColumns: DELIVERY_SORT_COLUMNS,
            defaultSortBy: 'sent_at',
            defaultSortOrder: 'DESC',
            tieBreakerSql: 'sd.id ASC',
        });

        const { rows: [countRow] } = await db.query(
            `SELECT count(*)::int AS total
             FROM public.stock_deliveries sd
             ${whereClause}`,
            params
        );
        const total = countRow ? countRow.total : 0;

        const offset = (page - 1) * limit;
        const { rows: headerRows } = await db.query(
            `SELECT sd.id, sd.period_id, sd.sent_by, su.username AS sent_by_username,
                    sd.sent_at, sd.dispatch_note, sd.version, sd.created_at,
                    p.event_id, e.name AS event_name, p.location AS period_location
             FROM public.stock_deliveries sd
             JOIN public.event_periods p ON p.id = sd.period_id
             JOIN public.events e ON e.id = p.event_id
             JOIN public.users su ON su.id = sd.sent_by
             ${whereClause}
             ORDER BY ${orderClause}
             LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
            [...params, limit, offset]
        );

        const deliveryIds = headerRows.map((row) => row.id);
        if (!includeItems) {
            const countsByDeliveryId = await loadDeliveryItemCountsByDeliveryIds(db, deliveryIds);
            return {
                deliveries: headerRows.map((header) =>
                    formatDeliveryHeader(header, null, countsByDeliveryId.get(header.id) || {})
                ),
                pagination: buildPaginationMeta({ page, limit, total }),
            };
        }

        const itemsByDeliveryId = await loadDeliveryItemsByDeliveryIds(db, deliveryIds);

        return {
            deliveries: headerRows.map((header) =>
                formatDeliveryHeader(header, itemsByDeliveryId.get(header.id) || [])
            ),
            pagination: buildPaginationMeta({ page, limit, total }),
        };
    }

    async function getDeliveryById(deliveryId, { enforcedPeriodId } = {}) {
        if (!isValidUuid(deliveryId)) {
            throw new AppError('Format ID pengiriman tidak valid.', 400);
        }
        const delivery = await loadDeliveryById(db, normalizeUuid(deliveryId));
        if (!delivery) {
            throw new AppError('Pengiriman stok tidak ditemukan.', 404);
        }
        if (
            enforcedPeriodId !== undefined &&
            delivery.period_id !== normalizeUuid(enforcedPeriodId)
        ) {
            throw new AppError(
                'Anda tidak memiliki izin mengakses data pengiriman periode event lain.',
                403
            );
        }
        return delivery;
    }

    async function getDeliveryItemById(itemId, { enforcedPeriodId } = {}) {
        if (!isValidUuid(itemId)) {
            throw new AppError('Format ID item pengiriman tidak valid.', 400);
        }
        const item = await loadDeliveryItemById(db, normalizeUuid(itemId));
        if (!item) {
            throw new AppError('Item pengiriman stok tidak ditemukan.', 404);
        }
        if (
            enforcedPeriodId !== undefined &&
            item.period_id !== normalizeUuid(enforcedPeriodId)
        ) {
            throw new AppError(
                'Anda tidak memiliki izin mengakses item pengiriman periode event lain.',
                403
            );
        }
        return item;
    }

    return {
        deriveDeliveryStatus,
        createDelivery,
        confirmDeliveryItem,
        reportDeliveryItemDiscrepancy,
        reviseDeliveryItem,
        cancelDeliveryItem,
        rescheduleDeliveryItem,
        correctDailyStock,
        listDailyStocks,
        getDailyStockById,
        listStockHistory,
        listDeliveries,
        getDeliveryById,
        getDeliveryItemById,
    };
}

module.exports = {
    createEventStockService,
    deriveDeliveryStatus,
};
