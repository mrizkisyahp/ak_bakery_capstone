const Joi = require('joi');
const AppError = require('../utils/appError');

const NO_NUL_BYTE_REGEX = /^[^\u0000]+$/;
const NO_CTL_OR_NUL_REGEX = /^[^\u0000\r\n]+$/;
const WHATSAPP_NUMBER_REGEX = /^62[0-9]{8,14}$/;
const RELATIVE_CTA_PATH_REGEX = /^\/(?!\/)[A-Za-z0-9/_-]*$/;

const ALLOWED_WEBSITE_SETTING_KEYS = Object.freeze([
    'brand_profile',
    'whatsapp_order',
    'contact_info',
    'social_links',
    'announcement_banner',
    'hero_slides',
]);

const ALLOWED_WEBSITE_SETTING_KEY_SET = new Set(ALLOWED_WEBSITE_SETTING_KEYS);

const requiredTextField = (label, maxLen) =>
    Joi.string()
        .trim()
        .min(1)
        .max(maxLen)
        .pattern(NO_NUL_BYTE_REGEX)
        .messages({
            'string.base': `${label} wajib berupa teks.`,
            'string.empty': `${label} wajib diisi.`,
            'string.min': `${label} wajib diisi.`,
            'string.max': `${label} maksimal ${maxLen} karakter.`,
            'string.pattern.base': `${label} mengandung karakter yang tidak diizinkan.`,
            'any.required': `${label} wajib diisi.`,
        });

const nullableTextField = (label, maxLen) =>
    Joi.any()
        .custom((value, helpers) => {
            if (value === null) return null;
            if (typeof value !== 'string') {
                return helpers.error('nullableText.type');
            }
            const trimmed = value.trim();
            if (trimmed.length === 0) return null;
            if (trimmed.length > maxLen) {
                return helpers.error('nullableText.max');
            }
            if (!NO_NUL_BYTE_REGEX.test(trimmed)) {
                return helpers.error('nullableText.nul');
            }
            return trimmed;
        })
        .messages({
            'nullableText.type': `${label} wajib berupa teks atau null.`,
            'nullableText.max': `${label} maksimal ${maxLen} karakter.`,
            'nullableText.nul': `${label} mengandung karakter yang tidak diizinkan.`,
        });

const strictBoolField = (label) =>
    Joi.boolean()
        .strict()
        .messages({
            'boolean.base': `${label} wajib berupa boolean (true/false).`,
            'any.required': `${label} wajib diisi.`,
        });

function parseStrictHttpUrl(trimmed) {
    let parsed;
    try {
        parsed = new URL(trimmed);
    } catch {
        return null;
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return null;
    }
    if (parsed.username || parsed.password) {
        return null;
    }
    return trimmed;
}

const nullableStrictHttpUrlField = (label, maxLen = 2048) =>
    Joi.any()
        .custom((value, helpers) => {
            if (value === null) return null;
            if (typeof value !== 'string') {
                return helpers.error('httpUrl.type');
            }
            const trimmed = value.trim();
            if (trimmed.length === 0) return null;
            if (trimmed.length > maxLen) {
                return helpers.error('httpUrl.max');
            }
            if (!NO_CTL_OR_NUL_REGEX.test(trimmed)) {
                return helpers.error('httpUrl.ctl');
            }
            if (!parseStrictHttpUrl(trimmed)) {
                return helpers.error('httpUrl.invalid');
            }
            return trimmed;
        })
        .messages({
            'httpUrl.type': `${label} wajib berupa teks URL atau null.`,
            'httpUrl.max': `${label} maksimal ${maxLen} karakter.`,
            'httpUrl.ctl': `${label} mengandung karakter yang tidak diizinkan.`,
            'httpUrl.invalid': `${label} harus berupa URL http:// atau https:// yang valid tanpa kredensial.`,
        });

