/**
 * Backend portal TKDN BBSPJPPI (Google Apps Script, terikat ke Google Sheet baru).
 *
 * Fungsi: menyimpan data bersama di Google Sheet, memeriksa login Google (ID token),
 * dan membatasi siapa boleh mengubah apa. Logika SLA tetap berjalan di peramban
 * (Code.gs monitoring), server hanya menyimpan baris dan memeriksa hak akses.
 *
 * Properti skrip (Project Settings > Script properties):
 *   CLIENT_ID  = OAuth Client ID web Anda (xxxx.apps.googleusercontent.com)
 *   ADMIN_AWAL = email Gmail manajer pertama (hanya dipakai saat sheet Pengguna masih kosong)
 *
 * Tiap tab data: A=rid, B=seq, C=hapus(1/0), D=isi baris (JSON, sumber kebenaran), E dst=salinan terbaca.
 */
const TAB = {
  Pengguna:   { cols: ['Email', 'Nama', 'Manajer', 'Verifikator', 'QC', 'No HP', 'Aktif'] },
  DataProyek: { },
  RiwayatJeda: { },
  RiwayatTahapan: { },
  PortalJob:  { cols: ['ID Proyek', 'Data alur (JSON)'], noMirror: true },
  DataMaster: { },
  DataPenawaran: { manajerSaja: true },
  DataPembayaran: { manajerSaja: true },
  RiwayatRevisiPembayaran: { manajerSaja: true }
};

function doGet() { return out_({ ok: true, pesan: 'Backend portal TKDN aktif.' }); }

function doPost(e) {
  try {
    const req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (req.action === 'status' || req.action === 'daftar') {
      const em = emailDari_(req.token);
      return out_(req.action === 'status' ? statusMohon_(em) : daftar_(em, req));
    }
    const user = auth_(req.token);
    if (req.action === 'permohonan') return out_(daftarMohon_(user));
    if (req.action === 'putuskan') return out_(putuskan_(user, req));
    if (req.action === 'pull') return out_(pull_(user, Number(req.since) || 0));
    if (req.action === 'push') return out_(push_(user, req.ops || []));
    if (req.action === 'upload') return out_(upload_(user, req));
    if (req.action === 'unduh') return out_(unduh_(user, req));
    if (req.action === 'nomorBA') return out_(nomorBA_(user, req));
    throw gagal_('AKSI', 'Aksi tidak dikenal.');
  } catch (err) {
    return out_({ ok: false, kode: err.kode || 'ERR', error: err.kode ? err.message : 'Kesalahan server: ' + err });
  }
}

/* ---------------- login dan peran ---------------- */
function auth_(token) {
  const email = emailDari_(token);
  let u = cariUser_(email);
  if (!u) {
    const awal = String(PropertiesService.getScriptProperties().getProperty('ADMIN_AWAL') || '').toLowerCase();
    const kosong = bacaTab_('Pengguna').filter(r => !r.del).length === 0;
    if (kosong && awal && awal === email) {
      tulisBaris_('Pengguna', null, [email, 'Manajer', true, false, false, '', true], seqBaru_());
      u = cariUser_(email);
    }
  }
  if (!u) throw gagal_('NOUSER', 'Akun ' + email + ' belum terdaftar.');
  return u;
}

function emailDari_(token) {
  if (!token) throw gagal_('LOGIN', 'Belum masuk.');
  const cache = CacheService.getScriptCache();
  const key = 't' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, token));
  let email = cache.get(key);
  if (!email) {
    const r = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(token), { muteHttpExceptions: true });
    if (r.getResponseCode() !== 200) throw gagal_('LOGIN', 'Sesi login tidak valid atau kedaluwarsa. Masuk lagi.');
    const info = JSON.parse(r.getContentText());
    const cid = PropertiesService.getScriptProperties().getProperty('CLIENT_ID');
    if (!cid || info.aud !== cid) throw gagal_('LOGIN', 'Token bukan untuk aplikasi ini.');
    if (String(info.email_verified) !== 'true' || !info.email) throw gagal_('LOGIN', 'Email Google belum terverifikasi.');
    email = String(info.email).toLowerCase();
    const sisa = Math.floor(Number(info.exp) - Date.now() / 1000);
    cache.put(key, email, Math.max(1, Math.min(300, sisa)));
  }
  return email;
}

