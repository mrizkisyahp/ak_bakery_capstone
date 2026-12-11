const { randomUUID } = require('node:crypto');
const defaultDb = require('../config/db');
const AppError = require('../utils/appError');
const { isValidDateString, getWibDayStart, getNextWibMidnight } = require('../utils/wibDate.util');
const { recordRequestOperationId } = require('../utils/requestContext.util');
const {
    normalizeUuid,
    isValidUuid,
    buildPaginationMeta,
    resolveWhitelistedSort,
} = require('../utils/query.util');

const MAX_SANITIZE_DEPTH = 10;
const MAX_AUDIT_STRING_LENGTH = 2000;
const MAX_AUDIT_ARRAY_ITEMS = 50;
const MAX_AUDIT_OBJECT_KEYS = 100;

const GLOBAL_FORBIDDEN_KEYS = new Set([
    'password',
    'passwordhash',
    'temporarypassword',
    'currentpassword',
    'newpassword',
    'token',
    'tokenhash',
    'rawtoken',
    'sessiontoken',
    'resettoken',
    'accesstoken',
    'refreshtoken',
    'apikey',
    'xapikey',
    'secret',
    'clientsecret',
    'privatekey',
    'authorization',
    'cookie',
    'setcookie',
    'prompt',
    'chatcontent',
    'messages',
    'customername',
    'customerwhatsapp',
    'targetemail',
]);

const USER_PRIVATE_PROFILE_KEYS = new Set([
    'fullname',
    'email',
    'phonenumber',
    'address',
]);

const SAFE_METADATA_KEYS = new Set([
    'mustchangepassword',
    'resettokensinvalidated',
    'sessionsrotated',
    'sessionsrevoked',
    'changedfields',
]);

const SENSITIVE_KEY_PATTERN = /password|token|secret|apikey|privatekey|cookie|authorization/;

function normalizeKeyName(key) {
    return String(key).toLowerCase().replace(/[-_]/g, '');
}

function isForbiddenAuditKey(key, entityType) {
    const normalized = normalizeKeyName(key);
    if (SAFE_METADATA_KEYS.has(normalized)) {
        return false;
    }
    if (GLOBAL_FORBIDDEN_KEYS.has(normalized) || SENSITIVE_KEY_PATTERN.test(normalized)) {
        return true;
    }
    if (String(entityType || '').toUpperCase() === 'USER' && USER_PRIVATE_PROFILE_KEYS.has(normalized)) {
        return true;
    }
    return false;
}

function sanitizeValue(value, entityType, depth) {
    if (depth > MAX_SANITIZE_DEPTH) {
        return null;
    }

    if (value === null || value === undefined) {
        return null;
    }

    if (value instanceof Date) {
        return Number.isNaN(value.getTime()) ? null : value.toISOString();
    }

    if (typeof value === 'boolean') {
        return value;
    }

    if (typeof value === 'string') {
        if (value.length > MAX_AUDIT_STRING_LENGTH) {
            return `${value.slice(0, MAX_AUDIT_STRING_LENGTH)}... [truncated]`;
        }
        return value;
    }

    if (typeof value === 'number') {
        return Number.isFinite(value) ? value : null;
    }

    if (typeof value === 'bigint') {
        return value.toString();
    }

    if (Array.isArray(value)) {
        const sliced = value.slice(0, MAX_AUDIT_ARRAY_ITEMS).map((item) => {
            if (item === undefined || typeof item === 'function' || typeof item === 'symbol') {
                return null;
            }
            return sanitizeValue(item, entityType, depth + 1);
        });
        if (value.length > MAX_AUDIT_ARRAY_ITEMS) {
            sliced.push({ _truncated_items: value.length - MAX_AUDIT_ARRAY_ITEMS });
        }
        return sliced;
    }

    if (typeof value === 'object') {
        const sanitized = {};
        let keyCount = 0;
        for (const [key, entryValue] of Object.entries(value)) {
            if (entryValue === undefined || typeof entryValue === 'function' || typeof entryValue === 'symbol') {
                continue;
            }
            if (isForbiddenAuditKey(key, entityType)) {
                continue;
            }
            if (keyCount >= MAX_AUDIT_OBJECT_KEYS) {
                Object.defineProperty(sanitized, '_truncated_keys', {
                    value: true,
                    enumerable: true,
                    writable: true,
                    configurable: true,
                });
                break;
            }
            Object.defineProperty(sanitized, key, {
                value: sanitizeValue(entryValue, entityType, depth + 1),
                enumerable: true,
                writable: true,
                configurable: true,
            });
            keyCount += 1;
        }
        return sanitized;
    }

    return null;
}