const requiredStrictHttpUrlField = (label, maxLen = 2048) =>
    Joi.any()
        .custom((value, helpers) => {
            if (typeof value !== 'string') {
                return helpers.error('reqHttpUrl.type');
            }
            const trimmed = value.trim();
            if (trimmed.length === 0) {
                return helpers.error('reqHttpUrl.empty');
            }
            if (trimmed.length > maxLen) {
                return helpers.error('reqHttpUrl.max');
            }
            if (!NO_CTL_OR_NUL_REGEX.test(trimmed)) {
                return helpers.error('reqHttpUrl.ctl');
            }
            if (!parseStrictHttpUrl(trimmed)) {
                return helpers.error('reqHttpUrl.invalid');
            }
            return trimmed;
        })
        .required()
        .messages({
            'any.required': `${label} wajib diisi.`,
            'reqHttpUrl.type': `${label} wajib berupa teks URL.`,
            'reqHttpUrl.empty': `${label} wajib diisi.`,
            'reqHttpUrl.max': `${label} maksimal ${maxLen} karakter.`,
            'reqHttpUrl.ctl': `${label} mengandung karakter yang tidak diizinkan.`,
            'reqHttpUrl.invalid': `${label} harus berupa URL http:// atau https:// yang valid tanpa kredensial.`,
        });

const nullableCtaUrlField = (label, maxLen = 2048) =>
    Joi.any()
        .custom((value, helpers) => {
            if (value === null) return null;
            if (typeof value !== 'string') {
                return helpers.error('ctaUrl.type');
            }
            const trimmed = value.trim();
            if (trimmed.length === 0) return null;
            if (trimmed.length > maxLen) {
                return helpers.error('ctaUrl.max');
            }
            if (!NO_CTL_OR_NUL_REGEX.test(trimmed)) {
                return helpers.error('ctaUrl.ctl');
            }
            if (RELATIVE_CTA_PATH_REGEX.test(trimmed)) {
                return trimmed;
            }
            if (!parseStrictHttpUrl(trimmed)) {
                return helpers.error('ctaUrl.invalid');
            }
            return trimmed;
        })
        .messages({
            'ctaUrl.type': `${label} wajib berupa teks URL atau null.`,
            'ctaUrl.max': `${label} maksimal ${maxLen} karakter.`,
            'ctaUrl.ctl': `${label} mengandung karakter yang tidak diizinkan.`,
            'ctaUrl.invalid': `${label} harus berupa URL http:// / https:// yang valid atau path relatif diawali "/".`,
        });

const emailValidationSchema = Joi.string()
    .trim()
    .lowercase()
    .email({ tlds: { allow: false } })
    .max(160);

const nullablePublicEmailField = (label, maxLen = 160) =>
    Joi.any()
        .custom((value, helpers) => {
            if (value === null) return null;
            if (typeof value !== 'string') {
                return helpers.error('publicEmail.type');
            }
            const trimmed = value.trim();
            if (trimmed.length === 0) return null;
            if (trimmed.length > maxLen) {
                return helpers.error('publicEmail.max');
            }
            if (!NO_CTL_OR_NUL_REGEX.test(trimmed)) {
                return helpers.error('publicEmail.ctl');
            }
            const { error, value: normalized } = emailValidationSchema.validate(trimmed);
            if (error) {
                return helpers.error('publicEmail.invalid');
            }
            return normalized;
        })
        .messages({
            'publicEmail.type': `${label} wajib berupa teks email atau null.`,
            'publicEmail.max': `${label} maksimal ${maxLen} karakter.`,
            'publicEmail.ctl': `${label} mengandung karakter yang tidak diizinkan.`,
            'publicEmail.invalid': `Format ${label} tidak valid.`,
        });

const brandProfileValueSchema = Joi.object({
    brand_name: requiredTextField('Nama brand', 120).required(),
    tagline: nullableTextField('Tagline', 200).optional().default(null),
    about_summary: nullableTextField('Ringkasan tentang toko', 2000).optional().default(null),
    logo_url: nullableStrictHttpUrlField('URL logo', 2048).optional().default(null),
    hero_title: nullableTextField('Judul hero', 160).optional().default(null),
    hero_subtitle: nullableTextField('Subjudul hero', 500).optional().default(null),
    hero_image_url: nullableStrictHttpUrlField('URL gambar hero', 2048).optional().default(null),
})
    .required()
    .unknown(false)
    .messages({
        'any.required': 'Nilai pengaturan brand_profile wajib berupa objek JSON.',
        'object.base': 'Nilai pengaturan brand_profile harus berupa objek JSON.',
        'object.unknown': 'Field "{#label}" tidak diizinkan pada brand_profile.',
    });

