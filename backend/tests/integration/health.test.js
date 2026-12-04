const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, pool } = require('../helpers/testServer');

describe('Smoke Integration: Health & Schema Identity', () => {
    let ctx;

    before(async () => {
        ctx = await startTestServer();
    });

    after(async () => {
        if (ctx) await ctx.close();
        await pool.end();
    });

    it('GET /api/v1/health mengembalikan 200 dengan payload standar', async () => {
        const res = await fetch(`${ctx.baseUrl}/api/v1/health`);
        const body = await res.json();

        assert.equal(res.status, 200);
        assert.equal(body.status, 'success');
        assert.equal(body.data.service, 'ak_bakery_backend');
    });

    it('GET endpoint tidak dikenal mengembalikan 404 fail', async () => {
        const res = await fetch(`${ctx.baseUrl}/api/v1/tidak-ada`);
        const body = await res.json();

        assert.equal(res.status, 404);
        assert.equal(body.status, 'fail');
    });

    it('tabel identity (users, user_sessions, account_tokens) tersedia di DB', async () => {
        const { rows } = await pool.query(`
      SELECT tablename
      FROM pg_tables
      WHERE schemaname = 'public'
        AND tablename = ANY($1::text[])
      ORDER BY tablename
    `, [['users', 'user_sessions', 'account_tokens']]);

        assert.deepEqual(
            rows.map((r) => r.tablename),
            ['account_tokens', 'user_sessions', 'users']
        );
    });
});