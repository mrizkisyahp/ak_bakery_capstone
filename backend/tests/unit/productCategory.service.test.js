const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createProductCategoryService } = require('../../src/services/productCategory.service');

const OWNER_ID = '00000000-0000-4000-8000-000000000001';
const SESSION_ID = '00000000-0000-4000-8000-000000000002';
const CAT_ID = '00000000-0000-4000-8000-000000000010';

function createMockTxPool({ actorRow = { id: OWNER_ID, role: 'SUPERADMIN', is_active: true }, handlers }) {
    const released = [];
    const client = {
        query: async (sql, params) => {
            if (/^BEGIN|^COMMIT|^ROLLBACK/.test(sql)) return { rows: [] };
            if (/FROM public\.users/.test(sql)) {
                return { rows: actorRow ? [actorRow] : [] };
            }
            if (/FROM public\.user_sessions/.test(sql) && /FOR SHARE/.test(sql)) {
                return { rows: [{ id: SESSION_ID, revoked_at: null }] };
            }
            if (/is_unexpired/.test(sql)) {
                return { rows: [{ is_unexpired: true }] };
            }
            return handlers(sql, params);
        },
        release: (err) => released.push(err || null),
    };

    return {
        released,
        db: {
            query: async () => ({ rows: [] }),
            pool: { connect: async () => client },
        },
    };
}

describe('productCategory.service', () => {
    it('createCategory memetakan duplikat case-insensitive (23505) menjadi 409 dan mencatat audit log', async () => {
        const auditCalls = [];
        const { db, released } = createMockTxPool({
            handlers: async (sql) => {
                if (/INSERT INTO public\.product_categories/.test(sql)) {
                    return {
                        rows: [{
                            id: CAT_ID,
                            name: 'Roti Manis',
                            is_active: true,
                            version: '1',
                            created_at: new Date(),
                            updated_at: new Date(),
                        }],
                    };
                }
                return { rows: [] };
            },
        });

        const service = createProductCategoryService({
            db,
            auditService: {
                recordAuditLog: async (_client, entry) => {
                    auditCalls.push(entry);
                },
            },
        });

        const created = await service.createCategory({
            actorId: OWNER_ID,
            actorSessionId: SESSION_ID,
            data: { name: 'Roti Manis', is_active: true },
        });
        assert.equal(created.version, 1);
        assert.equal(auditCalls.length, 1);
        assert.equal(auditCalls[0].action, 'PRODUCT_CATEGORY_CREATED');
        assert.equal(released.length, 1);

        const conflictDb = createMockTxPool({
            handlers: async () => {
                const err = new Error('duplicate');
                err.code = '23505';
                err.constraint = 'uq_product_categories_name_ci';
                throw err;
            },
        });
        const conflictService = createProductCategoryService({
            db: conflictDb.db,
            auditService: { recordAuditLog: async () => {} },
        });

        await assert.rejects(
            () =>
                conflictService.createCategory({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    data: { name: 'roti manis' },
                }),
            (err) => err.statusCode === 409
        );
    });

    it('updateCategory memeriksa optimistic lock version dan menolak actor non-SUPERADMIN', async () => {
        const mismatchMock = createMockTxPool({
            handlers: async () => ({
                rows: [{ id: CAT_ID, name: 'Roti', is_active: true, version: '3', created_at: new Date(), updated_at: new Date() }],
            }),
        });
        const service = createProductCategoryService({
            db: mismatchMock.db,
            auditService: { recordAuditLog: async () => {} },
        });

        await assert.rejects(
            () =>
                service.updateCategory({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    categoryId: CAT_ID,
                    data: { name: 'Roti Baru', version: 2 },
                }),
            (err) => err.statusCode === 409
        );

        const adminMock = createMockTxPool({
            actorRow: { id: OWNER_ID, role: 'ADMIN', is_active: true },
            handlers: async () => ({ rows: [] }),
        });
        const adminService = createProductCategoryService({
            db: adminMock.db,
            auditService: { recordAuditLog: async () => {} },
        });

        await assert.rejects(
            () =>
                adminService.updateCategory({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    categoryId: CAT_ID,
                    data: { name: 'Roti Baru', version: 1 },
                }),
            (err) => err.statusCode === 403
        );
    });

    it('deleteCategory memetakan FK RESTRICT (23503) ke 409', async () => {
        const fkMock = createMockTxPool({
            handlers: async (sql) => {
                if (/FOR UPDATE/.test(sql)) {
                    return { rows: [{ id: CAT_ID, name: 'Roti', is_active: true, version: '1', created_at: new Date(), updated_at: new Date() }] };
                }
                if (/DELETE FROM public\.product_categories/.test(sql)) {
                    const err = new Error('fk');
                    err.code = '23503';
                    throw err;
                }
                return { rows: [] };
            },
        });
        const service = createProductCategoryService({
            db: fkMock.db,
            auditService: { recordAuditLog: async () => {} },
        });

        await assert.rejects(
            () =>
                service.deleteCategory({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    categoryId: CAT_ID,
                }),
            (err) => err.statusCode === 409
        );
    });

    it('createCategory melakukan trim name dan menolak nama spasi saja atau UUID actor tidak valid', async () => {
        let capturedName;
        const mock = createMockTxPool({
            handlers: async (sql, params) => {
                if (/INSERT INTO public\.product_categories/.test(sql)) {
                    capturedName = params[0];
                    return {
                        rows: [{
                            id: CAT_ID,
                            name: capturedName,
                            is_active: true,
                            version: '1',
                            created_at: new Date(),
                            updated_at: new Date(),
                        }],
                    };
                }
                return { rows: [] };
            },
        });
        const service = createProductCategoryService({
            db: mock.db,
            auditService: { recordAuditLog: async () => {} },
        });

        const created = await service.createCategory({
            actorId: OWNER_ID,
            actorSessionId: SESSION_ID,
            data: { name: '  Roti Gandum  ' },
        });
        assert.equal(capturedName, 'Roti Gandum');
        assert.equal(created.name, 'Roti Gandum');

        await assert.rejects(
            () =>
                service.createCategory({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    data: { name: '   ' },
                }),
            (err) => err.statusCode === 400
        );

        await assert.rejects(
            () =>
                service.createCategory({
                    actorId: 'not-a-uuid',
                    actorSessionId: SESSION_ID,
                    data: { name: 'Valid' },
                }),
            (err) => err.statusCode === 401
        );
    });
});
