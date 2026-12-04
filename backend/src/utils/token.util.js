const { randomBytes, createHash } = require('node:crypto');

function generateToken() {
    return randomBytes(32).toString('hex');
}

function hashToken(token) {
    if (typeof token !== 'string' || token.length !== 64 || /[^0-9a-f]/.test(token)) {
        throw new TypeError('Format token tidak valid.');
    }

    return createHash('sha256').update(token).digest('hex');
}

module.exports = {
    generateToken,
    hashToken,
};