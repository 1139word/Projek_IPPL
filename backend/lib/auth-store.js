// Perintah SQL akun dan sesi (UC-09, UC-10)

const { pool } = require('./db');

const userStore = {
  // Cari akun berdasarkan ID Google
  async findUserByGoogleSub(sub) {
    const [rows] = await pool.query('SELECT * FROM users WHERE google_sub = ?', [sub]);
    return rows[0] || null;
  },

  // Buat akun baru
  async insertUser({ googleSub, email, pictureUrl, creditLeft }) {
    const [res] = await pool.query(
      'INSERT INTO users (google_sub, email, picture_url, credit_left) VALUES (?, ?, ?, ?)',
      [googleSub, email, pictureUrl, creditLeft]
    );
    const [rows] = await pool.query('SELECT * FROM users WHERE id = ?', [res.insertId]);
    return rows[0];
  },

  // Perbarui profil
  async updateProfile(userId, { email, pictureUrl }) {
    await pool.query('UPDATE users SET email = ?, picture_url = ? WHERE id = ?', [email, pictureUrl, userId]);
  },

  // Potong credit
  async useCredit(userId, cost) {
    const [res] = await pool.query(
      'UPDATE users SET credit_left = credit_left - ? WHERE id = ? AND credit_left >= ?',
      [cost, userId, cost]
    );
    return res.affectedRows === 1;
  },

  // Simpan sesi
  async insertSession({ tokenHash, userId, expiresAt }) {
    await pool.query('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)', [tokenHash, userId, expiresAt]);
  },

  // Cari sesi
  async findSession(tokenHash) {
    const [rows] = await pool.query(
      'SELECT s.expires_at AS session_expires_at, u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?',
      [tokenHash]
    );
    return rows[0] || null;
  },

  // Hapus sesi
  async deleteSession(tokenHash) {
    await pool.query('DELETE FROM sessions WHERE token_hash = ?', [tokenHash]);
  }
};

module.exports = { userStore };
