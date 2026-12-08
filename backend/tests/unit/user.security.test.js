const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { loadAuthConfig } = require('../../src/config/auth.config');
const { createAuthMiddleware } = require('../../src/middlewares/auth.middleware');
const { validateUuidParam } = require('../../src/middlewares/validate.middleware');
const {
    createUserSchema,
    updateUserByOwnerSchema,
    updateSelfProfileSchema,
    listUsersQuerySchema,
} = require('../../src/validators/user.validator');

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

function runRoleMiddleware(mw, auth) {
    const req = { auth };
    const res = {};
    let nextCalled = false;
    let nextErr;
    mw(req, res, (err) => {
        nextCalled = true;
        nextErr = err;
    });
    return { nextCalled, nextErr };
}

describe('auth.middleware requireRole (RBAC)', () => {
    const { requireRole } = createAuthMiddleware({
        authService: {},
        authConfig,
    });

    it('gagal saat inisialisasi jika daftar role kosong atau mengandung role tidak dikenal', () => {
        assert.throws(() => requireRole(), /minimal satu role/);
        assert.throws(() => requireRole('OWNER'), /Role tidak valid/);
        assert.throws(() => requireRole('SUPERADMIN', 'GUEST'), /Role tidak valid/);
    });

    it('menolak 401 jika req.auth atau user.role tidak tersedia', () => {
        const mw = requireRole('SUPERADMIN');
        assert.equal(runRoleMiddleware(mw, undefined).nextErr.statusCode, 401);
        assert.equal(runRoleMiddleware(mw, {}).nextErr.statusCode, 401);
        assert.equal(runRoleMiddleware(mw, { user: {} }).nextErr.statusCode, 401);
    });

    it('menolak 403 untuk role yang tidak diizinkan (SPG & ADMIN pada route khusus SUPERADMIN)', () => {
        const mw = requireRole('SUPERADMIN');
        assert.equal(runRoleMiddleware(mw, { user: { role: 'SPG' } }).nextErr.statusCode, 403);
        assert.equal(runRoleMiddleware(mw, { user: { role: 'ADMIN' } }).nextErr.statusCode, 403);
    });

    it('mengizinkan role yang cocok tanpa error', () => {
        const ownerOnly = requireRole('SUPERADMIN');
        const ownerRes = runRoleMiddleware(ownerOnly, { user: { role: 'SUPERADMIN' } });
        assert.equal(ownerRes.nextCalled, true);
        assert.equal(ownerRes.nextErr, undefined);

        const multiRole = requireRole('SUPERADMIN', 'ADMIN');
        assert.equal(runRoleMiddleware(multiRole, { user: { role: 'ADMIN' } }).nextErr, undefined);
    });
});

