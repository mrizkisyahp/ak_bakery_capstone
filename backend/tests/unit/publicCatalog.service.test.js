const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createPublicCatalogService } = require('../../src/services/publicCatalog.service');

const CAT_ID = '00000000-0000-4000-8000-000000000001';
const PROD_ID = '00000000-0000-4000-8000-000000000010';
const SB_ID = '00000000-0000-4000-8000-000000000020';

describe('publicCatalog.service', () => {
    it('listPublicProducts menegakkan filter D3 dan tidak memilih hpp/public_id serta mengembalikan primary_image_url null saat 0 gambar', async () => {
        const queries = [];
        const service = createPublicCatalogService({
            db: {
                query: async (sql) => {
                    queries.push(sql);
                    if (/SELECT count/.test(sql)) return { rows: [{ total: 1 }] };
                    if (/FROM public\.products p/.test(sql)) {
                        return {
                            rows: [{
                                id: PROD_ID,
                                category_id: CAT_ID,
                                category_name: 'Roti',
                                name: 'Roti Tawar',
                                retail_price: '18000.00',
                                description: 'Empuk',
                                composition: 'Tepung',
                            }],
                        };
                    }
                    return { rows: [] };
                },
            },
        });

        const res = await service.listPublicProducts({});
        assert.equal(res.products.length, 1);
        assert.equal(res.products[0].primary_image_url, null);
        assert.equal('hpp' in res.products[0], false);
        assert.equal('public_id' in res.products[0], false);
        assert.match(queries[0], /p\.is_active = true[\s\S]*p\.is_published = true[\s\S]*p\.can_sell_individually = true/);
        assert.equal(/\bhpp\b|\bpackaging_cost\b|\bpublic_id\b/.test(queries.join('\n')), false);
    });

    it('listPublicSnackboxes menegakkan >=1 komponen aktif, hitung suggested_retail_price, dan bebas packaging_cost/hpp', async () => {
        const queries = [];
        const service = createPublicCatalogService({
            db: {
                query: async (sql) => {
                    queries.push(sql);
                    if (/SELECT count/.test(sql)) return { rows: [{ total: 1 }] };
                    if (/FROM public\.snackboxes s/.test(sql)) {
                        return { rows: [{ id: SB_ID, name: 'Paket Hemat', description: 'Enak' }] };
                    }
                    if (/FROM public\.snackbox_items si/.test(sql)) {
                        return {
                            rows: [{
                                snackbox_id: SB_ID,
                                product_id: PROD_ID,
                                quantity: 2,
                                product_name: 'Roti Tawar',
                                product_retail_price: '18000.00',
                            }],
                        };
                    }
                    return { rows: [] };
                },
            },
        });

        const res = await service.listPublicSnackboxes({});
        assert.equal(res.snackboxes.length, 1);
        assert.equal(res.snackboxes[0].suggested_retail_price, '36000.00');
        assert.equal(res.snackboxes[0].primary_image_url, null);
        assert.equal('packaging_cost' in res.snackboxes[0], false);
        assert.equal('estimated_hpp' in res.snackboxes[0], false);
        assert.equal(/\bhpp\b|\bpackaging_cost\b|\bpublic_id\b/.test(queries.join('\n')), false);
    });

    it('listPublicBestSellers memvalidasi limit 1..10 & windowDays 7..365 serta memakai rolling window tanpa membocorkan hpp/qty/omzet', async () => {
        const queries = [];
        const service = createPublicCatalogService({
            db: {
                query: async (sql, params) => {
                    queries.push({ sql, params });
                    if (/FROM recent_sales rs/.test(sql)) {
                        return {
                            rows: [
                                {
                                    id: PROD_ID,
                                    category_id: CAT_ID,
                                    category_name: 'Roti Manis',
                                    name: 'Double Choco',
                                    retail_price: '12000.00',
                                    description: 'Lumer',
                                    composition: 'Tepung, Cokelat',
                                },
                            ],
                        };
                    }
                    return { rows: [] };
                },
            },
        });

        await assert.rejects(() => service.listPublicBestSellers({ limit: 0 }), { statusCode: 400 });
        await assert.rejects(() => service.listPublicBestSellers({ limit: 11 }), { statusCode: 400 });
        await assert.rejects(() => service.listPublicBestSellers({ windowDays: 6 }), { statusCode: 400 });
        await assert.rejects(() => service.listPublicBestSellers({ windowDays: 366 }), { statusCode: 400 });

        const res = await service.listPublicBestSellers({ limit: 2, windowDays: 30 });
        assert.equal(res.products.length, 1);
        assert.equal(res.products[0].name, 'Double Choco');
        assert.equal('hpp' in res.products[0], false);
        assert.equal('total_sold' in res.products[0], false);
        assert.equal('revenue' in res.products[0], false);
        assert.deepEqual(queries[0].params, [2, 30]);
        assert.match(queries[0].sql, /WITH latest_sale AS/);
        assert.match(queries[0].sql, /recent_sales AS/);
        assert.match(queries[0].sql, /s\.status = 'POSTED'/);
        assert.match(queries[0].sql, /s\.transaction_date >=/);
        assert.match(queries[0].sql, /p\.is_active = true[\s\S]*p\.is_published = true[\s\S]*p\.can_sell_individually = true/);
    });

    it('listPublicSnackboxItems memvalidasi pagination & mengembalikan hanya metadata item publik tanpa harga/HPP', async () => {
        const queries = [];
        const service = createPublicCatalogService({
            db: {
                query: async (sql) => {
                    queries.push(sql);
                    if (/SELECT count/.test(sql)) return { rows: [{ total: 1 }] };
                    if (/FROM public\.products p/.test(sql)) {
                        return {
                            rows: [
                                {
                                    id: PROD_ID,
                                    category_id: CAT_ID,
                                    category_name: 'Kue Basah',
                                    name: 'Lemper Ayam',
                                    description: 'Gurih',
                                    composition: 'Beras ketan, ayam',
                                },
                            ],
                        };
                    }
                    return { rows: [] };
                },
            },
        });

        await assert.rejects(() => service.listPublicSnackboxItems({ page: 0 }), { statusCode: 400 });
        await assert.rejects(() => service.listPublicSnackboxItems({ limit: 101 }), { statusCode: 400 });

        const res = await service.listPublicSnackboxItems({});
        assert.equal(res.items.length, 1);
        assert.equal(res.items[0].name, 'Lemper Ayam');
        assert.equal(res.items[0].primary_image_url, null);
        assert.equal('hpp' in res.items[0], false);
        assert.equal('retail_price' in res.items[0], false);
        assert.equal('product_code' in res.items[0], false);
        assert.match(queries[0], /p\.can_sell_individually = false/);
    });
});
