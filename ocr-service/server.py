# Layanan OCR: membaca teks pada gambar beserta posisinya (UC-01)
import base64
import hmac
import json
import os
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import cv2
import numpy as np
from rapidocr import LangRec, ModelType, OCRVersion, RapidOCR

HOST, PORT = "127.0.0.1", 5001
OCR_TOKEN = os.environ.get("OCR_TOKEN", "")
FOLDER_MODEL = os.environ.get("OCR_MODEL_DIR") or ("/tmp/rapidocr-models" if os.environ.get("VERCEL") else "")
MIN_SCORE = 0.5
SKOR_SELAMATKAN = 0.1

print("Memuat model OCR... (pertama kali agak lama)")
engine = RapidOCR(params={"Global.log_level": "warning", "Global.text_score": SKOR_SELAMATKAN})
pembaca = RapidOCR(params={"Global.log_level": "warning", "Global.text_score": 0.0,
                           "Global.use_det": False, "Global.use_cls": False})
kunci_ocr = threading.Lock()

MODEL_BAHASA = {
    "ko": ("Korea", LangRec.KOREAN, False),
    "ru": ("Rusia", LangRec.ESLAV, False),
    "th": ("Thailand", LangRec.TH, False),
}
_mesin_bahasa = {}


# Siapkan folder model
def siapkan_folder_model():
    import rapidocr
    os.makedirs(FOLDER_MODEL, exist_ok=True)
    asal = os.path.join(os.path.dirname(rapidocr.__file__), "models")
    for nama in os.listdir(asal):
        tujuan = os.path.join(FOLDER_MODEL, nama)
        if not os.path.exists(tujuan):
            os.symlink(os.path.join(asal, nama), tujuan)


# Pilih mesin OCR sesuai bahasa
def mesin(lang):
    if lang not in MODEL_BAHASA:
        return engine, pembaca
    with kunci_ocr:
        if lang not in _mesin_bahasa:
            nama, jenis, pakai_cls = MODEL_BAHASA[lang]
            print(f"Memuat model OCR {nama}... (pertama kali mengunduh model)")
            dasar = {"Global.log_level": "warning", "Rec.lang_type": jenis,
                     "Rec.model_type": ModelType.MOBILE, "Rec.ocr_version": OCRVersion.PPOCRV5}
            if FOLDER_MODEL:
                siapkan_folder_model()
                dasar["Global.model_root_dir"] = FOLDER_MODEL
            _mesin_bahasa[lang] = (
                RapidOCR(params={**dasar, "Global.text_score": SKOR_SELAMATKAN, "Global.use_cls": pakai_cls}),
                RapidOCR(params={**dasar, "Global.text_score": 0.0, "Global.use_det": False, "Global.use_cls": False}),
            )
    return _mesin_bahasa[lang]


# Ubah base64 menjadi gambar
def decode_gambar(b64: str):
    data = base64.b64decode(b64)
    img = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)
    if img is None:
        try:
            from io import BytesIO
            from PIL import Image
            pil = Image.open(BytesIO(data)).convert("RGB")
            img = cv2.cvtColor(np.array(pil), cv2.COLOR_RGB2BGR)
        except Exception:
            raise ValueError("Format gambar tidak didukung")
    return img


PUTIH = 200
HITAM = 70
BALON_MAKS = 0.2
SOLIDITY_MIN = 0.8
ISI_MIN = 0.55
TEKS_RASIO_MAKS = 8
GARIS_MIN = 0.15
BUKA_HITAM = 15


