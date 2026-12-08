const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
    normalizeUuid,
    isValidUuid,
    escapeLikePattern,
    buildPaginationMeta,
    resolveWhitelistedSort,
} = require('../../src/utils/query.util');

describe('query.util', () => {
    it('normalizeUuid dan isValidUuid memvalidasi serta mengkanonisasi UUID', () => {
        const upper = '550E8400-E29B-41D4-A716-446655440000';
        assert.equal(isValidUuid(upper), true);
        assert.equal(normalizeUuid(upper), upper.toLowerCase());
        assert.equal(isValidUuid('bukan-uuid'), false);
        assert.equal(isValidUuid(null), false);
    });

    it('escapeLikePattern meng-escape backslash, %, dan _', () => {
        assert.equal(escapeLikePattern('100%_roti\\kue'), '100\\%\\_roti\\\\kue');
        assert.equal(escapeLikePattern(undefined), '');
    });

    it('buildPaginationMeta menghitung total_pages dengan aman termasuk total 0', () => {
        assert.deepEqual(buildPaginationMeta({ page: 1, limit: 20, total: 0 }), {
            page: 1,
            limit: 20,
            total: 0,
            total_pages: 0,
        });
        assert.deepEqual(buildPaginationMeta({ page: 2, limit: 15, total: 31 }), {
            page: 2,
            limit: 15,
            total: 31,
            total_pages: 3,
        });
    });

    it('resolveWhitelistedSort hanya mengizinkan kolom terdaftar dan menolak properti prototype', () => {
        const allowedColumns = { created_at: 'created_at', name: 'lower(name)' };

        const resolved = resolveWhitelistedSort({
            sortBy: 'name',
            sortOrder: 'asc',
            allowedColumns,
            defaultSortBy: 'created_at',
        });
        assert.equal(resolved.orderClause, 'lower(name) ASC, id DESC');

        assert.throws(
            () => resolveWhitelistedSort({
                sortBy: 'toString',
                sortOrder: 'DESC',
                allowedColumns,
                defaultSortBy: 'created_at',
            }),
            (err) => err.statusCode === 400
        );

        assert.throws(
            () => resolveWhitelistedSort({
                sortBy: 'created_at; DROP TABLE users',
                sortOrder: 'DESC',
                allowedColumns,
                defaultSortBy: 'created_at',
            }),
            (err) => err.statusCode === 400
        );

        assert.throws(
            () => resolveWhitelistedSort({
                sortBy: 'created_at',
                sortOrder: 'RANDOM',
                allowedColumns,
                defaultSortBy: 'created_at',
            }),
            (err) => err.statusCode === 400
        );
    });
});
