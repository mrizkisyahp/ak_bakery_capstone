const defaultDb = require('../config/db');
const AppError = require('../utils/appError');
const { normalizeUuid } = require('../utils/query.util');
const {
    MAX_AGGREGATE_MONEY_INTEGER_DIGITS,
    moneyToCents,
    centsToMoney,
    signedCentsToMoney,
} = require('../utils/money.util');
const {
    getTodayWib,
    getWibDayStart,
    getNextWibMidnight,
} = require('../utils/wibDate.util');

const ID_MONTH_SHORT = Object.freeze([
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'Mei',
    'Jun',
    'Jul',
    'Agu',
    'Sep',
    'Okt',
    'Nov',
    'Des',
]);

const PAYMENT_METHODS = Object.freeze(['TUNAI', 'QRIS', 'TRANSFER']);
const MAX_ZERO_FILL_BUCKETS = 3660;

// ---------------------------------------------------------------------------
// Pure Helpers (Unit-Testable)
// ---------------------------------------------------------------------------

function parseAggregateCents(value, label = 'Nominal agregat') {
    const str = value === null || value === undefined ? '0.00' : String(value);
    return moneyToCents(str, label, {
        maxIntegerDigits: MAX_AGGREGATE_MONEY_INTEGER_DIGITS,
    });
}

function round1(num) {
    if (typeof num !== 'number' || !Number.isFinite(num)) {
        return null;
    }
    const rounded = Math.round((num + Number.EPSILON) * 10) / 10;
    return Object.is(rounded, -0) ? 0 : rounded;
}

function computeDeltaPct(currentValue, previousValue, hasComparison) {
    if (!hasComparison || previousValue === null || previousValue === undefined) {
        return null;
    }
    const cur = typeof currentValue === 'bigint' ? Number(currentValue) : Number(currentValue);
    const prev = typeof previousValue === 'bigint' ? Number(previousValue) : Number(previousValue);
    if (!Number.isFinite(cur) || !Number.isFinite(prev) || prev === 0) {
        return null;
    }
    return round1(((cur - prev) / Math.abs(prev)) * 100);
}

function computeDeltaPoints(currentRating, previousRating, hasComparison) {
    if (!hasComparison || currentRating === null || currentRating === undefined || previousRating === null || previousRating === undefined) {
        return null;
    }
    return round1(Number(currentRating) - Number(previousRating));
}

function computeMarginPct(grossProfitCents, revenueCents) {
    if (typeof revenueCents !== 'bigint' || revenueCents <= 0n) {
        return null;
    }
    return round1((Number(grossProfitCents) / Number(revenueCents)) * 100);
}

function computeSharePct(part, total) {
    const p = typeof part === 'bigint' ? Number(part) : Number(part);
    const t = typeof total === 'bigint' ? Number(total) : Number(total);
    if (!Number.isFinite(p) || !Number.isFinite(t) || t <= 0) {
        return 0;
    }
    return round1((p / t) * 100);
}

function parseYmd(ymd) {
    const [y, m, d] = ymd.split('-').map(Number);
    return { y, m, d };
}

