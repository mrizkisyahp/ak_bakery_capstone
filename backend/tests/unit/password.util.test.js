const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { hashPassword, verifyPassword } = require('../../src/utils/password.util');

describe('password.util', () => {
    it('menghasilkan hash Argon2id yang unik dan lolos verifikasi', async () => {
        const hash1 = await hashPassword('Rahasia123!');
        const hash2 = await hashPassword('Rahasia123!');

        assert.match(hash1, /^\$argon2id\$/);
        assert.notEqual(hash1, 'Rahasia123!');
        assert.notEqual(hash1, hash2);

        assert.equal(await verifyPassword(hash1, 'Rahasia123!'), true);
        assert.equal(await verifyPassword(hash1, 'SalahPassword!'), false);
    });

    it('menolak input kosong atau bukan string', async () => {
        await assert.rejects(() => hashPassword(''), TypeError);
        await assert.rejects(() => hashPassword(null), TypeError);
        await assert.rejects(() => verifyPassword('', 'abc'), TypeError);
        await assert.rejects(() => verifyPassword('$argon2id$dummy', ''), TypeError);
    });
});