const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createProductService } = require('../../src/services/product.service');

const OWNER_ID = '00000000-0000-4000-8000-000000000001';
const ADMIN_ID = '00000000-0000-4000-8000-000000000002';
const SESSION_ID = '00000000-0000-4000-8000-000000000003';
const CAT_ID = '00000000-0000-4000-8000-000000000010';
const PROD_ID = '00000000-0000-4000-8000-000000000020';

describe('product.service', () => {
    it('createProduct menyetel app.current_actor_id transaction-local dan menolak kategori nonaktif', async () => {
        const executedSql = [];
        const auditCalls = [];

        const client = {
            query: async (sql, params) => {
                executedSql.push({ sql, params });
                if (/^BEGIN|^COMMIT|^ROLLBACK/.test(sql)) return { rows: [] };
                if (/FROM public\.users/.test(sql)) return { rows: [{ id: OWNER_ID, role: 'SUPERADMIN', is_active: true }] };
                if (/FROM public\.user_sessions/.test(sql) && /FOR SHARE/.test(sql)) return { rows: [{ id: SESSION_ID, revoked_at: null }] };
                if (/is_unexpired/.test(sql)) return { rows: [{ is_unexpired: true }] };
                if (/FROM public\.product_categories/.test(sql)) return { rows: [{ id: CAT_ID, name: 'Roti', is_active: true }] };
                if (/INSERT INTO public\.products/.test(sql)) {
                    return {
                        rows: [{
                            version: '1',
                            id: PROD_ID,
                            product_category_id: CAT_ID,
                            name: 'Roti Sourdough',
                            retail_price: '35000.00',
                            hpp: '15000.00',
                            is_active: true,
                            can_sell_individually: true,
                            description: null,
                            composition: null,
                            is_published: false,
                            created_at: new Date(),
                            updated_at: new Date(),
                        }],
                    };
                }
                return { rows: [] };
            },
            release: () => {},
        };

        const service = createProductService({
            db: { query: async () => ({ rows: [] }), pool: { connect: async () => client } },
            auditService: { recordAuditLog: async (_c, entry) => auditCalls.push(entry) },
        });

        const product = await service.createProduct({
            actorId: OWNER_ID,
            actorSessionId: SESSION_ID,
            data: {
                product_category_id: CAT_ID,
                name: 'Roti Sourdough',
                retail_price: 35000,
                hpp: 15000,
            },
        });

        assert.equal(product.hpp, '15000.00');
        assert.equal(auditCalls[0].action, 'PRODUCT_CREATED');
        const setConfigCall = executedSql.find((entry) => /set_config\('app\.current_actor_id', \$1, true\)/.test(entry.sql));
        assert.ok(setConfigCall);
        assert.deepEqual(setConfigCall.params, [OWNER_ID]);
        assert.equal(
            executedSql.some((entry) => /INSERT INTO public\.product_price_histories/.test(entry.sql)),
            false
        );

        const inactiveCatClient = {
            ...client,
            query: async (sql, params) => {
                if (/FROM public\.product_categories/.test(sql)) return { rows: [{ id: CAT_ID, name: 'Roti', is_active: false }] };
                return client.query(sql, params);
            },
        };
        const inactiveService = createProductService({
            db: { query: async () => ({ rows: [] }), pool: { connect: async () => inactiveCatClient } },
            auditService: { recordAuditLog: async () => {} },
        });

        await assert.rejects(
            () =>
                inactiveService.createProduct({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    data: {
                        product_category_id: CAT_ID,
                        name: 'Roti Baru',
                        retail_price: 10000,
                        hpp: 5000,
                    },
                }),
            (err) => err.statusCode === 400
        );
    });

    it('updateProduct role ADMIN hanya boleh ubah field CMS tanpa membocorkan hpp dan menolak field master dengan 403', async () => {
        const executedSql = [];
        const client = {
            query: async (sql, params) => {
                executedSql.push(sql);
                if (/^BEGIN|^COMMIT|^ROLLBACK/.test(sql)) return { rows: [] };
                if (/FROM public\.users/.test(sql)) return { rows: [{ id: ADMIN_ID, role: 'ADMIN', is_active: true }] };
                if (/FROM public\.user_sessions/.test(sql) && /FOR SHARE/.test(sql)) return { rows: [{ id: SESSION_ID, revoked_at: null }] };
                if (/is_unexpired/.test(sql)) return { rows: [{ is_unexpired: true }] };
                if (/FROM public\.products/.test(sql) && /FOR UPDATE/.test(sql)) {
                    return {
                        rows: [{
                            version: '1',
                            id: PROD_ID,
                            product_category_id: CAT_ID,
                            name: 'Roti Tawar',
                            retail_price: '20000.00',
                            is_active: true,
                            can_sell_individually: true,
                            description: 'Lama',
                            composition: 'Tepung',
                            is_published: false,
                            created_at: new Date(),
                            updated_at: new Date(),
                        }],
                    };
                }
                if (/UPDATE public\.products/.test(sql)) {
                    return {
                        rows: [{
                            version: '2',
                            id: PROD_ID,
                            product_category_id: CAT_ID,
                            name: 'Roti Tawar',
                            retail_price: '20000.00',
                            is_active: true,
                            can_sell_individually: true,
                            description: params[0],
                            composition: params[1],
                            is_published: params[2],
                            created_at: new Date(),
                            updated_at: new Date(),
                        }],
                    };
                }
                if (/FROM public\.product_categories/.test(sql)) {
                    return { rows: [{ category_name: 'Roti', category_is_active: true }] };
                }
                return { rows: [] };
            },
            release: () => {},
        };

        const service = createProductService({
            db: { query: async () => ({ rows: [] }), pool: { connect: async () => client } },
            auditService: { recordAuditLog: async () => {} },
        });

        await assert.rejects(
            () =>
                service.updateProduct({
                    actorId: ADMIN_ID,
                    actorSessionId: SESSION_ID,
                    productId: PROD_ID,
                    data: { retail_price: '25000.00', version: 1 },
                }),
            (err) => err.statusCode === 403
        );

        const updated = await service.updateProduct({
            actorId: ADMIN_ID,
            actorSessionId: SESSION_ID,
            productId: PROD_ID,
            data: { description: 'Deskripsi Baru', is_published: true, version: 1 },
        });

        assert.equal(Object.prototype.hasOwnProperty.call(updated, 'hpp'), false);
        assert.equal(updated.description, 'Deskripsi Baru');
        assert.equal(updated.is_published, true);
        assert.equal(updated.version, 2);
        assert.equal(
            executedSql.some((sql) => /set_config/.test(sql)),
            false
        );
    });

    it('listProducts dan getProductById menolak SPG dan tidak memilih/mengembalikan hpp untuk ADMIN', async () => {
        const queries = [];
        const service = createProductService({
            db: {
                query: async (sql) => {
                    queries.push(sql);
                    if (/SELECT count/.test(sql)) return { rows: [{ total: 1 }] };
                    return {
                        rows: [{
                            version: '1',
                            id: PROD_ID,
                            product_category_id: CAT_ID,
                            category_name: 'Roti',
                            category_is_active: true,
                            primary_image_url: 'https://cdn.example/roti.webp',
                            name: 'Roti Tawar',
                            retail_price: '20000.00',
                            is_active: true,
                            can_sell_individually: true,
                            description: null,
                            composition: null,
                            is_published: true,
                            created_at: new Date(),
                            updated_at: new Date(),
                        }],
                    };
                },
                pool: { connect: async () => { throw new Error('unexpected'); } },
            },
        });

        await assert.rejects(
            () => service.getProductById({ actorRole: 'SPG', productId: PROD_ID }),
            (err) => err.statusCode === 403
        );

        const listResult = await service.listProducts({ actorRole: 'ADMIN' });
        assert.equal(listResult.products.length, 1);
        assert.equal(listResult.products[0].primary_image_url, 'https://cdn.example/roti.webp');
        assert.equal('hpp' in listResult.products[0], false);
        assert.equal(/p\.hpp/.test(queries[1]), false);

        await assert.rejects(
            () =>
                service.createProduct({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    data: {
                        product_category_id: CAT_ID,
                        name: '   ',
                        retail_price: 10000,
                        hpp: 5000,
                    },
                }),
            (err) => err.statusCode === 400
        );
    });

    it('product_code: normalisasi UPPERCASE, tolak duplikat 23505 (409), dan larang ADMIN mengubah product_code (403)', async () => {
        const auditCalls = [];
        const baseClient = {
            query: async (sql) => {
                if (/^BEGIN|^COMMIT|^ROLLBACK/.test(sql)) return { rows: [] };
                if (/FROM public\.users/.test(sql)) return { rows: [{ id: OWNER_ID, role: 'SUPERADMIN', is_active: true }] };
                if (/FROM public\.user_sessions/.test(sql) && /FOR SHARE/.test(sql)) return { rows: [{ id: SESSION_ID, revoked_at: null }] };
                if (/is_unexpired/.test(sql)) return { rows: [{ is_unexpired: true }] };
                if (/FROM public\.product_categories/.test(sql)) return { rows: [{ id: CAT_ID, name: 'Roti', is_active: true }] };
                if (/INSERT INTO public\.products/.test(sql)) {
                    return {
                        rows: [{
                            version: '1',
                            id: PROD_ID,
                            product_category_id: CAT_ID,
                            product_code: 'P001',
                            name: 'Cranberry Sourdough',
                            retail_price: '16800.00',
                            hpp: '5900.00',
                            is_active: true,
                            can_sell_individually: true,
                            description: null,
                            composition: null,
                            is_published: false,
                            created_at: new Date(),
                            updated_at: new Date(),
                        }],
                    };
                }
                return { rows: [] };
            },
            release: () => {},
        };

        const service = createProductService({
            db: { query: async () => ({ rows: [] }), pool: { connect: async () => baseClient } },
            auditService: { recordAuditLog: async (_c, entry) => auditCalls.push(entry) },
        });

        const created = await service.createProduct({
            actorId: OWNER_ID,
            actorSessionId: SESSION_ID,
            data: {
                product_category_id: CAT_ID,
                product_code: ' p001 ',
                name: 'Cranberry Sourdough',
                retail_price: 16800,
                hpp: 5900,
            },
        });
        assert.equal(created.product_code, 'P001');
        assert.equal(auditCalls[0].afterData.product_code, 'P001');

        const dupClient = {
            ...baseClient,
            query: async (sql) => {
                if (/INSERT INTO public\.products/.test(sql)) {
                    const err = new Error('duplicate key');
                    err.code = '23505';
                    err.constraint = 'uq_products_product_code_ci';
                    throw err;
                }
                return baseClient.query(sql);
            },
        };
        const dupService = createProductService({
            db: { query: async () => ({ rows: [] }), pool: { connect: async () => dupClient } },
            auditService: { recordAuditLog: async () => {} },
        });
        await assert.rejects(
            () =>
                dupService.createProduct({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    data: {
                        product_category_id: CAT_ID,
                        product_code: 'p001',
                        name: 'Duplikat',
                        retail_price: 10000,
                        hpp: 4000,
                    },
                }),
            (err) => err.statusCode === 409 && /product_code/i.test(err.message)
        );

        const adminClient = {
            query: async (sql) => {
                if (/^BEGIN|^COMMIT|^ROLLBACK/.test(sql)) return { rows: [] };
                if (/FROM public\.users/.test(sql)) return { rows: [{ id: ADMIN_ID, role: 'ADMIN', is_active: true }] };
                if (/FROM public\.user_sessions/.test(sql) && /FOR SHARE/.test(sql)) return { rows: [{ id: SESSION_ID, revoked_at: null }] };
                if (/is_unexpired/.test(sql)) return { rows: [{ is_unexpired: true }] };
                return { rows: [] };
            },
            release: () => {},
        };
        const adminService = createProductService({
            db: { query: async () => ({ rows: [] }), pool: { connect: async () => adminClient } },
            auditService: { recordAuditLog: async () => {} },
        });
        await assert.rejects(
            () =>
                adminService.updateProduct({
                    actorId: ADMIN_ID,
                    actorSessionId: SESSION_ID,
                    productId: PROD_ID,
                    data: { product_code: 'P999', version: 1 },
                }),
            (err) => err.statusCode === 403
        );
    });
});
