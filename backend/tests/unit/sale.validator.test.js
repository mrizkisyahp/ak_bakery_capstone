const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
    PAYMENT_METHODS,
    FINANCIAL_STATUSES,
    POS_HISTORY_SORT_FIELDS,
    MANUAL_ENTRY_MODES,
    ALL_ENTRY_MODES,
    CHANNEL_KINDS,
    TIMING_BASES,
    OWNER_SALES_SORT_FIELDS,
    createPosSaleSchema,
    listPosMyHistoryQuerySchema,
    emptyQuerySchema,
    createManualSaleSchema,
    listSalesQuerySchema,
    voidSaleSchema,
    updateSaleSchema,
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

    it('createManualSaleSchema memvalidasi OWNER_MANUAL & OWNER_EVENT_BACKFILL (EXACT 6 digit, DATE_ONLY, snackbox, OWNER_OVERRIDE) serta menolak kombinasi invalid/malformed', () => {
        assert.deepEqual(MANUAL_ENTRY_MODES, ['OWNER_MANUAL', 'OWNER_EVENT_BACKFILL']);
        assert.deepEqual(ALL_ENTRY_MODES, ['POS', 'OWNER_MANUAL', 'OWNER_EVENT_BACKFILL']);
        assert.deepEqual(CHANNEL_KINDS, ['EVENT', 'CONSIGNMENT', 'ONLINE', 'DIRECT']);
        assert.deepEqual(TIMING_BASES, ['EXACT', 'DATE_ONLY']);
        assert.deepEqual(OWNER_SALES_SORT_FIELDS, [
            'transaction_date',
            'transaction_at',
            'total_amount',
            'created_at',
        ]);

        const manualExactOk = createManualSaleSchema.validate({
            entry_mode: 'OWNER_MANUAL',
            channel_id: UUID_1.toUpperCase(),
            branch_id: UUID_2.toUpperCase(),
            transaction_date: '2026-12-06',
            timing_basis: 'EXACT',
            transaction_at: '2026-12-06T10:15:30.123456+07:00',
            payment_method: 'TRANSFER',
            customer_name: '  Toko Mitra  ',
            customer_whatsapp: '  +62 811-2233-4455  ',
            items: [
                { product_id: UUID_1, quantity: 5, unit_price: '12500.5' },
                {
                    snackbox_id: UUID_2,
                    quantity: 2,
                    unit_price: 45000,
                    components: [
                        { product_id: UUID_3.toUpperCase(), quantity_per_package: 2 },
                        { product_id: UUID_1, quantity_per_package: 1 },
                    ],
                },
            ],
        });
        assert.equal(manualExactOk.error, undefined);
        assert.equal(manualExactOk.value.branch_id, UUID_2);
        assert.equal(manualExactOk.value.period_id, null);
        assert.equal(manualExactOk.value.transaction_at, '2026-12-06T10:15:30.123456+07:00');
        assert.equal(manualExactOk.value.items[0].unit_price, '12500.50');
        assert.equal(manualExactOk.value.items[1].unit_price, '45000.00');

        const manualHppOverrideOk = createManualSaleSchema.validate({
            entry_mode: 'OWNER_MANUAL',
            channel_id: UUID_1,
            transaction_date: '2026-12-05',
            timing_basis: 'DATE_ONLY',
            payment_method: 'TRANSFER',
            items: [{ product_id: UUID_2, quantity: 2, unit_price: 15000, unit_hpp: 6500 }],
        });
        assert.equal(manualHppOverrideOk.error, undefined);
        assert.equal(manualHppOverrideOk.value.items[0].unit_hpp, '6500.00');

        const backfillOverrideOk = createManualSaleSchema.validate({
            entry_mode: 'OWNER_EVENT_BACKFILL',
            entry_reason: 'Koreksi harga promo bazar',
            channel_id: UUID_1,
            period_id: UUID_2,
            transaction_date: '2026-12-05',
            timing_basis: 'DATE_ONLY',
            payment_method: 'TUNAI',
            items: [{ product_id: UUID_3, quantity: 1, unit_price: 13800, unit_hpp: 4500 }],
        });
        assert.equal(backfillOverrideOk.error, undefined);
        assert.equal(backfillOverrideOk.value.items[0].unit_price, '13800.00');
        assert.equal(backfillOverrideOk.value.items[0].unit_hpp, '4500.00');
        assert.equal(manualExactOk.value.items[1].components[0].product_id, UUID_3);

        const manualDateOnlyOk = createManualSaleSchema.validate({
            entry_mode: 'OWNER_MANUAL',
            entry_reason: '   ',
            channel_id: UUID_1,
            transaction_date: '2026-12-05',
            timing_basis: 'DATE_ONLY',
            payment_method: 'TUNAI',
            items: [{ snackbox_id: UUID_2, quantity: 3, unit_price: '35000.00' }],
        });
        assert.equal(manualDateOnlyOk.error, undefined);
        assert.equal(manualDateOnlyOk.value.entry_reason, null);
        assert.equal(manualDateOnlyOk.value.transaction_at, null);

        const backfillOk = createManualSaleSchema.validate({
            entry_mode: 'OWNER_EVENT_BACKFILL',
            entry_reason: '  Nota manual booth event hari pertama  ',
            channel_id: UUID_1,
            period_id: UUID_2,
            transaction_date: '2026-12-04',
            timing_basis: 'DATE_ONLY',
            payment_method: 'QRIS',
            items: [{ product_id: UUID_3, quantity: 4 }],
        });
        assert.equal(backfillOk.error, undefined);
        assert.equal(backfillOk.value.entry_reason, 'Nota manual booth event hari pertama');
        assert.equal(backfillOk.value.branch_id, null);

        const invalidPayloads = [
            {
                entry_mode: 'POS',
                channel_id: UUID_1,
                transaction_date: '2026-12-06',
                timing_basis: 'DATE_ONLY',
                payment_method: 'TUNAI',
                items: [{ product_id: UUID_2, quantity: 1, unit_price: 1000 }],
            },
            {
                entry_mode: 'OWNER_MANUAL',
                channel_id: UUID_1,
                transaction_date: '2026-02-30',
                timing_basis: 'DATE_ONLY',
                payment_method: 'TUNAI',
                items: [{ product_id: UUID_2, quantity: 1, unit_price: 1000 }],
            },
            {
                entry_mode: 'OWNER_MANUAL',
                channel_id: UUID_1,
                transaction_date: '2026-12-06',
                timing_basis: 'EXACT',
                transaction_at: null,
                payment_method: 'TUNAI',
                items: [{ product_id: UUID_2, quantity: 1, unit_price: 1000 }],
            },
            {
                entry_mode: 'OWNER_MANUAL',
                channel_id: UUID_1,
                transaction_date: '2026-12-06',
                timing_basis: 'DATE_ONLY',
                transaction_at: '2026-12-06T10:00:00+07:00',
                payment_method: 'TUNAI',
                items: [{ product_id: UUID_2, quantity: 1, unit_price: 1000 }],
            },
            {
                entry_mode: 'OWNER_EVENT_BACKFILL',
                entry_reason: '   ',
                channel_id: UUID_1,
                period_id: UUID_2,
                transaction_date: '2026-12-05',
                timing_basis: 'DATE_ONLY',
                payment_method: 'TUNAI',
                items: [{ product_id: UUID_3, quantity: 1 }],
            },
            {
                entry_mode: 'OWNER_EVENT_BACKFILL',
                entry_reason: 'Terlupa',
                channel_id: UUID_1,
                transaction_date: '2026-12-05',
                timing_basis: 'DATE_ONLY',
                payment_method: 'TUNAI',
                items: [{ product_id: UUID_3, quantity: 1 }],
            },
            {
                entry_mode: 'OWNER_EVENT_BACKFILL',
                entry_reason: 'Terlupa',
                channel_id: UUID_1,
                period_id: UUID_2,
                branch_id: UUID_3,
                transaction_date: '2026-12-05',
                timing_basis: 'DATE_ONLY',
                payment_method: 'TUNAI',
                items: [{ product_id: UUID_3, quantity: 1 }],
            },
            {
                entry_mode: 'OWNER_EVENT_BACKFILL',
                entry_reason: 'Terlupa',
                channel_id: UUID_1,
                period_id: UUID_2,
                transaction_date: '2026-12-05',
                timing_basis: 'DATE_ONLY',
                payment_method: 'TUNAI',
                items: [{ snackbox_id: UUID_3, quantity: 1 }],
            },
            {
                entry_mode: 'OWNER_MANUAL',
                channel_id: UUID_1,
                period_id: UUID_2,
                transaction_date: '2026-12-05',
                timing_basis: 'DATE_ONLY',
                payment_method: 'TUNAI',
                items: [{ product_id: UUID_3, quantity: 1, unit_price: 10000 }],
            },
            {
                entry_mode: 'OWNER_MANUAL',
                channel_id: UUID_1,
                transaction_date: '2026-12-05',
                timing_basis: 'DATE_ONLY',
                payment_method: 'TUNAI',
                items: [{ product_id: UUID_3, quantity: 1, unit_price: 10000, unit_hpp: -500 }],
            },
            {
                entry_mode: 'OWNER_MANUAL',
                channel_id: UUID_1,
                transaction_date: '2026-12-05',
                timing_basis: 'DATE_ONLY',
                payment_method: 'TUNAI',
                items: [{ product_id: UUID_3, quantity: 1 }],
            },
            {
                entry_mode: 'OWNER_MANUAL',
                channel_id: UUID_1,
                transaction_date: '2026-12-05',
                timing_basis: 'DATE_ONLY',
                payment_method: 'TUNAI',
                items: [{ product_id: UUID_2, snackbox_id: UUID_3, quantity: 1, unit_price: 1000 }],
            },
            {
                entry_mode: 'OWNER_MANUAL',
                channel_id: UUID_1,
                transaction_date: '2026-12-05',
                timing_basis: 'DATE_ONLY',
                payment_method: 'TUNAI',
                items: [{ quantity: 1, unit_price: 1000 }],
            },
            {
                entry_mode: 'OWNER_MANUAL',
                channel_id: UUID_1,
                transaction_date: '2026-12-05',
                timing_basis: 'DATE_ONLY',
                payment_method: 'TUNAI',
                items: [
                    {
                        product_id: UUID_2,
                        quantity: 1,
                        unit_price: 1000,
                        components: [{ product_id: UUID_3, quantity_per_package: 1 }],
                    },
                ],
            },
            {
                entry_mode: 'OWNER_MANUAL',
                channel_id: UUID_1,
                transaction_date: '2026-12-05',
                timing_basis: 'DATE_ONLY',
                payment_method: 'TUNAI',
                items: [
                    { product_id: UUID_2, quantity: 1, unit_price: 1000 },
                    { product_id: UUID_2.toUpperCase(), quantity: 2, unit_price: 1000 },
                ],
            },
            {
                entry_mode: 'OWNER_MANUAL',
                channel_id: UUID_1,
                transaction_date: '2026-12-05',
                timing_basis: 'DATE_ONLY',
                payment_method: 'TUNAI',
                items: [
                    {
                        snackbox_id: UUID_2,
                        quantity: 1,
                        unit_price: 25000,
                        components: [
                            { product_id: UUID_1, quantity_per_package: 1 },
                            { product_id: UUID_1.toUpperCase(), quantity_per_package: 2 },
                        ],
                    },
                ],
            },
            {
                entry_mode: 'OWNER_MANUAL',
                channel_id: UUID_1,
                transaction_date: '2026-12-05',
                timing_basis: 'DATE_ONLY',
                payment_method: 'TUNAI',
                unit_hpp: 500,
                items: [{ product_id: UUID_2, quantity: 1, unit_price: 1000 }],
            },
        ];

        for (const bad of invalidPayloads) {
            const res = createManualSaleSchema.validate(bad, { abortEarly: false });
            assert.ok(res.error, `Expected validation error for ${JSON.stringify(bad)}`);
        }

        for (const badItems of [
            [null],
            [{}],
            [{ product_id: 123, quantity: 1, unit_price: 1000 }],
            [{ snackbox_id: UUID_2, quantity: 1, unit_price: 1000, components: [null, {}] }],
        ]) {
            const malformed = createManualSaleSchema.validate(
                {
                    entry_mode: 'OWNER_MANUAL',
                    channel_id: UUID_1,
                    transaction_date: '2026-12-05',
                    timing_basis: 'DATE_ONLY',
                    payment_method: 'TUNAI',
                    items: badItems,
                },
                { abortEarly: false }
            );
            assert.ok(malformed.error);
            assert.doesNotMatch(malformed.error.message, /Cannot read properties/i);
            assert.doesNotMatch(malformed.error.message, /does not contain 1 required value/i);
        }
    });

    it('listSalesQuerySchema memvalidasi seluruh filter & sort owner dan menolak from_date > to_date atau field asing', () => {
        const defaults = listSalesQuerySchema.validate({});
        assert.equal(defaults.error, undefined);
        assert.equal(defaults.value.page, 1);
        assert.equal(defaults.value.limit, 20);
        assert.equal(defaults.value.sort_by, 'transaction_date');
        assert.equal(defaults.value.sort_order, 'desc');

        const filtered = listSalesQuerySchema.validate({
            page: 2,
            limit: 50,
            channel_id: UUID_1.toUpperCase(),
            channel_kind: 'CONSIGNMENT',
            branch_id: UUID_2,
            partner_id: UUID_3,
            period_id: UUID_1,
            event_id: UUID_2,
            entry_mode: 'OWNER_MANUAL',
            status: 'POSTED',
            payment_method: 'TRANSFER',
            from_date: '2026-12-01',
            to_date: '2026-12-06',
            search: '  Cibubur  ',
            sort_by: 'total_amount',
            sort_order: 'ASC',
        });
        assert.equal(filtered.error, undefined);
        assert.equal(filtered.value.channel_id, UUID_1);
        assert.equal(filtered.value.search, 'Cibubur');
        assert.equal(filtered.value.sort_order, 'asc');
        assert.equal(listSalesQuerySchema.validate({ search: '' }).error, undefined);
        assert.ok(listSalesQuerySchema.validate({ search: 'a'.repeat(101) }).error);
        assert.ok(listSalesQuerySchema.validate({ search: 'bad\u0000text' }).error);

        assert.ok(
            listSalesQuerySchema.validate({ from_date: '2026-12-06', to_date: '2026-12-01' }).error
        );
        assert.ok(listSalesQuerySchema.validate({ channel_kind: 'MARKETPLACE' }).error);
        assert.ok(listSalesQuerySchema.validate({ sort_by: 'unit_hpp' }).error);
        assert.ok(listSalesQuerySchema.validate({ extra_param: '1' }).error);
    });

    it('voidSaleSchema memvalidasi version bulat >= 1 dan void_reason non-kosong serta menolak field asing', () => {
        const ok = voidSaleSchema.validate({
            version: 1,
            void_reason: '  Salah input qty oleh kasir  ',
        });
        assert.equal(ok.error, undefined);
        assert.equal(ok.value.version, 1);
        assert.equal(ok.value.void_reason, 'Salah input qty oleh kasir');

        for (const badPayload of [
            {},
            { version: 1 },
            { void_reason: 'Alasan sah' },
            { version: '1', void_reason: 'String version' },
            { version: 0, void_reason: 'Nol' },
            { version: 1.5, void_reason: 'Desimal' },
            { version: 1, void_reason: '' },
            { version: 1, void_reason: '   ' },
            { version: 1, void_reason: null },
            { version: 1, void_reason: 'a'.repeat(501) },
            { version: 1, void_reason: 'ada\u0000nul' },
            { version: 1, void_reason: 'OK', status: 'VOID' },
        ]) {
            const res = voidSaleSchema.validate(badPayload);
            assert.ok(res.error, `Harus menolak payload VOID invalid: ${JSON.stringify(badPayload)}`);
        }
    });

    it('updateSaleSchema mendukung koreksi header/item/nullable, menolak field imutabel/no-mutable/duplikat, dan aman pada abortEarly: false', () => {
        const headerOk = updateSaleSchema.validate({
            version: 2,
            reason: '  Perbarui metode & bersihkan WA  ',
            payment_method: 'QRIS',
            customer_name: '   ',
            customer_whatsapp: null,
        });
        assert.equal(headerOk.error, undefined);
        assert.equal(headerOk.value.reason, 'Perbarui metode & bersihkan WA');
        assert.equal(headerOk.value.customer_name, null);
        assert.equal(headerOk.value.customer_whatsapp, null);
        assert.equal(headerOk.value.branch_id, undefined);
        assert.equal(headerOk.value.items, undefined);

        const itemsOk = updateSaleSchema.validate({
            version: 3,
            reason: 'Koreksi qty & komposisi snackbox',
            branch_id: UUID_1.toUpperCase(),
            transaction_date: '2026-12-05',
            timing_basis: 'EXACT',
            transaction_at: '2026-12-05T10:15:00.123456+07:00',
            items: [
                { id: UUID_2.toUpperCase(), product_id: UUID_1.toUpperCase(), quantity: 4, unit_price: '12500.50' },
                {
                    snackbox_id: UUID_3,
                    quantity: 2,
                    unit_price: 25000,
                    components: [{ product_id: UUID_1, quantity_per_package: 3 }],
                },
            ],
        });
        assert.equal(itemsOk.error, undefined);
        assert.equal(itemsOk.value.branch_id, UUID_1);
        assert.equal(itemsOk.value.items[0].id, UUID_2);
        assert.equal(itemsOk.value.items[0].product_id, UUID_1);
        assert.equal(itemsOk.value.items[0].unit_price, '12500.50');
        assert.equal(itemsOk.value.items[1].unit_price, '25000.00');

        for (const badPayload of [
            { version: 1, reason: 'Tidak ada field ubah' },
            { version: 1, reason: 'Field ubah bernilai undefined', payment_method: undefined },
            { version: 1, reason: '   ', payment_method: 'QRIS' },
            { version: '1', reason: 'Version string', payment_method: 'QRIS' },
            { version: 1, reason: 'Field imutabel', entry_mode: 'OWNER_MANUAL', payment_method: 'QRIS' },
            { version: 1, reason: 'Kanal imutabel', channel_id: UUID_1 },
            { version: 1, reason: 'Periode imutabel', period_id: UUID_1 },
            { version: 1, reason: 'Status imutabel', status: 'VOID' },
            { version: 1, reason: 'DATE_ONLY dengan timestamp', timing_basis: 'DATE_ONLY', transaction_at: '2026-12-05T10:00:00+07:00' },
            { version: 1, reason: 'EXACT null timestamp', timing_basis: 'EXACT', transaction_at: null },
            {
                version: 1,
                reason: 'Duplikat ID item',
                items: [
                    { id: UUID_1, product_id: UUID_2, quantity: 1 },
                    { id: UUID_1.toUpperCase(), product_id: UUID_3, quantity: 2 },
                ],
            },
            {
                version: 1,
                reason: 'Duplikat produk satuan',
                items: [
                    { product_id: UUID_1, quantity: 1 },
                    { product_id: UUID_1.toUpperCase(), quantity: 2 },
                ],
            },
            {
                version: 1,
                reason: 'Product XOR Snackbox',
                items: [{ product_id: UUID_1, snackbox_id: UUID_2, quantity: 1 }],
            },
            {
                version: 1,
                reason: 'Components pada produk',
                items: [{ product_id: UUID_1, quantity: 1, components: [{ product_id: UUID_2, quantity_per_package: 1 }] }],
            },
            {
                version: 1,
                reason: 'Duplikat komponen snackbox',
                items: [
                    {
                        snackbox_id: UUID_1,
                        quantity: 1,
                        components: [
                            { product_id: UUID_2, quantity_per_package: 1 },
                            { product_id: UUID_2.toUpperCase(), quantity_per_package: 2 },
                        ],
                    },
                ],
            },
        ]) {
            const res = updateSaleSchema.validate(badPayload);
            assert.ok(res.error, `Harus menolak payload update invalid: ${JSON.stringify(badPayload)}`);
        }

        for (const badItems of [
            [{}],
            [null],
            [{ id: 123, product_id: 456, quantity: 0 }],
            [{ snackbox_id: UUID_2, quantity: 1, components: [null, {}] }],
        ]) {
            const malformed = updateSaleSchema.validate(
                {
                    version: 1,
                    reason: 'Uji abortEarly false',
                    items: badItems,
                },
                { abortEarly: false }
            );
            assert.ok(malformed.error);
            assert.doesNotMatch(malformed.error.message, /Cannot read properties/i);
            assert.doesNotMatch(malformed.error.message, /does not contain 1 required value/i);
        }
    });
});
