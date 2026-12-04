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