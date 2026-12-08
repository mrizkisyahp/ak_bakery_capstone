const DEFAULT_MAX_RESPONSE_BYTES = 1024 * 1024;

function isTimeoutError(err) {
    return (
        Boolean(err) &&
        (err.name === 'TimeoutError' || err.name === 'AbortError' || err.code === 'ABORT_ERR')
    );
}

async function cancelResponseBodySafe(response) {
    if (response && response.body && typeof response.body.cancel === 'function') {
        await response.body.cancel().catch(() => {});
    }
}

function makeBoundedError(message, code) {
    const err = new Error(message);
    err.code = code;
    return err;
}

async function readStreamBoundedText(response, maxBytes) {
    const reader = response.body.getReader();
    const chunks = [];
    let totalBytes = 0;

    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) {
                break;
            }
            if (value === undefined || value === null) {
                continue;
            }
            const chunkBuf = Buffer.isBuffer(value)
                ? value
                : typeof value === 'string'
                  ? Buffer.from(value, 'utf8')
                  : Buffer.from(value.buffer, value.byteOffset, value.byteLength);

            totalBytes += chunkBuf.byteLength;
            if (totalBytes > maxBytes) {
                await reader.cancel().catch(() => {});
                throw makeBoundedError('Respons upstream melebihi batas ukuran.', 'RESPONSE_TOO_LARGE');
            }
            chunks.push(chunkBuf);
        }
    } catch (err) {
        if (err && err.code === 'RESPONSE_TOO_LARGE') {
            throw err;
        }
        await reader.cancel().catch(() => {});
        if (isTimeoutError(err)) {
            throw err;
        }
        throw makeBoundedError('Gagal membaca stream respons upstream.', 'RESPONSE_READ_ERROR');
    }

    return Buffer.concat(chunks, totalBytes).toString('utf8');
}

function tryParseJson(text) {
    if (typeof text !== 'string' || !text.trim()) {
        return null;
    }
    try {
        return JSON.parse(text);
    } catch {
        return null;
    }
}

async function readBoundedResponseBody(response, { maxBytes = DEFAULT_MAX_RESPONSE_BYTES } = {}) {
    if (!response || typeof response !== 'object') {
        return { text: '', json: null };
    }

    const rawLength =
        typeof response.headers?.get === 'function' ? response.headers.get('content-length') : null;
    if (rawLength !== null && rawLength !== undefined) {
        const parsedLength = Number(rawLength);
        if (Number.isFinite(parsedLength) && parsedLength > maxBytes) {
            await cancelResponseBodySafe(response);
            throw makeBoundedError('Respons upstream melebihi batas ukuran.', 'RESPONSE_TOO_LARGE');
        }
    }

    if (response.body && typeof response.body.getReader === 'function') {
        const text = await readStreamBoundedText(response, maxBytes);
        return { text, json: tryParseJson(text) };
    }

    if (typeof response.text === 'function') {
        let text;
        try {
            text = await response.text();
        } catch (err) {
            if (isTimeoutError(err)) {
                throw err;
            }
            throw makeBoundedError('Gagal membaca teks respons upstream.', 'RESPONSE_READ_ERROR');
        }

        if (typeof text !== 'string') {
            return { text: '', json: null };
        }
        if (Buffer.byteLength(text, 'utf8') > maxBytes) {
            throw makeBoundedError('Respons upstream melebihi batas ukuran.', 'RESPONSE_TOO_LARGE');
        }
        return { text, json: tryParseJson(text) };
    }

    if (typeof response.json === 'function') {
        let parsed;
        try {
            parsed = await response.json();
        } catch (err) {
            if (isTimeoutError(err)) {
                throw err;
            }
            if (err instanceof SyntaxError) {
                return { text: '', json: null };
            }
            throw makeBoundedError('Gagal membaca JSON respons upstream.', 'RESPONSE_READ_ERROR');
        }

        if (parsed !== undefined) {
            let serializedBytes = 0;
            try {
                const serialized = JSON.stringify(parsed);
                serializedBytes = serialized ? Buffer.byteLength(serialized, 'utf8') : 0;
            } catch {
                throw makeBoundedError('Respons JSON upstream tidak dapat diserialisasi.', 'RESPONSE_READ_ERROR');
            }
            if (serializedBytes > maxBytes) {
                throw makeBoundedError('Respons upstream melebihi batas ukuran.', 'RESPONSE_TOO_LARGE');
            }
        }
        return { text: '', json: parsed ?? null };
    }

    return { text: '', json: null };
}

function assertValidHttpsUrl(rawUrl, { allowedHosts = null } = {}) {
    if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
        throw new Error('URL wajib berupa string non-kosong.');
    }

    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
        throw new Error('URL wajib menggunakan protokol https tanpa kredensial.');
    }

    if (Array.isArray(allowedHosts) && allowedHosts.length > 0) {
        const normalizedHost = parsed.hostname.toLowerCase();
        const allowedSet = new Set(allowedHosts.map((host) => String(host).toLowerCase()));
        if (!allowedSet.has(normalizedHost)) {
            throw new Error(`Host URL "${normalizedHost}" tidak diizinkan.`);
        }
    }

    return parsed.toString();
}

module.exports = {
    DEFAULT_MAX_RESPONSE_BYTES,
    isTimeoutError,
    cancelResponseBodySafe,
    readBoundedResponseBody,
    assertValidHttpsUrl,
};
