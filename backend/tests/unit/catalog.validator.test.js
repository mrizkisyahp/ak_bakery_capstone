const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
    createProductCategorySchema,
    updateProductCategorySchema,
    listProductCategoriesQuerySchema,
    createProductSchema,
    updateProductSchema,
    listProductsQuerySchema,
    listProductPriceHistoriesQuerySchema,
} = require('../../src/validators/catalog.validator');

const CAT_ID = '00000000-0000-4000-8000-000000000001';

describe('catalog.validator', () => {
    it('memvalidasi skema kategori produk dan menolak field asing / version kosong', () => {
        const created = createProductCategorySchema.validate({ name: '  Roti Manis  ' });
        assert.equal(created.error, undefined);
        assert.equal(created.value.name, 'Roti Manis');
        assert.equal(created.value.is_active, true);

        const unknownCreate = createProductCategorySchema.validate({ name: 'Roti', extra: 1 });
        assert.ok(unknownCreate.error);

        const missingVersion = updateProductCategorySchema.validate({ name: 'Roti Baru' });
        assert.ok(missingVersion.error);

        const emptyUpdate = updateProductCategorySchema.validate({ version: 1 });
        assert.ok(emptyUpdate.error);

        const validUpdate = updateProductCategorySchema.validate({ is_active: false, version: 2 });
        assert.equal(validUpdate.error, undefined);

        const validQuery = listProductCategoriesQuerySchema.validate({});
        assert.equal(validQuery.error, undefined);
        assert.equal(validQuery.value.sort_by, 'name');
        assert.equal(validQuery.value.sort_order, 'asc');
    });

    it('memvalidasi skema produk, normalisasi nullable text & uang, serta menolak sort_by=hpp', () => {
        const created = createProductSchema.validate({
            product_category_id: CAT_ID.toUpperCase(),
            name: '  Croissant Cokelat ',
            retail_price: 25000,
            hpp: '12500.5',
            description: '   ',
            composition: null,
        });
        assert.equal(created.error, undefined);
        assert.equal(created.value.product_category_id, CAT_ID);
        assert.equal(created.value.retail_price, '25000.00');
        assert.equal(created.value.hpp, '12500.50');
        assert.equal(created.value.description, null);
        assert.equal(created.value.composition, null);
        assert.equal(created.value.is_published, false);

        const invalidMoney = createProductSchema.validate({
            product_category_id: CAT_ID,
            name: 'Roti',
            retail_price: 100.999,
            hpp: 50,
        });
        assert.ok(invalidMoney.error);

        const updateNoVersion = updateProductSchema.validate({ name: 'Baru' });
        assert.ok(updateNoVersion.error);

        const updateValid = updateProductSchema.validate({
            description: 'Deskripsi baru',
            composition: '',
            is_published: true,
            version: 1,
        });
        assert.equal(updateValid.error, undefined);
        assert.equal(updateValid.value.composition, null);

        const hppSortRejected = listProductsQuerySchema.validate({ sort_by: 'hpp' });
        assert.ok(hppSortRejected.error);
    });

    it('memvalidasi query histori harga termasuk batas tanggal WIB from_date <= to_date', () => {
        const valid = listProductPriceHistoriesQuerySchema.validate({
            from_date: '2026-05-01',
            to_date: '2026-05-31',
            sort_order: 'ASC',
        });
        assert.equal(valid.error, undefined);
        assert.equal(valid.value.sort_order, 'asc');

        const reversedRange = listProductPriceHistoriesQuerySchema.validate({
            from_date: '2026-06-01',
            to_date: '2026-05-01',
        });
        assert.ok(reversedRange.error);

        const invalidCalendar = listProductPriceHistoriesQuerySchema.validate({
            from_date: '2026-02-29',
        });
        assert.ok(invalidCalendar.error);
    });
});
