const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createAuditService, sanitizeAuditPayload } = require('../../src/services/audit.service');

const VALID_ACTOR = '00000000-0000-4000-8000-000000000010';
const VALID_ENTITY = '00000000-0000-4000-8000-000000000020';
const VALID_OP = '00000000-0000-4000-8000-000000000030';

describe('audit.service', () => {
    it('sanitizeAuditPayload menghapus field rahasia global secara rekursif', () => {
        const cleaned = sanitizeAuditPayload(
            {
                username: 'spg_a',
                password: 'secret',
                passwordHash: 'hash',
                temporary_password: 'temp',
                raw_token: 'abc',
                nested: {
                    api_key: 'xyz',
                    cookie: 'sid=1',
                    prompt: 'user prompt',
                    chat_content: 'halo',
                    messages: [{ text: 'hi' }],
                    safe: 'ok',
                },
            },
            { entityType: 'SYSTEM' }
        );

        assert.deepEqual(cleaned, {
            username: 'spg_a',
            nested: {
                safe: 'ok',
            },
        });
    });

    it('sanitizeAuditPayload menghapus field profil pribadi pada entity USER tetapi mempertahankan address bisnis pada entity lain', () => {
        const userCleaned = sanitizeAuditPayload(
            {
                username: 'kasir1',
                role: 'SPG',
                full_name: 'Kasir Satu',
                email: 'kasir@example.com',
                phone_number: '08123456',
                address: 'Jl. Pribadi 1',
                customer_whatsapp: '08123456',
            },
            { entityType: 'USER' }
        );

        assert.deepEqual(userCleaned, {
            username: 'kasir1',
            role: 'SPG',
        });

        const branchCleaned = sanitizeAuditPayload(
            {
                name: 'Transmart Bintaro',
                address: 'Jl. MH Thamrin Bintaro',
            },
            { entityType: 'CONSIGNMENT_BRANCH' }
        );

        assert.deepEqual(branchCleaned, {
            name: 'Transmart Bintaro',
            address: 'Jl. MH Thamrin Bintaro',
        });

        const saleCleaned = sanitizeAuditPayload(
            {
                total_amount: 50000,
                customer_name: 'Budi',
                customerName: 'Budi Camel',
                customer_whatsapp: '08123456789',
                target_email: 'reset@example.test',
                smtp_password: 'smtp',
                webhook_secret: 'sec',
                bearer_token: 'tok',
                must_change_password: false,
                reset_tokens_invalidated: true,
            },
            { entityType: 'SALE' }
        );

        assert.deepEqual(saleCleaned, {
            total_amount: 50000,
            must_change_password: false,
            reset_tokens_invalidated: true,
        });

        const longPayload = sanitizeAuditPayload(
            {
                long_text: 'a'.repeat(2500),
                items: Array.from({ length: 65 }, (_, idx) => ({ idx })),
            },
            { entityType: 'SALE' }
        );
        assert.equal(longPayload.long_text.length, 2000 + '... [truncated]'.length);
        assert.ok(longPayload.long_text.endsWith('... [truncated]'));
        assert.equal(longPayload.items.length, 51);
        assert.deepEqual(longPayload.items[50], { _truncated_items: 15 });

        const protoPayload = JSON.parse('{"__proto__":{"isAdmin":true},"safe":1}');
        const protoCleaned = sanitizeAuditPayload(protoPayload, { entityType: 'USER' });
        assert.equal(protoCleaned.isAdmin, undefined);
        assert.equal(Object.prototype.isAdmin, undefined);
        assert.equal(Object.prototype.hasOwnProperty.call(protoCleaned, '__proto__'), true);
    });

    it('recordAuditLog mengkanonisasi UUID dan meredaksi payload sebelum INSERT', async () => {
        let capturedParams;
        const service = createAuditService({ db: { query: async () => ({ rows: [] }) } });

        const mockClient = {
            query: async (sql, params) => {
                assert.match(sql, /INSERT INTO public\.audit_logs/);
                capturedParams = params;
                return {
                    rows: [{
                        id: '00000000-0000-4000-8000-000000000999',
                        actor_id: params[0],
                        action: params[1],
                        entity_type: params[2],
                        entity_id: params[3],
                        before_data: params[4] ? JSON.parse(params[4]) : null,
                        after_data: params[5] ? JSON.parse(params[5]) : null,
                        reason: params[6],
                        operation_id: params[7],
                        created_at: new Date('2026-12-04T01:00:00Z'),
                    }],
                };
            },
        };

        const row = await service.recordAuditLog(mockClient, {
            actorId: VALID_ACTOR.toUpperCase(),
            action: '  USER_UPDATED_BY_OWNER  ',
            entityType: 'USER',
            entityId: VALID_ENTITY.toUpperCase(),
            beforeData: { role: 'SPG', email: 'rahasia@example.test', password: '123' },
            afterData: { role: 'ADMIN', token: 'tok', address: 'Rahasia' },
            reason: '   Promosi role   ',
            operationId: VALID_OP.toUpperCase(),
        });

        assert.equal(capturedParams[0], VALID_ACTOR);
        assert.equal(capturedParams[1], 'USER_UPDATED_BY_OWNER');
        assert.equal(capturedParams[3], VALID_ENTITY);
        assert.equal(capturedParams[6], 'Promosi role');
        assert.equal(capturedParams[7], VALID_OP);
        assert.deepEqual(row.before_data, { role: 'SPG' });
        assert.deepEqual(row.after_data, { role: 'ADMIN' });
    });

    it('recordAuditLog dan listAuditLogs menolak input tidak valid', async () => {
        const service = createAuditService({ db: { query: async () => ({ rows: [] }) } });
        const mockClient = { query: async () => ({ rows: [] }) };

        await assert.rejects(
            () => service.recordAuditLog(mockClient, {
                action: ' ',
                entityType: 'USER',
                entityId: VALID_ENTITY,
            }),
            (err) => err.statusCode === 400
        );

        await assert.rejects(
            () => service.recordAuditLog(mockClient, {
                action: 'TEST',
                entityType: 'USER',
                entityId: 'not-a-uuid',
            }),
            (err) => err.statusCode === 400
        );

        await assert.rejects(
            () => service.listAuditLogs({
                fromDate: '2026-12-05',
                toDate: '2026-12-04',
            }),
            (err) => err.statusCode === 400
        );

        await assert.rejects(
            () => service.listAuditLogs({ entityType: 123 }),
            (err) => err.statusCode === 400
        );

        await assert.rejects(
            () => service.listAuditLogs({ page: 10001 }),
            (err) => err.statusCode === 400
        );
    });

    it('listAuditLogs menerapkan filter terparameter termasuk batas hari WIB', async () => {
        const queries = [];
        const service = createAuditService({
            db: {
                query: async (sql, params) => {
                    queries.push({ sql, params });
                    if (sql.includes('count(*)')) {
                        return { rows: [{ total: 1 }] };
                    }
                    return {
                        rows: [{
                            id: '00000000-0000-4000-8000-000000000999',
                            actor_id: VALID_ACTOR,
                            actor_name: 'Owner AK',
                            actor_username: 'owner_ak',
                            actor_role: 'SUPERADMIN',
                            action: 'USER_CREATED',
                            entity_type: 'USER',
                            entity_id: VALID_ENTITY,
                            before_data: null,
                            after_data: { role: 'SPG' },
                            reason: null,
                            operation_id: VALID_OP,
                            created_at: new Date('2026-12-04T05:00:00Z'),
                        }],
                    };
                },
            },
        });

        const res = await service.listAuditLogs({
            page: 2,
            limit: 10,
            entityType: 'USER',
            entityId: VALID_ENTITY.toUpperCase(),
            actorId: VALID_ACTOR.toUpperCase(),
            operationId: VALID_OP.toUpperCase(),
            action: 'USER_CREATED',
            fromDate: '2026-12-04',
            toDate: '2026-12-04',
            sortOrder: 'ASC',
        });

        assert.equal(queries.length, 2);
        assert.match(queries[1].sql, /LEFT JOIN public\.users u ON u\.id = al\.actor_id/);
        assert.match(queries[1].sql, /ORDER BY al\.created_at ASC, al\.id ASC/);
        assert.equal(queries[0].params[4], 'USER_CREATED');
        assert.equal(queries[0].params[5].toISOString(), '2026-12-03T17:00:00.000Z');
        assert.equal(queries[0].params[6].toISOString(), '2026-12-04T17:00:00.000Z');
        assert.equal(queries[1].params.at(-2), 10);
        assert.equal(queries[1].params.at(-1), 10);
        assert.equal(res.pagination.total, 1);
        assert.equal(res.audit_logs[0].actor_name, 'Owner AK');
        assert.equal(res.audit_logs[0].actor_username, 'owner_ak');
        assert.equal(res.audit_logs[0].actor_role, 'SUPERADMIN');
    });
});
