const { randomUUID } = require('node:crypto');
const defaultDb = require('../config/db');
const { createAuditService } = require('./audit.service');
const AppError = require('../utils/appError');
const { verifyActorInTx } = require('../utils/actorTx.util');
const { validateUploadedImageFile } = require('../utils/image.util');
const { ALLOWED_MEDIA_UPLOAD_FOLDERS } = require('../validators/media.validator');
const { normalizeUuid, isValidUuid } = require('../utils/query.util');

const MAX_IMAGES_PER_PARENT = 10;
const ALLOWED_MEDIA_UPLOAD_FOLDER_SET = new Set(ALLOWED_MEDIA_UPLOAD_FOLDERS);

const PARENT_CONFIG = Object.freeze({
    PRODUCT: Object.freeze({
        parentTable: 'public.products',
        imageTable: 'public.product_images',
        fkColumn: 'product_id',
        folderPrefix: 'products',
        entityLabel: 'Produk',
        auditPrefix: 'PRODUCT_IMAGE',
    }),
    SNACKBOX: Object.freeze({
        parentTable: 'public.snackboxes',
        imageTable: 'public.snackbox_images',
        fkColumn: 'snackbox_id',
        folderPrefix: 'snackboxes',
        entityLabel: 'Snackbox',
        auditPrefix: 'SNACKBOX_IMAGE',
    }),
});

function resolveParentConfig(parentType) {
    const config = PARENT_CONFIG[parentType];
    if (!config) {
        throw new Error(`Tipe parent media tidak dikenal: "${parentType}".`);
    }
    return config;
}

function formatImageRow(row, fkColumn) {
    return {
        id: row.id,
        [fkColumn]: row[fkColumn],
        url: row.url,
        position: Number(row.position),
        is_primary: row.is_primary,
        created_at: row.created_at,
    };
}

function mapPgMediaError(error) {
    if (!error) return error;

    if (error.code === '23505') {
        if (
            error.constraint === 'uq_product_images_product_position' ||
            error.constraint === 'uq_snackbox_images_snackbox_position'
        ) {
            return new AppError('Posisi gambar sudah digunakan pada item ini.', 409);
        }
        return new AppError('Terjadi konflik urutan atau gambar utama.', 409);
    }

    if (error.code === '23514') {
        return new AppError('Data gambar tidak memenuhi aturan validasi.', 400);
    }

    return error;
}

