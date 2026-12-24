const defaultDb = require('../config/db');
const { createAuditService } = require('./audit.service');
const { createSnackboxService } = require('./snackbox.service');
const { HPP_BASIS } = require('./priceHistory.service');
const AppError = require('../utils/appError');
const { verifyActorInTx } = require('../utils/actorTx.util');
const {
    parseNonNegativeMoney,
    moneyToCents,
    centsToMoney,
    MAX_MONEY_INTEGER_DIGITS,
    MAX_TOTAL_MONEY_INTEGER_DIGITS,
    MAX_AGGREGATE_MONEY_INTEGER_DIGITS,
} = require('../utils/money.util');
const { isValidDateString, normalizeInstantForSql } = require('../utils/wibDate.util');
const {
    normalizeUuid,
    isValidUuid,
    escapeLikePattern,
    buildPaginationMeta,
    resolveWhitelistedSort,
} = require('../utils/query.util');

const ENTRY_MODES = Object.freeze({
    POS: 'POS',
    OWNER_MANUAL: 'OWNER_MANUAL',
    OWNER_EVENT_BACKFILL: 'OWNER_EVENT_BACKFILL',
});

const MANUAL_ENTRY_MODES = Object.freeze([
    ENTRY_MODES.OWNER_MANUAL,
    ENTRY_MODES.OWNER_EVENT_BACKFILL,
]);

const CHANNEL_KINDS = Object.freeze(['EVENT', 'CONSIGNMENT', 'ONLINE', 'DIRECT']);
const PAYMENT_METHODS = Object.freeze(['TUNAI', 'QRIS', 'TRANSFER']);
const FINANCIAL_STATUSES = Object.freeze(['POSTED', 'VOID']);
const TIMING_BASES = Object.freeze({
    EXACT: 'EXACT',
    DATE_ONLY: 'DATE_ONLY',
});

const COMPOSITION_BASES = Object.freeze({
    HISTORY_DATE: 'HISTORY_DATE',
    INITIAL_FALLBACK: 'INITIAL_FALLBACK',
    OWNER_OVERRIDE: 'OWNER_OVERRIDE',
});

const PACKAGE_HPP_BASIS = Object.freeze({
    COMPONENTS_HISTORY_EXACT: 'COMPONENTS_HISTORY_EXACT',
    COMPONENTS_HISTORY_DATE: 'COMPONENTS_HISTORY_DATE',
    COMPONENTS_INITIAL_FALLBACK: 'COMPONENTS_INITIAL_FALLBACK',
    COMPONENTS_MIXED_FALLBACK: 'COMPONENTS_MIXED_FALLBACK',
});

const POS_HISTORY_SORT_COLUMNS = Object.freeze({
    transaction_at: 's.transaction_at',
    total_amount: 's.total_amount',
    created_at: 's.created_at',
});

const OWNER_SALES_SORT_COLUMNS = Object.freeze({
    transaction_date: 's.transaction_date',
    transaction_at: 'COALESCE(s.transaction_at, s.created_at)',
    total_amount: 's.total_amount',
    created_at: 's.created_at',
});

const MAX_NUMERIC_15_2_CENTS = 999999999999999n;
const MAX_NUMERIC_18_2_CENTS = 999999999999999999n;
const MAX_PG_INT4 = 2147483647;
const NO_NUL_BYTE_REGEX = /^[^\u0000]+$/;
const WHATSAPP_PATTERN = /^\+?[0-9][0-9 -]{6,29}$/;

function hasOwn(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key) && obj[key] !== undefined;
}

function normalizeStrictVersion(version) {
    if (
        typeof version !== 'number' ||
        !Number.isSafeInteger(version) ||
        version < 1
    ) {
        throw new AppError('Version wajib berupa angka bulat >= 1.', 400);
    }
    return version;
}

function normalizeRequiredReason(value, label, maxLen = 500) {
    if (typeof value !== 'string') {
        throw new AppError(`${label} wajib berupa teks.`, 400);
    }
    const trimmed = value.trim();
    if (trimmed.length === 0) {
        throw new AppError(`${label} wajib diisi dan tidak boleh kosong.`, 400);
    }
    if (trimmed.length > maxLen) {
        throw new AppError(`${label} maksimal ${maxLen} karakter.`, 400);
    }
    if (!NO_NUL_BYTE_REGEX.test(trimmed)) {
        throw new AppError(`${label} mengandung karakter yang tidak diizinkan.`, 400);
    }
    return trimmed;
}

function normalizeNullableTextValue(value, label, maxLen = 120) {
    if (value === null) return null;
    if (typeof value !== 'string') {
        throw new AppError(`${label} wajib berupa teks atau null.`, 400);
    }
    const trimmed = value.trim();
    if (trimmed.length === 0) return null;
    if (trimmed.length > maxLen) {
        throw new AppError(`${label} maksimal ${maxLen} karakter.`, 400);
    }
    if (!NO_NUL_BYTE_REGEX.test(trimmed)) {
        throw new AppError(`${label} mengandung karakter yang tidak diizinkan.`, 400);
    }
    return trimmed;
}

function normalizeNullableWhatsappValue(value, label = 'Nomor WhatsApp pembeli') {
    if (value === null) return null;
    if (typeof value !== 'string') {
        throw new AppError(`${label} wajib berupa teks atau null.`, 400);
    }
    const trimmed = value.trim();
    if (trimmed.length === 0) return null;
    if (!NO_NUL_BYTE_REGEX.test(trimmed) || trimmed.length > 30 || !WHATSAPP_PATTERN.test(trimmed)) {
        throw new AppError(
            `Format ${label} tidak valid (gunakan 8-20 digit angka, boleh diawali +).`,
            400
        );
    }
    const digitCount = trimmed.replace(/\D/g, '').length;
    if (digitCount < 8 || digitCount > 20) {
        throw new AppError(
            `Format ${label} tidak valid (gunakan 8-20 digit angka, boleh diawali +).`,
            400
        );
    }
    return trimmed;
}

function buildSaleAuditSnapshot(saleRow, items = [], componentsByItemId = new Map()) {
    let totalHppCents = 0n;
    const itemSnapshots = items.map((item) => {
        totalHppCents += moneyToCents(item.hpp_total, 'HPP total item', {
            maxIntegerDigits: MAX_TOTAL_MONEY_INTEGER_DIGITS,
        });
        const isProduct = item.product_id !== null && item.product_id !== undefined;
        const comps = isProduct ? [] : componentsByItemId.get(item.id) || [];
        const snapshot = {
            id: item.id,
            item_type: isProduct ? 'PRODUCT' : 'SNACKBOX',
            product_id: item.product_id ?? null,
            snackbox_id: item.snackbox_id ?? null,
            quantity: Number(item.quantity),
            unit_price: String(item.unit_price),
            unit_hpp: String(item.unit_hpp),
            packaging_cost_per_package: String(item.packaging_cost_per_package ?? '0.00'),
            subtotal: String(item.subtotal),
            hpp_total: String(item.hpp_total),
            product_price_history_id: item.product_price_history_id ?? null,
            snackbox_version_id: item.snackbox_version_id ?? null,
            composition_basis: item.composition_basis ?? null,
            hpp_basis: item.hpp_basis,
        };
        if (!isProduct) {
            snapshot.components = comps.map((c) => ({
                product_id: c.product_id,
                quantity_per_package: Number(c.quantity_per_package),
                unit_hpp: String(c.unit_hpp),
                price_history_id: c.price_history_id ?? null,
                hpp_basis: c.hpp_basis,
            }));
        }
        return snapshot;
    });

    const txAt =
        saleRow.transaction_at_iso !== undefined
            ? saleRow.transaction_at_iso
            : saleRow.transaction_at instanceof Date
              ? saleRow.transaction_at.toISOString()
              : saleRow.transaction_at ?? null;
    const voidAt =
        saleRow.voided_at_iso !== undefined
            ? saleRow.voided_at_iso
            : saleRow.voided_at instanceof Date
              ? saleRow.voided_at.toISOString()
              : saleRow.voided_at ?? null;

    return {
        entry_mode: saleRow.entry_mode,
        entry_reason: saleRow.entry_reason ?? null,
        channel_id: saleRow.channel_id,
        branch_id: saleRow.branch_id ?? null,
        period_id: saleRow.period_id ?? null,
        transaction_date: saleRow.transaction_date,
        transaction_at: txAt,
        timing_basis: saleRow.timing_basis,
        payment_method: saleRow.payment_method,
        total_amount: String(saleRow.total_amount),
        total_hpp: centsToMoney(totalHppCents),
        status: saleRow.status,
        version: Number(saleRow.version),
        voided_by: saleRow.voided_by ?? null,
        voided_at: voidAt,
        void_reason: saleRow.void_reason ?? null,
        has_customer_name: Boolean(saleRow.customer_name),
        has_customer_whatsapp: Boolean(saleRow.customer_whatsapp),
        items: itemSnapshots,
    };
}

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

function derivePackageHppBasis(components, timingBasis) {
    let hasFallback = false;
    let hasNonFallback = false;

    for (const comp of components) {
        if (comp.hpp_basis === HPP_BASIS.INITIAL_FALLBACK) {
            hasFallback = true;
        } else {
            hasNonFallback = true;
        }
    }

    if (hasFallback && hasNonFallback) {
        return PACKAGE_HPP_BASIS.COMPONENTS_MIXED_FALLBACK;
    }
    if (hasFallback) {
        return PACKAGE_HPP_BASIS.COMPONENTS_INITIAL_FALLBACK;
    }
    if (timingBasis === TIMING_BASES.EXACT) {
        return PACKAGE_HPP_BASIS.COMPONENTS_HISTORY_EXACT;
    }
    return PACKAGE_HPP_BASIS.COMPONENTS_HISTORY_DATE;
}

function formatOwnerSaleItem(row, components = []) {
    const subtotalCents = moneyToCents(row.subtotal, 'Subtotal item penjualan', {
        maxIntegerDigits: MAX_TOTAL_MONEY_INTEGER_DIGITS,
    });
    const hppTotalCents = moneyToCents(row.hpp_total, 'HPP total item penjualan', {
        maxIntegerDigits: MAX_TOTAL_MONEY_INTEGER_DIGITS,
    });

    return {
        id: row.id,
        item_type: row.product_id !== null && row.product_id !== undefined ? 'PRODUCT' : 'SNACKBOX',
        product_id: row.product_id ?? null,
        product_name: row.product_name ?? null,
        snackbox_id: row.snackbox_id ?? null,
        snackbox_name: row.snackbox_name ?? null,
        quantity: Number(row.quantity),
        unit_price: String(row.unit_price),
        unit_hpp: String(row.unit_hpp),
        packaging_cost_per_package: String(row.packaging_cost_per_package ?? '0.00'),
        subtotal: String(row.subtotal),
        hpp_total: String(row.hpp_total),
        gross_margin: formatSignedCentsToMoney(subtotalCents - hppTotalCents),
        product_price_history_id: row.product_price_history_id ?? null,
        snackbox_version_id: row.snackbox_version_id ?? null,
        composition_basis: row.composition_basis ?? null,
        hpp_basis: row.hpp_basis,
        components: components.map((comp) => ({
            id: comp.id,
            product_id: comp.product_id,
            product_name: comp.product_name ?? null,
            quantity_per_package: Number(comp.quantity_per_package),
            total_units_sold: Number(row.quantity) * Number(comp.quantity_per_package),
            unit_hpp: String(comp.unit_hpp),
            price_history_id: comp.price_history_id ?? null,
            hpp_basis: comp.hpp_basis,
        })),
    };
}

