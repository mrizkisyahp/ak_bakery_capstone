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

module.exports = { loginSchema, changePasswordSchema };

