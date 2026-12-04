const Joi = require('joi');

const NO_NUL_BYTE_REGEX = /^[^\u0000]+$/;

const loginSchema = Joi.object({
    identifier: Joi.string().trim().min(1).max(254).pattern(NO_NUL_BYTE_REGEX).required().messages({
        'string.base': 'Identifier wajib berupa teks.',
        'string.empty': 'Username atau email wajib diisi.',
        'string.max': 'Identifier maksimal 254 karakter.',
        'string.pattern.base': 'Identifier mengandung karakter yang tidak diizinkan.',
        'any.required': 'Username atau email wajib diisi.',
    }),
    password: Joi.string().min(1).max(128).pattern(NO_NUL_BYTE_REGEX).required().messages({
        'string.base': 'Password wajib berupa teks.',
        'string.empty': 'Password wajib diisi.',
        'string.max': 'Password maksimal 128 karakter.',
        'string.pattern.base': 'Password mengandung karakter yang tidak diizinkan.',
        'any.required': 'Password wajib diisi.',
    }),
}).unknown(false).required();

module.exports = { loginSchema };

