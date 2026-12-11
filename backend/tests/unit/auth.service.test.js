const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createAuthService } = require('../../src/services/auth.service');
const { loadAuthConfig } = require('../../src/config/auth.config');

const authConfig = loadAuthConfig({
    APP_ENV: 'dev',
    CORS_ORIGIN: 'http://localhost:3000',
    TRUST_PROXY: '0',
    SESSION_COOKIE_NAME: 'ak_session',
    SESSION_TTL_DAYS: '7',
    COOKIE_SECURE: 'false',
    COOKIE_SAME_SITE: 'lax',
    AUTH_RATE_LIMIT_WINDOW_MS: '900000',
    AUTH_RATE_LIMIT_MAX: '10',
    AUTH_RATE_LIMIT_IP_MAX: '50',
});

describe('auth.service (unit & race guards)', () => {
    it('init() menolak bersih jika hashing startup gagal tanpa unhandled rejection', async () => {
        const service = createAuthService({
            authConfig,
            db: { query: async () => ({ rows: [] }), pool: { connect: async () => { throw new Error('unused'); } } },
            passwordUtil: {
                hashPassword: async () => {
                    throw new Error('Argon2 init error');
                },
                verifyPassword: async () => false,
            },
        });

        await assert.rejects(() => service.init(), /Argon2 init error/);
    });

    it('tetap memanggil dummy Argon2 verify ketika user tidak ditemukan', async () => {
        let verifyCalls = 0;
        const service = createAuthService({
            authConfig,
            db: {
                query: async () => ({ rows: [], rowCount: 0 }),
                pool: { connect: async () => { throw new Error('unused'); } },
            },
            passwordUtil: {
                hashPassword: async () => '$argon2id$dummy',
                verifyPassword: async (hash, plain) => {
                    verifyCalls += 1;
                    assert.equal(hash, '$argon2id$dummy');
                    assert.equal(plain, 'password-salah');
                    return false;
                },
            },
        });

        await service.init();

        await assert.rejects(
            () => service.login({ identifier: 'tidak_ada', password: 'password-salah' }),
            (err) => err.statusCode === 401
        );
        assert.equal(verifyCalls, 1);
    });

    it('menolak login (401), rollback, dan batal insert jika FOR SHARE melihat version berubah atau akun nonaktif', async () => {
        let inserted = false;
        let rolledBack = false;
        let released = false;

        const service = createAuthService({
            authConfig,
            db: {
                query: async (sql) => {
                    if (sql.includes('FROM public.users')) {
                        return {
                            rows: [{
                                id: '00000000-0000-0000-0000-000000000001',
                                full_name: 'Test',
                                username: 'tester',
                                email: 'tester@example.com',
                                password: '$argon2id$real',
                                role: 'SPG',
                                is_active: true,
                                must_change_password: false,
                                version: 1,
                            }],
                        };
                    }
                    throw new Error(`Unexpected db.query SQL: ${sql}`);
                },
                pool: {
                    connect: async () => ({
                        query: async (sql) => {
                            if (sql.startsWith('BEGIN')) return {};
                            if (sql.includes('FOR SHARE')) {
                                return { rows: [{ is_active: true, version: 2 }] };
                            }
                            if (sql.includes('INSERT INTO public.user_sessions')) {
                                inserted = true;
                                return { rows: [], rowCount: 1 };
                            }
                            if (sql === 'ROLLBACK') {
                                rolledBack = true;
                                return {};
                            }
                            throw new Error(`Unexpected client SQL: ${sql}`);
                        },
                        release: () => {
                            released = true;
                        },
                    }),
                },
            },
            passwordUtil: {
                hashPassword: async () => '$argon2id$dummy',
                verifyPassword: async () => true,
            },
        });

        await service.init();

        await assert.rejects(
            () => service.login({ identifier: 'tester', password: 'benar' }),
            (err) => err.statusCode === 401
        );
        assert.equal(inserted, false);
        assert.equal(rolledBack, true);
        assert.equal(released, true);
    });

    it('melakukan rollback dan melepas koneksi jika INSERT sesi gagal di DB', async () => {
        let rolledBack = false;
        let released = false;

        const service = createAuthService({
            authConfig,
            db: {
                query: async (sql) => {
                    if (sql.includes('FROM public.users')) {
                        return {
                            rows: [{
                                id: '00000000-0000-0000-0000-000000000001',
                                full_name: 'Test',
                                username: 'tester',
                                email: 'tester@example.com',
                                password: '$argon2id$real',
                                role: 'SPG',
                                is_active: true,
                                must_change_password: false,
                                version: 1,
                            }],
                        };
                    }
                    throw new Error(`Unexpected db.query SQL: ${sql}`);
                },
                pool: {
                    connect: async () => ({
                        query: async (sql) => {
                            if (sql.startsWith('BEGIN')) return {};
                            if (sql.includes('FOR SHARE')) {
                                return { rows: [{ is_active: true, version: 1 }] };
                            }
                            if (sql.includes('INSERT INTO public.user_sessions')) {
                                throw new Error('Simulated INSERT failure');
                            }
                            if (sql === 'ROLLBACK') {
                                rolledBack = true;
                                return {};
                            }
                            throw new Error(`Unexpected client SQL: ${sql}`);
                        },
                        release: () => {
                            released = true;
                        },
                    }),
                },
            },
            passwordUtil: {
                hashPassword: async () => '$argon2id$dummy',
                verifyPassword: async () => true,
            },
        });

        await service.init();

        await assert.rejects(
            () => service.login({ identifier: 'tester', password: 'benar' }),
            /Simulated INSERT failure/
        );
        assert.equal(rolledBack, true);
        assert.equal(released, true);
    });
});

