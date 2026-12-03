// Tes aturan credit tanpa MySQL: penyimpanan diganti versi palsu di memori.
// Jalankan: npm test
const test = require('node:test');
const assert = require('node:assert');
const { checkCredit, chargeCredit } = require('../lib/credit');

const akun = (left, id = 1) => ({ id, credit_left: left });

// Meniru UPDATE ... SET credit_left = credit_left - ? WHERE id = ? AND credit_left >= ?
function storePalsu(users) {
  return {
    async useCredit(id, cost) {
      const u = users.find((x) => x.id === id);
      if (u.credit_left < cost) return false;
      u.credit_left -= cost;
      return true;
    }
  };
}

test('biaya dua model: Gemini 3.1 Flash-Lite dan Gemini 3.5 Flash masing-masing 1 credit', () => {
  assert.strictEqual(checkCredit(akun(10), 'flash-lite'), 1);
  assert.strictEqual(checkCredit(akun(1), 'flash'), 1);
});

test('kode model lama (std/adv, deepseek/pro yang sudah dihapus) masih diterima dan diarahkan ke model 1 credit', () => {
  assert.strictEqual(checkCredit(akun(10), 'std'), 1);
  assert.strictEqual(checkCredit(akun(10), 'adv'), 1);
  assert.strictEqual(checkCredit(akun(1), 'deepseek'), 1);
  assert.strictEqual(checkCredit(akun(1), 'pro'), 1);
});

test('asal permintaan: halaman situs dan halaman unggah boleh untuk semua akun, lainnya ditolak', () => {
  assert.strictEqual(checkCredit(akun(10), 'std', { source: 'page' }), 1);
  assert.strictEqual(checkCredit(akun(10), 'std', { source: 'upload' }), 1);
  assert.throws(() => checkCredit(akun(10), 'std', { source: 'explorer' }), { code: 'BAD_REQUEST' }); // File Explorer sudah dihapus
  assert.throws(() => checkCredit(akun(10), 'std', { source: 'lain' }), { code: 'BAD_REQUEST', status: 400 });
});

test('credit kurang dari biaya ditolak sebelum menerjemahkan', () => {
  assert.throws(() => checkCredit(akun(0), 'flash-lite'), { code: 'NO_CREDIT', status: 402 });
  assert.throws(() => checkCredit(akun(0), 'flash'), { code: 'NO_CREDIT' });
});

test('saldo masih ada tetapi kurang dari biaya model: pesannya menyebut biaya dan sisa credit', () => {
  // Semua model saat ini 1 credit, jadi dipakai model uji 2 credit (sementara) agar cabang ini tetap teruji
  // bila nanti ada model dengan biaya lebih dari 1 credit.
  const { MODELS } = require('../lib/models');
  MODELS.push({ id: 'uji-2-credit', label: 'Model uji', cost: 2, env: 'X', api: 'x' });
  try {
    assert.throws(() => checkCredit(akun(1), 'uji-2-credit'), (e) => e.code === 'NO_CREDIT' && /butuh 2 credit, sisa 1/.test(e.message));
  } finally { MODELS.pop(); }
});

test('model yang tidak dikenal ditolak', () => {
  assert.throws(() => checkCredit(akun(10), 'gratis'), { code: 'BAD_REQUEST', status: 400 });
  assert.throws(() => checkCredit(akun(10), 'toString'), { code: 'BAD_REQUEST' }); // bukan model, walau ada di objek bawaan JS
});

test('credit dipotong sesuai biaya model', async () => {
  const users = [akun(10, 1), akun(100, 2)];
  const store = storePalsu(users);
  // Salinan, seperti req.user yang dibaca dari database sebelum dipotong.
  assert.strictEqual((await chargeCredit({ ...users[0] }, 'flash-lite', { store })).credit_left, 9);
  assert.strictEqual((await chargeCredit({ ...users[1] }, 'flash', { store })).credit_left, 99);
  assert.strictEqual(users[0].credit_left, 9);
});

test('dua terjemahan bersamaan dengan sisa 1 credit tidak membuat credit minus', async () => {
  const users = [akun(1)];
  const store = storePalsu(users);
  const dibaca = { ...users[0] }; // keduanya sudah lolos checkCredit dengan sisa 1
  await Promise.all([chargeCredit(dibaca, 'flash', { store }), chargeCredit(dibaca, 'flash', { store })]);
  assert.strictEqual(users[0].credit_left, 0);
});
