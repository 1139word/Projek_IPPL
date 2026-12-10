// Daftar model terjemahan dan biayanya (UC-04)
const MODELS = [
  { id: 'flash-lite', label: 'Gemini 3.1 Flash-Lite', cost: 1, env: 'GEMINI_MODEL_FLASH_LITE', api: 'gemini-3.1-flash-lite', cadangan: 'flash' },
  { id: 'flash', label: 'Gemini 3.5 Flash', cost: 1, env: 'GEMINI_MODEL_FLASH', api: 'gemini-3.5-flash', thinking: 'low', cadangan: 'flash-lite' }
];

const DEFAULT_MODEL = 'flash-lite';

const ALIAS = { std: 'flash-lite', adv: 'flash', deepseek: 'flash-lite', pro: 'flash' };

// Cari model
function findModel(id) {
  const kode = Object.hasOwn(ALIAS, id) ? ALIAS[id] : id;
  return MODELS.find((m) => m.id === kode) || null;
}

// Nama model di API
function apiName(m) {
  return (process.env[m.env] || '').trim() || m.api;
}

module.exports = { MODELS, DEFAULT_MODEL, ALIAS, findModel, apiName };
