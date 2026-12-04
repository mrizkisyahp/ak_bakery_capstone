const AppError = require('./appError');

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function normalizeUuid(value) {
    return typeof value === 'string' ? value.toLowerCase() : value;
}

function isValidUuid(value) {
    return typeof value === 'string' && UUID_REGEX.test(value);
}

function escapeLikePattern(input) {
    if (typeof input !== 'string') return '';
    return input.replace(/[\\%_]/g, '\\$&');
}

function buildPaginationMeta({ page = DEFAULT_PAGE, limit = DEFAULT_LIMIT, total = 0 }) {
    const safeTotal = Number(total) || 0;
    return {
        page,
        limit,
        total: safeTotal,
        total_pages: safeTotal === 0 ? 0 : Math.ceil(safeTotal / limit),
    };
}

function resolveWhitelistedSort({
    sortBy,
    sortOrder,
    allowedColumns,
    defaultSortBy,
    defaultSortOrder = 'DESC',
    tieBreakerSql = 'id DESC',
}) {
    if (!allowedColumns || typeof allowedColumns !== 'object') {
        throw new Error('allowedColumns wajib berupa object mapping.');
    }

    const selectedKey = sortBy !== undefined && sortBy !== null && sortBy !== ''
        ? String(sortBy)
        : defaultSortBy;

    if (!Object.prototype.hasOwnProperty.call(allowedColumns, selectedKey)) {
        throw new AppError('Parameter pengurutan tidak valid.', 400);
    }

    const rawOrder = sortOrder !== undefined && sortOrder !== null && sortOrder !== ''
        ? String(sortOrder).toUpperCase()
        : String(defaultSortOrder).toUpperCase();

    if (rawOrder !== 'ASC' && rawOrder !== 'DESC') {
        throw new AppError('Arah pengurutan harus ASC atau DESC.', 400);
    }

    const columnSql = allowedColumns[selectedKey];
    const orderClause = tieBreakerSql
        ? `${columnSql} ${rawOrder}, ${tieBreakerSql}`
        : `${columnSql} ${rawOrder}`;

    return {
        sortBy: selectedKey,
        sortOrder: rawOrder,
        orderClause,
    };
}

module.exports = {
    DEFAULT_PAGE,
    DEFAULT_LIMIT,
    MAX_LIMIT,
    UUID_REGEX,
    normalizeUuid,
    isValidUuid,
    escapeLikePattern,
    buildPaginationMeta,
    resolveWhitelistedSort,
};
