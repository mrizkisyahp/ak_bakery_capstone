const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
    createSalesChannelService,
    defaultCheckChannelReferencedInFinance,
} = require('../../src/services/salesChannel.service');

const OWNER_ID = '00000000-0000-4000-8000-000000000001';
const SESSION_ID = '00000000-0000-4000-8000-000000000002';
const CHANNEL_ID = '00000000-0000-4000-8000-000000000020';

function createMockTxPool({
    actorRow = { id: OWNER_ID, role: 'SUPERADMIN', is_active: true },
    handlers,
    queryHandler = async () => ({ rows: [] }),
}) {
    const released = [];
    const client = {
        query: async (sql, params) => {
            if (/^BEGIN|^COMMIT|^ROLLBACK/.test(sql)) return { rows: [] };
            if (/FROM public\.users/.test(sql)) {
                return { rows: actorRow ? [actorRow] : [] };
            }
            if (/FROM public\.user_sessions/.test(sql) && /FOR SHARE/.test(sql)) {
                return { rows: [{ id: SESSION_ID, revoked_at: null }] };
            }
            if (/is_unexpired/.test(sql)) {
                return { rows: [{ is_unexpired: true }] };
            }
            return handlers(sql, params);
        },
        release: (err) => released.push(err || null),
    };

    return {
        released,
        db: {
            query: queryHandler,
            pool: { connect: async () => client },
        },
    };
}

