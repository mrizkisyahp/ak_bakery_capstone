const argon2 = require('argon2');

async function hashPassword(password) {
    if (typeof password !== 'string' || password.length === 0) {
        throw new TypeError('Password harus berupa string yang tidak kosong.');
    }

    return argon2.hash(password, {
        type: argon2.argon2id,
    });
}

async function verifyPassword(hash, password) {
    if (typeof hash !== 'string' || hash.length === 0) {
        throw new TypeError('Hash harus berupa string yang tidak kosong');
    }

    if (typeof password !== 'string' || password.length === 0) {
        throw new TypeError('Password harus berupa string yang tidak kosong.');
    }

    return argon2.verify(hash, password);
}

module.exports = { hashPassword, verifyPassword };