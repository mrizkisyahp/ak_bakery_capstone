const defaultDb = require('../config/db');
const { createAuditService } = require('./audit.service');
const AppError = require('../utils/appError');
const { verifyActorInTx } = require('../utils/actorTx.util');
const {
    moneyToCents,
    centsToMoney,
    MAX_TOTAL_MONEY_INTEGER_DIGITS,
} = require('../utils/money.util');
const {
    normalizeUuid,
    isValidUuid,
    buildPaginationMeta,
    resolveWhitelistedSort,
} = require('../utils/query.util');

const ENTRY_MODES = Object.freeze({
    POS: 'POS',
    OWNER_MANUAL: 'OWNER_MANUAL',
    OWNER_EVENT_BACKFILL: 'OWNER_EVENT_BACKFILL',
});

const PAYMENT_METHODS = Object.freeze(['TUNAI', 'QRIS', 'TRANSFER']);
const FINANCIAL_STATUSES = Object.freeze(['POSTED', 'VOID']);
const TIMING_BASES = Object.freeze({
    EXACT: 'EXACT',
    DATE_ONLY: 'DATE_ONLY',
});

const POS_HISTORY_SORT_COLUMNS = Object.freeze({
    transaction_at: 's.transaction_at',
    total_amount: 's.total_amount',
    created_at: 's.created_at',
});

const MAX_NUMERIC_18_2_CENTS = 999999999999999999n;

function formatSignedCentsToMoney(cents) {
    if (typeof cents !== 'bigint') {
        throw new AppError('Nilai moneter tidak valid.', 400);
    }
    if (cents < 0n) {
        return `-${centsToMoney(-cents)}`;
    }
    return centsToMoney(cents);
}

function formatSaleItem(row, { includeFinancials = false } = {}) {
    const item = {
        id: row.id,
        product_id: row.product_id,
        product_name: row.product_name ?? undefined,
        quantity: Number(row.quantity),
        unit_price: String(row.unit_price),
        subtotal: String(row.subtotal),
    };

    if (includeFinancials) {
        item.unit_hpp = String(row.unit_hpp);
        item.hpp_total = String(row.hpp_total);
        item.product_price_history_id = row.product_price_history_id ?? null;
        item.hpp_basis = row.hpp_basis;
    }

    return item;
}

function formatPosSale(row, items = [], { includeFinancials = false } = {}) {
    const formattedItems = items.map((item) => formatSaleItem(item, { includeFinancials }));
    const sale = {
        id: row.id,
        entry_mode: row.entry_mode,
        channel_id: row.channel_id,
        channel_name: row.channel_name ?? undefined,
        channel_kind: row.channel_kind ?? undefined,
        period_id: row.period_id ?? null,
        event_id: row.event_id ?? undefined,
        event_name: row.event_name ?? undefined,
        period_location: row.period_location ?? undefined,
        transaction_date: row.transaction_date,
        transaction_at: row.transaction_at ?? null,
        timing_basis: row.timing_basis,
        payment_method: row.payment_method,
        customer_name: row.customer_name ?? null,
        customer_whatsapp: row.customer_whatsapp ?? null,
        total_amount: String(row.total_amount),
        status: row.status,
        version: Number(row.version),
        created_by: row.created_by,
        created_by_username: row.created_by_username ?? null,
        created_at: row.created_at,
        updated_at: row.updated_at,
        items: formattedItems,
    };

    if (includeFinancials) {
        const totalAmountCents = moneyToCents(row.total_amount, 'Total penjualan', {
            maxIntegerDigits: MAX_TOTAL_MONEY_INTEGER_DIGITS,
        });
        let totalHppCents = 0n;
        for (const item of items) {
            totalHppCents += moneyToCents(item.hpp_total, 'HPP total item', {
                maxIntegerDigits: MAX_TOTAL_MONEY_INTEGER_DIGITS,
            });
        }
        sale.total_hpp = centsToMoney(totalHppCents);
        sale.gross_margin = formatSignedCentsToMoney(totalAmountCents - totalHppCents);
    }

    return sale;
}

function mapPgSaleError(error) {
    if (!error) return error;

    if (error.code === '23505') {
        return new AppError(
            'Konflik keunikan data penjualan terdeteksi. Silakan muat ulang dan coba lagi.',
            409
        );
    }

    if (error.code === '23503') {
        return new AppError(
            'Referensi data penjualan, kanal, periode, atau produk tidak ditemukan.',
            404
        );
    }

    if (error.code === '22P02' || error.code === '23514') {
        return new AppError('Data penjualan tidak memenuhi aturan validasi.', 400);
    }

    return error;
}

