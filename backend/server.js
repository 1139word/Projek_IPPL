// Server backend: akun, credit, pembelian, dan penerjemahan (UC-01, UC-02, UC-07, UC-08, UC-09, UC-10)

const express = require('express');
const { translateImage } = require('./lib/pipeline');
const { loginWithGoogle, userFromSession, logout, publicUser } = require('./lib/auth');
const { userStore } = require('./lib/auth-store');
const { verifyGoogleToken } = require('./lib/google');
const { checkCredit, chargeCredit } = require('./lib/credit');
const { findModel, DEFAULT_MODEL } = require('./lib/models');
const labelModel = (id) => (findModel(id) || { label: id }).label;
const { daftarPaket, buatPesanan, cekPesanan, publicOrder } = require('./lib/pembelian');
const { orderStore } = require('./lib/order-store');
const midtrans = require('./lib/midtrans');

const app = express();
app.use(express.json({ limit: '25mb' }));

// Izin akses dari extension (CORS)
app.use((req, res, next) => {
  res.set('Access-Control-Allow-Origin', '*');
  res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization, ngrok-skip-browser-warning');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

app.get('/health', (req, res) => res.json({ ok: true }));

// Ambil token sesi dari header
function bearerToken(req) {
  const h = req.get('Authorization') || '';
  return h.startsWith('Bearer ') ? h.slice(7) : null;
}

// Kirim jawaban gagal
function kirimGagal(res, e) {
  const dariDb = typeof e.code === 'string' && (e.code.startsWith('ER_') || e.code === 'ECONNREFUSED');
  const code = dariDb ? 'DB_ERROR' : e.code || 'ERROR';
  const message = dariDb ? 'Database tidak bisa diakses (cek MySQL dan backend/.env)' : e.message;
  console.log(`GAGAL [${code}] ${e.message}`);
  res.status(e.status || 500).json({ code, message });
}

// Wajib login
async function requireLogin(req, res, next) {
  try {
    const user = await userFromSession(bearerToken(req), { store: userStore });
    if (!user) return res.status(401).json({ code: 'NOT_LOGGED_IN', message: 'Silakan login dengan akun Google' });
    req.user = user;
    next();
  } catch (e) {
    kirimGagal(res, e);
  }
}

// Login Google (UC-09, UC-10)
app.post('/api/auth/google', async (req, res) => {
  try {
    const hasil = await loginWithGoogle((req.body || {}).accessToken, { store: userStore, verifyGoogleToken });
    console.log(`LOGIN ${hasil.user.email}`);
    res.json(hasil);
  } catch (e) {
    kirimGagal(res, e);
  }
});

// Data akun dan saldo credit (UC-02)
app.get('/api/me', requireLogin, async (req, res) => {
  let user = req.user;
  try {
    let bertambah = false;
    for (const pending of await orderStore.findPendingOrders(user.id)) {
      const { order, credited } = await cekPesanan(user, pending.order_id, depsPembelian);
      if (credited) {
        console.log(`CREDIT +${order.credits} ${user.email} (pesanan ${order.order_id}, dicek dari popup)`);
        bertambah = true;
      }
    }
    if (bertambah) user = await userFromSession(bearerToken(req), { store: userStore });
  } catch (e) {
    console.log(`Cek pesanan gagal: ${e.message}`);
  }
  res.json(publicUser(user));
});

// Daftar paket credit (UC-07)
app.get('/api/packages', async (req, res) => {
  try {
    res.json({ packages: await daftarPaket({ store: orderStore }) });
  } catch (e) {
    kirimGagal(res, e);
  }
});

// Logout
app.post('/api/auth/logout', async (req, res) => {
  try {
    await logout(bearerToken(req), { store: userStore });
    res.json({ ok: true });
  } catch (e) {
    kirimGagal(res, e);
  }
});

const depsPembelian = { store: orderStore, midtrans };

// Buat pesanan QRIS (UC-08)
app.post('/api/orders', requireLogin, async (req, res) => {
  try {
    const order = await buatPesanan(req.user, (req.body || {}).packageId, depsPembelian);
    console.log(`PESANAN ${order.order_id} ${req.user.email} ${order.credits} credit Rp ${order.amount}`);
    res.json(publicOrder(order));
  } catch (e) {
    kirimGagal(res, e);
  }
});

// Cek status pesanan (UC-08)
app.get('/api/orders/:id', requireLogin, async (req, res) => {
  try {
    const { order, credited } = await cekPesanan(req.user, req.params.id, depsPembelian);
    if (credited) console.log(`CREDIT +${order.credits} ${req.user.email} (pesanan ${order.order_id})`);
    const user = credited ? await userFromSession(bearerToken(req), { store: userStore }) : req.user;
    res.json({ order: publicOrder(order), user: publicUser(user) });
  } catch (e) {
    kirimGagal(res, e);
  }
});

// Ambil gambar QR (UC-08)
app.get('/api/orders/:id/qr', requireLogin, async (req, res) => {
  try {
    const order = await orderStore.findOrder(req.params.id);
    if (!order || order.user_id !== req.user.id || !order.qr_url) return res.status(404).json({ code: 'ORDER_NOT_FOUND', message: 'Pesanan tidak ditemukan' });
    const qr = await midtrans.ambilGambarQr(order.qr_url);
    res.set('Content-Type', qr.type).set('Cache-Control', 'no-store').send(qr.bytes);
  } catch (e) {
    kirimGagal(res, e);
  }
});

// Terjemahkan gambar (UC-01)
app.post('/api/translate', requireLogin, async (req, res) => {
  const { image, src, tgt, source = 'page' } = req.body || {};
  const model = (req.body && req.body.model) || DEFAULT_MODEL;
  try {
    checkCredit(req.user, model, { source });
    const result = await translateImage({ image, src, tgt, model });
    const user = await chargeCredit(req.user, model, { store: userStore });
    const m = result.meta;
    console.log(`OK  ${m.balloons} balon (sfx ${m.sfx}, watermark ${m.watermark}) | OCR ${m.ocrMs} ms (proses ${m.ocrProcessMs ?? '?'} ms) | ${labelModel(model)} ${m.translateMs} ms | ${src || 'auto'}->${tgt}${source === 'upload' ? ' (Unggah)' : ''} | ${user.email} sisa ${user.credit_left}`);
    if (process.env.LOG_DETAIL === '1') {
      for (const r of result.regions) console.log(`    [${r.type}] ${r.original}  =>  ${r.text}`);
    }
    res.json({ ...result, credit: publicUser(user).credit });
  } catch (e) {
    const status = e.status || (e.code === 'BAD_IMAGE' ? 400 : 502);
    console.log(`GAGAL [${e.code || 'ERROR'}] ${e.message}${e.detail ? `\n    (pesan asli: ${e.detail.slice(0, 400)})` : ''}`);
    res.status(status).json({ code: e.code || 'ERROR', message: e.message || 'Terjemahan gagal' });
  }
});

module.exports = app;

if (require.main === module) {
  const PORT = Number(process.env.PORT) || 3000;
  app.listen(PORT, () => {
    console.log(`Backend siap di http://localhost:${PORT}`);
    if (!process.env.GEMINI_API_KEY) console.log('Peringatan: GEMINI_API_KEY belum diisi di .env');
    if (!process.env.MIDTRANS_SERVER_KEY) console.log('Catatan: MIDTRANS_SERVER_KEY belum diisi di .env (pembelian paket credit belum bisa dipakai)');
    if (!process.env.GOOGLE_CLIENT_ID) console.log('Peringatan: GOOGLE_CLIENT_ID belum diisi di .env (login Google belum bisa dipakai)');
  });
}
