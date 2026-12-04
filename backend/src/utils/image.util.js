const AppError = require('./appError');

const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function detectImageMimeFromMagicBytes(buffer) {
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
        return null;
    }

    if (
        buffer.length >= 3 &&
        buffer[0] === 0xff &&
        buffer[1] === 0xd8 &&
        buffer[2] === 0xff
    ) {
        return 'image/jpeg';
    }

    if (
        buffer.length >= PNG_SIGNATURE.length &&
        PNG_SIGNATURE.every((byte, idx) => buffer[idx] === byte)
    ) {
        return 'image/png';
    }

    if (
        buffer.length >= 12 &&
        buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    ) {
        return 'image/webp';
    }

    return null;
}

function validateUploadedImageFile(file) {
    if (!file || !Buffer.isBuffer(file.buffer)) {
        throw new AppError('File gambar wajib diunggah pada field image.', 400);
    }

    if (file.buffer.length === 0) {
        throw new AppError('File gambar tidak boleh kosong.', 400);
    }

    if (file.buffer.length > MAX_IMAGE_BYTES) {
        throw new AppError('Ukuran file gambar maksimal 2 MB.', 413);
    }

    const declaredMime =
        typeof file.mimetype === 'string' ? file.mimetype.trim().toLowerCase() : '';
    if (!ALLOWED_IMAGE_MIMES.has(declaredMime)) {
        throw new AppError('Format file gambar harus JPEG, PNG, atau WebP.', 400);
    }

    const detectedMime = detectImageMimeFromMagicBytes(file.buffer);
    if (!detectedMime) {
        throw new AppError('Isi file bukan gambar JPEG, PNG, atau WebP yang valid.', 400);
    }

    if (detectedMime !== declaredMime) {
        throw new AppError('Tipe MIME file tidak sesuai dengan isi gambar.', 400);
    }

    return {
        buffer: file.buffer,
        mimeType: detectedMime,
        size: file.buffer.length,
    };
}

module.exports = {
    MAX_IMAGE_BYTES,
    ALLOWED_IMAGE_MIMES,
    detectImageMimeFromMagicBytes,
    validateUploadedImageFile,
};
