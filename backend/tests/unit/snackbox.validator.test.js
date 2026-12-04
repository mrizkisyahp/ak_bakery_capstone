const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
    createSnackboxSchema,
    updateSnackboxSchema,
    listSnackboxesQuerySchema,
    listSnackboxVersionsQuerySchema,
} = require('../../src/validators/snackbox.validator');

const PROD_A = '00000000-0000-4000-8000-000000000001';
const PROD_B = '00000000-0000-4000-8000-000000000002';

describe('snackbox.validator', () => {
    it('createSnackboxSchema menerima komposisi valid dan menolak items kosong, duplikat product_id, atau quantity <= 0', () => {
        const valid = createSnackboxSchema.validate({
            name: '  Paket Pagi  ',
            packaging_cost: 2500,
            description: '   ',
            items: [
                { product_id: PROD_A.toUpperCase(), quantity: 2 },
                { product_id: PROD_B, quantity: 1 },
            ],
        });
        assert.equal(valid.error, undefined);
        assert.equal(valid.value.name, 'Paket Pagi');
        assert.equal(valid.value.packaging_cost, '2500.00');
        assert.equal(valid.value.description, null);
        assert.equal(valid.value.items[0].product_id, PROD_A);

        const emptyItems = createSnackboxSchema.validate({
            name: 'Kosong',
            packaging_cost: 1000,
            items: [],
        });
        assert.ok(emptyItems.error);

        const duplicateItems = createSnackboxSchema.validate({
            name: 'Duplikat',
            packaging_cost: 1000,
            items: [
                { product_id: PROD_A.toUpperCase(), quantity: 1 },
                { product_id: PROD_A, quantity: 2 },
            ],
        });
        assert.ok(duplicateItems.error);

        const badQty = createSnackboxSchema.validate({
            name: 'Qty 0',
            packaging_cost: 1000,
            items: [{ product_id: PROD_A, quantity: 0 }],
        });
        assert.ok(badQty.error);
    });

    it('updateSnackboxSchema mewajibkan version + minimal 1 field dan listSnackboxesQuerySchema menolak sort_by=packaging_cost', () => {
        const missingVersion = updateSnackboxSchema.validate({ name: 'Baru' });
        assert.ok(missingVersion.error);

        const emptyUpdate = updateSnackboxSchema.validate({ version: 1 });
        assert.ok(emptyUpdate.error);

        const validUpdate = updateSnackboxSchema.validate({ is_published: true, version: 2 });
        assert.equal(validUpdate.error, undefined);

        const rejectedSort = listSnackboxesQuerySchema.validate({ sort_by: 'packaging_cost' });
        assert.ok(rejectedSort.error);

        const reversedDates = listSnackboxVersionsQuerySchema.validate({
            from_date: '2026-06-01',
            to_date: '2026-05-01',
        });
        assert.ok(reversedDates.error);
    });
});
