const defaultDb = require('../config/db');
const { createAuditService } = require('./audit.service');
const AppError = require('../utils/appError');
const { verifyActorInTx } = require('../utils/actorTx.util');
const {
    normalizeUuid,
    isValidUuid,
    escapeLikePattern,
    buildPaginationMeta,
    resolveWhitelistedSort,
} = require('../utils/query.util');

const PARTNER_COLUMNS = 'version, id, name, is_active, created_at, updated_at';
const BRANCH_COLUMNS =
    'version, id, partner_id, name, address, city, branch_code, is_active, created_at, updated_at';

const PARTNER_SORT_COLUMNS = Object.freeze({
    name: 'name',
    created_at: 'created_at',
    updated_at: 'updated_at',
});

const BRANCH_SORT_COLUMNS = Object.freeze({
    name: 'b.name',
    created_at: 'b.created_at',
    updated_at: 'b.updated_at',
});

function formatPartner(row) {
    return {
        id: row.id,
        name: row.name,
        is_active: row.is_active,
        version: Number(row.version),
        created_at: row.created_at,
        updated_at: row.updated_at,
    };
}

function formatBranch(row) {
    return {
        id: row.id,
        partner_id: row.partner_id,
        partner_name: row.partner_name !== undefined ? row.partner_name : undefined,
        partner_is_active:
            row.partner_is_active !== undefined ? row.partner_is_active : undefined,
        name: row.name,
        address: row.address ?? null,
        city: row.city ?? null,
        branch_code: row.branch_code ?? null,
        is_active: row.is_active,
        version: Number(row.version),
        created_at: row.created_at,
        updated_at: row.updated_at,
    };
}

function normalizeRequiredName(rawName, label) {
    if (typeof rawName !== 'string') {
        throw new AppError(`${label} wajib berupa teks.`, 400);
    }
    const trimmed = rawName.trim();
    if (trimmed.length === 0) {
        throw new AppError(`${label} wajib diisi.`, 400);
    }
    return trimmed;
}

function normalizeNullableText(rawValue, label) {
    if (rawValue === null || rawValue === undefined) {
        return null;
    }
    if (typeof rawValue !== 'string') {
        throw new AppError(`${label} wajib berupa teks atau null.`, 400);
    }
    const trimmed = rawValue.trim();
    return trimmed.length === 0 ? null : trimmed;
}

function buildPartnerAuditSnapshot(row) {
    return {
        name: row.name,
        is_active: row.is_active,
        version: Number(row.version),
    };
}

function buildBranchAuditSnapshot(row) {
    return {
        partner_id: row.partner_id,
        name: row.name,
        address: row.address ?? null,
        city: row.city ?? null,
        branch_code: row.branch_code ?? null,
        is_active: row.is_active,
        version: Number(row.version),
    };
}

function mapPgConsignmentError(error) {
    if (!error) return error;

    if (error.code === '23505') {
        if (error.constraint === 'uq_consignment_partners_name_ci') {
            return new AppError('Nama mitra konsinyasi sudah digunakan.', 409);
        }
        if (error.constraint === 'uq_consignment_branches_partner_name_ci') {
            return new AppError(
                'Nama cabang konsinyasi sudah digunakan pada mitra tersebut.',
                409
            );
        }
        if (error.constraint === 'uq_consignment_branches_partner_branch_code_ci') {
            return new AppError(
                'Kode cabang konsinyasi sudah digunakan pada mitra tersebut.',
                409
            );
        }
        return new AppError('Data konsinyasi bentrok dengan data yang sudah ada.', 409);
    }

    if (error.code === '23503') {
        return new AppError(
            'Data konsinyasi masih direferensikan oleh entitas lain dan tidak dapat dihapus.',
            409
        );
    }

    if (error.code === '22P02' || error.code === '23514') {
        return new AppError('Data konsinyasi tidak memenuhi aturan validasi.', 400);
    }

    return error;
}

