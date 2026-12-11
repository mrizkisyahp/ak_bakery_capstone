const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createEventAssignmentService } = require('../../src/services/eventAssignment.service');

const OWNER_ID = '00000000-0000-4000-8000-000000000001';
const SESSION_ID = '00000000-0000-4000-8000-000000000002';
const SPG_ID = '00000000-0000-4000-8000-000000000003';
const EVENT_ID = '00000000-0000-4000-8000-000000000010';
const PERIOD_ID = '00000000-0000-4000-8000-000000000020';
const ASSIGN_ID = '00000000-0000-4000-8000-000000000030';

function createMockTxPool({
    actorRow = { id: OWNER_ID, role: 'SUPERADMIN', is_active: true, username: 'owner' },
    handlers,
    queryHandler = async () => ({ rows: [] }),
}) {
    const client = {
        query: async (sql, params) => {
            if (/^BEGIN|^COMMIT|^ROLLBACK/.test(sql)) return { rows: [] };
            if (/FROM public\.users/.test(sql) && params && params[0] === OWNER_ID) {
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
        db: {
            query: queryHandler,
            pool: { connect: async () => client },
        },
    };
}

describe('eventAssignment.service', () => {
    it('createAssignment menolak user non-SPG/nonaktif, menolak rentang di luar periode, dan memetakan 23P01 ke 409', async () => {
        const nonSpgMock = createMockTxPool({
            handlers: async (sql) => {
                if (/FROM public\.users/.test(sql)) {
                    return {
                        rows: [{ id: SPG_ID, role: 'ADMIN', is_active: true, full_name: 'A', username: 'admin' }],
                    };
                }
                return { rows: [] };
            },
        });
        const nonSpgService = createEventAssignmentService({
            db: nonSpgMock.db,
            auditService: { recordAuditLog: async () => {} },
        });
        await assert.rejects(
            () =>
                nonSpgService.createAssignment({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    data: { period_id: PERIOD_ID, user_id: SPG_ID },
                }),
            (err) => err.statusCode === 400
        );

        const outOfRangeMock = createMockTxPool({
            handlers: async (sql) => {
                if (/FROM public\.users/.test(sql)) {
                    return {
                        rows: [{ id: SPG_ID, role: 'SPG', is_active: true, full_name: 'S', username: 'spg' }],
                    };
                }
                if (/SELECT event_id[\s\S]*FROM public\.event_periods/.test(sql)) {
                    return { rows: [{ event_id: EVENT_ID }] };
                }
                if (/FROM public\.events/.test(sql)) {
                    return { rows: [{ id: EVENT_ID, name: 'Event', is_active: true }] };
                }
                if (/FROM public\.event_periods/.test(sql)) {
                    return {
                        rows: [{
                            id: PERIOD_ID,
                            event_id: EVENT_ID,
                            starts_at: new Date('2026-06-01T01:00:00Z'),
                            ends_at: new Date('2026-06-03T17:00:00Z'),
                            location: 'Hall A',
                        }],
                    };
                }
                return { rows: [] };
            },
        });
        const outOfRangeService = createEventAssignmentService({
            db: outOfRangeMock.db,
            auditService: { recordAuditLog: async () => {} },
        });
        await assert.rejects(
            () =>
                outOfRangeService.createAssignment({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    data: {
                        period_id: PERIOD_ID,
                        user_id: SPG_ID,
                        starts_at: '2026-05-31T17:00:00Z',
                        ends_at: '2026-06-02T10:00:00Z',
                    },
                }),
            (err) => err.statusCode === 400
        );

        const overlapMock = createMockTxPool({
            handlers: async (sql) => {
                if (/FROM public\.users/.test(sql)) {
                    return {
                        rows: [{ id: SPG_ID, role: 'SPG', is_active: true, full_name: 'S', username: 'spg' }],
                    };
                }
                if (/SELECT event_id[\s\S]*FROM public\.event_periods/.test(sql)) {
                    return { rows: [{ event_id: EVENT_ID }] };
                }
                if (/FROM public\.events/.test(sql)) {
                    return { rows: [{ id: EVENT_ID, name: 'Event', is_active: true }] };
                }
                if (/FROM public\.event_periods/.test(sql)) {
                    return {
                        rows: [{
                            id: PERIOD_ID,
                            event_id: EVENT_ID,
                            starts_at: new Date('2026-06-01T00:00:00Z'),
                            ends_at: new Date('2026-06-03T17:00:00Z'),
                            location: 'Hall A',
                        }],
                    };
                }
                if (/INSERT INTO public\.event_assignments/.test(sql)) {
                    const err = new Error('excl');
                    err.code = '23P01';
                    err.constraint = 'excl_event_assignments_no_overlap';
                    throw err;
                }
                return { rows: [] };
            },
        });
        const overlapService = createEventAssignmentService({
            db: overlapMock.db,
            auditService: { recordAuditLog: async () => {} },
        });
        await assert.rejects(
            () =>
                overlapService.createAssignment({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    data: { period_id: PERIOD_ID, user_id: SPG_ID },
                }),
            (err) => err.statusCode === 409
        );
    });

    it('updateAssignment & revokeAssignment menolak mutasi pada assignment yang sudah dicabut (409), dan updateAssignment menolak SPG/event nonaktif (400)', async () => {
        const revokedRow = {
            id: ASSIGN_ID,
            period_id: PERIOD_ID,
            user_id: SPG_ID,
            starts_at: new Date('2026-06-01T00:00:00Z'),
            ends_at: new Date('2026-06-03T00:00:00Z'),
            revoked_at: new Date('2026-06-01T05:00:00Z'),
            assigned_by: OWNER_ID,
            version: '2',
            created_at: new Date(),
        };

        const mock = createMockTxPool({
            handlers: async (sql, params) => {
                if (/SELECT period_id, user_id[\s\S]*FROM public\.event_assignments/.test(sql)) {
                    return { rows: [{ period_id: PERIOD_ID, user_id: SPG_ID }] };
                }
                if (/SELECT period_id[\s\S]*FROM public\.event_assignments/.test(sql)) {
                    return { rows: [{ period_id: PERIOD_ID }] };
                }
                if (/SELECT event_id[\s\S]*FROM public\.event_periods/.test(sql)) {
                    return { rows: [{ event_id: EVENT_ID }] };
                }
                if (/FROM public\.users/.test(sql) && params && params[0] === SPG_ID) {
                    return {
                        rows: [{ id: SPG_ID, role: 'SPG', is_active: true, full_name: 'S', username: 'spg' }],
                    };
                }
                if (/FROM public\.events/.test(sql)) {
                    return { rows: [{ id: EVENT_ID, name: 'Event', is_active: true }] };
                }
                if (/FROM public\.event_periods/.test(sql)) {
                    return {
                        rows: [{
                            id: PERIOD_ID,
                            event_id: EVENT_ID,
                            starts_at: new Date('2026-06-01T00:00:00Z'),
                            ends_at: new Date('2026-06-04T00:00:00Z'),
                            location: 'Hall A',
                        }],
                    };
                }
                if (/FROM public\.event_assignments[\s\S]*FOR UPDATE/.test(sql)) {
                    return { rows: [revokedRow] };
                }
                return { rows: [] };
            },
        });
        const service = createEventAssignmentService({
            db: mock.db,
            auditService: { recordAuditLog: async () => {} },
        });

        await assert.rejects(
            () =>
                service.updateAssignment({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    assignmentId: ASSIGN_ID,
                    data: { ends_at: '2026-06-02', version: 2 },
                }),
            (err) => err.statusCode === 409
        );

        await assert.rejects(
            () =>
                service.revokeAssignment({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    assignmentId: ASSIGN_ID,
                    data: { version: 2 },
                }),
            (err) => err.statusCode === 409
        );

        const inactiveEventMock = createMockTxPool({
            handlers: async (sql, params) => {
                if (/SELECT period_id, user_id[\s\S]*FROM public\.event_assignments/.test(sql)) {
                    return { rows: [{ period_id: PERIOD_ID, user_id: SPG_ID }] };
                }
                if (/SELECT event_id[\s\S]*FROM public\.event_periods/.test(sql)) {
                    return { rows: [{ event_id: EVENT_ID }] };
                }
                if (/FROM public\.users/.test(sql) && params && params[0] === SPG_ID) {
                    return {
                        rows: [{ id: SPG_ID, role: 'SPG', is_active: true, full_name: 'S', username: 'spg' }],
                    };
                }
                if (/FROM public\.events/.test(sql)) {
                    return { rows: [{ id: EVENT_ID, name: 'Event', is_active: false }] };
                }
                return { rows: [] };
            },
        });
        const inactiveEvService = createEventAssignmentService({
            db: inactiveEventMock.db,
            auditService: { recordAuditLog: async () => {} },
        });
        await assert.rejects(
            () =>
                inactiveEvService.updateAssignment({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    assignmentId: ASSIGN_ID,
                    data: { ends_at: '2026-06-02', version: 1 },
                }),
            (err) => err.statusCode === 400
        );

        const inactiveSpgMock = createMockTxPool({
            handlers: async (sql, params) => {
                if (/SELECT period_id, user_id[\s\S]*FROM public\.event_assignments/.test(sql)) {
                    return { rows: [{ period_id: PERIOD_ID, user_id: SPG_ID }] };
                }
                if (/SELECT event_id[\s\S]*FROM public\.event_periods/.test(sql)) {
                    return { rows: [{ event_id: EVENT_ID }] };
                }
                if (/FROM public\.users/.test(sql) && params && params[0] === SPG_ID) {
                    return {
                        rows: [{ id: SPG_ID, role: 'SPG', is_active: false, full_name: 'S', username: 'spg' }],
                    };
                }
                return { rows: [] };
            },
        });
        const inactiveSpgService = createEventAssignmentService({
            db: inactiveSpgMock.db,
            auditService: { recordAuditLog: async () => {} },
        });
        await assert.rejects(
            () =>
                inactiveSpgService.updateAssignment({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    assignmentId: ASSIGN_ID,
                    data: { ends_at: '2026-06-02', version: 1 },
                }),
            (err) => err.statusCode === 400
        );
    });

    it('getActiveAssignmentForSpg mengembalikan null, single formatted assignment, atau 500 jika ada duplikasi', async () => {
        const emptyService = createEventAssignmentService({
            db: { query: async () => ({ rows: [] }), pool: { connect: async () => ({}) } },
        });
        assert.equal(await emptyService.getActiveAssignmentForSpg(SPG_ID), null);

        const row = {
            id: ASSIGN_ID,
            period_id: PERIOD_ID,
            user_id: SPG_ID,
            starts_at: new Date(),
            ends_at: new Date(Date.now() + 3600_000),
            revoked_at: null,
            assigned_by: OWNER_ID,
            version: '1',
            created_at: new Date(),
            event_id: EVENT_ID,
            event_name: 'Bazaar',
            event_is_active: true,
            period_location: 'Lobby',
            period_starts_at: new Date(),
            period_ends_at: new Date(Date.now() + 7200_000),
        };
        const singleService = createEventAssignmentService({
            db: { query: async () => ({ rows: [row] }), pool: { connect: async () => ({}) } },
        });
        const found = await singleService.getActiveAssignmentForSpg(SPG_ID);
        assert.equal(found.id, ASSIGN_ID);
        assert.equal(found.period.event_name, 'Bazaar');

        const dupService = createEventAssignmentService({
            db: { query: async () => ({ rows: [row, { ...row, id: 'other' }] }), pool: { connect: async () => ({}) } },
        });
        await assert.rejects(
            () => dupService.getActiveAssignmentForSpg(SPG_ID),
            (err) => err.statusCode === 500
        );
    });

    it('verifyActiveEventAssignmentInTx memvalidasi UUID, urutan lock asiklik, filter periodId, serta cabang 403/500', async () => {
        const service = createEventAssignmentService({
            db: { query: async () => ({ rows: [] }), pool: { connect: async () => ({}) } },
        });

        await assert.rejects(
            () => service.verifyActiveEventAssignmentInTx({ query: async () => ({ rows: [] }) }, { userId: 'bad-uuid' }),
            (err) => err.statusCode === 400
        );
        await assert.rejects(
            () =>
                service.verifyActiveEventAssignmentInTx(
                    { query: async () => ({ rows: [] }) },
                    { userId: SPG_ID, periodId: 'bad-period' }
                ),
            (err) => err.statusCode === 400
        );

        // Sukses dengan urutan lock users -> events -> event_periods -> event_assignments & statement_timestamp()
        const lockSteps = [];
        const startsAt = new Date(Date.now() - 3600_000);
        const endsAt = new Date(Date.now() + 3600_000);
        const okClient = {
            query: async (sql, params) => {
                if (/FROM public\.users[\s\S]*FOR SHARE/.test(sql)) {
                    lockSteps.push('users');
                    return { rows: [{ id: SPG_ID, role: 'SPG', is_active: true }] };
                }
                if (/SELECT a\.id, a\.period_id, p\.event_id/.test(sql)) {
                    lockSteps.push('candidate');
                    assert.match(sql, /statement_timestamp\(\)/);
                    assert.doesNotMatch(sql, /clock_timestamp\(\)/);
                    assert.equal(params[1], PERIOD_ID);
                    return { rows: [{ id: ASSIGN_ID, period_id: PERIOD_ID, event_id: EVENT_ID }] };
                }
                if (/FROM public\.events[\s\S]*FOR SHARE/.test(sql)) {
                    lockSteps.push('events');
                    return { rows: [{ id: EVENT_ID, name: 'Bazaar', is_active: true }] };
                }
                if (/FROM public\.event_periods[\s\S]*FOR SHARE/.test(sql)) {
                    lockSteps.push('event_periods');
                    assert.match(sql, /statement_timestamp\(\)/);
                    return {
                        rows: [{
                            id: PERIOD_ID,
                            event_id: EVENT_ID,
                            location: 'Hall A',
                            starts_at: startsAt,
                            ends_at: endsAt,
                            is_currently_open: true,
                        }],
                    };
                }
                if (/FROM public\.event_assignments[\s\S]*FOR SHARE/.test(sql)) {
                    lockSteps.push('event_assignments');
                    assert.match(sql, /statement_timestamp\(\)/);
                    return {
                        rows: [{
                            version: '1',
                            id: ASSIGN_ID,
                            period_id: PERIOD_ID,
                            user_id: SPG_ID,
                            starts_at: startsAt,
                            ends_at: endsAt,
                            revoked_at: null,
                            assigned_by: OWNER_ID,
                            created_at: startsAt,
                            is_currently_active: true,
                        }],
                    };
                }
                return { rows: [] };
            },
        };
        const active = await service.verifyActiveEventAssignmentInTx(okClient, {
            userId: SPG_ID,
            periodId: PERIOD_ID,
        });
        assert.deepEqual(lockSteps, ['users', 'candidate', 'events', 'event_periods', 'event_assignments']);
        assert.equal(active.id, ASSIGN_ID);
        assert.equal(active.period.event_name, 'Bazaar');

        // 403 ketika bukan SPG / nonaktif
        await assert.rejects(
            () =>
                service.verifyActiveEventAssignmentInTx(
                    { query: async () => ({ rows: [{ id: SPG_ID, role: 'ADMIN', is_active: true }] }) },
                    { userId: SPG_ID }
                ),
            (err) => err.statusCode === 403
        );

        // 403 ketika tidak ada candidate aktif
        await assert.rejects(
            () =>
                service.verifyActiveEventAssignmentInTx(
                    {
                        query: async (sql) => {
                            if (/FROM public\.users/.test(sql)) {
                                return { rows: [{ id: SPG_ID, role: 'SPG', is_active: true }] };
                            }
                            return { rows: [] };
                        },
                    },
                    { userId: SPG_ID }
                ),
            (err) => err.statusCode === 403
        );

        // 500 ketika candidate > 1
        await assert.rejects(
            () =>
                service.verifyActiveEventAssignmentInTx(
                    {
                        query: async (sql) => {
                            if (/FROM public\.users/.test(sql)) {
                                return { rows: [{ id: SPG_ID, role: 'SPG', is_active: true }] };
                            }
                            return {
                                rows: [
                                    { id: ASSIGN_ID, period_id: PERIOD_ID, event_id: EVENT_ID },
                                    { id: 'other', period_id: PERIOD_ID, event_id: EVENT_ID },
                                ],
                            };
                        },
                    },
                    { userId: SPG_ID }
                ),
            (err) => err.statusCode === 500
        );

        // 403 ketika event/periode/assignment berubah tidak aktif pasca-lock
        for (const mode of ['inactiveEvent', 'closedPeriod', 'revokedAssignment']) {
            await assert.rejects(
                () =>
                    service.verifyActiveEventAssignmentInTx(
                        {
                            query: async (sql) => {
                                if (/FROM public\.users/.test(sql)) {
                                    return { rows: [{ id: SPG_ID, role: 'SPG', is_active: true }] };
                                }
                                if (/SELECT a\.id, a\.period_id, p\.event_id/.test(sql)) {
                                    return { rows: [{ id: ASSIGN_ID, period_id: PERIOD_ID, event_id: EVENT_ID }] };
                                }
                                if (/FROM public\.events/.test(sql)) {
                                    return { rows: [{ id: EVENT_ID, name: 'B', is_active: mode !== 'inactiveEvent' }] };
                                }
                                if (/FROM public\.event_periods/.test(sql)) {
                                    return {
                                        rows: [{
                                            id: PERIOD_ID,
                                            event_id: EVENT_ID,
                                            location: 'Hall A',
                                            starts_at: startsAt,
                                            ends_at: endsAt,
                                            is_currently_open: mode !== 'closedPeriod',
                                        }],
                                    };
                                }
                                if (/FROM public\.event_assignments/.test(sql)) {
                                    return {
                                        rows: [{
                                            id: ASSIGN_ID,
                                            period_id: PERIOD_ID,
                                            is_currently_active: mode !== 'revokedAssignment',
                                        }],
                                    };
                                }
                                return { rows: [] };
                            },
                        },
                        { userId: SPG_ID }
                    ),
                (err) => err.statusCode === 403
            );
        }
    });

    it('listAssignmentsForSpg memvalidasi argumen, mengisolasi user_id/SPG aktif/non-revoked, dan memfilter status', async () => {
        const calls = [];
        const startsAt = new Date('2026-06-10T01:00:00Z');
        const endsAt = new Date('2026-06-12T10:00:00Z');

        const service = createEventAssignmentService({
            db: {
                query: async (sql, params) => {
                    calls.push({ sql, params });
                    if (/count\(\*\)::int AS total/.test(sql)) {
                        return { rows: [{ total: 1 }] };
                    }
                    return {
                        rows: [
                            {
                                id: ASSIGN_ID,
                                period_id: PERIOD_ID,
                                user_id: SPG_ID,
                                starts_at: startsAt,
                                ends_at: endsAt,
                                revoked_at: null,
                                assigned_by: OWNER_ID,
                                version: '1',
                                created_at: startsAt,
                                event_id: EVENT_ID,
                                event_name: 'Expo Bekasi',
                                event_is_active: true,
                                period_location: 'Booth 1',
                                period_starts_at: startsAt,
                                period_ends_at: endsAt,
                                is_active_now: false,
                                assignment_status: 'upcoming',
                            },
                        ],
                    };
                },
                pool: { connect: async () => ({ query: async () => ({ rows: [] }), release: () => {} }) },
            },
            auditService: { recordAuditLog: async () => {} },
        });

        await assert.rejects(
            () => service.listAssignmentsForSpg({ userId: 'not-a-uuid' }),
            (err) => err.statusCode === 400
        );
        await assert.rejects(
            () => service.listAssignmentsForSpg({ userId: SPG_ID, page: 0 }),
            (err) => err.statusCode === 400
        );
        await assert.rejects(
            () => service.listAssignmentsForSpg({ userId: SPG_ID, limit: 101 }),
            (err) => err.statusCode === 400
        );
        await assert.rejects(
            () => service.listAssignmentsForSpg({ userId: SPG_ID, status: 'revoked' }),
            (err) => err.statusCode === 400
        );
        await assert.rejects(
            () => service.listAssignmentsForSpg({ userId: SPG_ID, status: '' }),
            (err) => err.statusCode === 400
        );

        const res = await service.listAssignmentsForSpg({
            userId: SPG_ID.toUpperCase(),
            page: 1,
            limit: 10,
            status: 'upcoming',
            sortOrder: 'DESC',
        });

        assert.equal(calls.length, 2);
        assert.match(calls[1].sql, /a\.user_id = \$1/);
        assert.match(calls[1].sql, /u\.role = 'SPG'/);
        assert.match(calls[1].sql, /u\.is_active = true/);
        assert.match(calls[1].sql, /a\.revoked_at IS NULL/);
        assert.match(calls[1].sql, /a\.starts_at > statement_timestamp\(\) OR p\.starts_at > statement_timestamp\(\)/);
        assert.match(calls[1].sql, /ORDER BY a\.starts_at DESC, a\.id DESC/);
        assert.deepEqual(calls[1].params, [SPG_ID, 10, 0]);
        assert.equal(res.assignments.length, 1);
        assert.equal(res.assignments[0].status, 'upcoming');
        assert.equal(res.assignments[0].is_active_now, false);
        assert.equal(res.assignments[0].period.event_name, 'Expo Bekasi');
        assert.equal(res.pagination.total, 1);
    });

    it('listAssignments hanya memuat performance_summary saat includeSummary=true dengan 2 query batch dan nilai default nol yang aman', async () => {
        const SPG_2 = '00000000-0000-4000-8000-000000000004';
        const ASSIGN_2 = '00000000-0000-4000-8000-000000000031';
        const startsAt = new Date('2026-06-10T01:00:00Z');
        const endsAt = new Date('2026-06-12T10:00:00Z');
        const calls = [];

        const mockAssignmentRows = [
            {
                id: ASSIGN_ID,
                period_id: PERIOD_ID,
                user_id: SPG_ID,
                starts_at: startsAt,
                ends_at: endsAt,
                revoked_at: null,
                assigned_by: OWNER_ID,
                version: '1',
                created_at: startsAt,
                user_full_name: 'Siti',
                user_username: 'siti_spg',
                user_is_active: true,
                assigned_by_username: 'owner',
                event_id: EVENT_ID,
                event_name: 'Expo Depok',
                event_is_active: true,
                period_location: 'Booth A',
                period_starts_at: startsAt,
                period_ends_at: endsAt,
            },
            {
                id: ASSIGN_2,
                period_id: PERIOD_ID,
                user_id: SPG_2,
                starts_at: startsAt,
                ends_at: endsAt,
                revoked_at: null,
                assigned_by: OWNER_ID,
                version: '2',
                created_at: startsAt,
                user_full_name: 'Budi',
                user_username: 'budi_spg',
                user_is_active: true,
                assigned_by_username: 'owner',
                event_id: EVENT_ID,
                event_name: 'Expo Depok',
                event_is_active: true,
                period_location: 'Booth A',
                period_starts_at: startsAt,
                period_ends_at: endsAt,
            },
        ];

        const service = createEventAssignmentService({
            db: {
                query: async (sql, params) => {
                    calls.push({ sql, params });
                    if (/count\(\*\)::int AS total/.test(sql)) {
                        return { rows: [{ total: 2 }] };
                    }
                    if (/FROM public\.event_assignments a/.test(sql)) {
                        return { rows: mockAssignmentRows };
                    }
                    if (/FROM public\.sales s/.test(sql)) {
                        return {
                            rows: [
                                {
                                    period_id: PERIOD_ID,
                                    user_id: SPG_ID,
                                    total_transactions: 3,
                                    total_revenue: '125000.00',
                                    total_items_sold: 9,
                                },
                            ],
                        };
                    }
                    if (/FROM public\.event_daily_stocks eds/.test(sql)) {
                        return {
                            rows: [
                                {
                                    period_id: PERIOD_ID,
                                    stock_date: '2026-06-11',
                                    remaining_stock_pcs: 14,
                                },
                            ],
                        };
                    }
                    return { rows: [] };
                },
                pool: { connect: async () => ({ query: async () => ({ rows: [] }), release: () => {} }) },
            },
            auditService: { recordAuditLog: async () => {} },
        });

        await assert.rejects(
            () => service.listAssignments({ includeSummary: 'true' }),
            (err) => err.statusCode === 400
        );

        const withoutSummary = await service.listAssignments({ includeSummary: false });
        assert.equal(calls.length, 2);
        assert.equal('performance_summary' in withoutSummary.assignments[0], false);

        calls.length = 0;
        const withSummary = await service.listAssignments({ includeSummary: true });
        assert.equal(calls.length, 4);
        assert.deepEqual(withSummary.assignments[0].performance_summary, {
            total_revenue: '125000.00',
            total_items_sold: 9,
            total_transactions: 3,
            remaining_stock_pcs: 14,
            remaining_stock_date: '2026-06-11',
        });
        assert.deepEqual(withSummary.assignments[1].performance_summary, {
            total_revenue: '0.00',
            total_items_sold: 0,
            total_transactions: 0,
            remaining_stock_pcs: 14,
            remaining_stock_date: '2026-06-11',
        });
    });
});