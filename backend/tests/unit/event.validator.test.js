const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
    createEventSchema,
    updateEventSchema,
    deleteEventSchema,
    listEventsQuerySchema,
    listPublicEventsQuerySchema,
    createEventPeriodSchema,
    updateEventPeriodSchema,
    deleteEventPeriodSchema,
    listEventPeriodsQuerySchema,
    createEventAssignmentSchema,
    updateEventAssignmentSchema,
    revokeEventAssignmentSchema,
    listEventAssignmentsQuerySchema,
    listSpgAssignmentsQuerySchema,
} = require('../../src/validators/event.validator');

const VALID_UUID = '00000000-0000-4000-8000-000000000010';
const VALID_UUID_2 = '00000000-0000-4000-8000-000000000020';

describe('event.validator', () => {
    it('event schemas menormalisasi description null/blank dan menolak field asing', () => {
        const created = createEventSchema.validate({
            name: '  Bazaar Kampus  ',
            description: '   ',
        });
        assert.equal(created.error, undefined);
        assert.equal(created.value.name, 'Bazaar Kampus');
        assert.equal(created.value.description, null);
        assert.equal(created.value.is_active, true);
        assert.equal(created.value.is_published, false);

        const publishedCreate = createEventSchema.validate({
            name: 'Bazaar Publish',
            is_published: true,
        });
        assert.equal(publishedCreate.error, undefined);
        assert.equal(publishedCreate.value.is_published, true);
        assert.ok(createEventSchema.validate({ name: 'Bad Pub', is_published: 'true' }).error);

        const emptyPatch = updateEventSchema.validate({ version: 1 });
        assert.ok(emptyPatch.error);

        const pubPatch = updateEventSchema.validate({ is_published: true, version: 1 });
        assert.equal(pubPatch.error, undefined);
        assert.equal(pubPatch.value.is_published, true);

        const clearDesc = updateEventSchema.validate({ description: null, version: 1 });
        assert.equal(clearDesc.error, undefined);
        assert.equal(clearDesc.value.description, null);

        const badBool = createEventSchema.validate({ name: 'Bazaar', is_active: 'true' });
        assert.ok(badBool.error);

        const queryRes = listEventsQuerySchema.validate({
            is_active: 'false',
            is_published: 'true',
            sort_by: 'name',
        });
        assert.equal(queryRes.error, undefined);
        assert.equal(queryRes.value.is_published, 'true');
        assert.ok(listEventsQuerySchema.validate({ is_published: 'yes' }).error);

        const validImageUrl = createEventSchema.validate({
            name: 'Bazaar Ramadan',
            image_url: '  https://res.cloudinary.com/demo/image/upload/event.jpg  ',
        });
        assert.equal(validImageUrl.error, undefined);
        assert.equal(
            validImageUrl.value.image_url,
            'https://res.cloudinary.com/demo/image/upload/event.jpg'
        );

        const blankImageUrl = createEventSchema.validate({
            name: 'Bazaar Blank',
            image_url: '   ',
        });
        assert.equal(blankImageUrl.error, undefined);
        assert.equal(blankImageUrl.value.image_url, null);

        const clearImageUrl = updateEventSchema.validate({ image_url: null, version: 1 });
        assert.equal(clearImageUrl.error, undefined);
        assert.equal(clearImageUrl.value.image_url, null);

        for (const badUrl of ['javascript:alert(1)', 'ftp://example.com/a.jpg', 'not a url']) {
            const badRes = createEventSchema.validate({ name: 'Bazaar', image_url: badUrl });
            assert.ok(badRes.error, `Expected image_url error for ${badUrl}`);
        }
    });

    it('eventPeriod schemas menerima YYYY-MM-DD dan ISO TZ eksplisit, serta menolak format invalid / tanpa TZ', () => {
        const dateOnly = createEventPeriodSchema.validate({
            event_id: VALID_UUID,
            starts_at: '2026-06-01',
            ends_at: '2026-06-03',
            location: '  Lobby Utama  ',
        });
        assert.equal(dateOnly.error, undefined);
        assert.equal(dateOnly.value.starts_at, '2026-06-01');
        assert.equal(dateOnly.value.ends_at, '2026-06-03');
        assert.equal(dateOnly.value.location, 'Lobby Utama');

        const isoTz = createEventPeriodSchema.validate({
            event_id: VALID_UUID,
            starts_at: '2026-06-01T08:00:00+07:00',
            ends_at: '2026-06-01T18:00:00Z',
            location: 'Hall A',
        });
        assert.equal(isoTz.error, undefined);

        const noTz = createEventPeriodSchema.validate({
            event_id: VALID_UUID,
            starts_at: '2026-06-01T08:00:00',
            ends_at: '2026-06-02',
            location: 'Hall A',
        });
        assert.ok(noTz.error);

        const invalidCalDate = createEventPeriodSchema.validate({
            event_id: VALID_UUID,
            starts_at: '2026-02-30',
            ends_at: '2026-03-01',
            location: 'Hall A',
        });
        assert.ok(invalidCalDate.error);

        const emptyPeriodPatch = updateEventPeriodSchema.validate({ version: 1 });
        assert.ok(emptyPeriodPatch.error);

        const validPeriodQuery = listEventPeriodsQuerySchema.validate({
            event_id: VALID_UUID,
            active_only: 'true',
            sort_by: 'ends_at',
        });
        assert.equal(validPeriodQuery.error, undefined);
    });

    it('eventAssignment schemas menolak assigned_by/revoked_at asing, empty patch, dan memvalidasi revoke/list', () => {
        const defaultRange = createEventAssignmentSchema.validate({
            period_id: VALID_UUID,
            user_id: VALID_UUID_2,
        });
        assert.equal(defaultRange.error, undefined);

        const injectAssignedBy = createEventAssignmentSchema.validate({
            period_id: VALID_UUID,
            user_id: VALID_UUID_2,
            assigned_by: VALID_UUID,
        });
        assert.ok(injectAssignedBy.error);

        const injectRevokedAt = createEventAssignmentSchema.validate({
            period_id: VALID_UUID,
            user_id: VALID_UUID_2,
            revoked_at: null,
        });
        assert.ok(injectRevokedAt.error);

        const emptyAssignPatch = updateEventAssignmentSchema.validate({ version: 1 });
        assert.ok(emptyAssignPatch.error);

        const revokeValid = revokeEventAssignmentSchema.validate({ version: 2 });
        assert.equal(revokeValid.error, undefined);

        const queryRes = listEventAssignmentsQuerySchema.validate({
            period_id: VALID_UUID,
            include_revoked: 'true',
            active_only: 'false',
        });
        assert.equal(queryRes.error, undefined);
    });

    it('listPublicEventsQuerySchema memvalidasi status enum, page, limit, dan menolak parameter asing', () => {
        const defaults = listPublicEventsQuerySchema.validate({});
        assert.equal(defaults.error, undefined);
        assert.equal(defaults.value.status, 'all');
        assert.equal(defaults.value.page, 1);
        assert.equal(defaults.value.limit, 20);

        for (const status of ['all', 'active', 'ongoing', 'upcoming', 'completed']) {
            const ok = listPublicEventsQuerySchema.validate({ status, page: 2, limit: 10 });
            assert.equal(ok.error, undefined, `Status ${status} harus valid`);
        }

        assert.ok(listPublicEventsQuerySchema.validate({ status: 'draft' }).error);
        assert.ok(listPublicEventsQuerySchema.validate({ limit: 101 }).error);
        assert.ok(listPublicEventsQuerySchema.validate({ search: 'test' }).error);
    });

    it('listSpgAssignmentsQuerySchema memvalidasi default, status enum, sort_order, dan menolak user_id/field asing', () => {
        const defaults = listSpgAssignmentsQuerySchema.validate({});
        assert.equal(defaults.error, undefined);
        assert.equal(defaults.value.page, 1);
        assert.equal(defaults.value.limit, 20);
        assert.equal(defaults.value.status, 'active');
        assert.equal(defaults.value.sort_order, 'asc');

        for (const status of ['active', 'ongoing', 'upcoming', 'completed', 'all']) {
            const ok = listSpgAssignmentsQuerySchema.validate({
                status,
                page: 2,
                limit: 10,
                sort_order: 'DESC',
            });
            assert.equal(ok.error, undefined, `Status ${status} harus valid`);
            assert.equal(ok.value.sort_order, 'desc');
        }

        assert.ok(listSpgAssignmentsQuerySchema.validate({ status: 'revoked' }).error);
        assert.ok(listSpgAssignmentsQuerySchema.validate({ user_id: VALID_UUID }).error);
        assert.ok(listSpgAssignmentsQuerySchema.validate({ include_revoked: 'true' }).error);
        assert.ok(listSpgAssignmentsQuerySchema.validate({ limit: 101 }).error);
        assert.ok(listSpgAssignmentsQuerySchema.validate({ extra: 'x' }).error);
    });

    it('listEventAssignmentsQuerySchema mendukung include_summary opsional default false dan menolak nilai non-boolean', () => {
        const defaults = listEventAssignmentsQuerySchema.validate({});
        assert.equal(defaults.error, undefined);
        assert.equal(defaults.value.include_summary, 'false');

        const enabled = listEventAssignmentsQuerySchema.validate({ include_summary: 'true' });
        assert.equal(enabled.error, undefined);
        assert.equal(enabled.value.include_summary, 'true');

        assert.ok(listEventAssignmentsQuerySchema.validate({ include_summary: 'yes' }).error);
    });

    it('deleteEventSchema dan deleteEventPeriodSchema memvalidasi alasan wajib, cascade true, dan menolak field asing', () => {
        const okEvent = deleteEventSchema.validate({ reason: '  Event dibatalkan  ' });
        assert.equal(okEvent.error, undefined);
        assert.equal(okEvent.value.reason, 'Event dibatalkan');

        assert.ok(deleteEventSchema.validate({}).error);
        assert.ok(deleteEventSchema.validate({ reason: 'abc' }).error);
        assert.ok(deleteEventSchema.validate({ reason: 'Valid reason', extra: true }).error);

        const okPeriod = deleteEventPeriodSchema.validate({
            reason: '  Salah input tanggal bazar  ',
            cascade: true,
        });
        assert.equal(okPeriod.error, undefined);
        assert.equal(okPeriod.value.reason, 'Salah input tanggal bazar');
        assert.equal(okPeriod.value.cascade, true);

        assert.ok(deleteEventPeriodSchema.validate({ reason: 'Valid reason' }).error);
        assert.ok(deleteEventPeriodSchema.validate({ reason: 'Valid reason', cascade: false }).error);
        assert.ok(deleteEventPeriodSchema.validate({ reason: 'Valid reason', cascade: 'true' }).error);
        assert.ok(deleteEventPeriodSchema.validate({ reason: '1234', cascade: true }).error);
        assert.ok(
            deleteEventPeriodSchema.validate({ reason: 'Valid reason', cascade: true, extra: 1 })
                .error
        );
    });
});