async function defaultCheckBranchReferencedInFinance(client, branchId) {
    const { rows: [regRow] } = await client.query(
        `SELECT
            to_regclass('public.sales') IS NOT NULL AS has_sales,
            to_regclass('public.expenses') IS NOT NULL AS has_expenses`
    );
    if (!regRow) {
        return false;
    }

    if (regRow.has_sales) {
        const { rows: [salesRef] } = await client.query(
            `SELECT EXISTS (
                SELECT 1
                FROM public.sales
                WHERE branch_id = $1
             ) AS is_referenced`,
            [branchId]
        );
        if (salesRef && salesRef.is_referenced) {
            return true;
        }
    }

    if (regRow.has_expenses) {
        const { rows: [expenseRef] } = await client.query(
            `SELECT EXISTS (
                SELECT 1
                FROM public.expenses
                WHERE branch_id = $1
             ) AS is_referenced`,
            [branchId]
        );
        if (expenseRef && expenseRef.is_referenced) {
            return true;
        }
    }

    return false;
}

function createConsignmentService({
    db = defaultDb,
    auditService = createAuditService({ db }),
    checkBranchReferencedInFinance = defaultCheckBranchReferencedInFinance,
} = {}) {
    async function listPartners({
        page = 1,
        limit = 20,
        isActive,
        search,
        sortBy = 'name',
        sortOrder = 'ASC',
    } = {}) {
        if (!Number.isInteger(page) || page < 1 || page > 10000) {
            throw new AppError('Parameter page wajib berupa bilangan bulat 1-10000.', 400);
        }
        if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
            throw new AppError('Parameter limit wajib berupa bilangan bulat 1-100.', 400);
        }
        if (isActive !== undefined && typeof isActive !== 'boolean') {
            throw new AppError('Parameter is_active wajib berupa boolean.', 400);
        }

        const normalizedDir = String(sortOrder || 'ASC').toUpperCase();
        const sort = resolveWhitelistedSort({
            sortBy,
            sortOrder,
            allowedColumns: PARTNER_SORT_COLUMNS,
            defaultSortBy: 'name',
            defaultSortOrder: 'ASC',
            tieBreakerSql: normalizedDir === 'ASC' ? 'id ASC' : 'id DESC',
        });

        const conditions = [];
        const params = [];

        if (isActive !== undefined) {
            params.push(isActive);
            conditions.push(`is_active = $${params.length}`);
        }

        if (typeof search === 'string' && search.trim().length > 0) {
            params.push(`%${escapeLikePattern(search.trim())}%`);
            conditions.push(`name ILIKE $${params.length} ESCAPE '\\'`);
        }

        const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
        const countSql =
            `SELECT count(*)::int AS total FROM public.consignment_partners ${whereClause}`;
        const { rows: [countRow] } = await db.query(countSql, params);
        const total = countRow ? countRow.total : 0;

        const offset = (page - 1) * limit;
        const dataParams = [...params, limit, offset];
        const listSql = `
            SELECT ${PARTNER_COLUMNS}
            FROM public.consignment_partners
            ${whereClause}
            ORDER BY ${sort.orderClause}
            LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}
        `;

        const { rows } = await db.query(listSql, dataParams);

        return {
            partners: rows.map(formatPartner),
            pagination: buildPaginationMeta({ page, limit, total }),
        };
    }

    async function getPartnerById(partnerId) {
        if (!isValidUuid(partnerId)) {
            throw new AppError('Format ID mitra konsinyasi harus berupa UUID yang valid.', 400);
        }

        const normalizedPartnerId = normalizeUuid(partnerId);
        const { rows } = await db.query(
            `SELECT ${PARTNER_COLUMNS}
             FROM public.consignment_partners
             WHERE id = $1`,
            [normalizedPartnerId]
        );

        const partner = rows[0];
        if (!partner) {
            throw new AppError('Mitra konsinyasi tidak ditemukan.', 404);
        }

        return formatPartner(partner);
    }

    async function createPartner({ actorId, actorSessionId, data }) {
        if (!data || typeof data !== 'object') {
            throw new AppError('Data mitra konsinyasi wajib diisi.', 400);
        }

        const partnerName = normalizeRequiredName(data.name, 'Nama mitra konsinyasi');
        if (data.is_active !== undefined && typeof data.is_active !== 'boolean') {
            throw new AppError('Status is_active wajib berupa boolean.', 400);
        }
        const isActive = data.is_active !== undefined ? data.is_active : true;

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
                allowedRoles: ['SUPERADMIN'],
            });

            const { rows: [inserted] } = await client.query(
                `INSERT INTO public.consignment_partners (name, is_active)
                 VALUES ($1, $2)
                 RETURNING ${PARTNER_COLUMNS}`,
                [partnerName, isActive]
            );

            await auditService.recordAuditLog(client, {
                actorId: actor.id,
                action: 'CONSIGNMENT_PARTNER_CREATED',
                entityType: 'CONSIGNMENT_PARTNER',
                entityId: inserted.id,
                beforeData: null,
                afterData: buildPartnerAuditSnapshot(inserted),
            });

            await client.query('COMMIT');
            inTransaction = false;

            return formatPartner(inserted);
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw mapPgConsignmentError(error);
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }
    }

    async function updatePartner({ actorId, actorSessionId, partnerId, data }) {
        if (!isValidUuid(partnerId)) {
            throw new AppError('Format ID mitra konsinyasi harus berupa UUID yang valid.', 400);
        }
        if (!data || typeof data !== 'object') {
            throw new AppError('Data pembaruan mitra konsinyasi wajib diisi.', 400);
        }

        const requestedName =
            data.name !== undefined
                ? normalizeRequiredName(data.name, 'Nama mitra konsinyasi')
                : undefined;
        if (data.is_active !== undefined && typeof data.is_active !== 'boolean') {
            throw new AppError('Status is_active wajib berupa boolean.', 400);
        }

        const normalizedPartnerId = normalizeUuid(partnerId);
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
                allowedRoles: ['SUPERADMIN'],
            });

            const { rows } = await client.query(
                `SELECT ${PARTNER_COLUMNS}
                 FROM public.consignment_partners
                 WHERE id = $1
                 FOR UPDATE`,
                [normalizedPartnerId]
            );
            const target = rows[0];

            if (!target) {
                throw new AppError('Mitra konsinyasi tidak ditemukan.', 404);
            }

            if (data.version === undefined || String(target.version) !== String(data.version)) {
                throw new AppError(
                    'Data mitra konsinyasi telah berubah oleh proses lain. Muat ulang dan coba lagi.',
                    409,
                    'STALE_VERSION'
                );
            }

            const nextName = requestedName !== undefined ? requestedName : target.name;
            const nextIsActive = data.is_active !== undefined ? data.is_active : target.is_active;

            const { rows: [updated] } = await client.query(
                `UPDATE public.consignment_partners
                 SET name = $1,
                     is_active = $2,
                     version = version + 1,
                     updated_at = now()
                 WHERE id = $3
                 RETURNING ${PARTNER_COLUMNS}`,
                [nextName, nextIsActive, normalizedPartnerId]
            );

            await auditService.recordAuditLog(client, {
                actorId: actor.id,
                action: 'CONSIGNMENT_PARTNER_UPDATED',
                entityType: 'CONSIGNMENT_PARTNER',
                entityId: updated.id,
                beforeData: buildPartnerAuditSnapshot(target),
                afterData: buildPartnerAuditSnapshot(updated),
            });

            await client.query('COMMIT');
            inTransaction = false;

            return formatPartner(updated);
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw mapPgConsignmentError(error);
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }
    }

    async function listBranches({
        page = 1,
        limit = 20,
        partnerId,
        isActive,
        search,
        sortBy = 'name',
        sortOrder = 'ASC',
    } = {}) {
        if (!Number.isInteger(page) || page < 1 || page > 10000) {
            throw new AppError('Parameter page wajib berupa bilangan bulat 1-10000.', 400);
        }
        if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
            throw new AppError('Parameter limit wajib berupa bilangan bulat 1-100.', 400);
        }
        if (isActive !== undefined && typeof isActive !== 'boolean') {
            throw new AppError('Parameter is_active wajib berupa boolean.', 400);
        }
        if (partnerId !== undefined && !isValidUuid(partnerId)) {
            throw new AppError('Format partner_id harus berupa UUID yang valid.', 400);
        }

        const normalizedDir = String(sortOrder || 'ASC').toUpperCase();
        const sort = resolveWhitelistedSort({
            sortBy,
            sortOrder,
            allowedColumns: BRANCH_SORT_COLUMNS,
            defaultSortBy: 'name',
            defaultSortOrder: 'ASC',
            tieBreakerSql: normalizedDir === 'ASC' ? 'b.id ASC' : 'b.id DESC',
        });

        const conditions = [];
        const params = [];

        if (partnerId !== undefined) {
            params.push(normalizeUuid(partnerId));
            conditions.push(`b.partner_id = $${params.length}`);
        }

        if (isActive !== undefined) {
            params.push(isActive);
            conditions.push(`b.is_active = $${params.length}`);
        }

        if (typeof search === 'string' && search.trim().length > 0) {
            params.push(`%${escapeLikePattern(search.trim())}%`);
            conditions.push(
                `(b.name ILIKE $${params.length} ESCAPE '\\' OR COALESCE(b.address, '') ILIKE $${params.length} ESCAPE '\\' OR COALESCE(b.city, '') ILIKE $${params.length} ESCAPE '\\' OR COALESCE(b.branch_code, '') ILIKE $${params.length} ESCAPE '\\')`
            );
        }

        const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
        const countSql = `
            SELECT count(*)::int AS total
            FROM public.consignment_branches b
            ${whereClause}
        `;
        const { rows: [countRow] } = await db.query(countSql, params);
        const total = countRow ? countRow.total : 0;

        const offset = (page - 1) * limit;
        const dataParams = [...params, limit, offset];
        const listSql = `
            SELECT b.version, b.id, b.partner_id, b.name, b.address, b.city, b.branch_code, b.is_active,
                   b.created_at, b.updated_at,
                   p.name AS partner_name,
                   p.is_active AS partner_is_active
            FROM public.consignment_branches b
            JOIN public.consignment_partners p ON p.id = b.partner_id
            ${whereClause}
            ORDER BY ${sort.orderClause}
            LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}
        `;

        const { rows } = await db.query(listSql, dataParams);

        return {
            branches: rows.map(formatBranch),
            pagination: buildPaginationMeta({ page, limit, total }),
        };
    }

    async function getBranchById(branchId) {
        if (!isValidUuid(branchId)) {
            throw new AppError('Format ID cabang konsinyasi harus berupa UUID yang valid.', 400);
        }

        const normalizedBranchId = normalizeUuid(branchId);
        const { rows } = await db.query(
            `SELECT b.version, b.id, b.partner_id, b.name, b.address, b.city, b.branch_code, b.is_active,
                    b.created_at, b.updated_at,
                    p.name AS partner_name,
                    p.is_active AS partner_is_active
             FROM public.consignment_branches b
             JOIN public.consignment_partners p ON p.id = b.partner_id
             WHERE b.id = $1`,
            [normalizedBranchId]
        );

        const branch = rows[0];
        if (!branch) {
            throw new AppError('Cabang konsinyasi tidak ditemukan.', 404);
        }

        return formatBranch(branch);
    }

    async function createBranch({ actorId, actorSessionId, data }) {
        if (!data || typeof data !== 'object') {
            throw new AppError('Data cabang konsinyasi wajib diisi.', 400);
        }
        if (!isValidUuid(data.partner_id)) {
            throw new AppError('Format ID mitra konsinyasi harus berupa UUID yang valid.', 400);
        }

        const partnerId = normalizeUuid(data.partner_id);
        const branchName = normalizeRequiredName(data.name, 'Nama cabang konsinyasi');
        const branchAddress = normalizeNullableText(data.address, 'Alamat cabang');
        const branchCity = normalizeNullableText(data.city, 'Kota cabang');
        const branchCode = normalizeNullableText(data.branch_code, 'Kode cabang');
        if (data.is_active !== undefined && typeof data.is_active !== 'boolean') {
            throw new AppError('Status is_active wajib berupa boolean.', 400);
        }
        const isActive = data.is_active !== undefined ? data.is_active : true;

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
                allowedRoles: ['SUPERADMIN'],
            });

            const { rows: partnerRows } = await client.query(
                `SELECT id, name, is_active
                 FROM public.consignment_partners
                 WHERE id = $1
                 FOR SHARE`,
                [partnerId]
            );
            const partner = partnerRows[0];

            if (!partner) {
                throw new AppError('Mitra konsinyasi tidak ditemukan.', 404);
            }
            if (!partner.is_active) {
                throw new AppError('Mitra konsinyasi tidak aktif.', 400);
            }

            const { rows: [inserted] } = await client.query(
                `INSERT INTO public.consignment_branches (partner_id, name, address, city, branch_code, is_active)
                 VALUES ($1, $2, $3, $4, $5, $6)
                 RETURNING ${BRANCH_COLUMNS}`,
                [partnerId, branchName, branchAddress, branchCity, branchCode, isActive]
            );

            await auditService.recordAuditLog(client, {
                actorId: actor.id,
                action: 'CONSIGNMENT_BRANCH_CREATED',
                entityType: 'CONSIGNMENT_BRANCH',
                entityId: inserted.id,
                beforeData: null,
                afterData: buildBranchAuditSnapshot(inserted),
            });

            await client.query('COMMIT');
            inTransaction = false;

            return formatBranch({
                ...inserted,
                partner_name: partner.name,
                partner_is_active: partner.is_active,
            });
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw mapPgConsignmentError(error);
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }
    }

    async function updateBranch({ actorId, actorSessionId, branchId, data }) {
        if (!isValidUuid(branchId)) {
            throw new AppError('Format ID cabang konsinyasi harus berupa UUID yang valid.', 400);
        }
        if (!data || typeof data !== 'object') {
            throw new AppError('Data pembaruan cabang konsinyasi wajib diisi.', 400);
        }

        let requestedPartnerId;
        if (data.partner_id !== undefined) {
            if (!isValidUuid(data.partner_id)) {
                throw new AppError(
                    'Format ID mitra konsinyasi harus berupa UUID yang valid.',
                    400
                );
            }
            requestedPartnerId = normalizeUuid(data.partner_id);
        }

        const requestedName =
            data.name !== undefined
                ? normalizeRequiredName(data.name, 'Nama cabang konsinyasi')
                : undefined;

        const hasAddressField =
            Object.prototype.hasOwnProperty.call(data, 'address') && data.address !== undefined;
        const requestedAddress = hasAddressField
            ? normalizeNullableText(data.address, 'Alamat cabang')
            : undefined;

        const hasCityField =
            Object.prototype.hasOwnProperty.call(data, 'city') && data.city !== undefined;
        const requestedCity = hasCityField
            ? normalizeNullableText(data.city, 'Kota cabang')
            : undefined;

        const hasBranchCodeField =
            Object.prototype.hasOwnProperty.call(data, 'branch_code') &&
            data.branch_code !== undefined;
        const requestedBranchCode = hasBranchCodeField
            ? normalizeNullableText(data.branch_code, 'Kode cabang')
            : undefined;

        if (data.is_active !== undefined && typeof data.is_active !== 'boolean') {
            throw new AppError('Status is_active wajib berupa boolean.', 400);
        }

        const normalizedBranchId = normalizeUuid(branchId);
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
                allowedRoles: ['SUPERADMIN'],
            });

            const { rows } = await client.query(
                `SELECT ${BRANCH_COLUMNS}
                 FROM public.consignment_branches
                 WHERE id = $1
                 FOR UPDATE`,
                [normalizedBranchId]
            );
            const target = rows[0];

            if (!target) {
                throw new AppError('Cabang konsinyasi tidak ditemukan.', 404);
            }

            if (data.version === undefined || String(target.version) !== String(data.version)) {
                throw new AppError(
                    'Data cabang konsinyasi telah berubah oleh proses lain. Muat ulang dan coba lagi.',
                    409,
                    'STALE_VERSION'
                );
            }

            const nextPartnerId =
                requestedPartnerId !== undefined ? requestedPartnerId : target.partner_id;
            const nextName = requestedName !== undefined ? requestedName : target.name;
            const nextAddress = hasAddressField ? requestedAddress : target.address;
            const nextCity = hasCityField ? requestedCity : target.city;
            const nextBranchCode = hasBranchCodeField ? requestedBranchCode : target.branch_code;
            const nextIsActive = data.is_active !== undefined ? data.is_active : target.is_active;
            const isReparenting = nextPartnerId !== target.partner_id;

            if (isReparenting) {
                const isReferenced = await checkBranchReferencedInFinance(
                    client,
                    normalizedBranchId
                );
                if (isReferenced) {
                    throw new AppError(
                        'Cabang konsinyasi sudah digunakan pada transaksi keuangan sehingga mitra (partner_id) tidak dapat dipindahkan. Buat cabang baru sebagai gantinya.',
                        409
                    );
                }
            }

            const { rows: partnerRows } = await client.query(
                `SELECT id, name, is_active
                 FROM public.consignment_partners
                 WHERE id = $1
                 FOR SHARE`,
                [nextPartnerId]
            );
            const partner = partnerRows[0];

            if (!partner) {
                throw new AppError('Mitra konsinyasi tidak ditemukan.', 404);
            }
            if ((isReparenting || (!target.is_active && nextIsActive)) && !partner.is_active) {
                throw new AppError('Mitra konsinyasi tidak aktif.', 400);
            }

            const { rows: [updated] } = await client.query(
                `UPDATE public.consignment_branches
                 SET partner_id = $1,
                     name = $2,
                     address = $3,
                     city = $4,
                     branch_code = $5,
                     is_active = $6,
                     version = version + 1,
                     updated_at = now()
                 WHERE id = $7
                 RETURNING ${BRANCH_COLUMNS}`,
                [
                    nextPartnerId,
                    nextName,
                    nextAddress,
                    nextCity,
                    nextBranchCode,
                    nextIsActive,
                    normalizedBranchId,
                ]
            );

            await auditService.recordAuditLog(client, {
                actorId: actor.id,
                action: 'CONSIGNMENT_BRANCH_UPDATED',
                entityType: 'CONSIGNMENT_BRANCH',
                entityId: updated.id,
                beforeData: buildBranchAuditSnapshot(target),
                afterData: buildBranchAuditSnapshot(updated),
            });

            await client.query('COMMIT');
            inTransaction = false;

            return formatBranch({
                ...updated,
                partner_name: partner.name,
                partner_is_active: partner.is_active,
            });
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw mapPgConsignmentError(error);
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }
    }

    return {
        listPartners,
        getPartnerById,
        createPartner,
        updatePartner,
        listBranches,
        getBranchById,
        createBranch,
        updateBranch,
    };
}

module.exports = {
    createConsignmentService,
    defaultCheckBranchReferencedInFinance,
};