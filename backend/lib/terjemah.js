// Terjemahkan teks balon dengan model pilihan (UC-01, UC-04)

const { findModel, apiName, DEFAULT_MODEL } = require('./models');
const { mintaGemini, bacaJawaban, selamatkan, GeminiError } = require('./gemini');

const PERCOBAAN = 2;
const JEDA_SIBUK_MS = 2000;

// Terjemahkan, pakai model cadangan bila gagal
async function translateTexts(texts, opsi = {}) {
  const m = findModel(opsi.model || DEFAULT_MODEL);
  if (!m) throw new GeminiError('BAD_REQUEST', 'Model terjemahan tidak dikenal');
  try {
    return await terjemahkanDengan(m, texts, opsi);
  } catch (e) {
    const c = ['OVERLOADED', 'GEMINI_UNREACHABLE', 'QUOTA'].includes(e.code) && m.cadangan && findModel(m.cadangan);
    if (!c) throw e;
    console.log(`${m.label} gagal (${e.message}), dicoba dengan ${c.label}`);
    return terjemahkanDengan(c, texts, opsi);
  }
}

// Terjemahkan dengan satu model, ulangi bila gagal
async function terjemahkanDengan(m, texts, { src = 'auto', tgt = 'en', fetchFn = fetch, tunggu } = {}) {
  const minta = mintaGemini;
  const api = apiName(m);
  const jeda = tunggu || ((ms) => new Promise((r) => setTimeout(r, ms)));

  const rapikan = (hasil) => hasil.map((t, i) => ({
    text: (t && t.text && String(t.text).trim()) || texts[i],
    type: (t && t.text && String(t.text).trim() && t.type) || 'dialog'
  }));
  let cadangan = null;
  let sibukDiulang = false;
  for (let ke = 1; ; ke++) {
    let jawaban;
    try {
      jawaban = await minta(texts, { src, tgt, api, fetchFn, thinking: m.thinking });
    } catch (e) {
      if (e.code !== 'OVERLOADED' || sibukDiulang) throw e;
      sibukDiulang = true;
      console.log(`${m.label}: ${e.message}, diulang sekali setelah ${JEDA_SIBUK_MS / 1000} detik`);
      await jeda(JEDA_SIBUK_MS);
      ke--;
      continue;
    }
    const { raw, finishReason } = jawaban;
    try {
      return rapikan(bacaJawaban(raw, texts.length));
    } catch (e) {
      if (e.code !== 'BAD_RESPONSE') throw e;
      console.log(`${m.label} percobaan ${ke}: ${e.message} | finishReason=${finishReason} | panjang ${raw.length} | awal: ${JSON.stringify(raw.slice(0, 120))} | akhir: ${JSON.stringify(raw.slice(-120))}`);
      const s = selamatkan(raw, texts.length);
      if (s && (!cadangan || s.filter(Boolean).length > cadangan.filter(Boolean).length)) cadangan = s;
      if (ke >= PERCOBAAN) {
        if (!cadangan) throw e;
        console.log(`${m.label}: JSON rusak, ${cadangan.filter(Boolean).length} dari ${texts.length} teks diselamatkan (sisanya ditampilkan teks asli)`);
        return rapikan(cadangan);
      }
    }
  }
}

module.exports = { translateTexts };
