const AppError = require('./appError');

const WIB_OFFSET = '+07:00';
const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const DATE_STRING_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_TZ_REGEX = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,6}))?)?(Z|([+-])(\d{2}):?(\d{2}))$/i;

function isValidDateString(dateStr) {
    if (typeof dateStr !== 'string') return false;
    const match = DATE_STRING_REGEX.exec(dateStr);
    if (!match) return false;

    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);

    if (month < 1 || month > 12 || day < 1 || day > 31) {
        return false;
    }

    const utcDate = new Date(Date.UTC(year, month - 1, day));
    return (
        utcDate.getUTCFullYear() === year &&
        utcDate.getUTCMonth() === month - 1 &&
        utcDate.getUTCDate() === day
    );
}

function validateAndExtractIsoParts(str, errorMessage = 'Format waktu tidak valid.') {
    if (typeof str !== 'string') {
        throw new AppError(errorMessage, 400);
    }

    const trimmed = str.trim();
    const match = ISO_TZ_REGEX.exec(trimmed);
    if (!match) {
        throw new AppError(errorMessage, 400);
    }

    const [, datePart, hhStr, mmStr, ssStr = '00', fracStr = '', tzRaw, sign, tzHourStr, tzMinStr] = match;
    if (!isValidDateString(datePart)) {
        throw new AppError(errorMessage, 400);
    }

    const hour = Number(hhStr);
    const minute = Number(mmStr);
    const second = Number(ssStr);
    if (hour < 0 || hour > 23 || minute < 0 || minute > 59 || second < 0 || second > 59) {
        throw new AppError(errorMessage, 400);
    }

    let tzIso = 'Z';
    if (tzRaw.toUpperCase() !== 'Z') {
        const tzHour = Number(tzHourStr);
        const tzMin = Number(tzMinStr);
        if (tzHour < 0 || tzHour > 14 || tzMin < 0 || tzMin > 59 || (tzHour === 14 && tzMin > 0)) {
            throw new AppError(errorMessage, 400);
        }
        tzIso = `${sign}${tzHourStr}:${tzMinStr}`;
    }

    const ms = fracStr ? fracStr.padEnd(3, '0').slice(0, 3) : '000';
    const parsed = new Date(`${datePart}T${hhStr}:${mmStr}:${ssStr}.${ms}${tzIso}`);
    if (Number.isNaN(parsed.getTime())) {
        throw new AppError(errorMessage, 400);
    }

    const fullFraction = fracStr ? `.${fracStr}` : '';
    const normalizedIso = `${datePart}T${hhStr}:${mmStr}:${ssStr}${fullFraction}${tzIso}`;

    return {
        parsed,
        normalizedIso,
    };
}

function parseStrictIsoTimestamp(str, errorMessage = 'Format waktu tidak valid.') {
    return validateAndExtractIsoParts(str, errorMessage).parsed;
}

function normalizeInstantForSql(
    instant,
    errorMessage = 'Format waktu tidak valid (sertakan zona waktu eksplisit Z atau ±HH:MM).'
) {
    if (instant instanceof Date) {
        if (Number.isNaN(instant.getTime())) {
            throw new AppError(errorMessage, 400);
        }
        return instant.toISOString();
    }

    if (typeof instant === 'string') {
        const trimmed = instant.trim();
        if (!trimmed) {
            throw new AppError(errorMessage, 400);
        }
        return validateAndExtractIsoParts(trimmed, errorMessage).normalizedIso;
    }

    throw new AppError(errorMessage, 400);
}

function parseInstant(
    instant,
    errorMessage = 'Format waktu tidak valid (sertakan zona waktu eksplisit Z atau ±HH:MM).'
) {
    if (instant instanceof Date) {
        if (Number.isNaN(instant.getTime())) {
            throw new AppError(errorMessage, 400);
        }
        return new Date(instant.getTime());
    }

    if (typeof instant === 'string') {
        const trimmed = instant.trim();
        if (!trimmed) {
            throw new AppError(errorMessage, 400);
        }
        return parseStrictIsoTimestamp(trimmed, errorMessage);
    }

    throw new AppError(errorMessage, 400);
}