const whatsappOrderValueSchema = Joi.object({
    whatsapp_number: Joi.string()
        .trim()
        .pattern(WHATSAPP_NUMBER_REGEX)
        .required()
        .messages({
            'string.base': 'whatsapp_number wajib berupa teks angka.',
            'string.empty': 'whatsapp_number wajib diisi.',
            'string.pattern.base': 'whatsapp_number harus diawali "62" dengan 10-16 digit angka.',
            'any.required': 'whatsapp_number wajib diisi.',
        }),
    display_phone: nullableTextField('Nomor tampilan', 30).optional().default(null),
    default_message_template: requiredTextField('Template pesan default', 500).required(),
    is_enabled: strictBoolField('Status is_enabled').required(),
})
    .required()
    .unknown(false)
    .messages({
        'any.required': 'Nilai pengaturan whatsapp_order wajib berupa objek JSON.',
        'object.base': 'Nilai pengaturan whatsapp_order harus berupa objek JSON.',
        'object.unknown': 'Field "{#label}" tidak diizinkan pada whatsapp_order.',
    });

const openingHourItemSchema = Joi.object({
    day: requiredTextField('Hari operasional', 40).required(),
    hours: requiredTextField('Jam operasional', 80).required(),
})
    .required()
    .unknown(false)
    .messages({
        'object.base': 'Setiap item opening_hours harus berupa objek JSON.',
        'object.unknown': 'Field "{#label}" tidak diizinkan pada opening_hours.',
    });

const contactInfoValueSchema = Joi.object({
    address: requiredTextField('Alamat', 500).required(),
    city: nullableTextField('Kota', 100).optional().default(null),
    google_maps_url: nullableStrictHttpUrlField('URL Google Maps', 2048).optional().default(null),
    public_email: nullablePublicEmailField('Email publik', 160).optional().default(null),
    opening_hours: Joi.array()
        .items(openingHourItemSchema)
        .min(0)
        .max(14)
        .required()
        .messages({
            'array.base': 'opening_hours wajib berupa array.',
            'array.max': 'opening_hours maksimal 14 entri.',
            'any.required': 'opening_hours wajib diisi.',
        }),
})
    .required()
    .unknown(false)
    .messages({
        'any.required': 'Nilai pengaturan contact_info wajib berupa objek JSON.',
        'object.base': 'Nilai pengaturan contact_info harus berupa objek JSON.',
        'object.unknown': 'Field "{#label}" tidak diizinkan pada contact_info.',
    });

const socialLinksValueSchema = Joi.object({
    instagram_url: nullableStrictHttpUrlField('URL Instagram', 2048).optional().default(null),
    tiktok_url: nullableStrictHttpUrlField('URL TikTok', 2048).optional().default(null),
    facebook_url: nullableStrictHttpUrlField('URL Facebook', 2048).optional().default(null),
})
    .required()
    .unknown(false)
    .messages({
        'any.required': 'Nilai pengaturan social_links wajib berupa objek JSON.',
        'object.base': 'Nilai pengaturan social_links harus berupa objek JSON.',
        'object.unknown': 'Field "{#label}" tidak diizinkan pada social_links.',
    });

const announcementBannerValueSchema = Joi.object({
    is_active: strictBoolField('Status is_active').required(),
    text: nullableTextField('Teks pengumuman', 300).optional().default(null),
    cta_label: nullableTextField('Label CTA', 60).optional().default(null),
    cta_url: nullableCtaUrlField('URL CTA', 2048).optional().default(null),
})
    .required()
    .unknown(false)
    .custom((value, helpers) => {
        if (value.is_active === true && !value.text) {
            return helpers.error('banner.textRequiredWhenActive');
        }
        return value;
    })
    .messages({
        'any.required': 'Nilai pengaturan announcement_banner wajib berupa objek JSON.',
        'object.base': 'Nilai pengaturan announcement_banner harus berupa objek JSON.',
        'object.unknown': 'Field "{#label}" tidak diizinkan pada announcement_banner.',
        'banner.textRequiredWhenActive':
            'Teks pengumuman wajib diisi saat announcement_banner dalam keadaan aktif.',
    });