function formatYmd(y, m, d) {
    return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function daysInMonth(year, month) {
    return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function addDaysYmd(ymd, deltaDays) {
    const { y, m, d } = parseYmd(ymd);
    const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
    return formatYmd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

function diffDaysInclusive(fromDate, toDate) {
    const f = parseYmd(fromDate);
    const t = parseYmd(toDate);
    return Math.floor((Date.UTC(t.y, t.m - 1, t.d) - Date.UTC(f.y, f.m - 1, f.d)) / 86400000) + 1;
}

function formatRangeLabelId(fromDate, toDate) {
    if (!fromDate || !toDate) {
        return 'Seluruh Data';
    }
    const f = parseYmd(fromDate);
    const t = parseYmd(toDate);
    const fMon = ID_MONTH_SHORT[f.m - 1];
    const tMon = ID_MONTH_SHORT[t.m - 1];

    if (fromDate === toDate) {
        return `${f.d} ${fMon} ${f.y}`;
    }
    if (f.y === t.y && f.m === t.m) {
        return `${f.d}–${t.d} ${fMon} ${f.y}`;
    }
    if (f.y === t.y) {
        return `${f.d} ${fMon}–${t.d} ${tMon} ${f.y}`;
    }
    return `${f.d} ${fMon} ${f.y}–${t.d} ${tMon} ${t.y}`;
}

function formatShortBucketRangeLabel(fromDate, toDate) {
    const f = parseYmd(fromDate);
    const t = parseYmd(toDate);
    const fMon = ID_MONTH_SHORT[f.m - 1];
    const tMon = ID_MONTH_SHORT[t.m - 1];
    if (fromDate === toDate) {
        return `${f.d} ${fMon}`;
    }
    if (f.m === t.m && f.y === t.y) {
        return `${f.d}–${t.d} ${fMon}`;
    }
    return `${f.d} ${fMon}–${t.d} ${tMon}`;
}

function resolveDashboardPeriodRange({
    period = 'this_month',
    year = null,
    fromDate = null,
    toDate = null,
    now = new Date(),
} = {}) {
    const todayWib = getTodayWib(now);
    const { y: ty, m: tm, d: td } = parseYmd(todayWib);

    if (period === 'all') {
        return {
            period: 'all',
            todayWib,
            resolvedRange: {
                from_date: null,
                to_date: null,
                label: 'Seluruh Data',
            },
            comparisonRange: null,
        };
    }

    if (period === 'this_month') {
        const curFrom = formatYmd(ty, tm, 1);
        const curTo = todayWib;
        const prevMonth = tm === 1 ? 12 : tm - 1;
        const prevYear = tm === 1 ? ty - 1 : ty;
        const clampedPrevDay = Math.min(td, daysInMonth(prevYear, prevMonth));
        const prevFrom = formatYmd(prevYear, prevMonth, 1);
        const prevTo = formatYmd(prevYear, prevMonth, clampedPrevDay);
        return {
            period: 'this_month',
            todayWib,
            resolvedRange: {
                from_date: curFrom,
                to_date: curTo,
                label: formatRangeLabelId(curFrom, curTo),
            },
            comparisonRange: {
                from_date: prevFrom,
                to_date: prevTo,
                label: formatRangeLabelId(prevFrom, prevTo),
            },
        };
    }

    if (period === 'last_3_months') {
        const curFrom = addDaysYmd(todayWib, -89);
        const curTo = todayWib;
        const prevFrom = addDaysYmd(todayWib, -179);
        const prevTo = addDaysYmd(todayWib, -90);
        return {
            period: 'last_3_months',
            todayWib,
            resolvedRange: {
                from_date: curFrom,
                to_date: curTo,
                label: formatRangeLabelId(curFrom, curTo),
            },
            comparisonRange: {
                from_date: prevFrom,
                to_date: prevTo,
                label: formatRangeLabelId(prevFrom, prevTo),
            },
        };
    }

    if (period === 'year') {
        const targetYear = Number(year ?? ty);
        let curFrom;
        let curTo;
        let prevFrom;
        let prevTo;

        if (targetYear === ty) {
            curFrom = formatYmd(targetYear, 1, 1);
            curTo = todayWib;
            const clampedPrevDay = Math.min(td, daysInMonth(targetYear - 1, tm));
            prevFrom = formatYmd(targetYear - 1, 1, 1);
            prevTo = formatYmd(targetYear - 1, tm, clampedPrevDay);
        } else {
            curFrom = formatYmd(targetYear, 1, 1);
            curTo = formatYmd(targetYear, 12, 31);
            prevFrom = formatYmd(targetYear - 1, 1, 1);
            prevTo = formatYmd(targetYear - 1, 12, 31);
        }

        return {
            period: 'year',
            todayWib,
            resolvedRange: {
                from_date: curFrom,
                to_date: curTo,
                label: formatRangeLabelId(curFrom, curTo),
            },
            comparisonRange: {
                from_date: prevFrom,
                to_date: prevTo,
                label: formatRangeLabelId(prevFrom, prevTo),
            },
        };
    }

    // custom
    const spanDays = diffDaysInclusive(fromDate, toDate);
    const prevFrom = addDaysYmd(fromDate, -spanDays);
    const prevTo = addDaysYmd(fromDate, -1);
    return {
        period: 'custom',
        todayWib,
        resolvedRange: {
            from_date: fromDate,
            to_date: toDate,
            label: formatRangeLabelId(fromDate, toDate),
        },
        comparisonRange: {
            from_date: prevFrom,
            to_date: prevTo,
            label: formatRangeLabelId(prevFrom, prevTo),
        },
    };
}

function getIsoWeekInfo(ymd) {
    const { y, m, d } = parseYmd(ymd);
    const dt = new Date(Date.UTC(y, m - 1, d));
    const dayOfWeek = dt.getUTCDay() || 7; // Mon=1 .. Sun=7
    const mondayMs = dt.getTime() - (dayOfWeek - 1) * 86400000;
    const sundayMs = mondayMs + 6 * 86400000;

    // Thursday determines ISO week-year
    const thursday = new Date(mondayMs + 3 * 86400000);
    const isoYear = thursday.getUTCFullYear();
    const jan4 = new Date(Date.UTC(isoYear, 0, 4));
    const jan4Dow = jan4.getUTCDay() || 7;
    const week1MondayMs = jan4.getTime() - (jan4Dow - 1) * 86400000;
    const weekNum = Math.round((mondayMs - week1MondayMs) / (7 * 86400000)) + 1;

    const monDt = new Date(mondayMs);
    const sunDt = new Date(sundayMs);
    return {
        bucketKey: `${isoYear}-W${String(weekNum).padStart(2, '0')}`,
        monday: formatYmd(monDt.getUTCFullYear(), monDt.getUTCMonth() + 1, monDt.getUTCDate()),
        sunday: formatYmd(sunDt.getUTCFullYear(), sunDt.getUTCMonth() + 1, sunDt.getUTCDate()),
    };
}

function generateTimeBuckets(fromDate, toDate, granularity = 'week') {
    if (!fromDate || !toDate || fromDate > toDate) {
        return [];
    }

    const buckets = [];

    if (granularity === 'day') {
        let cursor = fromDate;
        while (cursor <= toDate && buckets.length < MAX_ZERO_FILL_BUCKETS) {
            const { m, d } = parseYmd(cursor);
            buckets.push({
                bucket_key: cursor,
                label: `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}`,
                from_date: cursor,
                to_date: cursor,
            });
            cursor = addDaysYmd(cursor, 1);
        }
        return buckets;
    }

    if (granularity === 'month') {
        const start = parseYmd(fromDate);
        const end = parseYmd(toDate);
        let y = start.y;
        let m = start.m;
        while ((y < end.y || (y === end.y && m <= end.m)) && buckets.length < MAX_ZERO_FILL_BUCKETS) {
            const monthStart = formatYmd(y, m, 1);
            const monthEnd = formatYmd(y, m, daysInMonth(y, m));
            const clampedFrom = monthStart < fromDate ? fromDate : monthStart;
            const clampedTo = monthEnd > toDate ? toDate : monthEnd;
            buckets.push({
                bucket_key: `${y}-${String(m).padStart(2, '0')}`,
                label: `${ID_MONTH_SHORT[m - 1]} ${y}`,
                from_date: clampedFrom,
                to_date: clampedTo,
            });
            m += 1;
            if (m > 12) {
                m = 1;
                y += 1;
            }
        }
        return buckets;
    }

    // week (ISO Monday-Sunday)
    let { monday } = getIsoWeekInfo(fromDate);
    while (monday <= toDate && buckets.length < MAX_ZERO_FILL_BUCKETS) {
        const info = getIsoWeekInfo(monday);
        const clampedFrom = info.monday < fromDate ? fromDate : info.monday;
        const clampedTo = info.sunday > toDate ? toDate : info.sunday;
        buckets.push({
            bucket_key: info.bucketKey,
            label: formatShortBucketRangeLabel(clampedFrom, clampedTo),
            from_date: clampedFrom,
            to_date: clampedTo,
        });
        monday = addDaysYmd(monday, 7);
    }
    return buckets;
}

function buildTop4WithOthers(sortedRows, buildOthersFn) {
    if (sortedRows.length <= 5) {
        return sortedRows.map((row) => ({ ...row, is_others: false }));
    }
    const top4 = sortedRows.slice(0, 4).map((row) => ({ ...row, is_others: false }));
    const rest = sortedRows.slice(4);
    const others = buildOthersFn(rest);
    return [...top4, { ...others, is_others: true }];
}

function buildTop5WithOthers(sortedRows, buildOthersFn) {
    if (sortedRows.length <= 6) {
        return sortedRows;
    }
    const top5 = sortedRows.slice(0, 5);
    const rest = sortedRows.slice(5);
    return [...top5, buildOthersFn(rest)];
}

function normalizeFeedbackSource(sourceText, isEventFeedback) {
    if (isEventFeedback) {
        return 'Event';
    }
    const trimmed = String(sourceText || '').trim();
    if (!trimmed) {
        return 'Sumber Lainnya';
    }
    const lowered = trimmed.toLowerCase().replace(/\s+/g, ' ');
    if (lowered === 'ig' || lowered === 'instagram') {
        return 'Instagram';
    }
    if (lowered === 'wa' || lowered === 'whatsapp') {
        return 'WhatsApp';
    }
    if (lowered === 'web' || lowered === 'website' || lowered === 'landing page') {
        return 'Website';
    }
    return trimmed
        .split(/\s+/)
        .map((word) => (word.length > 0 ? word[0].toUpperCase() + word.slice(1).toLowerCase() : ''))
        .join(' ');
}

function buildProductPareto(productRows) {
    const nonZero = productRows.filter((row) => row.real_units > 0);
    const totalRealUnits = nonZero.reduce((sum, row) => sum + row.real_units, 0);

    if (totalRealUnits <= 0 || nonZero.length === 0) {
        return {
            threshold_pct: 80,
            total_real_units: 0,
            cutoff_rank: null,
            cutoff_product_name: null,
            cutoff_cum_pct: null,
            items: [],
        };
    }

    let cumUnits = 0;
    let cutoffRank = null;
    let cutoffProductName = null;
    let cutoffCumPct = null;

    const ranked = nonZero.map((row, idx) => {
        const rank = idx + 1;
        cumUnits += row.real_units;
        const sharePct = computeSharePct(row.real_units, totalRealUnits);
        const cumPct = computeSharePct(cumUnits, totalRealUnits);

        if (cutoffRank === null && cumPct >= 80) {
            cutoffRank = rank;
            cutoffProductName = row.product_name;
            cutoffCumPct = cumPct;
        }

        return {
            rank,
            product_id: row.product_id,
            product_name: row.product_name,
            real_units: row.real_units,
            standalone_units: row.standalone_units,
            snackbox_component_units: row.snackbox_component_units,
            share_pct: sharePct,
            cum_pct: cumPct,
            tier: 'TAIL',
        };
    });

    if (cutoffRank === null) {
        const last = ranked[ranked.length - 1];
        cutoffRank = last.rank;
        cutoffProductName = last.product_name;
        cutoffCumPct = last.cum_pct;
    }

    const withTier = ranked.map((item) => {
        let tier = 'TAIL';
        if (item.rank <= cutoffRank) {
            tier = item.rank <= 3 ? 'TOP_CORE' : 'CORE_80';
        }
        return { ...item, tier };
    });

    const displayLimit = Math.min(withTier.length, Math.min(10, cutoffRank + 3));

    return {
        threshold_pct: 80,
        total_real_units: totalRealUnits,
        cutoff_rank: cutoffRank,
        cutoff_product_name: cutoffProductName,
        cutoff_cum_pct: cutoffCumPct,
        items: withTier.slice(0, displayLimit),
    };
}

function buildDateFilter(columnExpr, range, params) {
    const clauses = [];
    if (range?.from_date) {
        params.push(range.from_date);
        clauses.push(`${columnExpr} >= $${params.length}::date`);
    }
    if (range?.to_date) {
        params.push(range.to_date);
        clauses.push(`${columnExpr} <= $${params.length}::date`);
    }
    return clauses;
}

function buildWibTimestampFilter(columnExpr, range, params) {
    const clauses = [];
    if (range?.from_date) {
        params.push(getWibDayStart(range.from_date).toISOString());
        clauses.push(`${columnExpr} >= $${params.length}::timestamptz`);
    }
    if (range?.to_date) {
        params.push(getNextWibMidnight(range.to_date).toISOString());
        clauses.push(`${columnExpr} < $${params.length}::timestamptz`);
    }
    return clauses;
}

function formatWibIso(value) {
    if (!value) {
        return null;
    }
    const dt = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(dt.getTime())) {
        return null;
    }
    const shifted = new Date(dt.getTime() + 7 * 60 * 60 * 1000);
    const y = shifted.getUTCFullYear();
    const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
    const d = String(shifted.getUTCDate()).padStart(2, '0');
    const hh = String(shifted.getUTCHours()).padStart(2, '0');
    const mm = String(shifted.getUTCMinutes()).padStart(2, '0');
    const ss = String(shifted.getUTCSeconds()).padStart(2, '0');
    return `${y}-${m}-${d}T${hh}:${mm}:${ss}+07:00`;
}

function formatDateColumn(value) {
    if (!value) {
        return null;
    }
    if (typeof value === 'string') {
        return value.slice(0, 10);
    }
    if (value instanceof Date) {
        const y = value.getFullYear();
        const m = String(value.getMonth() + 1).padStart(2, '0');
        const d = String(value.getDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
    }
    return String(value).slice(0, 10);
}

// ---------------------------------------------------------------------------
// Service Factory
// ---------------------------------------------------------------------------

function createDashboardReportService({ db = defaultDb, nowProvider = () => new Date() } = {}) {
    async function runReadOnlySnapshot(fn) {
        let client = null;
        let inTransaction = false;
        let rollbackError;

        try {
            client = await db.pool.connect();
            await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
            inTransaction = true;

            const result = await fn(client);

            await client.query('COMMIT');
            inTransaction = false;
            return result;
        } catch (error) {
            if (inTransaction && client) {
                try {
                    await client.query('ROLLBACK');
                } catch (rbErr) {
                    rollbackError = rbErr;
                }
            }
            throw error;
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }
    }

    async function fetchKpiTotalsForRange(client, range) {
        // 1. Sales totals (POSTED only)
        const saleParams = [];
        const saleWhere = [`s.status = 'POSTED'`, ...buildDateFilter('s.transaction_date', range, saleParams)];
        const saleSql = `
            SELECT
                COUNT(DISTINCT s.id)::int AS active_transactions,
                COALESCE(SUM(si.subtotal), 0)::numeric(20, 2) AS total_income,
                COALESCE(SUM(si.hpp_total), 0)::numeric(20, 2) AS total_hpp,
                COALESCE(SUM(CASE WHEN si.product_id IS NOT NULL THEN si.quantity ELSE 0 END), 0)::bigint AS standalone_units,
                COALESCE(SUM(CASE WHEN si.snackbox_id IS NOT NULL THEN si.quantity ELSE 0 END), 0)::bigint AS total_packages_sold
            FROM public.sales s
            JOIN public.sale_items si ON si.sale_id = s.id
            WHERE ${saleWhere.join(' AND ')}
        `;

        // 2. Snackbox component real units (POSTED only)
        const compParams = [];
        const compWhere = [`s.status = 'POSTED'`, ...buildDateFilter('s.transaction_date', range, compParams)];
        const compSql = `
            SELECT
                COALESCE(SUM(si.quantity * sic.quantity_per_package), 0)::bigint AS component_units
            FROM public.sale_item_components sic
            JOIN public.sale_items si ON si.id = sic.sale_item_id
            JOIN public.sales s ON s.id = si.sale_id
            WHERE ${compWhere.join(' AND ')}
        `;

        // 3. Expenses totals (POSTED only, split by report_treatment)
        const expParams = [];
        const expWhere = [`e.status = 'POSTED'`, ...buildDateFilter('e.transaction_date', range, expParams)];
        const expSql = `
            SELECT
                COALESCE(SUM(e.amount), 0)::numeric(20, 2) AS total_expense,
                COALESCE(SUM(CASE WHEN ec.report_treatment = 'OPERATING_EXPENSE' THEN e.amount ELSE 0 END), 0)::numeric(20, 2) AS operating_expense,
                COUNT(*) FILTER (WHERE ec.report_treatment IS NULL)::int AS unclassified_count,
                COALESCE(SUM(CASE WHEN ec.report_treatment IS NULL THEN e.amount ELSE 0 END), 0)::numeric(20, 2) AS unclassified_amount
            FROM public.expenses e
            JOIN public.expense_categories ec ON ec.id = e.category_id
            WHERE ${expWhere.join(' AND ')}
        `;

        // 4. Feedback summary (active, all publication statuses)
        const fbParams = [];
        const fbWhere = [`f.deleted_at IS NULL`, ...buildWibTimestampFilter('f.submitted_at', range, fbParams)];
        const fbSql = `
            SELECT
                COUNT(*)::int AS total_reviews,
                COUNT(*) FILTER (WHERE f.rating <= 3)::int AS low_rating_count,
                AVG(f.rating)::numeric(10, 4) AS average_rating
            FROM public.feedbacks f
            WHERE ${fbWhere.join(' AND ')}
        `;

        const saleRes = await client.query(saleSql, saleParams);
        const compRes = await client.query(compSql, compParams);
        const expRes = await client.query(expSql, expParams);
        const fbRes = await client.query(fbSql, fbParams);

        const saleRow = saleRes.rows[0] || {};
        const compRow = compRes.rows[0] || {};
        const expRow = expRes.rows[0] || {};
        const fbRow = fbRes.rows[0] || {};

        const totalIncomeCents = parseAggregateCents(saleRow.total_income, 'total_income');
        const totalHppCents = parseAggregateCents(saleRow.total_hpp, 'total_hpp');
        const totalExpenseCents = parseAggregateCents(expRow.total_expense, 'total_expense');
        const operatingExpenseCents = parseAggregateCents(expRow.operating_expense, 'operating_expense');
        const unclassifiedAmountCents = parseAggregateCents(expRow.unclassified_amount, 'unclassified_expense_amount');

        const netCashflowCents = totalIncomeCents - totalExpenseCents;
        const grossProfitCents = totalIncomeCents - totalHppCents;
        const operatingProfitCents = grossProfitCents - operatingExpenseCents;

        const standaloneUnits = Number(saleRow.standalone_units || 0);
        const componentUnits = Number(compRow.component_units || 0);
        const totalRealUnits = standaloneUnits + componentUnits;
        const totalPackagesSold = Number(saleRow.total_packages_sold || 0);

        const totalReviews = Number(fbRow.total_reviews || 0);
        const lowRatingCount = Number(fbRow.low_rating_count || 0);
        const averageRating = totalReviews > 0 && fbRow.average_rating !== null ? round1(Number(fbRow.average_rating)) : null;

        return {
            activeTransactions: Number(saleRow.active_transactions || 0),
            totalIncomeCents,
            totalHppCents,
            totalExpenseCents,
            operatingExpenseCents,
            unclassifiedCount: Number(expRow.unclassified_count || 0),
            unclassifiedAmountCents,
            netCashflowCents,
            grossProfitCents,
            operatingProfitCents,
            standaloneUnits,
            componentUnits,
            totalRealUnits,
            totalPackagesSold,
            totalReviews,
            lowRatingCount,
            averageRating,
        };
    }

    async function getDashboardOverview(rawParams = {}) {
        const periodInfo = resolveDashboardPeriodRange({
            period: rawParams.period || 'this_month',
            year: rawParams.year ?? null,
            fromDate: rawParams.fromDate ?? rawParams.from_date ?? null,
            toDate: rawParams.toDate ?? rawParams.to_date ?? null,
            now: nowProvider(),
        });
        const trendGranularity = rawParams.trendGranularity ?? rawParams.trend_granularity ?? 'week';
        const { resolvedRange, comparisonRange, todayWib } = periodInfo;
        const hasComparison = comparisonRange !== null;

        return runReadOnlySnapshot(async (client) => {
            // 1. KPI Totals (Current + Optional Comparison)
            const curTotals = await fetchKpiTotalsForRange(client, resolvedRange);
            const prevTotals = hasComparison ? await fetchKpiTotalsForRange(client, comparisonRange) : null;

            // 2. Available Years
            const yearsRes = await client.query(`
                SELECT DISTINCT y::int AS yr
                FROM (
                    SELECT EXTRACT(YEAR FROM transaction_date)::int AS y FROM public.sales WHERE status = 'POSTED'
                    UNION
                    SELECT EXTRACT(YEAR FROM transaction_date)::int AS y FROM public.expenses WHERE status = 'POSTED'
                    UNION
                    SELECT EXTRACT(YEAR FROM submitted_at AT TIME ZONE 'Asia/Jakarta')::int AS y FROM public.feedbacks WHERE deleted_at IS NULL
                ) years
                WHERE y IS NOT NULL
                ORDER BY yr DESC
            `);
            const currentWibYear = parseYmd(todayWib).y;
            const availableYearsSet = new Set(yearsRes.rows.map((r) => Number(r.yr)));
            availableYearsSet.add(currentWibYear);
            const availableYears = Array.from(availableYearsSet).sort((a, b) => b - a);

            // 3. Trend Income vs Expense (Chart #1)
            const bucketExpr = (col) => {
                if (trendGranularity === 'day') {
                    return `to_char(${col}, 'YYYY-MM-DD')`;
                }
                if (trendGranularity === 'month') {
                    return `to_char(date_trunc('month', ${col})::date, 'YYYY-MM')`;
                }
                return `to_char(date_trunc('week', ${col})::date, 'IYYY-"W"IW')`;
            };

            const trendSaleParams = [];
            const trendSaleWhere = [`s.status = 'POSTED'`, ...buildDateFilter('s.transaction_date', resolvedRange, trendSaleParams)];
            const trendSaleRes = await client.query(
                `
                SELECT
                    ${bucketExpr('s.transaction_date')} AS bucket_key,
                    to_char(MIN(s.transaction_date), 'YYYY-MM-DD') AS min_date,
                    to_char(MAX(s.transaction_date), 'YYYY-MM-DD') AS max_date,
                    COALESCE(SUM(si.subtotal), 0)::numeric(20, 2) AS income
                FROM public.sales s
                JOIN public.sale_items si ON si.sale_id = s.id
                WHERE ${trendSaleWhere.join(' AND ')}
                GROUP BY 1
                `,
                trendSaleParams
            );

            const trendExpParams = [];
            const trendExpWhere = [`e.status = 'POSTED'`, ...buildDateFilter('e.transaction_date', resolvedRange, trendExpParams)];
            const trendExpRes = await client.query(
                `
                SELECT
                    ${bucketExpr('e.transaction_date')} AS bucket_key,
                    to_char(MIN(e.transaction_date), 'YYYY-MM-DD') AS min_date,
                    to_char(MAX(e.transaction_date), 'YYYY-MM-DD') AS max_date,
                    COALESCE(SUM(e.amount), 0)::numeric(20, 2) AS expense
                FROM public.expenses e
                WHERE ${trendExpWhere.join(' AND ')}
                GROUP BY 1
                `,
                trendExpParams
            );

            const incomeByBucket = new Map();
            const expenseByBucket = new Map();
            let earliestAllDate = null;
            let latestAllDate = null;

            for (const row of trendSaleRes.rows) {
                incomeByBucket.set(row.bucket_key, parseAggregateCents(row.income, 'trend_income'));
                const minD = formatDateColumn(row.min_date);
                const maxD = formatDateColumn(row.max_date);
                if (minD && (!earliestAllDate || minD < earliestAllDate)) earliestAllDate = minD;
                if (maxD && (!latestAllDate || maxD > latestAllDate)) latestAllDate = maxD;
            }
            for (const row of trendExpRes.rows) {
                expenseByBucket.set(row.bucket_key, parseAggregateCents(row.expense, 'trend_expense'));
                const minD = formatDateColumn(row.min_date);
                const maxD = formatDateColumn(row.max_date);
                if (minD && (!earliestAllDate || minD < earliestAllDate)) earliestAllDate = minD;
                if (maxD && (!latestAllDate || maxD > latestAllDate)) latestAllDate = maxD;
            }

            let bucketFrom = resolvedRange.from_date;
            let bucketTo = resolvedRange.to_date;
            if (!bucketFrom || !bucketTo) {
                if (earliestAllDate) {
                    bucketFrom = earliestAllDate;
                    bucketTo = latestAllDate && latestAllDate > todayWib ? latestAllDate : todayWib;
                }
            }

            const timeBuckets = bucketFrom && bucketTo ? generateTimeBuckets(bucketFrom, bucketTo, trendGranularity) : [];
            const trendSeries = timeBuckets.map((b) => {
                const incCents = incomeByBucket.get(b.bucket_key) || 0n;
                const expCents = expenseByBucket.get(b.bucket_key) || 0n;
                return {
                    bucket_key: b.bucket_key,
                    label: b.label,
                    from_date: b.from_date,
                    to_date: b.to_date,
                    income: centsToMoney(incCents),
                    expense: centsToMoney(expCents),
                    net_cashflow: signedCentsToMoney(incCents - expCents),
                };
            });

            // 4. Channel Revenue Share (Chart #2)
            const chanParams = [];
            const chanWhere = [`s.status = 'POSTED'`, ...buildDateFilter('s.transaction_date', resolvedRange, chanParams)];
            const chanRes = await client.query(
                `
                SELECT
                    sc.name AS channel_name,
                    sc.channel_kind::text AS channel_kind,
                    COUNT(DISTINCT s.id)::int AS tx_count,
                    COALESCE(SUM(si.subtotal), 0)::numeric(20, 2) AS revenue,
                    COALESCE(SUM(si.hpp_total), 0)::numeric(20, 2) AS hpp_total
                FROM public.sales s
                JOIN public.sales_channels sc ON sc.id = s.channel_id
                JOIN public.sale_items si ON si.sale_id = s.id
                WHERE ${chanWhere.join(' AND ')}
                GROUP BY sc.name, sc.channel_kind
                ORDER BY revenue DESC, sc.name ASC
                `,
                chanParams
            );

            const totalChanRevCents = curTotals.totalIncomeCents;
            const channelItems = chanRes.rows.map((row) => {
                const revCents = parseAggregateCents(row.revenue, 'channel_revenue');
                const hppCents = parseAggregateCents(row.hpp_total, 'channel_hpp');
                const gpCents = revCents - hppCents;
                return {
                    channel_key: row.channel_name,
                    channel_kind: row.channel_kind,
                    label: row.channel_name,
                    revenueCents: revCents,
                    gpCents,
                    tx_count: Number(row.tx_count || 0),
                };
            });

            const channelSlices = buildTop4WithOthers(channelItems, (rest) => {
                const revCents = rest.reduce((acc, r) => acc + r.revenueCents, 0n);
                const gpCents = rest.reduce((acc, r) => acc + r.gpCents, 0n);
                const txCount = rest.reduce((acc, r) => acc + r.tx_count, 0);
                return {
                    channel_key: 'OTHERS',
                    channel_kind: null,
                    label: 'Lainnya',
                    revenueCents: revCents,
                    gpCents,
                    tx_count: txCount,
                };
            }).map((slice) => ({
                channel_key: slice.channel_key,
                channel_kind: slice.channel_kind,
                label: slice.label,
                revenue: centsToMoney(slice.revenueCents),
                share_pct: computeSharePct(slice.revenueCents, totalChanRevCents),
                gross_profit: signedCentsToMoney(slice.gpCents),
                gross_margin_pct: computeMarginPct(slice.gpCents, slice.revenueCents),
                tx_count: slice.tx_count,
                is_others: slice.is_others,
            }));

            // 5. Top 5 Expense Categories (Chart #3)
            const topExpParams = [];
            const topExpWhere = [`e.status = 'POSTED'`, ...buildDateFilter('e.transaction_date', resolvedRange, topExpParams)];
            const topExpRes = await client.query(
                `
                SELECT
                    ec.id AS category_id,
                    ec.name AS category_name,
                    ec.report_treatment,
                    COUNT(*)::int AS tx_count,
                    COALESCE(SUM(e.amount), 0)::numeric(20, 2) AS amount
                FROM public.expenses e
                JOIN public.expense_categories ec ON ec.id = e.category_id
                WHERE ${topExpWhere.join(' AND ')}
                GROUP BY ec.id, ec.name, ec.report_treatment
                ORDER BY amount DESC, ec.name ASC
                LIMIT 5
                `,
                topExpParams
            );

            const topExpenseItems = topExpRes.rows.map((row) => {
                const amtCents = parseAggregateCents(row.amount, 'expense_cat_amount');
                const txCount = Number(row.tx_count || 0);
                const avgCents = txCount > 0 ? (amtCents + BigInt(Math.floor(txCount / 2))) / BigInt(txCount) : 0n;
                return {
                    category_id: row.category_id,
                    category_name: row.category_name,
                    report_treatment: row.report_treatment ?? null,
                    amount: centsToMoney(amtCents),
                    share_pct: computeSharePct(amtCents, curTotals.totalExpenseCents),
                    tx_count: txCount,
                    avg_per_tx: centsToMoney(avgCents),
                };
            });

            // 6. Product Pareto (Chart #4 Mode Produk) & Top Product
            const prodParams = [];
            const prodWhere = [`s.status = 'POSTED'`, ...buildDateFilter('s.transaction_date', resolvedRange, prodParams)];
            const prodRes = await client.query(
                `
                WITH standalone AS (
                    SELECT
                        si.product_id,
                        SUM(si.quantity)::bigint AS standalone_units
                    FROM public.sale_items si
                    JOIN public.sales s ON s.id = si.sale_id
                    WHERE si.product_id IS NOT NULL AND ${prodWhere.join(' AND ')}
                    GROUP BY si.product_id
                ),
                components AS (
                    SELECT
                        sic.product_id,
                        SUM(si.quantity * sic.quantity_per_package)::bigint AS component_units
                    FROM public.sale_item_components sic
                    JOIN public.sale_items si ON si.id = sic.sale_item_id
                    JOIN public.sales s ON s.id = si.sale_id
                    WHERE ${prodWhere.join(' AND ')}
                    GROUP BY sic.product_id
                ),
                combined AS (
                    SELECT
                        COALESCE(st.product_id, cp.product_id) AS product_id,
                        COALESCE(st.standalone_units, 0)::bigint AS standalone_units,
                        COALESCE(cp.component_units, 0)::bigint AS snackbox_component_units,
                        (COALESCE(st.standalone_units, 0) + COALESCE(cp.component_units, 0))::bigint AS real_units
                    FROM standalone st
                    FULL OUTER JOIN components cp ON cp.product_id = st.product_id
                )
                SELECT
                    c.product_id,
                    p.name AS product_name,
                    c.standalone_units,
                    c.snackbox_component_units,
                    c.real_units
                FROM combined c
                JOIN public.products p ON p.id = c.product_id
                WHERE c.real_units > 0
                ORDER BY c.real_units DESC, p.name ASC
                `,
                prodParams
            );

            const productRows = prodRes.rows.map((r) => ({
                product_id: r.product_id,
                product_name: r.product_name,
                standalone_units: Number(r.standalone_units || 0),
                snackbox_component_units: Number(r.snackbox_component_units || 0),
                real_units: Number(r.real_units || 0),
            }));
            const productPareto = buildProductPareto(productRows);
            const topProduct = productRows.length > 0
                ? {
                      product_id: productRows[0].product_id,
                      product_name: productRows[0].product_name,
                      real_units: productRows[0].real_units,
                  }
                : null;

            // 7. Snackbox Performance (Chart #4 Mode Paket Snackbox) & Top Snackbox
            const sbParams = [];
            const sbWhere = [
                `s.status = 'POSTED'`,
                `si.snackbox_id IS NOT NULL`,
                ...buildDateFilter('s.transaction_date', resolvedRange, sbParams),
            ];
            const sbRes = await client.query(
                `
                SELECT
                    sb.id AS snackbox_id,
                    sb.name AS snackbox_name,
                    SUM(si.quantity)::bigint AS packages_sold,
                    COALESCE(SUM(si.subtotal), 0)::numeric(20, 2) AS revenue,
                    COALESCE(SUM(si.hpp_total), 0)::numeric(20, 2) AS hpp_total,
                    COUNT(DISTINCT s.id)::int AS tx_count
                FROM public.sale_items si
                JOIN public.sales s ON s.id = si.sale_id
                JOIN public.snackboxes sb ON sb.id = si.snackbox_id
                WHERE ${sbWhere.join(' AND ')}
                GROUP BY sb.id, sb.name
                ORDER BY packages_sold DESC, revenue DESC, sb.name ASC
                `,
                sbParams
            );

            let totalSnackboxRevenueCents = 0n;
            const allSnackboxRows = sbRes.rows.map((r, idx) => {
                const revCents = parseAggregateCents(r.revenue, 'snackbox_revenue');
                const hppCents = parseAggregateCents(r.hpp_total, 'snackbox_hpp');
                const gpCents = revCents - hppCents;
                const pkgs = Number(r.packages_sold || 0);
                const txCount = Number(r.tx_count || 0);
                totalSnackboxRevenueCents += revCents;
                return {
                    rank: idx + 1,
                    snackbox_id: r.snackbox_id,
                    snackbox_name: r.snackbox_name,
                    packages_sold: pkgs,
                    revenue: centsToMoney(revCents),
                    gross_profit: signedCentsToMoney(gpCents),
                    gross_margin_pct: computeMarginPct(gpCents, revCents),
                    tx_count: txCount,
                    avg_packages_per_tx: txCount > 0 ? round1(pkgs / txCount) : 0,
                };
            });

            const topSnackbox = allSnackboxRows.length > 0
                ? {
                      snackbox_id: allSnackboxRows[0].snackbox_id,
                      snackbox_name: allSnackboxRows[0].snackbox_name,
                      packages_sold: allSnackboxRows[0].packages_sold,
                  }
                : null;

            // 8. Recent Price & HPP Changes (Panel #5 — active products with real prior change, max 5)
            const priceParams = [];
            const priceRangeClauses = buildWibTimestampFilter('ordered.effective_at', resolvedRange, priceParams);
            const priceWhereSql = priceRangeClauses.length > 0 ? `AND ${priceRangeClauses.join(' AND ')}` : '';
            const priceRes = await client.query(
                `
                WITH ordered AS (
                    SELECT
                        pph.id AS price_history_id,
                        pph.product_id,
                        p.name AS product_name,
                        pph.effective_at,
                        pph.retail_price AS new_retail_price,
                        pph.hpp AS new_hpp,
                        LAG(pph.retail_price) OVER (PARTITION BY pph.product_id ORDER BY pph.effective_at ASC, pph.id ASC) AS old_retail_price,
                        LAG(pph.hpp) OVER (PARTITION BY pph.product_id ORDER BY pph.effective_at ASC, pph.id ASC) AS old_hpp
                    FROM public.product_price_histories pph
                    JOIN public.products p ON p.id = pph.product_id
                    WHERE p.is_active = TRUE
                )
                SELECT
                    price_history_id,
                    product_id,
                    product_name,
                    effective_at,
                    old_retail_price,
                    new_retail_price,
                    old_hpp,
                    new_hpp
                FROM ordered
                WHERE old_retail_price IS NOT NULL
                  AND (old_retail_price IS DISTINCT FROM new_retail_price OR old_hpp IS DISTINCT FROM new_hpp)
                  ${priceWhereSql}
                ORDER BY effective_at DESC, price_history_id DESC
                LIMIT 5
                `,
                priceParams
            );

            const recentPriceItems = priceRes.rows.map((r) => {
                const oldPriceCents = parseAggregateCents(r.old_retail_price, 'old_retail_price');
                const newPriceCents = parseAggregateCents(r.new_retail_price, 'new_retail_price');
                const oldHppCents = parseAggregateCents(r.old_hpp, 'old_hpp');
                const newHppCents = parseAggregateCents(r.new_hpp, 'new_hpp');

                const hppChangePct = oldHppCents > 0n
                    ? round1((Number(newHppCents - oldHppCents) / Number(oldHppCents)) * 100)
                    : null;
                const oldMarginPct = computeMarginPct(oldPriceCents - oldHppCents, oldPriceCents);
                const newMarginPct = computeMarginPct(newPriceCents - newHppCents, newPriceCents);
                const marginDeltaPp =
                    oldMarginPct !== null && newMarginPct !== null
                        ? round1(newMarginPct - oldMarginPct)
                        : null;

                return {
                    price_history_id: r.price_history_id,
                    product_id: r.product_id,
                    product_name: r.product_name,
                    effective_at: formatWibIso(r.effective_at),
                    old_retail_price: centsToMoney(oldPriceCents),
                    new_retail_price: centsToMoney(newPriceCents),
                    old_hpp: centsToMoney(oldHppCents),
                    new_hpp: centsToMoney(newHppCents),
                    hpp_change_pct: hppChangePct,
                    old_margin_pct: oldMarginPct,
                    new_margin_pct: newMarginPct,
                    margin_delta_pp: marginDeltaPp,
                };
            });

            // 9. Customer Feedback (Panel #6 — grouped in PostgreSQL)
            const fbDetailParams = [];
            const fbDetailWhere = [`f.deleted_at IS NULL`, ...buildWibTimestampFilter('f.submitted_at', resolvedRange, fbDetailParams)];
            const fbRowsRes = await client.query(
                `
                SELECT
                    f.rating,
                    f.source_text,
                    (f.period_id IS NOT NULL) AS is_event_feedback,
                    COUNT(*)::int AS cnt
                FROM public.feedbacks f
                WHERE ${fbDetailWhere.join(' AND ')}
                GROUP BY f.rating, f.source_text, (f.period_id IS NOT NULL)
                `,
                fbDetailParams
            );

            const ratingCounts = new Map([
                [5, 0],
                [4, 0],
                [3, 0],
                [2, 0],
                [1, 0],
            ]);
            let eventRatingSum = 0;
            let eventCount = 0;
            let generalRatingSum = 0;
            let generalCount = 0;
            let totalReviews = 0;
            const sourceAgg = new Map();

            for (const row of fbRowsRes.rows) {
                const rating = Number(row.rating);
                const cnt = Number(row.cnt || 0);
                totalReviews += cnt;
                if (ratingCounts.has(rating)) {
                    ratingCounts.set(rating, ratingCounts.get(rating) + cnt);
                }
                if (row.is_event_feedback) {
                    eventCount += cnt;
                    eventRatingSum += rating * cnt;
                } else {
                    generalCount += cnt;
                    generalRatingSum += rating * cnt;
                }
                const label = normalizeFeedbackSource(row.source_text, row.is_event_feedback);
                const entry = sourceAgg.get(label) || { source_label: label, count: 0, ratingSum: 0 };
                entry.count += cnt;
                entry.ratingSum += rating * cnt;
                sourceAgg.set(label, entry);
            }
            const ratingDistribution = [5, 4, 3, 2, 1].map((star) => {
                const count = ratingCounts.get(star) || 0;
                return {
                    rating: star,
                    count,
                    share_pct: computeSharePct(count, totalReviews),
                };
            });

            const sortedSources = Array.from(sourceAgg.values()).sort(
                (a, b) => b.count - a.count || a.source_label.localeCompare(b.source_label)
            );
            const feedbackTableRows = sortedSources.map((s) => ({
                source_label: s.source_label,
                count: s.count,
                share_pct: computeSharePct(s.count, totalReviews),
                avg_rating: s.count > 0 ? round1(s.ratingSum / s.count) : null,
            }));

            const feedbackDonutSlices = buildTop4WithOthers(sortedSources, (rest) => {
                const count = rest.reduce((acc, r) => acc + r.count, 0);
                const ratingSum = rest.reduce((acc, r) => acc + r.ratingSum, 0);
                return {
                    source_label: 'Lainnya',
                    count,
                    ratingSum,
                };
            }).map((s) => ({
                source_label: s.source_label,
                count: s.count,
                share_pct: computeSharePct(s.count, totalReviews),
                avg_rating: s.count > 0 ? round1(s.ratingSum / s.count) : null,
                is_others: s.is_others,
            }));

            // 10. Drilldown Options (master / reference options — sequential on single pg.Client)
            const branchesRes = await client.query(`
                SELECT id AS branch_id, name AS branch_name, city AS branch_city
                FROM public.consignment_branches
                ORDER BY is_active DESC, name ASC
            `);
            const periodsRes = await client.query(`
                SELECT
                    ep.id AS period_id,
                    ep.event_id,
                    ev.name AS event_name,
                    ep.location AS period_location,
                    ep.starts_at,
                    ep.ends_at
                FROM public.event_periods ep
                JOIN public.events ev ON ev.id = ep.event_id
                ORDER BY ep.starts_at DESC, ev.name ASC
                LIMIT 100
            `);
            const onlineDirectRes = await client.query(`
                SELECT DISTINCT channel_kind::text AS channel_kind, name AS channel_name
                FROM public.sales_channels
                WHERE channel_kind IN ('ONLINE', 'DIRECT')
                ORDER BY channel_kind ASC, channel_name ASC
            `);
            const prodCatsRes = await client.query(`
                SELECT id AS category_id, name AS category_name
                FROM public.product_categories
                ORDER BY name ASC
            `);
            const expCatsRes = await client.query(`
                SELECT id AS category_id, name AS category_name
                FROM public.expense_categories
                ORDER BY name ASC
            `);

            return {
                meta: {
                    period: periodInfo.period,
                    trend_granularity: trendGranularity,
                    resolved_range: resolvedRange,
                    comparison_range: comparisonRange,
                    available_years: availableYears,
                },
                kpi_groups: {
                    finance: {
                        cashflow: {
                            net_cashflow: signedCentsToMoney(curTotals.netCashflowCents),
                            total_income: centsToMoney(curTotals.totalIncomeCents),
                            total_expense: centsToMoney(curTotals.totalExpenseCents),
                            active_transactions: curTotals.activeTransactions,
                            net_cashflow_delta_pct: computeDeltaPct(
                                curTotals.netCashflowCents,
                                prevTotals?.netCashflowCents ?? null,
                                hasComparison
                            ),
                            income_delta_pct: computeDeltaPct(
                                curTotals.totalIncomeCents,
                                prevTotals?.totalIncomeCents ?? null,
                                hasComparison
                            ),
                            expense_delta_pct: computeDeltaPct(
                                curTotals.totalExpenseCents,
                                prevTotals?.totalExpenseCents ?? null,
                                hasComparison
                            ),
                        },
                        operating_profit: {
                            estimated_operating_profit: signedCentsToMoney(curTotals.operatingProfitCents),
                            estimated_gross_profit: signedCentsToMoney(curTotals.grossProfitCents),
                            gross_margin_pct: computeMarginPct(curTotals.grossProfitCents, curTotals.totalIncomeCents),
                            total_hpp: centsToMoney(curTotals.totalHppCents),
                            operating_expense: centsToMoney(curTotals.operatingExpenseCents),
                            unclassified_expense_count: curTotals.unclassifiedCount,
                            unclassified_expense_amount: centsToMoney(curTotals.unclassifiedAmountCents),
                            operating_profit_delta_pct: computeDeltaPct(
                                curTotals.operatingProfitCents,
                                prevTotals?.operatingProfitCents ?? null,
                                hasComparison
                            ),
                        },
                    },
                    product_and_snackbox: {
                        product_volume: {
                            total_real_units: curTotals.totalRealUnits,
                            standalone_units: curTotals.standaloneUnits,
                            snackbox_component_units: curTotals.componentUnits,
                            delta_pct: computeDeltaPct(
                                curTotals.totalRealUnits,
                                prevTotals?.totalRealUnits ?? null,
                                hasComparison
                            ),
                            top_product: topProduct,
                        },
                        snackbox_volume: {
                            total_packages_sold: curTotals.totalPackagesSold,
                            delta_pct: computeDeltaPct(
                                curTotals.totalPackagesSold,
                                prevTotals?.totalPackagesSold ?? null,
                                hasComparison
                            ),
                            top_snackbox: topSnackbox,
                        },
                    },
                    customer_satisfaction: {
                        average_rating: curTotals.averageRating,
                        total_reviews: curTotals.totalReviews,
                        low_rating_count: curTotals.lowRatingCount,
                        delta_points: computeDeltaPoints(
                            curTotals.averageRating,
                            prevTotals?.averageRating ?? null,
                            hasComparison
                        ),
                    },
                },
                income_expense_trend: {
                    granularity: trendGranularity,
                    total_income: centsToMoney(curTotals.totalIncomeCents),
                    total_expense: centsToMoney(curTotals.totalExpenseCents),
                    series: trendSeries,
                },
                channel_revenue_share: {
                    total_revenue: centsToMoney(totalChanRevCents),
                    slices: channelSlices,
                },
                top_expense_categories: {
                    total_expense: centsToMoney(curTotals.totalExpenseCents),
                    items: topExpenseItems,
                },
                product_pareto: productPareto,
                snackbox_performance: {
                    total_packages_sold: curTotals.totalPackagesSold,
                    total_revenue: centsToMoney(totalSnackboxRevenueCents),
                    items: allSnackboxRows.slice(0, 5),
                },
                recent_price_changes: {
                    items: recentPriceItems,
                },
                customer_feedback: {
                    total_reviews: totalReviews,
                    rating_distribution: ratingDistribution,
                    event_vs_general: {
                        event: {
                            avg_rating: eventCount > 0 ? round1(eventRatingSum / eventCount) : null,
                            count: eventCount,
                        },
                        general: {
                            avg_rating: generalCount > 0 ? round1(generalRatingSum / generalCount) : null,
                            count: generalCount,
                        },
                    },
                    sources: {
                        donut_slices: feedbackDonutSlices,
                        table_rows: feedbackTableRows,
                    },
                },
                drilldown_options: {
                    consignment_branches: branchesRes.rows.map((r) => ({
                        branch_id: r.branch_id,
                        branch_name: r.branch_name,
                        branch_city: r.branch_city ?? null,
                    })),
                    event_periods: periodsRes.rows.map((r) => ({
                        period_id: r.period_id,
                        event_id: r.event_id,
                        event_name: r.event_name,
                        period_location: r.period_location,
                        starts_at: formatWibIso(r.starts_at),
                        ends_at: formatWibIso(r.ends_at),
                    })),
                    online_direct_channels: onlineDirectRes.rows.map((r) => ({
                        channel_kind: r.channel_kind,
                        channel_name: r.channel_name,
                    })),
                    product_categories: prodCatsRes.rows.map((r) => ({
                        category_id: r.category_id,
                        category_name: r.category_name,
                    })),
                    expense_categories: expCatsRes.rows.map((r) => ({
                        category_id: r.category_id,
                        category_name: r.category_name,
                    })),
                    feedback_sources: sortedSources.map((s) => s.source_label),
                },
            };
        });
    }

    // -----------------------------------------------------------------------
    // Drill-Down #1A & #1B — Finance
    // -----------------------------------------------------------------------

    async function getFinanceDrilldown(rawParams = {}) {
        const periodInfo = resolveDashboardPeriodRange({
            period: rawParams.period || 'this_month',
            year: rawParams.year ?? null,
            fromDate: rawParams.fromDate ?? rawParams.from_date ?? null,
            toDate: rawParams.toDate ?? rawParams.to_date ?? null,
            now: nowProvider(),
        });
        const section = rawParams.section;
        const channelKind = rawParams.channelKind ?? rawParams.channel_kind ?? 'CONSIGNMENT';
        const categoryId = rawParams.categoryId
            ? normalizeUuid(rawParams.categoryId)
            : rawParams.category_id
              ? normalizeUuid(rawParams.category_id)
              : null;
        const scopeType = rawParams.scopeType ?? rawParams.scope_type ?? 'ALL';
        const { resolvedRange } = periodInfo;

        return runReadOnlySnapshot(async (client) => {
            if (section === 'income') {
                const params = [channelKind];
                const whereClauses = [
                    `s.status = 'POSTED'`,
                    `sc.channel_kind = $1::public.channel_kind`,
                    ...buildDateFilter('s.transaction_date', resolvedRange, params),
                ];

                let groupSql;
                if (channelKind === 'CONSIGNMENT') {
                    groupSql = `
                        SELECT
                            NULL::uuid AS period_id,
                            COALESCE(br.name, sc.name) AS label,
                            br.city AS sublabel,
                            NULL::int AS active_days,
                            COALESCE(SUM(si.subtotal), 0)::numeric(20, 2) AS revenue,
                            COALESCE(SUM(si.hpp_total), 0)::numeric(20, 2) AS hpp_total,
                            COALESCE(SUM(CASE WHEN s.payment_method = 'TUNAI' THEN si.subtotal ELSE 0 END), 0)::numeric(20, 2) AS pay_tunai,
                            COALESCE(SUM(CASE WHEN s.payment_method = 'QRIS' THEN si.subtotal ELSE 0 END), 0)::numeric(20, 2) AS pay_qris,
                            COALESCE(SUM(CASE WHEN s.payment_method = 'TRANSFER' THEN si.subtotal ELSE 0 END), 0)::numeric(20, 2) AS pay_transfer
                        FROM public.sales s
                        JOIN public.sales_channels sc ON sc.id = s.channel_id
                        JOIN public.sale_items si ON si.sale_id = s.id
                        LEFT JOIN public.consignment_branches br ON br.id = s.branch_id
                        WHERE ${whereClauses.join(' AND ')}
                        GROUP BY br.id, br.name, br.city, sc.name
                        ORDER BY revenue DESC, label ASC
                        LIMIT 10
                    `;
                } else if (channelKind === 'EVENT') {
                    groupSql = `
                        SELECT
                            s.period_id AS period_id,
                            COALESCE(ev.name, sc.name) AS label,
                            ep.location AS sublabel,
                            COUNT(DISTINCT s.transaction_date)::int AS active_days,
                            COALESCE(SUM(si.subtotal), 0)::numeric(20, 2) AS revenue,
                            COALESCE(SUM(si.hpp_total), 0)::numeric(20, 2) AS hpp_total,
                            COALESCE(SUM(CASE WHEN s.payment_method = 'TUNAI' THEN si.subtotal ELSE 0 END), 0)::numeric(20, 2) AS pay_tunai,
                            COALESCE(SUM(CASE WHEN s.payment_method = 'QRIS' THEN si.subtotal ELSE 0 END), 0)::numeric(20, 2) AS pay_qris,
                            COALESCE(SUM(CASE WHEN s.payment_method = 'TRANSFER' THEN si.subtotal ELSE 0 END), 0)::numeric(20, 2) AS pay_transfer
                        FROM public.sales s
                        JOIN public.sales_channels sc ON sc.id = s.channel_id
                        JOIN public.sale_items si ON si.sale_id = s.id
                        LEFT JOIN public.event_periods ep ON ep.id = s.period_id
                        LEFT JOIN public.events ev ON ev.id = ep.event_id
                        WHERE ${whereClauses.join(' AND ')}
                        GROUP BY s.period_id, ev.name, ep.location, sc.name
                        ORDER BY revenue DESC, label ASC
                        LIMIT 10
                    `;
                } else {
                    groupSql = `
                        SELECT
                            NULL::uuid AS period_id,
                            sc.name AS label,
                            NULL::text AS sublabel,
                            NULL::int AS active_days,
                            COALESCE(SUM(si.subtotal), 0)::numeric(20, 2) AS revenue,
                            COALESCE(SUM(si.hpp_total), 0)::numeric(20, 2) AS hpp_total,
                            COALESCE(SUM(CASE WHEN s.payment_method = 'TUNAI' THEN si.subtotal ELSE 0 END), 0)::numeric(20, 2) AS pay_tunai,
                            COALESCE(SUM(CASE WHEN s.payment_method = 'QRIS' THEN si.subtotal ELSE 0 END), 0)::numeric(20, 2) AS pay_qris,
                            COALESCE(SUM(CASE WHEN s.payment_method = 'TRANSFER' THEN si.subtotal ELSE 0 END), 0)::numeric(20, 2) AS pay_transfer
                        FROM public.sales s
                        JOIN public.sales_channels sc ON sc.id = s.channel_id
                        JOIN public.sale_items si ON si.sale_id = s.id
                        WHERE ${whereClauses.join(' AND ')}
                        GROUP BY sc.id, sc.name
                        ORDER BY revenue DESC, label ASC
                        LIMIT 10
                    `;
                }

                const res = await client.query(groupSql, params);
                const items = res.rows.map((r) => {
                    const revCents = parseAggregateCents(r.revenue, 'drilldown_income_revenue');
                    const hppCents = parseAggregateCents(r.hpp_total, 'drilldown_income_hpp');
                    const gpCents = revCents - hppCents;
                    const activeDays = r.active_days !== null && r.active_days !== undefined ? Number(r.active_days) : null;
                    const avgDailyCents =
                        activeDays !== null && activeDays > 0
                            ? (revCents + BigInt(Math.floor(activeDays / 2))) / BigInt(activeDays)
                            : null;

                    return {
                        period_id: r.period_id ?? null,
                        label: r.label,
                        sublabel: r.sublabel ?? null,
                        revenue: centsToMoney(revCents),
                        gross_profit: signedCentsToMoney(gpCents),
                        gross_margin_pct: computeMarginPct(gpCents, revCents),
                        active_days: activeDays,
                        avg_daily_revenue: avgDailyCents !== null ? centsToMoney(avgDailyCents) : null,
                        payment_mix: {
                            TUNAI: centsToMoney(parseAggregateCents(r.pay_tunai, 'pay_tunai')),
                            QRIS: centsToMoney(parseAggregateCents(r.pay_qris, 'pay_qris')),
                            TRANSFER: centsToMoney(parseAggregateCents(r.pay_transfer, 'pay_transfer')),
                        },
                    };
                });

                return {
                    section: 'income',
                    channel_kind: channelKind,
                    items,
                };
            }

            // section === 'expense'
            const expParams = [];
            const expWhere = [`e.status = 'POSTED'`, ...buildDateFilter('e.transaction_date', resolvedRange, expParams)];
            if (categoryId) {
                expParams.push(categoryId);
                expWhere.push(`e.category_id = $${expParams.length}`);
            }
            if (scopeType === 'GENERAL') {
                expWhere.push('e.period_id IS NULL AND e.branch_id IS NULL');
            } else if (scopeType === 'EVENT') {
                expWhere.push('e.period_id IS NOT NULL');
            } else if (scopeType === 'CONSIGNMENT') {
                expWhere.push('e.branch_id IS NOT NULL');
            }

            const whereSql = expWhere.join(' AND ');

            let scopeRes;
            if (scopeType === 'EVENT') {
                scopeRes = await client.query(
                    `
                    SELECT
                        'EVENT' AS scope_type,
                        CONCAT(ev.name, ' · ', ep.location) AS scope_label,
                        COUNT(*)::int AS tx_count,
                        COALESCE(SUM(e.amount), 0)::numeric(20, 2) AS amount
                    FROM public.expenses e
                    JOIN public.event_periods ep ON ep.id = e.period_id
                    JOIN public.events ev ON ev.id = ep.event_id
                    WHERE ${whereSql}
                    GROUP BY ep.id, ev.name, ep.location
                    ORDER BY amount DESC, scope_label ASC
                    `,
                    expParams
                );
            } else if (scopeType === 'CONSIGNMENT') {
                scopeRes = await client.query(
                    `
                    SELECT
                        'CONSIGNMENT' AS scope_type,
                        br.name AS scope_label,
                        COUNT(*)::int AS tx_count,
                        COALESCE(SUM(e.amount), 0)::numeric(20, 2) AS amount
                    FROM public.expenses e
                    JOIN public.consignment_branches br ON br.id = e.branch_id
                    WHERE ${whereSql}
                    GROUP BY br.id, br.name
                    ORDER BY amount DESC, scope_label ASC
                    `,
                    expParams
                );
            } else {
                scopeRes = await client.query(
                    `
                    SELECT
                        CASE
                            WHEN e.period_id IS NOT NULL THEN 'EVENT'
                            WHEN e.branch_id IS NOT NULL THEN 'CONSIGNMENT'
                            ELSE 'GENERAL'
                        END AS scope_type,
                        CASE
                            WHEN e.period_id IS NOT NULL THEN 'Khusus Event'
                            WHEN e.branch_id IS NOT NULL THEN 'Khusus Konsinyasi'
                            ELSE 'Umum / Dapur Pusat'
                        END AS scope_label,
                        COUNT(*)::int AS tx_count,
                        COALESCE(SUM(e.amount), 0)::numeric(20, 2) AS amount
                    FROM public.expenses e
                    WHERE ${whereSql}
                    GROUP BY 1, 2
                    ORDER BY amount DESC, scope_type ASC
                    `,
                    expParams
                );
            }

            const payRes = await client.query(
                `
                SELECT
                    e.payment_method::text AS payment_method,
                    COUNT(*)::int AS tx_count,
                    COALESCE(SUM(e.amount), 0)::numeric(20, 2) AS amount
                FROM public.expenses e
                WHERE ${whereSql}
                GROUP BY e.payment_method
                ORDER BY amount DESC, e.payment_method ASC
                `,
                expParams
            );

            const topTxRes = await client.query(
                `
                SELECT
                    e.id AS expense_id,
                    to_char(e.transaction_date, 'YYYY-MM-DD') AS transaction_date,
                    ec.name AS category_name,
                    CASE
                        WHEN e.period_id IS NOT NULL THEN CONCAT(ev.name, ' · ', ep.location)
                        WHEN e.branch_id IS NOT NULL THEN br.name
                        ELSE 'Umum / Dapur Pusat'
                    END AS scope_label,
                    e.payment_method::text AS payment_method,
                    e.description,
                    e.amount
                FROM public.expenses e
                JOIN public.expense_categories ec ON ec.id = e.category_id
                LEFT JOIN public.event_periods ep ON ep.id = e.period_id
                LEFT JOIN public.events ev ON ev.id = ep.event_id
                LEFT JOIN public.consignment_branches br ON br.id = e.branch_id
                WHERE ${whereSql}
                ORDER BY e.amount DESC, e.transaction_date DESC, e.id DESC
                LIMIT 10
                `,
                expParams
            );

            const rawScopeRows = scopeRes.rows.map((r) => ({
                scope_type: r.scope_type,
                scope_label: r.scope_label,
                amountCents: parseAggregateCents(r.amount, 'scope_amount'),
                tx_count: Number(r.tx_count || 0),
            }));
            const totalScopeCents = rawScopeRows.reduce((acc, r) => acc + r.amountCents, 0n);

            const finalScopeRows =
                scopeType === 'EVENT' || scopeType === 'CONSIGNMENT'
                    ? buildTop5WithOthers(rawScopeRows, (rest) => ({
                          scope_type: scopeType,
                          scope_label: 'Lainnya',
                          amountCents: rest.reduce((acc, r) => acc + r.amountCents, 0n),
                          tx_count: rest.reduce((acc, r) => acc + r.tx_count, 0),
                      }))
                    : rawScopeRows;

            const scopeBreakdown = finalScopeRows.map((r) => ({
                scope_type: r.scope_type,
                scope_label: r.scope_label,
                amount: centsToMoney(r.amountCents),
                share_pct: computeSharePct(r.amountCents, totalScopeCents),
                tx_count: r.tx_count,
            }));

            const payMap = new Map(
                payRes.rows.map((r) => [
                    r.payment_method,
                    {
                        payment_method: r.payment_method,
                        amountCents: parseAggregateCents(r.amount, 'exp_pay_amount'),
                        tx_count: Number(r.tx_count || 0),
                    },
                ])
            );
            const paymentSummary = PAYMENT_METHODS.map((pm) => {
                const entry = payMap.get(pm);
                return {
                    payment_method: pm,
                    amount: centsToMoney(entry ? entry.amountCents : 0n),
                    tx_count: entry ? entry.tx_count : 0,
                };
            }).sort((a, b) => {
                const aCents = parseAggregateCents(a.amount);
                const bCents = parseAggregateCents(b.amount);
                if (bCents > aCents) return 1;
                if (bCents < aCents) return -1;
                return a.payment_method.localeCompare(b.payment_method);
            });

            const topTransactions = topTxRes.rows.map((r) => ({
                expense_id: r.expense_id,
                transaction_date: formatDateColumn(r.transaction_date),
                category_name: r.category_name,
                scope_label: r.scope_label,
                payment_method: r.payment_method,
                description: r.description ?? null,
                amount: centsToMoney(parseAggregateCents(r.amount, 'top_tx_amount')),
            }));

            return {
                section: 'expense',
                scope_breakdown: scopeBreakdown,
                payment_summary: paymentSummary,
                top_transactions: topTransactions,
            };
        });
    }

    // -----------------------------------------------------------------------
    // Drill-Down #2A — Top 5 / Top 10 Products by Channel & Location
    // -----------------------------------------------------------------------

    async function getProductsDrilldown(rawParams = {}) {
        const periodInfo = resolveDashboardPeriodRange({
            period: rawParams.period || 'this_month',
            year: rawParams.year ?? null,
            fromDate: rawParams.fromDate ?? rawParams.from_date ?? null,
            toDate: rawParams.toDate ?? rawParams.to_date ?? null,
            now: nowProvider(),
        });
        const channelKind = rawParams.channelKind ?? rawParams.channel_kind ?? 'CONSIGNMENT';
        const branchId = rawParams.branchId
            ? normalizeUuid(rawParams.branchId)
            : rawParams.branch_id
              ? normalizeUuid(rawParams.branch_id)
              : null;
        const periodId = rawParams.periodId
            ? normalizeUuid(rawParams.periodId)
            : rawParams.period_id
              ? normalizeUuid(rawParams.period_id)
              : null;
        const channelName = rawParams.channelName ?? rawParams.channel_name ?? null;
        const categoryId = rawParams.categoryId
            ? normalizeUuid(rawParams.categoryId)
            : rawParams.category_id
              ? normalizeUuid(rawParams.category_id)
              : null;
        const limit = Number(rawParams.limit || 10);
        const { resolvedRange } = periodInfo;

        return runReadOnlySnapshot(async (client) => {
            const params = [];
            const saleWhere = [`s.status = 'POSTED'`, ...buildDateFilter('s.transaction_date', resolvedRange, params)];

            if (channelKind && channelKind !== 'ALL') {
                params.push(channelKind);
                saleWhere.push(`sc.channel_kind = $${params.length}::public.channel_kind`);
            }
            if (branchId && (channelKind === 'CONSIGNMENT' || channelKind === 'ALL')) {
                params.push(branchId);
                saleWhere.push(`s.branch_id = $${params.length}`);
            }
            if (periodId && (channelKind === 'EVENT' || channelKind === 'ALL')) {
                params.push(periodId);
                saleWhere.push(`s.period_id = $${params.length}`);
            }
            if (channelName && (channelKind === 'ONLINE' || channelKind === 'DIRECT' || channelKind === 'ALL')) {
                params.push(channelName);
                saleWhere.push(`lower(sc.name) = lower($${params.length})`);
            }

            const productWhere = ['c.real_units > 0'];
            if (categoryId) {
                params.push(categoryId);
                productWhere.push(`p.product_category_id = $${params.length}`);
            }

            const saleWhereSql = saleWhere.join(' AND ');
            const prodWhereSql = productWhere.join(' AND ');

            const res = await client.query(
                `
                WITH filtered_sales AS (
                    SELECT s.id
                    FROM public.sales s
                    JOIN public.sales_channels sc ON sc.id = s.channel_id
                    WHERE ${saleWhereSql}
                ),
                standalone AS (
                    SELECT
                        si.product_id,
                        SUM(si.quantity)::bigint AS standalone_units
                    FROM public.sale_items si
                    JOIN filtered_sales fs ON fs.id = si.sale_id
                    WHERE si.product_id IS NOT NULL
                    GROUP BY si.product_id
                ),
                components AS (
                    SELECT
                        sic.product_id,
                        SUM(si.quantity * sic.quantity_per_package)::bigint AS component_units
                    FROM public.sale_item_components sic
                    JOIN public.sale_items si ON si.id = sic.sale_item_id
                    JOIN filtered_sales fs ON fs.id = si.sale_id
                    GROUP BY sic.product_id
                ),
                combined AS (
                    SELECT
                        COALESCE(st.product_id, cp.product_id) AS product_id,
                        COALESCE(st.standalone_units, 0)::bigint AS standalone_units,
                        COALESCE(cp.component_units, 0)::bigint AS snackbox_component_units,
                        (COALESCE(st.standalone_units, 0) + COALESCE(cp.component_units, 0))::bigint AS real_units
                    FROM standalone st
                    FULL OUTER JOIN components cp ON cp.product_id = st.product_id
                )
                SELECT
                    c.product_id,
                    p.name AS product_name,
                    pc.name AS category_name,
                    c.standalone_units,
                    c.snackbox_component_units,
                    c.real_units
                FROM combined c
                JOIN public.products p ON p.id = c.product_id
                LEFT JOIN public.product_categories pc ON pc.id = p.product_category_id
                WHERE ${prodWhereSql}
                ORDER BY c.real_units DESC, p.name ASC
                `,
                params
            );

            const allRows = res.rows.map((r) => ({
                product_id: r.product_id,
                product_name: r.product_name,
                category_name: r.category_name ?? null,
                real_units: Number(r.real_units || 0),
                standalone_units: Number(r.standalone_units || 0),
                snackbox_component_units: Number(r.snackbox_component_units || 0),
            }));

            const totalScopeUnits = allRows.reduce((acc, r) => acc + r.real_units, 0);
            const items = allRows.slice(0, limit).map((r, idx) => ({
                rank: idx + 1,
                ...r,
                share_pct: computeSharePct(r.real_units, totalScopeUnits),
            }));

            return {
                total_scope_units: totalScopeUnits,
                items,
            };
        });
    }

    // -----------------------------------------------------------------------
    // Drill-Down #2B — Product Price & HPP History
    // -----------------------------------------------------------------------

    async function getProductPriceHistoryDrilldown(rawParams = {}) {
        const productId = normalizeUuid(rawParams.productId);
        const periodInfo = resolveDashboardPeriodRange({
            period: rawParams.period || 'this_month',
            year: rawParams.year ?? null,
            fromDate: rawParams.fromDate ?? rawParams.from_date ?? null,
            toDate: rawParams.toDate ?? rawParams.to_date ?? null,
            now: nowProvider(),
        });
        const { resolvedRange } = periodInfo;

        return runReadOnlySnapshot(async (client) => {
            const prodRes = await client.query(
                'SELECT id, name FROM public.products WHERE id = $1',
                [productId]
            );
            if (prodRes.rows.length === 0) {
                throw new AppError('Produk tidak ditemukan.', 404);
            }
            const product = prodRes.rows[0];

            const rangeParams = [productId];
            const rangeWhere = [`product_id = $1`, ...buildWibTimestampFilter('effective_at', resolvedRange, rangeParams)];
            let histRes = await client.query(
                `
                SELECT effective_at, retail_price, hpp
                FROM public.product_price_histories
                WHERE ${rangeWhere.join(' AND ')}
                ORDER BY effective_at ASC, id ASC
                `,
                rangeParams
            );

            // Fallback: if selected period has <= 1 entry, fetch up to 12 latest entries so trend stays readable
            if (histRes.rows.length <= 1) {
                const fallbackRes = await client.query(
                    `
                    SELECT effective_at, retail_price, hpp
                    FROM (
                        SELECT id, effective_at, retail_price, hpp
                        FROM public.product_price_histories
                        WHERE product_id = $1
                        ORDER BY effective_at DESC, id DESC
                        LIMIT 12
                    ) latest
                    ORDER BY effective_at ASC, id ASC
                    `,
                    [productId]
                );
                histRes = fallbackRes;
            }

            const history = histRes.rows.map((r) => {
                const priceCents = parseAggregateCents(r.retail_price, 'hist_retail_price');
                const hppCents = parseAggregateCents(r.hpp, 'hist_hpp');
                return {
                    effective_at: formatWibIso(r.effective_at),
                    retail_price: centsToMoney(priceCents),
                    hpp: centsToMoney(hppCents),
                    margin_pct: computeMarginPct(priceCents - hppCents, priceCents),
                };
            });

            return {
                product_id: product.id,
                product_name: product.name,
                history,
            };
        });
    }

    // -----------------------------------------------------------------------
    // Drill-Down #3A & #3B — Customer Feedback
    // -----------------------------------------------------------------------

    async function getFeedbackDrilldown(rawParams = {}) {
        const periodInfo = resolveDashboardPeriodRange({
            period: rawParams.period || 'this_month',
            year: rawParams.year ?? null,
            fromDate: rawParams.fromDate ?? rawParams.from_date ?? null,
            toDate: rawParams.toDate ?? rawParams.to_date ?? null,
            now: nowProvider(),
        });
        const viewMode = rawParams.viewMode ?? rawParams.view_mode ?? 'event';
        const ratingFilter = rawParams.ratingFilter ?? rawParams.rating_filter ?? 'all';
        const sourceLabelFilter = rawParams.sourceLabel ?? rawParams.source_label ?? null;
        const periodIdFilter = rawParams.periodId
            ? normalizeUuid(rawParams.periodId)
            : rawParams.period_id
              ? normalizeUuid(rawParams.period_id)
              : null;
        const limit = Number(rawParams.limit || 10);
        const { resolvedRange } = periodInfo;

        return runReadOnlySnapshot(async (client) => {
            // 1. Comparison Bars (Drill-Down #3A)
            const barParams = [];
            const barWhere = [`f.deleted_at IS NULL`, ...buildWibTimestampFilter('f.submitted_at', resolvedRange, barParams)];

            let comparisonBars = [];
            if (viewMode === 'event') {
                barWhere.push('f.period_id IS NOT NULL');
                const barRes = await client.query(
                    `
                    SELECT
                        f.period_id AS key,
                        CONCAT(ev.name, ' · ', ep.location) AS label,
                        COUNT(*)::int AS count,
                        AVG(f.rating)::numeric(10, 4) AS avg_rating
                    FROM public.feedbacks f
                    JOIN public.event_periods ep ON ep.id = f.period_id
                    JOIN public.events ev ON ev.id = ep.event_id
                    WHERE ${barWhere.join(' AND ')}
                    GROUP BY f.period_id, ev.name, ep.location
                    ORDER BY count DESC, avg_rating DESC, label ASC
                    LIMIT 10
                    `,
                    barParams
                );
                comparisonBars = barRes.rows.map((r) => ({
                    key: r.key,
                    label: r.label,
                    avg_rating: r.avg_rating !== null ? round1(Number(r.avg_rating)) : null,
                    count: Number(r.count || 0),
                }));
            } else {
                // view_mode === 'source' (general / all normalized sources — grouped in PostgreSQL)
                const barRes = await client.query(
                    `
                    SELECT
                        f.rating,
                        f.source_text,
                        (f.period_id IS NOT NULL) AS is_event_feedback,
                        COUNT(*)::int AS cnt
                    FROM public.feedbacks f
                    WHERE ${barWhere.join(' AND ')}
                    GROUP BY f.rating, f.source_text, (f.period_id IS NOT NULL)
                    `,
                    barParams
                );
                const srcMap = new Map();
                for (const row of barRes.rows) {
                    const cnt = Number(row.cnt || 0);
                    const label = normalizeFeedbackSource(row.source_text, row.is_event_feedback);
                    const entry = srcMap.get(label) || { key: label, label, count: 0, ratingSum: 0 };
                    entry.count += cnt;
                    entry.ratingSum += Number(row.rating) * cnt;
                    srcMap.set(label, entry);
                }
                comparisonBars = Array.from(srcMap.values())
                    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
                    .slice(0, 10)
                    .map((s) => ({
                        key: s.key,
                        label: s.label,
                        avg_rating: s.count > 0 ? round1(s.ratingSum / s.count) : null,
                        count: s.count,
                    }));
            }

            // 2. Filtered Reviews (Drill-Down #3B)
            const revParams = [];
            const revWhere = [`f.deleted_at IS NULL`, ...buildWibTimestampFilter('f.submitted_at', resolvedRange, revParams)];

            if (ratingFilter === 'low') {
                revWhere.push('f.rating <= 3');
            } else if (['1', '2', '3', '4', '5'].includes(ratingFilter)) {
                revParams.push(Number(ratingFilter));
                revWhere.push(`f.rating = $${revParams.length}`);
            }

            if (periodIdFilter) {
                revParams.push(periodIdFilter);
                revWhere.push(`f.period_id = $${revParams.length}`);
            }

            if (sourceLabelFilter) {
                const targetLower = sourceLabelFilter.trim().toLowerCase().replace(/\s+/g, ' ');
                if (targetLower === 'event') {
                    revWhere.push(`(f.period_id IS NOT NULL OR lower(regexp_replace(trim(f.source_text), '\\s+', ' ', 'g')) = 'event')`);
                } else if (targetLower === 'instagram') {
                    revWhere.push(`f.period_id IS NULL AND lower(trim(f.source_text)) IN ('ig', 'instagram')`);
                } else if (targetLower === 'whatsapp') {
                    revWhere.push(`f.period_id IS NULL AND lower(trim(f.source_text)) IN ('wa', 'whatsapp')`);
                } else if (targetLower === 'website') {
                    revWhere.push(`f.period_id IS NULL AND lower(regexp_replace(trim(f.source_text), '\\s+', ' ', 'g')) IN ('web', 'website', 'landing page')`);
                } else if (targetLower === 'sumber lainnya') {
                    revWhere.push(`f.period_id IS NULL AND (trim(COALESCE(f.source_text, '')) = '' OR lower(regexp_replace(trim(f.source_text), '\\s+', ' ', 'g')) = 'sumber lainnya')`);
                } else {
                    revParams.push(targetLower);
                    revWhere.push(`f.period_id IS NULL AND lower(regexp_replace(trim(f.source_text), '\\s+', ' ', 'g')) = $${revParams.length}`);
                }
            }

            revParams.push(limit);

            const revRes = await client.query(
                `
                SELECT
                    f.id AS feedback_id,
                    f.submitted_at,
                    f.customer_name,
                    f.rating,
                    f.source_text,
                    f.review,
                    (f.period_id IS NOT NULL) AS is_event_feedback,
                    CASE
                        WHEN f.period_id IS NOT NULL THEN CONCAT(ev.name, ' · ', ep.location)
                        ELSE NULL
                    END AS event_label
                FROM public.feedbacks f
                LEFT JOIN public.event_periods ep ON ep.id = f.period_id
                LEFT JOIN public.events ev ON ev.id = ep.event_id
                WHERE ${revWhere.join(' AND ')}
                ORDER BY f.submitted_at DESC, f.id DESC
                LIMIT $${revParams.length}
                `,
                revParams
            );

            const reviews = revRes.rows.map((r) => ({
                feedback_id: r.feedback_id,
                submitted_at: formatWibIso(r.submitted_at),
                customer_name: r.customer_name,
                rating: Number(r.rating),
                source_label: normalizeFeedbackSource(r.source_text, r.is_event_feedback),
                event_label: r.event_label ?? null,
                review: r.review,
            }));

            return {
                view_mode: viewMode,
                comparison_bars: comparisonBars,
                reviews,
            };
        });
    }

    return {
        getDashboardOverview,
        getFinanceDrilldown,
        getProductsDrilldown,
        getProductPriceHistoryDrilldown,
        getFeedbackDrilldown,
    };
}

module.exports = {
    createDashboardReportService,
    // Exported pure helpers for unit testing
    round1,
    computeDeltaPct,
    computeDeltaPoints,
    computeMarginPct,
    computeSharePct,
    formatRangeLabelId,
    resolveDashboardPeriodRange,
    getIsoWeekInfo,
    generateTimeBuckets,
    buildTop4WithOthers,
    buildTop5WithOthers,
    normalizeFeedbackSource,
    buildProductPareto,
};
