// Service worker: perantara extension dengan backend (UC-01, UC-06, UC-07, UC-08, UC-09, UC-10)
const MOCK = false;
const API_BASE = 'https://magazine-reapprove-dragonfly.ngrok-free.dev';
const HEADER_NGROK = { 'ngrok-skip-browser-warning': '1' };
const API_URL = API_BASE + '/api/translate';

const DEFAULTS = { src: 'auto', tgt: 'en', model: 'flash-lite' };
const MODEL_IDS = ['flash-lite', 'flash'];
const MODEL_LAMA = { std: 'flash-lite', adv: 'flash', deepseek: 'flash-lite', pro: 'flash' };
// Validasi kode model
function modelSah(m) {
  return MODEL_IDS.includes(m) ? m : MODEL_LAMA[m] || DEFAULTS.model;
}

// Ambil pengaturan pengguna
async function getSettings() {
  const s = await chrome.storage.sync.get(DEFAULTS);
  return { ...DEFAULTS, ...s, model: modelSah(s.model) };
}

const ATURAN_REFERER = 1;
// Pasang header Referer untuk unduhan gambar
async function setReferer(imageUrl, pageUrl) {
  if (!chrome.declarativeNetRequest || !pageUrl || !/^https?:/.test(pageUrl)) return;
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [ATURAN_REFERER],
    addRules: [{
      id: ATURAN_REFERER,
      priority: 1,
      action: {
        type: 'modifyHeaders',
        requestHeaders: [{ header: 'referer', operation: 'set', value: new URL(pageUrl).origin + '/' }]
      },
      condition: {
        requestDomains: [new URL(imageUrl).hostname],
        tabIds: [chrome.tabs.TAB_ID_NONE],
        resourceTypes: ['xmlhttprequest', 'other']
      }
    }]
  });
}

// Unduh gambar menjadi base64
async function imageToBase64(url, pageUrl) {
  if (url && url.startsWith('data:')) return url.slice(url.indexOf(',') + 1);
  if (!url || url.startsWith('blob:')) throw new Error('Alamat gambar tidak bisa diunduh dari extension');
  try { await setReferer(url, pageUrl); } catch (e) { console.warn('Aturan Referer gagal dipasang:', e); }
  const res = await fetch(url);
  if (!res.ok) throw new Error('Gambar tidak bisa diunduh');
  const buf = await res.arrayBuffer();
  let bin = '';
  const bytes = new Uint8Array(buf);
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

// Hasil contoh untuk mode MOCK
function mockResult(settings) {
  return {
    regions: [
      { box: [0.08, 0.06, 0.32, 0.1], text: '[Contoh] Teks terjemahan 1' },
      { box: [0.55, 0.3, 0.34, 0.12], text: '[Contoh] Teks terjemahan 2' },
      { box: [0.12, 0.72, 0.4, 0.1], text: '[Contoh] Teks terjemahan 3' }
    ],
    meta: { tgt: settings.tgt, model: settings.model }
  };
}

// Ubah buffer menjadi base64
function bufferToBase64(buf) {
  let bin = '';
  const bytes = new Uint8Array(buf);
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

// Potret layar lalu potong area gambar
async function captureCrop(windowId, rect, dpr) {
  const dataUrl = await chrome.tabs.captureVisibleTab(windowId, { format: 'png' });
  const bmp = await createImageBitmap(await (await fetch(dataUrl)).blob());
  const sx = Math.max(0, Math.round(rect.l * dpr));
  const sy = Math.max(0, Math.round(rect.t * dpr));
  const sw = Math.min(bmp.width - sx, Math.round((rect.r - rect.l) * dpr));
  const sh = Math.min(bmp.height - sy, Math.round((rect.b - rect.t) * dpr));
  if (sw < 16 || sh < 16) throw new Error('Area gambar terlalu kecil');
  const scale = Math.min(2, Math.max(1, 1400 / Math.max(sw, sh)));
  const canvas = new OffscreenCanvas(Math.round(sw * scale), Math.round(sh * scale));
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  const blob = await canvas.convertToBlob({ type: 'image/png' });
  return bufferToBase64(await blob.arrayBuffer());
}

const MAKS_KIRIM = 3000000;

// Kecilkan gambar sebelum dikirim
async function kecilkanGambar(b64) {
  if (b64.length <= MAKS_KIRIM) return b64;
  const bmp = await createImageBitmap(await (await fetch('data:application/octet-stream;base64,' + b64)).blob());
  let skala = 1;
  for (let i = 0; i < 6; i++) {
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(bmp.width * skala)), Math.max(1, Math.round(bmp.height * skala)));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const hasil = bufferToBase64(await (await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.92 })).arrayBuffer());
    if (hasil.length <= MAKS_KIRIM) return hasil;
    skala *= Math.sqrt(MAKS_KIRIM / hasil.length) * 0.95;
  }
  throw new Error('Gambar terlalu besar');
}

