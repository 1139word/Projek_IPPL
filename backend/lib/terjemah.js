// Menerjemahkan semua teks balon satu gambar dengan model yang dipilih pengguna (UC-04).
// Data model (nama API, model cadangan) diambil dari models.js, permintaan ke Google lewat gemini.js.

const { findModel, apiName, DEFAULT_MODEL } = require('./models');
const { mintaGemini, bacaJawaban, selamatkan, GeminiError } = require('./gemini');

// Jawaban kadang tidak berbentuk JSON yang sah (terpotong, kosong, atau formatnya meleset),
// padahal permintaan yang sama berhasil bila diulang. Karena itu jawaban yang tidak terbaca diulang
// sekali. Server yang sedang penuh (OVERLOADED) juga diulang sekali setelah jeda singkat.
// Error lain (API key, kuota, model) tidak diulang karena hasilnya pasti sama.
const PERCOBAAN = 2;
const JEDA_SIBUK_MS = 2000;

// Bila server Google untuk model pilihan tetap penuh setelah diulang, atau tidak menjawab
// sampai batas waktu (GEMINI_UNREACHABLE), model cadangannya
// (Flash-Lite <-> 3.5 Flash) dicoba sekali. Biaya keduanya sama (1 credit), jadi pengguna tidak dirugikan.
async function translateTexts(texts, opsi = {}) {
  const m = findModel(opsi.model || DEFAULT_MODEL);
  if (!m) throw new GeminiError('BAD_REQUEST', 'Model terjemahan tidak dikenal');
  try {
    return await terjemahkanDengan(m, texts, opsi);
  } catch (e) {
    const c = ['OVERLOADED', 'GEMINI_UNREACHABLE'].includes(e.code) && m.cadangan && findModel(m.cadangan);
    if (!c) throw e;
    console.log(`${m.label} gagal (${e.message}), dicoba dengan ${c.label}`);
    return terjemahkanDengan(c, texts, opsi);
  }
}

async function terjemahkanDengan(m, texts, { src = 'auto', tgt = 'en', fetchFn = fetch, tunggu } = {}) {
  const minta = mintaGemini;
  const api = apiName(m);
  const jeda = tunggu || ((ms) => new Promise((r) => setTimeout(r, ms)));

  // Kalau ada yang kosong, tampilkan teks asli sebagai dialog.
  const rapikan = (hasil) => hasil.map((t, i) => ({
    text: (t && t.text && String(t.text).trim()) || texts[i],
    type: (t && t.text && String(t.text).trim() && t.type) || 'dialog'
  }));
  let cadangan = null; // hasil terbaik dari jawaban rusak, dipakai bila semua percobaan gagal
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
      ke--; // percobaan karena server sibuk tidak dihitung sebagai jawaban rusak
      continue;
    }
    const { raw, finishReason } = jawaban;
    try {
      return rapikan(bacaJawaban(raw, texts.length));
    } catch (e) {
      if (e.code !== 'BAD_RESPONSE') throw e;
      // Catat penyebabnya agar bisa dianalisis: finishReason MAX_TOKENS/length = terpotong, SAFETY = diblokir.
      // Bagian akhir ikut dicatat karena kerusakan JSON sering ada di tengah/akhir, bukan di awal.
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
