const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
    emptyQuerySchema,
    createFaqSchema,
    updateFaqSchema,
    deleteFaqQuerySchema,
    listFaqsQuerySchema,
    listPublicFaqsQuerySchema,
    listSyncJobsQuerySchema,
    processSyncJobsSchema,
} = require('../../src/validators/faq.validator');

const FAQ_ID = '550e8400-e29b-41d4-a716-446655440000';

describe('faq.validator', () => {
    it('createFaqSchema memvalidasi input valid, trim spasi, dan menolak kosong/NUL/panjang/is_active invalid', () => {
        const valid = createFaqSchema.validate(
            {
                question: '  Apakah terima pesanan snack box?  ',
                answer: '  Ya, minimal H-2.  ',
                is_active: false,
            },
            { abortEarly: false, stripUnknown: false }
        );
        assert.equal(valid.error, undefined);
        assert.equal(valid.value.question, 'Apakah terima pesanan snack box?');
        assert.equal(valid.value.answer, 'Ya, minimal H-2.');
        assert.equal(valid.value.is_active, false);

        for (const bad of [
            undefined,
            {},
            { question: '   ', answer: 'ok' },
            { question: 'ok', answer: 'a\u0000b' },
            { question: 'x'.repeat(1001), answer: 'ok' },
            { question: 'ok', answer: 'y'.repeat(4001) },
            { question: 'ok', answer: 'ok', is_active: 'true' },
            { question: 'ok', answer: 'ok', extra: 1 },
        ]) {
            const res = createFaqSchema.validate(bad, { abortEarly: false, stripUnknown: false });
            assert.ok(res.error, `Harusnya invalid: ${(JSON.stringify(bad) || 'undefined').slice(0, 80)}`);
        }
    });

    it('updateFaqSchema mewajibkan version >= 1 strict integer & minimal 1 field, dan menolak unknown', () => {
        const valid = updateFaqSchema.validate(
            { version: 2, is_active: false },
            { abortEarly: false, stripUnknown: false }
        );
        assert.equal(valid.error, undefined);

        for (const bad of [
            undefined,
            { version: 1 },
            { version: '1', question: 'Update' },
            { version: 0, question: 'Update' },
            { question: 'Tanpa version' },
            { version: 1, question: 'Ok', extra: true },
        ]) {
            const res = updateFaqSchema.validate(bad, { abortEarly: false, stripUnknown: false });
            assert.ok(res.error);
        }
    });

    it('deleteFaqQuerySchema memvalidasi query version opsional dan menolak query asing', () => {
        const empty = deleteFaqQuerySchema.validate({}, { abortEarly: false, stripUnknown: false });
        assert.equal(empty.error, undefined);

        const withVer = deleteFaqQuerySchema.validate(
            { version: '4' },
            { abortEarly: false, stripUnknown: false }
        );
        assert.equal(withVer.error, undefined);
        assert.equal(withVer.value.version, 4);

        for (const bad of [
            { version: '0' },
            { version: '-2' },
            { version: '1.5' },
            { version: 'abc' },
            { version: '99999999999999999999' },
            { foo: 'bar' },
        ]) {
            const res = deleteFaqQuerySchema.validate(bad, { abortEarly: false, stripUnknown: false });
            assert.ok(res.error);
        }

        assert.ok(emptyQuerySchema.validate({ x: '1' }, { stripUnknown: false }).error);
    });

    it('listFaqsQuerySchema, listSyncJobsQuerySchema, & processSyncJobsSchema menerapkan enum, UUID & limit', () => {
        const listFaqOk = listFaqsQuerySchema.validate(
            { is_active: 'true', sync_status: 'PENDING', sort_by: 'question', sort_order: 'ASC' },
            { abortEarly: false, stripUnknown: false }
        );
        assert.equal(listFaqOk.error, undefined);
        assert.equal(listFaqOk.value.sort_order, 'asc');
        assert.ok(
            listFaqsQuerySchema.validate({ sync_status: 'INVALID' }, { stripUnknown: false }).error
        );

        const listJobOk = listSyncJobsQuerySchema.validate(
            {
                entity_type: 'FAQ',
                entity_id: FAQ_ID.toUpperCase(),
                operation: 'DELETE',
                status: 'FAILED',
            },
            { abortEarly: false, stripUnknown: false }
        );
        assert.equal(listJobOk.error, undefined);
        assert.equal(listJobOk.value.entity_id, FAQ_ID);

        const procDefault = processSyncJobsSchema.validate({}, { stripUnknown: false });
        assert.equal(procDefault.error, undefined);
        assert.equal(procDefault.value.limit, 10);
        assert.ok(processSyncJobsSchema.validate(undefined, { stripUnknown: false }).error);
        assert.ok(processSyncJobsSchema.validate({ limit: 51 }, { stripUnknown: false }).error);
        assert.ok(processSyncJobsSchema.validate({ limit: '10' }, { stripUnknown: false }).error);
    });

    it('listPublicFaqsQuerySchema memvalidasi limit 1..50 default 20 dan menolak parameter asing', () => {
        const defaults = listPublicFaqsQuerySchema.validate({}, { stripUnknown: false });
        assert.equal(defaults.error, undefined);
        assert.equal(defaults.value.limit, 20);

        const custom = listPublicFaqsQuerySchema.validate({ limit: '50' }, { stripUnknown: false });
        assert.equal(custom.error, undefined);
        assert.equal(custom.value.limit, 50);

        assert.ok(listPublicFaqsQuerySchema.validate({ limit: 0 }, { stripUnknown: false }).error);
        assert.ok(listPublicFaqsQuerySchema.validate({ limit: 51 }, { stripUnknown: false }).error);
        assert.ok(listPublicFaqsQuerySchema.validate({ is_active: 'true' }, { stripUnknown: false }).error);
        assert.ok(listPublicFaqsQuerySchema.validate({ extra: '1' }, { stripUnknown: false }).error);
    });
});