const PESAN_LOGIN = 'Silakan masuk dulu: klik ikon Image Translator di toolbar, lalu "Masuk dengan Google".';

// Kirim gambar ke backend untuk diterjemahkan (UC-01)
async function sendToBackend(image, session, source = 'page') {
  const settings = await getSettings();
  try {
    image = await kecilkanGambar(image);
  } catch (e) {
    return { ok: false, code: 'BAD_IMAGE', message: 'Gambar terlalu besar atau tidak bisa dibaca.' };
  }
  try {
    const res = await fetch(API_URL, {
      method: 'POST',
      headers: { ...HEADER_NGROK, 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.token },
      body: JSON.stringify({ image, src: settings.src, tgt: settings.tgt, model: settings.model, source })
    });
    const data = await res.json();
    if (res.status === 401) {
      await chrome.storage.local.remove('session');
      return { ok: false, code: 'NOT_LOGGED_IN', message: PESAN_LOGIN };
    }
    if (!res.ok) return { ok: false, code: data.code || 'ERROR', message: data.message || 'Terjemahan gagal' };
    const kini = await getSession();
    if (data.credit && kini && kini.token === session.token) {
      await chrome.storage.local.set({ session: { ...kini, user: { ...kini.user, credit: data.credit } } });
    }
    return { ok: true, ...data };
  } catch (e) {
    return { ok: false, code: 'NETWORK', message: 'Server belum berjalan. Jalankan backend (npm start) dan layanan OCR.' };
  }
}

