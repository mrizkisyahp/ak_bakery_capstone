const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const {
    buildCloudinarySignature,
    createMediaStorageService,
} = require('../../src/services/mediaStorage.service');

describe('mediaStorage.service', () => {
    it('buildCloudinarySignature menghasilkan SHA-1 deterministik terurut dan mengecualikan file/api_key', () => {
        const sig = buildCloudinarySignature(
            { timestamp: 1700000000, folder: 'ak-bakery/products', file: 'ignored', api_key: 'ignored' },
            'secret123'
        );
        const expected = createHash('sha1')
            .update('folder=ak-bakery/products&timestamp=1700000000secret123', 'utf8')
            .digest('hex');
        assert.equal(sig, expected);
    });

    it('mode cloudinary memanggil API upload/destroy dengan signed params dan tidak membocorkan secret saat error', async () => {
        const calls = [];
        const storage = createMediaStorageService({
            provider: 'cloudinary',
            cloudName: 'demo-cloud',
            apiKey: 'pub-key-1',
            apiSecret: 'super-secret-xyz',
            folder: 'ak-bakery',
            fetchImpl: async (url, init) => {
                calls.push({ url, init });
                if (url.endsWith('/image/upload')) {
                    return {
                        ok: true,
                        json: async () => ({
                            secure_url: 'https://res.cloudinary.com/demo-cloud/image/upload/v1/ak-bakery/products/img1.png',
                            public_id: 'ak-bakery/products/img1',
                        }),
                    };
                }
                return {
                    ok: true,
                    json: async () => ({ result: 'ok' }),
                };
            },
        });

        const uploaded = await storage.uploadImage({
            buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
            mimeType: 'image/png',
            folderPrefix: 'products',
        });
        assert.equal(uploaded.public_id, 'ak-bakery/products/img1');
        assert.match(calls[0].url, /\/v1_1\/demo-cloud\/image\/upload$/);

        const deleted = await storage.deleteImage(uploaded.public_id);
        assert.equal(deleted.deleted, true);

        const failingStorage = createMediaStorageService({
            provider: 'cloudinary',
            cloudName: 'demo-cloud',
            apiKey: 'pub-key-1',
            apiSecret: 'super-secret-xyz',
            fetchImpl: async () => {
                throw new Error('upstream failed with super-secret-xyz');
            },
        });

        await assert.rejects(
            () => failingStorage.uploadImage({ buffer: Buffer.from([1]), mimeType: 'image/png' }),
            (err) => err.statusCode === 502 && !err.message.includes('super-secret-xyz')
        );
    });

    it('mode memory menyimpan metadata upload/delete secara lokal saat tanpa env Cloudinary', async () => {
        const storage = createMediaStorageService({ provider: 'memory', folder: 'ak-test' });
        const uploaded = await storage.uploadImage({
            buffer: Buffer.from([1, 2, 3]),
            mimeType: 'image/webp',
            folderPrefix: 'snackboxes',
        });
        assert.match(uploaded.public_id, /^ak-test\/snackboxes\//);
        assert.equal((await storage.deleteImage(uploaded.public_id)).deleted, true);
        assert.equal((await storage.deleteImage(uploaded.public_id)).deleted, false);
    });
});
