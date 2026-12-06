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

const changePasswordSchema = Joi.object({
    current_password: Joi.string().min(1).max(128).pattern(NO_NUL_BYTE_REGEX).required().messages({
        'string.base': 'Password saat ini wajib berupa teks.',
        'string.empty': 'Password saat ini wajib diisi.',
        'string.max': 'Password saat ini maksimal 128 karakter.',
        'string.pattern.base': 'Password saat ini mengandung karakter yang tidak diizinkan.',
        'any.required': 'Password saat ini wajib diisi.',
    }),
    new_password: Joi.string()
        .min(8)
        .max(128)
        .pattern(NO_NUL_BYTE_REGEX)
        .custom((value, helpers) => {
            if (value.trim().length === 0) {
                return helpers.error('password.whitespaceOnly');
            }
            const current = helpers.state.ancestors?.[0]?.current_password;
            if (
                typeof current === 'string' &&
                Buffer.from(value, 'utf8').equals(Buffer.from(current, 'utf8'))
            ) {
                return helpers.error('any.invalid');
            }
            return value;
        })
        .required()
        .messages({
            'string.base': 'Password baru wajib berupa teks.',
            'string.empty': 'Password baru wajib diisi.',
            'string.min': 'Password baru minimal 8 karakter.',
            'string.max': 'Password baru maksimal 128 karakter.',
            'string.pattern.base': 'Password baru mengandung karakter yang tidak diizinkan.',
            'password.whitespaceOnly': 'Password baru tidak boleh hanya berisi spasi.',
            'any.invalid': 'Password baru harus berbeda dari password saat ini.',
            'any.required': 'Password baru wajib diisi.',
        }),
}).unknown(false).required();

const forgotPasswordSchema = Joi.object({
    email: Joi.string()
        .trim()
        .lowercase()
        .email({ tlds: { allow: false } })
        .max(254)
        .pattern(NO_NUL_BYTE_REGEX)
        .required()
        .messages({
            'string.base': 'Email wajib berupa teks.',
            'string.empty': 'Email wajib diisi.',
            'string.email': 'Format email tidak valid.',
            'string.max': 'Email maksimal 254 karakter.',
            'string.pattern.base': 'Email mengandung karakter yang tidak diizinkan.',
            'any.required': 'Email wajib diisi.',
        }),
}).unknown(false).required();

const resetPasswordSchema = Joi.object({
    token: Joi.string().min(1).max(256).pattern(NO_NUL_BYTE_REGEX).required().messages({
        'string.base': 'Token reset password tidak valid.',
        'string.empty': 'Token reset password wajib diisi.',
        'string.max': 'Token reset password tidak valid.',
        'string.pattern.base': 'Token reset password mengandung karakter yang tidak diizinkan.',
        'any.required': 'Token reset password wajib diisi.',
    }),
    new_password: Joi.string()
        .min(8)
        .max(128)
        .pattern(NO_NUL_BYTE_REGEX)
        .custom((value, helpers) => {
            if (value.trim().length === 0) {
                return helpers.error('password.whitespaceOnly');
            }
            return value;
        })
        .required()
        .messages({
            'string.base': 'Password baru wajib berupa teks.',
            'string.empty': 'Password baru wajib diisi.',
            'string.min': 'Password baru minimal 8 karakter.',
            'string.max': 'Password baru maksimal 128 karakter.',
            'string.pattern.base': 'Password baru mengandung karakter yang tidak diizinkan.',
            'password.whitespaceOnly': 'Password baru tidak boleh hanya berisi spasi.',
            'any.required': 'Password baru wajib diisi.',
        }),
}).unknown(false).required();

module.exports = {
    loginSchema,
    changePasswordSchema,
    forgotPasswordSchema,
    resetPasswordSchema,
};