# Cari balon pada satu mask
def _cari(gray, lines, mask, tepi_kontras):
    H, W = gray.shape
    mask = cv2.erode(mask, np.ones((3, 3), np.uint8), iterations=2)
    for ln in lines:
        x, y, w, h = (int(round(v)) for v in ln["box"])
        mask[max(y, 0):y + h, max(x, 0):x + w] = 1
    _, label, stats, _ = cv2.connectedComponentsWithStats(mask, connectivity=4)

    def label_of(ln):
        x, y, w, h = (int(round(v)) for v in ln["box"])
        return int(label[min(max(y + h // 2, 0), H - 1), min(max(x + w // 2, 0), W - 1)])

    luas_teks = {}
    for ln in lines:
        k = label_of(ln)
        luas_teks[k] = luas_teks.get(k, 0) + ln["box"][2] * ln["box"][3]
    cek = {}
    hasil = []
    for ln in lines:
        x, y, w, h = (int(round(v)) for v in ln["box"])
        k = label_of(ln)
        if k not in cek:
            cek[k] = None
            bx, by, bw, bh, luas = (int(v) for v in stats[k])
            if k and luas <= BALON_MAKS * W * H and luas <= TEKS_RASIO_MAKS * luas_teks[k] and bw < 0.9 * W and bh < 0.9 * H and luas / (bw * bh) >= ISI_MIN:
                p = 6
                x0, y0 = max(bx - p, 0), max(by - p, 0)
                area = (label[y0:by + bh + p, x0:bx + bw + p] == k).astype(np.uint8)
                kontur, _ = cv2.findContours(area, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
                selubung = cv2.contourArea(cv2.convexHull(max(kontur, key=cv2.contourArea)))
                tepi = cv2.dilate(area, np.ones((3, 3), np.uint8), iterations=4) - area
                abu = gray[y0:by + bh + p, x0:bx + bw + p][tepi > 0]
                garis = float(np.mean(tepi_kontras(abu))) if abu.size else 0.0
                if selubung > 0 and luas / selubung >= SOLIDITY_MIN and garis >= GARIS_MIN:
                    cek[k] = [bx, by, bw, bh]
        b = cek[k]
        hasil.append(b if b and b[2] * b[3] >= 1.3 * w * h else None)
    return hasil


# Deteksi balon putih dan balon hitam
def cari_balon(img, lines):
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    putih = _cari(gray, lines, (gray >= PUTIH).astype(np.uint8), lambda abu: abu < 120)
    pekat = cv2.morphologyEx((gray <= HITAM).astype(np.uint8), cv2.MORPH_OPEN,
                             cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (BUKA_HITAM, BUKA_HITAM)))
    hitam = _cari(gray, lines, pekat, lambda abu: abu > 150)
    for ln, bp, bh in zip(lines, putih, hitam):
        x, y, w, h = (int(round(v)) for v in ln["box"])
        gelap = bh is not None and float(np.median(gray[max(y, 0):y + h, max(x, 0):x + w])) < 100
        ln["bubble"] = bh if gelap else bp
        ln["dark"] = gelap
    return lines


# Baca ulang baris berskor rendah
def baca_ulang(pembaca, img, x1, y1, x2, y2):
    p = int(0.15 * min(x2 - x1, y2 - y1)) + 4
    potong = img[max(y1 - p, 0):y2 + p, max(x1 - p, 0):x2 + p]
    terbaik = ("", 0.0)
    for k in (5, 7):
        c = cv2.medianBlur(potong, k)
        if c.shape[0] > 1.5 * c.shape[1]:
            c = cv2.rotate(c, cv2.ROTATE_90_COUNTERCLOCKWISE)
        r = pembaca(c)
        if r.txts and float(r.scores[0]) > terbaik[1]:
            terbaik = (str(r.txts[0]), float(r.scores[0]))
    return terbaik


POTONG_TINGGI = 1200
TUMPANG = 200


# Jalankan OCR, gambar sangat panjang dipotong
def jalankan_ocr(engine, img):
    h, w = img.shape[:2]
    if h <= POTONG_TINGGI + TUMPANG or h <= 2 * w:
        with kunci_ocr:
            r = engine(img)
        return [] if r.boxes is None else list(zip(r.boxes, r.txts, r.scores))
    hasil = []
    langkah = POTONG_TINGGI - TUMPANG
    for atas in range(0, h - TUMPANG, langkah):
        bawah = min(atas + POTONG_TINGGI, h)
        dari = 0 if atas == 0 else atas + TUMPANG / 2
        sampai = h if bawah >= h else bawah - TUMPANG / 2
        with kunci_ocr:
            r = engine(img[atas:bawah])
        if r.boxes is not None:
            for box, text, score in zip(r.boxes, r.txts, r.scores):
                box = [[float(px), float(py) + atas] for px, py in box]
                tengah = (min(p[1] for p in box) + max(p[1] for p in box)) / 2
                if dari <= tengah < sampai:
                    hasil.append((box, text, score))
        if bawah >= h:
            break
    return hasil


# Baca teks beserta posisi dan balonnya
def baca_teks(img, lang="auto"):
    engine, pembaca = mesin(lang)
    lines = []
    for box, text, score in jalankan_ocr(engine, img):
        xs = [p[0] for p in box]
        ys = [p[1] for p in box]
        x, y = float(min(xs)), float(min(ys))
        if float(score) < MIN_SCORE:
            with kunci_ocr:
                text, score = baca_ulang(pembaca, img, int(x), int(y), int(max(xs)), int(max(ys)))
            if score < MIN_SCORE or sum(ch.isalpha() for ch in text) < 2:
                continue
        if not str(text).strip():
            continue
        lines.append({
            "text": str(text),
            "box": [x, y, float(max(xs)) - x, float(max(ys)) - y],
            "score": round(float(score), 3),
        })
    return cari_balon(img, lines)


# Proses satu permintaan /ocr
def proses_ocr(data: bytes, token: str = ""):
    if OCR_TOKEN and not hmac.compare_digest(token, OCR_TOKEN):
        return 403, {"message": "Token OCR salah"}
    try:
        body = json.loads(data or b"{}")
        mulai = time.time()
        img = decode_gambar(body["image"])
        h, w = img.shape[:2]
        lines = baca_teks(img, str(body.get("lang") or "auto"))
        ms = int((time.time() - mulai) * 1000)
        print(f"OCR {w}x{h}: {len(lines)} baris, {ms} ms")
        return 200, {"width": w, "height": h, "lines": lines, "ms": ms}
    except (KeyError, ValueError) as e:
        return 400, {"message": str(e) or "Permintaan tidak valid"}
    except Exception as e:
        print("Error OCR:", repr(e))
        return 500, {"message": "OCR gagal: " + str(e)}


# Server HTTP lokal
class Handler(BaseHTTPRequestHandler):
    timeout = 10

    def _kirim(self, status, body):
        data = json.dumps(body, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.path == "/health":
            self._kirim(200, {"ok": True})
        else:
            self._kirim(404, {"message": "Tidak ditemukan"})

    def do_POST(self):
        if self.path != "/ocr":
            return self._kirim(404, {"message": "Tidak ditemukan"})
        panjang = int(self.headers.get("Content-Length", 0))
        self._kirim(*proses_ocr(self.rfile.read(panjang), self.headers.get("X-OCR-Token", "")))

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    print(f"Layanan OCR siap di http://{HOST}:{PORT}/ocr")
    ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()
