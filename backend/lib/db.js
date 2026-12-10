// Koneksi MySQL

const mysql = require('mysql2/promise');

const pool = mysql.createPool({
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME || 'image_translator',
  connectionLimit: 10,
  timezone: 'Z',
  dateStrings: false,
  ssl: process.env.DB_SSL === '1' ? { minVersion: 'TLSv1.2', rejectUnauthorized: true } : undefined
});

module.exports = { pool };
