const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createMediaService } = require('../../src/services/media.service');

const ADMIN_ID = '00000000-0000-4000-8000-000000000002';
const SESSION_ID = '00000000-0000-4000-8000-000000000003';
const PROD_ID = '00000000-0000-4000-8000-000000000010';
const IMG_1 = '00000000-0000-4000-8000-000000000101';
const IMG_2 = '00000000-0000-4000-8000-000000000102';
const PNG_BUF = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);

describe('media.service', () => {
    it('uploadImage memaksa gambar pertama menjadi primary, membersihkan upload jika TX gagal, dan delete primary mempromosikan posisi terkecil', async () => {
        const deletedFromStorage = [];
        const mediaStorage = {
            uploadImage: async () => ({
                secure_url: 'https://cdn.example/img1.png',
                public_id: 'ak-bakery/products/img1',
            }),
            deleteImage: async (publicId) => {
                deletedFromStorage.push(publicId);
                return { deleted: true };
            },
        };

        let existingCount = 0;
        let failAudit = false;
        let promotedId = null;

        const client = {
            query: async (sql, params) => {
                if (/^BEGIN|^COMMIT|^ROLLBACK/.test(sql)) return { rows: [] };
                if (/FROM public\.users/.test(sql)) return { rows: [{ id: ADMIN_ID, role: 'ADMIN', is_active: true }] };
                if (/FROM public\.user_sessions/.test(sql) && /FOR SHARE/.test(sql)) return { rows: [{ id: SESSION_ID, revoked_at: null }] };
                if (/is_unexpired/.test(sql)) return { rows: [{ is_unexpired: true }] };
                if (/FROM public\.products/.test(sql)) return { rows: [{ id: PROD_ID }] };
                if (/count\(\)::int AS total/.test(sql)) return { rows: [{ total: existingCount, max_pos: -1 }] };
                if (/INSERT INTO public\.product_images/.test(sql)) {
                    return {
                        rows: [{
                            id: IMG_1,
                            product_id: PROD_ID,
                            url: params[1],
                            public_id: params[2],
                            position: params[3],
                            is_primary: params[4],
                            created_at: new Date(),
                        }],
                    };
                }
                if (/DELETE FROM public\.product_images/.test(sql)) {
                    return {
                        rows: [{
                            id: IMG_1,
                            product_id: PROD_ID,
                            url: 'https://cdn.example/img1.png',
                            public_id: 'ak-bakery/products/img1',
                            position: 0,
                            is_primary: true,
                            created_at: new Date(),
                        }],
                    };
                }
                if (/ORDER BY position ASC, id ASC/.test(sql)) {
                    return { rows: [{ id: IMG_2 }] };
                }
                if (/UPDATE public\.product_images/.test(sql)) {
                    promotedId = params[0];
                    return { rows: [] };
                }
                return { rows: [] };
            },
            release: () => {},
        };

        const service = createMediaService({
            db: { query: async () => ({ rows: [] }), pool: { connect: async () => client } },
            auditService: {
                recordAuditLog: async () => {
                    if (failAudit) throw new Error('Audit failed');
                },
            },
            mediaStorage,
        });

        const firstImg = await service.uploadImage({
            actorId: ADMIN_ID,
            actorSessionId: SESSION_ID,
            parentType: 'PRODUCT',
            parentId: PROD_ID,
            file: { mimetype: 'image/png', buffer: PNG_BUF },
            options: { is_primary: false },
        });
        assert.equal(firstImg.is_primary, true);
        assert.equal(firstImg.position, 0);
        assert.equal('public_id' in firstImg, false);

        // Fail audit -> orphan upload in storage must be cleaned up
        failAudit = true;
        await assert.rejects(() =>
            service.uploadImage({
                actorId: ADMIN_ID,
                actorSessionId: SESSION_ID,
                parentType: 'PRODUCT',
                parentId: PROD_ID,
                file: { mimetype: 'image/png', buffer: PNG_BUF },
            })
        );
        assert.deepEqual(deletedFromStorage, ['ak-bakery/products/img1']);

        failAudit = false;
        const delResult = await service.deleteImage({
            actorId: ADMIN_ID,
            actorSessionId: SESSION_ID,
            parentType: 'PRODUCT',
            parentId: PROD_ID,
            imageId: IMG_1,
        });
        assert.equal(delResult.promoted_primary_image_id, IMG_2);
        assert.equal(promotedId, IMG_2);
    });

    it('listImages menolak SPG (403) dan updateImage menolak langsung is_primary=false pada primary (400)', async () => {
        const client = {
            query: async (sql) => {
                if (/^BEGIN|^COMMIT|^ROLLBACK/.test(sql)) return { rows: [] };
                if (/FROM public\.users/.test(sql)) return { rows: [{ id: ADMIN_ID, role: 'ADMIN', is_active: true }] };
                if (/FROM public\.user_sessions/.test(sql) && /FOR SHARE/.test(sql)) return { rows: [{ id: SESSION_ID, revoked_at: null }] };
                if (/is_unexpired/.test(sql)) return { rows: [{ is_unexpired: true }] };
                if (/FROM public\.products/.test(sql)) return { rows: [{ id: PROD_ID }] };
                if (/FROM public\.product_images/.test(sql)) {
                    return { rows: [{ id: IMG_1, product_id: PROD_ID, position: 0, is_primary: true }] };
                }
                return { rows: [] };
            },
            release: () => {},
        };

        const service = createMediaService({
            db: { query: async () => ({ rows: [] }), pool: { connect: async () => client } },
            auditService: { recordAuditLog: async () => {} },
            mediaStorage: { uploadImage: async () => {}, deleteImage: async () => {} },
        });

        await assert.rejects(
            () => service.listImages({ actorRole: 'SPG', parentType: 'PRODUCT', parentId: PROD_ID }),
            (err) => err.statusCode === 403
        );

        await assert.rejects(
            () =>
                service.updateImage({
                    actorId: ADMIN_ID,
                    actorSessionId: SESSION_ID,
                    parentType: 'PRODUCT',
                    parentId: PROD_ID,
                    imageId: IMG_1,
                    data: { is_primary: false },
                }),
            (err) => err.statusCode === 400
        );
    });
});
