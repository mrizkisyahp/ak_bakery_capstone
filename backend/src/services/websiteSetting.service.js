const { createHash } = require('node:crypto');
const defaultDb = require('../config/db');
const AppError = require('../utils/appError');
const { verifyActorInTx } = require('../utils/actorTx.util');
const {
    ALLOWED_WEBSITE_SETTING_KEYS,
    validateWebsiteSettingKey,
    validateWebsiteSettingPayload,
} = require('../validators/websiteSetting.validator');

function deriveWebsiteSettingAuditEntityId(key) {
    const validatedKey = validateWebsiteSettingKey(key);
    const digest = createHash('sha256')
        .update(`ak_bakery:website_settings:${validatedKey}`, 'utf8')
        .digest();
    const bytes = Buffer.from(digest.subarray(0, 16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = bytes.toString('hex');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function deepCanonicalEqual(a, b) {
    if (Object.is(a, b)) return true;
    if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') {
        return false;
    }
    const aIsArray = Array.isArray(a);
    const bIsArray = Array.isArray(b);
    if (aIsArray !== bIsArray) return false;
    if (aIsArray) {
        if (a.length !== b.length) return false;
        for (let i = 0; i < a.length; i += 1) {
            if (!deepCanonicalEqual(a[i], b[i])) return false;
        }
        return true;
    }
    const keysA = Object.keys(a).sort();
    const keysB = Object.keys(b).sort();
    if (keysA.length !== keysB.length) return false;
    for (let i = 0; i < keysA.length; i += 1) {
        if (keysA[i] !== keysB[i]) return false;
        if (!deepCanonicalEqual(a[keysA[i]], b[keysB[i]])) return false;
    }
    return true;
}

function toIsoStringOrNull(value) {
    if (value === null || value === undefined) return null;
    if (value instanceof Date) {
        return Number.isNaN(value.getTime()) ? null : value.toISOString();
    }
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toISOString();
}

function formatAdminWebsiteSettingRow(row) {
    if (!row) return null;
    return {
        key: row.key,
        value: row.value,
        version: Number(row.version),
        updated_by: row.updated_by,
        updated_by_name: row.updated_by_name || null,
        updated_at: toIsoStringOrNull(row.updated_at),
    };
}

function filterPublicWebsiteSettingValue(key, value) {
    if (key !== 'hero_slides' || !value || !Array.isArray(value.slides)) {
        return value;
    }

    const publishedSlides = value.slides
        .map((slide, index) => ({ slide, index }))
        .filter(({ slide }) => slide && typeof slide === 'object' && slide.is_published !== false)
        .sort((a, b) => {
            const orderA =
                typeof a.slide.sort_order === 'number' && Number.isFinite(a.slide.sort_order)
                    ? a.slide.sort_order
                    : Number.MAX_SAFE_INTEGER;
            const orderB =
                typeof b.slide.sort_order === 'number' && Number.isFinite(b.slide.sort_order)
                    ? b.slide.sort_order
                    : Number.MAX_SAFE_INTEGER;
            if (orderA !== orderB) return orderA - orderB;
            return a.index - b.index;
        })
        .map(({ slide }) => ({ ...slide }));

    return {
        ...value,
        slides: publishedSlides,
    };
}

function formatPublicWebsiteSettingRow(row) {
    if (!row) return null;
    return {
        key: row.key,
        value: filterPublicWebsiteSettingValue(row.key, row.value),
        updated_at: toIsoStringOrNull(row.updated_at),
    };
}

function sortRowsByAllowedKeys(rows) {
    const orderMap = new Map(ALLOWED_WEBSITE_SETTING_KEYS.map((key, idx) => [key, idx]));
    return [...rows].sort((a, b) => {
        const idxA = orderMap.has(a.key) ? orderMap.get(a.key) : Number.MAX_SAFE_INTEGER;
        const idxB = orderMap.has(b.key) ? orderMap.get(b.key) : Number.MAX_SAFE_INTEGER;
        return idxA - idxB;
    });
}

function createWebsiteSettingService({ db = defaultDb, auditService } = {}) {
    if (!auditService || typeof auditService.recordAuditLog !== 'function') {
        throw new Error('createWebsiteSettingService membutuhkan auditService.');
    }

    async function listPublicSettings() {
        const { rows } = await db.query(
            `SELECT key, value, updated_at
             FROM public.website_settings
             WHERE key = ANY($1::text[])`,
            [ALLOWED_WEBSITE_SETTING_KEYS]
        );

        return {
            settings: sortRowsByAllowedKeys(rows).map(formatPublicWebsiteSettingRow),
        };
    }

    async function getPublicSettingByKey(rawKey) {
        const key = validateWebsiteSettingKey(rawKey);
        const { rows } = await db.query(
            `SELECT key, value, updated_at
             FROM public.website_settings
             WHERE key = $1`,
            [key]
        );

        if (!rows[0]) {
            throw new AppError(`Pengaturan website "${key}" belum dikonfigurasi.`, 404);
        }

        return formatPublicWebsiteSettingRow(rows[0]);
    }

    async function listSettings() {
        const { rows } = await db.query(
            `SELECT ws.key, ws.value, ws.version, ws.updated_by, u.full_name AS updated_by_name, ws.updated_at
             FROM public.website_settings ws
             LEFT JOIN public.users u ON u.id = ws.updated_by
             WHERE ws.key = ANY($1::text[])`,
            [ALLOWED_WEBSITE_SETTING_KEYS]
        );

        return {
            settings: sortRowsByAllowedKeys(rows).map(formatAdminWebsiteSettingRow),
            available_keys: [...ALLOWED_WEBSITE_SETTING_KEYS],
        };
    }

    async function getSettingByKey(rawKey) {
        const key = validateWebsiteSettingKey(rawKey);
        const { rows } = await db.query(
            `SELECT ws.key, ws.value, ws.version, ws.updated_by, u.full_name AS updated_by_name, ws.updated_at
             FROM public.website_settings ws
             LEFT JOIN public.users u ON u.id = ws.updated_by
             WHERE ws.key = $1`,
            [key]
        );

        if (!rows[0]) {
            throw new AppError(`Pengaturan website "${key}" belum dikonfigurasi.`, 404);
        }

        return formatAdminWebsiteSettingRow(rows[0]);
    }

    async function upsertSetting({ actorId, actorSessionId, rawKey, body }) {
        const key = validateWebsiteSettingKey(rawKey);
        const validatedPayload = validateWebsiteSettingPayload(key, body);
        const expectedVersion = validatedPayload.version;
        const normalizedValue = validatedPayload.value;
        const auditEntityId = deriveWebsiteSettingAuditEntityId(key);

        const targetPool = db.pool || db;
        let client = null;
        let inTransaction = false;
        let rollbackError;

        try {
            client = await targetPool.connect();
            await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
            inTransaction = true;
            await client.query("SET LOCAL lock_timeout = '5s'");

            const actor = await verifyActorInTx(client, {
                actorId,
                actorSessionId,
                allowedRoles: ['SUPERADMIN', 'ADMIN'],
            });

            const { rows: existingRows } = await client.query(
                `SELECT ws.key, ws.value, ws.version, ws.updated_by, ws.updated_at
                 FROM public.website_settings ws
                 WHERE ws.key = $1
                 FOR UPDATE`,
                [key]
            );
            const existing = existingRows[0];

            if (!existing) {
                if (expectedVersion !== undefined) {
                    throw new AppError(
                        'Versi pengaturan website tidak cocok karena pengaturan belum pernah dibuat.',
                        409,
                        'STALE_VERSION'
                    );
                }

                let inserted;
                try {
                    const { rows: insertedRows } = await client.query(
                        `INSERT INTO public.website_settings (
                            key,
                            value,
                            updated_by,
                            updated_at,
                            version
                         )
                         VALUES ($1, $2::jsonb, $3, clock_timestamp(), 1)
                         RETURNING key, value, version, updated_by, updated_at`,
                        [key, JSON.stringify(normalizedValue), actor.id]
                    );
                    inserted = insertedRows[0];
                } catch (insertError) {
                    if (insertError && insertError.code === '23505') {
                        throw new AppError(
                            'Pengaturan website sudah dibuat oleh permintaan lain. Muat ulang data terbaru.',
                            409
                        );
                    }
                    throw insertError;
                }

                await auditService.recordAuditLog(client, {
                    actorId: actor.id,
                    action: 'WEBSITE_SETTING_CREATED',
                    entityType: 'WEBSITE_SETTING',
                    entityId: auditEntityId,
                    beforeData: null,
                    afterData: {
                        key,
                        version: Number(inserted.version),
                        value: inserted.value,
                    },
                });

                await client.query('COMMIT');
                inTransaction = false;
                return {
                    created: true,
                    setting: formatAdminWebsiteSettingRow({
                        ...inserted,
                        updated_by_name: actor.full_name ?? null,
                    }),
                };
            }

            if (expectedVersion === undefined) {
                throw new AppError(
                    'Version wajib diisi saat memperbarui pengaturan website yang sudah ada.',
                    409,
                    'STALE_VERSION'
                );
            }

            if (Number(existing.version) !== expectedVersion) {
                throw new AppError(
                    'Versi pengaturan website sudah berubah. Muat ulang data terbaru sebelum menyimpan.',
                    409,
                    'STALE_VERSION'
                );
            }

            if (deepCanonicalEqual(existing.value, normalizedValue)) {
                throw new AppError(
                    'Tidak ada perubahan nilai pengaturan website yang dikirim.',
                    400
                );
            }

            const { rows: updatedRows } = await client.query(
                `UPDATE public.website_settings
                 SET value = $2::jsonb,
                     updated_by = $3,
                     updated_at = clock_timestamp(),
                     version = version + 1
                 WHERE key = $1
                 RETURNING key, value, version, updated_by, updated_at`,
                [key, JSON.stringify(normalizedValue), actor.id]
            );
            const updated = updatedRows[0];

            await auditService.recordAuditLog(client, {
                actorId: actor.id,
                action: 'WEBSITE_SETTING_UPDATED',
                entityType: 'WEBSITE_SETTING',
                entityId: auditEntityId,
                beforeData: {
                    key,
                    version: Number(existing.version),
                    value: existing.value,
                },
                afterData: {
                    key,
                    version: Number(updated.version),
                    value: updated.value,
                },
            });

            await client.query('COMMIT');
            inTransaction = false;
            return {
                created: false,
                setting: formatAdminWebsiteSettingRow({
                    ...updated,
                    updated_by_name: actor.full_name ?? null,
                }),
            };
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw error;
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }
    }

    return {
        listPublicSettings,
        getPublicSettingByKey,
        listSettings,
        getSettingByKey,
        upsertSetting,
    };
}

module.exports = {
    deriveWebsiteSettingAuditEntityId,
    deepCanonicalEqual,
    filterPublicWebsiteSettingValue,
    formatAdminWebsiteSettingRow,
    formatPublicWebsiteSettingRow,
    createWebsiteSettingService,
};
