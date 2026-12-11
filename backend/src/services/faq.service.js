const defaultDb = require('../config/db');
const AppError = require('../utils/appError');
const { verifyActorInTx } = require('../utils/actorTx.util');
const {
    DEFAULT_PAGE,
    DEFAULT_LIMIT,
    MAX_LIMIT,
    normalizeUuid,
    isValidUuid,
    escapeLikePattern,
    buildPaginationMeta,
    resolveWhitelistedSort,
} = require('../utils/query.util');
const { SYNC_JOB_STATUSES, formatSyncJob } = require('./syncJob.service');
const { PUBLIC_FAQ_MAX_LIMIT } = require('../validators/faq.validator');

const FAQ_SORT_MAP = Object.freeze({
    created_at: 'f.created_at',
    updated_at: 'f.updated_at',
    is_active: 'f.is_active',
    question: 'lower(f.question)',
});

const hasOwn = (obj, key) =>
    Boolean(obj) && Object.prototype.hasOwnProperty.call(obj, key) && obj[key] !== undefined;

function normalizeRequiredText(value, label, maxLen) {
    if (typeof value !== 'string') {
        throw new AppError(`${label} wajib berupa teks.`, 400);
    }
    const trimmed = value.trim();
    if (!trimmed) {
        throw new AppError(`${label} wajib diisi.`, 400);
    }
    if (trimmed.length > maxLen) {
        throw new AppError(`${label} maksimal ${maxLen} karakter.`, 400);
    }
    if (trimmed.includes('\0')) {
        throw new AppError(`${label} mengandung karakter yang tidak diizinkan.`, 400);
    }
    return trimmed;
}

function validateVersion(version) {
    if (!Number.isInteger(version) || version < 1 || version > Number.MAX_SAFE_INTEGER) {
        throw new AppError('Version wajib berupa bilangan bulat positif.', 400);
    }
    return version;
}

function toIsoStringOrNull(value) {
    if (value === null || value === undefined) return null;
    if (value instanceof Date) {
        return Number.isNaN(value.getTime()) ? null : value.toISOString();
    }
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toISOString();
}

function formatFaqRow(row, embeddedSyncJob = undefined) {
    if (!row) return null;

    let syncJob = null;
    if (embeddedSyncJob !== undefined) {
        syncJob = embeddedSyncJob;
    } else if (row.sync_job_id) {
        syncJob = formatSyncJob({
            id: row.sync_job_id,
            entity_type: row.sync_entity_type,
            entity_id: row.sync_entity_id,
            operation: row.sync_operation,
            entity_version: row.sync_entity_version,
            status: row.sync_status,
            attempt_count: row.sync_attempt_count,
            next_retry_at: row.sync_next_retry_at,
            locked_until: row.sync_locked_until,
            last_error: row.sync_last_error,
            created_at: row.sync_created_at,
            updated_at: row.sync_updated_at,
        });
    }

    return {
        id: row.id,
        question: row.question,
        answer: row.answer,
        is_active: Boolean(row.is_active),
        version: Number(row.version),
        created_at: toIsoStringOrNull(row.created_at),
        updated_at: toIsoStringOrNull(row.updated_at),
        sync_job: syncJob,
    };
}

function buildFaqAuditSnapshot(row) {
    if (!row) return null;
    return {
        id: row.id,
        question: row.question,
        answer: row.answer,
        is_active: Boolean(row.is_active),
        version: Number(row.version),
    };
}

function mapPgFaqError(error) {
    if (error instanceof AppError) {
        return error;
    }
    if (error && error.code === '22P02') {
        return new AppError('Format UUID tidak valid.', 400);
    }
    if (error && error.code === '23514') {
        return new AppError('Data FAQ melanggar batas integritas.', 400);
    }
    return error;
}

