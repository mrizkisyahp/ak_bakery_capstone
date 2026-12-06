const Joi = require('joi');

const NO_NUL_BYTE_REGEX = /^[^\u0000]+$/;
const USERNAME_REGEX = /^[A-Za-z0-9._-]+$/;
const PHONE_REGEX = /^[0-9+\-() ]+$/;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ROLES = ['SUPERADMIN', 'ADMIN', 'SPG'];

const fullNameField = Joi.string().trim().min(1).max(150).pattern(NO_NUL_BYTE_REGEX).messages({
    'string.base': 'Nama lengkap wajib berupa teks.',
    'string.empty': 'Nama lengkap wajib diisi.',
    'string.min': 'Nama lengkap wajib diisi.',
    'string.max': 'Nama lengkap maksimal 150 karakter.',
    'string.pattern.base': 'Nama lengkap mengandung karakter yang tidak diizinkan.',
    'any.required': 'Nama lengkap wajib diisi.',
});

const usernameField = Joi.string().min(3).max(50).pattern(USERNAME_REGEX).messages({
    'string.base': 'Username wajib berupa teks.',
    'string.empty': 'Username wajib diisi.',
    'string.min': 'Username minimal 3 karakter.',
    'string.max': 'Username maksimal 50 karakter.',
    'string.pattern.base': 'Username hanya boleh berisi huruf, angka, titik, garis bawah, atau tanda hubung (tanpa @ atau spasi).',
    'any.required': 'Username wajib diisi.',
});

const emailField = Joi.string()
    .trim()
    .lowercase()
    .email({ tlds: { allow: false } })
    .max(254)
    .pattern(NO_NUL_BYTE_REGEX)
    .messages({
        'string.base': 'Email wajib berupa teks.',
        'string.empty': 'Email wajib diisi.',
        'string.email': 'Format email tidak valid.',
        'string.max': 'Email maksimal 254 karakter.',
        'string.pattern.base': 'Email mengandung karakter yang tidak diizinkan.',
        'any.required': 'Email wajib diisi.',
    });

const phoneField = Joi.string().trim().min(6).max(30).pattern(PHONE_REGEX).pattern(NO_NUL_BYTE_REGEX).messages({
    'string.base': 'Nomor telepon wajib berupa teks.',
    'string.empty': 'Nomor telepon wajib diisi.',
    'string.min': 'Nomor telepon minimal 6 karakter.',
    'string.max': 'Nomor telepon maksimal 30 karakter.',
    'string.pattern.base': 'Format nomor telepon tidak valid.',
    'any.required': 'Nomor telepon wajib diisi.',
});

const addressField = Joi.string().trim().min(1).max(500).pattern(NO_NUL_BYTE_REGEX).messages({
    'string.base': 'Alamat wajib berupa teks.',
    'string.empty': 'Alamat wajib diisi.',
    'string.min': 'Alamat wajib diisi.',
    'string.max': 'Alamat maksimal 500 karakter.',
    'string.pattern.base': 'Alamat mengandung karakter yang tidak diizinkan.',
    'any.required': 'Alamat wajib diisi.',
});

const roleField = Joi.string().valid(...ROLES).messages({
    'string.base': 'Role wajib berupa teks.',
    'any.only': 'Role harus salah satu dari SUPERADMIN, ADMIN, atau SPG.',
    'any.required': 'Role wajib diisi.',
});

const createUserSchema = Joi.object({
    full_name: fullNameField.required(),
    username: usernameField.required(),
    email: emailField.required(),
    phone_number: phoneField.required(),
    address: addressField.required(),
    role: roleField.required(),
    temporary_password: Joi.string()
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
            'string.base': 'Password sementara wajib berupa teks.',
            'string.empty': 'Password sementara wajib diisi.',
            'string.min': 'Password sementara minimal 8 karakter.',
            'string.max': 'Password sementara maksimal 128 karakter.',
            'string.pattern.base': 'Password sementara mengandung karakter yang tidak diizinkan.',
            'password.whitespaceOnly': 'Password sementara tidak boleh hanya berisi spasi.',
            'any.required': 'Password sementara wajib diisi.',
        }),
}).unknown(false).required();

const updateUserByOwnerSchema = Joi.object({
    full_name: fullNameField.optional(),
    username: usernameField.optional(),
    email: emailField.optional(),
    phone_number: phoneField.optional(),
    address: addressField.optional(),
    role: roleField.optional(),
    is_active: Joi.boolean().strict().optional().messages({
        'boolean.base': 'Status is_active wajib berupa boolean (true/false).',
    }),
    version: Joi.number().integer().min(1).strict().optional().messages({
        'number.base': 'Version wajib berupa angka bulat.',
        'number.integer': 'Version wajib berupa angka bulat.',
        'number.min': 'Version minimal 1.',
    }),
})
    .or('full_name', 'username', 'email', 'phone_number', 'address', 'role', 'is_active')
    .unknown(false)
    .required()
    .messages({
        'object.missing': 'Minimal satu field profil, role, atau status akun wajib diisi.',
    });

const updateSelfProfileSchema = Joi.object({
    full_name: fullNameField.optional(),
    email: emailField.optional(),
    phone_number: phoneField.optional(),
    address: addressField.optional(),
    version: Joi.number().integer().min(1).strict().optional().messages({
        'number.base': 'Version wajib berupa angka bulat.',
        'number.integer': 'Version wajib berupa angka bulat.',
        'number.min': 'Version minimal 1.',
    }),
})
    .or('full_name', 'email', 'phone_number', 'address')
    .unknown(false)
    .required()
    .messages({
        'object.missing': 'Minimal satu field profil (full_name, email, phone_number, atau address) wajib diisi.',
    });

const listUsersQuerySchema = Joi.object({
    page: Joi.number().integer().min(1).default(1).messages({
        'number.base': 'Parameter page wajib berupa angka bulat >= 1.',
        'number.integer': 'Parameter page wajib berupa angka bulat >= 1.',
        'number.min': 'Parameter page minimal 1.',
    }),
    limit: Joi.number().integer().min(1).max(100).default(20).messages({
        'number.base': 'Parameter limit wajib berupa angka bulat 1-100.',
        'number.integer': 'Parameter limit wajib berupa angka bulat 1-100.',
        'number.min': 'Parameter limit minimal 1.',
        'number.max': 'Parameter limit maksimal 100.',
    }),
    role: roleField.optional(),
    is_active: Joi.string().valid('true', 'false').optional().messages({
        'any.only': 'Parameter is_active harus bernilai "true" atau "false".',
    }),
    search: Joi.string().trim().max(100).pattern(NO_NUL_BYTE_REGEX).allow('').optional().messages({
        'string.max': 'Parameter search maksimal 100 karakter.',
        'string.pattern.base': 'Parameter search mengandung karakter yang tidak diizinkan.',
    }),
}).unknown(false);

const uuidParamSchema = Joi.string().pattern(UUID_REGEX).lowercase().required().messages({
    'string.base': 'ID pengguna tidak valid.',
    'string.pattern.base': 'Format ID pengguna harus berupa UUID yang valid.',
    'any.required': 'ID pengguna wajib diisi.',
});

module.exports = {
    createUserSchema,
    updateUserByOwnerSchema,
    updateSelfProfileSchema,
    listUsersQuerySchema,
    uuidParamSchema,
};
