const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createFinanceCategoryService } = require('../../src/services/financeCategory.service');
const AppError = require('../../src/utils/appError');

const OWNER_ID = '00000000-0000-4000-8000-000000000001';
const SESSION_ID = '00000000-0000-4000-8000-000000000002';
const CAT_ID = '00000000-0000-4000-8000-000000000010';

function createMockDb({
    actorRow = { id: OWNER_ID, role: 'SUPERADMIN', is_active: true, username: 'owner1' },
    handlers = async () => ({ rows: [] }),
    queryHandler = async () => ({ rows: [] }),
} = {}) {
    const client = {
        query: async (sql, params) => {
            if (/^BEGIN|^COMMIT|^ROLLBACK/.test(sql)) return { rows: [] };
            if (/FROM public\.users/.test(sql) && params && params[0] === actorRow?.id) {
                return { rows: actorRow ? [actorRow] : [] };
            }
            if (/FROM public\.user_sessions/.test(sql) && /FOR SHARE/.test(sql)) {
                return { rows: [{ id: SESSION_ID, revoked_at: null }] };
            }
            if (/is_unexpired/.test(sql)) {
                return { rows: [{ is_unexpired: true }] };
            }
            return handlers(sql, params);
        },
        release: () => {},
    };

    return {
        query: queryHandler,
        pool: { connect: async () => client },
    };
}

