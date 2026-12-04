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
});