describe('user.validator', () => {
    it('createUserSchema menerima input valid dan mempertahankan spasi pada temporary_password tanpa trim', () => {
        const { error, value } = createUserSchema.validate(
            {
                full_name: '  Siti Bakery  ',
                username: 'siti.spg_01',
                email: '  Siti.SPG@Example.COM  ',
                phone_number: '  +62 812-3456-7890  ',
                address: '  Jl. Melati No. 5  ',
                role: 'SPG',
                temporary_password: '  TempPass123!  ',
            },
            { abortEarly: false, stripUnknown: false }
        );

        assert.equal(error, undefined);
        assert.equal(value.full_name, 'Siti Bakery');
        assert.equal(value.username, 'siti.spg_01');
        assert.equal(value.email, 'siti.spg@example.com');
        assert.equal(value.temporary_password, '  TempPass123!  ');
    });

    it('createUserSchema menolak @ di username, spasi di username, password whitespace-only, NUL byte, dan field asing', () => {
        const base = {
            full_name: 'Siti Bakery',
            username: 'siti_spg',
            email: 'siti@example.com',
            phone_number: '081234567890',
            address: 'Jl. Melati No. 5',
            role: 'SPG',
            temporary_password: 'TempPassword123!',
        };

        const invalidPayloads = [
            { ...base, username: 'siti@example.com' },
            { ...base, username: 'siti spg' },
            { ...base, username: '  siti_spg  ' },
            { ...base, temporary_password: '        ' },
            { ...base, temporary_password: 'short' },
            { ...base, full_name: 'Siti\u0000Bakery' },
            { ...base, temporary_password: 'Temp\u0000Pass1!' },
            { ...base, is_active: false },
            { ...base, must_change_password: false },
            { ...base, extra: 'unexpected' },
        ];

        for (const payload of invalidPayloads) {
            const { error } = createUserSchema.validate(payload, {
                abortEarly: false,
                stripUnknown: false,
            });
            assert.ok(error, `Payload harus ditolak: ${JSON.stringify(payload)}`);
        }
    });

    it('updateUserByOwnerSchema menolak objek kosong, is_active string, version <= 0, dan field asing', () => {
        const invalidPayloads = [
            {},
            { version: 1 },
            { is_active: 'false' },
            { role: 'ADMIN', version: 0 },
            { role: 'ADMIN', version: '1' },
            { role: 'ADMIN', password: 'hack' },
            { role: 'OWNER' },
        ];

        for (const payload of invalidPayloads) {
            const { error } = updateUserByOwnerSchema.validate(payload, {
                abortEarly: false,
                stripUnknown: false,
            });
            assert.ok(error, `Payload harus ditolak: ${JSON.stringify(payload)}`);
        }

        const ok = updateUserByOwnerSchema.validate(
            { role: 'ADMIN', is_active: false, version: 2 },
            { abortEarly: false, stripUnknown: false }
        );
        assert.equal(ok.error, undefined);
    });

    it('updateSelfProfileSchema menolak role, is_active, username, password, must_change_password, dan objek kosong', () => {
        const invalidPayloads = [
            {},
            { role: 'SUPERADMIN' },
            { is_active: false },
            { username: 'baru_username' },
            { password: 'PasswordBaru123!' },
            { must_change_password: false },
            { full_name: 'Nama Baru', role: 'ADMIN' },
        ];

        for (const payload of invalidPayloads) {
            const { error } = updateSelfProfileSchema.validate(payload, {
                abortEarly: false,
                stripUnknown: false,
            });
            assert.ok(error, `Payload harus ditolak: ${JSON.stringify(payload)}`);
        }

        const ok = updateSelfProfileSchema.validate(
            { full_name: 'Nama Baru', email: 'Baru@Example.COM', version: 1 },
            { abortEarly: false, stripUnknown: false }
        );
        assert.equal(ok.error, undefined);
        assert.equal(ok.value.email, 'baru@example.com');
    });

    it('listUsersQuerySchema & validateUuidParam memvalidasi batas pagination, is_active, dan format UUID', () => {
        const def = listUsersQuerySchema.validate({}, { abortEarly: false, stripUnknown: false });
        assert.equal(def.error, undefined);
        assert.equal(def.value.page, 1);
        assert.equal(def.value.limit, 20);

        const validFilter = listUsersQuerySchema.validate(
            { page: '2', limit: '50', role: 'SPG', is_active: 'false', search: 'ani' },
            { abortEarly: false, stripUnknown: false }
        );
        assert.equal(validFilter.error, undefined);
        assert.equal(validFilter.value.page, 2);
        assert.equal(validFilter.value.limit, 50);

        assert.ok(listUsersQuerySchema.validate({ limit: '101' }).error);
        assert.ok(listUsersQuerySchema.validate({ page: '0' }).error);
        assert.ok(listUsersQuerySchema.validate({ is_active: 'yes' }).error);
        assert.ok(listUsersQuerySchema.validate({ extra: '1' }, { stripUnknown: false }).error);

        const mw = validateUuidParam('id', 'pengguna');
        const validReq = { params: { id: '00000000-0000-4000-8000-0000000000AA' } };
        let validErr;
        mw(validReq, {}, (err) => {
            validErr = err;
        });
        assert.equal(validErr, undefined);
        assert.equal(validReq.params.id, '00000000-0000-4000-8000-0000000000aa');

        const invalidReq = { params: { id: 'bukan-uuid' } };
        let invalidErr;
        mw(invalidReq, {}, (err) => {
            invalidErr = err;
        });
        assert.ok(invalidErr);
        assert.equal(invalidErr.isJoi, true);
    });
});