function formatOwnerSale(
    row,
    items = [],
    componentsByItemId = new Map(),
    { includeItems = true, totalHppOverride = null } = {}
) {
    const totalAmountCents = moneyToCents(row.total_amount, 'Total penjualan', {
        maxIntegerDigits: MAX_TOTAL_MONEY_INTEGER_DIGITS,
    });
    let totalHppCents = 0n;
    let formattedItems;

    if (includeItems) {
        formattedItems = items.map((item) =>
            formatOwnerSaleItem(item, componentsByItemId.get(item.id) || [])
        );
        for (const item of items) {
            totalHppCents += moneyToCents(item.hpp_total, 'HPP total item', {
                maxIntegerDigits: MAX_TOTAL_MONEY_INTEGER_DIGITS,
            });
        }
    } else {
        totalHppCents = moneyToCents(totalHppOverride ?? '0.00', 'Total HPP penjualan', {
            maxIntegerDigits: MAX_TOTAL_MONEY_INTEGER_DIGITS,
        });
    }

    return {
        id: row.id,
        entry_mode: row.entry_mode,
        entry_reason: row.entry_reason ?? null,
        channel_id: row.channel_id,
        channel_name: row.channel_name ?? null,
        channel_kind: row.channel_kind ?? null,
        branch_id: row.branch_id ?? null,
        branch_name: row.branch_name ?? null,
        branch_code: row.branch_code ?? null,
        partner_id: row.partner_id ?? null,
        partner_name: row.partner_name ?? null,
        period_id: row.period_id ?? null,
        event_id: row.event_id ?? null,
        event_name: row.event_name ?? null,
        period_location: row.period_location ?? null,
        transaction_date: row.transaction_date,
        transaction_at: row.transaction_at ?? null,
        timing_basis: row.timing_basis,
        payment_method: row.payment_method,
        customer_name: row.customer_name ?? null,
        customer_whatsapp: row.customer_whatsapp ?? null,
        total_amount: String(row.total_amount),
        total_hpp: centsToMoney(totalHppCents),
        gross_margin: formatSignedCentsToMoney(totalAmountCents - totalHppCents),
        status: row.status,
        version: Number(row.version),
        created_by: row.created_by,
        created_by_username: row.created_by_username ?? null,
        voided_by: row.voided_by ?? null,
        voided_by_username: row.voided_by_username ?? null,
        voided_at: row.voided_at ?? null,
        void_reason: row.void_reason ?? null,
        created_at: row.created_at,
        updated_at: row.updated_at,
        ...(includeItems ? { items: formattedItems } : {}),
    };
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
    snackboxService = createSnackboxService({ db, auditService }),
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
    if (
        !snackboxService ||
        typeof snackboxService.resolveSnackboxVersionForDate !== 'function'
    ) {
        throw new Error(
            'snackboxService dengan resolveSnackboxVersionForDate wajib disediakan.'
        );
    }

    async function loadSaleItemsBySaleIds(executor, saleIds) {
        if (!Array.isArray(saleIds) || saleIds.length === 0) {
            return new Map();
        }

        const { rows } = await executor.query(
            `SELECT si.id, si.sale_id, si.product_id, pr.name AS product_name,
                    si.snackbox_id, sb.name AS snackbox_name,
                    si.quantity, si.unit_price, si.unit_hpp,
                    si.packaging_cost_per_package, si.subtotal, si.hpp_total,
                    si.product_price_history_id, si.snackbox_version_id,
                    si.composition_basis, si.hpp_basis
             FROM public.sale_items si
             LEFT JOIN public.products pr ON pr.id = si.product_id
             LEFT JOIN public.snackboxes sb ON sb.id = si.snackbox_id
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

    async function loadSaleItemComponentsByItemIds(executor, saleItemIds) {
        if (!Array.isArray(saleItemIds) || saleItemIds.length === 0) {
            return new Map();
        }

        const { rows } = await executor.query(
            `SELECT sic.id, sic.sale_item_id, sic.product_id, pr.name AS product_name,
                    sic.quantity_per_package, sic.unit_hpp, sic.price_history_id, sic.hpp_basis
             FROM public.sale_item_components sic
             JOIN public.products pr ON pr.id = sic.product_id
             WHERE sic.sale_item_id = ANY($1::uuid[])
             ORDER BY sic.sale_item_id ASC, sic.product_id ASC`,
            [saleItemIds]
        );

        const map = new Map();
        for (const row of rows) {
            if (!map.has(row.sale_item_id)) {
                map.set(row.sale_item_id, []);
            }
            map.get(row.sale_item_id).push(row);
        }
        return map;
    }

    async function fetchOwnerSaleRecord(executor, saleId) {
        const normalizedSaleId = normalizeUuid(saleId);
        const { rows } = await executor.query(
            `SELECT s.id, s.entry_mode, s.entry_reason, s.channel_id,
                    sc.name AS channel_name, sc.channel_kind,
                    s.branch_id, br.name AS branch_name, br.branch_code,
                    br.partner_id, cp.name AS partner_name,
                    s.period_id, ep.event_id, ev.name AS event_name, ep.location AS period_location,
                    to_char(s.transaction_date, 'YYYY-MM-DD') AS transaction_date,
                    s.transaction_at, s.timing_basis, s.payment_method,
                    s.customer_name, s.customer_whatsapp,
                    s.total_amount, s.status, s.version,
                    s.created_by, cb.username AS created_by_username,
                    s.voided_by, vb.username AS voided_by_username,
                    s.voided_at, s.void_reason,
                    s.created_at, s.updated_at
             FROM public.sales s
             JOIN public.sales_channels sc ON sc.id = s.channel_id
             LEFT JOIN public.consignment_branches br ON br.id = s.branch_id
             LEFT JOIN public.consignment_partners cp ON cp.id = br.partner_id
             LEFT JOIN public.event_periods ep ON ep.id = s.period_id
             LEFT JOIN public.events ev ON ev.id = ep.event_id
             JOIN public.users cb ON cb.id = s.created_by
             LEFT JOIN public.users vb ON vb.id = s.voided_by
             WHERE s.id = $1`,
            [normalizedSaleId]
        );

        const row = rows[0];
        if (!row) {
            return null;
        }

        const itemsMap = await loadSaleItemsBySaleIds(executor, [row.id]);
        const items = itemsMap.get(row.id) || [];
        const snackboxItemIds = items
            .filter((item) => item.snackbox_id !== null && item.snackbox_id !== undefined)
            .map((item) => item.id);
        const componentsByItemId = await loadSaleItemComponentsByItemIds(executor, snackboxItemIds);

        return {
            row,
            items,
            componentsByItemId,
        };
    }

    async function loadOwnerSaleById(executor, saleId) {
        const record = await fetchOwnerSaleRecord(executor, saleId);
        if (!record) {
            return null;
        }
        return formatOwnerSale(record.row, record.items, record.componentsByItemId);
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
                                    409,
                                    'INSUFFICIENT_STOCK'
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

                        const enrichedSale =
                            actor.role === 'SUPERADMIN'
                                ? await loadOwnerSaleById(client, sale.id)
                                : await loadSaleById(client, sale.id, { includeFinancials: false });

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

                    if (verifiedActor.role === 'SPG') {
                        const record = await fetchSaleRecord(db, resourceId);
                        if (!record) {
                            throw new AppError('Data penjualan POS tidak ditemukan.', 404);
                        }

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
                        return {
                            sale: formatPosSale(record.row, record.items, { includeFinancials: false }),
                        };
                    }

                    const ownerSale = await loadOwnerSaleById(db, resourceId);
                    if (!ownerSale) {
                        throw new AppError('Data penjualan POS tidak ditemukan.', 404);
                    }
                    return { sale: ownerSale };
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

    async function authorizeSuperadminForManualSale({ txClient, actorId, actorSessionId }) {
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
            `SELECT u.id, u.role, u.is_active, u.username, s.revoked_at,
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

        return {
            id: row.id,
            role: row.role,
            username: row.username,
        };
    }

    async function createManualSale({ actorId, actorSessionId, idempotencyKey, data } = {}) {
        if (!data || typeof data !== 'object') {
            throw new AppError('Data penjualan wajib diisi.', 400);
        }

        const entryMode = data.entry_mode;
        if (!MANUAL_ENTRY_MODES.includes(entryMode)) {
            throw new AppError(
                'entry_mode harus OWNER_MANUAL atau OWNER_EVENT_BACKFILL (gunakan POST /api/v1/sales/pos untuk POS).',
                400
            );
        }

        if (!isValidUuid(data.channel_id)) {
            throw new AppError('Format ID kanal penjualan (channel_id) harus berupa UUID yang valid.', 400);
        }
        const normalizedChannelId = normalizeUuid(data.channel_id);

        let normalizedBranchId = null;
        if (data.branch_id !== undefined && data.branch_id !== null) {
            if (!isValidUuid(data.branch_id)) {
                throw new AppError('Format branch_id harus berupa UUID yang valid.', 400);
            }
            normalizedBranchId = normalizeUuid(data.branch_id);
        }

        let normalizedPeriodId = null;
        if (data.period_id !== undefined && data.period_id !== null) {
            if (!isValidUuid(data.period_id)) {
                throw new AppError('Format period_id harus berupa UUID yang valid.', 400);
            }
            normalizedPeriodId = normalizeUuid(data.period_id);
        }

        if (normalizedBranchId !== null && normalizedPeriodId !== null) {
            throw new AppError('branch_id dan period_id tidak boleh diisi bersamaan.', 400);
        }

        let entryReason = null;
        if (data.entry_reason !== undefined && data.entry_reason !== null) {
            if (typeof data.entry_reason !== 'string') {
                throw new AppError('Alasan pencatatan (entry_reason) wajib berupa teks atau null.', 400);
            }
            const trimmedReason = data.entry_reason.trim();
            if (trimmedReason.length > 500) {
                throw new AppError('Alasan pencatatan (entry_reason) maksimal 500 karakter.', 400);
            }
            entryReason = trimmedReason.length > 0 ? trimmedReason : null;
        }

        if (entryMode === ENTRY_MODES.OWNER_EVENT_BACKFILL) {
            if (normalizedPeriodId === null) {
                throw new AppError('period_id wajib diisi untuk OWNER_EVENT_BACKFILL.', 400);
            }
            if (normalizedBranchId !== null) {
                throw new AppError('branch_id tidak boleh diisi untuk OWNER_EVENT_BACKFILL.', 400);
            }
            if (entryReason === null) {
                throw new AppError(
                    'entry_reason wajib diisi dan tidak boleh kosong untuk OWNER_EVENT_BACKFILL.',
                    400
                );
            }
        } else if (normalizedPeriodId !== null) {
            throw new AppError('period_id tidak boleh diisi pada entry_mode OWNER_MANUAL.', 400);
        }

        const transactionDate =
            typeof data.transaction_date === 'string' ? data.transaction_date.trim() : data.transaction_date;
        if (!isValidDateString(transactionDate)) {
            throw new AppError('Format tanggal transaksi (transaction_date) harus YYYY-MM-DD yang valid.', 400);
        }

        const timingBasis = data.timing_basis;
        if (timingBasis !== TIMING_BASES.EXACT && timingBasis !== TIMING_BASES.DATE_ONLY) {
            throw new AppError('timing_basis harus EXACT atau DATE_ONLY.', 400);
        }

        let normalizedTransactionAt = null;
        if (timingBasis === TIMING_BASES.EXACT) {
            if (data.transaction_at === undefined || data.transaction_at === null) {
                throw new AppError('transaction_at wajib diisi saat timing_basis adalah EXACT.', 400);
            }
            normalizedTransactionAt = normalizeInstantForSql(
                data.transaction_at,
                'Format waktu transaksi (transaction_at) tidak valid (sertakan zona waktu eksplisit Z atau ±HH:MM).'
            );
        } else if (data.transaction_at !== undefined && data.transaction_at !== null) {
            throw new AppError('transaction_at tidak boleh diisi saat timing_basis adalah DATE_ONLY.', 400);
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
            throw new AppError('Minimal 1 item wajib diisi dalam penjualan.', 400);
        }
        if (rawItems.length > 100) {
            throw new AppError('Maksimal 100 item dalam satu transaksi penjualan.', 400);
        }

        const normalizedItems = [];
        const seenStandaloneProducts = new Set();

        for (const item of rawItems) {
            if (!item || typeof item !== 'object') {
                throw new AppError('Format item penjualan tidak valid.', 400);
            }

            const hasProduct = item.product_id !== undefined;
            const hasSnackbox = item.snackbox_id !== undefined;

            if (hasProduct && hasSnackbox) {
                throw new AppError(
                    'Setiap item hanya boleh berisi product_id atau snackbox_id, tidak keduanya.',
                    400
                );
            }
            if (!hasProduct && !hasSnackbox) {
                throw new AppError('Setiap item wajib berisi product_id atau snackbox_id.', 400);
            }

            const qty = item.quantity;
            if (typeof qty !== 'number' || !Number.isInteger(qty) || qty < 1 || qty > 100000) {
                throw new AppError('Jumlah item penjualan wajib berupa angka bulat 1-100000.', 400);
            }

            if (hasProduct) {
                if (!isValidUuid(item.product_id)) {
                    throw new AppError('Format ID produk harus berupa UUID yang valid.', 400);
                }
                if (item.components !== undefined) {
                    throw new AppError('Field components hanya diizinkan untuk item snackbox.', 400);
                }

                const productId = normalizeUuid(item.product_id);
                if (seenStandaloneProducts.has(productId)) {
                    throw new AppError(
                        'Tidak boleh ada product_id produk satuan duplikat dalam satu transaksi penjualan.',
                        400
                    );
                }
                seenStandaloneProducts.add(productId);

                let unitPrice = null;
                if (entryMode === ENTRY_MODES.OWNER_EVENT_BACKFILL) {
                    if (item.unit_price !== undefined) {
                        unitPrice = parseNonNegativeMoney(
                            item.unit_price,
                            'Harga jual satuan (unit_price)',
                            { maxIntegerDigits: MAX_MONEY_INTEGER_DIGITS }
                        );
                    }
                } else {
                    if (item.unit_price === undefined) {
                        throw new AppError(
                            'unit_price wajib diisi untuk setiap item pada penjualan manual owner (OWNER_MANUAL).',
                            400
                        );
                    }
                    unitPrice = parseNonNegativeMoney(item.unit_price, 'Harga jual satuan (unit_price)', {
                        maxIntegerDigits: MAX_MONEY_INTEGER_DIGITS,
                    });
                }

                let unitHpp = null;
                if (item.unit_hpp !== undefined) {
                    unitHpp = parseNonNegativeMoney(item.unit_hpp, 'HPP satuan (unit_hpp)', {
                        maxIntegerDigits: MAX_MONEY_INTEGER_DIGITS,
                    });
                }

                normalizedItems.push({
                    item_type: 'PRODUCT',
                    product_id: productId,
                    snackbox_id: null,
                    quantity: qty,
                    unit_price: unitPrice,
                    unit_hpp: unitHpp,
                    components: null,
                });
            } else {
                if (entryMode === ENTRY_MODES.OWNER_EVENT_BACKFILL) {
                    throw new AppError(
                        'Snackbox hanya tersedia untuk penjualan manual di luar event.',
                        400
                    );
                }
                if (!isValidUuid(item.snackbox_id)) {
                    throw new AppError('Format ID snackbox harus berupa UUID yang valid.', 400);
                }
                if (item.unit_price === undefined) {
                    throw new AppError(
                        'unit_price wajib diisi untuk setiap item pada penjualan manual owner (OWNER_MANUAL).',
                        400
                    );
                }
                const unitPrice = parseNonNegativeMoney(item.unit_price, 'Harga jual satuan (unit_price)', {
                    maxIntegerDigits: MAX_MONEY_INTEGER_DIGITS,
                });
                let unitHpp = null;
                if (item.unit_hpp !== undefined) {
                    unitHpp = parseNonNegativeMoney(item.unit_hpp, 'HPP satuan (unit_hpp)', {
                        maxIntegerDigits: MAX_MONEY_INTEGER_DIGITS,
                    });
                }

                let normalizedComponents = null;
                if (item.components !== undefined) {
                    if (!Array.isArray(item.components) || item.components.length === 0) {
                        throw new AppError('Daftar komponen snackbox minimal berisi 1 produk.', 400);
                    }
                    if (item.components.length > 50) {
                        throw new AppError('Daftar komponen snackbox maksimal 50 produk per item.', 400);
                    }

                    const seenCompProducts = new Set();
                    normalizedComponents = [];
                    for (const comp of item.components) {
                        if (!comp || typeof comp !== 'object' || !isValidUuid(comp.product_id)) {
                            throw new AppError(
                                'Format ID produk komponen snackbox harus berupa UUID yang valid.',
                                400
                            );
                        }
                        const compQty = comp.quantity_per_package;
                        if (
                            typeof compQty !== 'number' ||
                            !Number.isInteger(compQty) ||
                            compQty < 1 ||
                            compQty > 10000
                        ) {
                            throw new AppError(
                                'Jumlah komponen per paket wajib berupa angka bulat 1-10000.',
                                400
                            );
                        }
                        const compProductId = normalizeUuid(comp.product_id);
                        if (seenCompProducts.has(compProductId)) {
                            throw new AppError(
                                'Tidak boleh ada product_id duplikat pada komponen snackbox.',
                                400
                            );
                        }
                        seenCompProducts.add(compProductId);
                        normalizedComponents.push({
                            product_id: compProductId,
                            quantity_per_package: compQty,
                        });
                    }
                    normalizedComponents.sort((a, b) =>
                        a.product_id < b.product_id ? -1 : a.product_id > b.product_id ? 1 : 0
                    );
                }

                normalizedItems.push({
                    item_type: 'SNACKBOX',
                    product_id: null,
                    snackbox_id: normalizeUuid(item.snackbox_id),
                    quantity: qty,
                    unit_price: unitPrice,
                    unit_hpp: unitHpp,
                    components: normalizedComponents,
                });
            }
        }

        const canonicalPayload = {
            entry_mode: entryMode,
            entry_reason: entryReason,
            channel_id: normalizedChannelId,
            branch_id: normalizedBranchId,
            period_id: normalizedPeriodId,
            transaction_date: transactionDate,
            timing_basis: timingBasis,
            transaction_at: normalizedTransactionAt,
            payment_method: paymentMethod,
            customer_name: customerName,
            customer_whatsapp: customerWhatsapp,
            items: normalizedItems.map((item) => ({
                product_id: item.product_id,
                snackbox_id: item.snackbox_id,
                quantity: item.quantity,
                unit_price: item.unit_price,
                ...(item.unit_hpp !== null ? { unit_hpp: item.unit_hpp } : {}),
                components: item.components,
            })),
        };

        let verifiedActor = null;

        try {
            return await idempotencyService.executeIdempotent({
                actorScope: `user:${normalizeUuid(actorId)}`,
                action: 'SALE_MANUAL_CREATE',
                key: idempotencyKey,
                payload: canonicalPayload,
                authorize: async (txClient) => {
                    verifiedActor = await authorizeSuperadminForManualSale({
                        txClient,
                        actorId,
                        actorSessionId,
                    });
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

                        let backfillServerNowIso = null;

                        if (entryMode === ENTRY_MODES.OWNER_EVENT_BACKFILL) {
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
                            if (!eventRows[0]) {
                                throw new AppError('Event tidak ditemukan.', 404);
                            }

                            const { rows: periodRows } = await client.query(
                                `SELECT id, event_id, location, starts_at, ends_at,
                                        to_char((starts_at AT TIME ZONE 'Asia/Jakarta')::date, 'YYYY-MM-DD') AS period_start_wib_date,
                                        to_char(((ends_at - interval '1 microsecond') AT TIME ZONE 'Asia/Jakarta')::date, 'YYYY-MM-DD') AS period_end_wib_date,
                                        (starts_at > statement_timestamp()) AS not_started_yet,
                                        (ends_at <= statement_timestamp()) AS has_ended,
                                        to_char((statement_timestamp() AT TIME ZONE 'Asia/Jakarta')::date, 'YYYY-MM-DD') AS today_wib_date,
                                        to_char(statement_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS server_now_iso,
                                        CASE WHEN $2::timestamptz IS NOT NULL THEN ($2::timestamptz <= statement_timestamp()) ELSE NULL END AS instant_not_future,
                                        CASE WHEN $2::timestamptz IS NOT NULL THEN ($2::timestamptz >= starts_at AND $2::timestamptz < ends_at) ELSE NULL END AS instant_inside_period,
                                        CASE WHEN $2::timestamptz IS NOT NULL THEN to_char(($2::timestamptz AT TIME ZONE 'Asia/Jakarta')::date, 'YYYY-MM-DD') ELSE NULL END AS instant_wib_date
                                 FROM public.event_periods
                                 WHERE id = $1
                                 FOR SHARE`,
                                [prePeriod.id, normalizedTransactionAt]
                            );
                            const lockedPeriod = periodRows[0];
                            if (!lockedPeriod) {
                                throw new AppError('Periode event tidak ditemukan.', 404);
                            }

                            if (lockedPeriod.not_started_yet) {
                                throw new AppError(
                                    'Periode event belum dimulai sehingga backfill penjualan event belum dapat dicatat.',
                                    400
                                );
                            }
                            if (transactionDate > lockedPeriod.today_wib_date) {
                                throw new AppError(
                                    'Tanggal transaksi (transaction_date) tidak boleh melebihi hari ini (WIB).',
                                    400
                                );
                            }
                            if (
                                transactionDate < lockedPeriod.period_start_wib_date ||
                                transactionDate > lockedPeriod.period_end_wib_date
                            ) {
                                throw new AppError(
                                    'Tanggal transaksi harus berada dalam rentang tanggal periode event.',
                                    400
                                );
                            }
                            if (!lockedPeriod.has_ended && transactionDate >= lockedPeriod.today_wib_date) {
                                throw new AppError(
                                    'Backfill penjualan event hanya dapat digunakan untuk periode yang sudah selesai atau hari yang sudah lewat pada periode berjalan. Untuk penjualan hari ini, gunakan endpoint POS (/api/v1/sales/pos).',
                                    400
                                );
                            }

                            if (timingBasis === TIMING_BASES.EXACT) {
                                if (!lockedPeriod.instant_not_future) {
                                    throw new AppError(
                                        'Waktu transaksi (transaction_at) tidak boleh di masa depan.',
                                        400
                                    );
                                }
                                if (!lockedPeriod.instant_inside_period) {
                                    throw new AppError(
                                        'Waktu transaksi (transaction_at) harus berada dalam rentang periode event.',
                                        400
                                    );
                                }
                                if (lockedPeriod.instant_wib_date !== transactionDate) {
                                    throw new AppError(
                                        'Tanggal WIB dari transaction_at harus sesuai dengan transaction_date.',
                                        400
                                    );
                                }
                            }

                            backfillServerNowIso = lockedPeriod.server_now_iso;
                        } else if (timingBasis === TIMING_BASES.EXACT) {
                            const { rows: [timeCheck] } = await client.query(
                                `SELECT
                                    to_char((statement_timestamp() AT TIME ZONE 'Asia/Jakarta')::date, 'YYYY-MM-DD') AS today_wib_date,
                                    ($1::timestamptz <= statement_timestamp()) AS not_future,
                                    to_char(($1::timestamptz AT TIME ZONE 'Asia/Jakarta')::date, 'YYYY-MM-DD') AS instant_wib_date`,
                                [normalizedTransactionAt]
                            );
                            if (transactionDate > timeCheck.today_wib_date) {
                                throw new AppError(
                                    'Tanggal transaksi (transaction_date) tidak boleh melebihi hari ini (WIB).',
                                    400
                                );
                            }
                            if (!timeCheck.not_future) {
                                throw new AppError(
                                    'Waktu transaksi (transaction_at) tidak boleh di masa depan.',
                                    400
                                );
                            }
                            if (timeCheck.instant_wib_date !== transactionDate) {
                                throw new AppError(
                                    'Tanggal WIB dari transaction_at harus sesuai dengan transaction_date.',
                                    400
                                );
                            }
                        } else {
                            const { rows: [dateCheck] } = await client.query(
                                `SELECT to_char((statement_timestamp() AT TIME ZONE 'Asia/Jakarta')::date, 'YYYY-MM-DD') AS today_wib_date`
                            );
                            if (transactionDate > dateCheck.today_wib_date) {
                                throw new AppError(
                                    'Tanggal transaksi (transaction_date) tidak boleh melebihi hari ini (WIB).',
                                    400
                                );
                            }
                        }

                        const { rows: channelRows } = await client.query(
                            `SELECT id, name, channel_kind, is_active
                             FROM public.sales_channels
                             WHERE id = $1
                             FOR SHARE`,
                            [normalizedChannelId]
                        );
                        const channel = channelRows[0];
                        if (!channel) {
                            throw new AppError('Kanal penjualan tidak ditemukan.', 404);
                        }
                        if (!channel.is_active) {
                            throw new AppError(
                                'Kanal penjualan tidak aktif dan tidak dapat digunakan.',
                                400
                            );
                        }

                        if (entryMode === ENTRY_MODES.OWNER_EVENT_BACKFILL) {
                            if (channel.channel_kind !== 'EVENT') {
                                throw new AppError(
                                    'OWNER_EVENT_BACKFILL hanya dapat menggunakan kanal penjualan bertipe EVENT.',
                                    400
                                );
                            }
                        } else {
                            if (channel.channel_kind === 'EVENT') {
                                throw new AppError(
                                    'Kanal penjualan bertipe EVENT harus menggunakan POS (/api/v1/sales/pos) atau entry_mode OWNER_EVENT_BACKFILL.',
                                    400
                                );
                            }

                            if (channel.channel_kind === 'CONSIGNMENT') {
                                if (normalizedBranchId === null) {
                                    throw new AppError(
                                        'branch_id wajib diisi untuk penjualan pada kanal CONSIGNMENT.',
                                        400
                                    );
                                }

                                const { rows: branchRows } = await client.query(
                                    `SELECT id, partner_id, name, is_active
                                     FROM public.consignment_branches
                                     WHERE id = $1
                                     FOR SHARE`,
                                    [normalizedBranchId]
                                );
                                const branch = branchRows[0];
                                if (!branch) {
                                    throw new AppError('Cabang konsinyasi tidak ditemukan.', 404);
                                }
                                if (!branch.is_active) {
                                    throw new AppError(
                                        'Cabang konsinyasi tidak aktif dan tidak dapat digunakan.',
                                        400
                                    );
                                }

                                const { rows: partnerRows } = await client.query(
                                    `SELECT id, name, is_active
                                     FROM public.consignment_partners
                                     WHERE id = $1
                                     FOR SHARE`,
                                    [branch.partner_id]
                                );
                                const partner = partnerRows[0];
                                if (!partner) {
                                    throw new AppError('Mitra konsinyasi tidak ditemukan.', 404);
                                }
                                if (!partner.is_active) {
                                    throw new AppError(
                                        'Mitra konsinyasi tidak aktif dan tidak dapat digunakan.',
                                        400
                                    );
                                }
                            } else if (normalizedBranchId !== null) {
                                throw new AppError(
                                    'branch_id hanya diizinkan untuk kanal penjualan bertipe CONSIGNMENT.',
                                    400
                                );
                            }
                        }

                        const uniqueSnackboxIds = Array.from(
                            new Set(
                                normalizedItems
                                    .filter((item) => item.item_type === 'SNACKBOX')
                                    .map((item) => item.snackbox_id)
                            )
                        ).sort();

                        const snackboxById = new Map();
                        const resolvedSnackboxVersions = new Map();

                        if (uniqueSnackboxIds.length > 0) {
                            const { rows: snackboxRows } = await client.query(
                                `SELECT id, name, is_active
                                 FROM public.snackboxes
                                 WHERE id = ANY($1::uuid[])
                                 ORDER BY id ASC
                                 FOR SHARE`,
                                [uniqueSnackboxIds]
                            );
                            for (const sb of snackboxRows) {
                                snackboxById.set(sb.id, sb);
                            }

                            const snackboxVersionCache = new Map();
                            for (const sbId of uniqueSnackboxIds) {
                                const sb = snackboxById.get(sbId);
                                if (!sb) {
                                    throw new AppError('Snackbox tidak ditemukan.', 404);
                                }
                                if (!sb.is_active) {
                                    throw new AppError(
                                        `Snackbox "${sb.name}" tidak aktif dan tidak dapat dijual.`,
                                        400
                                    );
                                }

                                const cacheKey = `${sbId}:${transactionDate}`;
                                let resolvedVersion = snackboxVersionCache.get(cacheKey);
                                if (!resolvedVersion) {
                                    resolvedVersion = await snackboxService.resolveSnackboxVersionForDate(
                                        client,
                                        {
                                            snackboxId: sbId,
                                            businessDate: transactionDate,
                                        }
                                    );
                                    snackboxVersionCache.set(cacheKey, resolvedVersion);
                                }
                                resolvedSnackboxVersions.set(sbId, resolvedVersion);
                            }
                        }

                        const resolvedItemsPlan = [];
                        const allProductIdsSet = new Set();

                        for (const item of normalizedItems) {
                            if (item.item_type === 'PRODUCT') {
                                allProductIdsSet.add(item.product_id);
                                resolvedItemsPlan.push({
                                    ...item,
                                    resolvedVersion: null,
                                    compositionBasis: null,
                                    effectiveComponents: null,
                                });
                            } else {
                                const resolvedVersion = resolvedSnackboxVersions.get(item.snackbox_id);
                                const isOverride = item.components !== null;
                                const compositionBasis = isOverride
                                    ? COMPOSITION_BASES.OWNER_OVERRIDE
                                    : resolvedVersion.version_basis;
                                const effectiveComponents = isOverride
                                    ? item.components
                                    : resolvedVersion.items
                                          .map((comp) => ({
                                              product_id: normalizeUuid(comp.product_id),
                                              quantity_per_package: Number(comp.quantity),
                                          }))
                                          .sort((a, b) =>
                                              a.product_id < b.product_id
                                                  ? -1
                                                  : a.product_id > b.product_id
                                                    ? 1
                                                    : 0
                                          );

                                if (effectiveComponents.length === 0) {
                                    const sb = snackboxById.get(item.snackbox_id);
                                    throw new AppError(
                                        `Snackbox "${sb.name}" tidak memiliki komponen produk pada versi referensi.`,
                                        400
                                    );
                                }

                                for (const comp of effectiveComponents) {
                                    allProductIdsSet.add(comp.product_id);
                                }

                                resolvedItemsPlan.push({
                                    ...item,
                                    resolvedVersion,
                                    compositionBasis,
                                    effectiveComponents,
                                });
                            }
                        }

                        const sortedAllProductIds = Array.from(allProductIdsSet).sort();
                        const { rows: productRows } = await client.query(
                            `SELECT id, name, is_active, can_sell_individually
                             FROM public.products
                             WHERE id = ANY($1::uuid[])
                             ORDER BY id ASC
                             FOR SHARE`,
                            [sortedAllProductIds]
                        );
                        const productById = new Map(productRows.map((p) => [p.id, p]));

                        for (const productId of sortedAllProductIds) {
                            const product = productById.get(productId);
                            if (!product) {
                                throw new AppError(
                                    `Produk dengan ID ${productId} tidak ditemukan.`,
                                    404
                                );
                            }
                            if (!product.is_active) {
                                throw new AppError(
                                    `Produk "${product.name}" tidak aktif dan tidak dapat digunakan dalam penjualan.`,
                                    400
                                );
                            }
                        }

                        for (const item of resolvedItemsPlan) {
                            if (item.item_type === 'PRODUCT') {
                                const product = productById.get(item.product_id);
                                if (!product.can_sell_individually) {
                                    throw new AppError(
                                        `Produk "${product.name}" tidak dapat dijual satuan.`,
                                        400
                                    );
                                }
                            }
                        }

                        const resolvedPrices = await priceHistoryService.resolveProductsPriceBatch(
                            client,
                            {
                                productIds: sortedAllProductIds,
                                timingBasis,
                                occurredAt: normalizedTransactionAt,
                                businessDate: transactionDate,
                            }
                        );

                        let totalAmountCents = 0n;
                        let totalHppCents = 0n;
                        const preparedItems = resolvedItemsPlan.map((item) => {
                            const qtyBig = BigInt(item.quantity);

                            if (item.item_type === 'PRODUCT') {
                                const product = productById.get(item.product_id);
                                const priceInfo = resolvedPrices.get(item.product_id);
                                if (!priceInfo) {
                                    throw new AppError('Histori harga produk tidak ditemukan.', 404);
                                }

                                const masterUnitPriceCents = moneyToCents(
                                    priceInfo.retail_price,
                                    'Harga jual produk'
                                );
                                const unitPriceCents =
                                    item.unit_price !== null
                                        ? moneyToCents(item.unit_price, 'Harga jual satuan')
                                        : masterUnitPriceCents;
                                const masterUnitHppCents = moneyToCents(priceInfo.hpp, 'HPP produk');
                                const unitHppCents =
                                    item.unit_hpp !== null
                                        ? moneyToCents(item.unit_hpp, 'HPP satuan')
                                        : masterUnitHppCents;
                                const isHppOverridden =
                                    item.unit_hpp !== null && unitHppCents !== masterUnitHppCents;
                                const isPriceOverridden =
                                    item.unit_price !== null &&
                                    unitPriceCents !== masterUnitPriceCents;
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
                                        'Total nilai transaksi penjualan melebihi batas maksimum.',
                                        400
                                    );
                                }

                                return {
                                    item_type: 'PRODUCT',
                                    product_id: item.product_id,
                                    product_name: product.name,
                                    snackbox_id: null,
                                    quantity: item.quantity,
                                    unit_price: centsToMoney(unitPriceCents),
                                    unit_hpp: centsToMoney(unitHppCents),
                                    master_unit_price: centsToMoney(masterUnitPriceCents),
                                    master_unit_hpp: centsToMoney(masterUnitHppCents),
                                    price_overridden: isPriceOverridden,
                                    hpp_overridden: isHppOverridden,
                                    packaging_cost_per_package: '0.00',
                                    subtotal: centsToMoney(subtotalCents),
                                    hpp_total: centsToMoney(hppTotalCents),
                                    product_price_history_id: priceInfo.price_history_id,
                                    snackbox_version_id: null,
                                    composition_basis: null,
                                    hpp_basis: isHppOverridden
                                        ? 'MANUAL_OVERRIDE'
                                        : priceInfo.hpp_basis,
                                    components: [],
                                };
                            }

                            const snackbox = snackboxById.get(item.snackbox_id);
                            const unitPriceCents = moneyToCents(
                                item.unit_price,
                                'Harga jual snackbox'
                            );
                            const packagingCostCents = moneyToCents(
                                item.resolvedVersion.packaging_cost,
                                'Biaya kemasan snackbox'
                            );

                            let componentsHppSumCents = 0n;
                            const preparedComponents = item.effectiveComponents.map((comp) => {
                                const compPrice = resolvedPrices.get(comp.product_id);
                                if (!compPrice) {
                                    throw new AppError(
                                        'Histori harga komponen snackbox tidak ditemukan.',
                                        404
                                    );
                                }
                                const compUnitHppCents = moneyToCents(
                                    compPrice.hpp,
                                    'HPP komponen snackbox'
                                );
                                componentsHppSumCents +=
                                    compUnitHppCents * BigInt(comp.quantity_per_package);

                                return {
                                    product_id: comp.product_id,
                                    quantity_per_package: comp.quantity_per_package,
                                    unit_hpp: centsToMoney(compUnitHppCents),
                                    price_history_id: compPrice.price_history_id,
                                    hpp_basis: compPrice.hpp_basis,
                                };
                            });

                            const masterPackageUnitHppCents =
                                componentsHppSumCents + packagingCostCents;
                            const packageUnitHppCents =
                                item.unit_hpp !== null
                                    ? moneyToCents(item.unit_hpp, 'HPP satuan snackbox')
                                    : masterPackageUnitHppCents;
                            const isHppOverridden =
                                item.unit_hpp !== null &&
                                packageUnitHppCents !== masterPackageUnitHppCents;
                            if (packageUnitHppCents > MAX_NUMERIC_15_2_CENTS) {
                                throw new AppError(
                                    `Nilai HPP per paket snackbox "${snackbox.name}" melebihi batas maksimum.`,
                                    400
                                );
                            }

                            const subtotalCents = unitPriceCents * qtyBig;
                            const hppTotalCents = packageUnitHppCents * qtyBig;

                            if (
                                subtotalCents > MAX_NUMERIC_18_2_CENTS ||
                                hppTotalCents > MAX_NUMERIC_18_2_CENTS
                            ) {
                                throw new AppError(
                                    `Nilai subtotal snackbox "${snackbox.name}" melebihi batas maksimum.`,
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
                                    'Total nilai transaksi penjualan melebihi batas maksimum.',
                                    400
                                );
                            }

                            return {
                                item_type: 'SNACKBOX',
                                product_id: null,
                                snackbox_id: item.snackbox_id,
                                snackbox_name: snackbox.name,
                                quantity: item.quantity,
                                unit_price: centsToMoney(unitPriceCents),
                                unit_hpp: centsToMoney(packageUnitHppCents),
                                master_unit_price: null,
                                master_unit_hpp: centsToMoney(masterPackageUnitHppCents),
                                price_overridden: false,
                                hpp_overridden: isHppOverridden,
                                packaging_cost_per_package: centsToMoney(packagingCostCents),
                                subtotal: centsToMoney(subtotalCents),
                                hpp_total: centsToMoney(hppTotalCents),
                                product_price_history_id: null,
                                snackbox_version_id: item.resolvedVersion.snackbox_version_id,
                                composition_basis: item.compositionBasis,
                                hpp_basis: isHppOverridden
                                    ? 'MANUAL_OVERRIDE'
                                    : derivePackageHppBasis(preparedComponents, timingBasis),
                                components: preparedComponents,
                            };
                        });

                        let stockByProductId = null;
                        if (entryMode === ENTRY_MODES.OWNER_EVENT_BACKFILL) {
                            const backfillProductIds = preparedItems
                                .map((item) => item.product_id)
                                .sort();

                            const { rows: lockedStockRows } = await client.query(
                                `SELECT id, period_id, to_char(stock_date, 'YYYY-MM-DD') AS stock_date,
                                        product_id, initial_stock, real_time_stock, version
                                 FROM public.event_daily_stocks
                                 WHERE period_id = $1
                                   AND stock_date = $2::date
                                   AND product_id = ANY($3::uuid[])
                                 ORDER BY stock_date ASC, product_id ASC, id ASC
                                 FOR UPDATE`,
                                [normalizedPeriodId, transactionDate, backfillProductIds]
                            );

                            stockByProductId = new Map(
                                lockedStockRows.map((row) => [row.product_id, row])
                            );

                            for (const item of preparedItems) {
                                const lockedStock = stockByProductId.get(item.product_id);
                                const available = lockedStock
                                    ? Number(lockedStock.real_time_stock)
                                    : 0;
                                if (!lockedStock || available < item.quantity) {
                                    throw new AppError(
                                        `Stok tersedia tidak mencukupi untuk produk "${item.product_name}" pada tanggal ${transactionDate} (diminta: ${item.quantity}, tersedia: ${available}).`,
                                        409,
                                        'INSUFFICIENT_STOCK'
                                    );
                                }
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
                             VALUES ($1, $2, $3, $4, $5, $6::date, $7::timestamptz, $8, $9, $10, $11, $12, 'POSTED', $13)
                             RETURNING id, entry_mode, channel_id, branch_id, period_id,
                                       to_char(transaction_date, 'YYYY-MM-DD') AS transaction_date,
                                       transaction_at, timing_basis, payment_method,
                                       total_amount, status, version, created_by, created_at`,
                            [
                                entryMode,
                                entryReason,
                                channel.id,
                                normalizedBranchId,
                                normalizedPeriodId,
                                transactionDate,
                                normalizedTransactionAt,
                                timingBasis,
                                paymentMethod,
                                customerName,
                                customerWhatsapp,
                                totalAmountStr,
                                actor.id,
                            ]
                        );

                        const auditItemsSummary = [];
                        const backfillOperationKey = `SALE_EVENT_BACKFILL:${sale.id}`;
                        const backfillOccurredAt = normalizedTransactionAt || backfillServerNowIso;

                        for (const item of preparedItems) {
                            const { rows: [insertedItem] } = await client.query(
                                `INSERT INTO public.sale_items (
                                    sale_id, product_id, snackbox_id, quantity,
                                    unit_price, unit_hpp, packaging_cost_per_package,
                                    subtotal, hpp_total, product_price_history_id,
                                    snackbox_version_id, composition_basis, hpp_basis
                                 )
                                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
                                 RETURNING id`,
                                [
                                    sale.id,
                                    item.product_id,
                                    item.snackbox_id,
                                    item.quantity,
                                    item.unit_price,
                                    item.unit_hpp,
                                    item.packaging_cost_per_package,
                                    item.subtotal,
                                    item.hpp_total,
                                    item.product_price_history_id,
                                    item.snackbox_version_id,
                                    item.composition_basis,
                                    item.hpp_basis,
                                ]
                            );

                            if (item.item_type === 'SNACKBOX') {
                                for (const comp of item.components) {
                                    await client.query(
                                        `INSERT INTO public.sale_item_components (
                                            sale_item_id, product_id, quantity_per_package,
                                            unit_hpp, price_history_id, hpp_basis
                                         )
                                         VALUES ($1, $2, $3, $4, $5, $6)`,
                                        [
                                            insertedItem.id,
                                            comp.product_id,
                                            comp.quantity_per_package,
                                            comp.unit_hpp,
                                            comp.price_history_id,
                                            comp.hpp_basis,
                                        ]
                                    );
                                }
                            }

                            if (entryMode === ENTRY_MODES.OWNER_EVENT_BACKFILL) {
                                const lockedStock = stockByProductId.get(item.product_id);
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
                                     VALUES ($1, NULL, $2, 'SALE_EVENT_BACKFILL', $3, $4, $5, $6, $7, $8, $9::timestamptz, $10)`,
                                    [
                                        lockedStock.id,
                                        sale.id,
                                        initialBefore,
                                        initialBefore,
                                        availableBefore,
                                        availableAfter,
                                        actor.id,
                                        entryReason,
                                        backfillOccurredAt,
                                        backfillOperationKey,
                                    ]
                                );

                                auditItemsSummary.push({
                                    sale_item_id: insertedItem.id,
                                    daily_stock_id: lockedStock.id,
                                    product_id: item.product_id,
                                    quantity: item.quantity,
                                    unit_price: item.unit_price,
                                    unit_hpp: item.unit_hpp,
                                    master_unit_price: item.master_unit_price,
                                    master_unit_hpp: item.master_unit_hpp,
                                    price_overridden: Boolean(item.price_overridden),
                                    hpp_overridden: Boolean(item.hpp_overridden),
                                    subtotal: item.subtotal,
                                    hpp_basis: item.hpp_basis,
                                    available_before: availableBefore,
                                    available_after: availableAfter,
                                });
                            } else {
                                auditItemsSummary.push({
                                    sale_item_id: insertedItem.id,
                                    item_type: item.item_type,
                                    product_id: item.product_id,
                                    snackbox_id: item.snackbox_id,
                                    quantity: item.quantity,
                                    unit_price: item.unit_price,
                                    unit_hpp: item.unit_hpp,
                                    master_unit_price: item.master_unit_price,
                                    master_unit_hpp: item.master_unit_hpp,
                                    price_overridden: Boolean(item.price_overridden),
                                    hpp_overridden: Boolean(item.hpp_overridden),
                                    subtotal: item.subtotal,
                                    composition_basis: item.composition_basis,
                                    hpp_basis: item.hpp_basis,
                                    component_count: item.components.length,
                                });
                            }
                        }

                        await auditService.recordAuditLog(client, {
                            actorId: actor.id,
                            action:
                                entryMode === ENTRY_MODES.OWNER_EVENT_BACKFILL
                                    ? 'SALE_EVENT_BACKFILL_CREATE'
                                    : 'SALE_MANUAL_CREATE',
                            entityType: 'SALE',
                            entityId: sale.id,
                            reason: entryReason,
                            afterData: {
                                entry_mode: sale.entry_mode,
                                entry_reason: entryReason,
                                channel_id: sale.channel_id,
                                branch_id: sale.branch_id,
                                period_id: sale.period_id,
                                transaction_date: sale.transaction_date,
                                transaction_at: normalizedTransactionAt,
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

                        const enrichedSale = await loadOwnerSaleById(client, sale.id);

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
                    const enrichedSale = await loadOwnerSaleById(db, resourceId);
                    if (!enrichedSale) {
                        throw new AppError('Data penjualan tidak ditemukan.', 404);
                    }
                    return { sale: enrichedSale };
                },
            });
        } catch (error) {
            throw mapPgSaleError(error);
        }
    }

    async function listSales({
        page = 1,
        limit = 20,
        channelId,
        channelKind,
        branchId,
        partnerId,
        periodId,
        eventId,
        entryMode,
        status,
        paymentMethod,
        fromDate,
        toDate,
        search,
        sortBy = 'transaction_date',
        sortOrder = 'DESC',
        includeItems = true,
    } = {}) {
        if (!Number.isInteger(page) || page < 1 || page > 10000) {
            throw new AppError('Parameter page wajib berupa bilangan bulat 1-10000.', 400);
        }
        if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
            throw new AppError('Parameter limit wajib berupa bilangan bulat 1-100.', 400);
        }

        const uuidFilters = [
            ['channel_id', channelId],
            ['branch_id', branchId],
            ['partner_id', partnerId],
            ['period_id', periodId],
            ['event_id', eventId],
        ];
        for (const [label, value] of uuidFilters) {
            if (value !== undefined && !isValidUuid(value)) {
                throw new AppError(`Format parameter ${label} harus berupa UUID yang valid.`, 400);
            }
        }

        if (channelKind !== undefined && !CHANNEL_KINDS.includes(channelKind)) {
            throw new AppError('Parameter channel_kind tidak valid.', 400);
        }
        if (entryMode !== undefined && !Object.values(ENTRY_MODES).includes(entryMode)) {
            throw new AppError('Parameter entry_mode tidak valid.', 400);
        }
        if (status !== undefined && !FINANCIAL_STATUSES.includes(status)) {
            throw new AppError('Parameter status tidak valid.', 400);
        }
        if (paymentMethod !== undefined && !PAYMENT_METHODS.includes(paymentMethod)) {
            throw new AppError('Parameter payment_method tidak valid.', 400);
        }
        if (fromDate !== undefined && !isValidDateString(fromDate)) {
            throw new AppError('Format from_date harus YYYY-MM-DD yang valid.', 400);
        }
        if (toDate !== undefined && !isValidDateString(toDate)) {
            throw new AppError('Format to_date harus YYYY-MM-DD yang valid.', 400);
        }
        if (fromDate !== undefined && toDate !== undefined && fromDate > toDate) {
            throw new AppError('Tanggal from_date tidak boleh melebihi to_date.', 400);
        }

        const normalizedDir = String(sortOrder || 'DESC').toUpperCase();
        const { orderClause } = resolveWhitelistedSort({
            sortBy,
            sortOrder,
            allowedColumns: OWNER_SALES_SORT_COLUMNS,
            defaultSortBy: 'transaction_date',
            defaultSortOrder: 'DESC',
            tieBreakerSql:
                normalizedDir === 'ASC'
                    ? 's.created_at ASC, s.id ASC'
                    : 's.created_at DESC, s.id DESC',
        });

        const conditions = [];
        const params = [];

        if (channelId !== undefined) {
            params.push(normalizeUuid(channelId));
            conditions.push(`s.channel_id = $${params.length}`);
        }
        if (channelKind !== undefined) {
            params.push(channelKind);
            conditions.push(`sc.channel_kind = $${params.length}`);
        }
        if (branchId !== undefined) {
            params.push(normalizeUuid(branchId));
            conditions.push(`s.branch_id = $${params.length}`);
        }
        if (partnerId !== undefined) {
            params.push(normalizeUuid(partnerId));
            conditions.push(`br.partner_id = $${params.length}`);
        }
        if (periodId !== undefined) {
            params.push(normalizeUuid(periodId));
            conditions.push(`s.period_id = $${params.length}`);
        }
        if (eventId !== undefined) {
            params.push(normalizeUuid(eventId));
            conditions.push(`ep.event_id = $${params.length}`);
        }
        if (entryMode !== undefined) {
            params.push(entryMode);
            conditions.push(`s.entry_mode = $${params.length}`);
        }
        if (status !== undefined) {
            params.push(status);
            conditions.push(`s.status = $${params.length}`);
        }
        if (paymentMethod !== undefined) {
            params.push(paymentMethod);
            conditions.push(`s.payment_method = $${params.length}`);
        }
        if (fromDate !== undefined) {
            params.push(fromDate);
            conditions.push(`s.transaction_date >= $${params.length}::date`);
        }
        if (toDate !== undefined) {
            params.push(toDate);
            conditions.push(`s.transaction_date <= $${params.length}::date`);
        }
        if (typeof search === 'string' && search.trim()) {
            params.push(`%${escapeLikePattern(search.trim())}%`);
            const pIdx = `$${params.length}`;
            conditions.push(
                `(br.name ILIKE ${pIdx} ESCAPE '\\' OR ev.name ILIKE ${pIdx} ESCAPE '\\' OR sc.name ILIKE ${pIdx} ESCAPE '\\' OR s.customer_name ILIKE ${pIdx} ESCAPE '\\' OR EXISTS (SELECT 1 FROM public.sale_items si_s LEFT JOIN public.products p_s ON p_s.id = si_s.product_id LEFT JOIN public.snackboxes sb_s ON sb_s.id = si_s.snackbox_id WHERE si_s.sale_id = s.id AND (p_s.name ILIKE ${pIdx} ESCAPE '\\' OR sb_s.name ILIKE ${pIdx} ESCAPE '\\')))`
            );
        }

        const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

        const { rows: [summaryRow] } = await db.query(
            `WITH filtered_sales AS (
                SELECT s.id, s.status, s.total_amount
                FROM public.sales s
                JOIN public.sales_channels sc ON sc.id = s.channel_id
                LEFT JOIN public.consignment_branches br ON br.id = s.branch_id
                LEFT JOIN public.event_periods ep ON ep.id = s.period_id
                LEFT JOIN public.events ev ON ev.id = ep.event_id
                ${whereSql}
             ),
             posted_hpp AS (
                SELECT COALESCE(SUM(si.hpp_total), 0)::numeric(26,2) AS total_hpp
                FROM public.sale_items si
                JOIN filtered_sales fs ON fs.id = si.sale_id
                WHERE fs.status = 'POSTED'
             )
             SELECT
                count(*)::int AS total_transactions,
                count(*) FILTER (WHERE fs.status = 'POSTED')::int AS posted_transactions,
                count(*) FILTER (WHERE fs.status = 'VOID')::int AS void_transactions,
                COALESCE(SUM(CASE WHEN fs.status = 'POSTED' THEN fs.total_amount ELSE 0 END), 0)::numeric(26,2) AS total_revenue,
                (SELECT total_hpp FROM posted_hpp) AS total_hpp
             FROM filtered_sales fs`,
            params
        );

        const total = summaryRow ? Number(summaryRow.total_transactions) : 0;
        const totalRevenueStr = String(summaryRow ? summaryRow.total_revenue : '0.00');
        const totalHppStr = String(summaryRow ? summaryRow.total_hpp : '0.00');
        const totalRevenueCents = moneyToCents(totalRevenueStr, 'Total pendapatan', {
            maxIntegerDigits: MAX_AGGREGATE_MONEY_INTEGER_DIGITS,
        });
        const totalHppCents = moneyToCents(totalHppStr, 'Total HPP', {
            maxIntegerDigits: MAX_AGGREGATE_MONEY_INTEGER_DIGITS,
        });

        const offset = (page - 1) * limit;
        const { rows: saleRows } = await db.query(
            `SELECT s.id, s.entry_mode, s.entry_reason, s.channel_id,
                    sc.name AS channel_name, sc.channel_kind,
                    s.branch_id, br.name AS branch_name, br.branch_code,
                    br.partner_id, cp.name AS partner_name,
                    s.period_id, ep.event_id, ev.name AS event_name, ep.location AS period_location,
                    to_char(s.transaction_date, 'YYYY-MM-DD') AS transaction_date,
                    s.transaction_at, s.timing_basis, s.payment_method,
                    s.customer_name, s.customer_whatsapp,
                    s.total_amount, s.status, s.version,
                    s.created_by, cb.username AS created_by_username,
                    s.voided_by, vb.username AS voided_by_username,
                    s.voided_at, s.void_reason,
                    s.created_at, s.updated_at
             FROM public.sales s
             JOIN public.sales_channels sc ON sc.id = s.channel_id
             LEFT JOIN public.consignment_branches br ON br.id = s.branch_id
             LEFT JOIN public.consignment_partners cp ON cp.id = br.partner_id
             LEFT JOIN public.event_periods ep ON ep.id = s.period_id
             LEFT JOIN public.events ev ON ev.id = ep.event_id
             JOIN public.users cb ON cb.id = s.created_by
             LEFT JOIN public.users vb ON vb.id = s.voided_by
             ${whereSql}
             ORDER BY ${orderClause}
             LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
            [...params, limit, offset]
        );

        const saleIds = saleRows.map((row) => row.id);
        let sales;
        if (includeItems) {
            const itemsMap = await loadSaleItemsBySaleIds(db, saleIds);
            const snackboxItemIds = [];
            for (const items of itemsMap.values()) {
                for (const item of items) {
                    if (item.snackbox_id !== null && item.snackbox_id !== undefined) {
                        snackboxItemIds.push(item.id);
                    }
                }
            }
            const componentsByItemId = await loadSaleItemComponentsByItemIds(db, snackboxItemIds);

            sales = saleRows.map((row) =>
                formatOwnerSale(row, itemsMap.get(row.id) || [], componentsByItemId)
            );
        } else {
            const hppBySaleId = new Map();
            if (saleIds.length > 0) {
                const { rows: hppRows } = await db.query(
                    `SELECT sale_id, COALESCE(SUM(hpp_total), 0)::numeric(26, 2) AS total_hpp
                     FROM public.sale_items
                     WHERE sale_id = ANY($1::uuid[])
                     GROUP BY sale_id`,
                    [saleIds]
                );
                for (const hppRow of hppRows) {
                    hppBySaleId.set(hppRow.sale_id, String(hppRow.total_hpp));
                }
            }
            const emptyMap = new Map();
            sales = saleRows.map((row) =>
                formatOwnerSale(row, [], emptyMap, {
                    includeItems: false,
                    totalHppOverride: hppBySaleId.get(row.id) ?? '0.00',
                })
            );
        }

        return {
            sales,
            summary: {
                total_transactions: total,
                posted_transactions: summaryRow ? Number(summaryRow.posted_transactions) : 0,
                void_transactions: summaryRow ? Number(summaryRow.void_transactions) : 0,
                total_revenue: centsToMoney(totalRevenueCents),
                total_hpp: centsToMoney(totalHppCents),
                total_gross_margin: formatSignedCentsToMoney(totalRevenueCents - totalHppCents),
            },
            pagination: buildPaginationMeta({ page, limit, total }),
        };
    }

    async function getSaleById({ saleId } = {}) {
        if (!isValidUuid(saleId)) {
            throw new AppError('Format ID penjualan harus berupa UUID yang valid.', 400);
        }

        const sale = await loadOwnerSaleById(db, saleId);
        if (!sale) {
            throw new AppError('Data penjualan tidak ditemukan.', 404);
        }

        return sale;
    }

    async function voidSale({ actorId, actorSessionId, saleId, data } = {}) {
        if (!isValidUuid(saleId)) {
            throw new AppError('Format ID penjualan harus berupa UUID yang valid.', 400);
        }
        if (!data || typeof data !== 'object') {
            throw new AppError('Data VOID penjualan wajib diisi.', 400);
        }

        const expectedVersion = normalizeStrictVersion(data.version);
        const voidReason = normalizeRequiredReason(data.void_reason, 'Alasan VOID (void_reason)', 500);
        const normalizedSaleId = normalizeUuid(saleId);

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

            const { rows: preRows } = await client.query(
                `SELECT s.id, s.entry_mode, s.channel_id, s.branch_id, s.period_id,
                        ep.event_id,
                        to_char(s.transaction_date, 'YYYY-MM-DD') AS transaction_date,
                        s.status, s.version
                 FROM public.sales s
                 LEFT JOIN public.event_periods ep ON ep.id = s.period_id
                 WHERE s.id = $1`,
                [normalizedSaleId]
            );
            const preSale = preRows[0];
            if (!preSale) {
                throw new AppError('Data penjualan tidak ditemukan.', 404);
            }

            let preProductIds = [];
            if (preSale.period_id !== null) {
                const { rows: preItemRows } = await client.query(
                    `SELECT DISTINCT product_id
                     FROM public.sale_items
                     WHERE sale_id = $1
                       AND product_id IS NOT NULL
                     ORDER BY product_id ASC`,
                    [normalizedSaleId]
                );
                preProductIds = preItemRows.map((r) => r.product_id);
            }

            const lockedStockByKey = new Map();
            if (preSale.period_id !== null) {
                await client.query(
                    `SELECT id
                     FROM public.events
                     WHERE id = $1
                     FOR SHARE`,
                    [preSale.event_id]
                );
                await client.query(
                    `SELECT id
                     FROM public.event_periods
                     WHERE id = $1
                     FOR SHARE`,
                    [preSale.period_id]
                );

                if (preProductIds.length > 0) {
                    const { rows: lockedStockRows } = await client.query(
                        `SELECT id, period_id, to_char(stock_date, 'YYYY-MM-DD') AS stock_date,
                                product_id, initial_stock, real_time_stock, version
                         FROM public.event_daily_stocks
                         WHERE period_id = $1
                           AND stock_date = $2::date
                           AND product_id = ANY($3::uuid[])
                         ORDER BY stock_date ASC, product_id ASC, id ASC
                         FOR UPDATE`,
                        [preSale.period_id, preSale.transaction_date, preProductIds]
                    );
                    for (const stockRow of lockedStockRows) {
                        lockedStockByKey.set(`${stockRow.stock_date}|${stockRow.product_id}`, stockRow);
                    }
                }
            }

            const { rows: saleRows } = await client.query(
                `SELECT id, entry_mode, entry_reason, channel_id, branch_id, period_id,
                        to_char(transaction_date, 'YYYY-MM-DD') AS transaction_date,
                        transaction_at,
                        to_char(transaction_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS transaction_at_iso,
                        timing_basis, payment_method, customer_name, customer_whatsapp,
                        total_amount, status, version, created_by, voided_by, voided_at,
                        to_char(voided_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS voided_at_iso,
                        void_reason
                 FROM public.sales
                 WHERE id = $1
                 FOR UPDATE`,
                [normalizedSaleId]
            );
            const lockedSale = saleRows[0];
            if (!lockedSale) {
                throw new AppError('Data penjualan tidak ditemukan.', 404);
            }

            if (lockedSale.status === 'VOID') {
                throw new AppError(
                    'Penjualan sudah berstatus VOID dan tidak dapat di-VOID ulang.',
                    409
                );
            }

            if (
                Number(lockedSale.version) !== expectedVersion ||
                Number(lockedSale.version) !== Number(preSale.version)
            ) {
                throw new AppError(
                    'Data penjualan telah berubah oleh proses lain. Muat ulang dan coba lagi.',
                    409,
                    'STALE_VERSION'
                );
            }

            const itemsMap = await loadSaleItemsBySaleIds(client, [lockedSale.id]);
            const existingItems = itemsMap.get(lockedSale.id) || [];
            const snackboxItemIds = existingItems
                .filter((it) => it.snackbox_id !== null && it.snackbox_id !== undefined)
                .map((it) => it.id);
            const existingComponentsByItemId = await loadSaleItemComponentsByItemIds(
                client,
                snackboxItemIds
            );

            const beforeData = buildSaleAuditSnapshot(
                lockedSale,
                existingItems,
                existingComponentsByItemId
            );

            const stockAdjustments = [];
            if (lockedSale.period_id !== null) {
                const qtyByProductId = new Map();
                for (const it of existingItems) {
                    if (it.product_id !== null && it.product_id !== undefined) {
                        qtyByProductId.set(
                            it.product_id,
                            (qtyByProductId.get(it.product_id) || 0) + Number(it.quantity)
                        );
                    }
                }
                const sortedEventEntries = Array.from(qtyByProductId.entries()).sort(([a], [b]) =>
                    a < b ? -1 : a > b ? 1 : 0
                );

                const voidOpKey = `SALE_VOID:${lockedSale.id}`;
                for (const [productId, qty] of sortedEventEntries) {
                    const stockKey = `${lockedSale.transaction_date}|${productId}`;
                    const lockedStock = lockedStockByKey.get(stockKey);
                    if (!lockedStock) {
                        throw new AppError(
                            'Alokasi stok harian event tidak ditemukan untuk pengembalian VOID.',
                            409
                        );
                    }

                    const initialBefore = Number(lockedStock.initial_stock);
                    const availableBefore = Number(lockedStock.real_time_stock);
                    const availableAfter = availableBefore + qty;
                    if (availableAfter > MAX_PG_INT4) {
                        throw new AppError(
                            'Saldo stok setelah pengembalian VOID melebihi batas integer maksimum.',
                            400
                        );
                    }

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
                         VALUES ($1, NULL, $2, 'SALE_VOID', $3, $4, $5, $6, $7, $8, statement_timestamp(), $9)`,
                        [
                            lockedStock.id,
                            lockedSale.id,
                            initialBefore,
                            initialBefore,
                            availableBefore,
                            availableAfter,
                            actor.id,
                            voidReason,
                            voidOpKey,
                        ]
                    );

                    stockAdjustments.push({
                        daily_stock_id: lockedStock.id,
                        product_id: productId,
                        stock_date: lockedSale.transaction_date,
                        quantity_restored: qty,
                        available_before: availableBefore,
                        available_after: availableAfter,
                    });
                }
            }

            const { rows: [updatedSale] } = await client.query(
                `UPDATE public.sales
                 SET status = 'VOID',
                     voided_by = $2,
                     voided_at = statement_timestamp(),
                     void_reason = $3,
                     version = version + 1,
                     updated_at = now()
                 WHERE id = $1
                 RETURNING id, status, version, voided_by,
                           to_char(voided_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS voided_at_iso,
                           void_reason`,
                [lockedSale.id, actor.id, voidReason]
            );

            const afterData = {
                ...beforeData,
                status: updatedSale.status,
                version: Number(updatedSale.version),
                voided_by: updatedSale.voided_by,
                voided_at: updatedSale.voided_at_iso,
                void_reason: updatedSale.void_reason,
            };
            if (stockAdjustments.length > 0) {
                afterData.stock_adjustments = stockAdjustments;
            }

            await auditService.recordAuditLog(client, {
                actorId: actor.id,
                action: 'SALE_VOID',
                entityType: 'SALE',
                entityId: lockedSale.id,
                reason: voidReason,
                beforeData,
                afterData,
            });

            const enrichedSale = await loadOwnerSaleById(client, lockedSale.id);

            await client.query('COMMIT');
            inTransaction = false;

            return enrichedSale;
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw mapPgSaleError(error);
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }
    }

    async function updateSale({ actorId, actorSessionId, saleId, data } = {}) {
        if (!isValidUuid(saleId)) {
            throw new AppError('Format ID penjualan harus berupa UUID yang valid.', 400);
        }
        if (!data || typeof data !== 'object') {
            throw new AppError('Data koreksi penjualan wajib diisi.', 400);
        }

        const expectedVersion = normalizeStrictVersion(data.version);
        const reason = normalizeRequiredReason(data.reason, 'Alasan koreksi (reason)', 500);
        const normalizedSaleId = normalizeUuid(saleId);

        const hasPaymentMethod = hasOwn(data, 'payment_method');
        const hasCustomerName = hasOwn(data, 'customer_name');
        const hasCustomerWhatsapp = hasOwn(data, 'customer_whatsapp');
        const hasBranchId = hasOwn(data, 'branch_id');
        const hasEntryReason = hasOwn(data, 'entry_reason');
        const hasTransactionDate = hasOwn(data, 'transaction_date');
        const hasTimingBasis = hasOwn(data, 'timing_basis');
        const hasTransactionAt = hasOwn(data, 'transaction_at');
        const hasItems = hasOwn(data, 'items');

        if (
            !hasPaymentMethod &&
            !hasCustomerName &&
            !hasCustomerWhatsapp &&
            !hasBranchId &&
            !hasEntryReason &&
            !hasTransactionDate &&
            !hasTimingBasis &&
            !hasTransactionAt &&
            !hasItems
        ) {
            throw new AppError('Minimal satu field penjualan yang ingin dikoreksi wajib diisi.', 400);
        }

        if (hasPaymentMethod && !PAYMENT_METHODS.includes(data.payment_method)) {
            throw new AppError('Metode pembayaran tidak valid.', 400);
        }

        const normalizedCustomerName = hasCustomerName
            ? normalizeNullableTextValue(data.customer_name, 'Nama pembeli', 120)
            : undefined;
        const normalizedCustomerWhatsapp = hasCustomerWhatsapp
            ? normalizeNullableWhatsappValue(data.customer_whatsapp, 'Nomor WhatsApp pembeli')
            : undefined;
        const normalizedEntryReason = hasEntryReason
            ? normalizeNullableTextValue(data.entry_reason, 'Alasan pencatatan (entry_reason)', 500)
            : undefined;

        let normalizedBranchId;
        if (hasBranchId) {
            if (data.branch_id === null) {
                normalizedBranchId = null;
            } else {
                if (!isValidUuid(data.branch_id)) {
                    throw new AppError('Format branch_id harus berupa UUID yang valid atau null.', 400);
                }
                normalizedBranchId = normalizeUuid(data.branch_id);
            }
        }

        let normalizedTransactionDate;
        if (hasTransactionDate) {
            const rawDate =
                typeof data.transaction_date === 'string'
                    ? data.transaction_date.trim()
                    : data.transaction_date;
            if (!isValidDateString(rawDate)) {
                throw new AppError(
                    'Format tanggal transaksi (transaction_date) harus YYYY-MM-DD yang valid.',
                    400
                );
            }
            normalizedTransactionDate = rawDate;
        }

        if (
            hasTimingBasis &&
            data.timing_basis !== TIMING_BASES.EXACT &&
            data.timing_basis !== TIMING_BASES.DATE_ONLY
        ) {
            throw new AppError('timing_basis harus EXACT atau DATE_ONLY.', 400);
        }

        let normalizedTransactionAt;
        if (hasTransactionAt) {
            if (data.transaction_at === null) {
                normalizedTransactionAt = null;
            } else {
                normalizedTransactionAt = normalizeInstantForSql(
                    data.transaction_at,
                    'Format waktu transaksi (transaction_at) tidak valid (sertakan zona waktu eksplisit Z atau ±HH:MM).'
                );
            }
        }

        if (
            hasTimingBasis &&
            data.timing_basis === TIMING_BASES.DATE_ONLY &&
            hasTransactionAt &&
            normalizedTransactionAt !== null
        ) {
            throw new AppError(
                'transaction_at tidak boleh diisi saat timing_basis adalah DATE_ONLY.',
                400
            );
        }
        if (
            hasTimingBasis &&
            data.timing_basis === TIMING_BASES.EXACT &&
            hasTransactionAt &&
            normalizedTransactionAt === null
        ) {
            throw new AppError('transaction_at wajib diisi saat timing_basis adalah EXACT.', 400);
        }

        let incomingItems = null;
        if (hasItems) {
            if (!Array.isArray(data.items) || data.items.length === 0) {
                throw new AppError('Minimal 1 item wajib diisi dalam penjualan.', 400);
            }
            if (data.items.length > 100) {
                throw new AppError('Maksimal 100 item dalam satu transaksi penjualan.', 400);
            }

            incomingItems = [];
            const seenItemIds = new Set();
            const seenStandaloneProducts = new Set();

            for (const rawItem of data.items) {
                if (!rawItem || typeof rawItem !== 'object') {
                    throw new AppError('Format item penjualan tidak valid.', 400);
                }

                let itemId = null;
                if (rawItem.id !== undefined) {
                    if (!isValidUuid(rawItem.id)) {
                        throw new AppError('Format ID item penjualan harus berupa UUID yang valid.', 400);
                    }
                    itemId = normalizeUuid(rawItem.id);
                    if (seenItemIds.has(itemId)) {
                        throw new AppError(
                            'Tidak boleh ada id item penjualan yang duplikat dalam satu koreksi.',
                            400
                        );
                    }
                    seenItemIds.add(itemId);
                }

                const hasProduct = rawItem.product_id !== undefined;
                const hasSnackbox = rawItem.snackbox_id !== undefined;
                if (hasProduct && hasSnackbox) {
                    throw new AppError(
                        'Setiap item hanya boleh berisi product_id atau snackbox_id, tidak keduanya.',
                        400
                    );
                }
                if (!hasProduct && !hasSnackbox) {
                    throw new AppError('Setiap item wajib berisi product_id atau snackbox_id.', 400);
                }

                const qty = rawItem.quantity;
                if (typeof qty !== 'number' || !Number.isInteger(qty) || qty < 1 || qty > 100000) {
                    throw new AppError(
                        'Jumlah item penjualan wajib berupa angka bulat 1-100000.',
                        400
                    );
                }

                let unitPrice;
                if (rawItem.unit_price !== undefined) {
                    unitPrice = parseNonNegativeMoney(
                        rawItem.unit_price,
                        'Harga jual satuan (unit_price)',
                        { maxIntegerDigits: MAX_MONEY_INTEGER_DIGITS }
                    );
                }

                if (hasProduct) {
                    if (!isValidUuid(rawItem.product_id)) {
                        throw new AppError('Format ID produk harus berupa UUID yang valid.', 400);
                    }
                    if (rawItem.components !== undefined) {
                        throw new AppError(
                            'Field components hanya diizinkan untuk item snackbox.',
                            400
                        );
                    }
                    const productId = normalizeUuid(rawItem.product_id);
                    if (seenStandaloneProducts.has(productId)) {
                        throw new AppError(
                            'Tidak boleh ada product_id produk satuan duplikat dalam satu transaksi penjualan.',
                            400
                        );
                    }
                    seenStandaloneProducts.add(productId);

                    incomingItems.push({
                        id: itemId,
                        item_type: 'PRODUCT',
                        product_id: productId,
                        snackbox_id: null,
                        quantity: qty,
                        unit_price: unitPrice,
                        components: null,
                    });
                } else {
                    if (!isValidUuid(rawItem.snackbox_id)) {
                        throw new AppError('Format ID snackbox harus berupa UUID yang valid.', 400);
                    }
                    let normalizedComponents = null;
                    if (rawItem.components !== undefined) {
                        if (!Array.isArray(rawItem.components) || rawItem.components.length === 0) {
                            throw new AppError(
                                'Daftar komponen snackbox minimal berisi 1 produk.',
                                400
                            );
                        }
                        if (rawItem.components.length > 50) {
                            throw new AppError(
                                'Daftar komponen snackbox maksimal 50 produk per item.',
                                400
                            );
                        }

                        const seenCompProducts = new Set();
                        normalizedComponents = [];
                        for (const comp of rawItem.components) {
                            if (!comp || typeof comp !== 'object' || !isValidUuid(comp.product_id)) {
                                throw new AppError(
                                    'Format ID produk komponen snackbox harus berupa UUID yang valid.',
                                    400
                                );
                            }
                            const compQty = comp.quantity_per_package;
                            if (
                                typeof compQty !== 'number' ||
                                !Number.isInteger(compQty) ||
                                compQty < 1 ||
                                compQty > 10000
                            ) {
                                throw new AppError(
                                    'Jumlah komponen per paket wajib berupa angka bulat 1-10000.',
                                    400
                                );
                            }
                            const compProductId = normalizeUuid(comp.product_id);
                            if (seenCompProducts.has(compProductId)) {
                                throw new AppError(
                                    'Tidak boleh ada product_id duplikat pada komponen snackbox.',
                                    400
                                );
                            }
                            seenCompProducts.add(compProductId);
                            normalizedComponents.push({
                                product_id: compProductId,
                                quantity_per_package: compQty,
                            });
                        }
                        normalizedComponents.sort((a, b) =>
                            a.product_id < b.product_id ? -1 : a.product_id > b.product_id ? 1 : 0
                        );
                    }

                    incomingItems.push({
                        id: itemId,
                        item_type: 'SNACKBOX',
                        product_id: null,
                        snackbox_id: normalizeUuid(rawItem.snackbox_id),
                        quantity: qty,
                        unit_price: unitPrice,
                        components: normalizedComponents,
                    });
                }
            }
        }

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

            // Unlocked pre-lookup ONLY to discover parent/catalog/stock lock targets
            const { rows: preRows } = await client.query(
                `SELECT s.id, s.entry_mode, s.entry_reason, s.channel_id, sc.channel_kind,
                        s.branch_id, s.period_id, ep.event_id,
                        to_char(s.transaction_date, 'YYYY-MM-DD') AS transaction_date,
                        to_char(s.transaction_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS transaction_at_iso,
                        s.timing_basis, s.status, s.version
                 FROM public.sales s
                 JOIN public.sales_channels sc ON sc.id = s.channel_id
                 LEFT JOIN public.event_periods ep ON ep.id = s.period_id
                 WHERE s.id = $1`,
                [normalizedSaleId]
            );
            const preSale = preRows[0];
            if (!preSale) {
                throw new AppError('Data penjualan tidak ditemukan.', 404);
            }

            const preItemsMap = await loadSaleItemsBySaleIds(client, [preSale.id]);
            const preItems = preItemsMap.get(preSale.id) || [];
            const preSnackboxItemIds = preItems
                .filter((it) => it.snackbox_id !== null && it.snackbox_id !== undefined)
                .map((it) => it.id);
            const preComponentsByItemId = await loadSaleItemComponentsByItemIds(
                client,
                preSnackboxItemIds
            );

            // Validate entry-mode / channel compatibility against pre-lookup invariants (channel/period/entry_mode are immutable)
            const isEventSale = preSale.period_id !== null;
            if (hasBranchId) {
                if (preSale.channel_kind !== 'CONSIGNMENT') {
                    throw new AppError(
                        'branch_id hanya dapat diubah pada penjualan kanal CONSIGNMENT.',
                        400
                    );
                }
                if (normalizedBranchId === null) {
                    throw new AppError(
                        'branch_id tidak boleh dikosongkan pada penjualan kanal CONSIGNMENT.',
                        400
                    );
                }
            }

            if (preSale.entry_mode === ENTRY_MODES.POS) {
                if (hasTransactionDate && normalizedTransactionDate !== preSale.transaction_date) {
                    throw new AppError(
                        'Tanggal transaksi POS tidak dapat diubah. Gunakan VOID jika perlu membatalkan transaksi.',
                        400
                    );
                }
                if (hasTimingBasis && data.timing_basis !== TIMING_BASES.EXACT) {
                    throw new AppError('timing_basis transaksi POS tidak dapat diubah.', 400);
                }
                if (hasTransactionAt && normalizedTransactionAt === null) {
                    throw new AppError(
                        'Waktu transaksi (transaction_at) POS tidak dapat dihapus.',
                        400
                    );
                }
                if (hasEntryReason && normalizedEntryReason !== null) {
                    throw new AppError('entry_reason tidak berlaku untuk transaksi POS.', 400);
                }
            } else if (preSale.entry_mode === ENTRY_MODES.OWNER_EVENT_BACKFILL) {
                if (hasEntryReason && normalizedEntryReason === null) {
                    throw new AppError(
                        'entry_reason tidak boleh dikosongkan untuk OWNER_EVENT_BACKFILL.',
                        400
                    );
                }
            }

            if (isEventSale && hasItems) {
                for (const item of incomingItems) {
                    if (item.item_type === 'SNACKBOX') {
                        throw new AppError(
                            'Snackbox hanya tersedia untuk penjualan manual di luar event.',
                            400
                        );
                    }
                    if (item.unit_price !== undefined) {
                        throw new AppError(
                            'unit_price tidak boleh diisi pada penjualan event (POS / OWNER_EVENT_BACKFILL) karena harga ditentukan dari histori harga server.',
                            400
                        );
                    }
                }
            }

            const nextTransactionDate =
                preSale.entry_mode === ENTRY_MODES.POS
                    ? preSale.transaction_date
                    : hasTransactionDate
                      ? normalizedTransactionDate
                      : preSale.transaction_date;
            const nextTimingBasis =
                preSale.entry_mode === ENTRY_MODES.POS
                    ? TIMING_BASES.EXACT
                    : hasTimingBasis
                      ? data.timing_basis
                      : preSale.timing_basis;

            let nextTransactionAt;
            if (preSale.entry_mode === ENTRY_MODES.POS) {
                nextTransactionAt = preSale.transaction_at_iso;
            } else if (hasTransactionAt) {
                nextTransactionAt = normalizedTransactionAt;
            } else if (nextTimingBasis === TIMING_BASES.DATE_ONLY) {
                nextTransactionAt = null;
            } else {
                nextTransactionAt = preSale.transaction_at_iso;
            }

            if (nextTimingBasis === TIMING_BASES.EXACT && nextTransactionAt === null) {
                throw new AppError(
                    'transaction_at wajib diisi saat timing_basis adalah EXACT.',
                    400
                );
            }
            if (nextTimingBasis === TIMING_BASES.DATE_ONLY && nextTransactionAt !== null) {
                throw new AppError(
                    'transaction_at tidak boleh diisi saat timing_basis adalah DATE_ONLY.',
                    400
                );
            }

            // Step 3.1: Lock Event & Event Period FOR SHARE (or check non-event time via statement_timestamp)
            let instantChanged = false;
            if (isEventSale) {
                await client.query(
                    `SELECT id
                     FROM public.events
                     WHERE id = $1
                     FOR SHARE`,
                    [preSale.event_id]
                );

                const candidateInstantForCompare =
                    preSale.entry_mode === ENTRY_MODES.POS && hasTransactionAt
                        ? normalizedTransactionAt
                        : nextTransactionAt;

                const { rows: periodRows } = await client.query(
                    `SELECT id, event_id, starts_at, ends_at,
                            to_char((starts_at AT TIME ZONE 'Asia/Jakarta')::date, 'YYYY-MM-DD') AS period_start_wib_date,
                            to_char(((ends_at - interval '1 microsecond') AT TIME ZONE 'Asia/Jakarta')::date, 'YYYY-MM-DD') AS period_end_wib_date,
                            (starts_at > statement_timestamp()) AS not_started_yet,
                            (ends_at <= statement_timestamp()) AS has_ended,
                            to_char((statement_timestamp() AT TIME ZONE 'Asia/Jakarta')::date, 'YYYY-MM-DD') AS today_wib_date,
                            CASE WHEN $2::timestamptz IS NOT NULL THEN ($2::timestamptz <= statement_timestamp()) ELSE NULL END AS instant_not_future,
                            CASE WHEN $2::timestamptz IS NOT NULL THEN ($2::timestamptz >= starts_at AND $2::timestamptz < ends_at) ELSE NULL END AS instant_inside_period,
                            CASE WHEN $2::timestamptz IS NOT NULL THEN to_char(($2::timestamptz AT TIME ZONE 'Asia/Jakarta')::date, 'YYYY-MM-DD') ELSE NULL END AS instant_wib_date,
                            CASE
                                WHEN $2::timestamptz IS NOT NULL AND $3::timestamptz IS NOT NULL THEN ($2::timestamptz <> $3::timestamptz)
                                WHEN ($2::timestamptz IS NULL) <> ($3::timestamptz IS NULL) THEN true
                                ELSE false
                            END AS instant_changed
                     FROM public.event_periods
                     WHERE id = $1
                     FOR SHARE`,
                    [preSale.period_id, candidateInstantForCompare, preSale.transaction_at_iso]
                );
                const lockedPeriod = periodRows[0];
                if (!lockedPeriod) {
                    throw new AppError('Periode event tidak ditemukan.', 404);
                }

                instantChanged = Boolean(lockedPeriod.instant_changed);

                if (preSale.entry_mode === ENTRY_MODES.POS) {
                    if (hasTransactionAt && instantChanged) {
                        throw new AppError(
                            'Waktu transaksi (transaction_at) POS tidak dapat diubah.',
                            400
                        );
                    }
                    instantChanged = false;
                } else {
                    if (lockedPeriod.not_started_yet) {
                        throw new AppError(
                            'Periode event belum dimulai sehingga koreksi backfill event belum dapat dicatat.',
                            400
                        );
                    }
                    if (nextTransactionDate > lockedPeriod.today_wib_date) {
                        throw new AppError(
                            'Tanggal transaksi (transaction_date) tidak boleh melebihi hari ini (WIB).',
                            400
                        );
                    }
                    if (
                        nextTransactionDate < lockedPeriod.period_start_wib_date ||
                        nextTransactionDate > lockedPeriod.period_end_wib_date
                    ) {
                        throw new AppError(
                            'Tanggal transaksi harus berada dalam rentang tanggal periode event.',
                            400
                        );
                    }
                    if (
                        preSale.entry_mode === ENTRY_MODES.OWNER_EVENT_BACKFILL &&
                        !lockedPeriod.has_ended &&
                        nextTransactionDate >= lockedPeriod.today_wib_date
                    ) {
                        throw new AppError(
                            'Backfill penjualan event hanya dapat menggunakan hari yang sudah lewat atau periode yang sudah berakhir.',
                            400
                        );
                    }
                    if (nextTimingBasis === TIMING_BASES.EXACT) {
                        if (!lockedPeriod.instant_not_future) {
                            throw new AppError(
                                'Waktu transaksi (transaction_at) tidak boleh di masa depan.',
                                400
                            );
                        }
                        if (!lockedPeriod.instant_inside_period) {
                            throw new AppError(
                                'Waktu transaksi (transaction_at) harus berada dalam rentang periode event.',
                                400
                            );
                        }
                        if (lockedPeriod.instant_wib_date !== nextTransactionDate) {
                            throw new AppError(
                                'Tanggal WIB dari transaction_at harus sesuai dengan transaction_date.',
                                400
                            );
                        }
                    }
                }
            } else {
                const { rows: [timeCheck] } = await client.query(
                    `SELECT
                        to_char((statement_timestamp() AT TIME ZONE 'Asia/Jakarta')::date, 'YYYY-MM-DD') AS today_wib_date,
                        CASE WHEN $1::timestamptz IS NOT NULL THEN ($1::timestamptz <= statement_timestamp()) ELSE NULL END AS instant_not_future,
                        CASE WHEN $1::timestamptz IS NOT NULL THEN to_char(($1::timestamptz AT TIME ZONE 'Asia/Jakarta')::date, 'YYYY-MM-DD') ELSE NULL END AS instant_wib_date,
                        CASE
                            WHEN $1::timestamptz IS NOT NULL AND $2::timestamptz IS NOT NULL THEN ($1::timestamptz <> $2::timestamptz)
                            WHEN ($1::timestamptz IS NULL) <> ($2::timestamptz IS NULL) THEN true
                            ELSE false
                        END AS instant_changed`,
                    [nextTransactionAt, preSale.transaction_at_iso]
                );
                instantChanged = Boolean(timeCheck.instant_changed);

                if (nextTransactionDate > timeCheck.today_wib_date) {
                    throw new AppError(
                        'Tanggal transaksi (transaction_date) tidak boleh melebihi hari ini (WIB).',
                        400
                    );
                }
                if (nextTimingBasis === TIMING_BASES.EXACT) {
                    if (!timeCheck.instant_not_future) {
                        throw new AppError(
                            'Waktu transaksi (transaction_at) tidak boleh di masa depan.',
                            400
                        );
                    }
                    if (timeCheck.instant_wib_date !== nextTransactionDate) {
                        throw new AppError(
                            'Tanggal WIB dari transaction_at harus sesuai dengan transaction_date.',
                            400
                        );
                    }
                }
            }

            // Step 3.2: Lock sales_channels FOR SHARE
            await client.query(
                `SELECT id, name, channel_kind, is_active
                 FROM public.sales_channels
                 WHERE id = $1
                 FOR SHARE`,
                [preSale.channel_id]
            );

            // Step 3.3: Lock consignment branch & partner FOR SHARE when CONSIGNMENT
            const nextBranchId =
                preSale.channel_kind === 'CONSIGNMENT'
                    ? hasBranchId
                        ? normalizedBranchId
                        : preSale.branch_id
                    : null;
            const isBranchChanged =
                preSale.channel_kind === 'CONSIGNMENT' && nextBranchId !== preSale.branch_id;

            if (preSale.channel_kind === 'CONSIGNMENT' && nextBranchId !== null) {
                const { rows: branchRows } = await client.query(
                    `SELECT id, partner_id, name, is_active
                     FROM public.consignment_branches
                     WHERE id = $1
                     FOR SHARE`,
                    [nextBranchId]
                );
                const targetBranch = branchRows[0];
                if (!targetBranch) {
                    throw new AppError('Cabang konsinyasi tidak ditemukan.', 404);
                }
                if (isBranchChanged && !targetBranch.is_active) {
                    throw new AppError(
                        'Cabang konsinyasi tidak aktif dan tidak dapat digunakan.',
                        400
                    );
                }

                const { rows: partnerRows } = await client.query(
                    `SELECT id, name, is_active
                     FROM public.consignment_partners
                     WHERE id = $1
                     FOR SHARE`,
                    [targetBranch.partner_id]
                );
                const targetPartner = partnerRows[0];
                if (!targetPartner) {
                    throw new AppError('Mitra konsinyasi tidak ditemukan.', 404);
                }
                if (isBranchChanged && !targetPartner.is_active) {
                    throw new AppError(
                        'Mitra konsinyasi tidak aktif dan tidak dapat digunakan.',
                        400
                    );
                }
            }

            const preTimingChanged =
                nextTransactionDate !== preSale.transaction_date ||
                nextTimingBasis !== preSale.timing_basis ||
                instantChanged;

            // Step 3.4: Collect and lock all candidate snackboxes ORDER BY id ASC FOR SHARE
            const candidateSnackboxIdsSet = new Set();
            for (const item of preItems) {
                if (item.snackbox_id) {
                    candidateSnackboxIdsSet.add(item.snackbox_id);
                }
            }
            if (hasItems) {
                for (const item of incomingItems) {
                    if (item.snackbox_id) {
                        candidateSnackboxIdsSet.add(item.snackbox_id);
                    }
                }
            }
            const sortedCandidateSnackboxIds = Array.from(candidateSnackboxIdsSet).sort();
            const snackboxById = new Map();
            const resolvedSnackboxVersions = new Map();

            if (sortedCandidateSnackboxIds.length > 0) {
                const { rows: snackboxRows } = await client.query(
                    `SELECT id, name, is_active
                     FROM public.snackboxes
                     WHERE id = ANY($1::uuid[])
                     ORDER BY id ASC
                     FOR SHARE`,
                    [sortedCandidateSnackboxIds]
                );
                for (const sb of snackboxRows) {
                    snackboxById.set(sb.id, sb);
                }

                const incomingSnackboxIdsSet = new Set(
                    hasItems
                        ? incomingItems
                              .filter((it) => it.snackbox_id)
                              .map((it) => it.snackbox_id)
                        : []
                );

                const snackboxVersionCache = new Map();
                for (const sbId of sortedCandidateSnackboxIds) {
                    const sb = snackboxById.get(sbId);
                    const isIncomingSb = incomingSnackboxIdsSet.has(sbId);

                    if (!sb && isIncomingSb) {
                        throw new AppError('Snackbox tidak ditemukan.', 404);
                    }
                    if (sb && (isIncomingSb || preTimingChanged)) {
                        const cacheKey = `${sbId}:${nextTransactionDate}`;
                        let resolvedVersion = snackboxVersionCache.get(cacheKey);
                        if (!resolvedVersion) {
                            resolvedVersion = await snackboxService.resolveSnackboxVersionForDate(
                                client,
                                {
                                    snackboxId: sbId,
                                    businessDate: nextTransactionDate,
                                }
                            );
                            snackboxVersionCache.set(cacheKey, resolvedVersion);
                        }
                        resolvedSnackboxVersions.set(sbId, resolvedVersion);
                    }
                }
            }

            // Step 3.5: Collect union of all candidate product IDs and lock products ORDER BY id ASC FOR SHARE
            const candidateProductIdsSet = new Set();
            for (const item of preItems) {
                if (item.product_id) {
                    candidateProductIdsSet.add(item.product_id);
                }
                const comps = preComponentsByItemId.get(item.id) || [];
                for (const comp of comps) {
                    candidateProductIdsSet.add(comp.product_id);
                }
            }
            if (hasItems) {
                for (const item of incomingItems) {
                    if (item.product_id) {
                        candidateProductIdsSet.add(item.product_id);
                    }
                    if (Array.isArray(item.components)) {
                        for (const comp of item.components) {
                            candidateProductIdsSet.add(comp.product_id);
                        }
                    }
                }
            }
            for (const resolvedVersion of resolvedSnackboxVersions.values()) {
                for (const comp of resolvedVersion.items || []) {
                    candidateProductIdsSet.add(normalizeUuid(comp.product_id));
                }
            }

            const sortedCandidateProductIds = Array.from(candidateProductIdsSet).sort();
            const productById = new Map();
            if (sortedCandidateProductIds.length > 0) {
                const { rows: productRows } = await client.query(
                    `SELECT id, name, is_active, can_sell_individually
                     FROM public.products
                     WHERE id = ANY($1::uuid[])
                     ORDER BY id ASC
                     FOR SHARE`,
                    [sortedCandidateProductIds]
                );
                for (const p of productRows) {
                    productById.set(p.id, p);
                }
            }

            // Step 3.6: Lock ALL affected event_daily_stocks rows ORDER BY stock_date ASC, product_id ASC, id ASC FOR UPDATE
            const lockedStockByKey = new Map();
            const shouldLockEventStocks =
                isEventSale && (hasItems || nextTransactionDate !== preSale.transaction_date);

            if (shouldLockEventStocks) {
                const pairSeen = new Set();
                const pairDates = [];
                const pairProducts = [];

                for (const oldItem of preItems) {
                    if (oldItem.product_id) {
                        const key = `${preSale.transaction_date}|${oldItem.product_id}`;
                        if (!pairSeen.has(key)) {
                            pairSeen.add(key);
                            pairDates.push(preSale.transaction_date);
                            pairProducts.push(oldItem.product_id);
                        }
                    }
                }
                const targetItemsForLock = hasItems ? incomingItems : preItems;
                for (const newItem of targetItemsForLock) {
                    if (newItem.product_id) {
                        const key = `${nextTransactionDate}|${newItem.product_id}`;
                        if (!pairSeen.has(key)) {
                            pairSeen.add(key);
                            pairDates.push(nextTransactionDate);
                            pairProducts.push(newItem.product_id);
                        }
                    }
                }

                if (pairDates.length > 0) {
                    const { rows: lockedStockRows } = await client.query(
                        `SELECT id, period_id, to_char(stock_date, 'YYYY-MM-DD') AS stock_date,
                                product_id, initial_stock, real_time_stock, version
                         FROM public.event_daily_stocks
                         WHERE period_id = $1
                           AND (stock_date, product_id) IN (
                               SELECT d::date, p::uuid
                               FROM unnest($2::text[], $3::uuid[]) AS t(d, p)
                           )
                         ORDER BY stock_date ASC, product_id ASC, id ASC
                         FOR UPDATE`,
                        [preSale.period_id, pairDates, pairProducts]
                    );
                    for (const row of lockedStockRows) {
                        lockedStockByKey.set(`${row.stock_date}|${row.product_id}`, row);
                    }
                }
            }

            // Step 3.7: Lock target sales row FOR UPDATE (LEAF of lock hierarchy)
            const { rows: saleRows } = await client.query(
                `SELECT id, entry_mode, entry_reason, channel_id, branch_id, period_id,
                        to_char(transaction_date, 'YYYY-MM-DD') AS transaction_date,
                        transaction_at,
                        to_char(transaction_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS transaction_at_iso,
                        timing_basis, payment_method, customer_name, customer_whatsapp,
                        total_amount, status, version, created_by, voided_by, voided_at,
                        to_char(voided_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS voided_at_iso,
                        void_reason
                 FROM public.sales
                 WHERE id = $1
                 FOR UPDATE`,
                [normalizedSaleId]
            );
            const lockedSale = saleRows[0];
            if (!lockedSale) {
                throw new AppError('Data penjualan tidak ditemukan.', 404);
            }

            if (lockedSale.status === 'VOID') {
                throw new AppError(
                    'Penjualan yang sudah berstatus VOID tidak dapat dikoreksi.',
                    409
                );
            }

            if (
                Number(lockedSale.version) !== expectedVersion ||
                Number(lockedSale.version) !== Number(preSale.version)
            ) {
                throw new AppError(
                    'Data penjualan telah berubah oleh proses lain. Muat ulang dan coba lagi.',
                    409,
                    'STALE_VERSION'
                );
            }

            const existingItemsMap = await loadSaleItemsBySaleIds(client, [lockedSale.id]);
            const existingItems = existingItemsMap.get(lockedSale.id) || [];
            const existingSnackboxItemIds = existingItems
                .filter((it) => it.snackbox_id !== null && it.snackbox_id !== undefined)
                .map((it) => it.id);
            const existingComponentsByItemId = await loadSaleItemComponentsByItemIds(
                client,
                existingSnackboxItemIds
            );

            const beforeData = buildSaleAuditSnapshot(
                lockedSale,
                existingItems,
                existingComponentsByItemId
            );

            const timingChanged =
                nextTransactionDate !== lockedSale.transaction_date ||
                nextTimingBasis !== lockedSale.timing_basis ||
                instantChanged;

            // Step 4: Item Matching & Snapshot Preservation vs Re-Resolution
            const existingItemsById = new Map(existingItems.map((it) => [it.id, it]));
            const matchedExistingIds = new Set();
            let desiredEntries;

            if (hasItems) {
                desiredEntries = incomingItems.map((item) => ({
                    raw: item,
                    existingItem: null,
                }));

                // Pass 1: explicit item.id match
                for (const entry of desiredEntries) {
                    if (entry.raw.id !== null) {
                        const found = existingItemsById.get(entry.raw.id);
                        if (!found) {
                            throw new AppError(
                                'ID item penjualan tidak ditemukan pada transaksi ini.',
                                400
                            );
                        }
                        entry.existingItem = found;
                        matchedExistingIds.add(found.id);
                    }
                }

                // Pass 2: auto-match un-ID'd incoming items to preserve sale_items.id & snapshot
                const unmatchedExistingProducts = new Map();
                const unmatchedExistingSnackboxGroups = new Map();
                for (const existing of existingItems) {
                    if (matchedExistingIds.has(existing.id)) continue;
                    if (existing.product_id) {
                        unmatchedExistingProducts.set(existing.product_id, existing);
                    } else if (existing.snackbox_id) {
                        if (!unmatchedExistingSnackboxGroups.has(existing.snackbox_id)) {
                            unmatchedExistingSnackboxGroups.set(existing.snackbox_id, []);
                        }
                        unmatchedExistingSnackboxGroups.get(existing.snackbox_id).push(existing);
                    }
                }

                const unIdIncomingSnackboxCounts = new Map();
                for (const entry of desiredEntries) {
                    if (entry.existingItem || entry.raw.item_type !== 'SNACKBOX') continue;
                    const sbId = entry.raw.snackbox_id;
                    unIdIncomingSnackboxCounts.set(
                        sbId,
                        (unIdIncomingSnackboxCounts.get(sbId) || 0) + 1
                    );
                }

                for (const entry of desiredEntries) {
                    if (entry.existingItem) continue;
                    if (entry.raw.item_type === 'PRODUCT') {
                        const match = unmatchedExistingProducts.get(entry.raw.product_id);
                        if (match && !matchedExistingIds.has(match.id)) {
                            entry.existingItem = match;
                            matchedExistingIds.add(match.id);
                        }
                    } else {
                        const sbId = entry.raw.snackbox_id;
                        const existingGroup = unmatchedExistingSnackboxGroups.get(sbId) || [];
                        const incomingCount = unIdIncomingSnackboxCounts.get(sbId) || 0;
                        if (existingGroup.length === 1 && incomingCount === 1) {
                            const match = existingGroup[0];
                            if (!matchedExistingIds.has(match.id)) {
                                entry.existingItem = match;
                                matchedExistingIds.add(match.id);
                            }
                        }
                    }
                }
            } else {
                desiredEntries = existingItems.map((existing) => {
                    matchedExistingIds.add(existing.id);
                    return {
                        raw: {
                            id: existing.id,
                            item_type: existing.product_id ? 'PRODUCT' : 'SNACKBOX',
                            product_id: existing.product_id ?? null,
                            snackbox_id: existing.snackbox_id ?? null,
                            quantity: Number(existing.quantity),
                            unit_price: String(existing.unit_price),
                            components: null,
                        },
                        existingItem: existing,
                    };
                });
            }

            // Collect which products need price_history lookup
            const productIdsNeedingPriceLookup = new Set();
            const itemPlans = [];

            for (const entry of desiredEntries) {
                const { raw, existingItem } = entry;
                if (raw.item_type === 'PRODUCT') {
                    const isSameProduct = Boolean(
                        existingItem && existingItem.product_id === raw.product_id
                    );
                    if (!isSameProduct || timingChanged) {
                        const product = productById.get(raw.product_id);
                        if (!product) {
                            throw new AppError(
                                `Produk dengan ID ${raw.product_id} tidak ditemukan.`,
                                404
                            );
                        }
                        if (!isSameProduct) {
                            if (!product.is_active) {
                                throw new AppError(
                                    `Produk "${product.name}" tidak aktif dan tidak dapat digunakan dalam penjualan.`,
                                    400
                                );
                            }
                            if (!product.can_sell_individually) {
                                throw new AppError(
                                    `Produk "${product.name}" tidak dapat dijual satuan.`,
                                    400
                                );
                            }
                            if (
                                lockedSale.entry_mode === ENTRY_MODES.OWNER_MANUAL &&
                                raw.unit_price === undefined
                            ) {
                                throw new AppError(
                                    'unit_price wajib diisi untuk item baru atau produk yang diganti pada penjualan manual owner.',
                                    400
                                );
                            }
                        }
                        productIdsNeedingPriceLookup.add(raw.product_id);
                        itemPlans.push({
                            mode: 'RESOLVE_PRODUCT',
                            raw,
                            existingItem,
                            isSameProduct,
                        });
                    } else {
                        itemPlans.push({
                            mode: 'PRESERVE_PRODUCT',
                            raw,
                            existingItem,
                        });
                    }
                } else {
                    const isSameSnackbox = Boolean(
                        existingItem && existingItem.snackbox_id === raw.snackbox_id
                    );
                    const componentsProvided = Array.isArray(raw.components);
                    if (isSameSnackbox && !timingChanged && !componentsProvided) {
                        itemPlans.push({
                            mode: 'PRESERVE_SNACKBOX',
                            raw,
                            existingItem,
                            existingComponents:
                                existingComponentsByItemId.get(existingItem.id) || [],
                        });
                    } else {
                        const sb = snackboxById.get(raw.snackbox_id);
                        if (!sb) {
                            throw new AppError('Snackbox tidak ditemukan.', 404);
                        }
                        if (!isSameSnackbox) {
                            if (!sb.is_active) {
                                throw new AppError(
                                    `Snackbox "${sb.name}" tidak aktif dan tidak dapat dijual.`,
                                    400
                                );
                            }
                            if (raw.unit_price === undefined) {
                                throw new AppError(
                                    'unit_price wajib diisi untuk item snackbox baru atau yang diganti pada penjualan manual owner.',
                                    400
                                );
                            }
                        }

                        const resolvedVersion = resolvedSnackboxVersions.get(raw.snackbox_id);
                        if (!resolvedVersion) {
                            throw new AppError('Versi referensi snackbox tidak ditemukan.', 404);
                        }

                        let compositionBasis;
                        let effectiveComponents;

                        if (componentsProvided) {
                            compositionBasis = COMPOSITION_BASES.OWNER_OVERRIDE;
                            effectiveComponents = raw.components;
                        } else if (
                            isSameSnackbox &&
                            timingChanged &&
                            existingItem.composition_basis === COMPOSITION_BASES.OWNER_OVERRIDE
                        ) {
                            compositionBasis = COMPOSITION_BASES.OWNER_OVERRIDE;
                            effectiveComponents = (
                                existingComponentsByItemId.get(existingItem.id) || []
                            )
                                .map((c) => ({
                                    product_id: c.product_id,
                                    quantity_per_package: Number(c.quantity_per_package),
                                }))
                                .sort((a, b) =>
                                    a.product_id < b.product_id
                                        ? -1
                                        : a.product_id > b.product_id
                                          ? 1
                                          : 0
                                );
                        } else {
                            compositionBasis = resolvedVersion.version_basis;
                            effectiveComponents = (resolvedVersion.items || [])
                                .map((comp) => ({
                                    product_id: normalizeUuid(comp.product_id),
                                    quantity_per_package: Number(comp.quantity),
                                }))
                                .sort((a, b) =>
                                    a.product_id < b.product_id
                                        ? -1
                                        : a.product_id > b.product_id
                                          ? 1
                                          : 0
                                );
                        }

                        if (effectiveComponents.length === 0) {
                            throw new AppError(
                                `Snackbox "${sb.name}" tidak memiliki komponen produk pada versi referensi.`,
                                400
                            );
                        }

                        for (const comp of effectiveComponents) {
                            const compProduct = productById.get(comp.product_id);
                            if (!compProduct) {
                                throw new AppError(
                                    `Produk komponen dengan ID ${comp.product_id} tidak ditemukan.`,
                                    404
                                );
                            }
                            if ((componentsProvided || !isSameSnackbox) && !compProduct.is_active) {
                                throw new AppError(
                                    `Produk komponen "${compProduct.name}" tidak aktif dan tidak dapat digunakan dalam penjualan.`,
                                    400
                                );
                            }
                            productIdsNeedingPriceLookup.add(comp.product_id);
                        }

                        itemPlans.push({
                            mode: 'RESOLVE_SNACKBOX',
                            raw,
                            existingItem,
                            snackbox: sb,
                            resolvedVersion,
                            compositionBasis,
                            effectiveComponents,
                        });
                    }
                }
            }

            let resolvedPrices = new Map();
            if (productIdsNeedingPriceLookup.size > 0) {
                resolvedPrices = await priceHistoryService.resolveProductsPriceBatch(client, {
                    productIds: Array.from(productIdsNeedingPriceLookup).sort(),
                    timingBasis: nextTimingBasis,
                    occurredAt: nextTransactionAt,
                    businessDate: nextTransactionDate,
                });
            }

            let totalAmountCents = 0n;
            let totalHppCents = 0n;

            const preparedItems = itemPlans.map((plan) => {
                const { raw, existingItem } = plan;
                const qtyBig = BigInt(raw.quantity);

                if (plan.mode === 'PRESERVE_PRODUCT') {
                    const product = productById.get(raw.product_id);
                    const unitPriceStr = isEventSale
                        ? String(existingItem.unit_price)
                        : raw.unit_price !== undefined
                          ? raw.unit_price
                          : String(existingItem.unit_price);
                    const unitPriceCents = moneyToCents(unitPriceStr, 'Harga jual satuan');
                    const unitHppCents = moneyToCents(existingItem.unit_hpp, 'HPP produk');
                    const subtotalCents = unitPriceCents * qtyBig;
                    const hppTotalCents = unitHppCents * qtyBig;

                    if (
                        subtotalCents > MAX_NUMERIC_18_2_CENTS ||
                        hppTotalCents > MAX_NUMERIC_18_2_CENTS
                    ) {
                        throw new AppError(
                            `Nilai subtotal item "${product ? product.name : raw.product_id}" melebihi batas maksimum.`,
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
                            'Total nilai transaksi penjualan melebihi batas maksimum.',
                            400
                        );
                    }

                    return {
                        existingId: existingItem.id,
                        preserveComponents: false,
                        item_type: 'PRODUCT',
                        product_id: raw.product_id,
                        product_name: product ? product.name : existingItem.product_name || raw.product_id,
                        snackbox_id: null,
                        quantity: raw.quantity,
                        unit_price: centsToMoney(unitPriceCents),
                        unit_hpp: centsToMoney(unitHppCents),
                        packaging_cost_per_package: '0.00',
                        subtotal: centsToMoney(subtotalCents),
                        hpp_total: centsToMoney(hppTotalCents),
                        product_price_history_id: existingItem.product_price_history_id ?? null,
                        snackbox_version_id: null,
                        composition_basis: null,
                        hpp_basis: existingItem.hpp_basis,
                        components: [],
                    };
                }

                if (plan.mode === 'RESOLVE_PRODUCT') {
                    const product = productById.get(raw.product_id);
                    const priceInfo = resolvedPrices.get(raw.product_id);
                    if (!priceInfo) {
                        throw new AppError('Histori harga produk tidak ditemukan.', 404);
                    }
                    const unitPriceStr = isEventSale
                        ? priceInfo.retail_price
                        : raw.unit_price !== undefined
                          ? raw.unit_price
                          : String(existingItem.unit_price);
                    const unitPriceCents = moneyToCents(unitPriceStr, 'Harga jual produk');
                    const unitHppCents = moneyToCents(priceInfo.hpp, 'HPP produk');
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
                            'Total nilai transaksi penjualan melebihi batas maksimum.',
                            400
                        );
                    }

                    return {
                        existingId: existingItem ? existingItem.id : null,
                        preserveComponents: false,
                        item_type: 'PRODUCT',
                        product_id: raw.product_id,
                        product_name: product.name,
                        snackbox_id: null,
                        quantity: raw.quantity,
                        unit_price: centsToMoney(unitPriceCents),
                        unit_hpp: centsToMoney(unitHppCents),
                        packaging_cost_per_package: '0.00',
                        subtotal: centsToMoney(subtotalCents),
                        hpp_total: centsToMoney(hppTotalCents),
                        product_price_history_id: priceInfo.price_history_id,
                        snackbox_version_id: null,
                        composition_basis: null,
                        hpp_basis: priceInfo.hpp_basis,
                        components: [],
                    };
                }

                if (plan.mode === 'PRESERVE_SNACKBOX') {
                    const unitPriceStr =
                        raw.unit_price !== undefined ? raw.unit_price : String(existingItem.unit_price);
                    const unitPriceCents = moneyToCents(unitPriceStr, 'Harga jual snackbox');
                    const unitHppCents = moneyToCents(existingItem.unit_hpp, 'HPP snackbox');
                    const packagingCostCents = moneyToCents(
                        existingItem.packaging_cost_per_package ?? '0.00',
                        'Biaya kemasan snackbox'
                    );
                    const subtotalCents = unitPriceCents * qtyBig;
                    const hppTotalCents = unitHppCents * qtyBig;

                    if (
                        subtotalCents > MAX_NUMERIC_18_2_CENTS ||
                        hppTotalCents > MAX_NUMERIC_18_2_CENTS
                    ) {
                        throw new AppError(
                            `Nilai subtotal snackbox "${existingItem.snackbox_name || raw.snackbox_id}" melebihi batas maksimum.`,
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
                            'Total nilai transaksi penjualan melebihi batas maksimum.',
                            400
                        );
                    }

                    return {
                        existingId: existingItem.id,
                        preserveComponents: true,
                        item_type: 'SNACKBOX',
                        product_id: null,
                        snackbox_id: raw.snackbox_id,
                        snackbox_name: existingItem.snackbox_name || raw.snackbox_id,
                        quantity: raw.quantity,
                        unit_price: centsToMoney(unitPriceCents),
                        unit_hpp: centsToMoney(unitHppCents),
                        packaging_cost_per_package: centsToMoney(packagingCostCents),
                        subtotal: centsToMoney(subtotalCents),
                        hpp_total: centsToMoney(hppTotalCents),
                        product_price_history_id: null,
                        snackbox_version_id: existingItem.snackbox_version_id,
                        composition_basis: existingItem.composition_basis,
                        hpp_basis: existingItem.hpp_basis,
                        components: plan.existingComponents.map((c) => ({
                            product_id: c.product_id,
                            quantity_per_package: Number(c.quantity_per_package),
                            unit_hpp: String(c.unit_hpp),
                            price_history_id: c.price_history_id ?? null,
                            hpp_basis: c.hpp_basis,
                        })),
                    };
                }

                // RESOLVE_SNACKBOX
                const unitPriceStr =
                    raw.unit_price !== undefined ? raw.unit_price : String(existingItem.unit_price);
                const unitPriceCents = moneyToCents(unitPriceStr, 'Harga jual snackbox');
                const packagingCostCents = moneyToCents(
                    plan.resolvedVersion.packaging_cost,
                    'Biaya kemasan snackbox'
                );

                let componentsHppSumCents = 0n;
                const preparedComponents = plan.effectiveComponents.map((comp) => {
                    const compPrice = resolvedPrices.get(comp.product_id);
                    if (!compPrice) {
                        throw new AppError(
                            'Histori harga komponen snackbox tidak ditemukan.',
                            404
                        );
                    }
                    const compUnitHppCents = moneyToCents(compPrice.hpp, 'HPP komponen snackbox');
                    componentsHppSumCents +=
                        compUnitHppCents * BigInt(comp.quantity_per_package);

                    return {
                        product_id: comp.product_id,
                        quantity_per_package: comp.quantity_per_package,
                        unit_hpp: centsToMoney(compUnitHppCents),
                        price_history_id: compPrice.price_history_id,
                        hpp_basis: compPrice.hpp_basis,
                    };
                });

                const packageUnitHppCents = componentsHppSumCents + packagingCostCents;
                if (packageUnitHppCents > MAX_NUMERIC_15_2_CENTS) {
                    throw new AppError(
                        `Nilai HPP per paket snackbox "${plan.snackbox.name}" melebihi batas maksimum.`,
                        400
                    );
                }

                const subtotalCents = unitPriceCents * qtyBig;
                const hppTotalCents = packageUnitHppCents * qtyBig;

                if (
                    subtotalCents > MAX_NUMERIC_18_2_CENTS ||
                    hppTotalCents > MAX_NUMERIC_18_2_CENTS
                ) {
                    throw new AppError(
                        `Nilai subtotal snackbox "${plan.snackbox.name}" melebihi batas maksimum.`,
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
                        'Total nilai transaksi penjualan melebihi batas maksimum.',
                        400
                    );
                }

                return {
                    existingId: existingItem ? existingItem.id : null,
                    preserveComponents: false,
                    item_type: 'SNACKBOX',
                    product_id: null,
                    snackbox_id: raw.snackbox_id,
                    snackbox_name: plan.snackbox.name,
                    quantity: raw.quantity,
                    unit_price: centsToMoney(unitPriceCents),
                    unit_hpp: centsToMoney(packageUnitHppCents),
                    packaging_cost_per_package: centsToMoney(packagingCostCents),
                    subtotal: centsToMoney(subtotalCents),
                    hpp_total: centsToMoney(hppTotalCents),
                    product_price_history_id: null,
                    snackbox_version_id: plan.resolvedVersion.snackbox_version_id,
                    composition_basis: plan.compositionBasis,
                    hpp_basis: derivePackageHppBasis(preparedComponents, nextTimingBasis),
                    components: preparedComponents,
                };
            });

            const nextPaymentMethod = hasPaymentMethod
                ? data.payment_method
                : lockedSale.payment_method;
            const nextCustomerName = hasCustomerName
                ? normalizedCustomerName
                : lockedSale.customer_name;
            const nextCustomerWhatsapp = hasCustomerWhatsapp
                ? normalizedCustomerWhatsapp
                : lockedSale.customer_whatsapp;
            const nextEntryReason = hasEntryReason
                ? normalizedEntryReason
                : lockedSale.entry_reason;

            const removedItemIds = existingItems
                .filter((it) => !matchedExistingIds.has(it.id))
                .map((it) => it.id);

            // Detect complete no-op correction
            const headerUnchanged =
                nextBranchId === (lockedSale.branch_id ?? null) &&
                nextEntryReason === (lockedSale.entry_reason ?? null) &&
                nextTransactionDate === lockedSale.transaction_date &&
                nextTimingBasis === lockedSale.timing_basis &&
                !instantChanged &&
                nextPaymentMethod === lockedSale.payment_method &&
                nextCustomerName === (lockedSale.customer_name ?? null) &&
                nextCustomerWhatsapp === (lockedSale.customer_whatsapp ?? null);

            let itemsUnchanged =
                removedItemIds.length === 0 && preparedItems.length === existingItems.length;
            if (itemsUnchanged) {
                for (const item of preparedItems) {
                    if (!item.existingId) {
                        itemsUnchanged = false;
                        break;
                    }
                    const oldItem = existingItemsById.get(item.existingId);
                    if (
                        !oldItem ||
                        item.product_id !== (oldItem.product_id ?? null) ||
                        item.snackbox_id !== (oldItem.snackbox_id ?? null) ||
                        item.quantity !== Number(oldItem.quantity) ||
                        item.unit_price !== String(oldItem.unit_price) ||
                        item.unit_hpp !== String(oldItem.unit_hpp) ||
                        item.packaging_cost_per_package !==
                            String(oldItem.packaging_cost_per_package ?? '0.00') ||
                        item.product_price_history_id !==
                            (oldItem.product_price_history_id ?? null) ||
                        item.snackbox_version_id !== (oldItem.snackbox_version_id ?? null) ||
                        item.composition_basis !== (oldItem.composition_basis ?? null) ||
                        item.hpp_basis !== oldItem.hpp_basis
                    ) {
                        itemsUnchanged = false;
                        break;
                    }
                    if (!item.preserveComponents && item.item_type === 'SNACKBOX') {
                        const oldComps = existingComponentsByItemId.get(oldItem.id) || [];
                        if (oldComps.length !== item.components.length) {
                            itemsUnchanged = false;
                            break;
                        }
                        for (let idx = 0; idx < oldComps.length; idx += 1) {
                            const oc = oldComps[idx];
                            const nc = item.components[idx];
                            if (
                                oc.product_id !== nc.product_id ||
                                Number(oc.quantity_per_package) !== nc.quantity_per_package ||
                                String(oc.unit_hpp) !== nc.unit_hpp ||
                                (oc.price_history_id ?? null) !== nc.price_history_id ||
                                oc.hpp_basis !== nc.hpp_basis
                            ) {
                                itemsUnchanged = false;
                                break;
                            }
                        }
                        if (!itemsUnchanged) break;
                    }
                }
            }

            if (headerUnchanged && itemsUnchanged) {
                throw new AppError('Tidak ada perubahan data penjualan yang perlu dikoreksi.', 400);
            }

            // Step 5: Event Stock Delta Reconciliation (if event sale)
            const stockAdjustments = [];
            const nextSaleVersion = Number(lockedSale.version) + 1;

            if (lockedSale.period_id !== null && (hasItems || nextTransactionDate !== lockedSale.transaction_date)) {
                const oldConsumption = new Map();
                for (const oldItem of existingItems) {
                    if (oldItem.product_id) {
                        const key = `${lockedSale.transaction_date}|${oldItem.product_id}`;
                        oldConsumption.set(key, (oldConsumption.get(key) || 0) + Number(oldItem.quantity));
                    }
                }
                const newConsumption = new Map();
                for (const newItem of preparedItems) {
                    if (newItem.product_id) {
                        const key = `${nextTransactionDate}|${newItem.product_id}`;
                        newConsumption.set(key, (newConsumption.get(key) || 0) + Number(newItem.quantity));
                    }
                }

                const allKeys = Array.from(
                    new Set([...oldConsumption.keys(), ...newConsumption.keys()])
                ).sort();

                const pendingStockOps = [];
                for (const key of allKeys) {
                    const oldQty = oldConsumption.get(key) || 0;
                    const newQty = newConsumption.get(key) || 0;
                    const delta = oldQty - newQty;
                    if (delta === 0) continue;

                    const [stockDate, productId] = key.split('|');
                    const lockedStock = lockedStockByKey.get(key);
                    const product = productById.get(productId);
                    const productName = product ? product.name : productId;

                    if (!lockedStock) {
                        if (delta < 0) {
                            throw new AppError(
                                `Stok tersedia tidak mencukupi untuk produk "${productName}" pada tanggal ${stockDate} (diminta tambahan: ${-delta}, tersedia: 0).`,
                                409,
                                'INSUFFICIENT_STOCK'
                            );
                        }
                        throw new AppError(
                            'Alokasi stok harian event tidak ditemukan untuk rekonsiliasi koreksi.',
                            409
                        );
                    }

                    const initialBefore = Number(lockedStock.initial_stock);
                    const availableBefore = Number(lockedStock.real_time_stock);
                    const availableAfter = availableBefore + delta;
                    if (availableAfter < 0) {
                        throw new AppError(
                            `Stok tersedia tidak mencukupi untuk produk "${productName}" pada tanggal ${stockDate} (diminta tambahan: ${-delta}, tersedia: ${availableBefore}).`,
                            409,
                            'INSUFFICIENT_STOCK'
                        );
                    }
                    if (availableAfter > MAX_PG_INT4) {
                        throw new AppError(
                            'Saldo stok setelah rekonsiliasi melebihi batas integer maksimum.',
                            400
                        );
                    }

                    pendingStockOps.push({
                        lockedStock,
                        stockDate,
                        productId,
                        initialBefore,
                        availableBefore,
                        availableAfter,
                        delta,
                    });
                }

                const correctionOpKey = `SALE_CORRECTION:${lockedSale.id}:v${nextSaleVersion}`;
                for (const op of pendingStockOps) {
                    await client.query(
                        `UPDATE public.event_daily_stocks
                         SET real_time_stock = $1,
                             version = version + 1,
                             updated_at = now()
                         WHERE id = $2`,
                        [op.availableAfter, op.lockedStock.id]
                    );

                    await client.query(
                        `INSERT INTO public.stock_history (
                            daily_stock_id, delivery_item_id, sale_id, action,
                            initial_before, initial_after, available_before, available_after,
                            actor_id, reason, occurred_at, operation_key
                         )
                         VALUES ($1, NULL, $2, 'SALE_CORRECTION', $3, $4, $5, $6, $7, $8, statement_timestamp(), $9)`,
                        [
                            op.lockedStock.id,
                            lockedSale.id,
                            op.initialBefore,
                            op.initialBefore,
                            op.availableBefore,
                            op.availableAfter,
                            actor.id,
                            reason,
                            correctionOpKey,
                        ]
                    );

                    stockAdjustments.push({
                        daily_stock_id: op.lockedStock.id,
                        product_id: op.productId,
                        stock_date: op.stockDate,
                        delta: op.delta,
                        available_before: op.availableBefore,
                        available_after: op.availableAfter,
                    });
                }
            }

            // Step 6: Persist sales, sale_items, sale_item_components
            const totalAmountStr = centsToMoney(totalAmountCents);

            const { rows: [updatedSale] } = await client.query(
                `UPDATE public.sales
                 SET entry_reason = $2,
                     branch_id = $3,
                     transaction_date = $4::date,
                     transaction_at = $5::timestamptz,
                     timing_basis = $6,
                     payment_method = $7,
                     customer_name = $8,
                     customer_whatsapp = $9,
                     total_amount = $10,
                     version = version + 1,
                     updated_at = now()
                 WHERE id = $1
                 RETURNING id, entry_mode, entry_reason, channel_id, branch_id, period_id,
                           to_char(transaction_date, 'YYYY-MM-DD') AS transaction_date,
                           to_char(transaction_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS transaction_at_iso,
                           timing_basis, payment_method, customer_name, customer_whatsapp,
                           total_amount, status, version, voided_by, voided_at, void_reason`,
                [
                    lockedSale.id,
                    nextEntryReason,
                    nextBranchId,
                    nextTransactionDate,
                    nextTransactionAt,
                    nextTimingBasis,
                    nextPaymentMethod,
                    nextCustomerName,
                    nextCustomerWhatsapp,
                    totalAmountStr,
                ]
            );

            if (removedItemIds.length > 0) {
                await client.query(
                    `DELETE FROM public.sale_item_components
                     WHERE sale_item_id = ANY($1::uuid[])`,
                    [removedItemIds]
                );
                await client.query(
                    `DELETE FROM public.sale_items
                     WHERE id = ANY($1::uuid[])`,
                    [removedItemIds]
                );
            }

            const persistedItemsForAudit = [];
            const persistedCompsMapForAudit = new Map();

            for (const item of preparedItems) {
                let finalItemId = item.existingId;

                if (finalItemId) {
                    if (!item.preserveComponents) {
                        await client.query(
                            `DELETE FROM public.sale_item_components
                             WHERE sale_item_id = $1`,
                            [finalItemId]
                        );
                    }

                    await client.query(
                        `UPDATE public.sale_items
                         SET product_id = $2,
                             snackbox_id = $3,
                             quantity = $4,
                             unit_price = $5,
                             unit_hpp = $6,
                             packaging_cost_per_package = $7,
                             subtotal = $8,
                             hpp_total = $9,
                             product_price_history_id = $10,
                             snackbox_version_id = $11,
                             composition_basis = $12,
                             hpp_basis = $13
                         WHERE id = $1`,
                        [
                            finalItemId,
                            item.product_id,
                            item.snackbox_id,
                            item.quantity,
                            item.unit_price,
                            item.unit_hpp,
                            item.packaging_cost_per_package,
                            item.subtotal,
                            item.hpp_total,
                            item.product_price_history_id,
                            item.snackbox_version_id,
                            item.composition_basis,
                            item.hpp_basis,
                        ]
                    );

                    if (item.item_type === 'SNACKBOX' && !item.preserveComponents) {
                        for (const comp of item.components) {
                            await client.query(
                                `INSERT INTO public.sale_item_components (
                                    sale_item_id, product_id, quantity_per_package,
                                    unit_hpp, price_history_id, hpp_basis
                                 )
                                 VALUES ($1, $2, $3, $4, $5, $6)`,
                                [
                                    finalItemId,
                                    comp.product_id,
                                    comp.quantity_per_package,
                                    comp.unit_hpp,
                                    comp.price_history_id,
                                    comp.hpp_basis,
                                ]
                            );
                        }
                    }
                } else {
                    const { rows: [insertedItem] } = await client.query(
                        `INSERT INTO public.sale_items (
                            sale_id, product_id, snackbox_id, quantity,
                            unit_price, unit_hpp, packaging_cost_per_package,
                            subtotal, hpp_total, product_price_history_id,
                            snackbox_version_id, composition_basis, hpp_basis
                         )
                         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
                         RETURNING id`,
                        [
                            lockedSale.id,
                            item.product_id,
                            item.snackbox_id,
                            item.quantity,
                            item.unit_price,
                            item.unit_hpp,
                            item.packaging_cost_per_package,
                            item.subtotal,
                            item.hpp_total,
                            item.product_price_history_id,
                            item.snackbox_version_id,
                            item.composition_basis,
                            item.hpp_basis,
                        ]
                    );
                    finalItemId = insertedItem.id;

                    if (item.item_type === 'SNACKBOX') {
                        for (const comp of item.components) {
                            await client.query(
                                `INSERT INTO public.sale_item_components (
                                    sale_item_id, product_id, quantity_per_package,
                                    unit_hpp, price_history_id, hpp_basis
                                 )
                                 VALUES ($1, $2, $3, $4, $5, $6)`,
                                [
                                    finalItemId,
                                    comp.product_id,
                                    comp.quantity_per_package,
                                    comp.unit_hpp,
                                    comp.price_history_id,
                                    comp.hpp_basis,
                                ]
                            );
                        }
                    }
                }

                persistedItemsForAudit.push({
                    id: finalItemId,
                    product_id: item.product_id,
                    snackbox_id: item.snackbox_id,
                    quantity: item.quantity,
                    unit_price: item.unit_price,
                    unit_hpp: item.unit_hpp,
                    packaging_cost_per_package: item.packaging_cost_per_package,
                    subtotal: item.subtotal,
                    hpp_total: item.hpp_total,
                    product_price_history_id: item.product_price_history_id,
                    snackbox_version_id: item.snackbox_version_id,
                    composition_basis: item.composition_basis,
                    hpp_basis: item.hpp_basis,
                });
                if (item.item_type === 'SNACKBOX') {
                    persistedCompsMapForAudit.set(finalItemId, item.components);
                }
            }

            const afterData = buildSaleAuditSnapshot(
                updatedSale,
                persistedItemsForAudit,
                persistedCompsMapForAudit
            );
            if (stockAdjustments.length > 0) {
                afterData.stock_adjustments = stockAdjustments;
            }

            await auditService.recordAuditLog(client, {
                actorId: actor.id,
                action: 'SALE_CORRECT',
                entityType: 'SALE',
                entityId: lockedSale.id,
                reason,
                beforeData,
                afterData,
            });

            const enrichedSale = await loadOwnerSaleById(client, lockedSale.id);

            await client.query('COMMIT');
            inTransaction = false;

            return enrichedSale;
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw mapPgSaleError(error);
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }
    }

    return {
        createPosSale,
        listMyPosSales,
        getMyPosSaleById,
        createManualSale,
        listSales,
        getSaleById,
        voidSale,
        updateSale,
    };
}

module.exports = {
    ENTRY_MODES,
    MANUAL_ENTRY_MODES,
    CHANNEL_KINDS,
    PAYMENT_METHODS,
    FINANCIAL_STATUSES,
    TIMING_BASES,
    COMPOSITION_BASES,
    PACKAGE_HPP_BASIS,
    formatSignedCentsToMoney,
    derivePackageHppBasis,
    createSaleService,
};
