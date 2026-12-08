const { isIPv4, isIPv6 } = require('node:net');

function stripBracketsAndZone(raw) {
    if (typeof raw !== 'string') {
        return '';
    }
    let trimmed = raw.trim();
    if (!trimmed) {
        return '';
    }
    const zoneIndex = trimmed.indexOf('%');
    if (zoneIndex !== -1) {
        const afterZone = trimmed.slice(zoneIndex);
        trimmed = trimmed.slice(0, zoneIndex).trim();
        if (afterZone.endsWith(']') && trimmed.startsWith('[')) {
            trimmed = trimmed.slice(1).trim();
        }
    }
    if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
        trimmed = trimmed.slice(1, -1).trim();
    }
    return trimmed;
}

function expandSideGroups(side) {
    if (!side) {
        return [];
    }
    const tokens = side.split(':');
    const groups = [];

    for (let i = 0; i < tokens.length; i += 1) {
        const token = tokens[i];
        if (!token) {
            return null;
        }
        if (token.includes('.')) {
            if (i !== tokens.length - 1 || !isIPv4(token)) {
                return null;
            }
            const octets = token.split('.').map((part) => Number.parseInt(part, 10));
            groups.push((octets[0] << 8) | octets[1]);
            groups.push((octets[2] << 8) | octets[3]);
        } else {
            if (!/^[0-9a-fA-F]{1,4}$/.test(token)) {
                return null;
            }
            groups.push(Number.parseInt(token, 16));
        }
    }

    return groups;
}

function parseIpv6Groups(address) {
    const doubleColonParts = address.split('::');
    if (doubleColonParts.length > 2) {
        return null;
    }

    if (doubleColonParts.length === 1) {
        const groups = expandSideGroups(doubleColonParts[0]);
        if (!groups || groups.length !== 8) {
            return null;
        }
        return groups;
    }

    const [leftRaw, rightRaw] = doubleColonParts;
    if (leftRaw.includes('.')) {
        return null;
    }

    const leftGroups = expandSideGroups(leftRaw);
    const rightGroups = expandSideGroups(rightRaw);
    if (!leftGroups || !rightGroups) {
        return null;
    }

    const missing = 8 - (leftGroups.length + rightGroups.length);
    if (missing < 1) {
        return null;
    }

    return [
        ...leftGroups,
        ...new Array(missing).fill(0),
        ...rightGroups,
    ];
}

function normalizeClientIp(rawIp) {
    const cleaned = stripBracketsAndZone(rawIp);
    if (!cleaned) {
        return 'unknown';
    }

    if (isIPv4(cleaned)) {
        return cleaned;
    }

    if (isIPv6(cleaned)) {
        const groups = parseIpv6Groups(cleaned);
        if (!groups) {
            return cleaned.toLowerCase();
        }

        const isIpv4Mapped =
            groups[0] === 0 &&
            groups[1] === 0 &&
            groups[2] === 0 &&
            groups[3] === 0 &&
            groups[4] === 0 &&
            groups[5] === 0xffff;

        if (isIpv4Mapped) {
            return `${groups[6] >> 8}.${groups[6] & 0xff}.${groups[7] >> 8}.${groups[7] & 0xff}`;
        }

        return `${groups[0].toString(16)}:${groups[1].toString(16)}:${groups[2].toString(16)}:${groups[3].toString(16)}::/64`;
    }

    return cleaned;
}

function extractClientIp(req) {
    if (req?.proxyGuardExempt === true && Array.isArray(req.ips) && req.ips.length > 0) {
        return normalizeClientIp(req.ips[req.ips.length - 1]);
    }
    const raw = req?.ip || req?.socket?.remoteAddress || 'unknown';
    return normalizeClientIp(raw);
}

module.exports = {
    normalizeClientIp,
    extractClientIp,
};
