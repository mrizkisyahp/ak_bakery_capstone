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

    it('memvalidasi dan menormalisasi product_code opsional pada create & update produk', () => {
        const validCreate = createProductSchema.validate({
            product_category_id: '00000000-0000-4000-8000-000000000010',
            product_code: ' p001 ',
            name: 'Cranberry Cheese Sourdough',
            retail_price: 16800,
            hpp: 5900,
        });
        assert.equal(validCreate.error, undefined);
        assert.equal(validCreate.value.product_code, 'P001');

        const omittedCreate = createProductSchema.validate({
            product_category_id: '00000000-0000-4000-8000-000000000010',
            name: 'Roti Tanpa Kode',
            retail_price: 10000,
            hpp: 4000,
        });
        assert.equal(omittedCreate.error, undefined);
        assert.equal(omittedCreate.value.product_code, null);

        const blankToNull = createProductSchema.validate({
            product_category_id: '00000000-0000-4000-8000-000000000010',
            product_code: '   ',
            name: 'Roti Blank Kode',
            retail_price: 10000,
            hpp: 4000,
        });
        assert.equal(blankToNull.error, undefined);
        assert.equal(blankToNull.value.product_code, null);

        for (const badCode of ['P 001', '-P001', 'P'.repeat(33), 123]) {
            const invalid = createProductSchema.validate({
                product_category_id: '00000000-0000-4000-8000-000000000010',
                product_code: badCode,
                name: 'Roti Invalid',
                retail_price: 10000,
                hpp: 4000,
            });
            assert.ok(invalid.error, `Harusnya menolak product_code=${String(badCode)}`);
        }

        const updateCode = updateProductSchema.validate({ product_code: 'p066', version: 1 });
        assert.equal(updateCode.error, undefined);
        assert.equal(updateCode.value.product_code, 'P066');

        const clearCode = updateProductSchema.validate({ product_code: null, version: 2 });
        assert.equal(clearCode.error, undefined);
        assert.equal(clearCode.value.product_code, null);
    });
});
