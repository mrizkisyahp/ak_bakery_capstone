const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
    MAX_IMAGE_BYTES,
    detectImageMimeFromMagicBytes,
    validateUploadedImageFile,
} = require('../../src/utils/image.util');

const VALID_JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const VALID_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
const VALID_WEBP = Buffer.from('RIFF\x00\x00\x00\x00WEBP', 'latin1');

describe('image.util', () => {
    it('mendeteksi dan memvalidasi magic bytes JPEG, PNG, dan WebP yang sesuai dengan MIME', () => {
        assert.equal(detectImageMimeFromMagicBytes(VALID_JPEG), 'image/jpeg');
        assert.equal(detectImageMimeFromMagicBytes(VALID_PNG), 'image/png');
        assert.equal(detectImageMimeFromMagicBytes(VALID_WEBP), 'image/webp');

        const okPng = validateUploadedImageFile({ mimetype: 'image/png', buffer: VALID_PNG });
        assert.equal(okPng.mimeType, 'image/png');
        assert.equal(okPng.size, VALID_PNG.length);
    });

    it('menolak file kosong, >5MB (413), SVG/GIF, dan spoofing MIME vs magic bytes (400)', () => {
        assert.equal(MAX_IMAGE_BYTES, 5 * 1024 * 1024);

        const webp3Mb = Buffer.concat([VALID_WEBP, Buffer.alloc(3 * 1024 * 1024)]);
        const okWebp = validateUploadedImageFile({ mimetype: 'image/webp', buffer: webp3Mb });
        assert.equal(okWebp.mimeType, 'image/webp');
        assert.equal(okWebp.size, webp3Mb.length);

        assert.throws(
            () => validateUploadedImageFile(null),
            (err) => err.statusCode === 400
        );

        assert.throws(
            () => validateUploadedImageFile({ mimetype: 'image/png', buffer: Buffer.alloc(0) }),
            (err) => err.statusCode === 400
        );

        const oversized = Buffer.concat([VALID_PNG, Buffer.alloc(MAX_IMAGE_BYTES + 1)]);
        assert.throws(
            () => validateUploadedImageFile({ mimetype: 'image/png', buffer: oversized }),
            (err) => err.statusCode === 413 && /5 MB/.test(err.message)
        );

        const svgBuf = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
        assert.throws(
            () => validateUploadedImageFile({ mimetype: 'image/svg+xml', buffer: svgBuf }),
            (err) => err.statusCode === 400
        );

        const gifBuf = Buffer.from('GIF89a......');
        assert.throws(
            () => validateUploadedImageFile({ mimetype: 'image/gif', buffer: gifBuf }),
            (err) => err.statusCode === 400
        );

        // Spoof PNG bytes declared as JPEG
        assert.throws(
            () => validateUploadedImageFile({ mimetype: 'image/jpeg', buffer: VALID_PNG }),
            (err) => err.statusCode === 400
        );
    });
});
