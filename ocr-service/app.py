"""Pintu masuk layanan OCR saat dijalankan di Vercel (Python, tanpa framework).

Vercel mencari variabel `app` di file app.py lalu menjalankannya sebagai fungsi. `app` di sini adalah
aplikasi WSGI kecil yang memanggil `proses_ocr` dari server.py, jadi logika OCR-nya sama persis
dengan yang dijalankan di laptop (python server.py). File ini TIDAK dipakai di laptop.

    GET  /health  -> {"ok": true}
    POST /ocr     -> sama dengan server.py (badan JSON {image, lang}, header X-OCR-Token)
"""
import json

from server import proses_ocr


def app(environ, start_response):
    metode = environ.get("REQUEST_METHOD", "GET")
    jalur = environ.get("PATH_INFO", "/")
    if metode == "POST" and jalur.rstrip("/") in ("/ocr", "/api/ocr", ""):
        panjang = int(environ.get("CONTENT_LENGTH") or 0)
        status, isi = proses_ocr(environ["wsgi.input"].read(panjang), environ.get("HTTP_X_OCR_TOKEN", ""))
    elif metode == "GET" and jalur.rstrip("/") in ("/health", ""):
        status, isi = 200, {"ok": True}
    else:
        status, isi = 404, {"message": "Tidak ditemukan"}
    data = json.dumps(isi, ensure_ascii=False).encode("utf-8")
    teks = {200: "200 OK", 400: "400 Bad Request", 403: "403 Forbidden", 404: "404 Not Found"}.get(status, "500 Internal Server Error")
    start_response(teks, [("Content-Type", "application/json; charset=utf-8"), ("Content-Length", str(len(data)))])
    return [data]
