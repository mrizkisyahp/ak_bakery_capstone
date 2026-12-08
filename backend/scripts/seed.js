const { pool, validateDatabaseConfig } = require('../src/config/db');
const { hashPassword } = require('../src/utils/password.util');
const { isDevelopmentEnv } = require('../src/utils/env.util');

async function seedUsers(client) {
    const { rows: [result] } = await client.query(`
        SELECT EXISTS (
            SELECT 1
            FROM public.users
            WHERE role = 'SUPERADMIN'
        ) AS has_superadmin
    `);

    if (result.has_superadmin) {
        return 'Seed users dilewati karena akun superadmin sudah ada.';
    }

    const owner = {
        fullName: 'AdisKirani Bakery',
        username: 'AK Bakery',
        email: 'akbakery@gmail.com',
        password: 'password123',
        phoneNumber: '08123456789',
        address: 'Jl. H. Terin No. 43 A, RT.03/RW.03, Pangkalan Jati Baru, Kec. Cinere, Kota Depok, Jawa Barat 16542',
    };

    const passwordHash = await hashPassword(owner.password);

    await client.query(
        `INSERT INTO public.users (
        full_name,
        username,
        email,
        password,
        phone_number,
        address,
        role,
        must_change_password
    )
    VALUES ($1, $2, $3, $4, $5, $6, 'SUPERADMIN', true)`,
        [
            owner.fullName,
            owner.username,
            owner.email,
            passwordHash,
            owner.phoneNumber,
            owner.address,
        ]
    );

    return 'Akun superadmin berhasil dibuat.';
}

async function seedExpenseCategories(client) {
    const { rows: [regRow] } = await client.query(
        `SELECT to_regclass('public.expense_categories') IS NOT NULL AS has_expense_categories`
    );

    if (!regRow || !regRow.has_expense_categories) {
        return 'Seed kategori pengeluaran dilewati karena tabel belum dimigrasi.';
    }

    const { rowCount } = await client.query(
        `INSERT INTO public.expense_categories (name, is_active, report_treatment)
         VALUES ('Lain-lain', true, NULL)
         ON CONFLICT ((lower(name))) DO NOTHING`
    );

    if (rowCount === 0) {
        return 'Seed kategori pengeluaran dilewati karena kategori "Lain-lain" sudah ada.';
    }

    return 'Kategori pengeluaran default "Lain-lain" berhasil dibuat.';
}

async function seed() {
    if (!isDevelopmentEnv(process.env)) {
        throw new Error('Seed bawaan hanya boleh dijalankan pada environment dev lokal.');
    }

    validateDatabaseConfig();

    const client = await pool.connect();
    const messages = [];
    let rollbackError;

    try {
        await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');

        await client.query("SET LOCAL lock_timeout = '30s'");
        await client.query('SELECT pg_advisory_xact_lock($1)', [982347103]);

        messages.push(await seedUsers(client));
        messages.push(await seedExpenseCategories(client));

        await client.query('COMMIT');
    } catch (error) {
        await client.query('ROLLBACK').catch((failure) => {
            rollbackError = failure;
        });
        throw error;
    } finally {
        client.release(rollbackError);
    }

    for (const message of messages) {
        console.log(message);
    }
}

async function main() {
    try {
        await seed();
    } finally {
        await pool.end();
    }
}

main().catch((error) => {
    const code = error.code ? `(${error.code})` : '';
    console.error('Seed gagal.', error.message, code);

    if (process.env.MIGRATION_DEBUG === '1') {
        if (error.detail) console.error('Detail', error.detail);
        if (error.hint) console.error('Hint', error.hint);
        if (error.position) console.error('Posisi karakter', error.position);
    }

    process.exitCode = 1;
});