const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
    emptyQuerySchema,
    createIncomeCategorySchema,
    updateIncomeCategorySchema,
    listIncomeCategoriesQuerySchema,
    createExpenseCategorySchema,
    updateExpenseCategorySchema,
    listExpenseCategoriesQuerySchema,
    createIncomeSchema,
    updateIncomeSchema,
    voidIncomeSchema,
    listIncomesQuerySchema,
    createExpenseSchema,
    updateExpenseSchema,
    voidExpenseSchema,
    listExpensesQuerySchema,
} = require('../../src/validators/finance.validator');

const CAT_ID = '00000000-0000-4000-8000-000000000001';
const PERIOD_ID = '00000000-0000-4000-8000-000000000002';
const BRANCH_ID = '00000000-0000-4000-8000-000000000003';

const validateOpts = { abortEarly: false, stripUnknown: false };

describe('finance.validator', () => {
    it('emptyQuerySchema menolak query parameter asing', () => {
        const ok = emptyQuerySchema.validate({}, validateOpts);
        assert.equal(ok.error, undefined);

        const bad = emptyQuerySchema.validate({ extra: '1' }, validateOpts);
        assert.ok(bad.error);
    });

    it('incomeCategory schemas memvalidasi create, update, hasOwn, dan query filters', () => {
        const created = createIncomeCategorySchema.validate(
            { name: '  Modal Pemilik  ', income_class: 'CAPITAL' },
            validateOpts
        );
        assert.equal(created.error, undefined);
        assert.equal(created.value.name, 'Modal Pemilik');
        assert.equal(created.value.is_active, true);

        const badClass = createIncomeCategorySchema.validate(
            { name: 'X', income_class: 'SALES' },
            validateOpts
        );
        assert.ok(badClass.error);

        const missingMutable = updateIncomeCategorySchema.validate(
            { version: 1, name: undefined },
            validateOpts
        );
        assert.ok(missingMutable.error);

        const goodQuery = listIncomeCategoriesQuerySchema.validate(
            { is_active: 'true', income_class: 'OTHER_REVENUE', sort_by: 'income_class' },
            validateOpts
        );
        assert.equal(goodQuery.error, undefined);
    });

    it('expenseCategory schemas mendukung report_treatment nullable, 3 nilai D1, dan filter UNCLASSIFIED', () => {
        const createdNull = createExpenseCategorySchema.validate(
            { name: 'Lain-lain' },
            validateOpts
        );
        assert.equal(createdNull.error, undefined);
        assert.equal(createdNull.value.report_treatment, null);

        for (const rt of ['OPERATING_EXPENSE', 'COGS_PURCHASE', 'OWNER_DRAW_OR_PETTY_CASH']) {
            const ok = createExpenseCategorySchema.validate(
                { name: `Kat ${rt}`, report_treatment: rt },
                validateOpts
            );
            assert.equal(ok.error, undefined);
            assert.equal(ok.value.report_treatment, rt);
        }

        const badRt = createExpenseCategorySchema.validate(
            { name: 'Salah', report_treatment: 'UNKNOWN' },
            validateOpts
        );
        assert.ok(badRt.error);

        // Explicit clear to null on PATCH counts as valid mutable field
        const clearRt = updateExpenseCategorySchema.validate(
            { version: 1, report_treatment: null },
            validateOpts
        );
        assert.equal(clearRt.error, undefined);
        assert.equal(clearRt.value.report_treatment, null);

        const filterUnclassified = listExpenseCategoriesQuerySchema.validate(
            { report_treatment: 'UNCLASSIFIED' },
            validateOpts
        );
        assert.equal(filterUnclassified.error, undefined);
    });

    it('createIncomeSchema & updateIncomeSchema menormalkan amount NUMERIC(18,2), menolak <=0 & >16 digit, serta cek hasOwn', () => {
        const ok16 = createIncomeSchema.validate(
            {
                category_id: CAT_ID.toUpperCase(),
                transaction_date: '2026-12-06',
                amount: '9999999999999999.99',
                payment_method: 'TRANSFER',
                description: '   ',
            },
            validateOpts
        );
        assert.equal(ok16.error, undefined);
        assert.equal(ok16.value.category_id, CAT_ID);
        assert.equal(ok16.value.amount, '9999999999999999.99');
        assert.equal(ok16.value.description, null);

        for (const badAmount of [0, '0.00', -100, '10.123', '10000000000000000.00', null, true, {}]) {
            const bad = createIncomeSchema.validate(
                {
                    category_id: CAT_ID,
                    transaction_date: '2026-12-06',
                    amount: badAmount,
                    payment_method: 'TUNAI',
                },
                validateOpts
            );
            assert.ok(bad.error, `Expected error for amount=${String(badAmount)}`);
        }

        const updateNoMutable = updateIncomeSchema.validate(
            { version: 1, reason: 'Fix', amount: undefined },
            validateOpts
        );
        assert.ok(updateNoMutable.error);

        const voidOk = voidIncomeSchema.validate(
            { version: 2, void_reason: '  Duplikat input  ' },
            validateOpts
        );
        assert.equal(voidOk.error, undefined);
        assert.equal(voidOk.value.void_reason, 'Duplikat input');

        const badDateRange = listIncomesQuerySchema.validate(
            { from_date: '2026-12-06', to_date: '2026-12-05' },
            validateOpts
        );
        assert.ok(badDateRange.error);
    });

    it('createExpenseSchema & updateExpenseSchema menegakkan period_id XOR branch_id dan listExpensesQuerySchema memvalidasi filter', () => {
        const generalOk = createExpenseSchema.validate(
            {
                category_id: CAT_ID,
                transaction_date: '2026-12-06',
                amount: 150000,
                payment_method: 'QRIS',
            },
            validateOpts
        );
        assert.equal(generalOk.error, undefined);
        assert.equal(generalOk.value.period_id, null);
        assert.equal(generalOk.value.branch_id, null);
        assert.equal(generalOk.value.amount, '150000.00');

        const bothCreate = createExpenseSchema.validate(
            {
                category_id: CAT_ID,
                transaction_date: '2026-12-06',
                amount: '50000.00',
                payment_method: 'TUNAI',
                period_id: PERIOD_ID,
                branch_id: BRANCH_ID,
            },
            validateOpts
        );
        assert.ok(bothCreate.error);

        const bothUpdate = updateExpenseSchema.validate(
            {
                version: 1,
                reason: 'Switch',
                period_id: PERIOD_ID,
                branch_id: BRANCH_ID,
            },
            validateOpts
        );
        assert.ok(bothUpdate.error);

        // Explicit clear period_id while setting branch_id is allowed
        const switchUpdate = updateExpenseSchema.validate(
            {
                version: 1,
                reason: 'Pindah ke cabang',
                period_id: null,
                branch_id: BRANCH_ID,
            },
            validateOpts
        );
        assert.equal(switchUpdate.error, undefined);

        const voidMissingReason = voidExpenseSchema.validate(
            { version: 1, void_reason: '   ' },
            validateOpts
        );
        assert.ok(voidMissingReason.error);

        const listOk = listExpensesQuerySchema.validate(
            {
                scope: 'EVENT',
                report_treatment: 'UNCLASSIFIED',
                from_date: '2026-12-01',
                to_date: '2026-12-06',
            },
            validateOpts
        );
        assert.equal(listOk.error, undefined);

        const listBadDates = listExpensesQuerySchema.validate(
            { from_date: '2026-12-07', to_date: '2026-12-06' },
            validateOpts
        );
        assert.ok(listBadDates.error);
    });
});