function createMediaService({
    db = defaultDb,
    auditService = createAuditService({ db }),
    mediaStorage,
} = {}) {
    if (!mediaStorage || typeof mediaStorage.uploadImage !== 'function') {
        throw new Error('mediaStorage dengan uploadImage dan deleteImage wajib tersedia.');
    }

    async function assertParentExists(queryable, cfg, parentId) {
        const { rows } = await queryable.query(
            `SELECT id FROM ${cfg.parentTable} WHERE id = $1`,
            [parentId]
        );
        if (!rows[0]) {
            throw new AppError(`${cfg.entityLabel} tidak ditemukan.`, 404);
        }
    }

    async function listImages({ actorRole, parentType, parentId } = {}) {
        if (actorRole !== 'SUPERADMIN' && actorRole !== 'ADMIN') {
            throw new AppError('Anda tidak memiliki izin untuk mengakses resource ini.', 403);
        }

        const cfg = resolveParentConfig(parentType);
        if (!isValidUuid(parentId)) {
            throw new AppError(
                `Format ID ${cfg.entityLabel.toLowerCase()} harus berupa UUID yang valid.`,
                400
            );
        }

        const normalizedParentId = normalizeUuid(parentId);
        await assertParentExists(db, cfg, normalizedParentId);

        const { rows } = await db.query(
            `SELECT id, ${cfg.fkColumn}, url, position, is_primary, created_at
             FROM ${cfg.imageTable}
             WHERE ${cfg.fkColumn} = $1
             ORDER BY is_primary DESC, position ASC, id ASC`,
            [normalizedParentId]
        );

        return {
            [cfg.fkColumn]: normalizedParentId,
            images: rows.map((row) => formatImageRow(row, cfg.fkColumn)),
        };
    }

    async function uploadImage({
        actorId,
        actorSessionId,
        parentType,
        parentId,
        file,
        options = {},
    } = {}) {
        const cfg = resolveParentConfig(parentType);
        if (!isValidUuid(parentId)) {
            throw new AppError(
                `Format ID ${cfg.entityLabel.toLowerCase()} harus berupa UUID yang valid.`,
                400
            );
        }

        const normalizedParentId = normalizeUuid(parentId);
        const validatedFile = validateUploadedImageFile(file);

        // Pre-check actor, parent existence, and image quota BEFORE external Cloudinary upload
        let preClient = null;
        try {
            preClient = await db.pool.connect();
            await preClient.query('BEGIN ISOLATION LEVEL READ COMMITTED');
            await verifyActorInTx(preClient, {
                actorId,
                actorSessionId,
                allowedRoles: ['SUPERADMIN', 'ADMIN'],
            });
            await assertParentExists(preClient, cfg, normalizedParentId);
            const { rows: [preCountRow] } = await preClient.query(
                `SELECT count(*)::int AS total FROM ${cfg.imageTable} WHERE ${cfg.fkColumn} = $1`,
                [normalizedParentId]
            );
            if (preCountRow && preCountRow.total >= MAX_IMAGES_PER_PARENT) {
                throw new AppError(
                    `Maksimal ${MAX_IMAGES_PER_PARENT} gambar per ${cfg.entityLabel.toLowerCase()}.`,
                    400
                );
            }
            await preClient.query('ROLLBACK');
        } catch (err) {
            if (preClient) {
                await preClient.query('ROLLBACK').catch(() => {});
            }
            throw err;
        } finally {
            if (preClient) {
                preClient.release();
            }
        }

        const uploaded = await mediaStorage.uploadImage({
            buffer: validatedFile.buffer,
            mimeType: validatedFile.mimeType,
            folderPrefix: `${cfg.folderPrefix}/${normalizedParentId}`,
        });

        let client = null;
        let inTransaction = false;
        let rollbackError;

        try {
            client = await db.pool.connect();
            await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
            inTransaction = true;

            const actor = await verifyActorInTx(client, {
                actorId,
                actorSessionId,
                allowedRoles: ['SUPERADMIN', 'ADMIN'],
            });

            const { rows: parentRows } = await client.query(
                `SELECT id FROM ${cfg.parentTable} WHERE id = $1 FOR UPDATE`,
                [normalizedParentId]
            );
            if (!parentRows[0]) {
                throw new AppError(`${cfg.entityLabel} tidak ditemukan.`, 404);
            }

            const { rows: [statsRow] } = await client.query(
                `SELECT
                    count(*)::int AS total,
                    COALESCE(max(position), -1)::int AS max_pos
                 FROM ${cfg.imageTable}
                 WHERE ${cfg.fkColumn} = $1`,
                [normalizedParentId]
            );

            const currentCount = statsRow ? statsRow.total : 0;
            if (currentCount >= MAX_IMAGES_PER_PARENT) {
                throw new AppError(
                    `Maksimal ${MAX_IMAGES_PER_PARENT} gambar per ${cfg.entityLabel.toLowerCase()}.`,
                    400
                );
            }

            const nextPosition =
                options && options.position !== undefined
                    ? options.position
                    : (statsRow ? statsRow.max_pos : -1) + 1;

            const isFirstImage = currentCount === 0;
            const effectiveIsPrimary = isFirstImage ? true : Boolean(options && options.is_primary === true);

            if (effectiveIsPrimary && !isFirstImage) {
                await client.query(
                    `UPDATE ${cfg.imageTable}
                     SET is_primary = false
                     WHERE ${cfg.fkColumn} = $1 AND is_primary = true`,
                    [normalizedParentId]
                );
            }

            const { rows: [inserted] } = await client.query(
                `INSERT INTO ${cfg.imageTable} (
                    ${cfg.fkColumn}, url, public_id, position, is_primary
                 )
                 VALUES ($1, $2, $3, $4, $5)
                 RETURNING id, ${cfg.fkColumn}, url, public_id, position, is_primary, created_at`,
                [
                    normalizedParentId,
                    uploaded.secure_url,
                    uploaded.public_id,
                    nextPosition,
                    effectiveIsPrimary,
                ]
            );

            await auditService.recordAuditLog(client, {
                actorId: actor.id,
                action: `${cfg.auditPrefix}_CREATED`,
                entityType: cfg.auditPrefix,
                entityId: inserted.id,
                beforeData: null,
                afterData: {
                    [cfg.fkColumn]: normalizedParentId,
                    position: Number(inserted.position),
                    is_primary: inserted.is_primary,
                    public_id: inserted.public_id,
                },
            });

            await client.query('COMMIT');
            inTransaction = false;

            return formatImageRow(inserted, cfg.fkColumn);
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            if (uploaded && uploaded.public_id) {
                await mediaStorage.deleteImage(uploaded.public_id).catch(() => {});
            }
            throw mapPgMediaError(error);
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }
    }

    async function updateImage({
        actorId,
        actorSessionId,
        parentType,
        parentId,
        imageId,
        data,
    } = {}) {
        const cfg = resolveParentConfig(parentType);
        if (!isValidUuid(parentId)) {
            throw new AppError(
                `Format ID ${cfg.entityLabel.toLowerCase()} harus berupa UUID yang valid.`,
                400
            );
        }
        if (!isValidUuid(imageId)) {
            throw new AppError('Format ID gambar harus berupa UUID yang valid.', 400);
        }
        if (!data || typeof data !== 'object') {
            throw new AppError('Data pembaruan gambar wajib diisi.', 400);
        }

        const normalizedParentId = normalizeUuid(parentId);
        const normalizedImageId = normalizeUuid(imageId);

        let client = null;
        let inTransaction = false;
        let rollbackError;

        try {
            client = await db.pool.connect();
            await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
            inTransaction = true;

            const actor = await verifyActorInTx(client, {
                actorId,
                actorSessionId,
                allowedRoles: ['SUPERADMIN', 'ADMIN'],
            });

            const { rows: parentRows } = await client.query(
                `SELECT id FROM ${cfg.parentTable} WHERE id = $1 FOR UPDATE`,
                [normalizedParentId]
            );
            if (!parentRows[0]) {
                throw new AppError(`${cfg.entityLabel} tidak ditemukan.`, 404);
            }

            const { rows: targetRows } = await client.query(
                `SELECT id, ${cfg.fkColumn}, url, public_id, position, is_primary, created_at
                 FROM ${cfg.imageTable}
                 WHERE id = $1 AND ${cfg.fkColumn} = $2
                 FOR UPDATE`,
                [normalizedImageId, normalizedParentId]
            );
            const target = targetRows[0];

            if (!target) {
                throw new AppError('Gambar tidak ditemukan.', 404);
            }

            if (data.is_primary === false && target.is_primary === true) {
                throw new AppError(
                    'Tidak dapat menonaktifkan gambar utama secara langsung. Tetapkan gambar lain sebagai gambar utama terlebih dahulu.',
                    400
                );
            }

            const nextPosition =
                data.position !== undefined ? data.position : Number(target.position);
            const nextIsPrimary =
                data.is_primary !== undefined ? data.is_primary : target.is_primary;

            if (nextIsPrimary === true && target.is_primary !== true) {
                await client.query(
                    `UPDATE ${cfg.imageTable}
                     SET is_primary = false
                     WHERE ${cfg.fkColumn} = $1 AND is_primary = true`,
                    [normalizedParentId]
                );
            }

            const { rows: [updated] } = await client.query(
                `UPDATE ${cfg.imageTable}
                 SET position = $1,
                     is_primary = $2
                 WHERE id = $3 AND ${cfg.fkColumn} = $4
                 RETURNING id, ${cfg.fkColumn}, url, public_id, position, is_primary, created_at`,
                [nextPosition, nextIsPrimary, normalizedImageId, normalizedParentId]
            );

            await auditService.recordAuditLog(client, {
                actorId: actor.id,
                action: `${cfg.auditPrefix}_UPDATED`,
                entityType: cfg.auditPrefix,
                entityId: updated.id,
                beforeData: {
                    position: Number(target.position),
                    is_primary: target.is_primary,
                },
                afterData: {
                    position: Number(updated.position),
                    is_primary: updated.is_primary,
                },
            });

            await client.query('COMMIT');
            inTransaction = false;

            return formatImageRow(updated, cfg.fkColumn);
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw mapPgMediaError(error);
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }
    }

    async function deleteImage({
        actorId,
        actorSessionId,
        parentType,
        parentId,
        imageId,
    } = {}) {
        const cfg = resolveParentConfig(parentType);
        if (!isValidUuid(parentId)) {
            throw new AppError(
                `Format ID ${cfg.entityLabel.toLowerCase()} harus berupa UUID yang valid.`,
                400
            );
        }
        if (!isValidUuid(imageId)) {
            throw new AppError('Format ID gambar harus berupa UUID yang valid.', 400);
        }

        const normalizedParentId = normalizeUuid(parentId);
        const normalizedImageId = normalizeUuid(imageId);

        let client = null;
        let inTransaction = false;
        let rollbackError;

        let deletedRow;
        let promotedPrimaryId = null;

        try {
            client = await db.pool.connect();
            await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
            inTransaction = true;

            const actor = await verifyActorInTx(client, {
                actorId,
                actorSessionId,
                allowedRoles: ['SUPERADMIN', 'ADMIN'],
            });

            const { rows: parentRows } = await client.query(
                `SELECT id FROM ${cfg.parentTable} WHERE id = $1 FOR UPDATE`,
                [normalizedParentId]
            );
            if (!parentRows[0]) {
                throw new AppError(`${cfg.entityLabel} tidak ditemukan.`, 404);
            }

            const { rows: deletedRows } = await client.query(
                `DELETE FROM ${cfg.imageTable}
                 WHERE id = $1 AND ${cfg.fkColumn} = $2
                 RETURNING id, ${cfg.fkColumn}, url, public_id, position, is_primary, created_at`,
                [normalizedImageId, normalizedParentId]
            );
            deletedRow = deletedRows[0];

            if (!deletedRow) {
                throw new AppError('Gambar tidak ditemukan.', 404);
            }

            if (deletedRow.is_primary === true) {
                const { rows: nextPrimaryRows } = await client.query(
                    `SELECT id
                     FROM ${cfg.imageTable}
                     WHERE ${cfg.fkColumn} = $1
                     ORDER BY position ASC, id ASC
                     LIMIT 1`,
                    [normalizedParentId]
                );

                if (nextPrimaryRows[0]) {
                    await client.query(
                        `UPDATE ${cfg.imageTable}
                         SET is_primary = true
                         WHERE id = $1`,
                        [nextPrimaryRows[0].id]
                    );
                    promotedPrimaryId = nextPrimaryRows[0].id;
                }
            }

            await auditService.recordAuditLog(client, {
                actorId: actor.id,
                action: `${cfg.auditPrefix}_DELETED`,
                entityType: cfg.auditPrefix,
                entityId: deletedRow.id,
                beforeData: {
                    [cfg.fkColumn]: normalizedParentId,
                    position: Number(deletedRow.position),
                    is_primary: deletedRow.is_primary,
                    public_id: deletedRow.public_id || null,
                },
                afterData: {
                    promoted_primary_image_id: promotedPrimaryId,
                },
            });

            await client.query('COMMIT');
            inTransaction = false;
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw mapPgMediaError(error);
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }

        if (deletedRow && deletedRow.public_id) {
            await mediaStorage.deleteImage(deletedRow.public_id).catch(() => {});
        }

        return {
            deleted_id: deletedRow.id,
            promoted_primary_image_id: promotedPrimaryId,
        };
    }

    async function uploadStandaloneImage({
        actorId,
        actorSessionId,
        file,
        folder,
    } = {}) {
        const normalizedFolder =
            typeof folder === 'string' ? folder.trim().toLowerCase() : '';
        if (!ALLOWED_MEDIA_UPLOAD_FOLDER_SET.has(normalizedFolder)) {
            throw new AppError(
                `Field folder harus salah satu dari ${ALLOWED_MEDIA_UPLOAD_FOLDERS.join(', ')}.`,
                400
            );
        }

        const validatedFile = validateUploadedImageFile(file);

        // Pre-check active actor BEFORE uploading binary to Cloudinary
        let preClient = null;
        let preInTx = false;
        let preRollbackError;
        try {
            preClient = await db.pool.connect();
            await preClient.query('BEGIN ISOLATION LEVEL READ COMMITTED');
            preInTx = true;
            await verifyActorInTx(preClient, {
                actorId,
                actorSessionId,
                allowedRoles: ['SUPERADMIN', 'ADMIN'],
            });
            await preClient.query('ROLLBACK');
            preInTx = false;
        } catch (err) {
            if (preInTx && preClient) {
                await preClient.query('ROLLBACK').catch((failure) => {
                    preRollbackError = failure;
                });
            }
            throw err;
        } finally {
            if (preClient) {
                preClient.release(preRollbackError);
            }
        }

        const uploaded = await mediaStorage.uploadImage({
            buffer: validatedFile.buffer,
            mimeType: validatedFile.mimeType,
            folderPrefix: normalizedFolder,
        });

        let client = null;
        let inTransaction = false;
        let rollbackError;

        try {
            client = await db.pool.connect();
            await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
            inTransaction = true;

            const actor = await verifyActorInTx(client, {
                actorId,
                actorSessionId,
                allowedRoles: ['SUPERADMIN', 'ADMIN'],
            });

            await auditService.recordAuditLog(client, {
                actorId: actor.id,
                action: 'CMS_MEDIA_UPLOADED',
                entityType: 'CMS_MEDIA',
                entityId: randomUUID(),
                beforeData: null,
                afterData: {
                    folder: normalizedFolder,
                    url: uploaded.secure_url,
                    public_id: uploaded.public_id,
                    mime_type: validatedFile.mimeType,
                    size_bytes: validatedFile.size,
                },
            });

            await client.query('COMMIT');
            inTransaction = false;

            return {
                url: uploaded.secure_url,
                public_id: uploaded.public_id,
                folder: normalizedFolder,
                mime_type: validatedFile.mimeType,
                size_bytes: validatedFile.size,
            };
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            if (uploaded && uploaded.public_id) {
                await mediaStorage.deleteImage(uploaded.public_id).catch(() => {});
            }
            throw mapPgMediaError(error);
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }
    }

    return {
        listImages,
        uploadImage,
        uploadStandaloneImage,
        updateImage,
        deleteImage,
    };
}

module.exports = {
    MAX_IMAGES_PER_PARENT,
    createMediaService,
};
