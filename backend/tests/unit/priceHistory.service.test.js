const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { HPP_BASIS, createPriceHistoryService } = require('../../src/services/priceHistory.service');

const PROD_A = '00000000-0000-4000-8000-000000000010';
const PROD_B = '00000000-0000-4000-8000-000000000020';
const HIST_1 = '00000000-0000-4000-8000-000000000101';
const HIST_2 = '00000000-0000-4000-8000-000000000102';

describe('priceHistory.service', () => {
    it('resolveProductPriceAt mengembalikan HISTORY_EXACT untuk EXACT dan HISTORY_DATE dengan batas < midnight WIB esok untuk DATE_ONLY', async () => {
        const calls = [];
        const service = createPriceHistoryService();

        const queryable = {
            query: async (sql, params) => {
                calls.push({ sql, params });
                return {
                    rows: [{
                        id: HIST_1,
                        product_id: PROD_A,
                        retail_price: '15000.00',
                        hpp: '8000.00',
                        effective_at: new Date('2026-05-10T10:00:00+07:00'),
                    }],
                };
            },
        };

        const exact = await service.resolveProductPriceAt(queryable, {
            productId: PROD_A,
            timingBasis: 'EXACT',
            occurredAt: '2026-05-10T12:00:00+07:00',
        });
        assert.equal(exact.hpp_basis, HPP_BASIS.HISTORY_EXACT);
        assert.match(calls[0].sql, /effective_at <= \$2::timestamptz/);
        assert.equal(calls[0].params[1], '2026-05-10T12:00:00+07:00');

        const exactMicros = await service.resolveProductPriceAt(queryable, {
            productId: PROD_A,
            timingBasis: 'EXACT',
            occurredAt: '2026-05-10T12:00:00.123456+07:00',
        });
        assert.equal(exactMicros.hpp_basis, HPP_BASIS.HISTORY_EXACT);
        assert.equal(calls[1].params[1], '2026-05-10T12:00:00.123456+07:00');

        const dateOnly = await service.resolveProductPriceAt(queryable, {
            productId: PROD_A,
            timingBasis: 'DATE_ONLY',
            businessDate: '2026-05-10',
        });
        assert.equal(dateOnly.hpp_basis, HPP_BASIS.HISTORY_DATE);
        assert.match(calls[2].sql, /effective_at < \$2/);
        assert.equal(calls[2].params[1].toISOString(), '2026-05-10T17:00:00.000Z');
    });

    it('resolveProductPriceAt fallback ke INITIAL_FALLBACK saat belum ada histori pada/sebelum tanggal acuan', async () => {
        const service = createPriceHistoryService();
        let queryCount = 0;

        const queryable = {
            query: async () => {
                queryCount += 1;
                if (queryCount === 1) return { rows: [] };
                return {
                    rows: [{
                        id: HIST_1,
                        product_id: PROD_A,
                        retail_price: '12000.00',
                        hpp: '6000.00',
                        effective_at: new Date('2026-05-15T01:00:00Z'),
                    }],
                };
            },
        };

        const resolved = await service.resolveProductPriceAt(queryable, {
            productId: PROD_A,
            timingBasis: 'DATE_ONLY',
            businessDate: '2026-05-01',
        });

        assert.equal(resolved.hpp_basis, HPP_BASIS.INITIAL_FALLBACK);
        assert.equal(resolved.retail_price, '12000.00');
    });

    it('resolveProductsPriceBatch menduplikasi-bersihkan ID, memetakan Map, dan melempar 404 jika produk tanpa histori', async () => {
        const service = createPriceHistoryService();
        const empty = await service.resolveProductsPriceBatch(
            { query: async () => ({ rows: [] }) },
            { productIds: [], timingBasis: 'DATE_ONLY', businessDate: '2026-05-10' }
        );
        assert.equal(empty.size, 0);

        await assert.rejects(
            () =>
                service.resolveProductsPriceBatch(
                    { query: async () => ({ rows: [] }) },
                    { productIds: [], timingBasis: 'DATE_ONLY', businessDate: '2026-02-30' }
                ),
            (err) => err.statusCode === 400
        );

        await assert.rejects(
            () =>
                service.listProductPriceHistories({
                    actorRole: 'ADMIN',
                    productId: PROD_A,
                }),
            (err) => err.statusCode === 403
        );

        const batchMap = await service.resolveProductsPriceBatch(
            {
                query: async () => ({
                    rows: [
                        {
                            requested_product_id: PROD_A,
                            price_history_id: HIST_1,
                            retail_price: '10000.00',
                            hpp: '5000.00',
                            effective_at: new Date(),
                            hpp_basis: HPP_BASIS.HISTORY_DATE,
                        },
                        {
                            requested_product_id: PROD_B,
                            price_history_id: HIST_2,
                            retail_price: '20000.00',
                            hpp: '9000.00',
                            effective_at: new Date(),
                            hpp_basis: HPP_BASIS.INITIAL_FALLBACK,
                        },
                    ],
                }),
            },
            {
                productIds: [PROD_A.toUpperCase(), PROD_B, PROD_A],
                timingBasis: 'DATE_ONLY',
                businessDate: '2026-05-10',
            }
        );

        assert.equal(batchMap.size, 2);
        assert.equal(batchMap.get(PROD_A).hpp_basis, HPP_BASIS.HISTORY_DATE);
        assert.equal(batchMap.get(PROD_B).hpp_basis, HPP_BASIS.INITIAL_FALLBACK);

        await assert.rejects(
            () =>
                service.resolveProductsPriceBatch(
                    {
                        query: async () => ({
                            rows: [{ requested_product_id: PROD_A, price_history_id: null, hpp_basis: null }],
                        }),
                    },
                    { productIds: [PROD_A], timingBasis: 'EXACT', occurredAt: '2026-05-10T10:00:00+07:00' }
                ),
            (err) => err.statusCode === 404
        );
    });
});