// Panggil API backend
async function callApi(method, path, { body, token } = {}) {
  const headers = { ...HEADER_NGROK };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = 'Bearer ' + token;
  const res = await fetch(API_BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

// Ambil sesi tersimpan
async function getSession() {
  const { session } = await chrome.storage.local.get('session');
  return session || null;
}

// Ambil token Google
async function googleToken(interactive) {
  const r = await chrome.identity.getAuthToken({ interactive });
  return typeof r === 'string' ? r : r && r.token;
}

// Login Google (UC-09, UC-10)
async function login() {
  let gToken;
  try {
    gToken = await googleToken(true);
  } catch (e) {
    return { ok: false, message: 'Login Google dibatalkan atau ditolak: ' + e.message };
  }
  try {
    let r = await callApi('POST', '/api/auth/google', { body: { accessToken: gToken } });
    if (r.data.code === 'GOOGLE_TOKEN_INVALID') {
      await chrome.identity.removeCachedAuthToken({ token: gToken });
      gToken = await googleToken(true);
      r = await callApi('POST', '/api/auth/google', { body: { accessToken: gToken } });
    }
    if (r.status !== 200) return { ok: false, code: r.data.code, message: r.data.message || 'Login gagal' };
    await chrome.storage.local.set({ session: { token: r.data.token, user: r.data.user } });
    return { ok: true, user: r.data.user };
  } catch (e) {
    return { ok: false, code: 'NETWORK', message: 'Server belum berjalan. Jalankan backend (npm start).' };
  }
}

// Logout akun
async function logoutAkun() {
  const session = await getSession();
  await chrome.storage.local.remove('session');
  if (session) await callApi('POST', '/api/auth/logout', { token: session.token }).catch(() => {});
  try {
    const t = await googleToken(false);
    if (t) await chrome.identity.removeCachedAuthToken({ token: t });
  } catch (e) { }
  return { ok: true };
}

// Perbarui data akun dan credit
async function refreshMe() {
  const session = await getSession();
  if (!session) return null;
  try {
    const r = await callApi('GET', '/api/me', { token: session.token });
    if (r.status === 401) {
      await chrome.storage.local.remove('session');
      return null;
    }
    if (r.status === 200) {
      const baru = { ...session, user: r.data };
      await chrome.storage.local.set({ session: baru });
      return baru;
    }
  } catch (e) { }
  return session;
}

const PESAN_SERVER = 'Server tidak bisa dihubungi. Pastikan backend menyala.';

// Ambil daftar paket credit (UC-07)
async function daftarPaket() {
  try {
    const r = await callApi('GET', '/api/packages');
    if (r.status === 200) return { ok: true, packages: r.data.packages };
    return { ok: false, message: 'Daftar paket tidak bisa diambil dari server.' };
  } catch (e) {
    return { ok: false, message: PESAN_SERVER };
  }
}

// Buat pesanan QRIS (UC-08)
async function pesananBaru(packageId) {
  const session = await getSession();
  if (!session) return { ok: false, code: 'NOT_LOGGED_IN', message: PESAN_LOGIN };
  try {
    const r = await callApi('POST', '/api/orders', { token: session.token, body: { packageId } });
    if (r.status === 200) return { ok: true, order: r.data };
    return { ok: false, code: r.data.code, message: r.data.message || 'Pesanan tidak bisa dibuat.' };
  } catch (e) {
    return { ok: false, code: 'SERVER_DOWN', message: PESAN_SERVER };
  }
}

// Cek status pesanan (UC-08)
async function statusPesanan(orderId) {
  const session = await getSession();
  if (!session) return { ok: false, code: 'NOT_LOGGED_IN', message: PESAN_LOGIN };
  try {
    const r = await callApi('GET', '/api/orders/' + encodeURIComponent(orderId), { token: session.token });
    if (r.status !== 200) return { ok: false, code: r.data.code, message: r.data.message };
    await chrome.storage.local.set({ session: { ...session, user: r.data.user } });
    return { ok: true, order: r.data.order, user: r.data.user };
  } catch (e) {
    return { ok: false, code: 'SERVER_DOWN', message: PESAN_SERVER };
  }
}

// Ambil gambar QR (UC-08)
async function gambarQr(orderId) {
  const session = await getSession();
  if (!session) return { ok: false, code: 'NOT_LOGGED_IN', message: PESAN_LOGIN };
  try {
    const res = await fetch(`${API_BASE}/api/orders/${encodeURIComponent(orderId)}/qr`, { headers: { ...HEADER_NGROK, Authorization: 'Bearer ' + session.token } });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      return { ok: false, message: d.message || 'Gambar QR tidak bisa diambil.' };
    }
    const blob = await res.blob();
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return { ok: true, dataUrl: `data:${blob.type || 'image/png'};base64,${btoa(bin)}` };
  } catch (e) {
    return { ok: false, message: PESAN_SERVER };
  }
}

// Tentukan asal permintaan (UC-06)
function asalPermintaan(sender) {
  return sender && sender.url && sender.url.startsWith(chrome.runtime.getURL('unggah.html')) ? 'upload' : 'page';
}

// Terjemahkan satu gambar (UC-01)
async function translate(msg, pageUrl, source = 'page') {
  if (MOCK) {
    await new Promise((r) => setTimeout(r, 1200));
    return { ok: true, ...mockResult(await getSettings()) };
  }
  const session = await getSession();
  if (!session) return { ok: false, code: 'NOT_LOGGED_IN', message: PESAN_LOGIN };
  let image = msg.image;
  if (!image) {
    try {
      if (String(msg.imageUrl).startsWith('blob:')) throw new Error('blob');
      image = await imageToBase64(msg.imageUrl, pageUrl);
    } catch (e) {
      return { ok: false, code: 'IMAGE_FETCH', message: 'Gambar tidak bisa diambil dari situs ini (situs memblokir unduhan gambar). Coba gambar atau situs lain.' };
    }
  }
  return sendToBackend(image, session, source);
}

// Penerima pesan dari content script dan halaman extension
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg && msg.type === 'translate') {
    translate(msg, _sender.tab && _sender.tab.url, asalPermintaan(_sender)).then(sendResponse);
    return true;
  }
  if (msg && msg.type === 'login') {
    login().then(sendResponse);
    return true;
  }
  if (msg && msg.type === 'logout') {
    logoutAkun().then(sendResponse);
    return true;
  }
  if (msg && msg.type === 'packages') {
    daftarPaket().then(sendResponse);
    return true;
  }
  if (msg && msg.type === 'order-create') {
    pesananBaru(msg.packageId).then(sendResponse);
    return true;
  }
  if (msg && msg.type === 'order-status') {
    statusPesanan(msg.orderId).then(sendResponse);
    return true;
  }
  if (msg && msg.type === 'order-qr') {
    gambarQr(msg.orderId).then(sendResponse);
    return true;
  }
  if (msg && msg.type === 'me') {
    refreshMe().then(sendResponse);
    return true;
  }
  if (msg && msg.type === 'capture') {
    captureCrop(_sender.tab.windowId, msg.rect, msg.dpr)
      .then((image) => sendResponse({ ok: true, image }))
      .catch((e) => sendResponse({ ok: false, message: 'Gagal memotret gambar: ' + e.message }));
    return true;
  }
});
