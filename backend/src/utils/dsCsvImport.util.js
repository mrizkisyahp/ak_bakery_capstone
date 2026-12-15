const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { isValidDateString, buildHalfOpenEventRange } = require('./wibDate.util');
const {
    parseNonNegativeMoney,
    moneyToCents,
    centsToMoney,
    MAX_TOTAL_MONEY_INTEGER_DIGITS,
} = require('./money.util');
const { HPP_BASIS } = require('../services/priceHistory.service');

const DEFAULT_DATASET_DIR = path.resolve(
    __dirname,
    '../../../data-science/datasets/processed/relational'
);

const IMPORT_LOCK_KEY = 982347104;
const BATCH_INSERT_SIZE = 500;
const PRODUCT_CODE_REGEX = /^[A-Z0-9][A-Z0-9_-]{0,31}$/;
const ALLOWED_CHANNEL_KINDS = new Set(['EVENT', 'CONSIGNMENT', 'ONLINE', 'DIRECT']);
const ALLOWED_EXPENSE_REPORT_TREATMENTS = new Set([
    'OPERATING_EXPENSE',
    'COGS_PURCHASE',
    'OWNER_DRAW_OR_PETTY_CASH',
]);
const ALLOWED_PAYMENT_METHODS = new Set(['TUNAI', 'QRIS', 'TRANSFER']);

const REQUIRED_FILES = Object.freeze([
    'product_categories.csv',
    'products.csv',
    'sales_channels.csv',
    'consignment_partners.csv',
    'consignment_branches.csv',
    'events.csv',
    'event_periods.csv',
    'sales.csv',
    'sale_items.csv',
]);

const OPTIONAL_EXPENSE_FILES = Object.freeze([
    'expense_categories.csv',
    'expenses.csv',
]);

function parseCsvText(rawText) {
    if (typeof rawText !== 'string') {
        throw new Error('Isi CSV harus berupa teks UTF-8.');
    }
    const text = rawText.charCodeAt(0) === 0xfeff ? rawText.slice(1) : rawText;

    const rows = [];
    let currentRow = [];
    let currentField = '';
    let inQuotes = false;
    let fieldQuoted = false;
    let justClosedQuote = false;

    for (let i = 0; i < text.length; i += 1) {
        const ch = text[i];

        if (inQuotes) {
            if (ch === '"' && text[i + 1] === '"') {
                currentField += '"';
                i += 1;
            } else if (ch === '"') {
                inQuotes = false;
                justClosedQuote = true;
            } else {
                currentField += ch;
            }
            continue;
        }

        if (justClosedQuote && ch !== ',' && ch !== '\r' && ch !== '\n') {
            throw new Error(
                'Format CSV tidak valid: karakter tidak terduga setelah tanda kutip penutup.'
            );
        }

        if (ch === '"') {
            if (currentField.length > 0 || fieldQuoted) {
                throw new Error(
                    'Format CSV tidak valid: tanda kutip ganda tidak boleh muncul di tengah field tanpa kutip.'
                );
            }
            inQuotes = true;
            fieldQuoted = true;
        } else if (ch === ',') {
            currentRow.push(currentField);
            currentField = '';
            fieldQuoted = false;
            justClosedQuote = false;
        } else if (ch === '\r') {
            if (text[i + 1] === '\n') {
                i += 1;
            }
            currentRow.push(currentField);
            rows.push(currentRow);
            currentRow = [];
            currentField = '';
            fieldQuoted = false;
            justClosedQuote = false;
        } else if (ch === '\n') {
            currentRow.push(currentField);
            rows.push(currentRow);
            currentRow = [];
            currentField = '';
            fieldQuoted = false;
            justClosedQuote = false;
        } else {
            currentField += ch;
        }
    }

    if (inQuotes) {
        throw new Error('Format CSV tidak valid: terdapat tanda kutip ganda yang belum ditutup.');
    }

    if (currentField.length > 0 || currentRow.length > 0 || fieldQuoted) {
        currentRow.push(currentField);
        rows.push(currentRow);
    }

    if (rows.length === 0) {
        return [];
    }

    const headers = rows[0].map((h) => h.trim());
    if (headers.length === 0 || headers.some((h) => h.length === 0)) {
        throw new Error('Header CSV tidak valid.');
    }
    const headersSeen = new Set();
    for (const header of headers) {
        if (headersSeen.has(header)) {
            throw new Error(`Header CSV duplikat: ${header}`);
        }
        headersSeen.add(header);
    }

    const records = [];
    for (let idx = 1; idx < rows.length; idx += 1) {
        const cols = rows[idx];
        if (cols.length === 1 && cols[0] === '') {
            continue;
        }
        if (cols.length !== headers.length) {
            throw new Error(
                `Jumlah kolom CSV pada baris ${idx + 1} (${cols.length}) tidak cocok dengan header (${headers.length}).`
            );
        }
        const record = {};
        for (let c = 0; c < headers.length; c += 1) {
            record[headers[c]] = cols[c];
        }
        records.push(record);
    }

    return records;
}

