/* Impor data monitoring lama (berkas Excel) ke portal.
 * Menyalin tab DataProyek, RiwayatJeda, RiwayatTahapan, DataPenawaran, DataPembayaran, dan daftar peraturan (DataMaster).
 * TIDAK mengimpor DataUser (berisi kata sandi) maupun DataLog. Baris yang sudah ada dilewati, jadi aman diulang.
 * Hanya Admin yang memakai ini; hak akses tetap dicek server saat data disinkronkan. */
(function () {
  const MAKS_BYTE = 15 * 1048576;
  const TAB = {
    DataProyek: { lebar: 30, cek: { 0: 'ID_Proyek', 2: 'Nama_Perusahaan', 9: 'Verifikator' }, tgl: [13, 14, 15, 16, 17, 18, 19, 20, 27], label: 'Proyek' },
    RiwayatJeda: { lebar: 14, cek: { 0: 'ID Proyek', 3: 'Tgl Stop' }, tgl: [3, 7], label: 'Riwayat jeda' },
    RiwayatTahapan: { lebar: 7, cek: { 0: 'ID Proyek', 2: 'Tahapan' }, tgl: [3, 4], label: 'Riwayat tahapan' },
    DataPenawaran: { lebar: 19, cek: { 0: 'No Penawaran', 1: 'Nama Perusahaan' }, tgl: [4], label: 'Penawaran' },
    DataPembayaran: { lebar: 4, cek: { 0: 'No Penawaran', 1: 'Termin Ke' }, tgl: [2], label: 'Pembayaran' }
  };

  const muat = () => window.XLSX ? Promise.resolve() : new Promise((ok, gagal) => {
    const s = document.createElement('script');
    s.src = 'apps/vendor/xlsx.full.min.js';
    s.onload = ok; s.onerror = () => gagal(new Error('Pustaka pembaca Excel gagal dimuat.'));
    document.head.appendChild(s);
  });

  const norm = x => String(x == null ? '' : x).replace(/\s+/g, ' ').trim().toLowerCase();
  const kosong = v => v === '' || v == null;
  const iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const kunciTgl = v => v instanceof Date ? iso(v) : String(v == null ? '' : v).trim();

  /* ID dari Excel sering berupa angka desimal (25.0); simpan sebagai teks bilangan bulat */
  function normId(v) {
    if (typeof v === 'number') return Number.isFinite(v) ? String(Number.isInteger(v) ? v : v) : '';
    return String(v == null ? '' : v).trim();
  }

  /* kembalikan Date, '' (kosong), atau undefined bila teks tidak terbaca */
  function tgl(v) {
    if (kosong(v)) return '';
    if (v instanceof Date) {
      if (isNaN(v)) return undefined;
      return new Date(Math.round(v.getTime() / 60000) * 60000);
    }
    const s = String(v).trim();
    if (!s || s === '-') return '';
    let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T].*)?$/);
    if (m) return new Date(+m[1], m[2] - 1, +m[3]);
    m = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/);
    if (m) return new Date(+m[3], m[2] - 1, +m[1]);
    return undefined;
  }

  /* Nilai_Akhir di Excel/Sheets lama berformat persen (0,8022 tampil 80,22%). Monitoring menyimpan nilai baru sebagai teks "80,22%". */
  const adaDesimalPersen = v => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;
  const persen = v => (Math.round(v * 10000) / 100).toFixed(2).replace('.', ',') + '%';

  function bersih(v) {
    if (v == null) return '';
    if (typeof v === 'string') return v.replace(/\u0000/g, '').trim();
    return v;
  }

  async function baca(file) {
    if (!file) throw new Error('Pilih berkas Excel (.xlsx) dulu.');
    if (!/\.xlsx$/i.test(file.name)) throw new Error('Berkas harus berformat .xlsx. Di Google Sheets: File > Download > Microsoft Excel.');
    if (file.size > MAKS_BYTE) throw new Error('Berkas lebih dari 15 MB.');
    await muat();
    const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
    const out = {};
    wb.SheetNames.forEach(n => { out[n] = XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: '', blankrows: false }); });
    return out;
  }

  /* ctx: { rowsOf(nama) -> baris sheet portal, staff: [nama terdaftar] } */
  async function rencana(file, ctx) {
    const tabs = await baca(file);
    const hasil = { tab: {}, abaikan: [], catatan: [], nama: { verif: {}, qc: {} }, regulasi: [], header: {} };
    const ada = {
      DataProyek: new Set(ctx.rowsOf('DataProyek').map(r => normId(r[0]))),
      RiwayatJeda: new Set(ctx.rowsOf('RiwayatJeda').map(r => [normId(r[0]), kunciTgl(r[3]), norm(r[4]).slice(0, 30)].join('|'))),
      RiwayatTahapan: new Set(ctx.rowsOf('RiwayatTahapan').map(r => [normId(r[0]), norm(r[2]), kunciTgl(r[3]), kunciTgl(r[4])].join('|'))),
      DataPenawaran: new Set(ctx.rowsOf('DataPenawaran').map(r => norm(r[0]))),
      DataPembayaran: new Set(ctx.rowsOf('DataPembayaran').map(r => norm(r[0]) + '|' + normId(r[1])))
    };
    const kunci = {
      DataProyek: r => normId(r[0]),
      RiwayatJeda: r => [normId(r[0]), kunciTgl(r[3]), norm(r[4]).slice(0, 30)].join('|'),
      RiwayatTahapan: r => [normId(r[0]), norm(r[2]), kunciTgl(r[3]), kunciTgl(r[4])].join('|'),
      DataPenawaran: r => norm(r[0]),
      DataPembayaran: r => norm(r[0]) + '|' + normId(r[1])
    };
    const wajib = { DataProyek: [0, 2], RiwayatJeda: [0], RiwayatTahapan: [0, 2], DataPenawaran: [0], DataPembayaran: [0, 1] };

    Object.keys(TAB).forEach(n => {
      const def = TAB[n], data = tabs[n];
      const t = hasil.tab[n] = { label: def.label, total: 0, baru: [], lewati: 0, buruk: [] };
      if (!data || !data.length) { hasil.catatan.push('Tab ' + n + ' tidak ada di berkas, dilewati.'); return; }
      const kepala = data[0];
      const salah = Object.keys(def.cek).filter(i => norm(kepala[i]) !== norm(def.cek[i]));
      if (salah.length) { t.buruk.push({ baris: 1, alasan: 'Judul kolom tidak sesuai format monitoring lama (diharapkan "' + def.cek[salah[0]] + '" di kolom ' + (Number(salah[0]) + 1) + ').' }); t.tidakDikenal = true; return; }
      hasil.header[n] = kepala.slice(0, def.lebar).map(x => bersih(x));
      const lihat = new Set();
      data.slice(1).forEach((r, i) => {
        if (!r.some(x => !kosong(x))) return;
        t.total++;
        const baris = i + 2;
        const sel = Array.from({ length: def.lebar }, (_, k) => bersih(r[k]));
        sel[0] = n === 'DataPenawaran' || n === 'DataPembayaran' ? String(sel[0]) : normId(r[0]);
        if (n === 'DataPembayaran' && kosong(sel[1]) && kosong(sel[2]) && kosong(sel[3])) { t.lewati++; return; } // baris cadangan tanpa isi
        const hilang = wajib[n].filter(k => kosong(sel[k]));
        if (hilang.length) { t.buruk.push({ baris, alasan: 'Kolom wajib kosong (' + hilang.map(k => kepala[k]).join(', ') + ').' }); return; }
        let rusak = '';
        def.tgl.forEach(k => {
          const d = tgl(r[k]);
          if (d === undefined) rusak = rusak || 'Tanggal tidak terbaca di kolom ' + kepala[k] + ': "' + String(r[k]).slice(0, 30) + '".';
          else sel[k] = d;
        });
        if (rusak) { t.buruk.push({ baris, alasan: rusak }); return; }
        if (n === 'DataProyek' && adaDesimalPersen(sel[22])) sel[22] = persen(sel[22]);
        const kk = kunci[n](sel);
        if (ada[n].has(kk) || lihat.has(kk)) { t.lewati++; return; }
        lihat.add(kk);
        t.baru.push(sel);
        if (n === 'DataProyek') {
          const v = String(sel[9] || '').trim(), q = String(sel[10] || '').trim();
          if (v && v !== '-') hasil.nama.verif[v] = (hasil.nama.verif[v] || 0) + 1;
          if (q && q !== '-') hasil.nama.qc[q] = (hasil.nama.qc[q] || 0) + 1;
        }
      });
    });

    hasil.perbaikiNilai = ctx.rowsOf('DataProyek').filter(r => adaDesimalPersen(r[22])).length;

    const dm = tabs.DataMaster;
    if (dm && dm.length > 1) {
      const idx = dm[0].findIndex(x => norm(x) === 'list_peraturan');
      if (idx >= 0) {
        const sudah = new Set(ctx.rowsOf('DataMaster').slice(1).map(r => norm(r[1])));
        const baru = new Set();
        dm.slice(1).forEach(r => {
          const s = String(bersih(r[idx])), k = norm(s);
          if (s && s !== '-' && !sudah.has(k) && !/^[=+\-@]/.test(s) && s.length <= 250 && !baru.has(k)) { baru.add(k); hasil.regulasi.push(s); }
        });
      }
    }
    ['DataUser', 'DataLog'].forEach(n => { if (tabs[n]) hasil.abaikan.push({ tab: n, baris: Math.max(0, tabs[n].length - 1) }); });
    return hasil;
  }

  /* nama lama yang belum ada di daftar pengguna terdaftar */
  function namaBelumCocok(plan, staff) {
    const sah = new Set(staff.map(norm));
    const f = m => Object.keys(m).filter(n => !sah.has(norm(n))).sort((a, b) => m[b] - m[a]).map(n => ({ nama: n, jumlah: m[n] }));
    return { verif: f(plan.nama.verif), qc: f(plan.nama.qc) };
  }
  /* cocokkan otomatis bila sama selain huruf besar/kecil dan spasi */
  function cocokOtomatis(nama, staff) {
    const k = norm(nama); return staff.find(s => norm(s) === k) || '';
  }

  /* tulis ke sheet portal; api: { sheet(nama, buat) -> sheet shim, } */
  function terapkan(plan, peta, api) {
    const ringkas = {};
    ringkas.nilai = 0;
    if (plan.perbaikiNilai > 0) {
      const sh = api.sheet('DataProyek', false);
      const semua = sh ? sh.getDataRange().getValues() : [];
      if (semua.length > 1) {
        ringkas.nilai = semua.slice(1).filter(x => adaDesimalPersen(x[22])).length;
        sh.getRange(2, 23, semua.length - 1, 1).setValues(semua.slice(1).map(x => [adaDesimalPersen(x[22]) ? persen(x[22]) : x[22]]));
      }
    }
    const petaNama = (m, n) => { const t = String(n || '').trim(); return (m && m[t]) || cocokOtomatis(t, api.staff) || n; };
    Object.keys(TAB).forEach(n => {
      const t = plan.tab[n];
      if (!t || !t.baru.length) { ringkas[n] = 0; return; }
      const rows = t.baru.map(r => {
        const s = r.slice();
        if (n === 'DataProyek') { s[9] = petaNama(peta.verif, s[9]); s[10] = petaNama(peta.qc, s[10]); }
        return s;
      });
      const sh = api.sheet(n, true);
      if (sh.getLastRow() < 1) { sh.getRange(1, 1, 1, TAB[n].lebar).setValues([plan.header[n]]); }
      const mulai = sh.getLastRow() + 1;
      sh.getRange(mulai, 1, rows.length, TAB[n].lebar).setValues(rows);
      ringkas[n] = rows.length;
    });
    if (plan.regulasi.length) {
      const sh = api.sheet('DataMaster', true);
      if (sh.getLastRow() < 1) sh.getRange(1, 1, 1, 2).setValues([['No', 'Peraturan']]);
      let no = Math.max(0, ...sh.getDataRange().getValues().slice(1).map(r => Number(r[0]) || 0));
      const mulai = sh.getLastRow() + 1;
      sh.getRange(mulai, 1, plan.regulasi.length, 2).setValues(plan.regulasi.map(x => [++no, x]));
      ringkas.regulasi = plan.regulasi.length;
    } else ringkas.regulasi = 0;
    return ringkas;
  }

  window.TKDNIMPOR = { rencana, namaBelumCocok, cocokOtomatis, terapkan, TAB };
})();
