const AppError = require('./appError');

const MONEY_PATTERN = /^\d+(?:\.\d{1,2})?$/;
const MAX_MONEY_INTEGER_DIGITS = 13;
const MAX_TOTAL_MONEY_INTEGER_DIGITS = 16;
const MAX_AGGREGATE_MONEY_INTEGER_DIGITS = 24;

function parseNonNegativeMoney(
    value,
    fieldLabel = 'Nominal',
    { maxIntegerDigits = MAX_MONEY_INTEGER_DIGITS } = {}
) {
    if (!Number.isInteger(maxIntegerDigits) || maxIntegerDigits < 1) {
        throw new AppError('Konfigurasi batas digit nominal tidak valid.', 400);
    }

    if (value === null || value === undefined || typeof value === 'boolean' || typeof value === 'object') {
        throw new AppError(`${fieldLabel} wajib berupa angka atau teks desimal non-negatif.`, 400);
    }

    let raw;
    if (typeof value === 'number') {
        if (!Number.isFinite(value) || value < 0 || Object.is(value, -0)) {
            throw new AppError(`${fieldLabel} harus bernilai >= 0 dan berhingga.`, 400);
        }
        raw = String(value);
    } else if (typeof value === 'string') {
        raw = value.trim();
        if (!raw) {
            throw new AppError(`${fieldLabel} wajib diisi.`, 400);
        }
    } else {
        throw new AppError(`${fieldLabel} wajib berupa angka atau teks desimal non-negatif.`, 400);
    }

    if (!MONEY_PATTERN.test(raw)) {
        throw new AppError(
            `${fieldLabel} harus berupa nominal non-negatif dengan maksimal 2 angka di belakang koma.`,
            400
        );
    }

    const [rawInt, rawDec = ''] = raw.split('.');
    const intPart = rawInt.replace(/^0+(?=\d)/, '');

    if (intPart.length > maxIntegerDigits) {
        const maxDisplay = `${'9'.repeat(maxIntegerDigits)}.99`;
        throw new AppError(`${fieldLabel} melebihi batas maksimum ${maxDisplay}.`, 400);
    }

    const decPart = rawDec.padEnd(2, '0');
    return `${intPart}.${decPart}`;
}

function moneyToCents(value, fieldLabel = 'Nominal', options) {
    const normalized = parseNonNegativeMoney(value, fieldLabel, options);
    const [intPart, decPart] = normalized.split('.');
    return BigInt(intPart) * 100n + BigInt(decPart);
}

function centsToMoney(cents) {
    if (typeof cents !== 'bigint' || cents < 0n) {
        throw new AppError('Nilai moneter non-negatif tidak valid.', 400);
    }

    const intPart = cents / 100n;
    const decPart = (cents % 100n).toString().padStart(2, '0');
    return `${intPart}.${decPart}`;
}

function signedCentsToMoney(cents) {
    if (typeof cents !== 'bigint') {
        throw new AppError('Nilai moneter tidak valid.', 400);
    }
    if (cents < 0n) {
        const abs = -cents;
        const intPart = abs / 100n;
        const decPart = (abs % 100n).toString().padStart(2, '0');
        return `-${intPart}.${decPart}`;
    }
    return centsToMoney(cents);
}

module.exports = {
    MONEY_PATTERN,
    MAX_MONEY_INTEGER_DIGITS,
    MAX_TOTAL_MONEY_INTEGER_DIGITS,
    MAX_AGGREGATE_MONEY_INTEGER_DIGITS,
    parseNonNegativeMoney,
    moneyToCents,
    centsToMoney,
    signedCentsToMoney,
};
