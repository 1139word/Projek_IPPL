// Popup pengaturan extension (UC-02, UC-04, UC-06, UC-07, UC-08)
const LANGS = [
  ['ja', 'Jepang'], ['en', 'Inggris'], ['id', 'Indonesia'], ['ko', 'Korea'],
  ['zh-CN', 'Mandarin (Sederhana)'], ['zh-TW', 'Mandarin (Tradisional)'],
  ['es', 'Spanyol'], ['fr', 'Prancis'], ['de', 'Jerman'],
  ['ru', 'Rusia'], ['th', 'Thailand'], ['vi', 'Vietnam']
];
const OPTIONS = {
  src: [['auto', 'Deteksi otomatis']].concat(LANGS),
  tgt: LANGS,
  model: [
    ['flash-lite', 'Gemini 3.1 Flash-Lite', '1 credit'],
    ['flash', 'Gemini 3.5 Flash', '1 credit']
  ]
};
const DEFAULTS = { src: 'auto', tgt: 'en', model: 'flash-lite' };
const MODEL_LAMA = { std: 'flash-lite', adv: 'flash', deepseek: 'flash-lite', pro: 'flash' };
let state = { ...DEFAULTS };
let savedTimer = null;
const $ = (sel, root = document) => root.querySelector(sel);

// Pindah tampilan popup
function show(view) {
  for (const id of ['vLogin', 'vMain', 'vHabis', 'vPaket']) $('#' + id).hidden = id !== view;
  $('#btnBeliSaldo').hidden = view !== 'vMain';
  $('#msg').textContent = '';
}

// Tampilkan saldo credit (UC-02)
function renderCredit(c) {
  if (!c) return;
  $('#creditText').textContent = `${c.left} credit`;
  $('#creditText').classList.toggle('zero', c.left === 0);
  if (c.left === 0) { if (!$('#vMain').hidden) show('vHabis'); }
  else if (!$('#vHabis').hidden) show('vMain');
}

// Nama pilihan dropdown
function labelOf(key, value) {
  const o = OPTIONS[key].find((x) => x[0] === value);
  return o ? o[1] : value;
}
// Tutup semua dropdown
function closeAll() {
  document.querySelectorAll('.dd').forEach((d) => (d.hidden = true));
  document.querySelectorAll('.sel').forEach((s) => s.classList.remove('open'));
  document.querySelectorAll('.caret').forEach((c) => (c.textContent = '▾'));
}
// Gambar isi dropdown
function render() {
  document.querySelectorAll('.wrap').forEach((wrap) => {
    const key = wrap.dataset.key;
    $('.val', wrap).textContent = labelOf(key, state[key]);
    const dd = $('.dd', wrap);
    dd.textContent = '';
    for (const o of OPTIONS[key]) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ddi' + (o[0] === state[key] ? ' on' : '');
      b.setAttribute('role', 'option');
      const left = document.createElement('span');
      left.textContent = o[1];
      const right = document.createElement('span');
      right.className = key === 'model' ? 'sub' : '';
      right.textContent = key === 'model' ? o[2] : o[0] === state[key] ? '✓' : '';
      b.append(left, right);
      b.addEventListener('click', () => choose(key, o[0]));
      dd.appendChild(b);
    }
  });
}
// Simpan pilihan pengguna
function choose(key, value) {
  closeAll();
  $('#msg').textContent = '';
  state[key] = value;
  chrome.storage.sync.set({ [key]: value }).then(() => {
    const el = $('#saved');
    el.textContent = '✓ Tersimpan';
    clearTimeout(savedTimer);
    savedTimer = setTimeout(() => (el.textContent = ''), 1800);
  });
  render();
}

document.querySelectorAll('.wrap').forEach((wrap) => {
  $('.sel', wrap).addEventListener('click', (e) => {
    e.stopPropagation();
    const dd = $('.dd', wrap);
    const wasHidden = dd.hidden;
    closeAll();
    if (wasHidden) {
      dd.hidden = false;
      $('.sel', wrap).classList.add('open');
      $('.caret', wrap).textContent = '▴';
      const on = $('.ddi.on', dd);
      if (on) on.scrollIntoView({ block: 'nearest' });
    }
  });
});
document.addEventListener('click', closeAll);

const AVATAR_DEFAULT = $('#av').innerHTML;

// Tampilkan akun yang login
function renderAkun(session) {
  const user = session && session.user;
  const av = $('#av');
  $('#akunInfo').hidden = !user;
  $('#tglRow').hidden = !user;
  $('#creditBox').hidden = !user;
  if (user) {
    if (!['vMain', 'vHabis', 'vPaket'].some((id) => !$('#' + id).hidden)) show('vMain');
    renderCredit(user.credit);
    $('#akunEmail').textContent = user.email;
    av.title = user.email;
    av.setAttribute('aria-label', user.email);
    if (user.picture) {
      const img = document.createElement('img');
      img.src = user.picture;
      img.alt = '';
      img.referrerPolicy = 'no-referrer';
      av.replaceChildren(img);
    } else {
      av.innerHTML = AVATAR_DEFAULT;
    }
    $('#tos').textContent = '';
  } else {
    show('vLogin');
    av.innerHTML = AVATAR_DEFAULT;
    av.title = 'Belum login';
    av.setAttribute('aria-label', 'Belum login');
    $('#tos').textContent = 'Kami hanya menerima email dan foto profil akun Google Anda.';
  }
}

