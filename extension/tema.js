// Tema siang dan malam untuk popup, Beli Credit, dan Unggah (FR-36)
(() => {
  const KUNCI = 'tema';
  const baca = () => { try { return localStorage.getItem(KUNCI) === 'siang' ? 'siang' : 'malam'; } catch { return 'malam'; } };
  const terapkan = (t) => document.documentElement.classList.toggle('day', t === 'siang');

  terapkan(baca());
  addEventListener('storage', (e) => { if (e.key === KUNCI) terapkan(baca()); });

  // Fungsi tema yang dipakai popup.js
  window.temaIT = {
    sekarang: baca,
    // Ganti tema
    ganti() {
      const baru = baca() === 'siang' ? 'malam' : 'siang';
      try { localStorage.setItem(KUNCI, baru); } catch {}
      terapkan(baru);
      return baru;
    }
  };
})();