function sanitizeAuditPayload(data, { entityType } = {}) {
    if (data === null || data === undefined) {
        return null;
    }
    return sanitizeValue(data, entityType, 0);
}

function formatAuditLogRow(row, { includeActorDetails = false } = {}) {
    return {
        id: row.id,
        actor_id: row.actor_id,
        ...(includeActorDetails
            ? {
                  actor_name: row.actor_name ?? null,
                  actor_username: row.actor_username ?? null,
                  actor_role: row.actor_role ?? null,
              }
            : {}),
        action: row.action,
        entity_type: row.entity_type,
        entity_id: row.entity_id,
        before_data: row.before_data,
        after_data: row.after_data,
        reason: row.reason,
        operation_id: row.operation_id,
        created_at: row.created_at,
    };
}

function createAuditService({ db = defaultDb } = {}) {
    async function recordAuditLog(
        client,
        {
            actorId = null,
            action,
            entityType,
            entityId,
            beforeData = null,
            afterData = null,
            reason = null,
            operationId = randomUUID(),
        } = {}
    ) {
        if (!client || typeof client.query !== 'function') {
            throw new Error('Koneksi transaksi database wajib tersedia untuk mencatat audit log.');
        }

        if (typeof action !== 'string' || action.trim().length === 0) {
            throw new AppError('Action audit log wajib diisi.', 400);
        }

        if (typeof entityType !== 'string' || entityType.trim().length === 0) {
            throw new AppError('Entity type audit log wajib diisi.', 400);
        }

        if (!isValidUuid(entityId)) {
            throw new AppError('Entity ID audit log harus berupa UUID yang valid.', 400);
        }

        if (!isValidUuid(operationId)) {
            throw new AppError('Operation ID audit log harus berupa UUID yang valid.', 400);
        }

        let normalizedActorId = null;
        if (actorId !== null && actorId !== undefined) {
            if (!isValidUuid(actorId)) {
                throw new AppError('Actor ID audit log harus berupa UUID yang valid.', 400);
            }
            normalizedActorId = normalizeUuid(actorId);
        }

        const normalizedAction = action.trim();
        const normalizedEntityType = entityType.trim();
        const normalizedEntityId = normalizeUuid(entityId);
        const normalizedOperationId = normalizeUuid(operationId);

        const sanitizedBefore = sanitizeAuditPayload(beforeData, { entityType: normalizedEntityType });
        const sanitizedAfter = sanitizeAuditPayload(afterData, { entityType: normalizedEntityType });
        const normalizedReason =
            typeof reason === 'string' && reason.trim().length > 0 ? reason.trim() : null;

        const { rows: [inserted] } = await client.query(
            `INSERT INTO public.audit_logs (
         actor_id,
         action,
         entity_type,
         entity_id,
         before_data,
         after_data,
         reason,
         operation_id
       )
       VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, $8)
       RETURNING id, actor_id, action, entity_type, entity_id, before_data, after_data, reason, operation_id, created_at`,
            [
                normalizedActorId,
                normalizedAction,
                normalizedEntityType,
                normalizedEntityId,
                sanitizedBefore !== null ? JSON.stringify(sanitizedBefore) : null,
                sanitizedAfter !== null ? JSON.stringify(sanitizedAfter) : null,
                normalizedReason,
                normalizedOperationId,
            ]
        );

        recordRequestOperationId(normalizedOperationId);

        return formatAuditLogRow(inserted);
    }

    async function listAuditLogs({
        page = 1,
        limit = 20,
        entityType,
        entityId,
        actorId,
        operationId,
        action,
        fromDate,
        toDate,
        sortOrder = 'DESC',
    } = {}) {
        if (!Number.isInteger(page) || page < 1 || page > 10000) {
            throw new AppError('Parameter page wajib berupa bilangan bulat 1-10000.', 400);
        }

        if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
            throw new AppError('Parameter limit wajib berupa bilangan bulat 1-100.', 400);
        }

        const conditions = [];
        const params = [];

        if (entityType !== undefined) {
            if (typeof entityType !== 'string' || entityType.trim().length === 0) {
                throw new AppError('Parameter entity_type wajib berupa teks yang valid.', 400);
            }
            params.push(entityType.trim());
            conditions.push(`al.entity_type = $${params.length}`);
        }

        if (entityId !== undefined) {
            if (!isValidUuid(entityId)) {
                throw new AppError('Format entity_id harus berupa UUID yang valid.', 400);
            }
            params.push(normalizeUuid(entityId));
            conditions.push(`al.entity_id = $${params.length}`);
        }

        if (actorId !== undefined) {
            if (!isValidUuid(actorId)) {
                throw new AppError('Format actor_id harus berupa UUID yang valid.', 400);
            }
            params.push(normalizeUuid(actorId));
            conditions.push(`al.actor_id = $${params.length}`);
        }

        if (operationId !== undefined) {
            if (!isValidUuid(operationId)) {
                throw new AppError('Format operation_id harus berupa UUID yang valid.', 400);
            }
            params.push(normalizeUuid(operationId));
            conditions.push(`al.operation_id = $${params.length}`);
        }

        if (action !== undefined) {
            if (typeof action !== 'string' || action.trim().length === 0) {
                throw new AppError('Parameter action wajib berupa teks yang valid.', 400);
            }
            params.push(action.trim());
            conditions.push(`al.action = $${params.length}`);
        }

        if (fromDate !== undefined) {
            if (!isValidDateString(fromDate)) {
                throw new AppError('Format from_date harus YYYY-MM-DD yang valid.', 400);
            }
            params.push(getWibDayStart(fromDate));
            conditions.push(`al.created_at >= $${params.length}::timestamptz`);
        }

        if (toDate !== undefined) {
            if (!isValidDateString(toDate)) {
                throw new AppError('Format to_date harus YYYY-MM-DD yang valid.', 400);
            }
            params.push(getNextWibMidnight(toDate));
            conditions.push(`al.created_at < $${params.length}::timestamptz`);
        }

        if (fromDate !== undefined && toDate !== undefined && fromDate > toDate) {
            throw new AppError('Tanggal from_date tidak boleh melebihi to_date.', 400);
        }

        const dir = String(sortOrder || 'DESC').toUpperCase();
        const { orderClause } = resolveWhitelistedSort({
            sortBy: 'created_at',
            sortOrder: dir,
            allowedColumns: { created_at: 'al.created_at' },
            defaultSortBy: 'created_at',
            defaultSortOrder: 'DESC',
            tieBreakerSql: dir === 'ASC' ? 'al.id ASC' : 'al.id DESC',
        });

        const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
        const countSql = `SELECT count(*)::int AS total FROM public.audit_logs al ${whereClause}`;
        const { rows: [countRow] } = await db.query(countSql, params);
        const total = countRow ? countRow.total : 0;

        const offset = (page - 1) * limit;
        const dataParams = [...params, limit, offset];
        const listSql = `
      SELECT al.id, al.actor_id, u.full_name AS actor_name, u.username AS actor_username, u.role AS actor_role,
             al.action, al.entity_type, al.entity_id, al.before_data, al.after_data, al.reason, al.operation_id, al.created_at
      FROM public.audit_logs al
      LEFT JOIN public.users u ON u.id = al.actor_id
      ${whereClause}
      ORDER BY ${orderClause}
      LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}
    `;

        const { rows } = await db.query(listSql, dataParams);

        return {
            audit_logs: rows.map((row) => formatAuditLogRow(row, { includeActorDetails: true })),
            pagination: buildPaginationMeta({ page, limit, total }),
        };
    }

    return {
        recordAuditLog,
        listAuditLogs,
    };
}

module.exports = {
    createAuditService,
    sanitizeAuditPayload,
};
