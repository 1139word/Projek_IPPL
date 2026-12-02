// Memanggil layanan OCR Python (folder ocr-service/).

class OcrError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

// lang = bahasa asal ('ko' memakai model Korea di layanan OCR; selain itu model bawaan).
async function runOcr(imageBase64, lang = 'auto') {
  const url = process.env.OCR_URL || 'http://127.0.0.1:5001/ocr';
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      // OCR_TOKEN: kata sandi bersama backend <-> layanan OCR. Wajib bila OCR berjalan di internet (Vercel),
      // supaya orang lain tidak bisa memakai layanan OCR kita secara langsung. Di laptop boleh kosong.
      headers: { 'Content-Type': 'application/json', ...(process.env.OCR_TOKEN ? { 'X-OCR-Token': process.env.OCR_TOKEN } : {}) },
      body: JSON.stringify({ image: imageBase64, lang }),
      signal: AbortSignal.timeout(Number(process.env.OCR_TIMEOUT_MS) || 90000)
    });
  } catch (e) {
    throw new OcrError('OCR_DOWN', 'Layanan OCR belum berjalan (jalankan: python server.py di folder ocr-service)');
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new OcrError(res.status === 400 ? 'BAD_IMAGE' : 'OCR_ERROR', body.message || 'OCR gagal');
  return body; // { width, height, lines: [{ text, box: [x, y, w, h], score }], ms }
}

module.exports = { runOcr, OcrError };