function createFaqService({ db = defaultDb, auditService, syncJobService } = {}) {
    if (!auditService || typeof auditService.recordAuditLog !== 'function') {
        throw new Error('createFaqService membutuhkan auditService.');
    }
    if (
        !syncJobService ||
        typeof syncJobService.enqueueFaqSyncJobInTx !== 'function' ||
        typeof syncJobService.trySyncNow !== 'function'
    ) {
        throw new Error('createFaqService membutuhkan syncJobService.');
    }

    async function listFaqs({
        page = DEFAULT_PAGE,
        limit = DEFAULT_LIMIT,
        isActive,
        syncStatus,
        search,
        sortBy = 'updated_at',
        sortOrder = 'DESC',
    } = {}) {
        if (!Number.isInteger(page) || page < 1 || page > 10000) {
            throw new AppError('Parameter page wajib berupa angka bulat 1-10000.', 400);
        }
        if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
            throw new AppError(`Parameter limit wajib berupa angka bulat 1-${MAX_LIMIT}.`, 400);
        }
        if (isActive !== undefined && typeof isActive !== 'boolean') {
            throw new AppError('Parameter is_active wajib berupa boolean.', 400);
        }
        if (syncStatus !== undefined && !SYNC_JOB_STATUSES.includes(syncStatus)) {
            throw new AppError(
                `Parameter sync_status harus salah satu dari ${SYNC_JOB_STATUSES.join(', ')}.`,
                400
            );
        }

        const { orderClause } = resolveWhitelistedSort({
            sortBy,
            sortOrder,
            allowedColumns: FAQ_SORT_MAP,
            defaultSortBy: 'updated_at',
            defaultSortOrder: 'DESC',
            tieBreakerSql: 'f.id DESC',
        });

        const conditions = [];
        const params = [];

        if (isActive !== undefined) {
            params.push(isActive);
            conditions.push(`f.is_active = $${params.length}`);
        }
        if (syncStatus !== undefined) {
            params.push(syncStatus);
            conditions.push(`sj.status = $${params.length}::public.sync_job_status`);
        }
        if (typeof search === 'string' && search.trim()) {
            params.push(`%${escapeLikePattern(search.trim())}%`);
            conditions.push(
                `(f.question ILIKE $${params.length} ESCAPE '\\' OR f.answer ILIKE $${params.length} ESCAPE '\\')`
            );
        }

        const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

        const { rows: [countRow] } = await db.query(
            `SELECT COUNT(*)::int AS total
             FROM public.faqs f
             LEFT JOIN public.sync_jobs sj
               ON sj.entity_type = 'FAQ' AND sj.entity_id = f.id
             ${whereSql}`,
            params
        );

        const total = countRow ? Number(countRow.total) : 0;
        const offset = (page - 1) * limit;
        const dataParams = [...params, limit, offset];

        const { rows } = await db.query(
            `SELECT f.id, f.question, f.answer, f.is_active, f.version,
                    f.created_at, f.updated_at,
                    sj.id AS sync_job_id,
                    sj.entity_type AS sync_entity_type,
                    sj.entity_id AS sync_entity_id,
                    sj.operation AS sync_operation,
                    sj.entity_version AS sync_entity_version,
                    sj.status AS sync_status,
                    sj.attempt_count AS sync_attempt_count,
                    sj.next_retry_at AS sync_next_retry_at,
                    sj.locked_until AS sync_locked_until,
                    sj.last_error AS sync_last_error,
                    sj.created_at AS sync_created_at,
                    sj.updated_at AS sync_updated_at
             FROM public.faqs f
             LEFT JOIN public.sync_jobs sj
               ON sj.entity_type = 'FAQ' AND sj.entity_id = f.id
             ${whereSql}
             ORDER BY ${orderClause}
             LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
            dataParams
        );

        return {
            faqs: rows.map((row) => formatFaqRow(row)),
            pagination: buildPaginationMeta({ page, limit, total }),
        };
    }

    async function listPublicFaqs({ limit = DEFAULT_LIMIT } = {}) {
        if (!Number.isInteger(limit) || limit < 1 || limit > PUBLIC_FAQ_MAX_LIMIT) {
            throw new AppError(
                `Parameter limit wajib berupa bilangan bulat 1-${PUBLIC_FAQ_MAX_LIMIT}.`,
                400
            );
        }

        const { rows } = await db.query(
            `SELECT id, question, answer
             FROM public.faqs
             WHERE is_active = true
             ORDER BY created_at ASC, id ASC
             LIMIT $1`,
            [limit]
        );

        return {
            faqs: rows.map((row) => ({
                id: row.id,
                question: row.question,
                answer: row.answer,
            })),
        };
    }

    async function getFaqById(faqId) {
        if (!isValidUuid(faqId)) {
            throw new AppError('Format ID FAQ harus berupa UUID yang valid.', 400);
        }

        const { rows } = await db.query(
            `SELECT f.id, f.question, f.answer, f.is_active, f.version,
                    f.created_at, f.updated_at,
                    sj.id AS sync_job_id,
                    sj.entity_type AS sync_entity_type,
                    sj.entity_id AS sync_entity_id,
                    sj.operation AS sync_operation,
                    sj.entity_version AS sync_entity_version,
                    sj.status AS sync_status,
                    sj.attempt_count AS sync_attempt_count,
                    sj.next_retry_at AS sync_next_retry_at,
                    sj.locked_until AS sync_locked_until,
                    sj.last_error AS sync_last_error,
                    sj.created_at AS sync_created_at,
                    sj.updated_at AS sync_updated_at
             FROM public.faqs f
             LEFT JOIN public.sync_jobs sj
               ON sj.entity_type = 'FAQ' AND sj.entity_id = f.id
             WHERE f.id = $1`,
            [normalizeUuid(faqId)]
        );

        const row = rows[0];
        if (!row) {
            throw new AppError('FAQ tidak ditemukan.', 404);
        }
        return formatFaqRow(row);
    }

    async function createFaq({ actorId, actorSessionId, data }) {
        if (!data || typeof data !== 'object') {
            throw new AppError('Data FAQ wajib diisi.', 400);
        }

        const question = normalizeRequiredText(data.question, 'Pertanyaan FAQ', 1000);
        const answer = normalizeRequiredText(data.answer, 'Jawaban FAQ', 4000);
        if (hasOwn(data, 'is_active') && typeof data.is_active !== 'boolean') {
            throw new AppError('Status is_active wajib berupa boolean.', 400);
        }
        const isActive = hasOwn(data, 'is_active') ? data.is_active : true;

        let client = null;
        let inTransaction = false;
        let rollbackError;
        let insertedFaq = null;
        let queuedJob = null;

        try {
            client = await db.pool.connect();
            await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
            inTransaction = true;

            const actor = await verifyActorInTx(client, {
                actorId,
                actorSessionId,
                allowedRoles: ['SUPERADMIN'],
            });

            const { rows: [inserted] } = await client.query(
                `INSERT INTO public.faqs (question, answer, is_active, created_at, updated_at)
                 VALUES ($1, $2, $3, statement_timestamp(), statement_timestamp())
                 RETURNING id, question, answer, is_active, version, created_at, updated_at`,
                [question, answer, isActive]
            );
            insertedFaq = inserted;

            const operation = inserted.is_active ? 'UPSERT' : 'DELETE';
            queuedJob = await syncJobService.enqueueFaqSyncJobInTx(client, {
                faqId: inserted.id,
                operation,
                entityVersion: Number(inserted.version),
            });

            await auditService.recordAuditLog(client, {
                actorId: actor.id,
                action: 'FAQ_CREATED',
                entityType: 'FAQ',
                entityId: inserted.id,
                beforeData: null,
                afterData: buildFaqAuditSnapshot(inserted),
            });

            await client.query('COMMIT');
            inTransaction = false;
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw mapPgFaqError(error);
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }

        const latestSyncJob = queuedJob.deferred_by_active_lease === true
            ? formatSyncJob(queuedJob)
            : await syncJobService.trySyncNow({
                entityType: 'FAQ',
                entityId: insertedFaq.id,
                expectedVersion: Number(insertedFaq.version),
                expectedOperation: queuedJob.operation,
            });

        return {
            faq: formatFaqRow(insertedFaq, latestSyncJob || formatSyncJob(queuedJob)),
        };
    }

    async function updateFaq({ actorId, actorSessionId, faqId, data }) {
        if (!isValidUuid(faqId)) {
            throw new AppError('Format ID FAQ harus berupa UUID yang valid.', 400);
        }
        if (!data || typeof data !== 'object') {
            throw new AppError('Data pembaruan FAQ wajib diisi.', 400);
        }

        const expectedVersion = validateVersion(data.version);
        const hasQuestion = hasOwn(data, 'question');
        const hasAnswer = hasOwn(data, 'answer');
        const hasIsActive = hasOwn(data, 'is_active');

        if (!hasQuestion && !hasAnswer && !hasIsActive) {
            throw new AppError('Minimal satu field pembaruan FAQ wajib diisi.', 400);
        }

        const requestedQuestion = hasQuestion
            ? normalizeRequiredText(data.question, 'Pertanyaan FAQ', 1000)
            : undefined;
        const requestedAnswer = hasAnswer
            ? normalizeRequiredText(data.answer, 'Jawaban FAQ', 4000)
            : undefined;
        if (hasIsActive && typeof data.is_active !== 'boolean') {
            throw new AppError('Status is_active wajib berupa boolean.', 400);
        }

        const normalizedFaqId = normalizeUuid(faqId);
        let client = null;
        let inTransaction = false;
        let rollbackError;
        let updatedFaq = null;
        let queuedJob = null;

        try {
            client = await db.pool.connect();
            await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
            inTransaction = true;

            const actor = await verifyActorInTx(client, {
                actorId,
                actorSessionId,
                allowedRoles: ['SUPERADMIN'],
            });

            const { rows } = await client.query(
                `SELECT id, question, answer, is_active, version, created_at, updated_at
                 FROM public.faqs
                 WHERE id = $1
                 FOR UPDATE`,
                [normalizedFaqId]
            );
            const target = rows[0];

            if (!target) {
                throw new AppError('FAQ tidak ditemukan.', 404);
            }
            if (Number(target.version) !== expectedVersion) {
                throw new AppError(
                    'Data FAQ telah berubah oleh proses lain. Muat ulang dan coba lagi.',
                    409,
                    'STALE_VERSION'
                );
            }

            const nextQuestion = hasQuestion ? requestedQuestion : target.question;
            const nextAnswer = hasAnswer ? requestedAnswer : target.answer;
            const nextIsActive = hasIsActive ? data.is_active : Boolean(target.is_active);

            if (
                nextQuestion === target.question &&
                nextAnswer === target.answer &&
                nextIsActive === Boolean(target.is_active)
            ) {
                throw new AppError('Tidak ada perubahan data FAQ yang disimpan.', 400);
            }

            const { rows: [updated] } = await client.query(
                `UPDATE public.faqs
                 SET question = $1,
                     answer = $2,
                     is_active = $3,
                     version = version + 1,
                     updated_at = statement_timestamp()
                 WHERE id = $4
                 RETURNING id, question, answer, is_active, version, created_at, updated_at`,
                [nextQuestion, nextAnswer, nextIsActive, target.id]
            );
            updatedFaq = updated;

            const operation = updated.is_active ? 'UPSERT' : 'DELETE';
            queuedJob = await syncJobService.enqueueFaqSyncJobInTx(client, {
                faqId: updated.id,
                operation,
                entityVersion: Number(updated.version),
            });

            await auditService.recordAuditLog(client, {
                actorId: actor.id,
                action: 'FAQ_UPDATED',
                entityType: 'FAQ',
                entityId: updated.id,
                beforeData: buildFaqAuditSnapshot(target),
                afterData: buildFaqAuditSnapshot(updated),
            });

            await client.query('COMMIT');
            inTransaction = false;
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw mapPgFaqError(error);
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }

        const latestSyncJob = queuedJob.deferred_by_active_lease === true
            ? formatSyncJob(queuedJob)
            : await syncJobService.trySyncNow({
                entityType: 'FAQ',
                entityId: updatedFaq.id,
                expectedVersion: Number(updatedFaq.version),
                expectedOperation: queuedJob.operation,
            });

        return {
            faq: formatFaqRow(updatedFaq, latestSyncJob || formatSyncJob(queuedJob)),
        };
    }

    async function deleteFaq({ actorId, actorSessionId, faqId, expectedVersion } = {}) {
        if (!isValidUuid(faqId)) {
            throw new AppError('Format ID FAQ harus berupa UUID yang valid.', 400);
        }
        if (expectedVersion !== undefined) {
            validateVersion(expectedVersion);
        }

        const normalizedFaqId = normalizeUuid(faqId);
        let client = null;
        let inTransaction = false;
        let rollbackError;
        let deletedTarget = null;
        let deleteVersion = null;
        let queuedJob = null;

        try {
            client = await db.pool.connect();
            await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
            inTransaction = true;

            const actor = await verifyActorInTx(client, {
                actorId,
                actorSessionId,
                allowedRoles: ['SUPERADMIN'],
            });

            const { rows } = await client.query(
                `SELECT id, question, answer, is_active, version, created_at, updated_at
                 FROM public.faqs
                 WHERE id = $1
                 FOR UPDATE`,
                [normalizedFaqId]
            );
            const target = rows[0];

            if (!target) {
                throw new AppError('FAQ tidak ditemukan.', 404);
            }
            if (expectedVersion !== undefined && Number(target.version) !== expectedVersion) {
                throw new AppError(
                    'Data FAQ telah berubah oleh proses lain. Muat ulang dan coba lagi.',
                    409,
                    'STALE_VERSION'
                );
            }

            deletedTarget = target;
            deleteVersion = Number(target.version) + 1;

            queuedJob = await syncJobService.enqueueFaqSyncJobInTx(client, {
                faqId: target.id,
                operation: 'DELETE',
                entityVersion: deleteVersion,
            });

            await client.query(
                `DELETE FROM public.faqs
                 WHERE id = $1`,
                [target.id]
            );

            await auditService.recordAuditLog(client, {
                actorId: actor.id,
                action: 'FAQ_DELETED',
                entityType: 'FAQ',
                entityId: target.id,
                beforeData: buildFaqAuditSnapshot(target),
                afterData: null,
            });

            await client.query('COMMIT');
            inTransaction = false;
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw mapPgFaqError(error);
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }

        const latestSyncJob = queuedJob.deferred_by_active_lease === true
            ? formatSyncJob(queuedJob)
            : await syncJobService.trySyncNow({
                entityType: 'FAQ',
                entityId: deletedTarget.id,
                expectedVersion: deleteVersion,
                expectedOperation: 'DELETE',
            });

        return {
            deleted_faq_id: deletedTarget.id,
            sync_job: latestSyncJob || formatSyncJob(queuedJob),
        };
    }

    return {
        listFaqs,
        listPublicFaqs,
        getFaqById,
        createFaq,
        updateFaq,
        deleteFaq,
    };
}

module.exports = {
    createFaqService,
};
