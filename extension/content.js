// Content script: tombol terjemah dan kotak hasil di atas gambar (UC-01, UC-06)
(() => {
  if (window !== window.top && (innerWidth < 500 || innerHeight < 400)) return;
  const MIN_SIZE = 250;
  const HALAMAN_UNGGAH = location.protocol === 'chrome-extension:' && location.pathname === '/unggah.html';
  let fab = null;
  let fabOn = false;
  let current = null;
  const sessions = new Map();
  const dismissed = new WeakSet();
  const cache = new Map();
  let settings = { src: 'auto', tgt: 'en', model: 'flash-lite' };
  chrome.storage.sync.get(settings).then((v) => { settings = { ...settings, ...v }; });
  chrome.storage.onChanged.addListener((ch) => {
    for (const k in ch) settings[k] = ch[k].newValue;
    if (ch.enabled) { enabled = ch.enabled.newValue !== false; if (!enabled) hideFab(); }
  });
  let enabled = true;
  chrome.storage.sync.get({ enabled: true }).then((v) => { enabled = v.enabled !== false; });
  const settingsKey = () => `${settings.src}|${settings.tgt}|${settings.model}`;
  let running = false;

  const isOurs = (el) => typeof el.className === 'string' && el.className.startsWith('it-');
  function bgUrl(el) {
    const m = /url\(["']?(.*?)["']?\)/.exec(getComputedStyle(el).backgroundImage || '');
    return m ? m[1] : '';
  }
  const big = (r) => r.width >= MIN_SIZE && r.height >= MIN_SIZE;
  // Cek elemen benar-benar terlihat
  const visibleEl = (el) => {
    if (typeof el.checkVisibility === 'function') {
      return el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true, opacityProperty: true, visibilityProperty: true });
    }
    for (let p = el; p && p.nodeType === 1; p = p.parentElement) {
      const st = getComputedStyle(p);
      if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) < 0.05) return false;
    }
    return true;
  };
  // Cek halaman punya gambar besar
  let hasImgCache = { t: 0, v: false };
  function pageHasImages() {
    const now = Date.now();
    if (now - hasImgCache.t < 1000) return hasImgCache.v;
    let v = false;
    for (const el of document.querySelectorAll('img,canvas')) {
      if (!isOurs(el) && big(el.getBoundingClientRect())) { v = true; break; }
    }
    hasImgCache = { t: now, v };
    return v;
  }
  // Cari elemen kembaran gambar transparan
  function bgTwin(img, els) {
    const r = img.getBoundingClientRect();
    const sama = (a, b) => Math.abs(a - b) <= 2;
    for (const p of els) {
      if (p === img || isOurs(p)) continue;
      const q = p.getBoundingClientRect();
      if (!sama(q.left, r.left) || !sama(q.top, r.top) || !sama(q.width, r.width) || !sama(q.height, r.height)) continue;
      const u = bgUrl(p);
      if (u && !u.startsWith('data:') && visibleEl(p)) return p;
    }
    return null;
  }
  // Cek latar belakang pekat
  function latarPekat(el) {
    const m = /^rgba?\(([^)]+)\)/.exec(getComputedStyle(el).backgroundColor || '');
    if (!m) return false;
    const a = m[1].split(/[\s,\/]+/).filter(Boolean).map(Number);
    return (a.length > 3 ? a[3] : 1) >= 0.5 && visibleEl(el);
  }
  const mediaBesar = (el) => ['IMG', 'CANVAS', 'VIDEO'].includes(el.tagName) && big(el.getBoundingClientRect()) && visibleEl(el);
  // Cek titik tertutup elemen lain
  function tertutupDi(target, x, y) {
    const els = document.elementsFromPoint(x, y);
    const i = els.indexOf(target);
    if (i < 0) return false;
    for (let k = 0; k < i; k++) {
      const el = els[k];
      if (isOurs(el) || target.contains(el)) continue;
      if (mediaBesar(el) || latarPekat(el)) return true;
    }
    return false;
  }
  // Cek gambar tertutup lapisan lain
  function tertutup(el) {
    const v = visibleRect(el);
    if (!v.ok) return false;
    const w = v.r - v.l, h = v.b - v.t;
    const titik = [[0.5, 0.5], [0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]];
    let n = 0;
    for (const [fx, fy] of titik) if (tertutupDi(el, v.l + w * fx, v.t + h * fy)) n++;
    return n >= 3;
  }

  // Posisi tombol di bawah navbar situs
  const atasCache = new WeakMap();
  function atasBebas(el, v) {
    const kini = performance.now();
    const c = atasCache.get(el);
    if (c && kini - c.t < 250 && c.vt === v.t) return c.y;
    const x = v.l + 12 + 17;
    const batas = v.t + (v.b - v.t) / 2;
    let y = v.t;
    for (let coba = v.t; coba + 46 <= batas; coba += 8) {
      if (!tertutupDi(el, x, coba + 13) && !tertutupDi(el, x, coba + 45)) { y = coba; break; }
    }
    atasCache.set(el, { t: kini, vt: v.t, y });
    return y;
  }

  // Cari gambar di bawah kursor
  function findTarget(x, y) {
    const els = document.elementsFromPoint(x, y);
    for (const el of els) {
      if (isOurs(el)) { if (el === fab) return 'fab'; continue; }
      if (el.tagName !== 'IMG' && el.tagName !== 'CANVAS') {
        if (latarPekat(el) && els.slice(els.indexOf(el) + 1).some((d) => !el.contains(d) && !d.contains(el) && mediaBesar(d))) return null;
        continue;
      }
      if (!big(el.getBoundingClientRect())) continue;
      if (el.tagName === 'IMG' && !(el.complete && el.naturalWidth >= MIN_SIZE)) continue;
      const t = visibleEl(el) ? el : el.tagName === 'IMG' ? bgTwin(el, els) : null;
      if (!t) continue;
      const v = visibleRect(t);
      if (v.ok && x >= v.l && x <= v.r && y >= v.t && y <= v.b) return t;
    }
    if (pageHasImages()) return null;
    for (const el of els) {
      if (isOurs(el) || el === document.body || el === document.documentElement) continue;
      const r = el.getBoundingClientRect();
      if (!big(r) || (r.width >= innerWidth * 0.9 && r.height >= innerHeight * 0.9)) continue;
      const u = bgUrl(el);
      if (u && !u.startsWith('data:') && visibleEl(el)) return el;
    }
    return null;
  }
  // Ambil alamat gambar
  function srcOf(el) {
    if (el.tagName === 'IMG') return el.currentSrc || el.src;
    if (el.tagName === 'CANVAS') { try { return el.toDataURL('image/png'); } catch (e) { return ''; } }
    return new URL(bgUrl(el), location.href).href;
  }

  // Hitung bagian gambar yang terlihat
  function visibleRect(el) {
    const full = el.getBoundingClientRect();
    let l = Math.max(full.left, 0), t = Math.max(full.top, 0);
    let r = Math.min(full.right, innerWidth), b = Math.min(full.bottom, innerHeight);
    for (let p = el.parentElement; p && p !== document.documentElement; p = p.parentElement) {
      const o = getComputedStyle(p);
      if (o.overflowX === 'visible' && o.overflowY === 'visible') continue;
      const pr = p.getBoundingClientRect();
      l = Math.max(l, pr.left); t = Math.max(t, pr.top);
      r = Math.min(r, pr.right); b = Math.min(b, pr.bottom);
    }
    return { full, l, t, r, b, ok: r - l > 8 && b - t > 8 };
  }
  // Atur posisi elemen
  function put(el, x, y, w, h) {
    el.style.left = x + 'px';
    el.style.top = y + 'px';
    if (w != null) { el.style.width = w + 'px'; el.style.height = h + 'px'; }
  }
  // Potong lapisan sesuai bagian terlihat
  function clipTo(el, v) {
    const f = v.full;
    el.style.clipPath = `inset(${Math.max(v.t - f.top, 0)}px ${Math.max(f.right - v.r, 0)}px ${Math.max(f.bottom - v.b, 0)}px ${Math.max(v.l - f.left, 0)}px)`;
  }

  // Cari ukuran huruf yang muat
  function ukuranMuat(box, span) {
    span.classList.remove('wrapany');
    const maxW = box.clientWidth - 8, maxH = box.clientHeight - 4;
    const muat = () => span.scrollWidth <= maxW + 1 && span.offsetHeight <= maxH;
    let lo = 7, hi = 28;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      box.style.fontSize = mid + 'px';
      if (muat()) lo = mid; else hi = mid - 1;
    }
    box.style.fontSize = lo + 'px';
    box._muat = muat();
    return lo;
  }
  const HURUF_MIN = 12, LANGKAH_TUMBUH = 6;
  const HURUF_BACA = 9, SKALA_MAKS = 1.9, SKALA_LANGKAH = 0.15;
  // Atur posisi kotak
  function setKotak(box, r) {
    box.style.left = r[0] * 100 + '%';
    box.style.top = r[1] * 100 + '%';
    box.style.width = r[2] * 100 + '%';
    box.style.height = r[3] * 100 + '%';
  }
  const bertumpuk = (a, b) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
  // Perbesar kotak dari titik tengah
  function besarkan(r, s) {
    const w = Math.min(1, r[2] * s), h = Math.min(1, r[3] * s);
    const x = Math.min(Math.max(0, r[0] + r[2] / 2 - w / 2), 1 - w);
    const y = Math.min(Math.max(0, r[1] + r[3] / 2 - h / 2), 1 - h);
    return [x, y, w, h];
  }
  // Sesuaikan ukuran teks di semua kotak
  function fitText(layer) {
    const semua = [...layer.children];
    for (const box of semua) {
      const span = box.firstChild;
      box.style.zIndex = '';
      let dasar = box._box;
      let ukuran;
      if (box._min) {
        const a = box._min, b = box._max;
        for (let k = 0; k <= LANGKAH_TUMBUH; k++) {
          const t = k / LANGKAH_TUMBUH;
          dasar = a.map((v, i) => v + (b[i] - v) * t);
          setKotak(box, dasar);
          ukuran = ukuranMuat(box, span);
          if (ukuran >= HURUF_MIN) break;
        }
      } else {
        setKotak(box, dasar);
        ukuran = ukuranMuat(box, span);
      }
      let kini = dasar;
      if (!box._muat || ukuran < HURUF_BACA) {
        const tetangga = semua.filter((o) => o !== box && !bertumpuk(dasar, o._box)).map((o) => o._box);
        for (let sk = 1 + SKALA_LANGKAH; sk <= SKALA_MAKS + 1e-9; sk += SKALA_LANGKAH) {
          const r = besarkan(dasar, sk);
          if (tetangga.some((q) => bertumpuk(r, q))) break;
          kini = r;
          setKotak(box, r);
          ukuran = ukuranMuat(box, span);
          if (box._muat && ukuran >= HURUF_BACA) break;
        }
      }
      if (!box._muat) {
        span.classList.add('wrapany');
        const h = Math.max(kini[3], Math.min(1, (span.offsetHeight + 8) / layer.clientHeight));
        const y = Math.min(Math.max(0, kini[1] + kini[3] / 2 - h / 2), 1 - h);
        setKotak(box, [kini[0], y, kini[2], h]);
        box.style.zIndex = '1';
      }
    }
  }

  const FULL = [[0, 0, 1, 1]];
  // Hitung bagian terlihat sebagai pecahan
  function visibleFrac(v) {
    const f = v.full;
    return [(v.l - f.left) / f.width, (v.t - f.top) / f.height, (v.r - f.left) / f.width, (v.b - f.top) / f.height];
  }
  // Hitung bagian yang belum diterjemahkan
  function uncovered(vf, covered) {
    let miss = 0;
    for (let i = 0; i < 10; i++) {
      for (let j = 0; j < 10; j++) {
        const x = vf[0] + ((i + 0.5) / 10) * (vf[2] - vf[0]);
        const y = vf[1] + ((j + 0.5) / 10) * (vf[3] - vf[1]);
        if (!covered.some((c) => x >= c[0] && x <= c[2] && y >= c[1] && y <= c[3])) miss++;
      }
    }
    return miss / 100;
  }
  // Cek perlu terjemahan lanjutan
  function needsMore(img) {
    const s = sessions.get(img);
    if (!s || !s.layer || !s.covered || s.load) return false;
    const v = visibleRect(img);
    return v.ok && uncovered(visibleFrac(v), s.covered) > 0.15;
  }
  // Gabungkan hasil lama dan baru
  function mergeRegions(oldR, newR) {
    const area = (b) => b[2] * b[3];
    const overlap = (a, b) => {
      const w = Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0]);
      const h = Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]);
      return w > 0 && h > 0 ? (w * h) / Math.min(area(a), area(b)) : 0;
    };
    const out = [...oldR];
    for (const n of newR) {
      const i = out.findIndex((o) => overlap(o.box, n.box) > 0.5);
      if (i < 0) out.push(n);
      else if (area(n.box) > area(out[i].box)) out[i] = n;
    }
    return out.sort((a, b) => a.box[1] - b.box[1]);
  }

  // Perbarui posisi tombol dan hasil
  function layout() {
    if (fabOn && current && (!sessions.has(current) || needsMore(current))) {
      const v = visibleRect(current);
      if (v.ok) { put(fab, v.l + 12, atasBebas(current, v) + 12); fab.classList.add('show'); } else fab.classList.remove('show');
    } else if (fab) fab.classList.remove('show');

    for (const s of [...sessions.values()]) {
      if (!s.img.isConnected) { removeSession(s); continue; }
      const v = visibleRect(s.img);
      const f = v.full;
      const kini = performance.now();
      if (!s.cek || kini - s.cek > 250) { s.cek = kini; s.tutup = tertutup(s.img); }
      const tampak = v.ok && !s.tutup;
      if (s.layer) {
        put(s.layer, f.left, f.top, f.width, f.height);
        clipTo(s.layer, v);
        s.layer.classList.toggle('hid', !tampak);
      }
      if (s.load) {
        put(s.load, v.l + 12, atasBebas(s.img, v) + 12);
        s.load.classList.toggle('hid', !tampak);
      }
      if (s.bar) {
        s.bar.style.display = tampak ? '' : 'none';
        put(s.bar, v.l + 12, v.b - s.bar.offsetHeight - 12);
        const over = lastPt && lastPt.x >= v.l && lastPt.x <= v.r && lastPt.y >= v.t && lastPt.y <= v.b;
        s.bar.classList.toggle('hid', !over);
      }
      if (s.err) put(s.err, v.l + 12, atasBebas(s.img, v) + 12);
      if (s.layer && (s.w !== f.width || s.h !== f.height)) {
        s.w = f.width; s.h = f.height;
        fitText(s.layer);
      }
    }
  }
  // Pembaruan tiap frame
  function loop() {
    layout();
    if (fabOn || sessions.size) requestAnimationFrame(loop); else running = false;
  }
  function start() { if (!running) { running = true; requestAnimationFrame(loop); } }

  // Buat tombol terjemah
  function ensureFab() {
    if (fab) return fab;
    fab = document.createElement('button');
    fab.className = 'it-fab';
    fab.type = 'button';
    fab.textContent = '文A';
    fab.title = 'Terjemahkan gambar';
    fab.addEventListener('click', (e) => { e.stopPropagation(); if (current) run(current); });
    document.body.appendChild(fab);
    return fab;
  }
  // Tampilkan dan sembunyikan tombol
  function showFab(el) { ensureFab(); current = el; fabOn = true; start(); }
  function hideFab() { fabOn = false; if (fab) fab.classList.remove('show'); }

  let debug = false;
  let dbgBox = null;
  addEventListener('keydown', (e) => {
    if (e.altKey && e.shiftKey && e.code === 'KeyD') {
      debug = !debug;
      if (!debug && dbgBox) { dbgBox.remove(); dbgBox = null; }
    }
  });
  // Kotak debug (Alt+Shift+D)
  function drawDebug(t) {
    if (!debug) return;
    if (!dbgBox) { dbgBox = document.createElement('div'); dbgBox.className = 'it-dbg'; document.body.appendChild(dbgBox); }
    if (!t || t === 'fab') { dbgBox.style.display = 'none'; return; }
    const r = t.getBoundingClientRect();
    dbgBox.style.cssText = `display:block;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px`;
    dbgBox.textContent = `${t.tagName}.${(t.className || '').toString().slice(0, 40)} ${Math.round(r.width)}x${Math.round(r.height)}`;
  }

  let moving = false;
  let lastPt = null;
  // Perbarui target di bawah kursor
  function refreshTarget() {
    moving = false;
    if (!enabled || HALAMAN_UNGGAH) { hideFab(); return; }
    if (!lastPt) return;
    const t = findTarget(lastPt.x, lastPt.y);
    drawDebug(t);
    if (t === 'fab') return;
    if (t) showFab(t); else hideFab();
  }
  document.addEventListener('mousemove', (e) => {
    lastPt = { x: e.clientX, y: e.clientY };
    if (!moving) { moving = true; requestAnimationFrame(refreshTarget); }
  }, true);
  document.addEventListener('scroll', () => {
    if (!moving) { moving = true; requestAnimationFrame(refreshTarget); }
  }, true);
  document.addEventListener('mouseleave', () => { lastPt = null; hideFab(); });

  // Hapus hasil satu gambar
  function removeSession(s) {
    if (s.load) clearInterval(s.load._timer);
    for (const k of ['layer', 'bar', 'load', 'err']) s[k] && s[k].remove();
    sessions.delete(s.img);
  }

  // Buat lingkaran proses (FR-14)
  function makeLoader() {
    const el = document.createElement('div');
    el.className = 'it-load';
    el.innerHTML = '<svg viewBox="0 0 34 34" aria-hidden="true"><circle cx="17" cy="17" r="14" fill="none" stroke="rgba(255,255,255,.35)" stroke-width="3"/>'
      + '<path d="M17 3a14 14 0 0 1 14 14" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/></svg><span>0</span>';
    el.title = 'Menerjemahkan…';
    document.body.appendChild(el);
    const mulai = Date.now();
    el._timer = setInterval(() => {
      const dtk = Math.round((Date.now() - mulai) / 1000);
      el.lastChild.textContent = dtk;
      el.title = `Menerjemahkan… ${dtk} detik`;
    }, 1000);
    return el;
  }
  function stopLoader(el) { if (el) { clearInterval(el._timer); el.remove(); } }
  // Susun pesan error
  const DITOLAK_AWAL = ['NO_CREDIT', 'NOT_LOGGED_IN'];
  function errText(res) {
    const m = (res && res.message) || 'Terjemahan gagal';
    if (res && DITOLAK_AWAL.includes(res.code)) return m;
    return (/[.!?]$/.test(m) ? m : m + '.') + ' Credit tidak dipotong.';
  }

  // Tampilkan hasil terjemahan
  function showResult(img, regions, covered = FULL) {
    const old = sessions.get(img);
    if (old) removeSession(old);
    const s = { img, w: -1, h: -1, covered, regions };
    s.layer = document.createElement('div');
    s.layer.className = 'it-layer';
    for (const reg of regions) {
      const [x, y, w, h] = reg.box;
      const b = document.createElement('div');
      b.className = 'it-box' + (reg.type === 'sfx' ? ' it-sfx' : reg.type === 'watermark' ? ' it-wm' : '')
        + (reg.dark ? ' it-dark' : '');
      b.style.cssText = `left:${x * 100}%;top:${y * 100}%;width:${w * 100}%;height:${h * 100}%`;
      b._box = reg.box;
      if (reg.minBox) { b._min = reg.minBox; b._max = reg.box; setKotak(b, reg.minBox); }
      const span = document.createElement('span');
      span.textContent = reg.text;
      b.appendChild(span);
      s.layer.appendChild(b);
    }
    document.body.appendChild(s.layer);

    s.bar = document.createElement('div');
    s.bar.className = 'it-bar';
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.textContent = 'Tampilkan asli';
    toggle.addEventListener('click', () => {
      const orig = s.layer.classList.toggle('orig');
      toggle.textContent = orig ? 'Tampilkan terjemahan' : 'Tampilkan asli';
    });
    const close = document.createElement('button');
    close.type = 'button';
    close.textContent = 'Tutup hasil';
    close.addEventListener('click', () => { dismissed.add(img); removeSession(s); });
    if (HALAMAN_UNGGAH) s.bar.append(toggle); else s.bar.append(toggle, close);
    document.body.appendChild(s.bar);
    sessions.set(img, s);
    start();
  }

  // Tampilkan pesan error
  function showError(img, message) {
    const s = { img, err: document.createElement('div') };
    s.err.className = 'it-err';
    s.err.textContent = message;
    document.body.appendChild(s.err);
    sessions.set(img, s);
    start();
    setTimeout(() => { if (sessions.get(img) === s) removeSession(s); }, 4000);
  }

  // Tampilkan pesan singkat
  function showNotice(img, message) {
    const s = sessions.get(img);
    if (!s) return;
    s.err = document.createElement('div');
    s.err.className = 'it-err';
    s.err.textContent = message;
    document.body.appendChild(s.err);
    setTimeout(() => { if (s.err) { s.err.remove(); s.err = null; } }, 4000);
  }

  // Terjemahkan bagian lanjutan gambar
  async function runMore(img, s) {
    hideFab();
    s.load = makeLoader();
    for (const el of [s.layer, s.bar, s.load]) el.style.visibility = 'hidden';
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const v = visibleRect(img);
    let shot;
    try { shot = await chrome.runtime.sendMessage({ type: 'capture', rect: { l: v.l, t: v.t, r: v.r, b: v.b }, dpr: devicePixelRatio }); }
    catch (e) { shot = { ok: false, message: 'Ekstensi tidak merespons' }; }
    for (const el of [s.layer, s.bar, s.load]) el.style.visibility = '';
    let res = shot;
    if (shot.ok) {
      try { res = await chrome.runtime.sendMessage({ type: 'translate', image: shot.image }); }
      catch (e) { res = { ok: false, message: 'Ekstensi tidak merespons' }; }
    }
    if (sessions.get(img) !== s) return;
    stopLoader(s.load); s.load = null;
    const covered = [...s.covered, visibleFrac(v)];
    let regions = null;
    if (res && res.ok) regions = mergeRegions(s.regions, toFull(res.regions, v));
    else if (res && res.code === 'NO_TEXT') regions = s.regions;
    if (!regions) { showNotice(img, errText(res)); return; }
    const key = img.tagName === 'CANVAS' ? null : srcOf(img);
    if (key) cache.set(key, { regions, sk: settingsKey(), covered });
    showResult(img, regions, covered);
  }
  // Ubah kotak potret ke ukuran gambar penuh
  function toFull(regions, v) {
    const f = v.full, vw = v.r - v.l, vh = v.b - v.t;
    return regions.map((g) => {
      const ubah = ([x, y, w, h]) => [(v.l + x * vw - f.left) / f.width, (v.t + y * vh - f.top) / f.height, (w * vw) / f.width, (h * vh) / f.height];
      return { ...g, box: ubah(g.box), ...(g.minBox ? { minBox: ubah(g.minBox) } : {}) };
    });
  }

  // Terjemahkan gambar yang dipilih (UC-01)
  async function run(img) {
    const ada = sessions.get(img);
    if (ada) { if (needsMore(img) && window === window.top) runMore(img, ada); return; }
    dismissed.delete(img);
    hideFab();
    const key = img.tagName === 'CANVAS' || HALAMAN_UNGGAH ? null : srcOf(img);
    const hit = key && cache.get(key);
    if (hit && hit.sk === settingsKey()) { showResult(img, hit.regions, hit.covered); return; }
    const s = { img, load: makeLoader() };
    sessions.set(img, s);
    start();
    const sk = settingsKey();
    let covered = FULL;
    const kirim = async (msg) => {
      try { return await chrome.runtime.sendMessage(msg); } catch (e) { return { ok: false, message: 'Ekstensi tidak merespons' }; }
    };
    const url = srcOf(img);
    let res = url.startsWith('blob:')
      ? { ok: false, code: 'IMAGE_FETCH' }
      : await kirim({ type: 'translate', imageUrl: url });
    if (res && res.code === 'IMAGE_FETCH' && window === window.top) {
      s.load.style.visibility = 'hidden';
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const v = visibleRect(img);
      const shot = v.ok
        ? await kirim({ type: 'capture', rect: { l: v.l, t: v.t, r: v.r, b: v.b }, dpr: devicePixelRatio })
        : { ok: false, message: 'Gambar tidak terlihat di layar' };
      s.load.style.visibility = '';
      res = shot.ok ? await kirim({ type: 'translate', image: shot.image }) : shot;
      if (res && res.ok) res.regions = toFull(res.regions, v);
      if (v.ok) covered = [visibleFrac(v)];
    }
    stopLoader(s.load); s.load = null;
    removeSession(s);
    if (HALAMAN_UNGGAH) {
      const ok = Boolean(res && res.ok);
      if (ok) showResult(img, res.regions, covered);
      img.dispatchEvent(new CustomEvent('it-hasil', {
        bubbles: true,
        detail: ok ? { ok, jumlah: res.regions.length } : { ok, code: (res && res.code) || 'ERROR', message: errText(res) }
      }));
      return;
    }
    if (res && res.ok) {
      if (key) cache.set(key, { regions: res.regions, sk, covered });
      showResult(img, res.regions, covered);
    } else if (res && res.code === 'NO_TEXT' && covered !== FULL) {
      showResult(img, [], covered);
      showNotice(img, res.message);
    } else {
      showError(img, errText(res));
    }
  }

  // Pulihkan hasil yang sudah ada
  function restoreVisible() {
    for (const el of document.images) {
      if (sessions.has(el) || dismissed.has(el)) continue;
      const hit = cache.get(el.currentSrc || el.src);
      if (!hit || hit.sk !== settingsKey()) continue;
      const r = el.getBoundingClientRect();
      if (r.width < MIN_SIZE || r.height < MIN_SIZE || r.bottom < 0 || r.top > innerHeight) continue;
      if (!visibleEl(el) || tertutup(el)) continue;
      showResult(el, hit.regions, hit.covered);
    }
  }
  let restoreTimer = null;
  document.addEventListener('scroll', () => {
    clearTimeout(restoreTimer);
    restoreTimer = setTimeout(restoreVisible, 200);
  }, true);
  document.addEventListener('it-auto', (e) => {
    if (e.target && e.target.tagName === 'IMG') run(e.target);
  });
  new MutationObserver(() => {
    clearTimeout(restoreTimer);
    restoreTimer = setTimeout(restoreVisible, 300);
  }).observe(document.documentElement, { childList: true, subtree: true });
})();
