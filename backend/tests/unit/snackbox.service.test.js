const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
    SNACKBOX_VERSION_BASIS,
    computeSuggestedRetailPrice,
    computeEstimatedHpp,
    createSnackboxService,
} = require('../../src/services/snackbox.service');

const OWNER_ID = '00000000-0000-4000-8000-000000000001';
const ADMIN_ID = '00000000-0000-4000-8000-000000000002';
const SESSION_ID = '00000000-0000-4000-8000-000000000003';
const SB_ID = '00000000-0000-4000-8000-000000000010';
const VER_1 = '00000000-0000-4000-8000-000000000101';
const PROD_A = '00000000-0000-4000-8000-000000000021';
const PROD_B = '00000000-0000-4000-8000-000000000022';

describe('snackbox.service', () => {
    it('menghitung suggested_retail_price dan estimated_hpp secara eksak dalam BigInt cents', () => {
        const items = [
            { quantity: 2, product_retail_price: '12500.05', product_hpp: '6000.10' },
            { quantity: 3, product_retail_price: '5000.25', product_hpp: '2500.15' },
        ];
        assert.equal(computeSuggestedRetailPrice(items), '40000.85');
        assert.equal(computeEstimatedHpp('2500.50', items), '22001.15');
    });

    it('updateSnackbox tidak membuat versi baru bila packaging_cost dan komposisi tidak berubah, serta menolak field master oleh ADMIN', async () => {
        let versionInsertCount = 0;
        const client = {
            query: async (sql, params) => {
                if (/^BEGIN|^COMMIT|^ROLLBACK/.test(sql)) return { rows: [] };
                if (/FROM public\.users/.test(sql)) return { rows: [{ id: OWNER_ID, role: 'SUPERADMIN', is_active: true }] };
                if (/FROM public\.user_sessions/.test(sql) && /FOR SHARE/.test(sql)) return { rows: [{ id: SESSION_ID, revoked_at: null }] };
                if (/is_unexpired/.test(sql)) return { rows: [{ is_unexpired: true }] };
                if (/FROM public\.snackboxes/.test(sql) && /FOR UPDATE/.test(sql)) {
                    return {
                        rows: [{
                            version: '1',
                            id: SB_ID,
                            name: 'Paket A',
                            packaging_cost: '2500.00',
                            is_active: true,
                            is_published: false,
                            description: null,
                            created_at: new Date(),
                            updated_at: new Date(),
                        }],
                    };
                }
                if (/FROM public\.snackbox_items/.test(sql) && !/JOIN public\.products/.test(sql)) {
                    return {
                        rows: [
                            { product_id: PROD_A, quantity: 2 },
                            { product_id: PROD_B, quantity: 1 },
                        ],
                    };
                }
                if (/FROM public\.products/.test(sql)) {
                    return {
                        rows: [
                            { id: PROD_A, name: 'Roti A', retail_price: '10000.00', hpp: '4000.00', is_active: true, can_sell_individually: true },
                            { id: PROD_B, name: 'Kue B', retail_price: '5000.00', hpp: '2000.00', is_active: true, can_sell_individually: false },
                        ],
                    };
                }
                if (/UPDATE public\.snackboxes/.test(sql)) {
                    return {
                        rows: [{
                            version: '2',
                            id: SB_ID,
                            name: params[0],
                            packaging_cost: params[1],
                            is_active: params[2],
                            is_published: params[3],
                            description: params[4],
                            created_at: new Date(),
                            updated_at: new Date(),
                        }],
                    };
                }
                if (/INSERT INTO public\.snackbox_versions/.test(sql)) {
                    versionInsertCount += 1;
                    return { rows: [{ id: VER_1 }] };
                }
                if (/FROM public\.snackbox_items si/.test(sql)) {
                    return {
                        rows: [
                            { snackbox_id: SB_ID, product_id: PROD_A, quantity: 2, product_name: 'Roti A', product_retail_price: '10000.00', product_hpp: '4000.00', product_is_active: true, can_sell_individually: true },
                            { snackbox_id: SB_ID, product_id: PROD_B, quantity: 1, product_name: 'Kue B', product_retail_price: '5000.00', product_hpp: '2000.00', product_is_active: true, can_sell_individually: false },
                        ],
                    };
                }
                return { rows: [] };
            },
            release: () => {},
        };

        const service = createSnackboxService({
            db: { query: async () => ({ rows: [] }), pool: { connect: async () => client } },
            auditService: { recordAuditLog: async () => {} },
        });

        const updated = await service.updateSnackbox({
            actorId: OWNER_ID,
            actorSessionId: SESSION_ID,
            snackboxId: SB_ID,
            data: {
                packaging_cost: 2500,
                is_published: true,
                items: [
                    { product_id: PROD_B, quantity: 1 },
                    { product_id: PROD_A, quantity: 2 },
                ],
                version: 1,
            },
        });
        assert.equal(versionInsertCount, 0);
        assert.equal(updated.suggested_retail_price, '25000.00');
        assert.equal(updated.estimated_hpp, '12500.00');
        assert.equal(updated.is_sellable, true);

        const adminClient = {
            ...client,
            query: async (sql, params) => {
                if (/FROM public\.users/.test(sql)) return { rows: [{ id: ADMIN_ID, role: 'ADMIN', is_active: true }] };
                return client.query(sql, params);
            },
        };
        const adminService = createSnackboxService({
            db: { query: async () => ({ rows: [] }), pool: { connect: async () => adminClient } },
            auditService: { recordAuditLog: async () => {} },
        });

        await assert.rejects(
            () =>
                adminService.updateSnackbox({
                    actorId: ADMIN_ID,
                    actorSessionId: SESSION_ID,
                    snackboxId: SB_ID,
                    data: { packaging_cost: 3000, version: 1 },
                }),
            (err) => err.statusCode === 403
        );
    });

    it('listSnackboxVersions menolak non-SUPERADMIN (403) dan getSnackboxById menyembunyikan packaging_cost/hpp untuk ADMIN', async () => {
        const executed = [];
        const service = createSnackboxService({
            db: {
                query: async (sql) => {
                    executed.push(sql);
                    if (/FROM public\.snackboxes/.test(sql)) {
                        return {
                            rows: [{
                                version: '1',
                                id: SB_ID,
                                name: 'Paket A',
                                is_active: true,
                                is_published: true,
                                description: null,
                                primary_image_url: 'https://cdn.example/paket-a.webp',
                                created_at: new Date(),
                                updated_at: new Date(),
                            }],
                        };
                    }
                    return {
                        rows: [{
                            snackbox_id: SB_ID,
                            product_id: PROD_B,
                            quantity: 2,
                            product_name: 'Kue B',
                            product_retail_price: '5000.00',
                            product_is_active: true,
                            can_sell_individually: false,
                        }],
                    };
                },
                pool: { connect: async () => { throw new Error('unexpected'); } },
            },
        });

        await assert.rejects(
            () => service.listSnackboxVersions({ actorRole: 'ADMIN', snackboxId: SB_ID }),
            (err) => err.statusCode === 403
        );

        const adminDetail = await service.getSnackboxById({ actorRole: 'ADMIN', snackboxId: SB_ID });
        assert.equal(adminDetail.primary_image_url, 'https://cdn.example/paket-a.webp');
        assert.equal('packaging_cost' in adminDetail, false);
        assert.equal('estimated_hpp' in adminDetail, false);
        assert.equal('hpp' in adminDetail.items[0], false);
        assert.equal(adminDetail.suggested_retail_price, '10000.00');
        assert.equal(/packaging_cost|p\.hpp/.test(executed.join('\n')), false);
    });

    it('resolveSnackboxVersionForDate dan assertSnackboxSellable menegakkan tanggal WIB dan komponen aktif', async () => {
        let mode = 'date';
        const service = createSnackboxService();
        const queryable = {
            query: async (sql) => {
                if (/effective_at < \$2::timestamptz/.test(sql)) {
                    if (mode === 'date') {
                        return { rows: [{ id: VER_1, snackbox_id: SB_ID, packaging_cost: '2000.00', effective_at: new Date('2026-05-10T10:00:00+07:00') }] };
                    }
                    return { rows: [] };
                }
                if (/FROM public\.snackbox_versions/.test(sql)) {
                    return { rows: [{ id: VER_1, snackbox_id: SB_ID, packaging_cost: '1500.00', effective_at: new Date('2026-05-12T10:00:00+07:00') }] };
                }
                if (/FROM public\.snackbox_version_items/.test(sql)) {
                    return {
                        rows: [{ product_id: PROD_A, quantity: 2, product_name: 'Roti', product_is_active: true, product_retail_price: '10000.00' }],
                    };
                }
                if (/FROM public\.snackboxes/.test(sql)) {
                    return { rows: [{ id: SB_ID, name: 'Paket', is_active: true, is_published: true, version: '1' }] };
                }
                if (/FROM public\.snackbox_items/.test(sql)) {
                    return { rows: [{ product_id: PROD_B, quantity: 1, product_name: 'Nonaktif', product_is_active: false }] };
                }
                return { rows: [] };
            },
        };

        const dateRes = await service.resolveSnackboxVersionForDate(queryable, {
            snackboxId: SB_ID,
            businessDate: '2026-05-10',
        });
        assert.equal(dateRes.version_basis, SNACKBOX_VERSION_BASIS.HISTORY_DATE);

        mode = 'fallback';
        const fallbackRes = await service.resolveSnackboxVersionForDate(queryable, {
            snackboxId: SB_ID,
            businessDate: '2026-05-01',
        });
        assert.equal(fallbackRes.version_basis, SNACKBOX_VERSION_BASIS.INITIAL_FALLBACK);

        await assert.rejects(
            () => service.assertSnackboxSellable(queryable, { snackboxId: SB_ID }),
            (err) => err.statusCode === 400
        );
    });
});