$('#btnLogin').addEventListener('click', async () => {
  const b = $('#btnLogin');
  b.disabled = true;
  b.textContent = 'Menunggu Google…';
  $('#msg').textContent = '';
  const res = await chrome.runtime.sendMessage({ type: 'login' });
  b.disabled = false;
  b.textContent = 'Masuk dengan Google';
  if (!res.ok) $('#msg').textContent = res.message;
});
$('#btnLogout').addEventListener('click', () => chrome.runtime.sendMessage({ type: 'logout' }));

// Sakelar tombol terjemah aktif/nonaktif
function renderTgl(on) {
  $('#tgl').classList.toggle('on', on);
  $('#tgl').setAttribute('aria-checked', String(on));
  $('#tglNote').textContent = on ? 'Matikan saat tidak membaca komik' : 'Mati di semua halaman';
}
$('#tgl').addEventListener('click', () => {
  const on = !$('#tgl').classList.contains('on');
  renderTgl(on);
  chrome.storage.sync.set({ enabled: on });
});
chrome.storage.sync.get({ enabled: true }).then((v) => renderTgl(v.enabled !== false));

// Daftar paket credit (UC-07)
const rupiah = (n) => 'Rp ' + Number(n).toLocaleString('id-ID');

// Kartu satu paket credit (UC-07, UC-08)
function kartuPaket(p) {
  const card = document.createElement('div');
  card.className = 'card paket';
  const kiri = document.createElement('div');
  const nama = document.createElement('b');
  nama.textContent = `${p.credits} credit`;
  const harga = document.createElement('div');
  harga.className = 'pr';
  harga.textContent = rupiah(p.price);
  kiri.append(nama, harga);
  const beli = document.createElement('button');
  beli.type = 'button';
  beli.className = 'btn mini';
  beli.textContent = 'Beli';
  beli.setAttribute('aria-label', `Beli ${p.credits} credit seharga ${rupiah(p.price)}`);
  beli.addEventListener('click', () => {
    chrome.tabs.create({ url: chrome.runtime.getURL('beli.html') + '?paket=' + encodeURIComponent(p.id) });
    window.close();
  });
  card.append(kiri, beli);
  return card;
}

// Buka layar paket credit (UC-07)
async function bukaPaket() {
  show('vPaket');
  const res = await chrome.runtime.sendMessage({ type: 'packages' });
  if (!res || !res.ok) {
    $('#paketList').replaceChildren();
    $('#msg').textContent = (res && res.message) || 'Daftar paket tidak bisa diambil dari server.';
    return;
  }
  if (!res.packages.length) {
    $('#paketList').replaceChildren();
    $('#msg').textContent = 'Belum ada paket credit yang dijual.';
    return;
  }
  $('#paketList').replaceChildren(...res.packages.map(kartuPaket));
}

document.querySelectorAll('.beli').forEach((b) => b.addEventListener('click', bukaPaket));
// Buka halaman unggah (UC-06)
$('#btnUnggah').addEventListener('click', () => {
  chrome.tabs.create({ url: chrome.runtime.getURL('unggah.html') });
  window.close();
});
$('#btnKembali').addEventListener('click', async () => {
  const { session } = await chrome.storage.local.get('session');
  show('vMain');
  renderCredit(session && session.user && session.user.credit);
});
$('#btnTutup').addEventListener('click', () => window.close());

// Tombol ganti tema (FR-36)
function renderTema() {
  const ke = temaIT.sekarang() === 'siang' ? 'malam' : 'siang';
  $('#btnTema').title = `Ganti ke tema ${ke}`;
  $('#btnTema').setAttribute('aria-label', `Ganti ke tema ${ke}`);
}
$('#btnTema').addEventListener('click', () => { temaIT.ganti(); renderTema(); });
renderTema();

// Muat data awal
(async () => {
  const { session } = await chrome.storage.local.get('session');
  renderAkun(session);
  const s = await chrome.storage.sync.get(DEFAULTS);
  state = { ...DEFAULTS, ...s };
  if (!OPTIONS.model.some((o) => o[0] === state.model)) {
    state.model = MODEL_LAMA[state.model] || DEFAULTS.model;
    chrome.storage.sync.set({ model: state.model });
  }
  render();
  chrome.runtime.sendMessage({ type: 'me' });
})();
chrome.storage.onChanged.addListener((ch, area) => {
  if (area === 'local' && ch.session) renderAkun(ch.session.newValue);
});
