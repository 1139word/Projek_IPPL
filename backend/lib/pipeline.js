// Alur terjemahan satu gambar (UC-01)

const { runOcr } = require('./ocr');
const { groupLines } = require('./group');
const { translateTexts } = require('./terjemah');
const { DEFAULT_MODEL } = require('./models');

class PipelineError extends Error {
  constructor(code, message, status) { super(message); this.code = code; this.status = status; }
}

// OCR, kelompokkan, terjemahkan
async function translateImage({ image, src = 'auto', tgt = 'en', model = DEFAULT_MODEL }, deps = {}) {
  const ocr = deps.runOcr || runOcr;
  const translate = deps.translateTexts || translateTexts;
  if (!image || typeof image !== 'string') throw new PipelineError('BAD_REQUEST', 'Gambar tidak dikirim', 400);

  const t0 = Date.now();
  const hasilOcr = await ocr(image, src);
  const t1 = Date.now();

  const groups = groupLines(hasilOcr.lines || []);
  if (!groups.length) throw new PipelineError('NO_TEXT', 'Teks tidak ditemukan pada gambar', 422);

  const translations = await translate(groups.map((g) => g.text), { src, tgt, model });
  const t2 = Date.now();

  const W = hasilOcr.width, H = hasilOcr.height;
  const pecahan = (b) => [b[0] / W, b[1] / H, b[2] / W, b[3] / H].map((v) => Math.round(v * 10000) / 10000);
  const regions = groups.map((g, i) => {
    const t = translations[i];
    return {
      box: pecahan(g.box),
      ...(g.minBox ? { minBox: pecahan(g.minBox) } : {}),
      text: typeof t === 'string' ? t : t.text,
      type: typeof t === 'string' ? 'dialog' : t.type,
      original: g.text,
      dark: g.dark || false
    };
  });
  const sfx = regions.filter((r) => r.type === 'sfx').length;
  const watermark = regions.filter((r) => r.type === 'watermark').length;
  return { regions, meta: { ocrMs: t1 - t0, ocrProcessMs: hasilOcr.ms, translateMs: t2 - t1, balloons: regions.length, sfx, watermark, model, tgt } };
}

module.exports = { translateImage, PipelineError };
