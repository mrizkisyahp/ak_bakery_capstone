const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
    createConsignmentService,
    defaultCheckBranchReferencedInFinance,
} = require('../../src/services/consignment.service');

const OWNER_ID = '00000000-0000-4000-8000-000000000001';
const SESSION_ID = '00000000-0000-4000-8000-000000000002';
const PARTNER_A = '00000000-0000-4000-8000-000000000030';
const PARTNER_B = '00000000-0000-4000-8000-000000000031';
const BRANCH_ID = '00000000-0000-4000-8000-000000000040';

function createMockTxPool({
    actorRow = { id: OWNER_ID, role: 'SUPERADMIN', is_active: true },
    handlers,
    queryHandler = async () => ({ rows: [] }),
}) {
    const released = [];
    const client = {
        query: async (sql, params) => {
            if (/^BEGIN|^COMMIT|^ROLLBACK/.test(sql)) return { rows: [] };
            if (/FROM public\.users/.test(sql)) {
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
        release: (err) => released.push(err || null),
    };

    return {
        released,
        db: {
            query: queryHandler,
            pool: { connect: async () => client },
        },
    };
}

describe('consignment.service', () => {
    it('partner CRUD mencatat audit log dan memetakan duplikat 23505 ke 409', async () => {
        const auditCalls = [];
        const { db } = createMockTxPool({
            handlers: async (sql, params) => {
                if (/INSERT INTO public\.consignment_partners/.test(sql)) {
                    return {
                        rows: [{
                            id: PARTNER_A,
                            name: params[0],
                            is_active: params[1],
                            version: '1',
                            created_at: new Date(),
                            updated_at: new Date(),
                        }],
                    };
                }
                return { rows: [] };
            },
        });
        const service = createConsignmentService({
            db,
            auditService: { recordAuditLog: async (_c, e) => auditCalls.push(e) },
        });

        const partner = await service.createPartner({
            actorId: OWNER_ID,
            actorSessionId: SESSION_ID,
            data: { name: '  Mitra Nusantara  ' },
        });
        assert.equal(partner.name, 'Mitra Nusantara');
        assert.equal(auditCalls.length, 1);
        assert.equal(auditCalls[0].action, 'CONSIGNMENT_PARTNER_CREATED');

        const dupMock = createMockTxPool({
            handlers: async () => {
                const err = new Error('dup');
                err.code = '23505';
                err.constraint = 'uq_consignment_partners_name_ci';
                throw err;
            },
        });
        const dupService = createConsignmentService({
            db: dupMock.db,
            auditService: { recordAuditLog: async () => {} },
        });
        await assert.rejects(
            () =>
                dupService.createPartner({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    data: { name: 'mitra nusantara' },
                }),
            (err) => err.statusCode === 409
        );
    });

    it('createBranch menolak mitra tidak aktif (400) dan mencatat audit log dengan address saat mitra aktif', async () => {
        const inactivePartnerMock = createMockTxPool({
            handlers: async (sql) => {
                if (/FROM public\.consignment_partners/.test(sql)) {
                    return { rows: [{ id: PARTNER_A, name: 'Mitra A', is_active: false }] };
                }
                return { rows: [] };
            },
        });
        const inactiveService = createConsignmentService({
            db: inactivePartnerMock.db,
            auditService: { recordAuditLog: async () => {} },
        });
        await assert.rejects(
            () =>
                inactiveService.createBranch({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    data: { partner_id: PARTNER_A, name: 'Cabang 1' },
                }),
            (err) => err.statusCode === 400
        );

        const auditCalls = [];
        const activeMock = createMockTxPool({
            handlers: async (sql, params) => {
                if (/FROM public\.consignment_partners/.test(sql)) {
                    return { rows: [{ id: PARTNER_A, name: 'Mitra A', is_active: true }] };
                }
                if (/INSERT INTO public\.consignment_branches/.test(sql)) {
                    return {
                        rows: [{
                            id: BRANCH_ID,
                            partner_id: params[0],
                            name: params[1],
                            address: params[2],
                            city: params[3],
                            branch_code: params[4],
                            is_active: params[5],
                            version: '1',
                            created_at: new Date(),
                            updated_at: new Date(),
                        }],
                    };
                }
                return { rows: [] };
            },
        });
        const service = createConsignmentService({
            db: activeMock.db,
            auditService: { recordAuditLog: async (_c, e) => auditCalls.push(e) },
        });

        const branch = await service.createBranch({
            actorId: OWNER_ID,
            actorSessionId: SESSION_ID,
            data: {
                partner_id: PARTNER_A,
                name: 'Cabang 1',
                address: '  Jl. Raya Bogor  ',
                city: '  Bogor  ',
                branch_code: '  TM-01  ',
            },
        });
        assert.equal(branch.address, 'Jl. Raya Bogor');
        assert.equal(branch.city, 'Bogor');
        assert.equal(branch.branch_code, 'TM-01');
        assert.equal(branch.partner_name, 'Mitra A');
        assert.equal(auditCalls[0].action, 'CONSIGNMENT_BRANCH_CREATED');
        assert.equal(auditCalls[0].afterData.address, 'Jl. Raya Bogor');
        assert.equal(auditCalls[0].afterData.city, 'Bogor');
        assert.equal(auditCalls[0].afterData.branch_code, 'TM-01');
    });

    it('updateBranch menolak reparent saat sudah direferensikan (409), mengizinkan clear address/rename/deactivate, dan menolak reaktivasi saat mitra nonaktif', async () => {
        const currentBranch = {
            id: BRANCH_ID,
            partner_id: PARTNER_A,
            name: 'Cabang Lama',
            address: 'Jl. Melati',
            city: 'Jakarta Pusat',
            branch_code: 'TM-1024',
            is_active: true,
            version: '1',
            created_at: new Date(),
            updated_at: new Date(),
        };

        const refMock = createMockTxPool({
            handlers: async (sql, params) => {
                if (/FROM public\.consignment_branches[\s\S]*FOR UPDATE/.test(sql)) {
                    return { rows: [currentBranch] };
                }
                if (/FROM public\.consignment_partners[\s\S]*FOR SHARE/.test(sql)) {
                    return { rows: [{ id: PARTNER_A, name: 'Mitra A', is_active: false }] };
                }
                if (/UPDATE public\.consignment_branches/.test(sql)) {
                    return {
                        rows: [{
                            ...currentBranch,
                            partner_id: params[0],
                            name: params[1],
                            address: params[2],
                            city: params[3],
                            branch_code: params[4],
                            is_active: params[5],
                            version: '2',
                        }],
                    };
                }
                return { rows: [] };
            },
        });
        const refService = createConsignmentService({
            db: refMock.db,
            auditService: { recordAuditLog: async () => {} },
            checkBranchReferencedInFinance: async () => true,
        });

        await assert.rejects(
            () =>
                refService.updateBranch({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    branchId: BRANCH_ID,
                    data: { partner_id: PARTNER_B, version: 1 },
                }),
            (err) => err.statusCode === 409
        );

        // Rename, clear address, dan deactivate tetap diizinkan walau partner nonaktif dan cabang direferensikan
        const cleared = await refService.updateBranch({
            actorId: OWNER_ID,
            actorSessionId: SESSION_ID,
            branchId: BRANCH_ID,
            data: {
                partner_id: PARTNER_A,
                name: 'Cabang Baru',
                address: null,
                city: null,
                branch_code: null,
                is_active: false,
                version: 1,
            },
        });
        assert.equal(cleared.name, 'Cabang Baru');
        assert.equal(cleared.address, null);
        assert.equal(cleared.city, null);
        assert.equal(cleared.branch_code, null);
        assert.equal(cleared.is_active, false);

        // Reaktivasi cabang yang nonaktif ketika partner nonaktif wajib ditolak 400
        const inactiveBranchMock = createMockTxPool({
            handlers: async (sql) => {
                if (/FROM public\.consignment_branches[\s\S]*FOR UPDATE/.test(sql)) {
                    return { rows: [{ ...currentBranch, is_active: false }] };
                }
                if (/FROM public\.consignment_partners[\s\S]*FOR SHARE/.test(sql)) {
                    return { rows: [{ id: PARTNER_A, name: 'Mitra A', is_active: false }] };
                }
                return { rows: [] };
            },
        });
        const reactivateService = createConsignmentService({
            db: inactiveBranchMock.db,
            auditService: { recordAuditLog: async () => {} },
        });
        await assert.rejects(
            () =>
                reactivateService.updateBranch({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    branchId: BRANCH_ID,
                    data: { is_active: true, version: 1 },
                }),
            (err) => err.statusCode === 400
        );
    });

    it('defaultCheckBranchReferencedInFinance memeriksa sales dan expenses dengan tepat', async () => {
        const noTables = await defaultCheckBranchReferencedInFinance(
            { query: async () => ({ rows: [{ has_sales: false, has_expenses: false }] }) },
            BRANCH_ID
        );
        assert.equal(noTables, false);

        const salesHit = await defaultCheckBranchReferencedInFinance(
            {
                query: async (sql) => {
                    if (/to_regclass/.test(sql)) {
                        return { rows: [{ has_sales: true, has_expenses: true }] };
                    }
                    if (/FROM public\.sales/.test(sql)) {
                        return { rows: [{ is_referenced: true }] };
                    }
                    return { rows: [{ is_referenced: false }] };
                },
            },
            BRANCH_ID
        );
        assert.equal(salesHit, true);

        const expenseHit = await defaultCheckBranchReferencedInFinance(
            {
                query: async (sql) => {
                    if (/to_regclass/.test(sql)) {
                        return { rows: [{ has_sales: true, has_expenses: true }] };
                    }
                    if (/FROM public\.sales/.test(sql)) {
                        return { rows: [{ is_referenced: false }] };
                    }
                    if (/FROM public\.expenses/.test(sql)) {
                        return { rows: [{ is_referenced: true }] };
                    }
                    return { rows: [{ is_referenced: false }] };
                },
            },
            BRANCH_ID
        );
        assert.equal(expenseHit, true);
    });
});