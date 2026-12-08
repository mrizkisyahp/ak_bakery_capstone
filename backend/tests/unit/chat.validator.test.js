const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
    validateRequestKeyValue,
    sendPublicChatMessageSchema,
    listPublicChatMessagesQuerySchema,
    listChatSessionsQuerySchema,
    listOwnerChatMessagesQuerySchema,
    listChatRequestsQuerySchema,
    retentionCleanupSchema,
    emptyQuerySchema,
} = require('../../src/validators/chat.validator');

describe('chat.validator', () => {
    it('sendPublicChatMessageSchema men-trim pesan, menolak empty/invalid/>2000/NUL/undefined', () => {
        const { error: okErr, value: okVal } = sendPublicChatMessageSchema.validate({
            message: '  Apakah toko buka hari Minggu?  ',
            request_key: '  req_001:abc-XYZ.1  ',
        });
        assert.equal(okErr, undefined);
        assert.equal(okVal.message, 'Apakah toko buka hari Minggu?');
        assert.equal(okVal.request_key, 'req_001:abc-XYZ.1');

        const { error: noKeyErr, value: noKeyVal } = sendPublicChatMessageSchema.validate({
            message: 'Halo',
        });
        assert.equal(noKeyErr, undefined);
        assert.equal(noKeyVal.message, 'Halo');
        assert.equal(noKeyVal.request_key, undefined);

        for (const bad of [
            undefined,
            null,
            'string',
            [],
            {},
            { message: '   ' },
            { message: 'x'.repeat(2001) },
            { message: 'halo\u0000dunia' },
            { message: 'halo', request_key: '' },
            { message: 'halo', request_key: 'k'.repeat(129) },
            { message: 'halo', request_key: 'bad space' },
            { message: 'halo', extra_field: true },
        ]) {
            const res = sendPublicChatMessageSchema.validate(bad, { stripUnknown: false });
            assert.ok(res.error, `Expected validation error for ${String(JSON.stringify(bad) || 'undefined').slice(0, 80)}`);
        }
    });

    it('validateRequestKeyValue menerima key valid dan menolak key invalid dengan 400', () => {
        assert.equal(validateRequestKeyValue('  rk_123:a-b.c  '), 'rk_123:a-b.c');

        for (const bad of [undefined, null, 123, '', '   ', 'bad key', 'x'.repeat(129)]) {
            assert.throws(() => validateRequestKeyValue(bad), (err) => err.statusCode === 400);
        }
    });

    it('retentionCleanupSchema hanya mengizinkan {} dan menolak undefined atau field asing', () => {
        const ok = retentionCleanupSchema.validate({}, { stripUnknown: false });
        assert.equal(ok.error, undefined);

        for (const bad of [undefined, null, 'x', [], { force: true }]) {
            const res = retentionCleanupSchema.validate(bad, { stripUnknown: false });
            assert.ok(res.error);
        }
    });

    it('query schemas memvalidasi rentang tanggal, role, status, UUID, sort, dan parameter asing', () => {
        const pubOk = listPublicChatMessagesQuerySchema.validate({});
        assert.equal(pubOk.error, undefined);
        assert.equal(pubOk.value.page, 1);
        assert.equal(pubOk.value.limit, 50);
        assert.equal(pubOk.value.sort_order, 'asc');
        assert.ok(listPublicChatMessagesQuerySchema.validate({ extra: '1' }).error);

        const sessOk = listChatSessionsQuerySchema.validate({
            include_expired: 'false',
            has_failed_request: 'true',
            created_from: '2026-12-01',
            created_to: '2026-12-06',
            sort_by: 'created_at',
            sort_order: 'asc',
        });
        assert.equal(sessOk.error, undefined);
        assert.ok(
            listChatSessionsQuerySchema.validate({
                created_from: '2026-12-07',
                created_to: '2026-12-01',
            }).error
        );
        assert.ok(listChatSessionsQuerySchema.validate({ sort_by: 'token_hash' }).error);

        const ownerMsgOk = listOwnerChatMessagesQuerySchema.validate({ role: 'USER' });
        assert.equal(ownerMsgOk.error, undefined);
        assert.ok(listOwnerChatMessagesQuerySchema.validate({ role: 'SYSTEM' }).error);

        const reqOk = listChatRequestsQuerySchema.validate({
            session_id: '550e8400-e29b-41d4-a716-446655440000',
            status: 'FAILED',
            error_code: 'AI_TIMEOUT',
        });
        assert.equal(reqOk.error, undefined);
        assert.ok(listChatRequestsQuerySchema.validate({ session_id: 'not-uuid' }).error);
        assert.ok(listChatRequestsQuerySchema.validate({ status: 'UNKNOWN' }).error);
        assert.ok(
            listChatRequestsQuerySchema.validate({
                created_from: '2026-12-07',
                created_to: '2026-12-06',
            }).error
        );

        assert.equal(emptyQuerySchema.validate({}).error, undefined);
        assert.ok(emptyQuerySchema.validate({ foo: 'bar' }).error);
    });
});