describe('salesChannel.service', () => {
    it('createSalesChannel men-trim name, mencatat audit log, dan memetakan 23505 ke 409', async () => {
        const auditCalls = [];
        let capturedParams;
        const { db, released } = createMockTxPool({
            handlers: async (sql, params) => {
                if (/INSERT INTO public\.sales_channels/.test(sql)) {
                    capturedParams = params;
                    return {
                        rows: [{
                            id: CHANNEL_ID,
                            name: params[0],
                            channel_kind: params[1],
                            is_active: params[2],
                            version: '1',
                            created_at: new Date(),
                            updated_at: new Date(),
                        }],
                    };
                }
                return { rows: [] };
            },
        });

        const service = createSalesChannelService({
            db,
            auditService: {
                recordAuditLog: async (_client, entry) => {
                    auditCalls.push(entry);
                },
            },
        });

        const created = await service.createSalesChannel({
            actorId: OWNER_ID,
            actorSessionId: SESSION_ID,
            data: { name: '  Booth Event Utama  ', channel_kind: 'EVENT' },
        });
        assert.equal(capturedParams[0], 'Booth Event Utama');
        assert.equal(created.channel_kind, 'EVENT');
        assert.equal(created.version, 1);
        assert.equal(auditCalls.length, 1);
        assert.equal(auditCalls[0].action, 'SALES_CHANNEL_CREATED');
        assert.equal(auditCalls[0].entityType, 'SALES_CHANNEL');
        assert.equal(released.length, 1);
        assert.equal(released[0], null);

        const dupMock = createMockTxPool({
            handlers: async () => {
                const err = new Error('dup');
                err.code = '23505';
                err.constraint = 'uq_sales_channels_name_ci';
                throw err;
            },
        });
        const dupService = createSalesChannelService({
            db: dupMock.db,
            auditService: { recordAuditLog: async () => {} },
        });

        await assert.rejects(
            () =>
                dupService.createSalesChannel({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    data: { name: 'booth event utama', channel_kind: 'EVENT' },
                }),
            (err) => err.statusCode === 409
        );
    });

    it('updateSalesChannel menolak version conflict (409), mengizinkan ubah channel_kind jika belum dipakai, dan menolak 409 jika sudah direferensikan', async () => {
        const currentRow = {
            id: CHANNEL_ID,
            name: 'WhatsApp',
            channel_kind: 'ONLINE',
            is_active: true,
            version: '2',
            created_at: new Date(),
            updated_at: new Date(),
        };

        const staleMock = createMockTxPool({
            handlers: async () => ({ rows: [currentRow] }),
        });
        const staleService = createSalesChannelService({
            db: staleMock.db,
            auditService: { recordAuditLog: async () => {} },
        });
        await assert.rejects(
            () =>
                staleService.updateSalesChannel({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    channelId: CHANNEL_ID,
                    data: { name: 'WA Resmi', version: 1 },
                }),
            (err) => err.statusCode === 409
        );

        const unrefMock = createMockTxPool({
            handlers: async (sql, params) => {
                if (/FOR UPDATE/.test(sql)) return { rows: [currentRow] };
                if (/UPDATE public\.sales_channels/.test(sql)) {
                    return {
                        rows: [{
                            ...currentRow,
                            name: params[0],
                            channel_kind: params[1],
                            is_active: params[2],
                            version: '3',
                        }],
                    };
                }
                return { rows: [] };
            },
        });
        const unrefService = createSalesChannelService({
            db: unrefMock.db,
            auditService: { recordAuditLog: async () => {} },
            checkChannelReferencedInFinance: async () => false,
        });
        const updatedUnref = await unrefService.updateSalesChannel({
            actorId: OWNER_ID,
            actorSessionId: SESSION_ID,
            channelId: CHANNEL_ID,
            data: { channel_kind: 'DIRECT', version: 2 },
        });
        assert.equal(updatedUnref.channel_kind, 'DIRECT');
        assert.equal(updatedUnref.version, 3);

        const refAudit = [];
        const refMock = createMockTxPool({
            handlers: async (sql, params) => {
                if (/FOR UPDATE/.test(sql)) return { rows: [currentRow] };
                if (/UPDATE public\.sales_channels/.test(sql)) {
                    return {
                        rows: [{
                            ...currentRow,
                            name: params[0],
                            channel_kind: params[1],
                            is_active: params[2],
                            version: '3',
                        }],
                    };
                }
                return { rows: [] };
            },
        });
        const refService = createSalesChannelService({
            db: refMock.db,
            auditService: { recordAuditLog: async (_c, e) => refAudit.push(e) },
            checkChannelReferencedInFinance: async () => true,
        });

        await assert.rejects(
            () =>
                refService.updateSalesChannel({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    channelId: CHANNEL_ID,
                    data: { channel_kind: 'DIRECT', version: 2 },
                }),
            (err) => err.statusCode === 409
        );

        const renamed = await refService.updateSalesChannel({
            actorId: OWNER_ID,
            actorSessionId: SESSION_ID,
            channelId: CHANNEL_ID,
            data: {
                name: 'WhatsApp Official',
                channel_kind: 'ONLINE',
                is_active: false,
                version: 2,
            },
        });
        assert.equal(renamed.name, 'WhatsApp Official');
        assert.equal(renamed.is_active, false);
        assert.equal(refAudit.length, 1);
        assert.equal(refAudit[0].action, 'SALES_CHANNEL_UPDATED');
    });

    it('defaultCheckChannelReferencedInFinance memeriksa to_regclass dan public.sales dengan tepat', async () => {
        const queriesNoTable = [];
        const noTableRes = await defaultCheckChannelReferencedInFinance(
            {
                query: async (sql, params) => {
                    queriesNoTable.push({ sql, params });
                    return { rows: [{ has_sales: false }] };
                },
            },
            CHANNEL_ID
        );
        assert.equal(noTableRes, false);
        assert.equal(queriesNoTable.length, 1);

        const queriesWithTable = [];
        const refRes = await defaultCheckChannelReferencedInFinance(
            {
                query: async (sql, params) => {
                    queriesWithTable.push({ sql, params });
                    if (/to_regclass/.test(sql)) {
                        return { rows: [{ has_sales: true }] };
                    }
                    return { rows: [{ is_referenced: true }] };
                },
            },
            CHANNEL_ID
        );
        assert.equal(refRes, true);
        assert.equal(queriesWithTable.length, 2);
        assert.match(queriesWithTable[1].sql, /FROM public\.sales/);
        assert.deepEqual(queriesWithTable[1].params, [CHANNEL_ID]);
    });

    it('listSalesChannels & getSalesChannelById memvalidasi parameter query dan UUID', async () => {
        const { db } = createMockTxPool({
            handlers: async () => ({ rows: [] }),
            queryHandler: async (sql) => {
                if (/count\(\*\)::int/.test(sql)) {
                    return { rows: [{ total: 1 }] };
                }
                return {
                    rows: [{
                        id: CHANNEL_ID,
                        name: 'Toko Utama',
                        channel_kind: 'DIRECT',
                        is_active: true,
                        version: '1',
                        created_at: new Date(),
                        updated_at: new Date(),
                    }],
                };
            },
        });
        const service = createSalesChannelService({ db });

        const list = await service.listSalesChannels({
            channelKind: 'DIRECT',
            isActive: true,
            search: 'Toko',
            sortBy: 'channel_kind',
            sortOrder: 'DESC',
        });
        assert.equal(list.sales_channels.length, 1);
        assert.equal(list.pagination.total, 1);

        await assert.rejects(
            () => service.getSalesChannelById('bukan-uuid'),
            (err) => err.statusCode === 400
        );
    });
});