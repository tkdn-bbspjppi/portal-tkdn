/* Filter rentang tanggal dan statistik "Perusahaan dilayani" untuk dasbor monitoring.
   Dijalankan dari host.html; index.html dan Code.gs monitoring tidak diubah. */
(function () {
  const st = { basis: 'masuk', dari: '', sampai: '' };
  const pad = n => String(n).padStart(2, '0');
  const iso = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const fmt = s => s ? s.slice(8, 10) + '/' + s.slice(5, 7) + '/' + s.slice(0, 4) : '';

  // Tanggal data dibaca sebagai teks yyyy-MM-dd agar tidak bergeser karena zona waktu
  function ymd(v) {
    if (v instanceof Date) return isNaN(v) ? '' : iso(v);
    const s = String(v == null ? '' : v).trim();
    if (!s || s === '-') return '';
    let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) return m[1] + '-' + pad(m[2]) + '-' + pad(m[3]);
    m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (m) return m[3] + '-' + pad(m[2]) + '-' + pad(m[1]);
    return '';
  }
  // Nama perusahaan disamakan: huruf kecil, tanpa titik/koma, tanpa awalan PT atau CV
  function kunci(n) {
    return String(n || '').toLowerCase().replace(/[.,]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^(pt|cv)\s+/, '');
  }
  const aktif = () => !!(st.dari || st.sampai);
  function tanggalRow(r) { return ymd(st.basis === 'selesai' ? r.tglSertif : r.tglMasuk); }
  function dalamRentang(r) {
    const t = tanggalRow(r);
    if (!t) return false;
    return (!st.dari || t >= st.dari) && (!st.sampai || t <= st.sampai);
  }

  /* daftar tahun diambil dari data lengkap menurut dasar rentang yang dipilih */
  let tahunTanda = '';
  function isiTahun() {
    const sel = document.getElementById('rgTahun');
    if (!sel || typeof DATA === 'undefined') return;
    const th = new Set();
    (DATA || []).forEach(r => { const t = tanggalRow(r); if (t) th.add(t.slice(0, 4)); });
    th.add(String(new Date().getFullYear()));
    const daftar = [...th].sort().reverse(), tanda = st.basis + daftar.join(',');
    if (tanda === tahunTanda) return;
    tahunTanda = tanda;
    const pilih = sel.value;
    sel.innerHTML = '<option value="">Semua tahun</option>' + daftar.map(y => '<option value="' + y + '">' + y + '</option>').join('');
    sel.value = daftar.includes(pilih) ? pilih : '';
  }

  function ringkas(totalSemua) {
    isiTahun();
    const box = document.getElementById('rgStat');
    if (!box) return;
    const data = (typeof FILT !== 'undefined' && FILT) || [];
    const per = new Set(), selesai = new Set();
    data.forEach(r => {
      const k = kunci(r.perusahaan);
      if (!k) return;
      per.add(k);
      if (r.sla === 'SELESAI') selesai.add(k);
    });
    const ket = aktif()
      ? 'Rentang ' + (st.basis === 'selesai' ? 'tanggal selesai' : 'tanggal masuk') + ': ' + (st.dari ? fmt(st.dari) : 'awal') + ' s.d. ' + (st.sampai ? fmt(st.sampai) : 'sekarang')
      : 'Semua tanggal';
    box.innerHTML =
      '<div class="rg-chip"><b>' + per.size + '</b><span>Perusahaan dilayani</span></div>' +
      '<div class="rg-chip"><b>' + data.length + '</b><span>Proyek' + (aktif() ? ' (dari ' + totalSemua + ')' : '') + '</span></div>' +
      '<div class="rg-chip"><b>' + selesai.size + '</b><span>Perusahaan dengan sertifikat terbit</span></div>' +
      '<div class="rg-ket">' + ket + '</div>';
  }

  function terapkan() {
    if (typeof window.filterData !== 'function') return;
    window.filterData();
  }

  function pasangPanel() {
    const baris = document.querySelector('#tab-dash > .row');
    if (!baris || document.getElementById('rgPanel')) return;
    const css = document.createElement('style');
    css.textContent = '#rgPanel .rg-chip{display:flex;flex-direction:column;border-left:3px solid var(--teal,#176f6a);padding:2px 12px;min-width:110px}' +
      '#rgPanel .rg-chip b{font:600 1.5rem/1.1 "Barlow Semi Condensed",system-ui,sans-serif;color:var(--petrol,#0e3b43)}' +
      '#rgPanel .rg-chip span{font-size:.72rem;color:var(--mute,#53696e)}' +
      '#rgStat{display:flex;flex-wrap:wrap;gap:14px 18px;align-items:center}#rgPanel .rg-ket{font-size:.75rem;color:var(--mute,#53696e);flex-basis:100%}' +
      '#rgPanel label{font-size:.72rem;color:var(--mute,#53696e);display:block;margin:0}#rgPesan{font-size:.78rem;color:var(--brick,#a8392a)}';
    document.head.appendChild(css);
    const p = document.createElement('div');
    p.id = 'rgPanel';
    p.className = 'card shadow-sm border-0 mb-3';
    p.innerHTML = '<div class="card-body p-3">' +
      '<div class="d-flex flex-wrap align-items-end gap-3 mb-3">' +
      '<div><label for="rgBasis">Rentang berdasarkan</label><select id="rgBasis" class="form-select form-select-sm"><option value="masuk">Tanggal masuk (berkas dari perusahaan)</option><option value="selesai">Tanggal selesai (sertifikat terbit)</option></select></div>' +
      '<div><label for="rgTahun">Tahun</label><select id="rgTahun" class="form-select form-select-sm"><option value="">Semua tahun</option></select></div>' +
      '<div><label for="rgDari">Dari tanggal</label><input id="rgDari" type="date" class="form-control form-control-sm"></div>' +
      '<div><label for="rgSampai">Sampai tanggal</label><input id="rgSampai" type="date" class="form-control form-control-sm"></div>' +
      '<div class="btn-group btn-group-sm" role="group" aria-label="Pilihan cepat"><button type="button" class="btn btn-outline-secondary" data-rg="bulan">Bulan ini</button><button type="button" class="btn btn-outline-secondary" data-rg="tahun">Tahun ini</button><button type="button" class="btn btn-outline-secondary" data-rg="semua">Semua</button></div>' +
      '<div id="rgPesan" role="status"></div></div>' +
      '<div id="rgStat"></div></div>';
    baris.before(p);
    const baca = () => {
      st.basis = document.getElementById('rgBasis').value;
      st.dari = document.getElementById('rgDari').value;
      st.sampai = document.getElementById('rgSampai').value;
      const ps = document.getElementById('rgPesan');
      if (st.dari && st.sampai && st.dari > st.sampai) { ps.textContent = 'Tanggal awal tidak boleh setelah tanggal akhir.'; return; }
      ps.textContent = '';
      const y = st.dari.slice(0, 4);
      document.getElementById('rgTahun').value = (st.dari === y + '-01-01' && st.sampai === y + '-12-31') ? y : '';
      terapkan();
    };
    const isi = (d, s) => { document.getElementById('rgDari').value = d; document.getElementById('rgSampai').value = s; baca(); };
    ['rgBasis', 'rgDari', 'rgSampai'].forEach(id => document.getElementById(id).addEventListener('change', baca));
    document.getElementById('rgTahun').addEventListener('change', e => { const y = e.target.value; isi(y ? y + '-01-01' : '', y ? y + '-12-31' : ''); });
    p.addEventListener('click', e => {
      const b = e.target.closest('[data-rg]');
      if (!b) return;
      const n = new Date();
      if (b.dataset.rg === 'bulan') isi(iso(new Date(n.getFullYear(), n.getMonth(), 1)), iso(new Date(n.getFullYear(), n.getMonth() + 1, 0)));
      else if (b.dataset.rg === 'tahun') isi(n.getFullYear() + '-01-01', n.getFullYear() + '-12-31');
      else isi('', '');
    });
    ringkas(0);
  }

  /* Download CSV: tambah pilihan Tahun di dialog, dan isi awal rentang dari filter dasbor bila aktif */
  function pasangTahunCSV() {
    let n = 0;
    const t = setInterval(() => {
      const mulai = document.getElementById('swal-start'), akhir = document.getElementById('swal-end'), jenis = document.getElementById('swal-date-type');
      if (mulai && akhir && jenis && !document.getElementById('swal-tahun')) {
        clearInterval(t);
        const label = mulai.closest('.row') && mulai.closest('.row').previousElementSibling;
        if (!label) return;
        const kotak = document.createElement('div');
        kotak.innerHTML = '<label class="small fw-bold" for="swal-tahun">Tahun (pilihan cepat)</label><select id="swal-tahun" class="form-select mt-1 mb-3"></select>';
        label.before(kotak);
        const sel = kotak.querySelector('select');
        const isiOpsi = () => {
          const th = new Set();
          ((typeof DATA !== 'undefined' && DATA) || []).forEach(r => { const v = ymd(r[jenis.value]); if (v) th.add(v.slice(0, 4)); });
          const daftar = [...th].sort().reverse();
          sel.innerHTML = '<option value="">Isi tanggal sendiri</option>' + daftar.map(y => '<option value="' + y + '">' + y + '</option>').join('');
          const y = mulai.value.slice(0, 4);
          sel.value = (mulai.value === y + '-01-01' && akhir.value === y + '-12-31' && daftar.includes(y)) ? y : '';
        };
        if (aktif() && st.dari && st.sampai) { jenis.value = st.basis === 'selesai' ? 'tglSertif' : 'tglMasuk'; mulai.value = st.dari; akhir.value = st.sampai; }
        isiOpsi();
        sel.addEventListener('change', () => { if (sel.value) { mulai.value = sel.value + '-01-01'; akhir.value = sel.value + '-12-31'; } });
        jenis.addEventListener('change', isiOpsi);
        [mulai, akhir].forEach(el => el.addEventListener('change', isiOpsi));
      }
      if (++n > 60) clearInterval(t);
    }, 50);
  }

  addEventListener('DOMContentLoaded', () => {
    const asliCSV = window.downloadCSV;
    if (typeof asliCSV === 'function') window.downloadCSV = function () { const r = asliCSV.apply(this, arguments); pasangTahunCSV(); return r; };
    pasangPanel();
    const asli = window.filterData;
    if (typeof asli !== 'function') return;
    window.filterData = function () {
      const nama = ['renderKPI', 'renderCharts', 'updateDD', 'filterCard'];
      const nyata = {};
      nama.forEach(n => { nyata[n] = window[n]; window[n] = function () {}; });  // tahan render sampai rentang diterapkan
      try { asli(); } finally { nama.forEach(n => { window[n] = nyata[n]; }); }
      const total = FILT.length;
      if (aktif() && !(st.dari && st.sampai && st.dari > st.sampai)) FILT = FILT.filter(dalamRentang);
      nyata.renderKPI(FILT); nyata.renderCharts(); nyata.updateDD(FILT); nyata.filterCard('TOTAL');
      ringkas(total);
    };
  });
})();
