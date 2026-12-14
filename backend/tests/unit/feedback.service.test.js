const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const {
    buildEventSourceText,
    computeFeedbackLinkStatus,
    formatPublicFeedbackLinkDto,
    formatPublicFeedbackDto,
    createFeedbackService,
} = require('../../src/services/feedback.service');
const {
    filterPublicWebsiteSettingValue,
    formatPublicWebsiteSettingRow,
} = require('../../src/services/websiteSetting.service');
const { defaultCheckPeriodExternalDependencies } = require('../../src/services/event.service');

const ACTOR_ID = '11111111-1111-4111-8111-111111111111';
const SESSION_ID = '22222222-2222-4222-8222-222222222222';
const EVENT_ID = '33333333-3333-4333-8333-333333333333';
const PERIOD_ID = '44444444-4444-4444-8444-444444444444';
const LINK_ID = '55555555-5555-4555-8555-555555555555';
const FEEDBACK_ID = '66666666-6666-4666-8666-666666666666';

function createActorVerifyQuery(role = 'SUPERADMIN') {
    return (sql) => {
                    if (/FROM public\.users\s+WHERE id = \$1/i.test(sql)) {
            return { rows: [{ id: ACTOR_ID, role, is_active: true, username: 'owner', full_name: 'Owner AK' }] };
        }
        if (/FROM public\.user_sessions/i.test(sql)) {
            if (/is_unexpired/i.test(sql)) {
                return { rows: [{ is_unexpired: true }] };
            }
            return { rows: [{ id: SESSION_ID, revoked_at: null }] };
        }
        return null;
    };
}

