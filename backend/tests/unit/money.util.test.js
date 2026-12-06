const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
    MAX_TOTAL_MONEY_INTEGER_DIGITS,
    parseNonNegativeMoney,
    moneyToCents,
    centsToMoney,
} = require('../../src/utils/money.util');

describe('money.util', () => {
    it('mengonversi angka dan string desimal valid menjadi string 2 desimal kanonis', () => {
        assert.equal(parseNonNegativeMoney(0, 'Harga'), '0.00');
        assert.equal(parseNonNegativeMoney('0', 'Harga'), '0.00');
        assert.equal(parseNonNegativeMoney('0.00', 'Harga'), '0.00');
        assert.equal(parseNonNegativeMoney(15000, 'Harga'), '15000.00');
        assert.equal(parseNonNegativeMoney(15000.5, 'Harga'), '15000.50');
        assert.equal(parseNonNegativeMoney('15000.5', 'Harga'), '15000.50');
        assert.equal(parseNonNegativeMoney('00010.50', 'Harga'), '10.50');
        assert.equal(parseNonNegativeMoney(' 2500.25 ', 'Harga'), '2500.25');
        assert.equal(parseNonNegativeMoney('9999999999999.99', 'Harga'), '9999999999999.99');
    });

    it('menolak nilai negatif, presisi >2 desimal, overflow NUMERIC(15,2), scientific notation, dan tipe non-nominal', () => {
        const invalidValues = [
            null,
            undefined,
            true,
            false,
            {},
            [],
            '',
            '   ',
            -1,
            -0,
            '-0.01',
            100.123,
            '100.123',
            '100.',
            '.50',
            '+100',
            '1e5',
            1e21,
            1e-7,
            Number.NaN,
            Number.POSITIVE_INFINITY,
            '10000000000000',
            '10000000000000.00',
            '15,000',
            'abc',
        ];

        for (const value of invalidValues) {
            assert.throws(
                () => parseNonNegativeMoney(value, 'Harga'),
                (err) => err && err.statusCode === 400
            );
        }
    });

    it('moneyToCents dan centsToMoney menghitung aritmetika desimal eksak berbasis BigInt', () => {
        assert.equal(moneyToCents(0, 'Harga'), 0n);
        assert.equal(moneyToCents('0.05', 'Harga'), 5n);
        assert.equal(moneyToCents('15000.5', 'Harga'), 1500050n);
        assert.equal(moneyToCents('9999999999999.99', 'Harga'), 999999999999999n);

        assert.equal(centsToMoney(0n), '0.00');
        assert.equal(centsToMoney(5n), '0.05');
        assert.equal(centsToMoney(1500050n), '15000.50');
        assert.equal(centsToMoney(100005n + 500010n), '6000.15');

        for (const invalidCents of [-1n, 100, '100', null]) {
            assert.throws(
                () => centsToMoney(invalidCents),
                (err) => err && err.statusCode === 400
            );
        }

        // Batas NUMERIC(18, 2) (16 digit integer) untuk total penjualan/HPP
        assert.equal(
            parseNonNegativeMoney('10000000000000.00', 'Total penjualan', {
                maxIntegerDigits: MAX_TOTAL_MONEY_INTEGER_DIGITS,
            }),
            '10000000000000.00'
        );
        assert.equal(
            moneyToCents('9999999999999999.99', 'Total penjualan', {
                maxIntegerDigits: MAX_TOTAL_MONEY_INTEGER_DIGITS,
            }),
            999999999999999999n
        );
        assert.throws(
            () =>
                moneyToCents('10000000000000000.00', 'Total penjualan', {
                    maxIntegerDigits: MAX_TOTAL_MONEY_INTEGER_DIGITS,
                }),
            (err) => err && err.statusCode === 400
        );
    });
});
