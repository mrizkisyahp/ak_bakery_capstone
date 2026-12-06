function parseCookie(cookieHeader, name) {
    if (typeof cookieHeader !== 'string' || !cookieHeader) {
        return null;
    }

    const pairs = cookieHeader.split(';');
    for (const pair of pairs) {
        const eqIndex = pair.indexOf('=');
        if (eqIndex === -1) continue;

        const key = pair.slice(0, eqIndex).trim();
        if (key !== name) continue;

        const rawVal = pair.slice(eqIndex + 1).trim();
        try {
            return decodeURIComponent(rawVal);
        } catch {
            return rawVal;
        }
    }

    return null;
}

function getSessionCookieOptions(authConfig, { maxAgeMs } = {}) {
    const options = {
        httpOnly: true,
        secure: authConfig.cookieSecure,
        sameSite: authConfig.cookieSameSite,
        path: '/',
    };

    if (maxAgeMs !== undefined) {
        options.maxAge = maxAgeMs;
    }

    return options;
}

module.exports = { parseCookie, getSessionCookieOptions };