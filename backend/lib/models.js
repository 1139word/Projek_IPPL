// Daftar model terjemahan (UC-04 Memilih Model Terjemahan) dan biaya credit-nya.
// Satu-satunya sumber data model di backend: credit.js mengambil biaya dari sini,
// terjemah.js mengambil nama model API dan model cadangannya dari sini.
//
// id      = kode yang dikirim extension (disimpan di chrome.storage.sync).
// label   = nama yang tampil di popup (harus sama dengan extension/popup.js).
// api     = nama model di API penyedia. Bisa diganti lewat .env tanpa mengubah kode,
//           karena Google kadang mengganti atau mengalihkan nama model.
// cadangan = model lain yang dicoba otomatis bila server Google untuk model ini sedang penuh (HTTP 503).
// thinking = tingkat "berpikir" Gemini sebelum menjawab. Bawaan Google untuk 3.5 Flash (dialihkan ke
//           3.6 Flash) adalah medium, yang membuat satu halaman bisa 40 detik lebih.
//           Menerjemahkan balon tidak butuh penalaran panjang, jadi diminta 'low'.
const MODELS = [
  { id: 'flash-lite', label: 'Gemini 3.1 Flash-Lite', cost: 1, env: 'GEMINI_MODEL_FLASH_LITE', api: 'gemini-3.1-flash-lite', cadangan: 'flash' },
  { id: 'flash', label: 'Gemini 3.5 Flash', cost: 1, env: 'GEMINI_MODEL_FLASH', api: 'gemini-3.5-flash', thinking: 'low', cadangan: 'flash-lite' }
];

const DEFAULT_MODEL = 'flash-lite';

// Kode model lama. Extension versi lama atau pengaturan yang masih tersimpan di browser bisa
// mengirim kode ini; diarahkan ke model yang paling mirip. DeepSeek V4.1 Flash dan Gemini 3.1 Pro
// sudah dihapus (DeepSeek berbayar, Pro tidak punya kuota gratis), jadi ikut dialihkan.
const ALIAS = { std: 'flash-lite', adv: 'flash', deepseek: 'flash-lite', pro: 'flash' };

// Mengembalikan data model, atau null bila kode tidak dikenal.
function findModel(id) {
  const kode = Object.hasOwn(ALIAS, id) ? ALIAS[id] : id;
  return MODELS.find((m) => m.id === kode) || null;
}

// Nama model yang benar-benar dikirim ke API (nilai .env bila diisi).
function apiName(m) {
  return (process.env[m.env] || '').trim() || m.api;
}

module.exports = { MODELS, DEFAULT_MODEL, ALIAS, findModel, apiName };
