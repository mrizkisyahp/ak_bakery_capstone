const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { startTestServer, pool } = require('../helpers/testServer');

const appModule = require('../../src/app');
const { loadAuthConfig } = require('../../src/config/auth.config');
const { loadDsConfig } = require('../../src/config/ds.config');
const { createDsReadRateLimiter } = require('../../src/middlewares/rateLimit.middleware');
const { hashServiceToken } = require('../../src/services/serviceCredential.service');
const { hashPassword } = require('../../src/utils/password.util');
const { generateToken, hashToken } = require('../../src/utils/token.util');
const { deriveImportUuid, importDsRelationalDataset } = require('../../src/utils/dsCsvImport.util');

const ORIGIN = 'http://localhost:3000';
const TEST_PREFIX = `test_ds_imp_${Date.now()}`;

describe('Integration: DS Relational CSV Importer (Idempotency, Triggers, Endpoints)', () => {
    let fixtureDir;
    let ownerId;
    let ownerCookie;
    let dsToken;
    let credId;
    let baseUrl;
    let closeServer;

    const importedIds = {
        categoryIds: [],
        productIds: [],
        channelIds: [],
        partnerIds: [],
        branchIds: [],
        eventIds: [],
        periodIds: [],
        saleIds: [],
        itemIds: [],
        expenseCategoryIds: [],
        expenseIds: [],
        batchAuditEntityId: deriveImportUuid('import_batch', 'relational-v1'),
    };

    before(async () => {
        fixtureDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ak_ds_imp_integ_'));
        const catCsv1 = `${TEST_PREFIX}_Cat1`;
        const catCsv2 = `${TEST_PREFIX}_Cat2`;
        const partnerCsv = `${TEST_PREFIX}_Transmart`;
        const branchCsv = `${TEST_PREFIX}_CabangBintaro`;
        const eventCsv = `${TEST_PREFIX}_BazarDetos`;

        fs.writeFileSync(
            path.join(fixtureDir, 'product_categories.csv'),
            `id,category_name\n1,${catCsv1}\n2,${catCsv2}\n`,
            'utf8'
        );
        fs.writeFileSync(
            path.join(fixtureDir, 'products.csv'),
            [
                'id,product_category_id,product_name,price,hpp,description,composition',
                `P901,1,${TEST_PREFIX}_Sourdough,16800,5900,Deskripsi roti,Tepung & Keju`,
                `P902,2,${TEST_PREFIX}_SaltBread,16000,4000,,Butter`,
            ].join('\n'),
            'utf8'
        );
        fs.writeFileSync(
            path.join(fixtureDir, 'sales_channels.csv'),
            [
                'id,sales_channel_name,channel_kind',
                `1,${TEST_PREFIX}_Mitra,CONSIGNMENT`,
                `2,${TEST_PREFIX}_Event,EVENT`,
                `3,${TEST_PREFIX}_Online,ONLINE`,
            ].join('\n'),
            'utf8'
        );
        fs.writeFileSync(
            path.join(fixtureDir, 'consignment_partners.csv'),
            `id,consignment_partner_name\n1,${partnerCsv}\n`,
            'utf8'
        );
        fs.writeFileSync(
            path.join(fixtureDir, 'consignment_branches.csv'),
            [
                'id,partner_id,consignment_branch_name,address,city,branch_code',
                `1,1,${branchCsv},,Tangerang Selatan,901-${TEST_PREFIX}`,
            ].join('\n'),
            'utf8'
        );
        fs.writeFileSync(
            path.join(fixtureDir, 'events.csv'),
            `id,event_name,description\n1,${eventCsv},\n`,
            'utf8'
        );
        fs.writeFileSync(
            path.join(fixtureDir, 'event_periods.csv'),
            'id,event_id,starts_at,ends_at,location\n1,1,2026-10-02,2026-10-02,Depok\n',
            'utf8'
        );
        fs.writeFileSync(
            path.join(fixtureDir, 'sales.csv'),
            [
                'id,channel_id,branch_id,event_period_id,transaction_date,total_amount',
                '101,1,1,,2026-10-01,24000',
                '102,2,,1,2026-10-02,32000',
                '103,3,,,2026-10-02,16000',
            ].join('\n'),
            'utf8'
        );
        fs.writeFileSync(
            path.join(fixtureDir, 'sale_items.csv'),
            [
                'sale_id,product_id,quantity,unit_price,unit_hpp,subtotal,hpp_total',
                '101,P901,2,12000,5900,24000,11800',
                '102,P901,1,16800,5900,16800,5900',
                '102,P902,1,15200,4000,15200,4000',
                '103,P902,1,16000,4000,16000,4000',
            ].join('\n'),
            'utf8'
        );
        fs.writeFileSync(
            path.join(fixtureDir, 'expense_categories.csv'),
            [
                'id,category_name,report_treatment',
                `1,${TEST_PREFIX}_BahanBaku,COGS_PURCHASE`,
                `2,${TEST_PREFIX}_Gaji,OPERATING_EXPENSE`,
                `3,${TEST_PREFIX}_Lainnya,`,
            ].join('\n'),
            'utf8'
        );
        fs.writeFileSync(
            path.join(fixtureDir, 'expenses.csv'),
            [
                'id,category_id,transaction_date,amount,payment_method,description',
                '1,1,2026-10-01,50000,TRANSFER,Beli tepung',
                '2,2,2026-10-02,125000,QRIS,Upah harian',
                '3,3,2026-10-02,15000,TUNAI,',
            ].join('\n'),
            'utf8'
        );

        importedIds.categoryIds = ['1', '2'].map((k) => deriveImportUuid('product_categories', k));
        importedIds.productIds = ['P901', 'P902'].map((k) => deriveImportUuid('products', k));
        importedIds.channelIds = ['1', '2', '3'].map((k) => deriveImportUuid('sales_channels', k));
        importedIds.partnerIds = [deriveImportUuid('consignment_partners', '1')];
        importedIds.branchIds = [deriveImportUuid('consignment_branches', '1')];
        importedIds.eventIds = [deriveImportUuid('events', '1')];
        importedIds.periodIds = [deriveImportUuid('event_periods', '1')];
        importedIds.saleIds = ['101', '102', '103'].map((k) => deriveImportUuid('sales', k));
        importedIds.itemIds = ['101:P901', '102:P901', '102:P902', '103:P902'].map((k) =>
            deriveImportUuid('sale_items', k)
        );
        importedIds.expenseCategoryIds = ['1', '2', '3'].map((k) =>
            deriveImportUuid('expense_categories', k)
        );
        importedIds.expenseIds = ['1', '2', '3'].map((k) => deriveImportUuid('expenses', k));

        ownerId = randomUUID();
        const passwordHash = await hashPassword('OwnerTest!2026');
        await pool.query(
            `INSERT INTO public.users (
                id, full_name, username, email, password, phone_number, address, role, is_active, must_change_password
             )
             VALUES ($1, $2, $3, $4, $5, '08123456789', 'Jl. Test', 'SUPERADMIN', true, false)`,
            [ownerId, `${TEST_PREFIX}_Owner`, `${TEST_PREFIX}_owner`, `${TEST_PREFIX}@example.invalid`, passwordHash]
        );

        const authConfig = loadAuthConfig({
            APP_ENV: 'test',
            TRUST_PROXY: '0',
            CORS_ORIGIN: ORIGIN,
            SESSION_COOKIE_NAME: 'ak_session',
            SESSION_TTL_DAYS: '7',
            COOKIE_SECURE: 'false',
            COOKIE_SAME_SITE: 'lax',
            AUTH_RATE_LIMIT_WINDOW_MS: '60000',
            AUTH_RATE_LIMIT_MAX: '50',
            AUTH_RATE_LIMIT_IP_MAX: '100',
        });

        const rawSession = generateToken();
        await pool.query(
            `INSERT INTO public.user_sessions (user_id, token, expires_at)
             VALUES ($1, $2, now() + interval '1 hour')`,
            [ownerId, hashToken(rawSession)]
        );
        ownerCookie = `${authConfig.sessionCookieName}=${rawSession}`;

        dsToken = `ak_ds_${generateToken()}`;
        credId = randomUUID();
        await pool.query(
            `INSERT INTO public.service_credentials (id, label, scope, token_hash, expires_at, created_by)
             VALUES ($1, $2, 'DS_READ', $3, now() + interval '7 days', $4)`,
            [credId, `${TEST_PREFIX}_DS`, hashServiceToken(dsToken), ownerId]
        );

        const dsConfig = loadDsConfig({ APP_ENV: 'test' });
        const app = appModule.createApp({
            db: { query: (sql, params) => pool.query(sql, params), pool },
            authConfig,
            dsConfig,
            dsReadRateLimiter: createDsReadRateLimiter({ dsConfig }),
        });
        const started = await startTestServer(app);
        baseUrl = started.baseUrl;
        closeServer = started.close;
    });

    after(async () => {
        if (closeServer) {
            await closeServer();
        }
        if (fixtureDir) {
            fs.rmSync(fixtureDir, { recursive: true, force: true });
        }

        await pool.query(`DELETE FROM public.expenses WHERE id = ANY($1::uuid[])`, [importedIds.expenseIds]);
        await pool.query(`DELETE FROM public.expense_categories WHERE id = ANY($1::uuid[])`, [importedIds.expenseCategoryIds]);
        await pool.query(`DELETE FROM public.sale_items WHERE id = ANY($1::uuid[])`, [importedIds.itemIds]);
        await pool.query(`DELETE FROM public.sales WHERE id = ANY($1::uuid[])`, [importedIds.saleIds]);
        await pool.query(`DELETE FROM public.event_periods WHERE id = ANY($1::uuid[])`, [importedIds.periodIds]);
        await pool.query(`DELETE FROM public.events WHERE id = ANY($1::uuid[])`, [importedIds.eventIds]);
        await pool.query(`DELETE FROM public.consignment_branches WHERE id = ANY($1::uuid[])`, [importedIds.branchIds]);
        await pool.query(`DELETE FROM public.consignment_partners WHERE id = ANY($1::uuid[])`, [importedIds.partnerIds]);
        await pool.query(`DELETE FROM public.sales_channels WHERE id = ANY($1::uuid[])`, [importedIds.channelIds]);
        await pool.query(`DELETE FROM public.product_price_histories WHERE product_id = ANY($1::uuid[])`, [importedIds.productIds]);
        await pool.query(`DELETE FROM public.products WHERE id = ANY($1::uuid[])`, [importedIds.productIds]);
        await pool.query(`DELETE FROM public.product_categories WHERE id = ANY($1::uuid[])`, [importedIds.categoryIds]);
        await pool.query(
            `DELETE FROM public.audit_logs WHERE entity_type = 'SYSTEM' AND entity_id = $1`,
            [importedIds.batchAuditEntityId]
        );
        if (credId) {
            await pool.query(`DELETE FROM public.service_credentials WHERE id = $1`, [credId]);
        }
        if (ownerId) {
            await pool.query(`DELETE FROM public.user_sessions WHERE user_id = $1`, [ownerId]);
            await pool.query(`DELETE FROM public.users WHERE id = $1`, [ownerId]);
        }
    });

    it('dryRun tidak menulis apa pun ke PostgreSQL, lalu run #1 menyisipkan data dan run #2 idempoten (0 insert)', async () => {
        const dryRes = await importDsRelationalDataset({
            pool,
            datasetDir: fixtureDir,
            actorEmail: `${TEST_PREFIX}@example.invalid`,
            dryRun: true,
        });
        assert.equal(dryRes.dry_run, true);
        assert.equal(dryRes.tables.products.inserted, 2);
        assert.equal(dryRes.tables.sales.inserted, 3);
        assert.equal(dryRes.tables.sale_items.inserted, 4);

        const { rows: [afterDryCount] } = await pool.query(
            `SELECT count(*)::int AS cnt FROM public.products WHERE id = ANY($1::uuid[])`,
            [importedIds.productIds]
        );
        assert.equal(afterDryCount.cnt, 0);

        // Run #1: real import
        const run1 = await importDsRelationalDataset({
            pool,
            datasetDir: fixtureDir,
            actorEmail: `${TEST_PREFIX}@example.invalid`,
        });
        assert.equal(run1.dry_run, false);
        assert.equal(run1.tables.product_categories.inserted, 2);
        assert.equal(run1.tables.products.inserted, 2);
        assert.equal(run1.tables.sales_channels.inserted, 3);
        assert.equal(run1.tables.consignment_partners.inserted, 1);
        assert.equal(run1.tables.consignment_branches.inserted, 1);
        assert.equal(run1.tables.events.inserted, 1);
        assert.equal(run1.tables.event_periods.inserted, 1);
        assert.equal(run1.tables.sales.inserted, 3);
        assert.equal(run1.tables.sale_items.inserted, 4);
        assert.equal(run1.tables.expense_categories.inserted, 3);
        assert.equal(run1.tables.expenses.inserted, 3);
        assert.equal(run1.totals.revenue, '72000.00');
        assert.equal(run1.totals.hpp, '25700.00');
        assert.equal(run1.totals.expense, '190000.00');

        const { rows: [onlineSaleRow] } = await pool.query(
            `SELECT branch_id, period_id, payment_method, entry_reason FROM public.sales WHERE id = $1`,
            [importedIds.saleIds[2]]
        );
        assert.equal(onlineSaleRow.branch_id, null);
        assert.equal(onlineSaleRow.period_id, null);
        assert.equal(onlineSaleRow.payment_method, 'TRANSFER');
        assert.equal(onlineSaleRow.entry_reason, 'Import historis penjualan ONLINE (DS dataset)');

        const { rows: historyRows } = await pool.query(
            `SELECT id, product_id, changed_by FROM public.product_price_histories WHERE product_id = ANY($1::uuid[])`,
            [importedIds.productIds]
        );
        assert.equal(historyRows.length, 2);
        assert.ok(historyRows.every((r) => r.changed_by === ownerId));

        // Run #2: idempotency check
        const run2 = await importDsRelationalDataset({
            pool,
            datasetDir: fixtureDir,
            actorEmail: `${TEST_PREFIX}@example.invalid`,
        });
        for (const stats of Object.values(run2.tables)) {
            assert.equal(stats.inserted, 0);
            assert.equal(stats.reused, stats.total);
        }

        // Run #3: post-rename idempotency check (lookup by deterministic ID)
        await pool.query(
            `UPDATE public.product_categories SET name = $1 WHERE id = $2`,
            [`${TEST_PREFIX}_Cat1_Renamed`, importedIds.categoryIds[0]]
        );
        await pool.query(
            `UPDATE public.products SET product_code = $1 WHERE id = $2`,
            [`${TEST_PREFIX.slice(-8).toUpperCase()}REN`, importedIds.productIds[0]]
        );
        const run3 = await importDsRelationalDataset({
            pool,
            datasetDir: fixtureDir,
            actorEmail: `${TEST_PREFIX}@example.invalid`,
        });
        for (const stats of Object.values(run3.tables)) {
            assert.equal(stats.inserted, 0);
            assert.equal(stats.reused, stats.total);
        }

        const { rows: auditRows } = await pool.query(
            `SELECT action FROM public.audit_logs WHERE entity_type = 'SYSTEM' AND entity_id = $1`,
            [importedIds.batchAuditEntityId]
        );
        assert.equal(auditRows.length, 1);
        assert.equal(auditRows[0].action, 'DS_HISTORICAL_IMPORTED');

        // Verify live endpoints immediately reflect imported data
        const pubRes = await fetch(`${baseUrl}/api/v1/public/catalog/products?search=${encodeURIComponent(TEST_PREFIX)}`);
        assert.equal(pubRes.status, 200);
        const pubJson = await pubRes.json();
        assert.equal(pubJson.data.products.length, 2);

        const dsItemsRes = await fetch(
            `${baseUrl}/api/v1/ds/sales-items?from_date=2026-10-01&to_date=2026-10-02&limit=100`,
            { headers: { Authorization: `Bearer ${dsToken}` } }
        );
        assert.equal(dsItemsRes.status, 200);
        const dsItems = (await dsItemsRes.json()).data.items.filter((i) => importedIds.saleIds.includes(i.sale_id));
        assert.equal(dsItems.length, 4);
        assert.ok(dsItems.some((i) => i.product_code === 'P902'));

        const summaryRes = await fetch(
            `${baseUrl}/api/v1/reports/financial-summary?from_date=2026-10-01&to_date=2026-10-02`,
            { headers: { Cookie: ownerCookie } }
        );
        assert.equal(summaryRes.status, 200);
        const summary = (await summaryRes.json()).data;
        assert.equal(summary.sales_gross_profit.total_revenue, '72000.00');
        assert.equal(summary.sales_gross_profit.total_hpp, '25700.00');
        assert.equal(summary.sales_gross_profit.gross_profit, '46300.00');

        // Run #4: snapshot-drift protection rejects mismatched sales or sale_items on existing IDs
        const driftDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ak_ds_imp_drift_'));
        try {
            fs.cpSync(fixtureDir, driftDir, { recursive: true });

            // 4a. Sale header total_amount drift on existing sale 101
            fs.writeFileSync(
                path.join(driftDir, 'sales.csv'),
                [
                    'id,channel_id,branch_id,event_period_id,transaction_date,total_amount',
                    '101,1,1,,2026-10-01,36000',
                    '102,2,,1,2026-10-02,32000',
                    '103,3,,,2026-10-02,16000',
                ].join('\n'),
                'utf8'
            );
            fs.writeFileSync(
                path.join(driftDir, 'sale_items.csv'),
                [
                    'sale_id,product_id,quantity,unit_price,unit_hpp,subtotal,hpp_total',
                    '101,P901,3,12000,5900,36000,17700',
                    '102,P901,1,16800,5900,16800,5900',
                    '102,P902,1,15200,4000,15200,4000',
                    '103,P902,1,16000,4000,16000,4000',
                ].join('\n'),
                'utf8'
            );
            await assert.rejects(
                () =>
                    importDsRelationalDataset({
                        pool,
                        datasetDir: driftDir,
                        actorEmail: `${TEST_PREFIX}@example.invalid`,
                    }),
                /Konflik snapshot dataset DS/i
            );

            // 4b. Sale item drift with identical sales.total_amount (swapped product P901 -> P902)
            fs.cpSync(fixtureDir, driftDir, { recursive: true });
            fs.writeFileSync(
                path.join(driftDir, 'sale_items.csv'),
                [
                    'sale_id,product_id,quantity,unit_price,unit_hpp,subtotal,hpp_total',
                    '101,P902,2,12000,4000,24000,8000',
                    '102,P901,1,16800,5900,16800,5900',
                    '102,P902,1,15200,4000,15200,4000',
                    '103,P902,1,16000,4000,16000,4000',
                ].join('\n'),
                'utf8'
            );
            await assert.rejects(
                () =>
                    importDsRelationalDataset({
                        pool,
                        datasetDir: driftDir,
                        actorEmail: `${TEST_PREFIX}@example.invalid`,
                    }),
                /Konflik snapshot dataset DS/i
            );

            const summaryAfterDriftRes = await fetch(
                `${baseUrl}/api/v1/reports/financial-summary?from_date=2026-10-01&to_date=2026-10-02`,
                { headers: { Cookie: ownerCookie } }
            );
            assert.equal(summaryAfterDriftRes.status, 200);
            const summaryAfterDrift = (await summaryAfterDriftRes.json()).data;
            assert.equal(summaryAfterDrift.sales_gross_profit.total_revenue, '72000.00');
            assert.equal(summaryAfterDrift.sales_gross_profit.total_hpp, '25700.00');

            // 4c. Same (sale_id, product_id) field drift (qty/unit_price/hpp_total) + master-row rollback proof
            fs.cpSync(fixtureDir, driftDir, { recursive: true });
            const rollbackCatUuid = deriveImportUuid('product_categories', '3');
            importedIds.categoryIds.push(rollbackCatUuid);
            fs.writeFileSync(
                path.join(driftDir, 'product_categories.csv'),
                `id,category_name\n1,${TEST_PREFIX}_Cat1\n2,${TEST_PREFIX}_Cat2\n3,${TEST_PREFIX}_RollbackCat\n`,
                'utf8'
            );
            fs.writeFileSync(
                path.join(driftDir, 'sale_items.csv'),
                [
                    'sale_id,product_id,quantity,unit_price,unit_hpp,subtotal,hpp_total',
                    '101,P901,1,24000,5900,24000,5900',
                    '102,P901,1,16800,5900,16800,5900',
                    '102,P902,1,15200,4000,15200,4000',
                    '103,P902,1,16000,4000,16000,4000',
                ].join('\n'),
                'utf8'
            );
            await assert.rejects(
                () =>
                    importDsRelationalDataset({
                        pool,
                        datasetDir: driftDir,
                        actorEmail: `${TEST_PREFIX}@example.invalid`,
                    }),
                /Konflik snapshot dataset DS pada sale_items \(101:P901\)/i
            );
            const { rows: [rolledBackCat] } = await pool.query(
                `SELECT count(*)::int AS cnt FROM public.product_categories WHERE id = $1`,
                [rollbackCatUuid]
            );
            assert.equal(rolledBackCat.cnt, 0);

            // 4d. event_periods snapshot drift
            fs.cpSync(fixtureDir, driftDir, { recursive: true });
            fs.writeFileSync(
                path.join(driftDir, 'event_periods.csv'),
                'id,event_id,starts_at,ends_at,location\n1,1,2026-10-02,2026-10-02,Bogor\n',
                'utf8'
            );
            await assert.rejects(
                () =>
                    importDsRelationalDataset({
                        pool,
                        datasetDir: driftDir,
                        actorEmail: `${TEST_PREFIX}@example.invalid`,
                    }),
                /Konflik snapshot dataset DS pada event_periods\.id=1/i
            );

            // 5a. Append-only new sale 104 on top of existing snapshot succeeds cleanly
            fs.cpSync(fixtureDir, driftDir, { recursive: true });
            importedIds.saleIds.push(deriveImportUuid('sales', '104'));
            importedIds.itemIds.push(
                deriveImportUuid('sale_items', '104:P902'),
                deriveImportUuid('sale_items', '104:P901')
            );
            fs.writeFileSync(
                path.join(driftDir, 'sales.csv'),
                [
                    'id,channel_id,branch_id,event_period_id,transaction_date,total_amount',
                    '101,1,1,,2026-10-01,24000',
                    '102,2,,1,2026-10-02,32000',
                    '103,3,,,2026-10-02,16000',
                    '104,3,,,2026-10-02,16000',
                ].join('\n'),
                'utf8'
            );
            fs.writeFileSync(
                path.join(driftDir, 'sale_items.csv'),
                [
                    'sale_id,product_id,quantity,unit_price,unit_hpp,subtotal,hpp_total',
                    '101,P901,2,12000,5900,24000,11800',
                    '102,P901,1,16800,5900,16800,5900',
                    '102,P902,1,15200,4000,15200,4000',
                    '103,P902,1,16000,4000,16000,4000',
                    '104,P902,1,16000,4000,16000,4000',
                    '104,P901,1,0,0,0,0',
                ].join('\n'),
                'utf8'
            );
            const appendRun = await importDsRelationalDataset({
                pool,
                datasetDir: driftDir,
                actorEmail: `${TEST_PREFIX}@example.invalid`,
            });
            assert.equal(appendRun.tables.sales.inserted, 1);
            assert.equal(appendRun.tables.sales.reused, 3);
            assert.equal(appendRun.tables.sale_items.inserted, 2);
            assert.equal(appendRun.tables.sale_items.reused, 4);
            assert.equal(appendRun.tables.products.inserted, 0);

            // 5b. Item count mismatch on reused sale 104 (missing 0-price item row while total_amount matches)
            fs.writeFileSync(
                path.join(driftDir, 'sale_items.csv'),
                [
                    'sale_id,product_id,quantity,unit_price,unit_hpp,subtotal,hpp_total',
                    '101,P901,2,12000,5900,24000,11800',
                    '102,P901,1,16800,5900,16800,5900',
                    '102,P902,1,15200,4000,15200,4000',
                    '103,P902,1,16000,4000,16000,4000',
                    '104,P902,1,16000,4000,16000,4000',
                ].join('\n'),
                'utf8'
            );
            await assert.rejects(
                () =>
                    importDsRelationalDataset({
                        pool,
                        datasetDir: driftDir,
                        actorEmail: `${TEST_PREFIX}@example.invalid`,
                    }),
                /Konflik snapshot dataset DS pada sales\.id=104 .* jumlah item di database berbeda dengan CSV/i
            );
        } finally {
            fs.rmSync(driftDir, { recursive: true, force: true });
        }
    });
});