describe('auth.service changePassword (unit & race guards)', () => {
    it('menolak 400 tanpa memanggil DB atau Argon2 jika newPassword === currentPassword', async () => {
        let dbCalls = 0;
        let argonCalls = 0;
        const service = createAuthService({
            authConfig,
            db: {
                query: async () => {
                    dbCalls += 1;
                    return { rows: [] };
                },
                pool: {
                    connect: async () => {
                        dbCalls += 1;
                        throw new Error('unused');
                    },
                },
            },
            passwordUtil: {
                hashPassword: async () => {
                    argonCalls += 1;
                    return '$argon2id$dummy';
                },
                verifyPassword: async () => {
                    argonCalls += 1;
                    return true;
                },
            },
        });

        await assert.rejects(
            () => service.changePassword({
                userId: '00000000-0000-0000-0000-000000000001',
                sessionId: '00000000-0000-0000-0000-000000000002',
                currentPassword: 'PasswordSama123',
                newPassword: 'PasswordSama123',
            }),
            (err) => err.statusCode === 400
        );

        await assert.rejects(
            () => service.changePassword({
                userId: '00000000-0000-0000-0000-000000000001',
                sessionId: '00000000-0000-0000-0000-000000000002',
                currentPassword: 'Password1\uD800',
                newPassword: 'Password1\uD801',
            }),
            (err) => err.statusCode === 400
        );
        assert.equal(dbCalls, 0);
        assert.equal(argonCalls, 0);
    });

    it('menolak 400 tanpa membuka transaksi jika currentPassword salah', async () => {
        let connectCalls = 0;
        let hashCalls = 0;
        const service = createAuthService({
            authConfig,
            db: {
                query: async () => ({
                    rows: [{
                        id: '00000000-0000-0000-0000-000000000001',
                        password: '$argon2id$real',
                        is_active: true,
                        version: 1,
                    }],
                }),
                pool: {
                    connect: async () => {
                        connectCalls += 1;
                        throw new Error('should not connect');
                    },
                },
            },
            passwordUtil: {
                hashPassword: async () => {
                    hashCalls += 1;
                    return '$argon2id$new';
                },
                verifyPassword: async () => false,
            },
        });

        await assert.rejects(
            () => service.changePassword({
                userId: '00000000-0000-0000-0000-000000000001',
                sessionId: '00000000-0000-0000-0000-000000000002',
                currentPassword: 'PasswordSalah123',
                newPassword: 'PasswordBaru123!',
            }),
            (err) => err.statusCode === 400
        );
        assert.equal(connectCalls, 0);
        assert.equal(hashCalls, 0);
    });

    it('menolak 401, rollback, melepas client, dan tidak UPDATE users jika FOR UPDATE melihat version berubah atau nonaktif', async () => {
        for (const lockedRow of [
            { id: '00000000-0000-0000-0000-000000000001', is_active: true, version: 2 },
            { id: '00000000-0000-0000-0000-000000000001', is_active: false, version: 1 },
        ]) {
            let updatedUsers = false;
            let rolledBack = false;
            let released = false;

            const service = createAuthService({
                authConfig,
                db: {
                    query: async () => ({
                        rows: [{
                            id: '00000000-0000-0000-0000-000000000001',
                            password: '$argon2id$real',
                            is_active: true,
                            version: 1,
                        }],
                    }),
                    pool: {
                        connect: async () => ({
                            query: async (sql) => {
                                if (sql.startsWith('BEGIN')) return {};
                                if (sql.includes('FROM public.users') && sql.includes('FOR UPDATE')) {
                                    return { rows: [lockedRow] };
                                }
                                if (sql.includes('UPDATE public.users')) {
                                    updatedUsers = true;
                                    return { rows: [] };
                                }
                                if (sql === 'ROLLBACK') {
                                    rolledBack = true;
                                    return {};
                                }
                                throw new Error(`Unexpected client SQL: ${sql}`);
                            },
                            release: () => {
                                released = true;
                            },
                        }),
                    },
                },
                passwordUtil: {
                    hashPassword: async () => '$argon2id$new',
                    verifyPassword: async () => true,
                },
            });

            await assert.rejects(
                () => service.changePassword({
                    userId: '00000000-0000-0000-0000-000000000001',
                    sessionId: '00000000-0000-0000-0000-000000000002',
                    currentPassword: 'PasswordLama123!',
                    newPassword: 'PasswordBaru123!',
                }),
                (err) => err.statusCode === 401
            );
            assert.equal(updatedUsers, false);
            assert.equal(rolledBack, true);
            assert.equal(released, true);
        }
    });

    it('menolak 401, rollback, melepas client, dan tidak UPDATE users jika session pemanggil dicabut di tengah proses', async () => {
        let updatedUsers = false;
        let rolledBack = false;
        let released = false;

        const service = createAuthService({
            authConfig,
            db: {
                query: async () => ({
                    rows: [{
                        id: '00000000-0000-0000-0000-000000000001',
                        password: '$argon2id$real',
                        is_active: true,
                        version: 1,
                    }],
                }),
                pool: {
                    connect: async () => ({
                        query: async (sql) => {
                            if (sql.startsWith('BEGIN')) return {};
                            if (sql.includes('FROM public.users') && sql.includes('FOR UPDATE')) {
                                return {
                                    rows: [{
                                        id: '00000000-0000-0000-0000-000000000001',
                                        is_active: true,
                                        version: 1,
                                    }],
                                };
                            }
                            if (sql.includes('FROM public.user_sessions') && sql.includes('FOR UPDATE')) {
                                return { rows: [] };
                            }
                            if (sql.includes('UPDATE public.users')) {
                                updatedUsers = true;
                                return { rows: [] };
                            }
                            if (sql === 'ROLLBACK') {
                                rolledBack = true;
                                return {};
                            }
                            throw new Error(`Unexpected client SQL: ${sql}`);
                        },
                        release: () => {
                            released = true;
                        },
                    }),
                },
            },
            passwordUtil: {
                hashPassword: async () => '$argon2id$new',
                verifyPassword: async () => true,
            },
        });

        await assert.rejects(
            () => service.changePassword({
                userId: '00000000-0000-0000-0000-000000000001',
                sessionId: '00000000-0000-0000-0000-000000000002',
                currentPassword: 'PasswordLama123!',
                newPassword: 'PasswordBaru123!',
            }),
            (err) => err.statusCode === 401
        );
        assert.equal(updatedUsers, false);
        assert.equal(rolledBack, true);
        assert.equal(released, true);
    });

    it('menolak 401, rollback, melepas client, dan tidak UPDATE users jika session kedaluwarsa menurut clock_timestamp() setelah lock', async () => {
        let updatedUsers = false;
        let rolledBack = false;
        let released = false;

        const service = createAuthService({
            authConfig,
            db: {
                query: async () => ({
                    rows: [{
                        id: '00000000-0000-0000-0000-000000000001',
                        password: '$argon2id$real',
                        is_active: true,
                        version: 1,
                    }],
                }),
                pool: {
                    connect: async () => ({
                        query: async (sql) => {
                            if (sql.startsWith('BEGIN')) return {};
                            if (sql.includes('FROM public.users') && sql.includes('FOR UPDATE')) {
                                return {
                                    rows: [{
                                        id: '00000000-0000-0000-0000-000000000001',
                                        is_active: true,
                                        version: 1,
                                    }],
                                };
                            }
                            if (sql.includes('FROM public.user_sessions') && sql.includes('FOR UPDATE')) {
                                return {
                                    rows: [{ id: '00000000-0000-0000-0000-000000000002', revoked_at: null }],
                                };
                            }
                            if (sql.includes('clock_timestamp()')) {
                                return { rows: [{ is_unexpired: false }] };
                            }
                            if (sql.includes('UPDATE public.users')) {
                                updatedUsers = true;
                                return { rows: [] };
                            }
                            if (sql === 'ROLLBACK') {
                                rolledBack = true;
                                return {};
                            }
                            throw new Error(`Unexpected client SQL: ${sql}`);
                        },
                        release: () => {
                            released = true;
                        },
                    }),
                },
            },
            passwordUtil: {
                hashPassword: async () => '$argon2id$new',
                verifyPassword: async () => true,
            },
        });

        await assert.rejects(
            () => service.changePassword({
                userId: '00000000-0000-0000-0000-000000000001',
                sessionId: '00000000-0000-0000-0000-000000000002',
                currentPassword: 'PasswordLama123!',
                newPassword: 'PasswordBaru123!',
            }),
            (err) => err.statusCode === 401
        );
        assert.equal(updatedUsers, false);
        assert.equal(rolledBack, true);
        assert.equal(released, true);
    });

    it('meneruskan rollbackError ke client.release jika write gagal dan ROLLBACK juga gagal', async () => {
        const expectedRollbackErr = new Error('Simulated ROLLBACK failure');
        let releasedWith = undefined;

        const service = createAuthService({
            authConfig,
            db: {
                query: async () => ({
                    rows: [{
                        id: '00000000-0000-0000-0000-000000000001',
                        password: '$argon2id$real',
                        is_active: true,
                        version: 1,
                    }],
                }),
                pool: {
                    connect: async () => ({
                        query: async (sql) => {
                            if (sql.startsWith('BEGIN')) return {};
                            if (sql.includes('FROM public.users') && sql.includes('FOR UPDATE')) {
                                return {
                                    rows: [{
                                        id: '00000000-0000-0000-0000-000000000001',
                                        is_active: true,
                                        version: 1,
                                    }],
                                };
                            }
                            if (sql.includes('FROM public.user_sessions') && sql.includes('FOR UPDATE')) {
                                return { rows: [{ id: '00000000-0000-0000-0000-000000000002', revoked_at: null }] };
                            }
                            if (sql.includes('clock_timestamp()')) {
                                return { rows: [{ is_unexpired: true }] };
                            }
                            if (sql.includes('UPDATE public.users')) {
                                throw new Error('Simulated write failure');
                            }
                            if (sql === 'ROLLBACK') {
                                throw expectedRollbackErr;
                            }
                            throw new Error(`Unexpected client SQL: ${sql}`);
                        },
                        release: (err) => {
                            releasedWith = err;
                        },
                    }),
                },
            },
            passwordUtil: {
                hashPassword: async () => '$argon2id$new',
                verifyPassword: async () => true,
            },
        });

        await assert.rejects(
            () => service.changePassword({
                userId: '00000000-0000-0000-0000-000000000001',
                sessionId: '00000000-0000-0000-0000-000000000002',
                currentPassword: 'PasswordLama123!',
                newPassword: 'PasswordBaru123!',
            }),
            /Simulated write failure/
        );
        assert.equal(releasedWith, expectedRollbackErr);
    });

    it('changePassword mencatat audit_logs sebelum COMMIT tanpa nilai password atau token', async () => {
        const events = [];

        const service = createAuthService({
            authConfig,
            db: {
                query: async () => ({
                    rows: [{
                        id: '00000000-0000-0000-0000-000000000001',
                        password: '$argon2id$real',
                        is_active: true,
                        version: 2,
                    }],
                }),
                pool: {
                    connect: async () => ({
                        query: async (sql, params = []) => {
                            if (sql.startsWith('BEGIN')) return {};
                            if (sql.includes('FROM public.users') && sql.includes('FOR UPDATE')) {
                                return {
                                    rows: [{
                                        id: '00000000-0000-0000-0000-000000000001',
                                        is_active: true,
                                        must_change_password: true,
                                        version: 2,
                                    }],
                                };
                            }
                            if (sql.includes('FROM public.user_sessions') && sql.includes('FOR UPDATE')) {
                                return { rows: [{ id: '00000000-0000-0000-0000-000000000002', revoked_at: null }] };
                            }
                            if (sql.includes('clock_timestamp()')) {
                                return { rows: [{ is_unexpired: true }] };
                            }
                            if (sql.includes('UPDATE public.users')) {
                                return {
                                    rows: [{
                                        id: '00000000-0000-0000-0000-000000000001',
                                        full_name: 'Test',
                                        username: 'tester',
                                        email: 'tester@example.com',
                                        role: 'SPG',
                                        must_change_password: false,
                                    }],
                                };
                            }
                            if (sql.includes('UPDATE public.user_sessions')) return { rows: [] };
                            if (sql.includes('UPDATE public.account_tokens')) return { rows: [] };
                            if (sql.includes('INSERT INTO public.user_sessions')) {
                                return { rows: [{ id: '00000000-0000-0000-0000-000000000003', expires_at: new Date('2026-12-11T00:00:00Z') }] };
                            }
                            if (sql.includes('INSERT INTO public.audit_logs')) {
                                events.push({
                                    type: 'audit',
                                    action: params[1],
                                    entityType: params[2],
                                    before: JSON.parse(params[4]),
                                    after: JSON.parse(params[5]),
                                });
                                return {
                                    rows: [{
                                        id: '00000000-0000-0000-0000-000000000501',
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
                                events.push({ type: 'commit' });
                                return {};
                            }
                            throw new Error(`Unexpected client SQL: ${sql}`);
                        },
                        release: () => {},
                    }),
                },
            },
            passwordUtil: {
                hashPassword: async () => '$argon2id$new',
                verifyPassword: async () => true,
            },
        });

        await service.changePassword({
            userId: '00000000-0000-0000-0000-000000000001',
            sessionId: '00000000-0000-0000-0000-000000000002',
            currentPassword: 'PasswordLama123!',
            newPassword: 'PasswordBaru123!',
        });

        assert.equal(events.length, 2);
        assert.equal(events[0].type, 'audit');
        assert.equal(events[0].action, 'USER_PASSWORD_CHANGED');
        assert.equal(events[0].entityType, 'USER');
        assert.equal(events[0].before.must_change_password, true);
        assert.equal(events[0].after.must_change_password, false);
        assert.equal(events[0].after.password, undefined);
        assert.equal(events[0].after.token, undefined);
        assert.equal(events[1].type, 'commit');
    });

    it('requestPasswordReset mengembalikan accepted tanpa mutasi jika email tidak ditemukan atau nonaktif', async () => {
        for (const mockRows of [[], [{ id: '00000000-0000-0000-0000-000000000010', email: 'off@example.com', is_active: false }]]) {
            const sqlLog = [];
            let mailCalled = false;
            const service = createAuthService({
                authConfig,
                db: {
                    pool: {
                        connect: async () => ({
                            query: async (sql) => {
                                sqlLog.push(sql);
                                if (sql.startsWith('BEGIN') || sql === 'ROLLBACK') return {};
                                if (sql.includes('FROM public.users') && sql.includes('FOR UPDATE')) {
                                    return { rows: mockRows };
                                }
                                throw new Error(`Unexpected SQL: ${sql}`);
                            },
                            release: () => {},
                        }),
                    },
                },
                mailProvider: {
                    sendPasswordResetEmail: async () => {
                        mailCalled = true;
                    },
                },
            });

            const result = await service.requestPasswordReset({ email: 'off@example.com' });
            assert.deepEqual(result, { accepted: true });
            assert.equal(mailCalled, false);
            assert.equal(sqlLog.some((s) => s.includes('INSERT INTO public.account_tokens')), false);
            assert.equal(sqlLog.includes('ROLLBACK'), true);
        }
    });

    it('requestPasswordReset melepas koneksi TX1 dan merespons segera sebelum pengiriman email async selesai, lalu menonaktifkan token lama via SQL', async () => {
        const events = [];
        let connectCount = 0;
        let tx2Sql = '';
        let tx2Params = null;
        let releaseMailGate;
        const mailGate = new Promise((resolve) => {
            releaseMailGate = resolve;
        });

        const service = createAuthService({
            authConfig,
            db: {
                pool: {
                    connect: async () => {
                        connectCount += 1;
                        const txNum = connectCount;
                        return {
                            query: async (sql, params = []) => {
                                if (sql.startsWith('BEGIN')) return {};
                                if (sql.includes('FROM public.users') && sql.includes('FOR UPDATE')) {
                                    if (txNum === 1) {
                                        return {
                                            rows: [{
                                                id: '00000000-0000-0000-0000-000000000011',
                                                full_name: 'Owner Test',
                                                email: 'owner@example.com',
                                                is_active: true,
                                            }],
                                        };
                                    }
                                    events.push('tx2_lock_user');
                                    return { rows: [{ id: '00000000-0000-0000-0000-000000000011' }] };
                                }
                                if (sql.includes('INSERT INTO public.account_tokens')) {
                                    events.push('tx1_insert_token');
                                    return {
                                        rows: [{
                                            id: '00000000-0000-0000-0000-000000000111',
                                            created_at: new Date('2026-12-06T10:00:00Z'),
                                            expires_at: new Date('2026-12-06T10:30:00Z'),
                                        }],
                                    };
                                }
                                if (sql.includes('INSERT INTO public.audit_logs')) {
                                    events.push(`audit:${params[1]}`);
                                    return {
                                        rows: [{
                                            id: '00000000-0000-0000-0000-000000000511',
                                            actor_id: params[0],
                                            action: params[1],
                                            entity_type: params[2],
                                            entity_id: params[3],
                                            before_data: null,
                                            after_data: JSON.parse(params[5]),
                                            reason: params[6],
                                            operation_id: params[7],
                                            created_at: new Date('2026-12-06T10:00:00Z'),
                                        }],
                                    };
                                }
                                if (sql.includes('UPDATE public.account_tokens')) {
                                    tx2Sql = sql;
                                    tx2Params = params;
                                    events.push('tx2_invalidate_older');
                                    return { rows: [] };
                                }
                                if (sql === 'COMMIT') {
                                    events.push(`commit_tx${txNum}`);
                                    return {};
                                }
                                throw new Error(`Unexpected SQL: ${sql}`);
                            },
                            release: () => {
                                events.push(`release_tx${txNum}`);
                            },
                        };
                    },
                },
            },
            tokenUtil: {
                generateToken: () => 'c'.repeat(64),
                hashToken: () => 'd'.repeat(64),
            },
            mailProvider: {
                sendPasswordResetEmail: async (payload) => {
                    events.push(`mail_start:${payload.toEmail}:${payload.rawToken.length}`);
                    await mailGate;
                    events.push('mail_done');
                    return { provider: 'outbox', messageId: 'm1' };
                },
            },
        });

        const result = await service.requestPasswordReset({ email: 'Owner@Example.com' });
        assert.deepEqual(result, { accepted: true });
        assert.deepEqual(events, [
            'tx1_insert_token',
            'audit:USER_PASSWORD_RESET_REQUESTED',
            'commit_tx1',
            'release_tx1',
        ]);

        releaseMailGate();
        await service.flushPendingMailTasks();

        assert.match(tx2Sql, /FROM public\.account_tokens AS current_tok/);
        assert.match(tx2Sql, /older\.created_at < current_tok\.created_at/);
        assert.deepEqual(tx2Params, [
            '00000000-0000-0000-0000-000000000011',
            '00000000-0000-0000-0000-000000000111',
        ]);
        assert.deepEqual(events, [
            'tx1_insert_token',
            'audit:USER_PASSWORD_RESET_REQUESTED',
            'commit_tx1',
            'release_tx1',
            'mail_start:owner@example.com:64',
            'mail_done',
            'tx2_lock_user',
            'tx2_invalidate_older',
            'commit_tx2',
            'release_tx2',
        ]);
    });

    it('requestPasswordReset saat mail gagal atau loadMailConfig gagal tetap mengembalikan accepted, mengompensasi token baru, dan menjaga operation_id sama', async () => {
        const events = [];
        const operationIds = [];
        let connectCount = 0;

        const service = createAuthService({
            authConfig,
            db: {
                pool: {
                    connect: async () => {
                        connectCount += 1;
                        const txNum = connectCount;
                        return {
                            query: async (sql, params = []) => {
                                if (sql.startsWith('BEGIN')) return {};
                                if (sql.includes('FROM public.users') && sql.includes('FOR UPDATE')) {
                                    return {
                                        rows: [{
                                            id: '00000000-0000-0000-0000-000000000012',
                                            full_name: 'Owner Test',
                                            email: 'owner@example.com',
                                            is_active: true,
                                        }],
                                    };
                                }
                                if (sql.includes('INSERT INTO public.account_tokens')) {
                                    return {
                                        rows: [{
                                            id: '00000000-0000-0000-0000-000000000112',
                                            created_at: new Date('2026-12-06T10:00:00Z'),
                                            expires_at: new Date('2026-12-06T10:30:00Z'),
                                        }],
                                    };
                                }
                                if (sql.includes('UPDATE public.account_tokens')) {
                                    events.push(`compensate:${params[0]}`);
                                    return { rows: [] };
                                }
                                if (sql.includes('INSERT INTO public.audit_logs')) {
                                    events.push(`audit:${params[1]}`);
                                    operationIds.push(params[7]);
                                    return {
                                        rows: [{
                                            id: '00000000-0000-0000-0000-000000000512',
                                            actor_id: params[0],
                                            action: params[1],
                                            entity_type: params[2],
                                            entity_id: params[3],
                                            before_data: null,
                                            after_data: JSON.parse(params[5]),
                                            reason: params[6],
                                            operation_id: params[7],
                                            created_at: new Date('2026-12-06T10:00:00Z'),
                                        }],
                                    };
                                }
                                if (sql === 'COMMIT') {
                                    events.push(`commit_tx${txNum}`);
                                    return {};
                                }
                                throw new Error(`Unexpected SQL: ${sql}`);
                            },
                            release: () => {},
                        };
                    },
                },
            },
            tokenUtil: {
                generateToken: () => 'e'.repeat(64),
                hashToken: () => 'f'.repeat(64),
            },
            mailProvider: {
                sendPasswordResetEmail: async () => {
                    throw new Error('Brevo outage');
                },
            },
            onMailError: () => {
                events.push('mail_error_logged');
            },
        });

        const result = await service.requestPasswordReset({ email: 'owner@example.com' });
        assert.deepEqual(result, { accepted: true });
        await service.flushPendingMailTasks();

        assert.deepEqual(events, [
            'audit:USER_PASSWORD_RESET_REQUESTED',
            'commit_tx1',
            'mail_error_logged',
            'compensate:00000000-0000-0000-0000-000000000112',
            'audit:USER_PASSWORD_RESET_DELIVERY_FAILED',
            'commit_tx2',
        ]);
        assert.equal(operationIds.length, 2);
        assert.equal(operationIds[0], operationIds[1]);

        const prevProvider = process.env.MAIL_PROVIDER;
        process.env.MAIL_PROVIDER = 'invalid_test_provider';
        try {
            let lazyCompensated = false;
            const lazyFailService = createAuthService({
                authConfig,
                db: {
                    pool: {
                        connect: async () => ({
                            query: async (sql, params = []) => {
                                if (sql.startsWith('BEGIN') || sql === 'COMMIT') return {};
                                if (sql.includes('FROM public.users') && sql.includes('FOR UPDATE')) {
                                    return {
                                        rows: [{
                                            id: '00000000-0000-0000-0000-000000000013',
                                            full_name: 'Owner Test',
                                            email: 'owner@example.com',
                                            is_active: true,
                                        }],
                                    };
                                }
                                if (sql.includes('INSERT INTO public.account_tokens')) {
                                    return {
                                        rows: [{
                                            id: '00000000-0000-0000-0000-000000000113',
                                            created_at: new Date('2026-12-06T10:00:00Z'),
                                            expires_at: new Date('2026-12-06T10:30:00Z'),
                                        }],
                                    };
                                }
                                if (sql.includes('UPDATE public.account_tokens')) {
                                    lazyCompensated = true;
                                    return { rows: [] };
                                }
                                if (sql.includes('INSERT INTO public.audit_logs')) {
                                    return {
                                        rows: [{
                                            id: '00000000-0000-0000-0000-000000000513',
                                            actor_id: params[0],
                                            action: params[1],
                                            entity_type: params[2],
                                            entity_id: params[3],
                                            before_data: null,
                                            after_data: JSON.parse(params[5]),
                                            reason: params[6],
                                            operation_id: params[7],
                                            created_at: new Date('2026-12-06T10:00:00Z'),
                                        }],
                                    };
                                }
                                throw new Error(`Unexpected SQL: ${sql}`);
                            },
                            release: () => {},
                        }),
                    },
                },
                tokenUtil: {
                    generateToken: () => 'g'.repeat(64),
                    hashToken: () => 'h'.repeat(64),
                },
                onMailError: () => {},
            });

            const lazyRes = await lazyFailService.requestPasswordReset({ email: 'owner@example.com' });
            assert.deepEqual(lazyRes, { accepted: true });
            await lazyFailService.flushPendingMailTasks();
            assert.equal(lazyCompensated, true);
        } finally {
            if (prevProvider === undefined) {
                delete process.env.MAIL_PROVIDER;
            } else {
                process.env.MAIL_PROVIDER = prevProvider;
            }
        }
    });

    it('resetPassword mengunci users sebelum account_tokens, mengecek clock_timestamp dan target_email, lalu mencabut sesi', async () => {
        const events = [];

        const service = createAuthService({
            authConfig,
            db: {
                query: async () => ({
                    rows: [{
                        id: '00000000-0000-0000-0000-000000000201',
                        user_id: '00000000-0000-0000-0000-000000000021',
                        purpose: 'PASSWORD_RESET',
                        target_email: 'spg@example.com',
                        expires_at: new Date(Date.now() + 10 * 60 * 1000),
                        used_at: null,
                        is_unexpired: true,
                    }],
                }),
                pool: {
                    connect: async () => ({
                        query: async (sql, params = []) => {
                            if (sql.startsWith('BEGIN')) return {};
                            if (sql.includes('FROM public.users') && sql.includes('FOR UPDATE')) {
                                events.push('lock_users');
                                return {
                                    rows: [{
                                        id: '00000000-0000-0000-0000-000000000021',
                                        email: 'SPG@Example.com',
                                        is_active: true,
                                        must_change_password: true,
                                        version: 4,
                                    }],
                                };
                            }
                            if (sql.includes('FROM public.account_tokens') && sql.includes('FOR UPDATE')) {
                                events.push('lock_account_tokens');
                                return {
                                    rows: [{
                                        id: '00000000-0000-0000-0000-000000000201',
                                        user_id: '00000000-0000-0000-0000-000000000021',
                                        purpose: 'PASSWORD_RESET',
                                        target_email: 'spg@example.com',
                                        used_at: null,
                                    }],
                                };
                            }
                            if (sql.includes('clock_timestamp()')) {
                                events.push('check_clock_timestamp');
                                return { rows: [{ is_unexpired: true }] };
                            }
                            if (sql.includes('UPDATE public.users')) {
                                events.push('update_users');
                                return { rows: [] };
                            }
                            if (sql.includes('UPDATE public.user_sessions')) {
                                events.push('revoke_sessions');
                                return { rows: [] };
                            }
                            if (sql.includes('UPDATE public.account_tokens')) {
                                events.push('invalidate_tokens');
                                return { rows: [] };
                            }
                            if (sql.includes('INSERT INTO public.audit_logs')) {
                                events.push(`audit:${params[1]}`);
                                return {
                                    rows: [{
                                        id: '00000000-0000-0000-0000-000000000521',
                                        actor_id: params[0],
                                        action: params[1],
                                        entity_type: params[2],
                                        entity_id: params[3],
                                        before_data: JSON.parse(params[4]),
                                        after_data: JSON.parse(params[5]),
                                        reason: params[6],
                                        operation_id: params[7],
                                        created_at: new Date('2026-12-06T10:00:00Z'),
                                    }],
                                };
                            }
                            if (sql === 'COMMIT') {
                                events.push('commit');
                                return {};
                            }
                            throw new Error(`Unexpected SQL: ${sql}`);
                        },
                        release: () => {},
                    }),
                },
            },
            passwordUtil: {
                hashPassword: async () => '$argon2id$reset-hash',
                verifyPassword: async () => true,
            },
            tokenUtil: {
                generateToken: () => 'a'.repeat(64),
                hashToken: () => 'b'.repeat(64),
            },
        });

        const res = await service.resetPassword({
            token: 'a'.repeat(64),
            newPassword: 'NewStrongPassword1!',
        });
        assert.deepEqual(res, { reset: true });
        assert.deepEqual(events, [
            'lock_users',
            'lock_account_tokens',
            'check_clock_timestamp',
            'update_users',
            'revoke_sessions',
            'invalidate_tokens',
            'audit:USER_PASSWORD_RESET_COMPLETED',
            'commit',
        ]);
    });

    it('resetPassword menolak token malformed, email berubah, atau expired pasca lock tanpa hashing ulang yang tidak perlu', async () => {
        let hashCalled = false;
        const serviceMalformed = createAuthService({
            authConfig,
            db: { query: async () => { throw new Error('Should not query DB'); } },
            passwordUtil: {
                hashPassword: async () => {
                    hashCalled = true;
                    return '$argon2id$x';
                },
                verifyPassword: async () => true,
            },
        });
        await assert.rejects(
            () => serviceMalformed.resetPassword({ token: 'not-64-hex', newPassword: 'ValidPassword1!' }),
            (err) => err.statusCode === 400
        );
        assert.equal(hashCalled, false);

        const serviceMismatch = createAuthService({
            authConfig,
            db: {
                query: async () => ({
                    rows: [{
                        id: '00000000-0000-0000-0000-000000000202',
                        user_id: '00000000-0000-0000-0000-000000000022',
                        purpose: 'PASSWORD_RESET',
                        target_email: 'old@example.com',
                        expires_at: new Date(Date.now() + 60_000),
                        used_at: null,
                        is_unexpired: true,
                    }],
                }),
                pool: {
                    connect: async () => ({
                        query: async (sql) => {
                            if (sql.startsWith('BEGIN') || sql === 'ROLLBACK') return {};
                            if (sql.includes('FROM public.users') && sql.includes('FOR UPDATE')) {
                                return {
                                    rows: [{
                                        id: '00000000-0000-0000-0000-000000000022',
                                        email: 'new@example.com',
                                        is_active: true,
                                        must_change_password: false,
                                        version: 2,
                                    }],
                                };
                            }
                            if (sql.includes('FROM public.account_tokens') && sql.includes('FOR UPDATE')) {
                                return {
                                    rows: [{
                                        id: '00000000-0000-0000-0000-000000000202',
                                        user_id: '00000000-0000-0000-0000-000000000022',
                                        purpose: 'PASSWORD_RESET',
                                        target_email: 'old@example.com',
                                        used_at: null,
                                    }],
                                };
                            }
                            if (sql.includes('clock_timestamp()')) {
                                return { rows: [{ is_unexpired: true }] };
                            }
                            throw new Error(`Unexpected SQL: ${sql}`);
                        },
                        release: () => {},
                    }),
                },
            },
            passwordUtil: { hashPassword: async () => '$argon2id$new', verifyPassword: async () => true },
            tokenUtil: { generateToken: () => 'a'.repeat(64), hashToken: () => 'b'.repeat(64) },
        });
        await assert.rejects(
            () => serviceMismatch.resetPassword({ token: 'a'.repeat(64), newPassword: 'ValidPassword1!' }),
            (err) => err.statusCode === 400
        );

        let rolledBackOnPostLockExpiry = false;
        const servicePostLockExpired = createAuthService({
            authConfig,
            db: {
                query: async () => ({
                    rows: [{
                        id: '00000000-0000-0000-0000-000000000203',
                        user_id: '00000000-0000-0000-0000-000000000023',
                        purpose: 'PASSWORD_RESET',
                        target_email: 'user@example.com',
                        expires_at: new Date(Date.now() + 60_000),
                        used_at: null,
                        is_unexpired: true,
                    }],
                }),
                pool: {
                    connect: async () => ({
                        query: async (sql) => {
                            if (sql.startsWith('BEGIN')) return {};
                            if (sql === 'ROLLBACK') {
                                rolledBackOnPostLockExpiry = true;
                                return {};
                            }
                            if (sql.includes('FROM public.users') && sql.includes('FOR UPDATE')) {
                                return {
                                    rows: [{
                                        id: '00000000-0000-0000-0000-000000000023',
                                        email: 'user@example.com',
                                        is_active: true,
                                        must_change_password: false,
                                        version: 1,
                                    }],
                                };
                            }
                            if (sql.includes('FROM public.account_tokens') && sql.includes('FOR UPDATE')) {
                                return {
                                    rows: [{
                                        id: '00000000-0000-0000-0000-000000000203',
                                        user_id: '00000000-0000-0000-0000-000000000023',
                                        purpose: 'PASSWORD_RESET',
                                        target_email: 'user@example.com',
                                        used_at: null,
                                    }],
                                };
                            }
                            if (sql.includes('clock_timestamp()')) {
                                return { rows: [{ is_unexpired: false }] };
                            }
                            throw new Error(`Unexpected SQL: ${sql}`);
                        },
                        release: () => {},
                    }),
                },
            },
            passwordUtil: { hashPassword: async () => '$argon2id$new', verifyPassword: async () => true },
            tokenUtil: { generateToken: () => 'a'.repeat(64), hashToken: () => 'b'.repeat(64) },
        });
        await assert.rejects(
            () => servicePostLockExpired.resetPassword({ token: 'a'.repeat(64), newPassword: 'ValidPassword1!' }),
            (err) => err.statusCode === 400
        );
        assert.equal(rolledBackOnPostLockExpiry, true);

        let preExpiredHashCalled = false;
        const servicePreExpired = createAuthService({
            authConfig,
            db: {
                query: async () => ({
                    rows: [{
                        id: '00000000-0000-0000-0000-000000000204',
                        user_id: '00000000-0000-0000-0000-000000000024',
                        purpose: 'PASSWORD_RESET',
                        target_email: 'user@example.com',
                        expires_at: new Date(Date.now() - 1000),
                        used_at: null,
                        is_unexpired: false,
                    }],
                }),
            },
            passwordUtil: {
                hashPassword: async () => {
                    preExpiredHashCalled = true;
                    return '$argon2id$x';
                },
                verifyPassword: async () => true,
            },
            tokenUtil: { generateToken: () => 'a'.repeat(64), hashToken: () => 'b'.repeat(64) },
        });
        await assert.rejects(
            () => servicePreExpired.resetPassword({ token: 'a'.repeat(64), newPassword: 'ValidPassword1!' }),
            (err) => err.statusCode === 400
        );
        assert.equal(preExpiredHashCalled, false);
    });

    it('triggerPasswordResetForUser memvalidasi aktor/target, membuat token + audit log, mengirim email, dan tidak mengekspos token mentah', async () => {
        const OWNER_ID = '00000000-0000-4000-8000-000000000001';
        const SESSION_ID = '00000000-0000-4000-8000-000000000002';
        const TARGET_ID = '00000000-0000-4000-8000-000000000025';
        const TOKEN_ID = '00000000-0000-4000-8000-000000000250';
        const sentMails = [];
        const auditLogs = [];

        let targetRow = {
            id: TARGET_ID,
            full_name: 'Siti SPG',
            username: 'siti_spg',
            email: 'siti@example.test',
            role: 'SPG',
            is_active: true,
        };

        const client = {
            query: async (sql, params) => {
                if (sql.startsWith('BEGIN') || sql === 'COMMIT' || sql === 'ROLLBACK') {
                    return { rows: [] };
                }
                if (sql.includes('FROM public.users') && params && params[0] === OWNER_ID) {
                    return { rows: [{ id: OWNER_ID, role: 'SUPERADMIN', is_active: true }] };
                }
                if (sql.includes('FROM public.user_sessions') && sql.includes('FOR SHARE')) {
                    return { rows: [{ id: SESSION_ID, revoked_at: null }] };
                }
                if (sql.includes('is_unexpired')) {
                    return { rows: [{ is_unexpired: true }] };
                }
                if (sql.includes('FROM public.users') && params && params[0] === TARGET_ID) {
                    return { rows: targetRow ? [targetRow] : [] };
                }
                if (sql.includes('INSERT INTO public.account_tokens')) {
                    return {
                        rows: [{
                            id: TOKEN_ID,
                            created_at: new Date('2026-12-11T10:00:00Z'),
                            expires_at: new Date('2026-12-11T10:30:00Z'),
                        }],
                    };
                }
                if (sql.includes('UPDATE public.account_tokens')) {
                    return { rows: [] };
                }
                if (sql.includes('SELECT id') && sql.includes('FROM public.users') && params && params[0] === TARGET_ID) {
                    return { rows: [{ id: TARGET_ID }] };
                }
                return { rows: [] };
            },
            release: () => {},
        };

        const service = createAuthService({
            authConfig,
            db: {
                query: async () => ({ rows: [] }),
                pool: { connect: async () => client },
            },
            tokenUtil: {
                generateToken: () => 'c'.repeat(64),
                hashToken: () => 'd'.repeat(64),
            },
            auditService: {
                recordAuditLog: async (_client, entry) => {
                    auditLogs.push(entry);
                },
            },
            mailProvider: {
                sendPasswordResetEmail: async (payload) => {
                    sentMails.push(payload);
                },
            },
        });

        // Invalid UUID -> 400
        await assert.rejects(
            () =>
                service.triggerPasswordResetForUser({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    targetUserId: 'not-a-uuid',
                }),
            (err) => err.statusCode === 400
        );

        // Missing user -> 404
        targetRow = null;
        await assert.rejects(
            () =>
                service.triggerPasswordResetForUser({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    targetUserId: TARGET_ID,
                }),
            (err) => err.statusCode === 404
        );

        // Inactive user -> 400
        targetRow = {
            id: TARGET_ID,
            full_name: 'Siti SPG',
            username: 'siti_spg',
            email: 'siti@example.test',
            role: 'SPG',
            is_active: false,
        };
        await assert.rejects(
            () =>
                service.triggerPasswordResetForUser({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    targetUserId: TARGET_ID,
                }),
            (err) => err.statusCode === 400
        );

        // Happy path
        targetRow = {
            id: TARGET_ID,
            full_name: 'Siti SPG',
            username: 'siti_spg',
            email: 'siti@example.test',
            role: 'SPG',
            is_active: true,
        };
        const result = await service.triggerPasswordResetForUser({
            actorId: OWNER_ID,
            actorSessionId: SESSION_ID,
            targetUserId: TARGET_ID.toUpperCase(),
        });
        await service.flushPendingMailTasks();

        assert.equal(result.user_id, TARGET_ID);
        assert.ok(result.expires_at instanceof Date);
        assert.equal('token' in result, false);
        assert.equal('reset_url' in result, false);
        assert.equal(sentMails.length, 1);
        assert.equal(sentMails[0].toEmail, 'siti@example.test');
        assert.equal(sentMails[0].rawToken, 'c'.repeat(64));
        assert.equal(auditLogs.length, 1);
        assert.equal(auditLogs[0].actorId, OWNER_ID);
        assert.equal(auditLogs[0].action, 'USER_PASSWORD_RESET_TRIGGERED_BY_ADMIN');
        assert.equal(auditLogs[0].entityType, 'USER');
        assert.equal(auditLogs[0].entityId, TARGET_ID);
        assert.equal(auditLogs[0].afterData.target_role, 'SPG');
    });
});