function formatDateToWib(instant) {
    const date = parseInstant(instant);
    const shifted = new Date(date.getTime() + WIB_OFFSET_MS);
    const year = shifted.getUTCFullYear();
    const month = String(shifted.getUTCMonth() + 1).padStart(2, '0');
    const day = String(shifted.getUTCDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

function getTodayWib(now = new Date()) {
    return formatDateToWib(now);
}

function isFutureWibDate(dateStr, now = new Date()) {
    if (!isValidDateString(dateStr)) {
        throw new AppError('Format tanggal harus YYYY-MM-DD yang valid.', 400);
    }
    return dateStr > getTodayWib(now);
}

function assertNotFutureWibDate(dateStr, now = new Date(), fieldLabel = 'Tanggal bisnis') {
    if (isFutureWibDate(dateStr, now)) {
        throw new AppError(`${fieldLabel} tidak boleh melebihi hari ini (WIB).`, 400);
    }
}

function getWibDayStart(dateStr) {
    if (!isValidDateString(dateStr)) {
        throw new AppError('Format tanggal harus YYYY-MM-DD yang valid.', 400);
    }
    return new Date(`${dateStr}T00:00:00.000${WIB_OFFSET}`);
}

function getNextWibMidnight(dateStr) {
    const start = getWibDayStart(dateStr);
    return new Date(start.getTime() + DAY_MS);
}

function parseRangeBoundary(value, { isEnd }) {
    if (value instanceof Date) {
        if (Number.isNaN(value.getTime())) {
            throw new AppError('Format waktu rentang event tidak valid.', 400);
        }
        return new Date(value.getTime());
    }

    if (typeof value === 'string') {
        const trimmed = value.trim();
        if (DATE_STRING_REGEX.test(trimmed)) {
            if (!isValidDateString(trimmed)) {
                throw new AppError('Format tanggal harus YYYY-MM-DD yang valid.', 400);
            }
            return isEnd ? getNextWibMidnight(trimmed) : getWibDayStart(trimmed);
        }

        return parseStrictIsoTimestamp(
            trimmed,
            'Format waktu rentang event tidak valid (gunakan YYYY-MM-DD atau ISO timestamp kalender valid dengan zona waktu).'
        );
    }

    throw new AppError(
        'Format waktu rentang event tidak valid (gunakan YYYY-MM-DD atau ISO timestamp kalender valid dengan zona waktu).',
        400
    );
}

function buildHalfOpenEventRange({ startsAt, endsAt }) {
    const startDate = parseRangeBoundary(startsAt, { isEnd: false });
    const endDate = parseRangeBoundary(endsAt, { isEnd: true });

    if (endDate.getTime() <= startDate.getTime()) {
        throw new AppError('Waktu selesai event harus lebih besar dari waktu mulai.', 400);
    }

    return {
        startsAt: startDate,
        endsAt: endDate,
    };
}

function isInstantInHalfOpenRange(instant, startsAt, endsAt) {
    const t = parseInstant(instant).getTime();
    const start = parseInstant(startsAt, 'Batas awal rentang tidak valid.').getTime();
    const end = parseInstant(endsAt, 'Batas akhir rentang tidak valid.').getTime();
    return t >= start && t < end;
}

module.exports = {
    WIB_OFFSET,
    WIB_OFFSET_MS,
    isValidDateString,
    parseInstant,
    normalizeInstantForSql,
    getTodayWib,
    formatDateToWib,
    isFutureWibDate,
    assertNotFutureWibDate,
    getWibDayStart,
    getNextWibMidnight,
    buildHalfOpenEventRange,
    isInstantInHalfOpenRange,
};