describe('Slice 18 Unit: feedback.service & range guard', () => {
    it('helper buildEventSourceText, computeFeedbackLinkStatus, dan DTO publik tidak membocorkan ID internal', () => {
        assert.equal(
            buildEventSourceText({ eventName: 'Bazaar Ramadan', location: 'Mall Cinere' }),
            'Event: Bazaar Ramadan (Mall Cinere)'
        );

        assert.equal(
            computeFeedbackLinkStatus({ isRevoked: true, isEventActive: true, notStarted: false, hasEnded: false }).status,
            'REVOKED'
        );
        assert.equal(
            computeFeedbackLinkStatus({ isRevoked: false, isEventActive: false, notStarted: false, hasEnded: true }).status,
            'EXPIRED'
        );
        assert.equal(
            computeFeedbackLinkStatus({ isRevoked: false, isEventActive: false, notStarted: false, hasEnded: false }).status,
            'INACTIVE'
        );
        assert.equal(
            computeFeedbackLinkStatus({ isRevoked: false, isEventActive: false, notStarted: false, hasEnded: false }).is_accepting_feedback,
            false
        );
        assert.equal(
            computeFeedbackLinkStatus({ isRevoked: false, isEventActive: true, notStarted: true, hasEnded: false }).status,
            'SCHEDULED'
        );
        assert.equal(
            computeFeedbackLinkStatus({ isRevoked: false, isEventActive: true, notStarted: false, hasEnded: false }).status,
            'ACTIVE'
        );

        const pubLinkDto = formatPublicFeedbackLinkDto({
            id: LINK_ID,
            period_id: PERIOD_ID,
            event_id: EVENT_ID,
            created_by: ACTOR_ID,
            public_code: 'code_1234567890abcdef',
            event_name: 'Bazaar',
            location: 'Depok',
            starts_at: '2026-12-01T00:00:00.000Z',
            ends_at: '2026-12-10T00:00:00.000Z',
            revoked_at: null,
            not_started: false,
            has_ended: false,
        });
        assert.equal(pubLinkDto.id, undefined);
        assert.equal(pubLinkDto.period_id, undefined);
        assert.equal(pubLinkDto.event_id, undefined);
        assert.equal(pubLinkDto.created_by, undefined);
        assert.equal(pubLinkDto.locked_source_text, 'Event: Bazaar (Depok)');

        const pubFeedbackDto = formatPublicFeedbackDto({
            id: FEEDBACK_ID,
            feedback_link_id: LINK_ID,
            period_id: PERIOD_ID,
            version: 2,
            moderated_by: ACTOR_ID,
            deleted_at: null,
            customer_name: 'Sari',
            organization: 'PT Maju Bersama',
            rating: 5,
            review: 'Enak',
            source_text: 'Event: Bazaar (Depok)',
            publication_status: 'PUBLISHED',
            submitted_at: '2026-12-06T00:00:00.000Z',
        });
        assert.equal(pubFeedbackDto.feedback_link_id, undefined);
        assert.equal(pubFeedbackDto.period_id, undefined);
        assert.equal(pubFeedbackDto.version, undefined);
        assert.equal(pubFeedbackDto.moderated_by, undefined);
        assert.equal(pubFeedbackDto.organization, 'PT Maju Bersama');
        assert.equal(pubFeedbackDto.is_event_feedback, true);
    });

    it('createFeedbackLink melakukan retry saat benturan public_code (23505) & tidak mencatat public_code di audit', async () => {
        const auditLogs = [];
        const codes = ['duplicate_code_1234567890', 'unique_code_1234567890abcd'];
        let insertAttempts = 0;

        const actorCheck = createActorVerifyQuery('SUPERADMIN');
        const client = {
            query: async (sql, params) => {
                const actorRes = actorCheck(sql);
                if (actorRes) return actorRes;
                if (/SELECT event_id FROM public\.event_periods/i.test(sql)) {
                    return { rows: [{ event_id: EVENT_ID }] };
                }
                if (/FROM public\.events/i.test(sql)) {
                    return { rows: [{ id: EVENT_ID, name: 'Bazaar Natal', is_active: true }] };
                }
                if (/FROM public\.event_periods/i.test(sql)) {
                    return {
                        rows: [{
                            id: PERIOD_ID,
                            event_id: EVENT_ID,
                            starts_at: new Date('2026-12-01T00:00:00.000Z'),
                            ends_at: new Date('2026-12-31T00:00:00.000Z'),
                            location: 'Hall A',
                            not_started: false,
                            has_ended: false,
                        }],
                    };
                }
                if (/SELECT id FROM public\.feedback_links/i.test(sql)) {
                    return { rows: [] };
                }
                if (/INSERT INTO public\.feedback_links/i.test(sql)) {
                    insertAttempts += 1;
                    if (insertAttempts === 1) {
                        const err = new Error('duplicate key');
                        err.code = '23505';
                        err.constraint = 'feedback_links_public_code_key';
                        throw err;
                    }
                    return {
                        rows: [{
                            id: LINK_ID,
                            period_id: PERIOD_ID,
                            public_code: params[1],
                            revoked_at: null,
                            created_by: ACTOR_ID,
                            created_at: new Date('2026-12-06T00:00:00.000Z'),
                        }],
                    };
                }
                return { rows: [] };
            },
            release: () => {},
        };

        const service = createFeedbackService({
            db: { connect: async () => client, query: async () => ({ rows: [] }) },
            auditService: {
                recordAuditLog: async (_client, entry) => {
                    auditLogs.push(entry);
                },
            },
            generatePublicCode: () => codes.shift(),
        });

        const result = await service.createFeedbackLink({
            actorId: ACTOR_ID,
            actorSessionId: SESSION_ID,
            data: { period_id: PERIOD_ID },
        });

        assert.equal(insertAttempts, 2);
        assert.equal(result.public_code, 'unique_code_1234567890abcd');
        assert.equal(result.created_by_name, 'Owner AK');
        assert.equal(auditLogs.length, 1);
        assert.equal(auditLogs[0].action, 'FEEDBACK_LINK_CREATED');
        assert.equal(auditLogs[0].afterData.public_code, undefined);
    });

    it('submitPublicFeedback mengunci source_text untuk QR dan menolak tautan revoked/expired/scheduled', async () => {
        async function runWithFlags(flags) {
            const client = {
                query: async (sql, params) => {
                    if (/SELECT fl\.id, fl\.period_id, ep\.event_id/i.test(sql)) {
                        return { rows: [{ id: LINK_ID, period_id: PERIOD_ID, event_id: EVENT_ID }] };
                    }
                    if (/FROM public\.events/i.test(sql)) {
                        return { rows: [{ id: EVENT_ID, name: 'Event AK', is_active: flags.event_is_active !== false }] };
                    }
                    if (/FROM public\.event_periods/i.test(sql)) {
                        return { rows: [{ id: PERIOD_ID, location: 'Depok Town Square' }] };
                    }
                    if (/FROM public\.feedback_links fl/i.test(sql)) {
                        return {
                            rows: [{
                                id: LINK_ID,
                                period_id: PERIOD_ID,
                                revoked_at: flags.is_revoked ? new Date() : null,
                                db_now: new Date('2026-12-06T12:00:00.000Z'),
                                ...flags,
                            }],
                        };
                    }
                    if (/INSERT INTO public\.feedbacks/i.test(sql)) {
                        return {
                            rows: [{
                                id: FEEDBACK_ID,
                                feedback_link_id: params[0],
                                period_id: params[1],
                                customer_name: params[2],
                                organization: params[3],
                                rating: params[4],
                                review: params[5],
                                source_text: params[6],
                                publication_status: 'PENDING',
                                submitted_at: params[7],
                            }],
                        };
                    }
                    return { rows: [] };
                },
                release: () => {},
            };
            const service = createFeedbackService({
                db: { connect: async () => client, query: async () => ({ rows: [] }) },
                auditService: { recordAuditLog: async () => {} },
            });
            return service.submitPublicFeedback({
                publicCode: 'valid_public_code_1234567890',
                customerName: 'Rina',
                organization: '  PNJ Depok  ',
                rating: 5,
                review: 'Suka banget!',
            });
        }

        await assert.rejects(
            () => runWithFlags({ is_revoked: true, not_started: false, has_ended: false }),
            { statusCode: 410 }
        );
        await assert.rejects(
            () => runWithFlags({ is_revoked: false, not_started: false, has_ended: true }),
            { statusCode: 410 }
        );
        await assert.rejects(
            () => runWithFlags({ is_revoked: false, event_is_active: false, not_started: false, has_ended: false }),
            { statusCode: 410 }
        );
        await assert.rejects(
            () => runWithFlags({ is_revoked: false, not_started: true, has_ended: false }),
            { statusCode: 400 }
        );

        const ok = await runWithFlags({ is_revoked: false, not_started: false, has_ended: false });
        assert.equal(ok.source_text, 'Event: Event AK (Depok Town Square)');
        assert.equal(ok.organization, 'PNJ Depok');
        assert.equal(ok.publication_status, 'PENDING');
        assert.equal(ok.is_event_feedback, true);
    });

    it('moderateFeedback menolak no-op, menjaga rating/review immutable, dan bebas PII di audit_logs', async () => {
        const auditLogs = [];
        const actorCheck = createActorVerifyQuery('ADMIN');

        function makeClient(existingStatus) {
            let committed = false;
            return {
                get committed() {
                    return committed;
                },
                query: async (sql, params) => {
                    if (/^\s*COMMIT\s*;?\s*$/i.test(sql)) {
                        committed = true;
                    }
                    const actorRes = actorCheck(sql);
                    if (actorRes) return actorRes;
                    if (/FROM public\.feedbacks\s+WHERE id = \$1 FOR UPDATE/i.test(sql)) {
                        return {
                            rows: [{
                                id: FEEDBACK_ID,
                                version: 1,
                                customer_name: 'Sari',
                                rating: 5,
                                review: 'Enak sekali',
                                source_text: 'Instagram',
                                publication_status: existingStatus,
                                deleted_at: null,
                            }],
                        };
                    }
                    if (/UPDATE public\.feedbacks/i.test(sql)) {
                        return {
                            rows: [{
                                id: FEEDBACK_ID,
                                version: 2,
                                customer_name: 'Sari',
                                rating: 5,
                                review: 'Enak sekali',
                                source_text: 'Instagram',
                                publication_status: params[1],
                                moderated_by: params[2],
                                moderated_at: new Date('2026-12-06T12:00:00.000Z'),
                                deleted_at: null,
                                submitted_at: new Date('2026-12-06T11:00:00.000Z'),
                            }],
                        };
                    }
                    if (/LEFT JOIN public\.event_periods/i.test(sql)) {
                        assert.equal(committed, false);
                        return {
                            rows: [{
                                id: FEEDBACK_ID,
                                version: 2,
                                customer_name: 'Sari',
                                rating: 5,
                                review: 'Enak sekali',
                                source_text: 'Instagram',
                                publication_status: 'PUBLISHED',
                                moderated_by: ACTOR_ID,
                                moderated_by_name: 'Admin 1',
                                moderated_at: new Date('2026-12-06T12:00:00.000Z'),
                                deleted_at: null,
                                submitted_at: new Date('2026-12-06T11:00:00.000Z'),
                            }],
                        };
                    }
                    return { rows: [] };
                },
                release: () => {},
            };
        }

        let dbQueryCalled = false;
        const serviceNoOp = createFeedbackService({
            db: {
                connect: async () => makeClient('PUBLISHED'),
                query: async () => {
                    dbQueryCalled = true;
                    return { rows: [] };
                },
            },
            auditService: { recordAuditLog: async () => {} },
        });
        await assert.rejects(
            () =>
                serviceNoOp.moderateFeedback({
                    actorId: ACTOR_ID,
                    actorSessionId: SESSION_ID,
                    feedbackId: FEEDBACK_ID,
                    data: { version: 1, publication_status: 'PENDING' },
                }),
            { statusCode: 400 }
        );
        await assert.rejects(
            () =>
                serviceNoOp.moderateFeedback({
                    actorId: ACTOR_ID,
                    actorSessionId: SESSION_ID,
                    feedbackId: FEEDBACK_ID,
                    data: { version: 0, publication_status: 'PUBLISHED' },
                }),
            { statusCode: 400 }
        );
        await assert.rejects(
            () =>
                serviceNoOp.softDeleteFeedback({
                    actorId: ACTOR_ID,
                    actorSessionId: SESSION_ID,
                    feedbackId: FEEDBACK_ID,
                    expectedVersion: '1',
                }),
            { statusCode: 400 }
        );
        await assert.rejects(
            () =>
                serviceNoOp.moderateFeedback({
                    actorId: ACTOR_ID,
                    actorSessionId: SESSION_ID,
                    feedbackId: FEEDBACK_ID,
                    data: { version: 1, publication_status: 'PUBLISHED' },
                }),
            { statusCode: 400 }
        );

        const okClient = makeClient('PENDING');
        const serviceOk = createFeedbackService({
            db: {
                connect: async () => okClient,
                query: async () => {
                    dbQueryCalled = true;
                    return { rows: [] };
                },
            },
            auditService: {
                recordAuditLog: async (_client, entry) => {
                    auditLogs.push(entry);
                },
            },
        });
        const updated = await serviceOk.moderateFeedback({
            actorId: ACTOR_ID,
            actorSessionId: SESSION_ID,
            feedbackId: FEEDBACK_ID,
            data: { version: 1, publication_status: 'PUBLISHED' },
        });
        assert.equal(dbQueryCalled, false);
        assert.equal(okClient.committed, true);
        assert.equal(updated.publication_status, 'PUBLISHED');
        assert.equal(updated.moderated_by_name, 'Admin 1');
        assert.equal(updated.version, 2);
        assert.equal(auditLogs.length, 1);
        assert.equal(auditLogs[0].afterData.customer_name, undefined);
        assert.equal(auditLogs[0].afterData.review, undefined);
        assert.equal(auditLogs[0].afterData.publication_status, 'PUBLISHED');
    });

    it('createFeedbackLink menolak event dengan is_active = false (400)', async () => {
        const actorCheck = createActorVerifyQuery('SUPERADMIN');
        const client = {
            query: async (sql) => {
                const actorRes = actorCheck(sql);
                if (actorRes) return actorRes;
                if (/SELECT event_id FROM public\.event_periods/i.test(sql)) {
                    return { rows: [{ event_id: EVENT_ID }] };
                }
                if (/FROM public\.events/i.test(sql)) {
                    return { rows: [{ id: EVENT_ID, name: 'Event Nonaktif', is_active: false }] };
                }
                return { rows: [] };
            },
            release: () => {},
        };

        const service = createFeedbackService({
            db: { pool: { connect: async () => client }, query: async () => ({ rows: [] }) },
            auditService: { recordAuditLog: async () => {} },
        });

        await assert.rejects(
            () =>
                service.createFeedbackLink({
                    actorId: ACTOR_ID,
                    actorSessionId: SESSION_ID,
                    data: { period_id: PERIOD_ID },
                }),
            { statusCode: 400 }
        );
    });

    it('defaultCheckPeriodExternalDependencies memblokir pengecilan periode bila ada public.feedbacks di luar rentang', async () => {
        const res = await defaultCheckPeriodExternalDependencies(
            {
                query: async (sql) => {
                    if (/to_regclass/.test(sql)) {
                        return {
                            rows: [{
                                has_daily_stocks: false,
                                has_deliveries: false,
                                has_delivery_items: false,
                                has_sales: false,
                                has_feedbacks: true,
                            }],
                        };
                    }
                    if (/FROM public\.feedbacks/.test(sql)) {
                        return { rows: [{ has_out_of_range: true }] };
                    }
                    return { rows: [{ has_out_of_range: false }] };
                },
            },
            {
                periodId: PERIOD_ID,
                startsAt: new Date('2026-12-02T00:00:00.000Z'),
                endsAt: new Date('2026-12-03T00:00:00.000Z'),
            }
        );

        assert.equal(res.ok, false);
        assert.match(res.reason, /feedback QR event/i);
    });

    it('filterPublicWebsiteSettingValue menyembunyikan draft hero_slides & mengurutkan sort_order tanpa mutasi input', () => {
        const rawSlides = [
            { id: 's-legacy-first', image_url: 'https://cdn.example.com/3.webp', alt: 'Legacy tanpa flag' },
            { id: 's-late', image_url: 'https://cdn.example.com/2.webp', alt: 'Kedua', sort_order: 2, is_published: true },
            { id: 's-draft', image_url: 'https://cdn.example.com/draft.webp', alt: 'Draft', sort_order: 1, is_published: false },
            { id: 's-first', image_url: 'https://cdn.example.com/1.webp', alt: 'Pertama', sort_order: 1, is_published: true },
            { id: 's-legacy-second', image_url: 'https://cdn.example.com/4.webp', alt: 'Legacy kedua' },
        ];
        const rawValue = { slides: rawSlides };

        const filtered = filterPublicWebsiteSettingValue('hero_slides', rawValue);
        assert.deepEqual(
            filtered.slides.map((s) => s.id),
            ['s-first', 's-late', 's-legacy-first', 's-legacy-second']
        );
        assert.equal(rawValue.slides.length, 5);

        const formatted = formatPublicWebsiteSettingRow({
            key: 'hero_slides',
            value: rawValue,
            updated_at: '2026-12-14T00:00:00.000Z',
        });
        assert.deepEqual(
            formatted.value.slides.map((s) => s.id),
            ['s-first', 's-late', 's-legacy-first', 's-legacy-second']
        );
    });
});
