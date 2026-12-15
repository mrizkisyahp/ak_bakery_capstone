const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
    DEFAULT_DATASET_DIR,
    REQUIRED_FILES,
    parseCsvText,
    deriveImportUuid,
    loadAndValidateDsRelationalDataset,
} = require('../../src/utils/dsCsvImport.util');
const { UUID_REGEX } = require('../../src/utils/query.util');

describe('dsCsvImport.util', () => {
    it('parseCsvText menangani UTF-8 BOM, koma dalam tanda kutip, escaped quotes, dan CRLF', () => {
        const csv =
            '\uFEFFid,name,notes\r\n' +
            '1,"Roti, Keju","Mengandung ""butter"" dan keju"\r\n' +
            '2,Sourdough,""\r\n\r\n';
        const rows = parseCsvText(csv);
        assert.equal(rows.length, 2);
        assert.deepEqual(rows[0], {
            id: '1',
            name: 'Roti, Keju',
            notes: 'Mengandung "butter" dan keju',
        });
        assert.deepEqual(rows[1], {
            id: '2',
            name: 'Sourdough',
            notes: '',
        });
    });

    it('deriveImportUuid deterministik, sesuai format UUID v4, dan terisolasi per namespace', () => {
        const a1 = deriveImportUuid('products', 'P001');
        const a2 = deriveImportUuid('products', 'P001');
        const b = deriveImportUuid('products', 'P002');
        const c = deriveImportUuid('sales', 'P001');

        assert.equal(a1, a2);
        assert.match(a1, UUID_REGEX);
        assert.notEqual(a1, b);
        assert.notEqual(a1, c);
    });

    it('loadAndValidateDsRelationalDataset memvalidasi seluruh 11 CSV aktual di data-science/datasets/processed/relational', () => {
        const dataset = loadAndValidateDsRelationalDataset(DEFAULT_DATASET_DIR);
        assert.ok(dataset.categories.length >= 1);
        assert.ok(dataset.products.length >= 66);
        assert.ok(dataset.channels.length >= 1);
        assert.ok(dataset.partners.length >= 1);
        assert.ok(dataset.branches.length >= 1);
        assert.ok(dataset.events.length >= 1);
        assert.ok(dataset.eventPeriods.length >= 1);
        assert.ok(dataset.sales.length > 0);
        assert.ok(dataset.saleItems.length >= dataset.sales.length);
        assert.ok(dataset.expenseCategories.length >= 12);
        assert.ok(dataset.expenses.length >= 152);

        for (const prod of dataset.products) {
            assert.match(prod.productCode, /^P[0-9]{3,}$/);
        }
        assert.match(dataset.totals.revenue, /^\d+\.\d{2}$/);
        assert.match(dataset.totals.hpp, /^\d+\.\d{2}$/);
        assert.match(dataset.totals.expense, /^\d+\.\d{2}$/);
    });

    it('parseCsvText menolak kutip di tengah field, karakter setelah kutip penutup, dan header duplikat', () => {
        assert.throws(() => parseCsvText('id,name\n1,abc"def\n'), /tengah field/i);
        assert.throws(() => parseCsvText('id,name\n1,"abc"def\n'), /setelah tanda kutip penutup/i);
        assert.throws(() => parseCsvText('id,name,id\n1,Roti,2\n'), /Header CSV duplikat/i);
    });

    it('menolak fixture CSV yang tidak valid dan memvalidasi kanal ONLINE/DIRECT', () => {
        const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ak_ds_csv_bad_'));
        try {
            const writeFixture = (overrides = {}) => {
                const files = {
                    'product_categories.csv': 'id,category_name\n1,Roti\n',
                    'products.csv': 'id,product_category_id,product_name,price,hpp,description,composition\nP001,1,Roti Keju,10000,4000,,\n',
                    'sales_channels.csv': 'id,sales_channel_name,channel_kind\n1,Mitra,CONSIGNMENT\n',
                    'consignment_partners.csv': 'id,consignment_partner_name\n1,Transmart\n',
                    'consignment_branches.csv': 'id,partner_id,consignment_branch_name,address,city,branch_code\n1,1,Cabang A,,Jakarta,CB-01\n',
                    'events.csv': 'id,event_name,description\n1,Event A,\n',
                    'event_periods.csv': 'id,event_id,starts_at,ends_at,location\n1,1,2026-10-01,2026-10-02,Jakarta\n',
                    'sales.csv': 'id,channel_id,branch_id,event_period_id,transaction_date,total_amount\n1,1,1,,2026-10-01,20000\n',
                    'sale_items.csv': 'sale_id,product_id,quantity,unit_price,unit_hpp,subtotal,hpp_total\n1,P001,2,10000,4000,20000,8000\n',
                    ...overrides,
                };
                for (const name of REQUIRED_FILES) {
                    fs.writeFileSync(path.join(tmpDir, name), files[name], 'utf8');
                }
            };

            writeFixture({
                'sale_items.csv': 'sale_id,product_id,quantity,unit_price,unit_hpp,subtotal,hpp_total\n1,P001,2,10000,4000,99999,8000\n',
            });
            assert.throws(() => loadAndValidateDsRelationalDataset(tmpDir), /subtotal/i);

            writeFixture({
                'products.csv': 'id,product_category_id,product_name,price,hpp,description,composition\nBAD CODE!,1,Roti Keju,10000,4000,,\n',
                'sale_items.csv': 'sale_id,product_id,quantity,unit_price,unit_hpp,subtotal,hpp_total\n1,BAD CODE!,2,10000,4000,20000,8000\n',
            });
            assert.throws(() => loadAndValidateDsRelationalDataset(tmpDir), /Kode produk/i);

            writeFixture({
                'sale_items.csv':
                    'sale_id,product_id,quantity,unit_price,unit_hpp,subtotal,hpp_total\n' +
                    '1,P001,1,10000,4000,10000,4000\n' +
                    '1,P001,1,10000,4000,10000,4000\n',
            });
            assert.throws(() => loadAndValidateDsRelationalDataset(tmpDir), /Duplikat baris sale_items/i);

            writeFixture({
                'sales_channels.csv': 'id,sales_channel_name,channel_kind\n1,WhatsApp,ONLINE\n',
                'sales.csv': 'id,channel_id,branch_id,event_period_id,transaction_date,total_amount\n1,1,1,,2026-10-01,20000\n',
            });
            assert.throws(() => loadAndValidateDsRelationalDataset(tmpDir), /tidak boleh mengisi branch_id atau event_period_id/i);

            writeFixture({
                'sales_channels.csv': 'id,sales_channel_name,channel_kind\n1,Toko,DIRECT\n',
                'sales.csv': 'id,channel_id,branch_id,event_period_id,transaction_date,total_amount\n1,1,,999,2026-10-01,20000\n',
            });
            assert.throws(() => loadAndValidateDsRelationalDataset(tmpDir), /tidak boleh mengisi branch_id atau event_period_id/i);

            writeFixture({
                'sales_channels.csv': 'id,sales_channel_name,channel_kind\n1,WhatsApp,ONLINE\n2,Toko,DIRECT\n',
                'sales.csv':
                    'id,channel_id,branch_id,event_period_id,transaction_date,total_amount\n' +
                    '1,1,,,2026-10-01,10000\n' +
                    '2,2,,,2026-10-01,10000\n',
                'sale_items.csv':
                    'sale_id,product_id,quantity,unit_price,unit_hpp,subtotal,hpp_total\n' +
                    '1,P001,1,10000,4000,10000,4000\n' +
                    '2,P001,1,10000,4000,10000,4000\n',
            });
            const okDataset = loadAndValidateDsRelationalDataset(tmpDir);
            assert.equal(okDataset.sales.length, 2);

            writeFixture({
                'consignment_partners.csv': 'id,consignment_partner_name\n1,Transmart\n2,transmart\n',
            });
            assert.throws(() => loadAndValidateDsRelationalDataset(tmpDir), /Duplikat consignment_partners\.consignment_partner_name/i);

            writeFixture({
                'consignment_branches.csv':
                    'id,partner_id,consignment_branch_name,address,city,branch_code\n' +
                    '1,1,Cabang A,,Jakarta,CB-01\n' +
                    '2,1,cabang a,,Jakarta,CB-02\n',
            });
            assert.throws(() => loadAndValidateDsRelationalDataset(tmpDir), /consignment_branch_name/i);

            writeFixture({
                'consignment_branches.csv':
                    'id,partner_id,consignment_branch_name,address,city,branch_code\n' +
                    '1,1,Cabang A,,Jakarta,CB-01\n' +
                    '2,1,Cabang B,,Jakarta,cb-01\n',
            });
            assert.throws(() => loadAndValidateDsRelationalDataset(tmpDir), /branch_code/i);

            writeFixture({
                'sales.csv': 'id,channel_id,branch_id,event_period_id,transaction_date,total_amount\n1,1,1,,2026-10-01,0\n',
                'sale_items.csv': 'sale_id,product_id,quantity,unit_price,unit_hpp,subtotal,hpp_total\n',
            });
            assert.throws(() => loadAndValidateDsRelationalDataset(tmpDir), /tidak memiliki baris item/i);

            writeFixture();
            // Unpaired expense CSV must be rejected
            fs.writeFileSync(
                path.join(tmpDir, 'expense_categories.csv'),
                'id,category_name,report_treatment\n1,Bahan Baku,COGS_PURCHASE\n',
                'utf8'
            );
            assert.throws(() => loadAndValidateDsRelationalDataset(tmpDir), /berpasangan/i);

            // Invalid expense amount <= 0 must be rejected
            fs.writeFileSync(
                path.join(tmpDir, 'expenses.csv'),
                'id,category_id,transaction_date,amount,payment_method,description\n1,1,2026-01-10,0,TRANSFER,Nol\n',
                'utf8'
            );
            assert.throws(() => loadAndValidateDsRelationalDataset(tmpDir), /lebih besar dari 0/i);

            // Valid paired expense CSVs pass
            fs.writeFileSync(
                path.join(tmpDir, 'expenses.csv'),
                'id,category_id,transaction_date,amount,payment_method,description\n1,1,2026-01-10,150000,TRANSFER,Tepung\n',
                'utf8'
            );
            const withExpenses = loadAndValidateDsRelationalDataset(tmpDir);
            assert.equal(withExpenses.expenseCategories.length, 1);
            assert.equal(withExpenses.expenses.length, 1);
            assert.equal(withExpenses.totals.expense, '150000.00');
        } finally {
            fs.rmSync(tmpDir, { recursive: true, force: true });
        }
    });
});
