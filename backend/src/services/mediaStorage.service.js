const { createHash, randomUUID } = require('node:crypto');
const AppError = require('../utils/appError');
const {
    isTimeoutError,
    readBoundedResponseBody,
    assertValidHttpsUrl,
} = require('../utils/httpClient.util');

const SIGNATURE_EXCLUDED_KEYS = new Set(['file', 'api_key', 'resource_type', 'signature']);
const MAX_CLOUDINARY_RESPONSE_BYTES = 512 * 1024;
const ALLOWED_MEDIA_HTTPS_HOSTS = ['res.cloudinary.com'];

const MIME_EXTENSIONS = Object.freeze({
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
});

function buildCloudinarySignature(params, apiSecret) {
    if (typeof apiSecret !== 'string' || apiSecret.length === 0) {
        throw new Error('CLOUDINARY_API_SECRET wajib tersedia untuk menandatangani request.');
    }

    const sortedPairs = Object.keys(params || {})
        .filter((key) => {
            if (SIGNATURE_EXCLUDED_KEYS.has(key)) return false;
            const value = params[key];
            return value !== undefined && value !== null && String(value) !== '';
        })
        .sort()
        .map((key) => `${key}=${params[key]}`);

    const baseString = `${sortedPairs.join('&')}${apiSecret}`;
    return createHash('sha1').update(baseString, 'utf8').digest('hex');
}

function sanitizeStorageError(error) {
    if (error instanceof AppError) {
        return error;
    }
    if (isTimeoutError(error)) {
        return new AppError('Waktu koneksi ke layanan penyimpanan media habis.', 504);
    }
    return new AppError('Layanan penyimpanan media sedang tidak dapat dijangkau.', 502);
}

function createMediaStorageService({
    provider = process.env.MEDIA_PROVIDER,
    cloudName = process.env.CLOUDINARY_CLOUD_NAME,
    apiKey = process.env.CLOUDINARY_API_KEY,
    apiSecret = process.env.CLOUDINARY_API_SECRET,
    folder = process.env.CLOUDINARY_FOLDER || 'ak-bakery',
    fetchImpl = global.fetch,
} = {}) {
    const hasCloudinaryCreds = Boolean(cloudName && apiKey && apiSecret);
    const resolvedProvider =
        provider === 'cloudinary' || (provider !== 'memory' && hasCloudinaryCreds)
            ? 'cloudinary'
            : 'memory';

    if (resolvedProvider === 'cloudinary' && !hasCloudinaryCreds) {
        throw new Error(
            'Konfigurasi Cloudinary (CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET) wajib diisi.'
        );
    }

    const memoryStore = new Map();

    async function uploadImage({ buffer, mimeType, folderPrefix } = {}) {
        const ext = MIME_EXTENSIONS[mimeType] || 'bin';
        const targetFolder = folderPrefix ? `${folder}/${folderPrefix}` : folder;

        if (resolvedProvider === 'memory') {
            const publicId = `${targetFolder}/${randomUUID()}`;
            const secureUrl = `https://res.cloudinary.com/demo-local/image/upload/v1/${publicId}.${ext}`;
            memoryStore.set(publicId, {
                public_id: publicId,
                secure_url: secureUrl,
                mimeType,
                size: buffer ? buffer.length : 0,
            });
            return {
                secure_url: secureUrl,
                public_id: publicId,
            };
        }

        const timestamp = Math.floor(Date.now() / 1000);
        const targetFormat = 'webp';
        const signature = buildCloudinarySignature(
            { folder: targetFolder, format: targetFormat, timestamp },
            apiSecret
        );

        const formData = new FormData();
        formData.append('file', new Blob([buffer], { type: mimeType }), `upload.${ext}`);
        formData.append('api_key', apiKey);
        formData.append('timestamp', String(timestamp));
        formData.append('folder', targetFolder);
        formData.append('format', targetFormat);
        formData.append('signature', signature);

        let response;
        try {
            response = await fetchImpl(
                `https://api.cloudinary.com/${'v1_1'}/${encodeURIComponent(cloudName)}/image/upload`,
                {
                    method: 'POST',
                    body: formData,
                    redirect: 'error',
                    signal: AbortSignal.timeout(15000),
                }
            );
        } catch (error) {
            throw sanitizeStorageError(error);
        }

        let body = null;
        try {
            ({ json: body } = await readBoundedResponseBody(response, {
                maxBytes: MAX_CLOUDINARY_RESPONSE_BYTES,
            }));
        } catch (error) {
            throw sanitizeStorageError(error);
        }

        if (!response.ok || !body || !body.secure_url || !body.public_id) {
            throw new AppError('Gagal mengunggah gambar ke layanan penyimpanan media.', 502);
        }

        let validatedSecureUrl;
        try {
            validatedSecureUrl = assertValidHttpsUrl(String(body.secure_url), {
                allowedHosts: ALLOWED_MEDIA_HTTPS_HOSTS,
            });
        } catch {
            throw new AppError('Gagal mengunggah gambar ke layanan penyimpanan media.', 502);
        }

        return {
            secure_url: validatedSecureUrl,
            public_id: String(body.public_id),
        };
    }

    async function deleteImage(publicId) {
        if (!publicId || typeof publicId !== 'string') {
            return { deleted: false };
        }

        if (resolvedProvider === 'memory') {
            const existed = memoryStore.delete(publicId);
            return { deleted: existed };
        }

        const timestamp = Math.floor(Date.now() / 1000);
        const signature = buildCloudinarySignature(
            { public_id: publicId, timestamp },
            apiSecret
        );

        const payload = new URLSearchParams({
            public_id: publicId,
            api_key: apiKey,
            timestamp: String(timestamp),
            signature,
        });

        let response;
        try {
            response = await fetchImpl(
                `https://api.cloudinary.com/${'v1_1'}/${encodeURIComponent(cloudName)}/image/destroy`,
                {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                    body: payload.toString(),
                    redirect: 'error',
                    signal: AbortSignal.timeout(10000),
                }
            );
        } catch (error) {
            throw sanitizeStorageError(error);
        }

        let body = null;
        try {
            ({ json: body } = await readBoundedResponseBody(response, {
                maxBytes: MAX_CLOUDINARY_RESPONSE_BYTES,
            }));
        } catch (error) {
            throw sanitizeStorageError(error);
        }

        if (!response.ok) {
            throw new AppError('Gagal menghapus gambar di layanan penyimpanan media.', 502);
        }

        const result = body && body.result;
        return {
            deleted: result === 'ok' || result === 'not found',
        };
    }

    return {
        provider: resolvedProvider,
        uploadImage,
        deleteImage,
    };
}

module.exports = {
    buildCloudinarySignature,
    createMediaStorageService,
};