const heroSlideItemSchema = Joi.object({
    id: Joi.string()
        .trim()
        .min(1)
        .max(64)
        .pattern(/^[A-Za-z0-9_-]+$/)
        .required()
        .messages({
            'any.required': 'ID slide hero wajib diisi.',
            'string.base': 'ID slide hero wajib berupa teks.',
            'string.empty': 'ID slide hero wajib diisi.',
            'string.min': 'ID slide hero wajib diisi.',
            'string.max': 'ID slide hero maksimal 64 karakter.',
            'string.pattern.base': 'ID slide hero hanya boleh berisi huruf, angka, "-" atau "_".',
        }),
    title: nullableTextField('Judul slide hero', 160).optional().default(null),
    image_url: requiredStrictHttpUrlField('URL gambar slide hero', 2048),
    alt: requiredTextField('Teks alternatif slide hero', 200).required(),
    sort_order: Joi.number()
        .integer()
        .min(1)
        .max(1000)
        .strict()
        .optional()
        .messages({
            'number.base': 'Urutan slide hero wajib berupa angka bulat.',
            'number.integer': 'Urutan slide hero wajib berupa angka bulat.',
            'number.min': 'Urutan slide hero minimal 1.',
            'number.max': 'Urutan slide hero maksimal 1000.',
        }),
    is_published: strictBoolField('Status is_published slide hero').optional().default(true),
})
    .unknown(false)
    .messages({
        'object.base': 'Setiap item slides wajib berupa objek JSON.',
        'object.unknown': 'Field "{#label}" tidak diizinkan pada item slide hero.',
    });

const heroSlidesValueSchema = Joi.object({
    slides: Joi.array()
        .items(heroSlideItemSchema)
        .min(0)
        .max(10)
        .unique('id')
        .required()
        .messages({
            'any.required': 'Daftar slides wajib diisi.',
            'array.base': 'Field slides wajib berupa array.',
            'array.max': 'Field slides maksimal 10 item.',
            'array.unique': 'ID setiap slide hero harus unik.',
        }),
})
    .required()
    .unknown(false)
    .messages({
        'any.required': 'Nilai pengaturan hero_slides wajib berupa objek JSON.',
        'object.base': 'Nilai pengaturan hero_slides harus berupa objek JSON.',
        'object.unknown': 'Field "{#label}" tidak diizinkan pada hero_slides.',
    });

const WEBSITE_SETTING_VALUE_SCHEMAS = Object.freeze({
    brand_profile: brandProfileValueSchema,
    whatsapp_order: whatsappOrderValueSchema,
    contact_info: contactInfoValueSchema,
    social_links: socialLinksValueSchema,
    announcement_banner: announcementBannerValueSchema,
    hero_slides: heroSlidesValueSchema,
});

const optionalPositiveVersionField = Joi.number()
    .integer()
    .min(1)
    .max(Number.MAX_SAFE_INTEGER)
    .strict()
    .optional()
    .messages({
        'number.base': 'Version wajib berupa angka bulat.',
        'number.integer': 'Version wajib berupa angka bulat.',
        'number.min': 'Version minimal 1.',
        'number.max': 'Nilai version melebihi batas maksimum.',
    });

const emptyQuerySchema = Joi.object({}).unknown(false).messages({
    'object.unknown': 'Parameter query "{#label}" tidak diizinkan.',
});

function validateWebsiteSettingKey(rawKey) {
    if (typeof rawKey !== 'string' || !ALLOWED_WEBSITE_SETTING_KEY_SET.has(rawKey)) {
        throw new AppError(
            `Key pengaturan website tidak diizinkan. Gunakan salah satu dari: ${ALLOWED_WEBSITE_SETTING_KEYS.join(', ')}.`,
            400
        );
    }
    return rawKey;
}

function buildWebsiteSettingUpsertSchema(key) {
    const validatedKey = validateWebsiteSettingKey(key);
    const valueSchema = WEBSITE_SETTING_VALUE_SCHEMAS[validatedKey];
    return Joi.object({
        version: optionalPositiveVersionField,
        value: valueSchema.required(),
    })
        .required()
        .unknown(false)
        .messages({
            'any.required': 'Payload pengaturan website wajib berupa objek JSON.',
            'object.base': 'Payload pengaturan website harus berupa objek JSON.',
            'object.unknown': 'Field "{#label}" tidak diizinkan.',
        });
}

function validateWebsiteSettingPayload(key, payload) {
    const schema = buildWebsiteSettingUpsertSchema(key);
    const { error, value } = schema.validate(payload, {
        abortEarly: false,
        stripUnknown: false,
    });
    if (error) {
        error.isJoi = true;
        throw error;
    }
    return value;
}

module.exports = {
    ALLOWED_WEBSITE_SETTING_KEYS,
    WEBSITE_SETTING_VALUE_SCHEMAS,
    emptyQuerySchema,
    validateWebsiteSettingKey,
    buildWebsiteSettingUpsertSchema,
    validateWebsiteSettingPayload,
};
