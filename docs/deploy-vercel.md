# Menjalankan server di Vercel + TiDB Cloud (gratis, tanpa kartu)

Tujuan: backend dan OCR berjalan di internet, sehingga extension dari Chrome Web Store tetap bisa dipakai
walaupun laptop mati. Cara di laptop (python server.py + npm start + ngrok) tetap bisa dipakai, tidak ada yang berubah.

```
Extension --HTTPS--> Vercel proyek 1 "backend" (Express, folder backend/)
                         |-- HTTPS + X-OCR-Token --> Vercel proyek 2 "ocr" (Python, folder ocr-service/, app.py)
                         |-- TLS --> TiDB Cloud Starter (database, kompatibel MySQL, port 4000)
                         \-- Gemini / Midtrans / Google
```

Kenapa dua proyek: backend (Node) dan OCR (Python) memakai bahasa berbeda; tiap proyek Vercel
menjalankan satu folder. Keduanya gratis di paket Hobby.

Batas Vercel Hobby yang perlu diingat:
- Badan permintaan maksimal 4,5 MB. Extension sudah mengecilkan gambar di atas ~2,2 MB sebelum dikirim
  (fungsi `kecilkanGambar` di background.js).
- Maksimal 5 menit per permintaan. Webtoon panjang dipotong per 1200 px di OCR (`jalankan_ocr`).
- Setelah sepi, permintaan pertama lebih lambat karena model OCR dimuat ulang.
- Model Korea/Rusia/Thai diunduh ke /tmp saat pertama dipakai (setiap kali server dingin).

## 1. Database: TiDB Cloud Starter

1. Daftar di https://tidbcloud.com (tanpa kartu). Buat cluster **Starter**, region **AWS N. Virginia (us-east-1)**
   (dekat dengan server Vercel yang bawaannya di Washington, D.C.).
2. Klik **Connect**: catat Host, Port (4000), User (`xxxx.root`), lalu **Generate Password** dan simpan.
3. Ekspor database dari laptop (PowerShell):

   ```
   & "C:\Program Files\MySQL\MySQL Server 8.4\bin\mysqldump.exe" -u root -p --databases image_translator --single-transaction --set-gtid-purged=OFF --no-tablespaces --result-file=image_translator.sql
   ```

4. Impor ke TiDB (ganti HOST dan USER; jalankan di folder yang sama dengan file .sql):

   ```
   & "C:\Program Files\MySQL\MySQL Server 8.4\bin\mysql.exe" -h HOST -P 4000 -u USER -p --ssl-mode=REQUIRED -e "source image_translator.sql"
   ```

5. Cek isinya: `... -e "SELECT COUNT(*) FROM image_translator.users"` harus sama dengan di laptop.

## 2. Vercel proyek "ocr"

1. Daftar di https://vercel.com dengan akun GitHub (paket **Hobby**).
2. **Add New > Project**, pilih repo `Projek_IPPL`.
3. **Root Directory**: `ocr-service`. **Framework Preset**: Other.
4. **Environment Variables**: `OCR_TOKEN` = teks acak panjang (buat sendiri, simpan).
5. Deploy. Catat alamatnya, misalnya `https://image-translator-ocr.vercel.app`.
   Cek di browser: `ALAMAT/health` harus `{"ok": true}`.

## 3. Vercel proyek "backend"

1. **Add New > Project**, repo yang sama.
2. **Root Directory**: `backend`. Framework Preset: Express (terdeteksi otomatis).
3. **Environment Variables**:

   | Nama | Isi |
   |---|---|
   | DB_HOST, DB_USER, DB_PASSWORD | dari TiDB |
   | DB_PORT | 4000 |
   | DB_NAME | image_translator |
   | DB_SSL | 1 |
   | OCR_URL | alamat proyek ocr + `/ocr` |
   | OCR_TOKEN | sama persis dengan proyek ocr |
   | OCR_TIMEOUT_MS | 240000 |
   | GEMINI_API_KEY, MIDTRANS_SERVER_KEY | sama dengan .env laptop |
   | MIDTRANS_PRODUCTION | 0 |
   | GOOGLE_CLIENT_ID | sama dengan .env laptop |
   | CREDIT_AWAL | 10 |

4. Deploy. Cek `ALAMAT/health` harus `{"ok":true}`.

## 4. Extension

1. Di `extension/background.js`, ganti `API_BASE` dengan alamat proyek backend.
2. Uji dulu dengan Load unpacked (login, terjemahkan, beli credit Sandbox).
3. Naikkan `version` di manifest.json (1.0.1), buat ZIP tanpa baris "key", unggah ke Chrome Web Store.

Log server: Vercel > proyek > **Logs** (paket Hobby menyimpan 1 jam terakhir).
