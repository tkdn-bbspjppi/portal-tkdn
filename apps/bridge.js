/* Jembatan portal <-> aplikasi. Aktif hanya bila dibuka dengan ?job=ID.
   1) Draf tiap pekerjaan dipisah (kunci penyimpanan diberi akhiran ID).
   2) Draf baru diisi otomatis dari data pekerjaan di portal. */
(function () {
  const id = new URLSearchParams(location.search).get('job');
  if (!id) return;
  const app = document.currentScript.dataset.app;
  // tema senada dengan portal (hanya tampilan layar)
  document.documentElement.dataset.app = app;
  const css = new URL('theme/embedded.css', document.currentScript.src).href;
  addEventListener('DOMContentLoaded', () => document.head.insertAdjacentHTML('beforeend', '<link rel="stylesheet" href="' + css + '">'));
  const PER_JOB = ['tkdn_ba_draft_v1', 'qcForm', 'lhv_draft_text'];
  const S = Storage.prototype, get = S.getItem, set = S.setItem, del = S.removeItem;
  const key = k => PER_JOB.includes(k) ? k + '::' + id : k;
  S.getItem = function (k) { return get.call(this, key(k)); };
  S.setItem = function (k, v) { return set.call(this, key(k), v); };
  S.removeItem = function (k) { return del.call(this, key(k)); };
  const open = IDBFactory.prototype.open;
  IDBFactory.prototype.open = function (name, ...rest) {
    return open.call(this, name === 'lhv_generator_db' ? name + '__' + id : name, ...rest);
  };
  // tombol "Mulai Laporan Baru" pada LHV memuat ulang tanpa ?job, kembalikan parameternya
  sessionStorage.setItem('tkdn_job', id);

  let ctx;
  try { ctx = JSON.parse(get.call(localStorage, 'tkdn_portal_seed::' + id)); } catch (e) {}
  if (!ctx) return;
  const k = { ba: 'tkdn_ba_draft_v1', lhv: 'lhv_draft_text', qc: 'qcForm' }[app];
  if (localStorage.getItem(k) === null) {
    const v = app === 'lhv' ? { savedAt: Date.now(), state: ctx.lhv } : ctx[app];
    localStorage.setItem(k, JSON.stringify(v));
  }
  // Penomoran BA memanggil server penomoran yang sebenarnya: minta konfirmasi dulu
  if (app === 'ba') addEventListener('DOMContentLoaded', () => {
    const asli = window.requestNomorBA;
    window.requestNomorBA = () => confirm('Ini mengambil NOMOR RESMI dari server penomoran Anda, bukan nomor uji coba. Lanjutkan?') && asli();
  });
})();