function createSaleService({
    db = defaultDb,
    auditService = createAuditService({ db }),
    idempotencyService,
    eventAssignmentService,
    priceHistoryService,
} = {}) {
    if (!idempotencyService || typeof idempotencyService.executeIdempotent !== 'function') {
        throw new Error('idempotencyService dengan executeIdempotent wajib disediakan.');
    }
    if (
        !eventAssignmentService ||
        typeof eventAssignmentService.getActiveAssignmentForSpg !== 'function' ||
        typeof eventAssignmentService.verifyActiveEventAssignmentInTx !== 'function'
    ) {
        throw new Error(
            'eventAssignmentService dengan getActiveAssignmentForSpg dan verifyActiveEventAssignmentInTx wajib disediakan.'
        );
    }
    if (
        !priceHistoryService ||
        typeof priceHistoryService.resolveProductsPriceBatch !== 'function'
    ) {
        throw new Error(
            'priceHistoryService dengan resolveProductsPriceBatch wajib disediakan.'
        );
    }

    async function loadSaleItemsBySaleIds(executor, saleIds) {
        if (!Array.isArray(saleIds) || saleIds.length === 0) {
            return new Map();
        }

        const { rows } = await executor.query(
            `SELECT si.id, si.sale_id, si.product_id, pr.name AS product_name,
                    si.snackbox_id, si.quantity, si.unit_price, si.unit_hpp,
                    si.packaging_cost_per_package, si.subtotal, si.hpp_total,
                    si.product_price_history_id, si.snackbox_version_id,
                    si.composition_basis, si.hpp_basis
             FROM public.sale_items si
             LEFT JOIN public.products pr ON pr.id = si.product_id
             WHERE si.sale_id = ANY($1::uuid[])
             ORDER BY si.sale_id ASC, si.id ASC`,
            [saleIds]
        );

        const map = new Map();
        for (const row of rows) {
            if (!map.has(row.sale_id)) {
                map.set(row.sale_id, []);
            }
            map.get(row.sale_id).push(row);
        }
        return map;
    }

    async function fetchSaleRecord(executor, saleId) {
        const normalizedSaleId = normalizeUuid(saleId);
        const { rows } = await executor.query(
            `SELECT s.id, s.entry_mode, s.entry_reason, s.channel_id,
                    sc.name AS channel_name, sc.channel_kind,
                    s.branch_id, s.period_id,
                    ep.event_id, ev.name AS event_name, ep.location AS period_location,
                    to_char(s.transaction_date, 'YYYY-MM-DD') AS transaction_date,
                    s.transaction_at, s.timing_basis, s.payment_method,
                    s.customer_name, s.customer_whatsapp,
                    s.total_amount, s.status, s.version,
                    s.created_by, cb.username AS created_by_username,
                    s.voided_by, s.voided_at, s.void_reason,
                    s.created_at, s.updated_at,
                    to_char((statement_timestamp() AT TIME ZONE 'Asia/Jakarta')::date, 'YYYY-MM-DD') AS today_wib_date
             FROM public.sales s
             JOIN public.sales_channels sc ON sc.id = s.channel_id
             LEFT JOIN public.event_periods ep ON ep.id = s.period_id
             LEFT JOIN public.events ev ON ev.id = ep.event_id
             JOIN public.users cb ON cb.id = s.created_by
             WHERE s.id = $1`,
            [normalizedSaleId]
        );

        const row = rows[0];
        if (!row) {
            return null;
        }

        const itemsMap = await loadSaleItemsBySaleIds(executor, [row.id]);
        return {
            row,
            items: itemsMap.get(row.id) || [],
            todayWibDate: row.today_wib_date,
        };
    }

    async function loadSaleById(executor, saleId, { includeFinancials = false } = {}) {
        const record = await fetchSaleRecord(executor, saleId);
        if (!record) {
            return null;
        }
        return formatPosSale(record.row, record.items, { includeFinancials });
    }

    async function authorizeActorForPos({ txClient, actorId, actorSessionId, periodId }) {
        if (txClient) {
            const actor = await verifyActorInTx(txClient, {
                actorId,
                actorSessionId,
                allowedRoles: ['SUPERADMIN', 'SPG'],
            });
            if (actor.role === 'SUPERADMIN' && periodId === undefined) {
                throw new AppError(
                    'period_id wajib diisi saat owner (SUPERADMIN) mencatat penjualan POS.',
                    400
                );
            }
            return { actor, activeAssignment: null };
        }

        if (!isValidUuid(actorId) || !isValidUuid(actorSessionId)) {
            throw new AppError('Sesi tidak valid.', 401);
        }

        const normalizedActorId = normalizeUuid(actorId);
        const normalizedSessionId = normalizeUuid(actorSessionId);

        const { rows } = await db.query(
            `SELECT u.id, u.role, u.is_active, u.username, s.revoked_at,
                    (s.expires_at > clock_timestamp()) AS is_unexpired
             FROM public.users u
             JOIN public.user_sessions s ON s.user_id = u.id
             WHERE u.id = $1
               AND s.id = $2`,
            [normalizedActorId, normalizedSessionId]
        );
        const row = rows[0];
        if (!row || !row.is_active || row.revoked_at !== null || !row.is_unexpired) {
            throw new AppError('Sesi tidak valid atau telah berakhir.', 401);
        }
        if (row.role !== 'SUPERADMIN' && row.role !== 'SPG') {
            throw new AppError('Anda tidak memiliki izin untuk mengakses resource ini.', 403);
        }

        const actor = {
            id: row.id,
            role: row.role,
            username: row.username,
        };

        if (actor.role === 'SPG') {
            const activeAssignment = await eventAssignmentService.getActiveAssignmentForSpg(
                actor.id
            );
            if (!activeAssignment) {
                throw new AppError('Anda tidak memiliki penugasan event aktif saat ini.', 403);
            }
            if (periodId !== undefined && activeAssignment.period_id !== periodId) {
                throw new AppError(
                    'Anda tidak memiliki penugasan aktif untuk periode event yang diminta.',
                    403
                );
            }
            return { actor, activeAssignment };
        }

        if (periodId === undefined) {
            throw new AppError(
                'period_id wajib diisi saat owner (SUPERADMIN) mencatat penjualan POS.',
                400
            );
        }

        return { actor, activeAssignment: null };
    }

    async function createPosSale({ actorId, actorSessionId, idempotencyKey, data } = {}) {
        if (!data || typeof data !== 'object') {
            throw new AppError('Data penjualan POS wajib diisi.', 400);
        }

        let normalizedPeriodId;
        if (data.period_id !== undefined) {
            if (!isValidUuid(data.period_id)) {
                throw new AppError('Format period_id harus berupa UUID yang valid.', 400);
            }
            normalizedPeriodId = normalizeUuid(data.period_id);
        }

        let normalizedChannelId;
        if (data.channel_id !== undefined) {
            if (!isValidUuid(data.channel_id)) {
                throw new AppError('Format channel_id harus berupa UUID yang valid.', 400);
            }
            normalizedChannelId = normalizeUuid(data.channel_id);
        }

        const paymentMethod = data.payment_method;
        if (!PAYMENT_METHODS.includes(paymentMethod)) {
            throw new AppError('Metode pembayaran tidak valid.', 400);
        }

        const customerName =
            typeof data.customer_name === 'string' && data.customer_name.trim().length > 0
                ? data.customer_name.trim()
                : null;
        const customerWhatsapp =
            typeof data.customer_whatsapp === 'string' && data.customer_whatsapp.trim().length > 0
                ? data.customer_whatsapp.trim()
                : null;

        const rawItems = Array.isArray(data.items) ? data.items : [];
        if (rawItems.length === 0) {
            throw new AppError('Minimal 1 item produk wajib diisi dalam penjualan POS.', 400);
        }
        if (rawItems.length > 100) {
            throw new AppError('Maksimal 100 item produk dalam satu transaksi POS.', 400);
        }

        const sortedItems = [];
        const seenProducts = new Set();
        for (const item of rawItems) {
            if (!item || !isValidUuid(item.product_id)) {
                throw new AppError('Format ID produk harus berupa UUID yang valid.', 400);
            }
            const qty = item.quantity;
            if (typeof qty !== 'number' || !Number.isInteger(qty) || qty < 1 || qty > 100000) {
                throw new AppError('Jumlah item penjualan wajib berupa angka bulat 1-100000.', 400);
            }
            const productId = normalizeUuid(item.product_id);
            if (seenProducts.has(productId)) {
                throw new AppError(
                    'Tidak boleh ada product_id duplikat dalam satu transaksi POS.',
                    400
                );
            }
            seenProducts.add(productId);
            sortedItems.push({
                product_id: productId,
                quantity: qty,
            });
        }
        sortedItems.sort((a, b) =>
            a.product_id < b.product_id ? -1 : a.product_id > b.product_id ? 1 : 0
        );

        const canonicalPayload = {
            period_id: normalizedPeriodId ?? null,
            channel_id: normalizedChannelId ?? null,
            payment_method: paymentMethod,
            customer_name: customerName,
            customer_whatsapp: customerWhatsapp,
            items: sortedItems,
        };

        let verifiedActor = null;
        let verifiedActiveAssignment = null;

        try {
            return await idempotencyService.executeIdempotent({
                actorScope: `user:${normalizeUuid(actorId)}`,
                action: 'SALE_POS_CREATE',
                key: idempotencyKey,
                payload: canonicalPayload,
                authorize: async (txClient) => {
                    const authState = await authorizeActorForPos({
                        txClient,
                        actorId,
                        actorSessionId,
                        periodId: normalizedPeriodId,
                    });
                    verifiedActor = authState.actor;
                    verifiedActiveAssignment = authState.activeAssignment;
                },
                execute: async (client) => {
                    try {
                        const actor =
                            verifiedActor ||
                            (await verifyActorInTx(client, {
                                actorId,
                                actorSessionId,
                                allowedRoles: ['SUPERADMIN', 'SPG'],
                            }));

                        let activePeriodId;
                        let serverNowIso;
                        let todayWibDate;

                        if (actor.role === 'SPG') {
                            const activeAssignment =
                                await eventAssignmentService.verifyActiveEventAssignmentInTx(
                                    client,
                                    {
                                        userId: actor.id,
                                        periodId: normalizedPeriodId,
                                    }
                                );
                            verifiedActiveAssignment = activeAssignment;
                            activePeriodId = activeAssignment.period_id;

                            const { rows: [timeCheck] } = await client.query(
                                `SELECT
                                    to_char(statement_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS server_now_iso,
                                    to_char((statement_timestamp() AT TIME ZONE 'Asia/Jakarta')::date, 'YYYY-MM-DD') AS today_wib_date,
                                    (p.starts_at <= statement_timestamp() AND p.ends_at > statement_timestamp()) AS period_still_open,
                                    (a.revoked_at IS NULL AND a.starts_at <= statement_timestamp() AND a.ends_at > statement_timestamp()) AS assignment_still_active
                                 FROM public.event_periods p
                                 JOIN public.event_assignments a ON a.period_id = p.id
                                 WHERE p.id = $1
                                   AND a.id = $2`,
                                [activePeriodId, activeAssignment.id]
                            );

                            if (
                                !timeCheck ||
                                !timeCheck.period_still_open ||
                                !timeCheck.assignment_still_active
                            ) {
                                throw new AppError(
                                    'Anda tidak memiliki penugasan event aktif saat ini.',
                                    403
                                );
                            }

                            serverNowIso = timeCheck.server_now_iso;
                            todayWibDate = timeCheck.today_wib_date;
                        } else {
                            if (normalizedPeriodId === undefined) {
                                throw new AppError(
                                    'period_id wajib diisi saat owner (SUPERADMIN) mencatat penjualan POS.',
                                    400
                                );
                            }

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

                            const { rows: eventRows } = await client.query(
                                `SELECT id, name, is_active
                                 FROM public.events
                                 WHERE id = $1
                                 FOR SHARE`,
                                [prePeriod.event_id]
                            );
                            const lockedEvent = eventRows[0];
                            if (!lockedEvent) {
                                throw new AppError('Event tidak ditemukan.', 404);
                            }
                            if (!lockedEvent.is_active) {
                                throw new AppError(
                                    'Penjualan POS tidak dapat dicatat karena event tidak aktif.',
                                    400
                                );
                            }

                            const { rows: periodRows } = await client.query(
                                `SELECT id, event_id, location, starts_at, ends_at,
                                        to_char(statement_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS server_now_iso,
                                        to_char((statement_timestamp() AT TIME ZONE 'Asia/Jakarta')::date, 'YYYY-MM-DD') AS today_wib_date,
                                        (starts_at <= statement_timestamp() AND ends_at > statement_timestamp()) AS period_still_open,
                                        (starts_at > statement_timestamp()) AS not_started_yet,
                                        (ends_at <= statement_timestamp()) AS has_ended
                                 FROM public.event_periods
                                 WHERE id = $1
                                 FOR SHARE`,
                                [prePeriod.id]
                            );
                            const lockedPeriod = periodRows[0];
                            if (!lockedPeriod) {
                                throw new AppError('Periode event tidak ditemukan.', 404);
                            }
                            if (!lockedPeriod.period_still_open) {
                                if (lockedPeriod.not_started_yet) {
                                    throw new AppError(
                                        'Periode event belum dimulai sehingga penjualan POS belum dapat dicatat.',
                                        400
                                    );
                                }
                                throw new AppError(
                                    'Penjualan POS hanya dapat dilakukan pada periode event yang sedang berlangsung. Untuk event yang sudah berakhir, gunakan alur backfill owner.',
                                    400
                                );
                            }

                            activePeriodId = lockedPeriod.id;
                            serverNowIso = lockedPeriod.server_now_iso;
                            todayWibDate = lockedPeriod.today_wib_date;
                        }

                        let channel;
                        if (normalizedChannelId !== undefined) {
                            const { rows: channelRows } = await client.query(
                                `SELECT id, name, channel_kind, is_active
                                 FROM public.sales_channels
                                 WHERE id = $1
                                 FOR SHARE`,
                                [normalizedChannelId]
                            );
                            channel = channelRows[0];
                            if (!channel) {
                                throw new AppError('Kanal penjualan tidak ditemukan.', 404);
                            }
                            if (!channel.is_active) {
                                throw new AppError(
                                    'Kanal penjualan tidak aktif dan tidak dapat digunakan untuk POS.',
                                    400
                                );
                            }
                            if (channel.channel_kind !== 'EVENT') {
                                throw new AppError(
                                    'Penjualan POS hanya dapat menggunakan kanal penjualan bertipe EVENT.',
                                    400
                                );
                            }
                        } else {
                            const { rows: channelRows } = await client.query(
                                `SELECT id, name, channel_kind, is_active
                                 FROM public.sales_channels
                                 WHERE channel_kind = 'EVENT'
                                   AND is_active = true
                                 ORDER BY id ASC
                                 FOR SHARE`
                            );
                            if (channelRows.length === 0) {
                                throw new AppError(
                                    'Kanal penjualan bertipe EVENT yang aktif belum tersedia.',
                                    400
                                );
                            }
                            if (channelRows.length > 1) {
                                throw new AppError(
                                    'Terdapat lebih dari satu kanal EVENT aktif. Sertakan channel_id secara eksplisit.',
                                    400
                                );
                            }
                            channel = channelRows[0];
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
                                    `Produk "${product.name}" tidak aktif dan tidak dapat dijual di POS.`,
                                    400
                                );
                            }
                            if (!product.can_sell_individually) {
                                throw new AppError(
                                    `Produk "${product.name}" tidak dapat dijual satuan di POS.`,
                                    400
                                );
                            }
                        }

                        const resolvedPrices = await priceHistoryService.resolveProductsPriceBatch(
                            client,
                            {
                                productIds,
                                timingBasis: TIMING_BASES.EXACT,
                                occurredAt: serverNowIso,
                            }
                        );

                        let totalAmountCents = 0n;
                        let totalHppCents = 0n;
                        const preparedItems = sortedItems.map((item) => {
                            const product = productById.get(item.product_id);
                            const priceInfo = resolvedPrices.get(item.product_id);
                            if (!priceInfo) {
                                throw new AppError('Histori harga produk tidak ditemukan.', 404);
                            }
                            const unitPriceCents = moneyToCents(
                                priceInfo.retail_price,
                                'Harga jual produk'
                            );
                            const unitHppCents = moneyToCents(priceInfo.hpp, 'HPP produk');
                            const qtyBig = BigInt(item.quantity);
                            const subtotalCents = unitPriceCents * qtyBig;
                            const hppTotalCents = unitHppCents * qtyBig;

                            if (
                                subtotalCents > MAX_NUMERIC_18_2_CENTS ||
                                hppTotalCents > MAX_NUMERIC_18_2_CENTS
                            ) {
                                throw new AppError(
                                    `Nilai subtotal item "${product.name}" melebihi batas maksimum.`,
                                    400
                                );
                            }

                            totalAmountCents += subtotalCents;
                            totalHppCents += hppTotalCents;

                            if (
                                totalAmountCents > MAX_NUMERIC_18_2_CENTS ||
                                totalHppCents > MAX_NUMERIC_18_2_CENTS
                            ) {
                                throw new AppError(
                                    'Total nilai transaksi POS melebihi batas maksimum.',
                                    400
                                );
                            }

                            return {
                                product_id: item.product_id,
                                product_name: product.name,
                                quantity: item.quantity,
                                unit_price: centsToMoney(unitPriceCents),
                                unit_hpp: centsToMoney(unitHppCents),
                                subtotal: centsToMoney(subtotalCents),
                                hpp_total: centsToMoney(hppTotalCents),
                                product_price_history_id: priceInfo.price_history_id,
                                hpp_basis: priceInfo.hpp_basis,
                            };
                        });

                        const { rows: lockedStockRows } = await client.query(
                            `SELECT id, period_id, to_char(stock_date, 'YYYY-MM-DD') AS stock_date,
                                    product_id, initial_stock, real_time_stock, version
                             FROM public.event_daily_stocks
                             WHERE period_id = $1
                               AND stock_date = $2::date
                               AND product_id = ANY($3::uuid[])
                             ORDER BY stock_date ASC, product_id ASC, id ASC
                             FOR UPDATE`,
                            [activePeriodId, todayWibDate, productIds]
                        );

                        const stockByProductId = new Map(
                            lockedStockRows.map((row) => [row.product_id, row])
                        );

                        for (const item of preparedItems) {
                            const lockedStock = stockByProductId.get(item.product_id);
                            const available = lockedStock
                                ? Number(lockedStock.real_time_stock)
                                : 0;
                            if (!lockedStock || available < item.quantity) {
                                throw new AppError(
                                    `Stok tersedia tidak mencukupi untuk produk "${item.product_name}" (diminta: ${item.quantity}, tersedia: ${available}).`,
                                    409
                                );
                            }
                        }

                        const totalAmountStr = centsToMoney(totalAmountCents);
                        const totalHppStr = centsToMoney(totalHppCents);

                        const { rows: [sale] } = await client.query(
                            `INSERT INTO public.sales (
                                entry_mode, entry_reason, channel_id, branch_id, period_id,
                                transaction_date, transaction_at, timing_basis, payment_method,
                                customer_name, customer_whatsapp, total_amount, status, created_by
                             )
                             VALUES ($1, NULL, $2, NULL, $3, $4::date, $5::timestamptz, $6, $7, $8, $9, $10, 'POSTED', $11)
                             RETURNING id, entry_mode, channel_id, period_id,
                                       to_char(transaction_date, 'YYYY-MM-DD') AS transaction_date,
                                       transaction_at, timing_basis, payment_method,
                                       total_amount, status, version, created_by, created_at`,
                            [
                                ENTRY_MODES.POS,
                                channel.id,
                                activePeriodId,
                                todayWibDate,
                                serverNowIso,
                                TIMING_BASES.EXACT,
                                paymentMethod,
                                customerName,
                                customerWhatsapp,
                                totalAmountStr,
                                actor.id,
                            ]
                        );

                        const operationKey = `SALE_POS:${sale.id}`;
                        const auditItemsSummary = [];

                        for (const item of preparedItems) {
                            const lockedStock = stockByProductId.get(item.product_id);
                            const { rows: [insertedItem] } = await client.query(
                                `INSERT INTO public.sale_items (
                                    sale_id, product_id, snackbox_id, quantity,
                                    unit_price, unit_hpp, packaging_cost_per_package,
                                    subtotal, hpp_total, product_price_history_id,
                                    snackbox_version_id, composition_basis, hpp_basis
                                 )
                                 VALUES ($1, $2, NULL, $3, $4, $5, 0.00, $6, $7, $8, NULL, NULL, $9)
                                 RETURNING id`,
                                [
                                    sale.id,
                                    item.product_id,
                                    item.quantity,
                                    item.unit_price,
                                    item.unit_hpp,
                                    item.subtotal,
                                    item.hpp_total,
                                    item.product_price_history_id,
                                    item.hpp_basis,
                                ]
                            );

                            const initialBefore = Number(lockedStock.initial_stock);
                            const availableBefore = Number(lockedStock.real_time_stock);
                            const availableAfter = availableBefore - item.quantity;

                            await client.query(
                                `UPDATE public.event_daily_stocks
                                 SET real_time_stock = $1,
                                     version = version + 1,
                                     updated_at = now()
                                 WHERE id = $2`,
                                [availableAfter, lockedStock.id]
                            );

                            await client.query(
                                `INSERT INTO public.stock_history (
                                    daily_stock_id, delivery_item_id, sale_id, action,
                                    initial_before, initial_after, available_before, available_after,
                                    actor_id, reason, occurred_at, operation_key
                                 )
                                 VALUES ($1, NULL, $2, 'SALE_POS', $3, $4, $5, $6, $7, NULL, $8::timestamptz, $9)`,
                                [
                                    lockedStock.id,
                                    sale.id,
                                    initialBefore,
                                    initialBefore,
                                    availableBefore,
                                    availableAfter,
                                    actor.id,
                                    serverNowIso,
                                    operationKey,
                                ]
                            );

                            auditItemsSummary.push({
                                sale_item_id: insertedItem.id,
                                daily_stock_id: lockedStock.id,
                                product_id: item.product_id,
                                quantity: item.quantity,
                                unit_price: item.unit_price,
                                subtotal: item.subtotal,
                                hpp_basis: item.hpp_basis,
                                available_before: availableBefore,
                                available_after: availableAfter,
                            });
                        }

                        await auditService.recordAuditLog(client, {
                            actorId: actor.id,
                            action: 'SALE_POS_CREATE',
                            entityType: 'SALE',
                            entityId: sale.id,
                            afterData: {
                                entry_mode: sale.entry_mode,
                                channel_id: sale.channel_id,
                                period_id: sale.period_id,
                                transaction_date: sale.transaction_date,
                                transaction_at: serverNowIso,
                                timing_basis: sale.timing_basis,
                                payment_method: sale.payment_method,
                                total_amount: totalAmountStr,
                                total_hpp: totalHppStr,
                                status: sale.status,
                                version: Number(sale.version),
                                has_customer_name: Boolean(customerName),
                                has_customer_whatsapp: Boolean(customerWhatsapp),
                                items: auditItemsSummary,
                            },
                        });

                        const enrichedSale = await loadSaleById(client, sale.id, {
                            includeFinancials: actor.role === 'SUPERADMIN',
                        });

                        return {
                            statusCode: 201,
                            resourceId: sale.id,
                            resourceVersion: Number(sale.version),
                            data: { sale: enrichedSale },
                        };
                    } catch (executeError) {
                        throw mapPgSaleError(executeError);
                    }
                },
                loadReplayResponse: async ({ resourceId }) => {
                    if (!verifiedActor) {
                        throw new AppError('Autentikasi diperlukan.', 401);
                    }

                    const record = await fetchSaleRecord(db, resourceId);
                    if (!record) {
                        throw new AppError('Data penjualan POS tidak ditemukan.', 404);
                    }

                    if (verifiedActor.role === 'SPG') {
                        const hasScopeMatch =
                            record.row.entry_mode === ENTRY_MODES.POS &&
                            record.row.created_by === verifiedActor.id &&
                            verifiedActiveAssignment &&
                            record.row.period_id === verifiedActiveAssignment.period_id &&
                            record.row.transaction_date === record.todayWibDate;

                        if (!hasScopeMatch) {
                            throw new AppError(
                                'Anda tidak memiliki izin mengakses riwayat penjualan POS ini.',
                                403
                            );
                        }
                    }

                    const includeFinancials = verifiedActor.role === 'SUPERADMIN';
                    return {
                        sale: formatPosSale(record.row, record.items, { includeFinancials }),
                    };
                },
            });
        } catch (error) {
            throw mapPgSaleError(error);
        }
    }

    async function listMyPosSales({
        actorId,
        activePeriodId,
        page = 1,
        limit = 20,
        paymentMethod,
        status,
        sortBy = 'transaction_at',
        sortOrder = 'DESC',
    } = {}) {
        if (!isValidUuid(actorId) || !isValidUuid(activePeriodId)) {
            throw new AppError('Identitas aktor atau periode event tidak valid.', 400);
        }

        const normalizedActorId = normalizeUuid(actorId);
        const normalizedPeriodId = normalizeUuid(activePeriodId);

        const { orderClause } = resolveWhitelistedSort({
            sortBy,
            sortOrder,
            allowedColumns: POS_HISTORY_SORT_COLUMNS,
            defaultSortBy: 'transaction_at',
            defaultSortOrder: 'DESC',
            tieBreakerSql: 's.id DESC',
        });

        const conditions = [
            `s.entry_mode = 'POS'`,
            `s.created_by = $1`,
            `s.period_id = $2`,
            `s.transaction_date = (statement_timestamp() AT TIME ZONE 'Asia/Jakarta')::date`,
        ];
        const params = [normalizedActorId, normalizedPeriodId];

        if (paymentMethod !== undefined) {
            params.push(paymentMethod);
            conditions.push(`s.payment_method = $${params.length}`);
        }

        if (status !== undefined) {
            params.push(status);
            conditions.push(`s.status = $${params.length}`);
        }

        const whereSql = `WHERE ${conditions.join(' AND ')}`;

        const { rows: [summaryRow] } = await db.query(
            `SELECT
                count(*)::int AS total_transactions,
                count(*) FILTER (WHERE s.status = 'POSTED')::int AS posted_transactions,
                COALESCE(SUM(CASE WHEN s.status = 'POSTED' THEN s.total_amount ELSE 0 END), 0)::numeric(18,2) AS total_revenue
             FROM public.sales s
             ${whereSql}`,
            params
        );

        const total = summaryRow ? Number(summaryRow.total_transactions) : 0;
        const offset = (page - 1) * limit;

        const { rows: saleRows } = await db.query(
            `SELECT s.id, s.entry_mode, s.channel_id,
                    sc.name AS channel_name, sc.channel_kind,
                    s.period_id, ep.event_id, ev.name AS event_name, ep.location AS period_location,
                    to_char(s.transaction_date, 'YYYY-MM-DD') AS transaction_date,
                    s.transaction_at, s.timing_basis, s.payment_method,
                    s.customer_name, s.customer_whatsapp,
                    s.total_amount, s.status, s.version,
                    s.created_by, cb.username AS created_by_username,
                    s.created_at, s.updated_at
             FROM public.sales s
             JOIN public.sales_channels sc ON sc.id = s.channel_id
             LEFT JOIN public.event_periods ep ON ep.id = s.period_id
             LEFT JOIN public.events ev ON ev.id = ep.event_id
             JOIN public.users cb ON cb.id = s.created_by
             ${whereSql}
             ORDER BY ${orderClause}
             LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
            [...params, limit, offset]
        );

        const saleIds = saleRows.map((row) => row.id);
        const itemsMap = await loadSaleItemsBySaleIds(db, saleIds);
        const sales = saleRows.map((row) =>
            formatPosSale(row, itemsMap.get(row.id) || [], { includeFinancials: false })
        );

        return {
            sales,
            summary: {
                total_transactions: total,
                posted_transactions: summaryRow ? Number(summaryRow.posted_transactions) : 0,
                total_revenue: String(summaryRow ? summaryRow.total_revenue : '0.00'),
            },
            pagination: buildPaginationMeta({ page, limit, total }),
        };
    }

    async function getMyPosSaleById({ actorId, activePeriodId, saleId } = {}) {
        if (!isValidUuid(saleId)) {
            throw new AppError('Format ID penjualan POS harus berupa UUID yang valid.', 400);
        }
        if (!isValidUuid(actorId) || !isValidUuid(activePeriodId)) {
            throw new AppError('Identitas aktor atau periode event tidak valid.', 400);
        }

        const record = await fetchSaleRecord(db, saleId);
        if (!record) {
            throw new AppError('Data penjualan POS tidak ditemukan.', 404);
        }

        const normalizedActorId = normalizeUuid(actorId);
        const normalizedPeriodId = normalizeUuid(activePeriodId);

        const isAllowed =
            record.row.entry_mode === ENTRY_MODES.POS &&
            record.row.created_by === normalizedActorId &&
            record.row.period_id === normalizedPeriodId &&
            record.row.transaction_date === record.todayWibDate;

        if (!isAllowed) {
            throw new AppError('Anda tidak memiliki izin mengakses riwayat penjualan POS ini.', 403);
        }

        return formatPosSale(record.row, record.items, { includeFinancials: false });
    }

    return {
        createPosSale,
        listMyPosSales,
        getMyPosSaleById,
    };
}

module.exports = {
    ENTRY_MODES,
    PAYMENT_METHODS,
    FINANCIAL_STATUSES,
    TIMING_BASES,
    formatSignedCentsToMoney,
    createSaleService,
};
