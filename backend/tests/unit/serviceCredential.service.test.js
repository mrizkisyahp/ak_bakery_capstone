const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');

const {
    defaultGenerateServiceToken,
    hashServiceToken,
    createServiceCredentialService,
} = require('../../src/services/serviceCredential.service');
const { loadDsConfig } = require('../../src/config/ds.config');
const { SERVICE_TOKEN_REGEX } = require('../../src/validators/serviceCredential.validator');

const ACTOR_ID = '11111111-1111-4111-8111-111111111111';
const SESSION_ID = '22222222-2222-4222-8222-222222222222';
const CRED_ID = '33333333-3333-4333-8333-333333333333';

function createMockTxDb(handler) {
    const mockClient = {
        query: handler,
        release: () => {},
    };
    return {
        query: handler,
        pool: {
            connect: async () => mockClient,
        },
    };
}

describe('Service Credential Service Unit Tests', () => {
    it('generates prefixed 64-hex token and hashes deterministically via SHA-256', () => {
        const token = defaultGenerateServiceToken();
        assert.match(token, SERVICE_TOKEN_REGEX);
        const expected = createHash('sha256').update(token, 'utf8').digest('hex');
        assert.equal(hashServiceToken(token), expected);
        assert.throws(() => hashServiceToken('invalid-token'), TypeError);
    });

    it('rejects createCredential when explicit expires_at is in past or exceeds max TTL', async () => {
        const auditLogs = [];
        const db = createMockTxDb(async (sql) => {
            if (/FROM public\.users/i.test(sql)) {
                return { rows: [{ id: ACTOR_ID, role: 'SUPERADMIN', is_active: true, username: 'owner' }] };
            }
            if (/FROM public\.user_sessions/i.test(sql)) {
                return { rows: [{ id: SESSION_ID, revoked_at: null, is_unexpired: true }] };
            }
            if (/AS within_max_ttl/i.test(sql)) {
                return {
                    rows: [
                        {
                            db_now_iso: '2026-12-06T00:00:00.000000Z',
                            is_future: false,
                            within_max_ttl: true,
                        },
                    ],
                };
            }
            return { rows: [] };
        });

        const service = createServiceCredentialService({
            db,
            auditService: {
                recordAuditLog: async (client, payload) => {
                    auditLogs.push(payload);
                },
            },
            dsConfig: loadDsConfig({}),
        });

        await assert.rejects(
            () =>
                service.createCredential({
                    actorId: ACTOR_ID,
                    actorSessionId: SESSION_ID,
                    data: {
                        label: 'Past Token',
                        expires_at: '2026-01-01T00:00:00Z',
                    },
                }),
            (err) => err.statusCode === 400
        );
        assert.equal(auditLogs.length, 0);
    });

    it('retries SAVEPOINT on 23505 token_hash collision and records secret-free audit log', async () => {
        const tokenA = `ak_ds_${'a'.repeat(64)}`;
        const tokenB = `ak_ds_${'b'.repeat(64)}`;
        const tokens = [tokenA, tokenB];
        const queries = [];
        const auditCalls = [];

        const db = createMockTxDb(async (sql, params) => {
            queries.push({ sql, params });
            if (/FROM public\.users/i.test(sql)) {
                return { rows: [{ id: ACTOR_ID, role: 'SUPERADMIN', is_active: true, username: 'owner' }] };
            }
            if (/FROM public\.user_sessions/i.test(sql)) {
                return { rows: [{ id: SESSION_ID, revoked_at: null, is_unexpired: true }] };
            }
            if (/INSERT INTO public\.service_credentials/i.test(sql)) {
                if (params[1] === hashServiceToken(tokenA)) {
                    const err = new Error('duplicate token_hash');
                    err.code = '23505';
                    err.constraint = 'service_credentials_token_hash_key';
                    throw err;
                }
                return {
                    rows: [
                        {
                            id: CRED_ID,
                            label: 'DS Notebook',
                            scope: 'DS_READ',
                            created_by: ACTOR_ID,
                            expires_at: new Date('2027-03-01T00:00:00Z'),
                            revoked_at: null,
                            last_used_at: null,
                            created_at: new Date('2026-12-06T00:00:00Z'),
                        },
                    ],
                };
            }
            return { rows: [] };
        });

        const service = createServiceCredentialService({
            db,
            auditService: {
                recordAuditLog: async (client, payload) => {
                    auditCalls.push(payload);
                },
            },
            dsConfig: loadDsConfig({}),
            generateServiceToken: () => tokens.shift(),
        });

        const res = await service.createCredential({
            actorId: ACTOR_ID,
            actorSessionId: SESSION_ID,
            data: { label: 'DS Notebook', expires_in_days: 30 },
        });

        assert.equal(res.token, tokenB);
        assert.equal(res.service_credential.status, 'ACTIVE');
        assert.equal('token_hash' in res.service_credential, false);
        assert.ok(queries.some((q) => /ROLLBACK TO SAVEPOINT sp_service_cred_insert/i.test(q.sql)));
        assert.equal(auditCalls.length, 1);
        assert.equal(auditCalls[0].action, 'SERVICE_CREDENTIAL_CREATED');
        assert.equal('token_hash' in auditCalls[0].afterData, false);
        assert.equal('token' in auditCalls[0].afterData, false);
    });

    it('throws 409 on double revoke without inserting audit log', async () => {
        const auditCalls = [];
        const db = createMockTxDb(async (sql) => {
            if (/FROM public\.users/i.test(sql)) {
                return { rows: [{ id: ACTOR_ID, role: 'SUPERADMIN', is_active: true, username: 'owner' }] };
            }
            if (/FROM public\.user_sessions/i.test(sql)) {
                return { rows: [{ id: SESSION_ID, revoked_at: null, is_unexpired: true }] };
            }
            if (/FOR UPDATE OF sc/i.test(sql)) {
                return {
                    rows: [
                        {
                            id: CRED_ID,
                            label: 'Old',
                            scope: 'DS_READ',
                            created_by: ACTOR_ID,
                            created_by_username: 'owner',
                            expires_at: new Date('2027-01-01T00:00:00Z'),
                            revoked_at: new Date('2026-12-06T00:00:00Z'),
                            last_used_at: null,
                            created_at: new Date('2026-12-01T00:00:00Z'),
                        },
                    ],
                };
            }
            return { rows: [] };
        });

        const service = createServiceCredentialService({
            db,
            auditService: {
                recordAuditLog: async (client, payload) => {
                    auditCalls.push(payload);
                },
            },
        });

        await assert.rejects(
            () =>
                service.revokeCredential({
                    actorId: ACTOR_ID,
                    actorSessionId: SESSION_ID,
                    credentialId: CRED_ID,
                }),
            (err) => err.statusCode === 409
        );
        assert.equal(auditCalls.length, 0);
    });

    it('authenticateServiceToken short-circuits invalid token format and maps 0 rows to 401', async () => {
        let queryCount = 0;
        const db = createMockTxDb(async () => {
            queryCount += 1;
            return { rows: [] };
        });

        const service = createServiceCredentialService({
            db,
            auditService: { recordAuditLog: async () => {} },
        });

        await assert.rejects(
            () => service.authenticateServiceToken('not-a-valid-token'),
            (err) => err.statusCode === 401
        );
        assert.equal(queryCount, 0);

        const validLookingToken = `ak_ds_${'c'.repeat(64)}`;
        await assert.rejects(
            () => service.authenticateServiceToken(validLookingToken),
            (err) => err.statusCode === 401
        );
        assert.equal(queryCount, 1);
    });

    it('listCredentials executes inside REPEATABLE READ READ ONLY using transaction_timestamp() across COUNT and SELECT', async () => {
        const queries = [];
        const db = createMockTxDb(async (sql) => {
            queries.push(sql);
            if (/SELECT COUNT\(\*\)::int AS total/i.test(sql)) {
                return { rows: [{ total: 1 }] };
            }
            if (/FROM public\.service_credentials sc/i.test(sql)) {
                return {
                    rows: [
                        {
                            id: CRED_ID,
                            label: 'Snap',
                            scope: 'DS_READ',
                            created_by: ACTOR_ID,
                            created_by_username: 'owner',
                            expires_at: new Date('2027-01-01T00:00:00Z'),
                            revoked_at: null,
                            last_used_at: null,
                            created_at: new Date('2026-12-01T00:00:00Z'),
                            status: 'ACTIVE',
                        },
                    ],
                };
            }
            return { rows: [] };
        });

        const service = createServiceCredentialService({
            db,
            auditService: { recordAuditLog: async () => {} },
        });

        const result = await service.listCredentials({ status: 'ACTIVE' });
        assert.equal(result.items.length, 1);
        assert.equal(result.pagination.total, 1);
        assert.ok(
            queries.some((sql) =>
                /BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY/i.test(sql)
            )
        );
        const nowCteQueries = queries.filter((sql) => /now_ts AS MATERIALIZED/i.test(sql));
        assert.equal(nowCteQueries.length, 2);
        for (const sql of nowCteQueries) {
            assert.match(sql, /transaction_timestamp\(\)/i);
            assert.doesNotMatch(sql, /clock_timestamp\(\)/i);
        }
    });

    it('authenticateServiceToken melakukan throttle update last_used_at 5 menit saat should_touch false vs true', async () => {
        const recentUse = new Date('2026-12-07T10:00:00Z');
        const freshNow = new Date('2026-12-07T10:02:00Z');
        let touchedQueries = [];

        const throttledDb = createMockTxDb(async (sql) => {
            touchedQueries.push(sql);
            if (/SELECT[\s\S]*FROM public\.service_credentials/i.test(sql)) {
                return {
                    rows: [
                        {
                            id: CRED_ID,
                            label: 'DS Runner',
                            scope: 'DS_READ',
                            expires_at: new Date('2027-01-01T00:00:00Z'),
                            last_used_at: recentUse,
                            db_now: freshNow,
                            should_touch: false,
                        },
                    ],
                };
            }
            return { rows: [] };
        });

        const service = createServiceCredentialService({
            db: throttledDb,
            auditService: { recordAuditLog: async () => {} },
        });
        const token = `ak_ds_${'d'.repeat(64)}`;
        const noWriteRes = await service.authenticateServiceToken(token);
        assert.equal(noWriteRes.lastUsedAt, recentUse);
        assert.equal(touchedQueries.length, 1);

        touchedQueries = [];
        const touchNow = new Date('2026-12-07T10:10:00Z');
        const touchDb = createMockTxDb(async (sql) => {
            touchedQueries.push(sql);
            if (/SELECT[\s\S]*FROM public\.service_credentials/i.test(sql)) {
                return {
                    rows: [
                        {
                            id: CRED_ID,
                            label: 'DS Runner',
                            scope: 'DS_READ',
                            expires_at: new Date('2027-01-01T00:00:00Z'),
                            last_used_at: null,
                            db_now: touchNow,
                            should_touch: true,
                        },
                    ],
                };
            }
            if (/UPDATE public\.service_credentials/i.test(sql)) {
                return { rows: [{ last_used_at: touchNow }] };
            }
            return { rows: [] };
        });

        const service2 = createServiceCredentialService({
            db: touchDb,
            auditService: { recordAuditLog: async () => {} },
        });
        const writeRes = await service2.authenticateServiceToken(token);
        assert.equal(writeRes.lastUsedAt, touchNow);
        assert.equal(touchedQueries.length, 2);
        assert.match(touchedQueries[1], /UPDATE public\.service_credentials/i);
    });
});