describe('financeCategory.service', () => {
    it('createIncomeCategory & listIncomeCategories memakai resolveWhitelistedSort dengan benar dan memetakan duplicate 23505 ke 409', async () => {
        const audits = [];
        const mockDb = createMockDb({
            queryHandler: async (sql) => {
                if (/COUNT\(\*\)::int AS total/.test(sql)) {
                    return { rows: [{ total: 1 }] };
                }
                if (/FROM public\.income_categories/.test(sql)) {
                    return {
                        rows: [
                            {
                                id: CAT_ID,
                                name: 'Modal Awal',
                                income_class: 'CAPITAL',
                                is_active: true,
                                version: '1',
                                created_at: new Date(),
                                updated_at: new Date(),
                            },
                        ],
                    };
                }
                return { rows: [] };
            },
            handlers: async (sql) => {
                if (/INSERT INTO public\.income_categories/.test(sql)) {
                    return {
                        rows: [
                            {
                                id: CAT_ID,
                                name: 'Modal Awal',
                                income_class: 'CAPITAL',
                                is_active: true,
                                version: '1',
                                created_at: new Date(),
                                updated_at: new Date(),
                            },
                        ],
                    };
                }
                return { rows: [] };
            },
        });

        const service = createFinanceCategoryService({
            db: mockDb,
            auditService: { recordAuditLog: async (_, payload) => audits.push(payload) },
        });

        const created = await service.createIncomeCategory({
            actorId: OWNER_ID,
            actorSessionId: SESSION_ID,
            data: { name: 'Modal Awal', income_class: 'CAPITAL' },
        });
        assert.equal(created.income_class, 'CAPITAL');
        assert.equal(created.version, 1);
        assert.equal(audits[0].action, 'INCOME_CATEGORY_CREATED');

        const listed = await service.listIncomeCategories({
            page: 1,
            limit: 10,
            isActive: true,
            incomeClass: 'CAPITAL',
            search: 'Modal',
            sortBy: 'name',
            sortOrder: 'ASC',
        });
        assert.equal(listed.income_categories.length, 1);
        assert.equal(listed.pagination.total, 1);

        // Duplicate 23505
        const dupDb = createMockDb({
            handlers: async (sql) => {
                if (/INSERT INTO public\.income_categories/.test(sql)) {
                    const err = new Error('dup');
                    err.code = '23505';
                    err.constraint = 'uq_income_categories_name_ci';
                    throw err;
                }
                return { rows: [] };
            },
        });
        const dupService = createFinanceCategoryService({
            db: dupDb,
            auditService: { recordAuditLog: async () => {} },
        });
        await assert.rejects(
            () =>
                dupService.createIncomeCategory({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    data: { name: 'Modal Awal', income_class: 'CAPITAL' },
                }),
            (err) => err instanceof AppError && err.statusCode === 409
        );
    });

    it('updateIncomeCategory mengunci FOR UPDATE, menolak ubah income_class setelah dipakai (409), dan menolak no-op (400)', async () => {
        const makeService = ({ isReferenced = false, version = '1' } = {}) => {
            const db = createMockDb({
                handlers: async (sql) => {
                    if (/FROM public\.income_categories[\s\S]*FOR UPDATE/.test(sql)) {
                        return {
                            rows: [
                                {
                                    id: CAT_ID,
                                    name: 'Dana Hibah',
                                    income_class: 'OTHER_REVENUE',
                                    is_active: true,
                                    version,
                                    created_at: new Date(),
                                    updated_at: new Date(),
                                },
                            ],
                        };
                    }
                    if (/FROM public\.incomes/.test(sql)) {
                        return { rows: [{ is_referenced: isReferenced }] };
                    }
                    if (/UPDATE public\.income_categories/.test(sql)) {
                        return {
                            rows: [
                                {
                                    id: CAT_ID,
                                    name: 'Dana Hibah',
                                    income_class: 'CAPITAL',
                                    is_active: true,
                                    version: '2',
                                    created_at: new Date(),
                                    updated_at: new Date(),
                                },
                            ],
                        };
                    }
                    return { rows: [] };
                },
            });
            return createFinanceCategoryService({
                db,
                auditService: { recordAuditLog: async () => {} },
            });
        };

        // Blocked 409 when referenced
        await assert.rejects(
            () =>
                makeService({ isReferenced: true }).updateIncomeCategory({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    categoryId: CAT_ID,
                    data: { version: 1, income_class: 'CAPITAL' },
                }),
            (err) => err instanceof AppError && err.statusCode === 409 && /income_class/.test(err.message)
        );

        // Allowed when unreferenced
        const ok = await makeService({ isReferenced: false }).updateIncomeCategory({
            actorId: OWNER_ID,
            actorSessionId: SESSION_ID,
            categoryId: CAT_ID,
            data: { version: 1, income_class: 'CAPITAL' },
        });
        assert.equal(ok.income_class, 'CAPITAL');
        assert.equal(ok.version, 2);

        // Stale version 409
        await assert.rejects(
            () =>
                makeService({ version: '2' }).updateIncomeCategory({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    categoryId: CAT_ID,
                    data: { version: 1, name: 'Baru' },
                }),
            (err) => err instanceof AppError && err.statusCode === 409
        );

        // No-op 400
        await assert.rejects(
            () =>
                makeService({ version: '1' }).updateIncomeCategory({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    categoryId: CAT_ID,
                    data: { version: 1, name: 'Dana Hibah' },
                }),
            (err) => err instanceof AppError && err.statusCode === 400 && /perubahan/.test(err.message)
        );
    });

    it('expenseCategory mendukung clear report_treatment ke null, filter UNCLASSIFIED, dan menolak nilai invalid', async () => {
        let updatedParams;
        let listSqlCaptured;

        const mockDb = createMockDb({
            queryHandler: async (sql) => {
                listSqlCaptured = sql;
                if (/COUNT\(\*\)::int AS total/.test(sql)) {
                    return { rows: [{ total: 1 }] };
                }
                return {
                    rows: [
                        {
                            id: CAT_ID,
                            name: 'Lain-lain',
                            report_treatment: null,
                            is_active: true,
                            version: '1',
                            created_at: new Date(),
                            updated_at: new Date(),
                        },
                    ],
                };
            },
            handlers: async (sql, params) => {
                if (/FROM public\.expense_categories[\s\S]*FOR UPDATE/.test(sql)) {
                    return {
                        rows: [
                            {
                                id: CAT_ID,
                                name: 'Operasional',
                                report_treatment: 'OPERATING_EXPENSE',
                                is_active: true,
                                version: '1',
                                created_at: new Date(),
                                updated_at: new Date(),
                            },
                        ],
                    };
                }
                if (/UPDATE public\.expense_categories/.test(sql)) {
                    updatedParams = params;
                    return {
                        rows: [
                            {
                                id: CAT_ID,
                                name: 'Operasional',
                                report_treatment: null,
                                is_active: true,
                                version: '2',
                                created_at: new Date(),
                                updated_at: new Date(),
                            },
                        ],
                    };
                }
                return { rows: [] };
            },
        });

        const service = createFinanceCategoryService({
            db: mockDb,
            auditService: { recordAuditLog: async () => {} },
        });

        const cleared = await service.updateExpenseCategory({
            actorId: OWNER_ID,
            actorSessionId: SESSION_ID,
            categoryId: CAT_ID,
            data: { version: 1, report_treatment: null },
        });
        assert.equal(cleared.report_treatment, null);
        assert.equal(updatedParams[1], null);

        const listed = await service.listExpenseCategories({
            reportTreatment: 'UNCLASSIFIED',
        });
        assert.match(listSqlCaptured, /report_treatment IS NULL/);
        assert.equal(listed.expense_categories[0].report_treatment, null);

        await assert.rejects(
            () =>
                service.createExpenseCategory({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    data: { name: 'Bad Kat', report_treatment: 'INVALID_TREATMENT' },
                }),
            (err) => err instanceof AppError && err.statusCode === 400
        );

        await assert.rejects(
            () =>
                service.updateExpenseCategory({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    categoryId: CAT_ID,
                    data: { version: 1, report_treatment: 'INVALID_TREATMENT' },
                }),
            (err) => err instanceof AppError && err.statusCode === 400
        );

        await assert.rejects(
            () =>
                service.listExpenseCategories({
                    reportTreatment: 'INVALID_TREATMENT',
                }),
            (err) => err instanceof AppError && err.statusCode === 400
        );
    });
});
