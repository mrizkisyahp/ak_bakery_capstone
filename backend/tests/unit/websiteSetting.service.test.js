const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const {
    deriveWebsiteSettingAuditEntityId,
    deepCanonicalEqual,
    createWebsiteSettingService,
} = require('../../src/services/websiteSetting.service');
const { UUID_REGEX } = require('../../src/utils/query.util');

const ACTOR_ID = '11111111-1111-4111-8111-111111111111';
const SESSION_ID = '22222222-2222-4222-8222-222222222222';

function createActorVerifyQuery(role = 'ADMIN') {
    return (sql) => {
        if (/FROM public\.users\s+WHERE id = \$1/i.test(sql)) {
            return { rows: [{ id: ACTOR_ID, role, is_active: true, username: 'admin1', full_name: 'Admin AK' }] };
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

describe('Slice 18 Unit: websiteSetting.service', () => {
    it('deriveWebsiteSettingAuditEntityId deterministik per key dan berformat UUID valid', () => {
        const idA1 = deriveWebsiteSettingAuditEntityId('brand_profile');
        const idA2 = deriveWebsiteSettingAuditEntityId('brand_profile');
        const idB = deriveWebsiteSettingAuditEntityId('whatsapp_order');

        assert.equal(idA1, idA2);
        assert.notEqual(idA1, idB);
        assert.match(idA1, UUID_REGEX);
        assert.match(idB, UUID_REGEX);
    });

    it('deepCanonicalEqual membandingkan objek tanpa bergantung urutan key', () => {
        assert.equal(
            deepCanonicalEqual({ a: 1, b: { c: 2, d: 3 } }, { b: { d: 3, c: 2 }, a: 1 }),
            true
        );
        assert.equal(
            deepCanonicalEqual({ a: 1, b: [1, 2] }, { a: 1, b: [2, 1] }),
            false
        );
    });

    it('upsertSetting menangani create, race 23505 (409), stale version (409), no-op (400), dan audit entity_id UUID', async () => {
        const auditLogs = [];
        const actorCheck = createActorVerifyQuery('ADMIN');

        const createClient = {
            query: async (sql, params) => {
                const actorRes = actorCheck(sql);
                if (actorRes) return actorRes;
                if (/FROM public\.website_settings ws/i.test(sql)) {
                    return { rows: [] };
                }
                if (/INSERT INTO public\.website_settings/i.test(sql)) {
                    return {
                        rows: [{
                            key: params[0],
                            value: JSON.parse(params[1]),
                            version: 1,
                            updated_by: params[2],
                            updated_at: new Date('2026-12-06T12:00:00.000Z'),
                        }],
                    };
                }
                return { rows: [] };
            },
            release: () => {},
        };

        const createService = createWebsiteSettingService({
            db: { connect: async () => createClient, query: async () => ({ rows: [] }) },
            auditService: {
                recordAuditLog: async (_client, entry) => {
                    auditLogs.push(entry);
                },
            },
        });

        await assert.rejects(
            () =>
                createService.upsertSetting({
                    actorId: ACTOR_ID,
                    actorSessionId: SESSION_ID,
                    rawKey: 'unknown_key',
                    body: { value: {} },
                }),
            { statusCode: 400 }
        );

        await assert.rejects(
            () =>
                createService.upsertSetting({
                    actorId: ACTOR_ID,
                    actorSessionId: SESSION_ID,
                    rawKey: 'social_links',
                    body: { version: 1, value: { instagram_url: null } },
                }),
            { statusCode: 409 }
        );

        const created = await createService.upsertSetting({
            actorId: ACTOR_ID,
            actorSessionId: SESSION_ID,
            rawKey: 'social_links',
            body: {
                value: {
                    instagram_url: 'https://instagram.com/akbakery',
                },
            },
        });
        assert.equal(created.created, true);
        assert.equal(created.setting.version, 1);
        assert.equal(created.setting.updated_by_name, 'Admin AK');
        assert.equal(auditLogs.length, 1);
        assert.equal(auditLogs[0].action, 'WEBSITE_SETTING_CREATED');
        assert.equal(
            auditLogs[0].entityId,
            deriveWebsiteSettingAuditEntityId('social_links')
        );

        const raceClient = {
            query: async (sql) => {
                const actorRes = actorCheck(sql);
                if (actorRes) return actorRes;
                if (/FROM public\.website_settings ws/i.test(sql)) {
                    return { rows: [] };
                }
                if (/INSERT INTO public\.website_settings/i.test(sql)) {
                    const err = new Error('duplicate pk');
                    err.code = '23505';
                    throw err;
                }
                return { rows: [] };
            },
            release: () => {},
        };
        const raceService = createWebsiteSettingService({
            db: { connect: async () => raceClient, query: async () => ({ rows: [] }) },
            auditService: { recordAuditLog: async () => {} },
        });
        await assert.rejects(
            () =>
                raceService.upsertSetting({
                    actorId: ACTOR_ID,
                    actorSessionId: SESSION_ID,
                    rawKey: 'social_links',
                    body: { value: { instagram_url: 'https://instagram.com/akbakery' } },
                }),
            { statusCode: 409 }
        );

        const updateClient = {
            query: async (sql, params) => {
                const actorRes = actorCheck(sql);
                if (actorRes) return actorRes;
                if (/FROM public\.website_settings ws/i.test(sql)) {
                    return {
                        rows: [{
                            key: 'social_links',
                            value: {
                                instagram_url: 'https://instagram.com/akbakery',
                                tiktok_url: null,
                                facebook_url: null,
                            },
                            version: 2,
                            updated_by: ACTOR_ID,
                            updated_at: new Date('2026-12-06T12:00:00.000Z'),
                        }],
                    };
                }
                if (/UPDATE public\.website_settings/i.test(sql)) {
                    return {
                        rows: [{
                            key: params[0],
                            value: JSON.parse(params[1]),
                            version: 3,
                            updated_by: params[2],
                            updated_at: new Date('2026-12-06T12:05:00.000Z'),
                        }],
                    };
                }
                return { rows: [] };
            },
            release: () => {},
        };
        const updateService = createWebsiteSettingService({
            db: { connect: async () => updateClient, query: async () => ({ rows: [] }) },
            auditService: { recordAuditLog: async () => {} },
        });

        await assert.rejects(
            () =>
                updateService.upsertSetting({
                    actorId: ACTOR_ID,
                    actorSessionId: SESSION_ID,
                    rawKey: 'social_links',
                    body: { version: 1, value: { tiktok_url: 'https://tiktok.com/@ak' } },
                }),
            { statusCode: 409 }
        );

        await assert.rejects(
            () =>
                updateService.upsertSetting({
                    actorId: ACTOR_ID,
                    actorSessionId: SESSION_ID,
                    rawKey: 'social_links',
                    body: { version: 2, value: { instagram_url: 'https://instagram.com/akbakery' } },
                }),
            { statusCode: 400 }
        );

        const updated = await updateService.upsertSetting({
            actorId: ACTOR_ID,
            actorSessionId: SESSION_ID,
            rawKey: 'social_links',
            body: {
                version: 2,
                value: {
                    instagram_url: 'https://instagram.com/akbakery',
                    tiktok_url: 'https://tiktok.com/@akbakery',
                },
            },
        });
        assert.equal(updated.created, false);
        assert.equal(updated.setting.version, 3);
        assert.equal(updated.setting.updated_by_name, 'Admin AK');
    });
});
