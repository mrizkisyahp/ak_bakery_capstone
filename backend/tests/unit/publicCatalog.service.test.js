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
});
