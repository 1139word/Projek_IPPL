// Aturan credit per akun (UC-02, UC-05)

const { MODELS, findModel } = require('./models');

const COST = Object.fromEntries(MODELS.map((m) => [m.id, m.cost]));

class CreditError extends Error {
  constructor(code, message, status) { super(message); this.code = code; this.status = status; }
}

// Biaya satu model
function costOf(model) {
  const m = findModel(model);
  if (!m) throw new CreditError('BAD_REQUEST', 'Model terjemahan tidak dikenal', 400);
  return m.cost;
}

const SOURCES = ['page', 'upload'];

// Cek credit sebelum menerjemahkan
function checkCredit(user, model, { source = 'page' } = {}) {
  const cost = costOf(model);
  if (!SOURCES.includes(source)) throw new CreditError('BAD_REQUEST', 'Asal permintaan tidak dikenal', 400);
  if (user.credit_left < cost) {
    const pesan = user.credit_left > 0
      ? `Credit tidak cukup: model ini butuh ${cost} credit, sisa ${user.credit_left}. Pilih model 1 credit atau beli credit di popup Image Translator.`
      : 'Credit tidak cukup. Buka popup Image Translator untuk membeli credit.';
    throw new CreditError('NO_CREDIT', pesan, 402);
  }
  return cost;
}

// Potong credit setelah berhasil
async function chargeCredit(user, model, { store }) {
  const cost = costOf(model);
  const ok = await store.useCredit(user.id, cost);
  return { ...user, credit_left: ok ? user.credit_left - cost : user.credit_left };
}

module.exports = { COST, CreditError, costOf, checkCredit, chargeCredit };
