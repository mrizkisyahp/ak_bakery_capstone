const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
    PAYMENT_METHODS,
    FINANCIAL_STATUSES,
    POS_HISTORY_SORT_FIELDS,
    createPosSaleSchema,
    listPosMyHistoryQuerySchema,
    emptyQuerySchema,
} = require('../../src/validators/sale.validator');

const UUID_1 = '00000000-0000-4000-8000-000000000010';
const UUID_2 = '00000000-0000-4000-8000-000000000020';
const UUID_3 = '00000000-0000-4000-8000-000000000030';

describe('sale.validator', () => {
    it('createPosSaleSchema memvalidasi payload POS minimal & penuh, menormalisasi customer info, serta menolak duplikat/malformed/field tampering', () => {
        const minimalOk = createPosSaleSchema.validate({
            payment_method: 'TUNAI',
            customer_name: '   ',
            customer_whatsapp: null,
            items: [{ product_id: UUID_1, quantity: 2 }],
        });
        assert.equal(minimalOk.error, undefined);
        assert.equal(minimalOk.value.customer_name, null);
        assert.equal(minimalOk.value.customer_whatsapp, null);
        assert.equal(minimalOk.value.period_id, undefined);
        assert.equal(minimalOk.value.channel_id, undefined);

        const fullOk = createPosSaleSchema.validate({
            period_id: UUID_1.toUpperCase(),
            channel_id: UUID_2.toUpperCase(),
            payment_method: 'QRIS',
            customer_name: '  Budi Santoso  ',
            customer_whatsapp: '  +62 812-3456-7890  ',
            items: [
                { product_id: UUID_3.toUpperCase(), quantity: 1 },
                { product_id: UUID_2, quantity: 5 },
            ],
        });
        assert.equal(fullOk.error, undefined);
        assert.equal(fullOk.value.period_id, UUID_1);
        assert.equal(fullOk.value.channel_id, UUID_2);
        assert.equal(fullOk.value.customer_name, 'Budi Santoso');
        assert.equal(fullOk.value.customer_whatsapp, '+62 812-3456-7890');
        assert.equal(fullOk.value.items[0].product_id, UUID_3);

        const blankWhatsappOk = createPosSaleSchema.validate({
            payment_method: 'TRANSFER',
            customer_whatsapp: '   ',
            items: [{ product_id: UUID_1, quantity: 1 }],
        });
        assert.equal(blankWhatsappOk.error, undefined);
        assert.equal(blankWhatsappOk.value.customer_whatsapp, null);

        for (const badWa of [
            'abc12345',
            '12345',
            '0812\u0000123456',
            '0812\n3456\t7890',
            '0812\r34567890',
            62812345678,
        ]) {
            const waErr = createPosSaleSchema.validate({
                payment_method: 'TUNAI',
                customer_whatsapp: badWa,
                items: [{ product_id: UUID_1, quantity: 1 }],
            });
            assert.ok(waErr.error, `Expected whatsapp error for ${String(badWa)}`);
        }

        const dupItems = createPosSaleSchema.validate({
            payment_method: 'TUNAI',
            items: [
                { product_id: UUID_1, quantity: 1 },
                { product_id: UUID_1.toUpperCase(), quantity: 2 },
            ],
        });
        assert.ok(dupItems.error);

        const emptyItems = createPosSaleSchema.validate({
            payment_method: 'TUNAI',
            items: [],
        });
        assert.ok(emptyItems.error);

        for (const badItems of [[{}], [null], [{ product_id: 123, quantity: 2 }], [{ product_id: UUID_1, quantity: 0 }]]) {
            const malformed = createPosSaleSchema.validate(
                {
                    payment_method: 'TUNAI',
                    items: badItems,
                },
                { abortEarly: false }
            );
            assert.ok(malformed.error);
            assert.doesNotMatch(malformed.error.message, /Cannot read properties/i);
            assert.doesNotMatch(malformed.error.message, /does not contain 1 required value/i);
        }

        const tamperedFields = [
            { snackbox_id: UUID_1 },
            { unit_price: 1000 },
            { unit_hpp: 500 },
            { total_amount: 1000 },
            { transaction_date: '2026-12-06' },
            { transaction_at: '2026-12-06T10:00:00+07:00' },
            { entry_mode: 'OWNER_MANUAL' },
            { status: 'VOID' },
            { created_by: UUID_1 },
            { branch_id: UUID_1 },
            { version: 9 },
        ];
        for (const extra of tamperedFields) {
            const tampered = createPosSaleSchema.validate({
                payment_method: 'TUNAI',
                items: [{ product_id: UUID_1, quantity: 1 }],
                ...extra,
            });
            assert.ok(tampered.error, `Expected tampered field ${Object.keys(extra)[0]} to fail`);
        }
    });

    it('listPosMyHistoryQuerySchema memvalidasi query valid & menolak filter eksternal yang dilarang D6', () => {
        assert.deepEqual(PAYMENT_METHODS, ['TUNAI', 'QRIS', 'TRANSFER']);
        assert.deepEqual(FINANCIAL_STATUSES, ['POSTED', 'VOID']);
        assert.deepEqual(POS_HISTORY_SORT_FIELDS, ['transaction_at', 'total_amount', 'created_at']);

        const defaults = listPosMyHistoryQuerySchema.validate({});
        assert.equal(defaults.error, undefined);
        assert.equal(defaults.value.page, 1);
        assert.equal(defaults.value.limit, 20);
        assert.equal(defaults.value.sort_by, 'transaction_at');
        assert.equal(defaults.value.sort_order, 'desc');

        const customOk = listPosMyHistoryQuerySchema.validate({
            page: 2,
            limit: 10,
            payment_method: 'QRIS',
            status: 'POSTED',
            sort_by: 'total_amount',
            sort_order: 'ASC',
        });
        assert.equal(customOk.error, undefined);
        assert.equal(customOk.value.sort_order, 'asc');

        for (const forbidden of [
            { period_id: UUID_1 },
            { created_by: UUID_1 },
            { from_date: '2026-12-01' },
            { to_date: '2026-12-06' },
            { sort_by: 'unit_hpp' },
        ]) {
            const rejected = listPosMyHistoryQuerySchema.validate(forbidden);
            assert.ok(rejected.error, `Expected query param ${Object.keys(forbidden)[0]} to be rejected`);
        }

        assert.equal(emptyQuerySchema.validate({}).error, undefined);
        assert.ok(emptyQuerySchema.validate({ include_hpp: 'true' }).error);
        assert.ok(emptyQuerySchema.validate({ period_id: UUID_1 }).error);
    });
});
