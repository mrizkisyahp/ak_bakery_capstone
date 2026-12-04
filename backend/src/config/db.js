const { Pool } = require('pg');
require('dotenv').config();

function validateDatabaseConfig() {
  if (process.env.DB_CONNECTION !== 'pgsql') {
    throw new Error('DB_CONNECTION harus diisi pgsql');
  }

  for (const name of ['DB_HOST', 'DB_DATABASE', 'DB_USERNAME']) {
    if (!process.env[name]?.trim()) {
      throw new Error(`${name} belum diisi.`);
    }
  }
}

const pool = new Pool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 5432),
  database: process.env.DB_DATABASE,
  user: process.env.DB_USERNAME,
  password: process.env.DB_PASSWORD,
  ssl: process.env.DB_SSL === 'true',
});

pool.on('connect', () => {
  console.log(' Connected to PostgreSQL Database');
});

pool.on('error', (err) => {
  console.error(' Unexpected error on idle PostgreSQL client:', err);
});

module.exports = {
  query: (text, params) => pool.query(text, params),
  pool,
  validateDatabaseConfig,
};

