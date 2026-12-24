const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createUserService } = require('../../src/services/user.service');

const ACTOR_ID = '00000000-0000-4000-8000-000000000010';
const TARGET_SMALLER_ID = '00000000-0000-4000-8000-000000000005';
const TARGET_LARGER_ID = '00000000-0000-4000-8000-000000000020';
const SESSION_ID = '00000000-0000-4000-8000-000000000099';

function createBaseUserRow(overrides = {}) {
    return {
        id: ACTOR_ID,
        full_name: 'Owner Test',
        username: 'owner_test',
        email: 'owner@example.test',
        phone_number: '081234567890',
        address: 'Jl. Toko No. 1',
        role: 'SUPERADMIN',
        is_active: true,
        must_change_password: false,
        version: '1',
        created_at: new Date('2026-12-01T00:00:00Z'),
        updated_at: new Date('2026-12-01T00:00:00Z'),
        ...overrides,
    };
}

describe('user.service (unit & locking guards)', () => {
    it('createUser menjalankan Argon2 hashPassword SEBELUM memanggil pool.connect() dan menolak 401 jika sesi dicabut', async () => {
        const events = [];
        let inserted = false;
        let rolledBack = false;
        let released = false;

        const service = createUserService({
            db: {
                pool: {
                    connect: async () => {
                        events.push('connect');
                        return {
                            query: async (sql) => {
                                if (sql.startsWith('BEGIN')) return {};
                                if (sql.includes('FROM public.users') && sql.includes('FOR SHARE')) {
                                    return { rows: [{ id: ACTOR_ID, role: 'SUPERADMIN', is_active: true }] };
                                }
                                if (sql.includes('FROM public.user_sessions') && sql.includes('FOR SHARE')) {
                                    return { rows: [{ id: SESSION_ID, revoked_at: new Date() }] };
                                }
                                if (sql.includes('INSERT INTO public.users')) {
                                    inserted = true;
                                    return { rows: [] };
                                }
                                if (sql === 'ROLLBACK') {
                                    rolledBack = true;
                                    return {};
                                }
                                throw new Error(`Unexpected SQL: ${sql}`);
                            },
                            release: () => {
                                released = true;
                            },
                        };
                    },
                },
            },
            passwordUtil: {
                hashPassword: async () => {
                    events.push('hashPassword');
                    return '$argon2id$hashed';
                },
            },
        });

        await assert.rejects(
            () => service.createUser({
                actorId: ACTOR_ID,
                actorSessionId: SESSION_ID,
                data: {
                    full_name: 'Baru',
                    username: 'spg_baru',
                    email: 'spg@example.test',
                    phone_number: '081234567890',
                    address: 'Jl. Uji',
                    role: 'SPG',
                    temporary_password: 'TempPassword123!',
                },
            }),
            (err) => err.statusCode === 401
        );

        assert.deepEqual(events, ['hashPassword', 'connect']);
        assert.equal(inserted, false);
        assert.equal(rolledBack, true);
        assert.equal(released, true);
    });

    it('createUser menolak 403 saat role actor turun menjadi non-SUPERADMIN sebelum transaksi', async () => {
        let rolledBack = false;
        const service = createUserService({
            db: {
                pool: {
                    connect: async () => ({
                        query: async (sql) => {
                            if (sql.startsWith('BEGIN')) return {};
                            if (sql.includes('FROM public.users') && sql.includes('FOR SHARE')) {
                                return { rows: [{ id: ACTOR_ID, role: 'ADMIN', is_active: true }] };
                            }
                            if (sql === 'ROLLBACK') {
                                rolledBack = true;
                                return {};
                            }
                            throw new Error(`Unexpected SQL: ${sql}`);
                        },
                        release: () => {},
                    }),
                },
            },
            passwordUtil: { hashPassword: async () => '$argon2id$hashed' },
        });

        await assert.rejects(
            () => service.createUser({
                actorId: ACTOR_ID,
                actorSessionId: SESSION_ID,
                data: {
                    full_name: 'Baru',
                    username: 'spg_baru',
                    email: 'spg@example.test',
                    phone_number: '081234567890',
                    address: 'Jl. Uji',
                    role: 'SPG',
                    temporary_password: 'TempPassword123!',
                },
            }),
            (err) => err.statusCode === 403
        );
        assert.equal(rolledBack, true);
    });

    it('createUser memetakan konflik 23505 (username/email) ke 409 dan meneruskan rollbackError saat ROLLBACK gagal', async () => {
        for (const constraint of ['uq_users_username_ci', 'uq_users_email_ci']) {
            let rolledBack = false;
            const service = createUserService({
                db: {
                    pool: {
                        connect: async () => ({
                            query: async (sql) => {
                                if (sql.startsWith('BEGIN')) return {};
                                if (sql.includes('FROM public.users') && sql.includes('FOR SHARE')) {
                                    return { rows: [{ id: ACTOR_ID, role: 'SUPERADMIN', is_active: true }] };
                                }
                                if (sql.includes('FROM public.user_sessions') && sql.includes('FOR SHARE')) {
                                    return { rows: [{ id: SESSION_ID, revoked_at: null }] };
                                }
                                if (sql.includes('clock_timestamp()')) {
                                    return { rows: [{ is_unexpired: true }] };
                                }
                                if (sql.includes('INSERT INTO public.users')) {
                                    const pgErr = new Error('duplicate key');
                                    pgErr.code = '23505';
                                    pgErr.constraint = constraint;
                                    throw pgErr;
                                }
                                if (sql === 'ROLLBACK') {
                                    rolledBack = true;
                                    return {};
                                }
                                throw new Error(`Unexpected SQL: ${sql}`);
                            },
                            release: () => {},
                        }),
                    },
                },
                passwordUtil: { hashPassword: async () => '$argon2id$hashed' },
            });

            await assert.rejects(
                () => service.createUser({
                    actorId: ACTOR_ID,
                    actorSessionId: SESSION_ID,
                    data: {
                        full_name: 'Baru',
                        username: 'spg_baru',
                        email: 'spg@example.test',
                        phone_number: '081234567890',
                        address: 'Jl. Uji',
                        role: 'SPG',
                        temporary_password: 'TempPassword123!',
                    },
                }),
                (err) => err.statusCode === 409
            );
            assert.equal(rolledBack, true);
        }

        const expectedRollbackErr = new Error('Rollback failure');
        let releasedWith;
        const failRollbackService = createUserService({
            db: {
                pool: {
                    connect: async () => ({
                        query: async (sql) => {
                            if (sql.startsWith('BEGIN')) return {};
                            if (sql.includes('FROM public.users') && sql.includes('FOR SHARE')) {
                                throw new Error('DB read fail');
                            }
                            if (sql === 'ROLLBACK') {
                                throw expectedRollbackErr;
                            }
                            throw new Error(`Unexpected SQL: ${sql}`);
                        },
                        release: (err) => {
                            releasedWith = err;
                        },
                    }),
                },
            },
            passwordUtil: { hashPassword: async () => '$argon2id$hashed' },
        });

        await assert.rejects(
            () => failRollbackService.createUser({
                actorId: ACTOR_ID,
                actorSessionId: SESSION_ID,
                data: {
                    full_name: 'Baru',
                    username: 'spg_baru',
                    email: 'spg@example.test',
                    phone_number: '081234567890',
                    address: 'Jl. Uji',
                    role: 'SPG',
                    temporary_password: 'TempPassword123!',
                },
            }),
            /DB read fail/
        );
        assert.equal(releasedWith, expectedRollbackErr);
    });

    it('updateUserByOwner mengunci UUID users secara ascending dan mengambil pg_advisory_xact_lock sebelum lock baris', async () => {
        for (const targetId of [TARGET_SMALLER_ID, TARGET_LARGER_ID]) {
            const lockSequence = [];
            const auditEvents = [];
            const service = createUserService({
                db: {
                    pool: {
                        connect: async () => ({
                            query: async (sql, params = []) => {
                                if (sql.startsWith('BEGIN')) return {};
                                if (sql.includes('pg_advisory_xact_lock')) {
                                    lockSequence.push('advisory');
                                    return { rows: [{ pg_advisory_xact_lock: '' }] };
                                }
                                if (sql.includes('FROM public.users') && (sql.includes('FOR SHARE') || sql.includes('FOR UPDATE'))) {
                                    lockSequence.push(`user:${params[0]}`);
                                    return {
                                        rows: [
                                            params[0] === ACTOR_ID
                                                ? createBaseUserRow({ id: ACTOR_ID, role: 'SUPERADMIN' })
                                                : createBaseUserRow({ id: targetId, role: 'SPG', is_active: true }),
                                        ],
                                    };
                                }
                                if (sql.includes('FROM public.user_sessions') && sql.includes('FOR SHARE')) {
                                    return { rows: [{ id: SESSION_ID, revoked_at: null }] };
                                }
                                if (sql.includes('clock_timestamp()')) {
                                    return { rows: [{ is_unexpired: true }] };
                                }
                                if (sql.includes('UPDATE public.users')) {
                                    return {
                                        rows: [createBaseUserRow({ id: targetId, role: 'ADMIN', is_active: true, version: '2' })],
                                    };
                                }
                                if (sql.includes('UPDATE public.user_sessions')) {
                                    return { rows: [] };
                                }
                                if (sql.includes('UPDATE public.account_tokens')) {
                                    lockSequence.push('invalidate_reset_tokens');
                                    return { rows: [] };
                                }
                                if (sql.includes('INSERT INTO public.audit_logs')) {
                                    auditEvents.push({
                                        action: params[1],
                                        before: JSON.parse(params[4]),
                                        after: JSON.parse(params[5]),
                                    });
                                    return {
                                        rows: [{
                                            id: '00000000-0000-4000-8000-000000000501',
                                            actor_id: params[0],
                                            action: params[1],
                                            entity_type: params[2],
                                            entity_id: params[3],
                                            before_data: JSON.parse(params[4]),
                                            after_data: JSON.parse(params[5]),
                                            reason: params[6],
                                            operation_id: params[7],
                                            created_at: new Date('2026-12-04T00:00:00Z'),
                                        }],
                                    };
                                }
                                if (sql === 'COMMIT') {
                                    auditEvents.push({ commit: true });
                                    return {};
                                }
                                throw new Error(`Unexpected SQL: ${sql}`);
                            },
                            release: () => {},
                        }),
                    },
                },
            });

            const res = await service.updateUserByOwner({
                actorId: ACTOR_ID,
                actorSessionId: SESSION_ID,
                targetUserId: targetId,
                data: { role: 'ADMIN' },
            });
            assert.equal(res.user.version, 2);

            const expectedOrder = [ACTOR_ID, targetId].sort();
            assert.deepEqual(lockSequence, ['advisory', `user:${expectedOrder[0]}`, `user:${expectedOrder[1]}`, 'invalidate_reset_tokens']);
            assert.equal(auditEvents.length, 2);
            assert.equal(auditEvents[0].action, 'USER_UPDATED_BY_OWNER');
            assert.equal(auditEvents[1].commit, true);
            assert.equal(auditEvents[0].after.reset_tokens_invalidated, true);
            assert.equal(auditEvents[0].after.email, undefined);
            assert.equal(auditEvents[0].after.phone_number, undefined);
            assert.equal(auditEvents[0].after.address, undefined);
            assert.equal(auditEvents[0].after.full_name, undefined);
        }
    });

    it('updateUserByOwner menolak 409 jika menurunkan SUPERADMIN aktif terakhir atau version bentrok', async () => {
        for (const scenario of ['last_superadmin', 'version_mismatch']) {
            let updatedUsers = false;
            let rolledBack = false;

            const service = createUserService({
                db: {
                    pool: {
                        connect: async () => ({
                            query: async (sql) => {
                                if (sql.startsWith('BEGIN')) return {};
                                if (sql.includes('pg_advisory_xact_lock')) return {};
                                if (sql.includes('FROM public.users') && sql.includes('FOR UPDATE')) {
                                    return { rows: [createBaseUserRow({ id: ACTOR_ID, role: 'SUPERADMIN', version: '3' })] };
                                }
                                if (sql.includes('FROM public.user_sessions') && sql.includes('FOR SHARE')) {
                                    return { rows: [{ id: SESSION_ID, revoked_at: null }] };
                                }
                                if (sql.includes('clock_timestamp()')) {
                                    return { rows: [{ is_unexpired: true }] };
                                }
                                if (sql.includes('active_superadmins')) {
                                    return { rows: [{ active_superadmins: 1 }] };
                                }
                                if (sql.includes('UPDATE public.users')) {
                                    updatedUsers = true;
                                    return { rows: [] };
                                }
                                if (sql === 'ROLLBACK') {
                                    rolledBack = true;
                                    return {};
                                }
                                throw new Error(`Unexpected SQL: ${sql}`);
                            },
                            release: () => {},
                        }),
                    },
                },
            });

            await assert.rejects(
                () => service.updateUserByOwner({
                    actorId: ACTOR_ID,
                    actorSessionId: SESSION_ID,
                    targetUserId: ACTOR_ID,
                    data: scenario === 'last_superadmin' ? { role: 'ADMIN' } : { full_name: 'Baru', version: 2 },
                }),
                (err) => err.statusCode === 409
            );
            assert.equal(updatedUsers, false);
            assert.equal(rolledBack, true);
        }
    });

    it('updateSelfProfile menolak 401 jika clock_timestamp() menandai sesi kedaluwarsa dan 409 jika version bentrok', async () => {
        for (const scenario of ['expired', 'version_mismatch']) {
            let updatedUsers = false;
            let rolledBack = false;

            const service = createUserService({
                db: {
                    pool: {
                        connect: async () => ({
                            query: async (sql) => {
                                if (sql.startsWith('BEGIN')) return {};
                                if (sql.includes('FROM public.users') && sql.includes('FOR UPDATE')) {
                                    return { rows: [createBaseUserRow({ id: ACTOR_ID, role: 'SPG', version: '4' })] };
                                }
                                if (sql.includes('FROM public.user_sessions') && sql.includes('FOR UPDATE')) {
                                    return { rows: [{ id: SESSION_ID, revoked_at: null }] };
                                }
                                if (sql.includes('clock_timestamp()')) {
                                    return { rows: [{ is_unexpired: scenario !== 'expired' }] };
                                }
                                if (sql.includes('UPDATE public.users')) {
                                    updatedUsers = true;
                                    return { rows: [] };
                                }
                                if (sql === 'ROLLBACK') {
                                    rolledBack = true;
                                    return {};
                                }
                                throw new Error(`Unexpected SQL: ${sql}`);
                            },
                            release: () => {},
                        }),
                    },
                },
            });

            await assert.rejects(
                () => service.updateSelfProfile({
                    userId: ACTOR_ID,
                    sessionId: SESSION_ID,
                    data: scenario === 'expired' ? { full_name: 'Baru' } : { full_name: 'Baru', version: 1 },
                }),
                (err) => err.statusCode === (scenario === 'expired' ? 401 : 409)
            );
            assert.equal(updatedUsers, false);
            assert.equal(rolledBack, true);
        }
    });

    it('updateUserByOwner mengkanonisasi UUID huruf kapital untuk urutan lock dan self-demotion (revokedOwnSessions)', async () => {
        const lockOrder = [];
        const actorLower = '00000000-0000-4000-8000-0000000000aa';
        const targetUpper = '00000000-0000-4000-8000-0000000000BB';

        const orderService = createUserService({
            db: {
                pool: {
                    connect: async () => ({
                        query: async (sql, params = []) => {
                            if (sql.startsWith('BEGIN') || sql === 'COMMIT') return {};
                            if (sql.includes('pg_advisory_xact_lock')) return {};
                            if (sql.includes('FROM public.users') && (sql.includes('FOR SHARE') || sql.includes('FOR UPDATE'))) {
                                lockOrder.push(params[0]);
                                return {
                                    rows: [
                                        params[0] === actorLower
                                            ? createBaseUserRow({ id: actorLower, role: 'SUPERADMIN' })
                                            : createBaseUserRow({ id: targetUpper.toLowerCase(), role: 'SPG', is_active: true }),
                                    ],
                                };
                            }
                            if (sql.includes('FROM public.user_sessions') && sql.includes('FOR SHARE')) {
                                return { rows: [{ id: SESSION_ID, revoked_at: null }] };
                            }
                            if (sql.includes('clock_timestamp()')) return { rows: [{ is_unexpired: true }] };
                            if (sql.includes('UPDATE public.users')) {
                                return {
                                    rows: [createBaseUserRow({ id: targetUpper.toLowerCase(), role: 'ADMIN', version: '2' })],
                                };
                            }
                            if (sql.includes('UPDATE public.user_sessions')) return { rows: [] };
                            if (sql.includes('UPDATE public.account_tokens')) return { rows: [] };
                            if (sql.includes('INSERT INTO public.audit_logs')) {
                                return {
                                    rows: [{
                                        id: '00000000-0000-4000-8000-000000000502',
                                        actor_id: params[0],
                                        action: params[1],
                                        entity_type: params[2],
                                        entity_id: params[3],
                                        before_data: JSON.parse(params[4]),
                                        after_data: JSON.parse(params[5]),
                                        reason: params[6],
                                        operation_id: params[7],
                                        created_at: new Date('2026-12-04T00:00:00Z'),
                                    }],
                                };
                            }
                            throw new Error(`Unexpected SQL: ${sql}`);
                        },
                        release: () => {},
                    }),
                },
            },
        });

        await orderService.updateUserByOwner({
            actorId: actorLower,
            actorSessionId: SESSION_ID,
            targetUserId: targetUpper,
            data: { role: 'ADMIN' },
        });
        assert.deepEqual(lockOrder, ['00000000-0000-4000-8000-0000000000aa', '00000000-0000-4000-8000-0000000000bb']);

        let selfForUpdateCount = 0;
        const selfService = createUserService({
            db: {
                pool: {
                    connect: async () => ({
                        query: async (sql) => {
                            if (sql.startsWith('BEGIN') || sql === 'COMMIT') return {};
                            if (sql.includes('pg_advisory_xact_lock')) return {};
                            if (sql.includes('FROM public.users') && sql.includes('FOR UPDATE')) {
                                selfForUpdateCount += 1;
                                return { rows: [createBaseUserRow({ id: actorLower, role: 'SUPERADMIN', is_active: true })] };
                            }
                            if (sql.includes('FROM public.user_sessions') && sql.includes('FOR SHARE')) {
                                return { rows: [{ id: SESSION_ID, revoked_at: null }] };
                            }
                            if (sql.includes('clock_timestamp()')) return { rows: [{ is_unexpired: true }] };
                            if (sql.includes('active_superadmins')) return { rows: [{ active_superadmins: 2 }] };
                            if (sql.includes('UPDATE public.users')) {
                                return { rows: [createBaseUserRow({ id: actorLower, role: 'ADMIN', version: '2' })] };
                            }
                            if (sql.includes('UPDATE public.user_sessions')) return { rows: [] };
                            if (sql.includes('UPDATE public.account_tokens')) return { rows: [] };
                            if (sql.includes('INSERT INTO public.audit_logs')) {
                                return {
                                    rows: [{
                                        id: '00000000-0000-4000-8000-000000000503',
                                        actor_id: ACTOR_ID,
                                        action: 'USER_UPDATED_BY_OWNER',
                                        entity_type: 'USER',
                                        entity_id: actorLower,
                                        before_data: {},
                                        after_data: {},
                                        reason: null,
                                        operation_id: '00000000-0000-4000-8000-000000000504',
                                        created_at: new Date('2026-12-04T00:00:00Z'),
                                    }],
                                };
                            }
                            throw new Error(`Unexpected SQL: ${sql}`);
                        },
                        release: () => {},
                    }),
                },
            },
        });

        const selfRes = await selfService.updateUserByOwner({
            actorId: actorLower,
            actorSessionId: SESSION_ID,
            targetUserId: actorLower.toUpperCase(),
            data: { role: 'ADMIN' },
        });
        assert.equal(selfForUpdateCount, 1);
        assert.equal(selfRes.revokedOwnSessions, true);
    });

    it('listUsers dan getUserById menyertakan last_login_at dari user_sessions (atau null jika belum pernah masuk)', async () => {
        const seenAt = new Date('2026-12-24T13:15:00.000Z');
        const executedSqls = [];

        const service = createUserService({
            db: {
                query: async (sql) => {
                    executedSqls.push(sql);
                    if (sql.includes('count(*)::int AS total')) {
                        return { rows: [{ total: 2 }] };
                    }
                    if (sql.includes('LIMIT $1 OFFSET $2')) {
                        return {
                            rows: [
                                createBaseUserRow({ id: ACTOR_ID, last_login_at: seenAt }),
                                createBaseUserRow({ id: TARGET_LARGER_ID, username: 'spg_baru', last_login_at: null }),
                            ],
                        };
                    }
                    if (sql.includes('WHERE u.id = $1')) {
                        return {
                            rows: [createBaseUserRow({ id: ACTOR_ID, last_login_at: seenAt })],
                        };
                    }
                    throw new Error(`Unexpected SQL: ${sql}`);
                },
            },
        });

        const listRes = await service.listUsers({ page: 1, limit: 20 });
        assert.equal(listRes.users.length, 2);
        assert.equal(listRes.users[0].last_login_at, seenAt);
        assert.equal(listRes.users[1].last_login_at, null);

        const detailRes = await service.getUserById(ACTOR_ID);
        assert.equal(detailRes.last_login_at, seenAt);

        const hasSessionsSubquery = executedSqls.filter(
            (s) => s.includes('public.user_sessions') && s.includes('COALESCE(us.last_seen_at, us.created_at)')
        );
        assert.equal(hasSessionsSubquery.length, 2);
    });
});