function deriveImportUuid(namespace, key) {
    const hash = crypto
        .createHash('sha256')
        .update(`ak-bakery-ds-import-v1:${String(namespace)}:${String(key)}`, 'utf8')
        .digest();

    const bytes = Buffer.from(hash.subarray(0, 16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;

    const hex = bytes.toString('hex');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function requireNonEmpty(value, label) {
    const trimmed = String(value ?? '').trim();
    if (!trimmed) {
        throw new Error(`${label} wajib diisi dan tidak boleh kosong.`);
    }
    return trimmed;
}

function nullIfBlank(value) {
    const trimmed = String(value ?? '').trim();
    return trimmed.length > 0 ? trimmed : null;
}

function parsePositiveInt(value, label) {
    const trimmed = String(value ?? '').trim();
    if (!/^\d+$/.test(trimmed)) {
        throw new Error(`${label} wajib berupa bilangan bulat positif.`);
    }
    const parsed = Number.parseInt(trimmed, 10);
    if (!Number.isSafeInteger(parsed) || parsed <= 0) {
        throw new Error(`${label} wajib lebih besar dari 0.`);
    }
    return parsed;
}

function loadAndValidateDsRelationalDataset(datasetDir = DEFAULT_DATASET_DIR) {
    const resolvedDir = path.resolve(datasetDir);
    if (!fs.existsSync(resolvedDir)) {
        throw new Error(`Direktori dataset tidak ditemukan: ${resolvedDir}`);
    }

    const raw = {};
    for (const filename of REQUIRED_FILES) {
        const fullPath = path.join(resolvedDir, filename);
        if (!fs.existsSync(fullPath)) {
            throw new Error(`File CSV wajib tidak ditemukan: ${fullPath}`);
        }
        raw[filename] = parseCsvText(fs.readFileSync(fullPath, 'utf8'));
    }

    const categoryByCsvId = new Map();
    const categoryNamesSeen = new Set();
    const categories = raw['product_categories.csv'].map((row, idx) => {
        const csvId = requireNonEmpty(row.id, `product_categories[${idx}].id`);
        const name = requireNonEmpty(row.category_name, `product_categories[${idx}].category_name`);
        if (categoryByCsvId.has(csvId)) {
            throw new Error(`Duplikat product_categories.id: ${csvId}`);
        }
        const nameKey = name.toLowerCase();
        if (categoryNamesSeen.has(nameKey)) {
            throw new Error(`Duplikat product_categories.category_name: ${name}`);
        }
        categoryNamesSeen.add(nameKey);
        const entry = { csvId, name };
        categoryByCsvId.set(csvId, entry);
        return entry;
    });

    const productByCode = new Map();
    const products = raw['products.csv'].map((row, idx) => {
        const productCode = requireNonEmpty(row.id, `products[${idx}].id`).toUpperCase();
        if (!PRODUCT_CODE_REGEX.test(productCode)) {
            throw new Error(`Kode produk tidak valid pada products[${idx}]: ${productCode}`);
        }
        if (productByCode.has(productCode)) {
            throw new Error(`Duplikat product_code pada CSV: ${productCode}`);
        }
        const categoryCsvId = requireNonEmpty(
            row.product_category_id,
            `products[${idx}].product_category_id`
        );
        if (!categoryByCsvId.has(categoryCsvId)) {
            throw new Error(`products[${idx}] merujuk kategori tidak dikenal: ${categoryCsvId}`);
        }
        const name = requireNonEmpty(row.product_name, `products[${idx}].product_name`);
        const retailPrice = parseNonNegativeMoney(row.price, `products[${idx}].price`);
        const hpp = parseNonNegativeMoney(row.hpp, `products[${idx}].hpp`);

        const entry = {
            productCode,
            categoryCsvId,
            name,
            retailPrice,
            hpp,
            description: nullIfBlank(row.description),
            composition: nullIfBlank(row.composition),
        };
        productByCode.set(productCode, entry);
        return entry;
    });

    const channelByCsvId = new Map();
    const channelNamesSeen = new Set();
    const channels = raw['sales_channels.csv'].map((row, idx) => {
        const csvId = requireNonEmpty(row.id, `sales_channels[${idx}].id`);
        const name = requireNonEmpty(row.sales_channel_name, `sales_channels[${idx}].sales_channel_name`);
        const channelKind = requireNonEmpty(row.channel_kind, `sales_channels[${idx}].channel_kind`).toUpperCase();
        if (!ALLOWED_CHANNEL_KINDS.has(channelKind)) {
            throw new Error(`channel_kind tidak valid pada sales_channels[${idx}]: ${channelKind}`);
        }
        if (channelByCsvId.has(csvId)) {
            throw new Error(`Duplikat sales_channels.id: ${csvId}`);
        }
        const nameKey = name.toLowerCase();
        if (channelNamesSeen.has(nameKey)) {
            throw new Error(`Duplikat sales_channels.sales_channel_name: ${name}`);
        }
        channelNamesSeen.add(nameKey);
        const entry = { csvId, name, channelKind };
        channelByCsvId.set(csvId, entry);
        return entry;
    });

    const partnerByCsvId = new Map();
    const partnerNamesSeen = new Set();
    const partners = raw['consignment_partners.csv'].map((row, idx) => {
        const csvId = requireNonEmpty(row.id, `consignment_partners[${idx}].id`);
        const name = requireNonEmpty(
            row.consignment_partner_name,
            `consignment_partners[${idx}].consignment_partner_name`
        );
        if (partnerByCsvId.has(csvId)) {
            throw new Error(`Duplikat consignment_partners.id: ${csvId}`);
        }
        const nameKey = name.toLowerCase();
        if (partnerNamesSeen.has(nameKey)) {
            throw new Error(`Duplikat consignment_partners.consignment_partner_name: ${name}`);
        }
        partnerNamesSeen.add(nameKey);
        const entry = { csvId, name };
        partnerByCsvId.set(csvId, entry);
        return entry;
    });

    const branchByCsvId = new Map();
    const branchNamesSeen = new Set();
    const branchCodesSeen = new Set();
    const branches = raw['consignment_branches.csv'].map((row, idx) => {
        const csvId = requireNonEmpty(row.id, `consignment_branches[${idx}].id`);
        const partnerCsvId = requireNonEmpty(row.partner_id, `consignment_branches[${idx}].partner_id`);
        if (!partnerByCsvId.has(partnerCsvId)) {
            throw new Error(`consignment_branches[${idx}] merujuk partner tidak dikenal: ${partnerCsvId}`);
        }
        const name = requireNonEmpty(
            row.consignment_branch_name,
            `consignment_branches[${idx}].consignment_branch_name`
        );
        if (branchByCsvId.has(csvId)) {
            throw new Error(`Duplikat consignment_branches.id: ${csvId}`);
        }
        const nameKey = `${partnerCsvId}:${name.toLowerCase()}`;
        if (branchNamesSeen.has(nameKey)) {
            throw new Error(
                `Duplikat consignment_branches (partner_id, consignment_branch_name): ${partnerCsvId}/${name}`
            );
        }
        branchNamesSeen.add(nameKey);
        const branchCode = nullIfBlank(row.branch_code);
        if (branchCode) {
            const codeKey = `${partnerCsvId}:${branchCode.toLowerCase()}`;
            if (branchCodesSeen.has(codeKey)) {
                throw new Error(
                    `Duplikat consignment_branches (partner_id, branch_code): ${partnerCsvId}/${branchCode}`
                );
            }
            branchCodesSeen.add(codeKey);
        }
        const entry = {
            csvId,
            partnerCsvId,
            name,
            address: nullIfBlank(row.address),
            city: nullIfBlank(row.city),
            branchCode,
        };
        branchByCsvId.set(csvId, entry);
        return entry;
    });

    const eventByCsvId = new Map();
    const events = raw['events.csv'].map((row, idx) => {
        const csvId = requireNonEmpty(row.id, `events[${idx}].id`);
        const name = requireNonEmpty(row.event_name, `events[${idx}].event_name`);
        if (eventByCsvId.has(csvId)) {
            throw new Error(`Duplikat events.id: ${csvId}`);
        }
        const entry = {
            csvId,
            name,
            description: nullIfBlank(row.description),
        };
        eventByCsvId.set(csvId, entry);
        return entry;
    });

    const periodByCsvId = new Map();
    const eventPeriods = raw['event_periods.csv'].map((row, idx) => {
        const csvId = requireNonEmpty(row.id, `event_periods[${idx}].id`);
        const eventCsvId = requireNonEmpty(row.event_id, `event_periods[${idx}].event_id`);
        if (!eventByCsvId.has(eventCsvId)) {
            throw new Error(`event_periods[${idx}] merujuk event tidak dikenal: ${eventCsvId}`);
        }
        const startsAtDate = requireNonEmpty(row.starts_at, `event_periods[${idx}].starts_at`);
        const endsAtDate = requireNonEmpty(row.ends_at, `event_periods[${idx}].ends_at`);
        if (!isValidDateString(startsAtDate) || !isValidDateString(endsAtDate)) {
            throw new Error(`Tanggal event_periods[${idx}] tidak valid (${startsAtDate} - ${endsAtDate}).`);
        }
        if (startsAtDate > endsAtDate) {
            throw new Error(`event_periods[${idx}] starts_at > ends_at (${startsAtDate} > ${endsAtDate}).`);
        }
        const location = requireNonEmpty(row.location, `event_periods[${idx}].location`);
        const { startsAt, endsAt } = buildHalfOpenEventRange({
            startsAt: startsAtDate,
            endsAt: endsAtDate,
        });
        if (periodByCsvId.has(csvId)) {
            throw new Error(`Duplikat event_periods.id: ${csvId}`);
        }
        const entry = {
            csvId,
            eventCsvId,
            startsAtDate,
            endsAtDate,
            startsAt,
            endsAt,
            location,
        };
        periodByCsvId.set(csvId, entry);
        return entry;
    });

    const saleByCsvId = new Map();
    const sales = raw['sales.csv'].map((row, idx) => {
        const csvId = requireNonEmpty(row.id, `sales[${idx}].id`);
        if (saleByCsvId.has(csvId)) {
            throw new Error(`Duplikat sales.id: ${csvId}`);
        }
        const channelCsvId = requireNonEmpty(row.channel_id, `sales[${idx}].channel_id`);
        const channel = channelByCsvId.get(channelCsvId);
        if (!channel) {
            throw new Error(`sales[${idx}] merujuk channel tidak dikenal: ${channelCsvId}`);
        }

        const branchCsvId = nullIfBlank(row.branch_id);
        const periodCsvId = nullIfBlank(row.event_period_id);
        if (branchCsvId && periodCsvId) {
            throw new Error(`sales[${idx}] tidak boleh mengisi branch_id dan event_period_id sekaligus.`);
        }

        if (channel.channelKind === 'CONSIGNMENT') {
            if (!branchCsvId || !branchByCsvId.has(branchCsvId)) {
                throw new Error(`sales[${idx}] CONSIGNMENT merujuk branch_id tidak valid: ${branchCsvId}`);
            }
        } else if (channel.channelKind === 'EVENT') {
            if (!periodCsvId || !periodByCsvId.has(periodCsvId)) {
                throw new Error(`sales[${idx}] EVENT merujuk event_period_id tidak valid: ${periodCsvId}`);
            }
        } else if (branchCsvId || periodCsvId) {
            throw new Error(
                `sales[${idx}] kanal ${channel.channelKind} tidak boleh mengisi branch_id atau event_period_id.`
            );
        }

        const transactionDate = requireNonEmpty(row.transaction_date, `sales[${idx}].transaction_date`);
        if (!isValidDateString(transactionDate)) {
            throw new Error(`sales[${idx}].transaction_date tidak valid: ${transactionDate}`);
        }
        if (periodCsvId) {
            const period = periodByCsvId.get(periodCsvId);
            if (transactionDate < period.startsAtDate || transactionDate > period.endsAtDate) {
                throw new Error(
                    `sales[${idx}].transaction_date (${transactionDate}) di luar rentang periode (${period.startsAtDate}..${period.endsAtDate}).`
                );
            }
        }

        const totalAmount = parseNonNegativeMoney(row.total_amount, `sales[${idx}].total_amount`, {
            maxIntegerDigits: MAX_TOTAL_MONEY_INTEGER_DIGITS,
        });
        const totalCents = moneyToCents(totalAmount, `sales[${idx}].total_amount`, {
            maxIntegerDigits: MAX_TOTAL_MONEY_INTEGER_DIGITS,
        });

        const entry = {
            csvId,
            channelCsvId,
            channelKind: channel.channelKind,
            branchCsvId,
            periodCsvId,
            transactionDate,
            totalAmount,
            totalCents,
        };
        saleByCsvId.set(csvId, entry);
        return entry;
    });

    const seenSaleItems = new Set();
    const saleItemSumCents = new Map();
    const saleItemCount = new Map();
    let totalRevenueCents = 0n;
    let totalHppCents = 0n;

    const saleItems = raw['sale_items.csv'].map((row, idx) => {
        const saleCsvId = requireNonEmpty(row.sale_id, `sale_items[${idx}].sale_id`);
        if (!saleByCsvId.has(saleCsvId)) {
            throw new Error(`sale_items[${idx}] merujuk sale_id tidak dikenal: ${saleCsvId}`);
        }
        const productCode = requireNonEmpty(row.product_id, `sale_items[${idx}].product_id`).toUpperCase();
        if (!productByCode.has(productCode)) {
            throw new Error(`sale_items[${idx}] merujuk product_id tidak dikenal: ${productCode}`);
        }

        const dedupKey = `${saleCsvId}:${productCode}`;
        if (seenSaleItems.has(dedupKey)) {
            throw new Error(`Duplikat baris sale_items untuk pasangan (sale_id, product_id): ${dedupKey}`);
        }
        seenSaleItems.add(dedupKey);

        const quantity = parsePositiveInt(row.quantity, `sale_items[${idx}].quantity`);
        const unitPrice = parseNonNegativeMoney(row.unit_price, `sale_items[${idx}].unit_price`);
        const unitHpp = parseNonNegativeMoney(row.unit_hpp, `sale_items[${idx}].unit_hpp`);
        const subtotal = parseNonNegativeMoney(row.subtotal, `sale_items[${idx}].subtotal`, {
            maxIntegerDigits: MAX_TOTAL_MONEY_INTEGER_DIGITS,
        });
        const hppTotal = parseNonNegativeMoney(row.hpp_total, `sale_items[${idx}].hpp_total`, {
            maxIntegerDigits: MAX_TOTAL_MONEY_INTEGER_DIGITS,
        });

        const unitPriceCents = moneyToCents(unitPrice, `sale_items[${idx}].unit_price`);
        const unitHppCents = moneyToCents(unitHpp, `sale_items[${idx}].unit_hpp`);
        const subtotalCents = moneyToCents(subtotal, `sale_items[${idx}].subtotal`, {
            maxIntegerDigits: MAX_TOTAL_MONEY_INTEGER_DIGITS,
        });
        const hppTotalCents = moneyToCents(hppTotal, `sale_items[${idx}].hpp_total`, {
            maxIntegerDigits: MAX_TOTAL_MONEY_INTEGER_DIGITS,
        });

        if (subtotalCents !== BigInt(quantity) * unitPriceCents) {
            throw new Error(
                `sale_items[${idx}] subtotal (${subtotal}) tidak sama dengan quantity * unit_price.`
            );
        }
        if (hppTotalCents !== BigInt(quantity) * unitHppCents) {
            throw new Error(
                `sale_items[${idx}] hpp_total (${hppTotal}) tidak sama dengan quantity * unit_hpp.`
            );
        }

        saleItemSumCents.set(saleCsvId, (saleItemSumCents.get(saleCsvId) || 0n) + subtotalCents);
        saleItemCount.set(saleCsvId, (saleItemCount.get(saleCsvId) || 0) + 1);
        totalRevenueCents += subtotalCents;
        totalHppCents += hppTotalCents;

        return {
            saleCsvId,
            productCode,
            quantity,
            unitPrice,
            unitHpp,
            subtotal,
            hppTotal,
        };
    });

    for (const sale of sales) {
        if ((saleItemCount.get(sale.csvId) || 0) === 0) {
            throw new Error(
                `Rekonsiliasi sales.id=${sale.csvId} gagal: transaksi tidak memiliki baris item pada sale_items.csv.`
            );
        }
        const itemsSum = saleItemSumCents.get(sale.csvId) || 0n;
        if (itemsSum !== sale.totalCents) {
            throw new Error(
                `Rekonsiliasi sales.id=${sale.csvId} gagal: total_amount=${sale.totalAmount} != jumlah subtotal item (${centsToMoney(itemsSum)}).`
            );
        }
    }

    const expenseCatPath = path.join(resolvedDir, 'expense_categories.csv');
    const expensesPath = path.join(resolvedDir, 'expenses.csv');
    const hasExpenseCategoriesFile = fs.existsSync(expenseCatPath);
    const hasExpensesFile = fs.existsSync(expensesPath);

    if (hasExpenseCategoriesFile !== hasExpensesFile) {
        throw new Error(
            'File CSV pengeluaran harus berpasangan: expense_categories.csv dan expenses.csv.'
        );
    }

    let expenseCategories = [];
    let expenses = [];
    let totalExpenseCents = 0n;

    if (hasExpenseCategoriesFile && hasExpensesFile) {
        const rawExpenseCategories = parseCsvText(fs.readFileSync(expenseCatPath, 'utf8'));
        const rawExpenses = parseCsvText(fs.readFileSync(expensesPath, 'utf8'));

        const expenseCategoryByCsvId = new Map();
        const expenseCategoryNamesSeen = new Set();
        expenseCategories = rawExpenseCategories.map((row, idx) => {
            const csvId = requireNonEmpty(row.id, `expense_categories[${idx}].id`);
            const name = requireNonEmpty(
                row.category_name,
                `expense_categories[${idx}].category_name`
            );
            const reportTreatmentRaw = nullIfBlank(row.report_treatment);
            const reportTreatment = reportTreatmentRaw ? reportTreatmentRaw.toUpperCase() : null;
            if (reportTreatment && !ALLOWED_EXPENSE_REPORT_TREATMENTS.has(reportTreatment)) {
                throw new Error(
                    `report_treatment tidak valid pada expense_categories[${idx}]: ${reportTreatment}`
                );
            }
            if (expenseCategoryByCsvId.has(csvId)) {
                throw new Error(`Duplikat expense_categories.id: ${csvId}`);
            }
            const nameKey = name.toLowerCase();
            if (expenseCategoryNamesSeen.has(nameKey)) {
                throw new Error(`Duplikat expense_categories.category_name: ${name}`);
            }
            expenseCategoryNamesSeen.add(nameKey);
            const entry = { csvId, name, reportTreatment };
            expenseCategoryByCsvId.set(csvId, entry);
            return entry;
        });

        const seenExpenseCsvIds = new Set();
        expenses = rawExpenses.map((row, idx) => {
            const csvId = requireNonEmpty(row.id, `expenses[${idx}].id`);
            if (seenExpenseCsvIds.has(csvId)) {
                throw new Error(`Duplikat expenses.id: ${csvId}`);
            }
            seenExpenseCsvIds.add(csvId);

            const categoryCsvId = requireNonEmpty(row.category_id, `expenses[${idx}].category_id`);
            if (!expenseCategoryByCsvId.has(categoryCsvId)) {
                throw new Error(
                    `expenses[${idx}] merujuk kategori pengeluaran tidak dikenal: ${categoryCsvId}`
                );
            }

            const transactionDate = requireNonEmpty(
                row.transaction_date,
                `expenses[${idx}].transaction_date`
            );
            if (!isValidDateString(transactionDate)) {
                throw new Error(`expenses[${idx}].transaction_date tidak valid: ${transactionDate}`);
            }

            const amount = parseNonNegativeMoney(row.amount, `expenses[${idx}].amount`, {
                maxIntegerDigits: MAX_TOTAL_MONEY_INTEGER_DIGITS,
            });
            const amountCents = moneyToCents(amount, `expenses[${idx}].amount`, {
                maxIntegerDigits: MAX_TOTAL_MONEY_INTEGER_DIGITS,
            });
            if (amountCents <= 0n) {
                throw new Error(`expenses[${idx}].amount wajib lebih besar dari 0.`);
            }

            const paymentMethod = requireNonEmpty(
                row.payment_method,
                `expenses[${idx}].payment_method`
            ).toUpperCase();
            if (!ALLOWED_PAYMENT_METHODS.has(paymentMethod)) {
                throw new Error(`payment_method tidak valid pada expenses[${idx}]: ${paymentMethod}`);
            }

            totalExpenseCents += amountCents;
            return {
                csvId,
                categoryCsvId,
                transactionDate,
                amount,
                amountCents,
                paymentMethod,
                description: nullIfBlank(row.description),
            };
        });
    }

    return {
        datasetDir: resolvedDir,
        categories,
        products,
        channels,
        partners,
        branches,
        events,
        eventPeriods,
        sales,
        saleItems,
        expenseCategories,
        expenses,
        totals: {
            revenue: centsToMoney(totalRevenueCents),
            hpp: centsToMoney(totalHppCents),
            expense: centsToMoney(totalExpenseCents),
        },
    };
}

async function resolveSuperadminActor(client, actorEmail) {
    if (actorEmail) {
        const normalized = String(actorEmail).trim().toLowerCase();
        const { rows } = await client.query(
            `SELECT id, username, email
             FROM public.users
             WHERE lower(email) = $1
               AND role = 'SUPERADMIN'
               AND is_active = true
             LIMIT 1`,
            [normalized]
        );
        if (!rows[0]) {
            throw new Error(`Akun SUPERADMIN aktif dengan email "${normalized}" tidak ditemukan.`);
        }
        return rows[0];
    }

    const { rows } = await client.query(
        `SELECT id, username, email
         FROM public.users
         WHERE role = 'SUPERADMIN'
           AND is_active = true
         ORDER BY created_at ASC, id ASC
         LIMIT 1`
    );
    if (!rows[0]) {
        throw new Error(
            'Akun SUPERADMIN aktif tidak ditemukan. Jalankan seed atau buat akun SUPERADMIN terlebih dahulu.'
        );
    }
    return rows[0];
}

async function importDsRelationalDataset({
    pool,
    datasetDir = DEFAULT_DATASET_DIR,
    actorEmail = null,
    dryRun = false,
    publishProducts = true,
} = {}) {
    if (!pool || typeof pool.connect !== 'function') {
        throw new Error('Pool koneksi PostgreSQL wajib disediakan.');
    }

    const dataset = loadAndValidateDsRelationalDataset(datasetDir);
    const client = await pool.connect();
    let inTransaction = false;
    let rollbackError;

    const counters = {
        product_categories: { total: dataset.categories.length, inserted: 0, reused: 0 },
        products: { total: dataset.products.length, inserted: 0, reused: 0 },
        sales_channels: { total: dataset.channels.length, inserted: 0, reused: 0 },
        consignment_partners: { total: dataset.partners.length, inserted: 0, reused: 0 },
        consignment_branches: { total: dataset.branches.length, inserted: 0, reused: 0 },
        events: { total: dataset.events.length, inserted: 0, reused: 0 },
        event_periods: { total: dataset.eventPeriods.length, inserted: 0, reused: 0 },
        sales: { total: dataset.sales.length, inserted: 0, reused: 0 },
        sale_items: { total: dataset.saleItems.length, inserted: 0, reused: 0 },
        expense_categories: { total: dataset.expenseCategories.length, inserted: 0, reused: 0 },
        expenses: { total: dataset.expenses.length, inserted: 0, reused: 0 },
    };

    try {
        await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
        inTransaction = true;
        await client.query("SET LOCAL lock_timeout = '30s'");
        await client.query('SELECT pg_advisory_xact_lock($1)', [IMPORT_LOCK_KEY]);

        const actor = await resolveSuperadminActor(client, actorEmail);
        await client.query("SELECT set_config('app.current_actor_id', $1, true)", [actor.id]);

        const categoryIdMap = new Map();
        for (const cat of dataset.categories) {
            const deterministicId = deriveImportUuid('product_categories', cat.csvId);
            const { rows: existing } = await client.query(
                `SELECT id
                 FROM public.product_categories
                 WHERE id = $1 OR lower(name) = lower($2)
                 ORDER BY (id = $1) DESC, id ASC
                 LIMIT 1`,
                [deterministicId, cat.name]
            );
            if (existing[0]) {
                categoryIdMap.set(cat.csvId, existing[0].id);
                counters.product_categories.reused += 1;
            } else {
                await client.query(
                    `INSERT INTO public.product_categories (id, name, is_active)
                     VALUES ($1, $2, true)`,
                    [deterministicId, cat.name]
                );
                categoryIdMap.set(cat.csvId, deterministicId);
                counters.product_categories.inserted += 1;
            }
        }

        const productIdByCode = new Map();
        for (const prod of dataset.products) {
            const deterministicId = deriveImportUuid('products', prod.productCode);
            const { rows: existing } = await client.query(
                `SELECT id
                 FROM public.products
                 WHERE id = $1 OR lower(product_code) = lower($2)
                 ORDER BY (id = $1) DESC, id ASC
                 LIMIT 1`,
                [deterministicId, prod.productCode]
            );
            if (existing[0]) {
                productIdByCode.set(prod.productCode, existing[0].id);
                counters.products.reused += 1;
            } else {
                const categoryUuid = categoryIdMap.get(prod.categoryCsvId);
                await client.query(
                    `INSERT INTO public.products (
                        id,
                        product_category_id,
                        product_code,
                        name,
                        retail_price,
                        hpp,
                        is_active,
                        can_sell_individually,
                        description,
                        composition,
                        is_published
                     )
                     VALUES ($1, $2, $3, $4, $5, $6, true, true, $7, $8, $9)`,
                    [
                        deterministicId,
                        categoryUuid,
                        prod.productCode,
                        prod.name,
                        prod.retailPrice,
                        prod.hpp,
                        prod.description,
                        prod.composition,
                        Boolean(publishProducts),
                    ]
                );
                productIdByCode.set(prod.productCode, deterministicId);
                counters.products.inserted += 1;
            }
        }

        const importedProductUuids = [...productIdByCode.values()];
        const priceHistoryIdByProductUuid = new Map();
        if (importedProductUuids.length > 0) {
            const { rows: historyRows } = await client.query(
                `SELECT DISTINCT ON (product_id) id, product_id
                 FROM public.product_price_histories
                 WHERE product_id = ANY($1::uuid[])
                 ORDER BY product_id ASC, effective_at ASC, id ASC`,
                [importedProductUuids]
            );
            for (const row of historyRows) {
                priceHistoryIdByProductUuid.set(row.product_id, row.id);
            }
        }
        for (const [code, prodUuid] of productIdByCode.entries()) {
            if (!priceHistoryIdByProductUuid.has(prodUuid)) {
                throw new Error(`product_price_histories awal tidak ditemukan untuk produk ${code}.`);
            }
        }

        const channelIdMap = new Map();
        for (const ch of dataset.channels) {
            const deterministicId = deriveImportUuid('sales_channels', ch.csvId);
            const { rows: existing } = await client.query(
                `SELECT id, channel_kind
                 FROM public.sales_channels
                 WHERE id = $1 OR lower(name) = lower($2)
                 ORDER BY (id = $1) DESC, id ASC
                 LIMIT 1`,
                [deterministicId, ch.name]
            );
            if (existing[0]) {
                if (existing[0].channel_kind !== ch.channelKind) {
                    throw new Error(
                        `Konflik channel_kind untuk kanal "${ch.name}": DB=${existing[0].channel_kind}, CSV=${ch.channelKind}.`
                    );
                }
                channelIdMap.set(ch.csvId, existing[0].id);
                counters.sales_channels.reused += 1;
            } else {
                await client.query(
                    `INSERT INTO public.sales_channels (id, name, channel_kind, is_active)
                     VALUES ($1, $2, $3::public.channel_kind, true)`,
                    [deterministicId, ch.name, ch.channelKind]
                );
                channelIdMap.set(ch.csvId, deterministicId);
                counters.sales_channels.inserted += 1;
            }
        }

        const partnerIdMap = new Map();
        for (const partner of dataset.partners) {
            const deterministicId = deriveImportUuid('consignment_partners', partner.csvId);
            const { rows: existing } = await client.query(
                `SELECT id
                 FROM public.consignment_partners
                 WHERE id = $1 OR lower(name) = lower($2)
                 ORDER BY (id = $1) DESC, id ASC
                 LIMIT 1`,
                [deterministicId, partner.name]
            );
            if (existing[0]) {
                partnerIdMap.set(partner.csvId, existing[0].id);
                counters.consignment_partners.reused += 1;
            } else {
                await client.query(
                    `INSERT INTO public.consignment_partners (id, name, is_active)
                     VALUES ($1, $2, true)`,
                    [deterministicId, partner.name]
                );
                partnerIdMap.set(partner.csvId, deterministicId);
                counters.consignment_partners.inserted += 1;
            }
        }

        const branchIdMap = new Map();
        for (const br of dataset.branches) {
            const deterministicId = deriveImportUuid('consignment_branches', br.csvId);
            const partnerUuid = partnerIdMap.get(br.partnerCsvId);
            const { rows: existing } = await client.query(
                `SELECT id
                 FROM public.consignment_branches
                 WHERE id = $1
                    OR (
                        partner_id = $2
                        AND (
                            (branch_code IS NOT NULL AND $3::text IS NOT NULL AND lower(branch_code) = lower($3::text))
                            OR lower(name) = lower($4)
                        )
                    )
                 ORDER BY
                     (id = $1) DESC,
                     (branch_code IS NOT NULL AND $3::text IS NOT NULL AND lower(branch_code) = lower($3::text)) DESC,
                     id ASC
                 LIMIT 1`,
                [deterministicId, partnerUuid, br.branchCode, br.name]
            );
            if (existing[0]) {
                branchIdMap.set(br.csvId, existing[0].id);
                counters.consignment_branches.reused += 1;
            } else {
                await client.query(
                    `INSERT INTO public.consignment_branches (
                        id, partner_id, name, address, city, branch_code, is_active
                     )
                     VALUES ($1, $2, $3, $4, $5, $6, true)`,
                    [deterministicId, partnerUuid, br.name, br.address, br.city, br.branchCode]
                );
                branchIdMap.set(br.csvId, deterministicId);
                counters.consignment_branches.inserted += 1;
            }
        }

        const eventIdMap = new Map();
        for (const ev of dataset.events) {
            const deterministicId = deriveImportUuid('events', ev.csvId);
            const { rows: existing } = await client.query(
                `SELECT id
                 FROM public.events
                 WHERE id = $1 OR lower(name) = lower($2)
                 ORDER BY (id = $1) DESC, created_at ASC, id ASC
                 LIMIT 1`,
                [deterministicId, ev.name]
            );
            if (existing[0]) {
                eventIdMap.set(ev.csvId, existing[0].id);
                counters.events.reused += 1;
            } else {
                await client.query(
                    `INSERT INTO public.events (id, name, description, is_active)
                     VALUES ($1, $2, $3, true)`,
                    [deterministicId, ev.name, ev.description]
                );
                eventIdMap.set(ev.csvId, deterministicId);
                counters.events.inserted += 1;
            }
        }

        const periodIdMap = new Map();
        const expectedPeriodByUuid = new Map();
        const allPeriodUuids = [];
        for (const ep of dataset.eventPeriods) {
            const periodUuid = deriveImportUuid('event_periods', ep.csvId);
            const eventUuid = eventIdMap.get(ep.eventCsvId);
            periodIdMap.set(ep.csvId, periodUuid);
            allPeriodUuids.push(periodUuid);
            expectedPeriodByUuid.set(periodUuid, {
                csvId: ep.csvId,
                eventUuid,
                startsAtMs: new Date(ep.startsAt).getTime(),
                endsAtMs: new Date(ep.endsAt).getTime(),
                location: ep.location,
            });
        }

        if (allPeriodUuids.length > 0) {
            const { rows: existingPeriods } = await client.query(
                `SELECT id, event_id, starts_at, ends_at, location
                 FROM public.event_periods
                 WHERE id = ANY($1::uuid[])`,
                [allPeriodUuids]
            );
            for (const row of existingPeriods) {
                const expected = expectedPeriodByUuid.get(row.id);
                if (
                    row.event_id !== expected.eventUuid ||
                    new Date(row.starts_at).getTime() !== expected.startsAtMs ||
                    new Date(row.ends_at).getTime() !== expected.endsAtMs ||
                    row.location !== expected.location
                ) {
                    throw new Error(
                        `Konflik snapshot dataset DS pada event_periods.id=${expected.csvId} (${row.id}): data periode event di database berbeda dengan CSV (kemungkinan ID CSV bergeser/di-renumber).`
                    );
                }
            }
        }

        for (const ep of dataset.eventPeriods) {
            const periodUuid = periodIdMap.get(ep.csvId);
            const eventUuid = eventIdMap.get(ep.eventCsvId);
            const { rowCount } = await client.query(
                `INSERT INTO public.event_periods (id, event_id, starts_at, ends_at, location)
                 VALUES ($1, $2, $3, $4, $5)
                 ON CONFLICT (id) DO NOTHING`,
                [periodUuid, eventUuid, ep.startsAt, ep.endsAt, ep.location]
            );
            if (rowCount > 0) {
                counters.event_periods.inserted += 1;
            } else {
                counters.event_periods.reused += 1;
            }
        }

        const saleIdMap = new Map();
        const expectedSaleByUuid = new Map();
        const allSaleUuids = [];
        for (const sale of dataset.sales) {
            const saleUuid = deriveImportUuid('sales', sale.csvId);
            const channelUuid = channelIdMap.get(sale.channelCsvId);
            const branchUuid = sale.branchCsvId ? branchIdMap.get(sale.branchCsvId) : null;
            const periodUuid = sale.periodCsvId ? periodIdMap.get(sale.periodCsvId) : null;
            saleIdMap.set(sale.csvId, saleUuid);
            allSaleUuids.push(saleUuid);
            expectedSaleByUuid.set(saleUuid, {
                csvId: sale.csvId,
                channelUuid,
                branchUuid,
                periodUuid,
                transactionDate: sale.transactionDate,
                totalCents: sale.totalCents,
            });
        }

        const existingSaleUuids = new Set();
        if (allSaleUuids.length > 0) {
            const { rows: existingSales } = await client.query(
                `SELECT id,
                        channel_id,
                        branch_id,
                        period_id,
                        to_char(transaction_date, 'YYYY-MM-DD') AS transaction_date,
                        total_amount
                 FROM public.sales
                 WHERE id = ANY($1::uuid[])`,
                [allSaleUuids]
            );

            for (const row of existingSales) {
                existingSaleUuids.add(row.id);
                const expected = expectedSaleByUuid.get(row.id);
                const dbTotalCents = moneyToCents(row.total_amount, 'sales.total_amount', {
                    maxIntegerDigits: MAX_TOTAL_MONEY_INTEGER_DIGITS,
                });
                if (
                    row.channel_id !== expected.channelUuid ||
                    (row.branch_id ?? null) !== expected.branchUuid ||
                    (row.period_id ?? null) !== expected.periodUuid ||
                    row.transaction_date !== expected.transactionDate ||
                    dbTotalCents !== expected.totalCents
                ) {
                    throw new Error(
                        `Konflik snapshot dataset DS pada sales.id=${expected.csvId} (${row.id}): data transaksi di database berbeda dengan CSV (kemungkinan ID CSV bergeser/di-renumber). Jangan menimpa langsung di atas snapshot lama.`
                    );
                }
            }
        }

        if (existingSaleUuids.size > 0) {
            const existingSaleList = [...existingSaleUuids];
            const { rows: existingItems } = await client.query(
                `SELECT id,
                        sale_id,
                        product_id,
                        quantity,
                        unit_price,
                        unit_hpp,
                        subtotal,
                        hpp_total
                 FROM public.sale_items
                 WHERE sale_id = ANY($1::uuid[])`,
                [existingSaleList]
            );

            const existingItemsById = new Map();
            const dbItemCountBySaleUuid = new Map();
            for (const row of existingItems) {
                existingItemsById.set(row.id, row);
                dbItemCountBySaleUuid.set(row.sale_id, (dbItemCountBySaleUuid.get(row.sale_id) || 0) + 1);
            }

            const csvItemCountBySaleUuid = new Map();
            for (const item of dataset.saleItems) {
                const saleUuid = saleIdMap.get(item.saleCsvId);
                if (!existingSaleUuids.has(saleUuid)) {
                    continue;
                }
                csvItemCountBySaleUuid.set(saleUuid, (csvItemCountBySaleUuid.get(saleUuid) || 0) + 1);
                const itemUuid = deriveImportUuid('sale_items', `${item.saleCsvId}:${item.productCode}`);
                const productUuid = productIdByCode.get(item.productCode);
                const dbItem = existingItemsById.get(itemUuid);

                if (
                    !dbItem ||
                    dbItem.sale_id !== saleUuid ||
                    dbItem.product_id !== productUuid ||
                    Number(dbItem.quantity) !== item.quantity ||
                    moneyToCents(dbItem.unit_price, 'sale_items.unit_price') !==
                        moneyToCents(item.unitPrice, 'sale_items.unit_price') ||
                    moneyToCents(dbItem.unit_hpp, 'sale_items.unit_hpp') !==
                        moneyToCents(item.unitHpp, 'sale_items.unit_hpp') ||
                    moneyToCents(dbItem.subtotal, 'sale_items.subtotal', {
                        maxIntegerDigits: MAX_TOTAL_MONEY_INTEGER_DIGITS,
                    }) !==
                        moneyToCents(item.subtotal, 'sale_items.subtotal', {
                            maxIntegerDigits: MAX_TOTAL_MONEY_INTEGER_DIGITS,
                        }) ||
                    moneyToCents(dbItem.hpp_total, 'sale_items.hpp_total', {
                        maxIntegerDigits: MAX_TOTAL_MONEY_INTEGER_DIGITS,
                    }) !==
                        moneyToCents(item.hppTotal, 'sale_items.hpp_total', {
                            maxIntegerDigits: MAX_TOTAL_MONEY_INTEGER_DIGITS,
                        })
                ) {
                    throw new Error(
                        `Konflik snapshot dataset DS pada sale_items (${item.saleCsvId}:${item.productCode}): rincian item di database berbeda dengan CSV (kemungkinan ID CSV bergeser/di-renumber).`
                    );
                }
            }

            for (const saleUuid of existingSaleUuids) {
                if ((dbItemCountBySaleUuid.get(saleUuid) || 0) !== (csvItemCountBySaleUuid.get(saleUuid) || 0)) {
                    const expectedSale = expectedSaleByUuid.get(saleUuid);
                    throw new Error(
                        `Konflik snapshot dataset DS pada sales.id=${expectedSale?.csvId} (${saleUuid}): jumlah item di database berbeda dengan CSV.`
                    );
                }
            }
        }

        for (let offset = 0; offset < dataset.sales.length; offset += BATCH_INSERT_SIZE) {
            const chunk = dataset.sales.slice(offset, offset + BATCH_INSERT_SIZE);
            const ids = [];
            const entryModes = [];
            const entryReasons = [];
            const channelIds = [];
            const branchIds = [];
            const periodIds = [];
            const transactionDates = [];
            const paymentMethods = [];
            const totalAmounts = [];

            for (const sale of chunk) {
                const saleUuid = saleIdMap.get(sale.csvId);

                let entryMode;
                let entryReason;
                let paymentMethod;
                if (sale.channelKind === 'EVENT') {
                    entryMode = 'OWNER_EVENT_BACKFILL';
                    entryReason = 'Import historis penjualan event (DS dataset)';
                    paymentMethod = 'TUNAI';
                } else if (sale.channelKind === 'CONSIGNMENT') {
                    entryMode = 'OWNER_MANUAL';
                    entryReason = 'Import historis konsinyasi Transmart (DS dataset)';
                    paymentMethod = 'TRANSFER';
                } else {
                    entryMode = 'OWNER_MANUAL';
                    entryReason = `Import historis penjualan ${sale.channelKind} (DS dataset)`;
                    paymentMethod = sale.channelKind === 'DIRECT' ? 'TUNAI' : 'TRANSFER';
                }

                ids.push(saleUuid);
                entryModes.push(entryMode);
                entryReasons.push(entryReason);
                channelIds.push(channelIdMap.get(sale.channelCsvId));
                branchIds.push(sale.branchCsvId ? branchIdMap.get(sale.branchCsvId) : null);
                periodIds.push(sale.periodCsvId ? periodIdMap.get(sale.periodCsvId) : null);
                transactionDates.push(sale.transactionDate);
                paymentMethods.push(paymentMethod);
                totalAmounts.push(sale.totalAmount);
            }

            const { rowCount } = await client.query(
                `INSERT INTO public.sales (
                    id,
                    entry_mode,
                    entry_reason,
                    channel_id,
                    branch_id,
                    period_id,
                    transaction_date,
                    transaction_at,
                    timing_basis,
                    payment_method,
                    total_amount,
                    status,
                    created_by
                 )
                 SELECT
                    u.id,
                    u.entry_mode,
                    u.entry_reason,
                    u.channel_id,
                    u.branch_id,
                    u.period_id,
                    u.transaction_date,
                    NULL,
                    'DATE_ONLY'::public.timing_basis,
                    u.payment_method::public.payment_method,
                    u.total_amount,
                    'POSTED'::public.financial_status,
                    $10::uuid
                 FROM UNNEST(
                    $1::uuid[],
                    $2::text[],
                    $3::text[],
                    $4::uuid[],
                    $5::uuid[],
                    $6::uuid[],
                    $7::date[],
                    $8::text[],
                    $9::numeric[]
                 ) AS u(
                    id,
                    entry_mode,
                    entry_reason,
                    channel_id,
                    branch_id,
                    period_id,
                    transaction_date,
                    payment_method,
                    total_amount
                 )
                 ON CONFLICT (id) DO NOTHING`,
                [
                    ids,
                    entryModes,
                    entryReasons,
                    channelIds,
                    branchIds,
                    periodIds,
                    transactionDates,
                    paymentMethods,
                    totalAmounts,
                    actor.id,
                ]
            );
            counters.sales.inserted += rowCount;
            counters.sales.reused += chunk.length - rowCount;
        }

        for (let offset = 0; offset < dataset.saleItems.length; offset += BATCH_INSERT_SIZE) {
            const chunk = dataset.saleItems.slice(offset, offset + BATCH_INSERT_SIZE);
            const ids = [];
            const saleIds = [];
            const productIds = [];
            const quantities = [];
            const unitPrices = [];
            const unitHpps = [];
            const subtotals = [];
            const hppTotals = [];
            const priceHistoryIds = [];

            for (const item of chunk) {
                const itemUuid = deriveImportUuid('sale_items', `${item.saleCsvId}:${item.productCode}`);
                const productUuid = productIdByCode.get(item.productCode);
                ids.push(itemUuid);
                saleIds.push(saleIdMap.get(item.saleCsvId));
                productIds.push(productUuid);
                quantities.push(item.quantity);
                unitPrices.push(item.unitPrice);
                unitHpps.push(item.unitHpp);
                subtotals.push(item.subtotal);
                hppTotals.push(item.hppTotal);
                priceHistoryIds.push(priceHistoryIdByProductUuid.get(productUuid));
            }

            const { rowCount } = await client.query(
                `INSERT INTO public.sale_items (
                    id,
                    sale_id,
                    product_id,
                    snackbox_id,
                    quantity,
                    unit_price,
                    unit_hpp,
                    packaging_cost_per_package,
                    subtotal,
                    hpp_total,
                    product_price_history_id,
                    snackbox_version_id,
                    hpp_basis,
                    composition_basis
                 )
                 SELECT
                    u.id,
                    u.sale_id,
                    u.product_id,
                    NULL,
                    u.quantity,
                    u.unit_price,
                    u.unit_hpp,
                    0.00,
                    u.subtotal,
                    u.hpp_total,
                    u.product_price_history_id,
                    NULL,
                    $10::text,
                    NULL
                 FROM UNNEST(
                    $1::uuid[],
                    $2::uuid[],
                    $3::uuid[],
                    $4::int4[],
                    $5::numeric[],
                    $6::numeric[],
                    $7::numeric[],
                    $8::numeric[],
                    $9::uuid[]
                 ) AS u(
                    id,
                    sale_id,
                    product_id,
                    quantity,
                    unit_price,
                    unit_hpp,
                    subtotal,
                    hpp_total,
                    product_price_history_id
                 )
                 ON CONFLICT (id) DO NOTHING`,
                [
                    ids,
                    saleIds,
                    productIds,
                    quantities,
                    unitPrices,
                    unitHpps,
                    subtotals,
                    hppTotals,
                    priceHistoryIds,
                    HPP_BASIS.INITIAL_FALLBACK,
                ]
            );
            counters.sale_items.inserted += rowCount;
            counters.sale_items.reused += chunk.length - rowCount;
        }

        const expenseCategoryIdMap = new Map();
        for (const cat of dataset.expenseCategories) {
            const deterministicId = deriveImportUuid('expense_categories', cat.csvId);
            const { rows: existing } = await client.query(
                `SELECT id, report_treatment
                 FROM public.expense_categories
                 WHERE id = $1 OR lower(name) = lower($2)
                 ORDER BY (id = $1) DESC, id ASC
                 LIMIT 1`,
                [deterministicId, cat.name]
            );
            if (existing[0]) {
                if (
                    existing[0].report_treatment !== null &&
                    cat.reportTreatment !== null &&
                    existing[0].report_treatment !== cat.reportTreatment
                ) {
                    throw new Error(
                        `Konflik report_treatment untuk kategori pengeluaran "${cat.name}": DB=${existing[0].report_treatment}, CSV=${cat.reportTreatment}.`
                    );
                }
                expenseCategoryIdMap.set(cat.csvId, existing[0].id);
                counters.expense_categories.reused += 1;
            } else {
                await client.query(
                    `INSERT INTO public.expense_categories (id, name, is_active, report_treatment)
                     VALUES ($1, $2, true, $3)`,
                    [deterministicId, cat.name, cat.reportTreatment]
                );
                expenseCategoryIdMap.set(cat.csvId, deterministicId);
                counters.expense_categories.inserted += 1;
            }
        }

        const expectedExpenseByUuid = new Map();
        const allExpenseUuids = [];
        for (const exp of dataset.expenses) {
            const expUuid = deriveImportUuid('expenses', exp.csvId);
            allExpenseUuids.push(expUuid);
            expectedExpenseByUuid.set(expUuid, {
                csvId: exp.csvId,
                categoryUuid: expenseCategoryIdMap.get(exp.categoryCsvId),
                transactionDate: exp.transactionDate,
                amountCents: exp.amountCents,
                paymentMethod: exp.paymentMethod,
                description: exp.description,
            });
        }

        if (allExpenseUuids.length > 0) {
            const { rows: existingExpenses } = await client.query(
                `SELECT id,
                        category_id,
                        to_char(transaction_date, 'YYYY-MM-DD') AS transaction_date,
                        amount,
                        payment_method::text AS payment_method,
                        description
                 FROM public.expenses
                 WHERE id = ANY($1::uuid[])`,
                [allExpenseUuids]
            );

            for (const row of existingExpenses) {
                const expected = expectedExpenseByUuid.get(row.id);
                const dbAmountCents = moneyToCents(row.amount, 'expenses.amount', {
                    maxIntegerDigits: MAX_TOTAL_MONEY_INTEGER_DIGITS,
                });
                if (
                    row.category_id !== expected.categoryUuid ||
                    row.transaction_date !== expected.transactionDate ||
                    dbAmountCents !== expected.amountCents ||
                    row.payment_method !== expected.paymentMethod ||
                    (row.description ?? null) !== expected.description
                ) {
                    throw new Error(
                        `Konflik snapshot dataset DS pada expenses.id=${expected.csvId} (${row.id}): data pengeluaran di database berbeda dengan CSV (kemungkinan ID CSV bergeser/di-renumber). Jangan menimpa langsung di atas snapshot lama.`
                    );
                }
            }
        }

        for (let offset = 0; offset < dataset.expenses.length; offset += BATCH_INSERT_SIZE) {
            const chunk = dataset.expenses.slice(offset, offset + BATCH_INSERT_SIZE);
            const ids = [];
            const categoryIds = [];
            const transactionDates = [];
            const amounts = [];
            const paymentMethods = [];
            const descriptions = [];

            for (const exp of chunk) {
                ids.push(deriveImportUuid('expenses', exp.csvId));
                categoryIds.push(expenseCategoryIdMap.get(exp.categoryCsvId));
                transactionDates.push(exp.transactionDate);
                amounts.push(exp.amount);
                paymentMethods.push(exp.paymentMethod);
                descriptions.push(exp.description);
            }

            const { rowCount } = await client.query(
                `INSERT INTO public.expenses (
                    id,
                    category_id,
                    transaction_date,
                    amount,
                    payment_method,
                    description,
                    period_id,
                    branch_id,
                    status,
                    created_by
                 )
                 SELECT
                    u.id,
                    u.category_id,
                    u.transaction_date,
                    u.amount,
                    u.payment_method::public.payment_method,
                    u.description,
                    NULL,
                    NULL,
                    'POSTED'::public.financial_status,
                    $7::uuid
                 FROM UNNEST(
                    $1::uuid[],
                    $2::uuid[],
                    $3::date[],
                    $4::numeric[],
                    $5::text[],
                    $6::text[]
                 ) AS u(
                    id,
                    category_id,
                    transaction_date,
                    amount,
                    payment_method,
                    description
                 )
                 ON CONFLICT (id) DO NOTHING`,
                [
                    ids,
                    categoryIds,
                    transactionDates,
                    amounts,
                    paymentMethods,
                    descriptions,
                    actor.id,
                ]
            );
            counters.expenses.inserted += rowCount;
            counters.expenses.reused += chunk.length - rowCount;
        }

        const totalInserted = Object.values(counters).reduce((sum, c) => sum + c.inserted, 0);
        if (!dryRun && totalInserted > 0) {
            const batchEntityId = deriveImportUuid('import_batch', 'relational-v1');
            await client.query(
                `INSERT INTO public.audit_logs (
                    actor_id, action, entity_type, entity_id, before_data, after_data, reason, operation_id
                 )
                 VALUES ($1, 'DS_HISTORICAL_IMPORTED', 'SYSTEM', $2, NULL, $3::jsonb, $4, $5)`,
                [
                    actor.id,
                    batchEntityId,
                    JSON.stringify({ tables: counters, totals: dataset.totals }),
                    'Import dataset historis relasional Data Science',
                    crypto.randomUUID(),
                ]
            );
        }

        if (dryRun) {
            await client.query('ROLLBACK');
        } else {
            await client.query('COMMIT');
        }
        inTransaction = false;

        return {
            ok: true,
            dry_run: Boolean(dryRun),
            dataset_dir: dataset.datasetDir,
            actor_id: actor.id,
            tables: counters,
            totals: dataset.totals,
        };
    } catch (error) {
        if (inTransaction) {
            await client.query('ROLLBACK').catch((failure) => {
                rollbackError = failure;
            });
        }
        throw error;
    } finally {
        client.release(rollbackError);
    }
}

module.exports = {
    DEFAULT_DATASET_DIR,
    REQUIRED_FILES,
    OPTIONAL_EXPENSE_FILES,
    parseCsvText,
    deriveImportUuid,
    loadAndValidateDsRelationalDataset,
    importDsRelationalDataset,
};
