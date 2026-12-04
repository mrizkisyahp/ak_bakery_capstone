const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { parseNonNegativeMoney } = require('../../src/utils/money.util');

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
});
