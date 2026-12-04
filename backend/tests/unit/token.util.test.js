const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { generateToken, hashToken } = require('../../src/utils/token.util');

describe('token.util', () => {
    it('menghasilkan token 64 hex acak dan hash SHA-256 deterministik', () => {
        const token1 = generateToken();
        const token2 = generateToken();

        assert.match(token1, /^[0-9a-f]{64}$/);
        assert.notEqual(token1, token2);

        const hashedA = hashToken(token1);
        const hashedB = hashToken(token1);

        assert.match(hashedA, /^[0-9a-f]{64}$/);
        assert.equal(hashedA, hashedB);
        assert.notEqual(hashedA, token1);
    });

    it('menolak format token yang tidak valid', () => {
        assert.throws(() => hashToken('terlalu-pendek'), TypeError);
        assert.throws(() => hashToken('A'.repeat(64)), TypeError);
        assert.throws(() => hashToken(12345), TypeError);
    });
});