/* ---------------- permohonan akun (disetujui manajer) ---------------- */
const MOHON = 'Permohonan';
const MOHON_KOL = ['Email', 'Nama', 'No HP', 'Peran diminta', 'Waktu', 'Status', 'Diputuskan oleh', 'Waktu putusan'];

function mohonSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(MOHON);
  if (!sh) { sh = ss.insertSheet(MOHON); sh.getRange(1, 1, 1, MOHON_KOL.length).setValues([MOHON_KOL]); sh.setFrozenRows(1); }
  return sh;
}
function mohonBaris_() {
  const sh = mohonSheet_(), n = sh.getLastRow();
  if (n < 2) return [];
  return sh.getRange(2, 1, n - 1, MOHON_KOL.length).getValues().map(function (v, i) { return { v: v, baris: i + 2 }; });
}
const wib_ = function () { return Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd HH:mm'); };

function statusMohon_(email) {
  if (cariUser_(email)) return { ok: true, status: 'TERDAFTAR' };
  const r = mohonBaris_().find(function (x) { return String(x.v[0]).toLowerCase() === email; });
  return { ok: true, email: email, status: r ? String(r.v[5]).toUpperCase() : 'BELUM' };
}

function daftar_(email, req) {
  const st = statusMohon_(email).status;
  if (st === 'TERDAFTAR') throw gagal_('INPUT', 'Akun sudah terdaftar. Muat ulang halaman lalu masuk.');
  if (st === 'MENUNGGU') throw gagal_('INPUT', 'Permohonan Anda sudah dikirim dan menunggu persetujuan manajer.');
  if (st === 'DITOLAK') throw gagal_('INPUT', 'Permohonan Anda sebelumnya ditolak. Hubungi manajer.');
  const nama = String(req.nama || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  const hp = String(req.hp || '').replace(/[^0-9+]/g, '').slice(0, 20);
  const peran = req.peran === 'QC' ? 'QC' : 'Verifikator';
  if (nama.length < 3) throw gagal_('INPUT', 'Isi nama lengkap.');
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const baris = mohonBaris_();
    if (baris.filter(function (x) { return x.v[5] === 'Menunggu'; }).length >= 200) throw gagal_('INPUT', 'Antrean permohonan penuh. Hubungi manajer.');
    mohonSheet_().appendRow([email, aman_(nama), "'" + hp, peran, wib_(), 'Menunggu', '', '']);
  } finally { lock.releaseLock(); }
  beritahuManajer_('Permohonan akses baru', nama + ' (' + email + ', ' + peran + (hp ? ', HP ' + hp : '') + ') meminta akses ke portal TKDN. Buka menu Tim dan data > Permohonan akses untuk menyetujui atau menolak.');
  return { ok: true, status: 'MENUNGGU' };
}

/* ---------------- pemberitahuan (email, dan WhatsApp bila token Fonnte diisi) ----------------
 * Properti skrip opsional: NOTIF = off (matikan semua), FONNTE_TOKEN, PORTAL_URL.
 * Kegagalan kirim tidak menggagalkan permohonan. Perlu izin kirim email saat deploy. */
function tautan_() { const u = PropertiesService.getScriptProperties().getProperty('PORTAL_URL'); return u ? '\n\n' + u : ''; }

function kirimEmail_(ke, subjek, isi) {
  try {
    if (PropertiesService.getScriptProperties().getProperty('NOTIF') === 'off') return;
    MailApp.sendEmail({ to: ke, subject: '[Portal TKDN] ' + subjek, body: isi, name: 'Portal TKDN BBSPJPPI' });
  } catch (e) { console.log('Gagal kirim email: ' + e); }
}

function kirimWa_(hp, pesan) {
  try {
    const t = PropertiesService.getScriptProperties().getProperty('FONNTE_TOKEN');
    if (!t || !hp) return;
    let no = String(hp).replace(/[^0-9]/g, '');
    if (no.indexOf('0') === 0) no = '62' + no.slice(1);
    UrlFetchApp.fetch('https://api.fonnte.com/send', { method: 'post', payload: { target: no, message: pesan }, headers: { Authorization: t }, muteHttpExceptions: true });
  } catch (e) { console.log('Gagal kirim WA: ' + e); }
}

function beritahuManajer_(subjek, isi) {
  if (PropertiesService.getScriptProperties().getProperty('NOTIF') === 'off') return;
  bacaTab_('Pengguna').filter(function (r) { return !r.del && r.v && (r.v[2] === true || String(r.v[2]).toLowerCase() === 'true') && r.v[6] !== false; })
    .forEach(function (r) {
      kirimEmail_(String(r.v[0]), subjek, isi + tautan_());
      kirimWa_(r.v[5], '[PORTAL TKDN] ' + subjek + '\n' + isi + tautan_());
    });
}

function daftarMohon_(user) {
  if (!user.m) throw gagal_('IZIN', 'Hanya manajer.');
  const list = mohonBaris_().filter(function (x) { return x.v[5] === 'Menunggu'; }).map(function (x) {
    return { email: String(x.v[0]), nama: String(x.v[1]), hp: String(x.v[2]).replace(/^'/, ''), peran: String(x.v[3]), waktu: String(x.v[4]) };
  });
  return { ok: true, daftar: list };
}

function putuskan_(user, req) {
  if (!user.m) throw gagal_('IZIN', 'Hanya manajer.');
  const email = String(req.email || '').toLowerCase();
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const r = mohonBaris_().find(function (x) { return String(x.v[0]).toLowerCase() === email && x.v[5] === 'Menunggu'; });
    if (!r) throw gagal_('INPUT', 'Permohonan tidak ditemukan atau sudah diputuskan.');
    const sh = mohonSheet_();
    if (req.setuju) {
      if (!cariUser_(email)) {
        const peran = String(r.v[3]) === 'QC' ? 'QC' : 'Verifikator';
        const ada = bacaTab_('Pengguna').find(function (x) { return !x.del && String(x.v[0]).toLowerCase() === email; });
        if (!ada) tulisBaris_('Pengguna', null, [email, String(r.v[1]), false, peran === 'Verifikator', peran === 'QC', String(r.v[2]).replace(/^'/, ''), true], seqBaru_());
      }
    }
    sh.getRange(r.baris, 6, 1, 3).setValues([[req.setuju ? 'Disetujui' : 'Ditolak', user.email, wib_()]]);
    kirimEmail_(email, req.setuju ? 'Akses portal TKDN disetujui' : 'Permohonan akses portal TKDN ditolak',
      req.setuju ? 'Permohonan akses Anda disetujui. Silakan buka portal dan masuk dengan akun Google ini.' + tautan_() : 'Permohonan akses Anda tidak disetujui. Hubungi manajer bila ada pertanyaan.');
  } finally { lock.releaseLock(); }
  return { ok: true };
}

function cariUser_(email) {
  const r = bacaTab_('Pengguna').find(x => !x.del && String(x.v[0]).toLowerCase() === email);
  if (!r) return null;
  const v = r.v;
  if (v[6] === false || String(v[6]).toLowerCase() === 'false') return null;
  const yes = x => x === true || String(x).toLowerCase() === 'true';
  return { email: email, nama: String(v[1]).trim(), m: yes(v[2]), v: yes(v[3]), q: yes(v[4]) };
}

/* ---------------- sinkron ---------------- */
function pull_(user, since) {
  const sekarang = Number(PropertiesService.getScriptProperties().getProperty('SEQ') || 0);
  const res = { ok: true, seq: sekarang, me: user, full: since === 0 || since > sekarang, ch: [] };
  if (user.m) res.mohon = mohonBaris_().filter(function (x) { return x.v[5] === 'Menunggu'; }).length;
  if (res.full) since = 0;
  if (sekarang === since) return res;
  Object.keys(TAB).forEach(function (s) {
    if (TAB[s].manajerSaja && !user.m) return;
    bacaTab_(s).forEach(function (r) {
      if (r.seq <= since) return;
      if (r.del && since === 0) return;
      let v = r.v;
      if (s === 'Pengguna' && !user.m) { v = v.slice(); v[5] = ''; }
      res.ch.push({ s: s, r: r.rid, d: r.del ? 1 : 0, v: r.del ? null : v, q: r.seq });
    });
  });
  return res;
}

function push_(user, ops) {
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    const hasil = [];
    const cache = {};
    ops.forEach(function (op) {
      try {
        op.v = op.v ? dec_(op.v) : null;
        const def = TAB[op.s];
        if (!def) throw new Error('Tab tidak dikenal.');
        if (def.manajerSaja && !user.m) throw new Error('Hanya manajer.');
        const baris = cache[op.s] || (cache[op.s] = bacaTab_(op.s));
        const ada = baris.find(function (r) { return r.rid === op.r; });
        const lama = ada && !ada.del ? ada.v : null;
        if (ada && ada.seq > (Number(op.b) || 0)) {
          if (!op.d && lama && JSON.stringify(lama) === JSON.stringify(op.v)) { hasil.push({ r: op.r, ok: true, q: ada.seq }); return; }
          if (op.d && ada.del) { hasil.push({ r: op.r, ok: true, q: ada.seq }); return; }
          hasil.push({ r: op.r, s: op.s, ok: false, why: 'Sudah diubah pengguna lain.', cur: ada.del ? { d: 1 } : { d: 0, v: ada.v, q: ada.seq } });
          return;
        }
        const alasan = izin_(user, op, lama);
        if (alasan) throw new Error(alasan);
        const q = seqBaru_();
        if (op.d) tulisBaris_(op.s, ada, null, q, op.r);
        else tulisBaris_(op.s, ada, op.v, q, op.r);
        if (ada) { ada.seq = q; ada.del = !!op.d; ada.v = op.d ? null : op.v; }
        else baris.push({ rid: op.r, seq: q, del: !!op.d, v: op.d ? null : op.v });
        hasil.push({ r: op.r, ok: true, q: q });
      } catch (e) {
        hasil.push({ r: op.r, s: op.s, ok: false, why: String(e.message || e), tolak: true });
      }
    });
    return { ok: true, hasil: hasil, seq: Number(PropertiesService.getScriptProperties().getProperty('SEQ') || 0) };
  } finally {
    lock.releaseLock();
  }
}

/* aturan hak akses; kembalikan teks alasan bila ditolak */
function izin_(user, op, lama) {
  if (user.m) return '';
  const s = op.s;
  if (s === 'Pengguna') return 'Hanya manajer yang boleh mengatur pengguna.';
  if (s === 'DataMaster') return 'Hanya manajer.';
  if (op.d) return 'Hanya manajer yang boleh menghapus.';
  const milik = function (id) { return milik_(user, id); };
  if (s === 'DataProyek') {
    if (!lama) return 'Hanya manajer yang boleh menambah proyek.';
    if (!(String(lama[9]).trim() === user.nama || String(lama[10]).trim() === user.nama)) return 'Bukan pekerjaan Anda.';
    if (String(op.v[0]) !== String(lama[0]) || String(op.v[9] || '') !== String(lama[9] || '') || String(op.v[10] || '') !== String(lama[10] || ''))
      return 'Penunjukan verifikator/QC hanya oleh manajer.';
    return '';
  }
  if (s === 'RiwayatJeda' || s === 'RiwayatTahapan' || s === 'PortalJob') {
    return milik(op.v[0]) ? '' : 'Bukan pekerjaan Anda.';
  }
  return 'Tidak diizinkan.';
}

function milik_(user, id) {
  if (user.m) return true;
  const p = bacaTab_('DataProyek').find(function (r) { return !r.del && String(r.v[0]) === String(id); });
  return !!p && (String(p.v[9]).trim() === user.nama || String(p.v[10]).trim() === user.nama);
}

/* ---------------- berkas di Google Drive ----------------
 * Berkas disimpan di folder "Portal TKDN BBSPJPPI/<ID proyek>" milik pemilik skrip dan TIDAK dibagikan.
 * Pengguna mengunduhnya lewat skrip ini setelah dicek haknya. Perlu izin Drive saat deploy pertama. */
const MAKS_BYTE = 15 * 1024 * 1024;
const EKSTENSI = /\.(pdf|docx?|xlsx?|png|jpe?g)$/i;

function folderRoot_() {
  const p = PropertiesService.getScriptProperties();
  const id = p.getProperty('DRIVE_FOLDER');
  if (id) return DriveApp.getFolderById(id);
  const it = DriveApp.getFoldersByName('Portal TKDN BBSPJPPI');
  const f = it.hasNext() ? it.next() : DriveApp.createFolder('Portal TKDN BBSPJPPI');
  p.setProperty('DRIVE_FOLDER', f.getId());
  return f;
}

function folderJob_(id) {
  const root = folderRoot_();
  const it = root.getFoldersByName(id);
  return it.hasNext() ? it.next() : root.createFolder(id);
}

function idAman_(id) { id = String(id || ''); if (!/^[\w .\-\/]{1,60}$/.test(id) || id.indexOf('..') >= 0) throw gagal_('INPUT', 'ID proyek tidak valid.'); return id.replace(/\//g, '_'); }

function upload_(user, req) {
  const id = idAman_(req.id);
  if (!milik_(user, req.id)) throw gagal_('IZIN', 'Bukan pekerjaan Anda.');
  const nama = String(req.nama || '').replace(/[\\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 120);
  if (!EKSTENSI.test(nama)) throw gagal_('INPUT', 'Jenis berkas tidak diizinkan (PDF, Word, Excel, gambar).');
  const bytes = Utilities.base64Decode(String(req.data || ''));
  if (!bytes.length || bytes.length > MAKS_BYTE) throw gagal_('INPUT', 'Ukuran berkas harus 1 byte sampai 15 MB.');
  const waktu = Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyyMMdd-HHmmss');
  const f = folderJob_(id).createFile(Utilities.newBlob(bytes, String(req.mime || 'application/octet-stream'), waktu + ' ' + nama));
  return { ok: true, file: { id: f.getId(), nama: nama, mime: String(req.mime || ''), size: bytes.length } };
}

function unduh_(user, req) {
  const id = idAman_(req.id);
  if (!milik_(user, req.id) && !user.m) throw gagal_('IZIN', 'Bukan pekerjaan Anda.');
  const f = DriveApp.getFileById(String(req.fileId || ''));
  const root = folderRoot_().getId();
  let sah = false;
  const ps = f.getParents();
  while (ps.hasNext()) {
    const p = ps.next();
    if (p.getName() !== id) continue;
    const gs = p.getParents();
    while (gs.hasNext()) if (gs.next().getId() === root) sah = true;
  }
  if (!sah) throw gagal_('IZIN', 'Berkas bukan milik pekerjaan ini.');
  const b = f.getBlob();
  return { ok: true, nama: f.getName(), mime: b.getContentType(), data: Utilities.base64Encode(b.getBytes()) };
}

/* ---------------- penyimpanan ---------------- */
function tabSheet_(nama) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(nama);
  if (!sh) {
    sh = ss.insertSheet(nama);
    sh.getRange(1, 1, 1, 4).setValues([['rid', 'seq', 'hapus', 'isi (JSON)']]);
    const c = TAB[nama] && TAB[nama].cols;
    if (c) sh.getRange(1, 5, 1, c.length).setValues([c]);
    sh.setFrozenRows(1);
  }
  return sh;
}

function bacaTab_(nama) {
  const sh = tabSheet_(nama);
  const n = sh.getLastRow();
  if (n < 2) return [];
  return sh.getRange(2, 1, n - 1, 4).getValues().map(function (r, i) {
    let v = null;
    if (!Number(r[2]) && r[3] !== '') { try { v = dec_(JSON.parse(r[3])); } catch (e) { v = null; } }
    return { rid: String(r[0]), seq: Number(r[1]) || 0, del: Number(r[2]) === 1, v: v, baris: i + 2 };
  }).filter(function (r) { return r.rid; });
}

function tulisBaris_(nama, ada, v, seq, ridBaru) {
  const sh = tabSheet_(nama);
  const baris = ada ? ada.baris : sh.getLastRow() + 1;
  const rid = ada ? ada.rid : (ridBaru || ('r' + Utilities.getUuid().slice(0, 8)));
  const json = v ? JSON.stringify(enc_(v)) : '';
  sh.getRange(baris, 1, 1, 4).setValues([[rid, seq, v ? 0 : 1, json]]);
  if (!TAB[nama].noMirror) {
    const lebar = Math.max(sh.getLastColumn() - 4, v ? v.length : 0, 1);
    const isi = Array.from({ length: lebar }, function (_, i) { return v ? aman_(i < v.length ? v[i] : '') : ''; });
    sh.getRange(baris, 5, 1, lebar).setValues([isi]);
  }
}

/* ---------------- util ---------------- */
function seqBaru_() {
  const p = PropertiesService.getScriptProperties();
  const q = Number(p.getProperty('SEQ') || 0) + 1;
  p.setProperty('SEQ', String(q));
  return q;
}
function enc_(v) { return JSON.parse(JSON.stringify(v, function (k, x) { return this[k] instanceof Date ? { $d: this[k].getTime() } : x; })); }
function dec_(v) { return JSON.parse(JSON.stringify(v), function (k, x) { return x && typeof x === 'object' && x.$d !== undefined ? new Date(x.$d) : x; }); }
function aman_(x) { return (typeof x === 'string' && /^[=+@]/.test(x)) ? "'" + x : x; }
function gagal_(kode, pesan) { const e = new Error(pesan); e.kode = kode; return e; }
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

/* ---------------- penomoran BA otomatis ---------------- */
// Format: 001/BBSPJPPI/BA-VL/TKDN/XII/2026. Urutan kembali ke 001 setiap bulan.
// Hanya Manajer dan Verifikator yang sudah login. Tanpa kunci API.
// Melanjutkan nomor lama: isi Script properties PERIODE_AWAL (mis. 2026-12) dan URUT_AWAL (nomor berikutnya).
const BA_KODE = 'BBSPJPPI/BA-VL/TKDN';
const BA_ROMAWI = ['I','II','III','IV','V','VI','VII','VIII','IX','X','XI','XII'];
function nomorBA_(user, req) {
  if (!user.m && !user.v) throw gagal_('IZIN', 'Hanya Manajer atau Verifikator yang dapat mengambil nomor BA.');
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    let sh = ss.getSheetByName('Log Nomor BA');
    if (!sh) {
      sh = ss.insertSheet('Log Nomor BA');
      sh.appendRow(['Waktu', 'Tahun', 'Bulan', 'Urut', 'Nomor BA', 'Perusahaan', 'Verifikator', 'Diambil oleh']);
      sh.setFrozenRows(1);
    }
    const now = new Date();
    const tahun = Number(Utilities.formatDate(now, 'Asia/Jakarta', 'yyyy'));
    const bulan = Number(Utilities.formatDate(now, 'Asia/Jakarta', 'M'));
    const props = PropertiesService.getScriptProperties();
    const periode = tahun + '-' + String(bulan).padStart(2, '0');
    const awal = props.getProperty('PERIODE_AWAL') === periode ? Number(props.getProperty('URUT_AWAL') || 1) : 1;
    let maks = awal - 1;
    sh.getDataRange().getValues().slice(1).forEach(function (r) {
      if (Number(r[1]) === tahun && Number(r[2]) === bulan && Number(r[3]) > maks) maks = Number(r[3]);
    });
    const urut = maks + 1;
    const no = String(urut).padStart(3, '0') + '/' + BA_KODE + '/' + BA_ROMAWI[bulan - 1] + '/' + tahun;
    const bersih = function (x) { x = String(x || '').slice(0, 200); return /^[=+\-@]/.test(x) ? "'" + x : x; };
    sh.appendRow([now, tahun, bulan, urut, no, bersih(req.perusahaan), bersih(req.verifikator), user.email + ' (' + user.nama + ')']);
    return { ok: true, no_ba: no };
  } finally {
    try { lock.releaseLock(); } catch (x) {}
  }
}
