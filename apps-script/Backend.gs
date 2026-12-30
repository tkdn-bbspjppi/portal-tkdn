/**
 * Backend portal TKDN BBSPJPPI (Google Apps Script, terikat ke Google Sheet baru).
 *
 * Fungsi: menyimpan data bersama di Google Sheet, memeriksa login Google (ID token),
 * dan membatasi siapa boleh mengubah apa. Logika SLA tetap berjalan di peramban
 * (Code.gs monitoring), server hanya menyimpan baris dan memeriksa hak akses.
 *
 * Properti skrip (Project Settings > Script properties):
 *   CLIENT_ID  = OAuth Client ID web Anda (xxxx.apps.googleusercontent.com)
 *   ADMIN_AWAL = email Gmail admin pertama (hanya dipakai saat sheet Pengguna masih kosong)
 *
 * Tiap tab data: A=rid, B=seq, C=hapus(1/0), D=isi baris (JSON, sumber kebenaran), E dst=salinan terbaca.
 */
const TAB = {
  Pengguna:   { cols: ['Email', 'Nama', 'Admin', 'Verifikator', 'QC', 'No HP', 'Aktif'] },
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
    const mentah = (e && e.postData && e.postData.contents) || '{}';
    if (mentah.length > 24 * 1024 * 1024) throw gagal_('INPUT', 'Permintaan terlalu besar.');
    const req = JSON.parse(mentah);
    if (!req || typeof req !== 'object' || Array.isArray(req)) throw gagal_('INPUT', 'Permintaan tidak valid.');
    if (req.action !== 'upload' && mentah.length > 1500000) throw gagal_('INPUT', 'Permintaan terlalu besar.');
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
    if (req.action === 'riwayatBA') return out_(riwayatBA_(user, req));
    if (req.action === 'pesanBA') return out_(pesanBA_(user, req));
    if (req.action === 'ubahBA') return out_(ubahBA_(user, req));
    throw gagal_('AKSI', 'Aksi tidak dikenal.');
  } catch (err) {
    if (err.kode) return out_({ ok: false, kode: err.kode, error: err.message });
    const idG = Utilities.getUuid().slice(0, 8);
    console.error('[' + idG + '] ' + err + (err && err.stack ? '\n' + err.stack : ''));
    return out_({ ok: false, kode: 'ERR', error: 'Terjadi kesalahan di server (kode ' + idG + '). Hubungi admin dengan kode ini.' });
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
      tulisBaris_('Pengguna', null, [email, 'Admin', true, false, false, '', true], seqBaru_());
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
  if (cache.get('x' + key)) throw gagal_('LOGIN', 'Sesi login tidak valid atau kedaluwarsa. Masuk lagi.');
  if (!email) {
    // pemeriksaan awal tanpa fetch: bentuk JWT, audiens, dan masa berlaku (melindungi kuota UrlFetch)
    const cid0 = PropertiesService.getScriptProperties().getProperty('CLIENT_ID');
    try {
      const bag = String(token).split('.');
      if (bag.length !== 3 || String(token).length > 4096) throw new Error('bentuk');
      const pl = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(bag[1])).getDataAsString());
      if (!cid0 || pl.aud !== cid0) throw new Error('aud');
      if (!(Number(pl.exp) * 1000 > Date.now())) throw new Error('exp');
    } catch (e) {
      try { cache.put('x' + key, '1', 120); } catch (e2) {}
      throw gagal_('LOGIN', 'Sesi login tidak valid atau kedaluwarsa. Masuk lagi.');
    }
    const r = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(token), { muteHttpExceptions: true });
    if (r.getResponseCode() !== 200) {
      try { cache.put('x' + key, '1', 120); } catch (e2) {}
      throw gagal_('LOGIN', 'Sesi login tidak valid atau kedaluwarsa. Masuk lagi.');
    }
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

/* ---------------- permohonan akun (disetujui admin) ---------------- */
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
  const nama = String(req.nama || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  const hp = String(req.hp || '').replace(/[^0-9+]/g, '').slice(0, 20);
  const peran = req.peran === 'QC' ? 'QC' : 'Verifikator';
  if (nama.length < 3) throw gagal_('INPUT', 'Isi nama lengkap.');
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const st = statusMohon_(email).status;
    if (st === 'TERDAFTAR') throw gagal_('INPUT', 'Akun sudah terdaftar. Muat ulang halaman lalu masuk.');
    if (st === 'MENUNGGU') throw gagal_('INPUT', 'Permohonan Anda sudah dikirim dan menunggu persetujuan admin.');
    if (st === 'DITOLAK') throw gagal_('INPUT', 'Permohonan Anda sebelumnya ditolak. Hubungi admin.');
    const baris = mohonBaris_();
    if (baris.filter(function (x) { return x.v[5] === 'Menunggu'; }).length >= 200) throw gagal_('INPUT', 'Antrean permohonan penuh. Hubungi admin.');
    mohonSheet_().appendRow([email, aman_(nama), "'" + hp, peran, wib_(), 'Menunggu', '', '']);
  } finally { lock.releaseLock(); }
  if (batas_('notifDaftar', 20, 3600)) beritahuManajer_('Permohonan akses baru', nama + ' (' + email + ', ' + peran + (hp ? ', HP ' + hp : '') + ') meminta akses ke portal TKDN. Buka menu Tim dan data > Permohonan akses untuk menyetujui atau menolak.');
  return { ok: true, status: 'MENUNGGU' };
}

/* ---------------- pemberitahuan (email, dan WhatsApp bila token Fonnte diisi) ----------------
 * Properti skrip opsional: NOTIF = off (matikan semua), FONNTE_TOKEN, PORTAL_URL.
 * Kegagalan kirim tidak menggagalkan permohonan. Perlu izin kirim email saat deploy. */
function tautan_() { const u = PropertiesService.getScriptProperties().getProperty('PORTAL_URL'); return u ? '\n\n' + u : ''; }

/* pembatas frekuensi sederhana (per kunci, per jendela detik). true = boleh lanjut */
function batas_(kunci, maks, detik) {
  try {
    const c = CacheService.getScriptCache(), k = 'b' + kunci;
    const n = Number(c.get(k) || 0);
    if (n >= maks) return false;
    c.put(k, String(n + 1), detik);
    return true;
  } catch (e) { return true; }
}
/* teks dari pengguna: satu baris/rapi, dipotong, tanpa tautan aktif yang mudah dipakai untuk phishing */
function teks_(x, maks) {
  return String(x == null ? '' : x).replace(/[\u0000-\u0008\u000b-\u001f]/g, ' ').replace(/https?:\/\//gi, '').slice(0, maks || 200);
}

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
  bacaTab_('Pengguna').filter(function (r) { return !r.del && r.v && (r.v[2] === true || String(r.v[2]).toLowerCase() === 'true') && aktif_(r.v[6]); })
    .forEach(function (r) {
      kirimEmail_(String(r.v[0]), subjek, isi + tautan_());
      kirimWa_(r.v[5], '[PORTAL TKDN] ' + subjek + '\n' + isi + tautan_());
    });
}

function daftarMohon_(user) {
  if (!user.m) throw gagal_('IZIN', 'Hanya admin.');
  const list = mohonBaris_().filter(function (x) { return x.v[5] === 'Menunggu'; }).map(function (x) {
    return { email: String(x.v[0]), nama: String(x.v[1]), hp: String(x.v[2]).replace(/^'/, ''), peran: String(x.v[3]), waktu: String(x.v[4]) };
  });
  return { ok: true, daftar: list };
}

function putuskan_(user, req) {
  if (!user.m) throw gagal_('IZIN', 'Hanya admin.');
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
      req.setuju ? 'Permohonan akses Anda disetujui. Silakan buka portal dan masuk dengan akun Google ini.' + tautan_() : 'Permohonan akses Anda tidak disetujui. Hubungi admin bila ada pertanyaan.');
  } finally { lock.releaseLock(); }
  return { ok: true };
}

/* akun aktif kecuali ditandai tidak aktif secara eksplisit (false, 0, tidak, no, nonaktif) */
function aktif_(x) {
  if (x === false || x === 0) return false;
  return ['false', '0', 'tidak', 'no', 'nonaktif', 'off'].indexOf(String(x).trim().toLowerCase()) < 0;
}

function cariUser_(email) {
  const r = bacaTab_('Pengguna').find(x => !x.del && String(x.v[0]).toLowerCase() === email);
  if (!r) return null;
  const v = r.v;
  if (!aktif_(v[6])) return null;
  const yes = x => x === true || String(x).toLowerCase() === 'true';
  return { email: email, nama: String(v[1]).trim(), m: yes(v[2]), v: yes(v[3]), q: yes(v[4]) };
}

/* ---------------- sinkron ---------------- */
function pull_(user, since) {
  const sekarang = Number(PropertiesService.getScriptProperties().getProperty('SEQ') || 0);
  const res = { ok: true, seq: sekarang, me: user, full: since === 0 || since > sekarang, ch: [] };
  if (user.m) gantiNamaAdmin_(user);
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
      res.ch.push({ s: s, r: r.rid, d: r.del ? 1 : 0, v: r.del ? null : enc_(v), q: r.seq }); // tanggal dikirim sebagai {$d}, bukan teks ISO
    });
  });
  return res;
}

function push_(user, ops) {
  const kabar = [];
  const hasil = pushInti_(user, ops, kabar);
  try { kabar.forEach(function (k) { kirimKabar_(user, k); }); } catch (e) { console.log('Gagal kirim kabar: ' + e); }
  return hasil;
}

const PB_MAKS_OPS = 200, PB_MAKS_KOLOM = 60, PB_MAKS_JSON = 45000;

/* periksa bentuk satu operasi sebelum disentuh; lempar galat bila tidak sah */
function cekOp_(op) {
  if (!op || typeof op !== 'object' || Array.isArray(op)) throw new Error('Operasi tidak valid.');
  if (typeof op.s !== 'string' || !Object.prototype.hasOwnProperty.call(TAB, op.s)) throw new Error('Tab tidak dikenal.');
  if (typeof op.r !== 'string' || !/^[A-Za-z0-9_-]{1,40}$/.test(op.r)) throw new Error('ID baris tidak valid.');
  if (!op.d) {
    if (!Array.isArray(op.v) || !op.v.length || op.v.length > PB_MAKS_KOLOM) throw new Error('Isi baris tidak valid.');
    if (JSON.stringify(op.v).length > PB_MAKS_JSON) throw new Error('Isi baris terlalu besar (maks. ' + PB_MAKS_JSON + ' karakter).');
  }
}

function pushInti_(user, ops, kabar) {
  if (!Array.isArray(ops)) throw gagal_('INPUT', 'Permintaan tidak valid.');
  if (ops.length > PB_MAKS_OPS) throw gagal_('INPUT', 'Terlalu banyak perubahan sekaligus (maks. ' + PB_MAKS_OPS + ').');
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  const prop = PropertiesService.getScriptProperties();
  let qTerakhir = Number(prop.getProperty('SEQ') || 0);
  try {
    const hasil = [];
    const cache = {};
    ops.forEach(function (op) {
      try {
        cekOp_(op);
        op.v = op.v ? dec_(op.v) : null;
        const def = TAB[op.s];
        if (!def) throw new Error('Tab tidak dikenal.');
        if (def.manajerSaja && !user.m) throw new Error('Hanya admin.');
        const baris = cache[op.s] || (cache[op.s] = bacaTab_(op.s));
        const ada = baris.find(function (r) { return r.rid === op.r; });
        const lama = ada && !ada.del ? ada.v : null;
        if (ada && ada.seq > (Number(op.b) || 0)) {
          if (!op.d && lama && JSON.stringify(lama) === JSON.stringify(op.v)) { hasil.push({ r: op.r, ok: true, q: ada.seq }); return; }
          if (op.d && ada.del) { hasil.push({ r: op.r, ok: true, q: ada.seq }); return; }
          hasil.push({ r: op.r, s: op.s, ok: false, why: 'Sudah diubah pengguna lain.', cur: ada.del ? { d: 1 } : { d: 0, v: enc_(ada.v), q: ada.seq } });
          return;
        }
        const alasan = izin_(user, op, lama);
        if (alasan) throw new Error(alasan);
        if (op.s === 'Pengguna') cekPengguna_(user, baris, op, lama);
        const q = ++qTerakhir;
        if (op.d) tulisBaris_(op.s, ada, null, q, op.r);
        else tulisBaris_(op.s, ada, op.v, q, op.r);
        if (!op.d && op.v && !(user.m && op.n)) { try { catatKabar_(kabar, op, lama); } catch (e) {} } // op.n: impor massal oleh admin, tanpa email
        if (ada) { ada.seq = q; ada.del = !!op.d; ada.v = op.d ? null : op.v; }
        else baris.push({ rid: op.r, seq: q, del: !!op.d, v: op.d ? null : op.v });
        hasil.push({ r: op.r, ok: true, q: q });
      } catch (e) {
        hasil.push({ r: op && op.r, s: op && op.s, ok: false, why: String(e.message || e), tolak: true });
      }
    });
    return { ok: true, hasil: hasil, seq: qTerakhir };
  } finally {
    // nomor urut disimpan SETELAH baris tertulis, supaya pull yang berjalan bersamaan tidak melewatkan baris
    try { prop.setProperty('SEQ', String(Math.max(qTerakhir, Number(prop.getProperty('SEQ') || 0)))); } catch (e) { console.error('Gagal simpan SEQ: ' + e); }
    lock.releaseLock();
  }
}

/* pengaman daftar pengguna: akun sendiri tidak bisa dihapus/dinonaktifkan, dan harus tersisa satu admin aktif */
function cekPengguna_(user, baris, op, lama) {
  const emailLama = lama ? String(lama[0]).toLowerCase() : '';
  if (op.d) {
    if (emailLama === user.email) throw new Error('Akun sendiri tidak bisa dihapus.');
    return;
  }
  cekNamaUnik_(baris, op);
  const adminAktif = function (v) { return v && (v[2] === true || String(v[2]).toLowerCase() === 'true') && aktif_(v[6]); };
  if (String(op.v[0]).toLowerCase() === user.email && !aktif_(op.v[6])) throw new Error('Akun sendiri tidak bisa dinonaktifkan.');
  if (lama && adminAktif(lama) && !adminAktif(op.v)) {
    const lain = baris.filter(function (r) { return r.rid !== op.r && !r.del && adminAktif(r.v); }).length;
    if (!lain) throw new Error('Harus tersisa minimal satu admin aktif.');
  }
}

/* nama pengguna harus unik: kepemilikan pekerjaan dan penerima notifikasi dicocokkan lewat nama */
function cekNamaUnik_(baris, op) {
  const nama = String(op.v[1] || '').replace(/\s+/g, ' ').trim();
  if (nama.length < 3) throw new Error('Nama pengguna minimal 3 karakter.');
  op.v[1] = nama;
  const kembar = baris.find(function (r) { return r.rid !== op.r && !r.del && r.v && String(r.v[1]).replace(/\s+/g, ' ').trim().toLowerCase() === nama.toLowerCase(); });
  if (kembar) throw new Error('Nama "' + nama + '" sudah dipakai pengguna lain. Gunakan nama yang berbeda.');
}

/* aturan hak akses; kembalikan teks alasan bila ditolak */
function izin_(user, op, lama) {
  if (user.m) return '';
  const s = op.s;
  if (s === 'Pengguna') return 'Hanya admin yang boleh mengatur pengguna.';
  if (s === 'DataMaster') return 'Hanya admin.';
  if (op.d) return 'Hanya admin yang boleh menghapus.';
  const milik = function (id) { return milik_(user, id); };
  if (s === 'DataProyek') {
    if (!lama) return 'Hanya admin yang boleh menambah proyek.';
    if (!(String(lama[9]).trim() === user.nama || String(lama[10]).trim() === user.nama)) return 'Bukan pekerjaan Anda.';
    if (String(op.v[0]) !== String(lama[0]) || String(op.v[9] || '') !== String(lama[9] || '') || String(op.v[10] || '') !== String(lama[10] || ''))
      return 'Penunjukan verifikator/QC hanya oleh admin.';
    return '';
  }
  if (s === 'RiwayatJeda' || s === 'RiwayatTahapan' || s === 'PortalJob') {
    if (lama && String(lama[0]) !== String(op.v[0])) return 'ID pekerjaan pada baris tidak boleh diubah.';
    if (lama && !milik(lama[0])) return 'Bukan pekerjaan Anda.';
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

/* tipe berkas ditentukan server dari ekstensi, bukan dari klien */
function mimeDari_(nama) {
  const e = String(nama).split('.').pop().toLowerCase();
  return { pdf: 'application/pdf', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg' }[e] || 'application/octet-stream';
}

function upload_(user, req) {
  const id = idAman_(req.id);
  if (!milik_(user, req.id)) throw gagal_('IZIN', 'Bukan pekerjaan Anda.');
  const nama = String(req.nama || '').replace(/[\\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 120);
  if (!EKSTENSI.test(nama)) throw gagal_('INPUT', 'Jenis berkas tidak diizinkan (PDF, Word, Excel, gambar).');
  const b64 = String(req.data || '');
  if (!b64.length || b64.length > Math.ceil(MAKS_BYTE * 4 / 3) + 8) throw gagal_('INPUT', 'Ukuran berkas harus 1 byte sampai 15 MB.');
  if (!batas_('upload' + user.email, 30, 3600)) throw gagal_('INPUT', 'Terlalu banyak unggahan. Coba lagi satu jam lagi.');
  const bytes = Utilities.base64Decode(b64);
  if (!bytes.length || bytes.length > MAKS_BYTE) throw gagal_('INPUT', 'Ukuran berkas harus 1 byte sampai 15 MB.');
  const mimeSah = mimeDari_(nama);
  const waktu = Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyyMMdd-HHmmss');
  const f = folderJob_(id).createFile(Utilities.newBlob(bytes, mimeSah, waktu + ' ' + nama));
  return { ok: true, file: { id: f.getId(), nama: nama, mime: mimeSah, size: bytes.length } };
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
function aman_(x) { return (typeof x === 'string' && /^[=+@\-\t\r]/.test(x)) ? "'" + x : x; }
function gagal_(kode, pesan) { const e = new Error(pesan); e.kode = kode; return e; }
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

/* ---------------- penomoran BA otomatis ---------------- */
// Format: 001/BBSPJPPI/BA-VL/TKDN/XII/2026. Urutan kembali ke 001 setiap bulan.
// Mengambil nomor: Admin dan Verifikator yang sudah login. Tanpa kunci API.
// Riwayat, pesan nomor, ubah, dan batalkan: hanya Admin.
// Nomor berikutnya = Urut terbesar di bulan itu + 1 (nomor Batal tetap dihitung, tidak dipakai ulang).
// Melanjutkan nomor lama: isi Script properties PERIODE_AWAL (mis. 2026-12) dan URUT_AWAL (nomor berikutnya).
const BA_KODE = 'BBSPJPPI/BA-VL/TKDN';
const BA_ROMAWI = ['I','II','III','IV','V','VI','VII','VIII','IX','X','XI','XII'];
const BA_HEAD = ['Waktu', 'Tahun', 'Bulan', 'Urut', 'Nomor BA', 'Perusahaan', 'Verifikator', 'Diambil oleh', 'Status', 'Diubah'];

function logBA_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName('Log Nomor BA');
  if (!sh) {
    sh = ss.insertSheet('Log Nomor BA');
    sh.appendRow(BA_HEAD);
    sh.setFrozenRows(1);
  } else if (String(sh.getRange(1, 9).getValue()) !== 'Status') {
    sh.getRange(1, 9, 1, 2).setValues([['Status', 'Diubah']]);   // sheet dari versi sebelumnya
  }
  return sh;
}
function bersihBA_(x) { x = String(x || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 200); return /^[=+\-@]/.test(x) ? "'" + x : x; }
function periodeBA_() {
  const now = new Date();
  return { now: now, tahun: Number(Utilities.formatDate(now, 'Asia/Jakarta', 'yyyy')), bulan: Number(Utilities.formatDate(now, 'Asia/Jakarta', 'M')) };
}
function barisBA_(sh, tahun, bulan) {
  const out = [];
  sh.getDataRange().getValues().forEach(function (r, i) {
    if (i === 0) return;
    if (Number(r[1]) === tahun && Number(r[2]) === bulan && Number(r[3]) > 0) out.push({ row: i + 1, v: r });
  });
  return out;
}
function awalBA_(tahun, bulan) {
  const props = PropertiesService.getScriptProperties();
  const periode = tahun + '-' + String(bulan).padStart(2, '0');
  return props.getProperty('PERIODE_AWAL') === periode ? Number(props.getProperty('URUT_AWAL') || 1) : 1;
}
function tulisNomorBA_(sh, user, tahun, bulan, urut, req, now) {
  const no = String(urut).padStart(3, '0') + '/' + BA_KODE + '/' + BA_ROMAWI[bulan - 1] + '/' + tahun;
  sh.appendRow([now, tahun, bulan, urut, no, bersihBA_(req.perusahaan), bersihBA_(req.verifikator), user.email + ' (' + user.nama + ')', 'Aktif', '']);
  return no;
}
function dalamKunciBA_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { try { lock.releaseLock(); } catch (x) {} }
}
function nomorBA_(user, req) {
  if (!user.m && !user.v) throw gagal_('IZIN', 'Hanya Admin atau Verifikator yang dapat mengambil nomor BA.');
  if (!user.m && !batas_('nba' + user.email, 30, 3600)) throw gagal_('INPUT', 'Terlalu sering mengambil nomor BA. Coba lagi nanti atau hubungi admin.');
  return dalamKunciBA_(function () {
    const sh = logBA_(), p = periodeBA_();
    let maks = awalBA_(p.tahun, p.bulan) - 1;
    barisBA_(sh, p.tahun, p.bulan).forEach(function (b) { maks = Math.max(maks, Number(b.v[3])); });
    if (maks + 1 > 999) throw gagal_('INPUT', 'Nomor BA bulan ini sudah mencapai 999. Hubungi admin.');
    return { ok: true, no_ba: tulisNomorBA_(sh, user, p.tahun, p.bulan, maks + 1, req, p.now) };
  });
}

// Admin: daftar nomor satu bulan beserta nomor yang kosong (celah).
function riwayatBA_(user, req) {
  if (!user.m) throw gagal_('IZIN', 'Hanya Admin.');
  const p = periodeBA_(), tahun = Number(req.tahun) || p.tahun, bulan = Number(req.bulan) || p.bulan;
  const sh = logBA_(), baris = barisBA_(sh, tahun, bulan);
  let maks = awalBA_(tahun, bulan) - 1;
  const ada = {};
  baris.forEach(function (b) { const u = Number(b.v[3]); ada[u] = true; maks = Math.max(maks, u); });
  const kosong = [];
  for (let u = awalBA_(tahun, bulan); u <= maks; u++) if (!ada[u]) kosong.push(u);
  baris.sort(function (a, b) { return Number(a.v[3]) - Number(b.v[3]); });
  return {
    ok: true, tahun: tahun, bulan: bulan, kosong: kosong,
    daftar: baris.map(function (b) {
      const v = b.v;
      return { row: b.row, waktu: v[0] instanceof Date ? v[0].toISOString() : String(v[0]), urut: Number(v[3]), no: String(v[4]),
        perusahaan: String(v[5]), verifikator: String(v[6]), oleh: String(v[7]), status: String(v[8] || 'Aktif'), diubah: String(v[9] || '') };
    })
  };
}

// Admin: ambil nomor atas nama orang lain, dapat mengisi nomor kosong atau bulan sebelumnya.
// req: perusahaan, verifikator, tahun/bulan (opsional), urut (opsional: nomor kosong yang dipilih)
function pesanBA_(user, req) {
  if (!user.m) throw gagal_('IZIN', 'Hanya Admin.');
  return dalamKunciBA_(function () {
    const sh = logBA_(), p = periodeBA_();
    const tahun = Number(req.tahun) || p.tahun, bulan = Number(req.bulan) || p.bulan;
    if (bulan < 1 || bulan > 12 || tahun < 2020 || tahun > 2100) throw gagal_('DATA', 'Bulan atau tahun tidak valid.');
    const baris = barisBA_(sh, tahun, bulan);
    let maks = awalBA_(tahun, bulan) - 1;
    const ada = {};
    baris.forEach(function (b) { const u = Number(b.v[3]); ada[u] = true; maks = Math.max(maks, u); });
    let urut = req.urut === undefined || req.urut === null || req.urut === '' ? maks + 1 : Number(req.urut);
    if (!(urut >= 1) || urut !== Math.floor(urut) || urut > 9999) throw gagal_('DATA', 'Nomor urut tidak valid.');
    if (ada[urut]) throw gagal_('DATA', 'Nomor ' + String(urut).padStart(3, '0') + ' bulan itu sudah ada di log.');
    if (urut < awalBA_(tahun, bulan)) throw gagal_('DATA', 'Nomor itu sudah terpakai di sistem lama (di bawah URUT_AWAL).');
    if (urut > maks + 1) throw gagal_('DATA', 'Nomor terlalu jauh. Nomor berikutnya adalah ' + String(maks + 1).padStart(3, '0') + '.');
    return { ok: true, no_ba: tulisNomorBA_(sh, user, tahun, bulan, urut, req, p.now) };
  });
}

// Admin: ubah perusahaan, verifikator, atau status (Aktif/Batal) satu nomor. Nomor dan urutnya tidak berubah.
function ubahBA_(user, req) {
  if (!user.m) throw gagal_('IZIN', 'Hanya Admin.');
  return dalamKunciBA_(function () {
    const sh = logBA_(), row = Number(req.row);
    if (!(row >= 2) || row > sh.getLastRow()) throw gagal_('DATA', 'Baris tidak ditemukan. Muat ulang daftar.');
    const v = sh.getRange(row, 1, 1, 10).getValues()[0];
    if (String(v[4]) !== String(req.no)) throw gagal_('DATA', 'Data sudah berubah. Muat ulang daftar.');
    const status = req.status === undefined ? String(v[8] || 'Aktif') : String(req.status);
    if (status !== 'Aktif' && status !== 'Batal') throw gagal_('DATA', 'Status harus Aktif atau Batal.');
    const per = req.perusahaan === undefined ? String(v[5]) : bersihBA_(req.perusahaan);
    const ver = req.verifikator === undefined ? String(v[6]) : bersihBA_(req.verifikator);
    const cat = user.email + ' ' + Utilities.formatDate(new Date(), 'Asia/Jakarta', 'dd/MM/yyyy HH:mm');
    sh.getRange(row, 6, 1, 2).setValues([[per, ver]]);
    sh.getRange(row, 9, 1, 2).setValues([[status, cat]]);
    return { ok: true };
  });
}

/* ---------------- pemberitahuan email: penugasan, jadwal, jeda, dan pengingat SLA ----------------
 * Pemberitahuan langsung dikirim saat perubahan tersimpan (penugasan, jadwal verlap, mulai jeda).
 * Pengingat SLA dikirim harian oleh pemicu waktu (jalankan pasangPengingat() sekali dari editor).
 * Matikan semuanya dengan Script property NOTIF = off.
 * Aturan SLA dan hari libur di bawah harus SAMA dengan Code.gs monitoring. */
const PB_SLA = { admin: 2, tunggu: 5, verif: 10 };
const PB_BATAS_JEDA = 5;   // hari kerja jeda sebelum diingatkan (Script property JEDA_PENGINGAT_HARI mengubahnya)
const PB_LIBUR = [
  '2025-01-01', '2025-01-27', '2025-03-29', '2025-12-25', '2025-12-26', '2026-01-01', '2026-01-16', '2026-02-16',
  '2026-02-17', '2026-03-18', '2026-03-19', '2026-03-20', '2026-03-23', '2026-03-24', '2026-04-03', '2026-05-01',
  '2026-05-14', '2026-05-15', '2026-05-27', '2026-05-28', '2026-06-01', '2026-06-16', '2026-08-17', '2026-08-25',
  '2026-12-24', '2026-12-25', '2027-01-01', '2027-01-05', '2027-02-05', '2027-02-06', '2027-03-08', '2027-03-09',
  '2027-03-10', '2027-03-11', '2027-03-12', '2027-03-15', '2027-03-25', '2027-03-26', '2027-03-28', '2027-05-01',
  '2027-05-06', '2027-05-17', '2027-05-18', '2027-05-19', '2027-05-20', '2027-06-01', '2027-06-06', '2027-08-15',
  '2027-08-17', '2027-12-24', '2027-12-25', '2027-12-26'
];

function tglStr_(v) {
  if (v instanceof Date) return isNaN(v.getTime()) ? '' : Utilities.formatDate(v, 'Asia/Jakarta', 'yyyy-MM-dd');
  const s = String(v == null ? '' : v).trim();
  if (!s || s === '-') return '';
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2);
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
  return '';
}
function tglIndo_(s) { return s ? s.slice(8, 10) + '/' + s.slice(5, 7) + '/' + s.slice(0, 4) : '-'; }

// Hari kerja dari tanggal a sampai sebelum tanggal b (yyyy-MM-dd), tanpa Sabtu, Minggu, dan hari libur.
function hariKerja_(a, b) {
  if (!a || !b) return 0;
  let d = Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10));
  const t = Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10));
  let c = 0;
  if (t - d > 3660 * 86400000) return 3660;
  while (d < t) {
    const dt = new Date(d), w = dt.getUTCDay();
    const k = dt.getUTCFullYear() + '-' + ('0' + (dt.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + dt.getUTCDate()).slice(-2);
    if (w !== 0 && w !== 6 && PB_LIBUR.indexOf(k) < 0) c++;
    d += 86400000;
  }
  return c;
}

// Sama dengan perhitungan getDataDashboard() di Code.gs monitoring.
function slaProyek_(v, hariIni) {
  const tahapan = String(v[11] || '').trim();
  const tMasuk = tglStr_(v[13]), tAdmin = tglStr_(v[14]), tSertif = tglStr_(v[20]), tPend = tglStr_(v[27]);
  const jedaAktif = String(v[28]).trim().toUpperCase() === 'TRUE';
  const isPaused = tahapan.indexOf('Dikembalikan') >= 0 || jedaAktif;
  const mulai = tAdmin || tMasuk;
  const real = mulai ? hariKerja_(mulai, tSertif || hariIni) : 0;
  let perusahaan = parseInt(v[26]) || 0;
  if (isPaused && tPend) perusahaan += Math.max(hariKerja_(tPend, hariIni), 0);
  const durasi = Math.max(real - perusahaan, 0);
  const batas = tahapan === 'Verifikasi Admin' ? PB_SLA.admin : tahapan === 'Perusahaan Kirim Dokumen' ? PB_SLA.tunggu : PB_SLA.verif;
  const up = tahapan.toUpperCase();
  let sla;
  if (tahapan === 'Sertifikat Terbit') sla = 'SELESAI';
  else if (up.indexOf('DITOLAK') >= 0 || up.indexOf('TOLAK') >= 0) sla = 'DITOLAK';
  else if (isPaused) sla = 'PAUSED';
  else sla = durasi > batas ? 'OVERDUE' : (durasi >= batas - 1 ? 'WARNING' : 'AMAN');
  return { sla: sla, durasi: durasi, batas: batas, tahapan: tahapan, jedaAktif: jedaAktif, sejak: tPend,
    jedaHari: jedaAktif && tPend ? hariKerja_(tPend, hariIni) : 0 };
}

function orang_(nama) {
  nama = String(nama || '').trim();
  if (!nama) return null;
  const r = bacaTab_('Pengguna').find(function (x) { return !x.del && x.v && aktif_(x.v[6]) && String(x.v[1]).trim() === nama; });
  return r ? { email: String(r.v[0]), hp: r.v[5], nama: nama } : null;
}
function kabarKe_(orang, subjek, isi, ringkas) {
  if (!orang) return;
  kirimEmail_(orang.email, subjek, isi + tautan_());
  kirimWa_(orang.hp, '[PORTAL TKDN] ' + (ringkas || subjek) + tautan_());
}
function jedaAktifMap_() {
  const peta = {};
  bacaTab_('RiwayatJeda').forEach(function (r) {
    if (r.del || !r.v) return;
    if (String(r.v[11]).trim() === 'AKTIF') peta[String(r.v[0])] = { alasan: String(r.v[4] || ''), dokumen: String(r.v[5] || '') };
  });
  return peta;
}

function catatKabar_(kabar, op, lama) {
  const v = op.v;
  if (op.s === 'DataProyek') {
    [[9, 'Verifikator'], [10, 'QC']].forEach(function (p) {
      const baru = String(v[p[0]] || '').trim(), lalu = lama ? String(lama[p[0]] || '').trim() : '';
      if (baru && baru !== lalu) kabar.push({ t: 'tugas', peran: p[1], nama: baru, id: v[0], perusahaan: v[2], produk: v[4], jenis: v[1] });
    });
    const on = String(v[28]).trim().toUpperCase() === 'TRUE', dulu = !!lama && String(lama[28]).trim().toUpperCase() === 'TRUE';
    if (on && !dulu) kabar.push({ t: 'jeda', id: v[0], perusahaan: v[2], verifikator: String(v[9] || '').trim(), sejak: tglStr_(v[27]) });
  } else if (op.s === 'PortalJob') {
    let baru = '', lalu = '';
    try { baru = String(JSON.parse(v[1]).visit || ''); } catch (e) {}
    try { lalu = lama ? String(JSON.parse(lama[1]).visit || '') : ''; } catch (e) {}
    if (baru && baru !== lalu) kabar.push({ t: 'jadwal', id: v[0], tanggal: baru });
  }
}

function kirimKabar_(pelaku, k) {
  k.perusahaan = teks_(k.perusahaan, 150); k.produk = teks_(k.produk, 150); k.jenis = teks_(k.jenis, 80); k.id = teks_(k.id, 40);
  if (k.t === 'tugas') {
    if (k.nama === pelaku.nama) return;
    if (!batas_('tugas' + k.id + k.nama, 3, 3600)) return;
    kabarKe_(orang_(k.nama), 'Penugasan baru: ' + k.perusahaan,
      'Halo ' + k.nama + ',\n\nAnda ditugaskan sebagai ' + k.peran + ' untuk pekerjaan berikut:\n\n' +
      'Perusahaan : ' + k.perusahaan + '\nProduk     : ' + k.produk + '\nID Proyek  : ' + k.id + '\nJenis      : ' + k.jenis +
      '\n\nDitugaskan oleh ' + pelaku.nama + '. Buka portal untuk melihat detail dan tahapan pekerjaan.',
      'Anda ditugaskan sebagai ' + k.peran + ': ' + k.perusahaan + ' (' + k.id + ')');
  } else if (k.t === 'jadwal') {
    const p = bacaTab_('DataProyek').find(function (r) { return !r.del && r.v && String(r.v[0]) === String(k.id); });
    if (!p) return;
    const ver = String(p.v[9] || '').trim();
    if (!ver || ver === pelaku.nama) return;
    kabarKe_(orang_(ver), 'Jadwal verifikasi lapangan: ' + p.v[2],
      'Halo ' + ver + ',\n\nVerifikasi lapangan untuk ' + p.v[2] + ' (ID ' + k.id + ') dijadwalkan pada ' + tglIndo_(k.tanggal) + '.',
      'Jadwal verlap ' + p.v[2] + ': ' + tglIndo_(k.tanggal));
  } else if (k.t === 'jeda') {
    if (!batas_('jeda' + k.id, 2, 3600)) return;
    const info = jedaAktifMap_()[String(k.id)] || {};
    info.dokumen = teks_(info.dokumen, 300); info.alasan = teks_(info.alasan, 300);
    k.perusahaan = teks_(k.perusahaan, 150); k.verifikator = teks_(k.verifikator, 100);
    beritahuManajer_('Jeda SLA: ' + k.perusahaan,
      'SLA pekerjaan ' + k.perusahaan + ' (ID ' + k.id + ') dijeda' + (k.verifikator ? ' oleh ' + k.verifikator : '') +
      (k.sejak ? ' sejak ' + tglIndo_(k.sejak) : '') + ', menunggu dokumen perusahaan lengkap.' +
      (info.dokumen ? '\nDokumen yang diminta: ' + info.dokumen : '') + (info.alasan ? '\nAlasan: ' + info.alasan : '') +
      '\n\nPengingat otomatis akan dikirim bila jeda berlangsung lebih lama dari batas.');
  }
}

function daftarItem_(judul, items, fmt) {
  return items.length ? judul + '\n' + items.map(fmt).join('\n') + '\n\n' : '';
}

function jalankanPengingat_(kering) {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('NOTIF') === 'off') return 'NOTIF=off: tidak mengirim.';
  const hariIni = Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd');
  const w = new Date(Date.UTC(+hariIni.slice(0, 4), +hariIni.slice(5, 7) - 1, +hariIni.slice(8, 10))).getUTCDay();
  if (!kering && (w === 0 || w === 6 || PB_LIBUR.indexOf(hariIni) >= 0)) return 'Hari libur: tidak mengirim.';
  const batasJeda = Number(props.getProperty('JEDA_PENGINGAT_HARI') || PB_BATAS_JEDA);
  const jeda = jedaAktifMap_();
  const per = {}, semua = { telat: [], jeda: [] };
  bacaTab_('DataProyek').forEach(function (r) {
    if (r.del || !r.v) return;
    const s = slaProyek_(r.v, hariIni), nama = String(r.v[9] || '').trim();
    const dasar = { id: String(r.v[0]), perusahaan: String(r.v[2]), ver: nama || '(belum ada verifikator)', tahap: s.tahapan };
    const mohon = per[nama] || (per[nama] = { telat: [], jeda: [] });
    if (s.sla === 'OVERDUE') {
      const it = Object.assign({ durasi: s.durasi, batas: s.batas }, dasar);
      semua.telat.push(it); mohon.telat.push(it);
    }
    if (s.jedaAktif && s.jedaHari > batasJeda) {
      const j = jeda[dasar.id] || {};
      const it = Object.assign({ hari: s.jedaHari, sejak: s.sejak, dokumen: j.dokumen || '' }, dasar);
      semua.jeda.push(it); mohon.jeda.push(it);
    }
  });
  const fT = function (i) { return '- ' + i.perusahaan + ' (ID ' + i.id + '), tahap ' + i.tahap + ', ' + i.durasi + '/' + i.batas + ' hari kerja'; };
  const fJ = function (i) { return '- ' + i.perusahaan + ' (ID ' + i.id + '), dijeda ' + i.hari + ' hari kerja sejak ' + tglIndo_(i.sejak) + (i.dokumen ? '. Dokumen diminta: ' + i.dokumen : ''); };
  const kirim = [];
  Object.keys(per).forEach(function (nama) {
    const x = per[nama];
    if (!nama || (!x.telat.length && !x.jeda.length)) return;
    const o = orang_(nama);
    if (!o) return;
    kirim.push({ o: o, subjek: 'Pengingat: ' + x.telat.length + ' pekerjaan melewati SLA, ' + x.jeda.length + ' jeda lama',
      isi: 'Halo ' + nama + ',\n\n' + daftarItem_('Pekerjaan yang sudah melewati batas SLA:', x.telat, fT) +
        daftarItem_('Pekerjaan yang dijeda menunggu dokumen perusahaan lebih dari ' + batasJeda + ' hari kerja:', x.jeda, fJ) +
        'Mohon ditindaklanjuti. Bila dokumen perusahaan sudah lengkap, lanjutkan SLA di menu Update progres.',
      ringkas: 'Pengingat: ' + x.telat.length + ' melewati SLA, ' + x.jeda.length + ' jeda lama' });
  });
  if (semua.telat.length || semua.jeda.length) {
    const fTm = function (i) { return fT(i) + ' [' + i.ver + ']'; }, fJm = function (i) { return fJ(i) + ' [' + i.ver + ']'; };
    bacaTab_('Pengguna').filter(function (r) { return !r.del && r.v && (r.v[2] === true || String(r.v[2]).toLowerCase() === 'true') && aktif_(r.v[6]); })
      .forEach(function (r) {
        kirim.push({ o: { email: String(r.v[0]), hp: r.v[5] }, subjek: 'Ringkasan SLA: ' + semua.telat.length + ' melewati batas, ' + semua.jeda.length + ' jeda lama',
          isi: 'Ringkasan pekerjaan yang perlu perhatian:\n\n' + daftarItem_('Melewati batas SLA:', semua.telat, fTm) +
            daftarItem_('Dijeda menunggu dokumen perusahaan lebih dari ' + batasJeda + ' hari kerja:', semua.jeda, fJm),
          ringkas: 'Ringkasan SLA: ' + semua.telat.length + ' melewati batas, ' + semua.jeda.length + ' jeda lama' });
      });
  }
  kirim.forEach(function (k) {
    if (kering) console.log('KE ' + k.o.email + ' | ' + k.subjek + '\n' + k.isi);
    else kabarKe_(k.o, k.subjek, k.isi, k.ringkas);
  });
  return (kering ? 'Pratinjau: ' : 'Terkirim: ') + kirim.length + ' pesan; ' + semua.telat.length + ' melewati SLA, ' + semua.jeda.length + ' jeda lama.';
}

// Dipanggil pemicu harian.
function kirimPengingat() { return jalankanPengingat_(false); }
// Hanya mencatat isi pesan di log (Executions), tanpa mengirim apa pun.
function pratinjauPengingat() { return jalankanPengingat_(true); }
// Jalankan SEKALI dari editor Apps Script untuk memasang pengingat harian pukul 07.00 (zona waktu proyek).
function pasangPengingat() {
  hapusPengingat();
  ScriptApp.newTrigger('kirimPengingat').timeBased().everyDays(1).atHour(7).create();
  return 'Pengingat harian dipasang (sekitar pukul 07.00).';
}
function hapusPengingat() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'kirimPengingat') ScriptApp.deleteTrigger(t); });
}

/* ---------------- cadangan otomatis ----------------
 * Menyalin seluruh Spreadsheet ke folder Drive "Portal TKDN BBSPJPPI/Cadangan" dan menyimpan 14 salinan terakhir.
 * Jalankan pasangCadangan sekali dari editor; cadangan berjalan tiap hari sekitar pukul 02.00. */
const PB_CADANGAN_SIMPAN = 14;
function cadangkan() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const root = folderRoot_();
  const it = root.getFoldersByName('Cadangan');
  const dir = it.hasNext() ? it.next() : root.createFolder('Cadangan');
  const nama = 'Cadangan ' + Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd HHmm');
  DriveApp.getFileById(ss.getId()).makeCopy(nama, dir);
  const daftar = [];
  const fs = dir.getFiles();
  while (fs.hasNext()) { const f = fs.next(); if (String(f.getName()).indexOf('Cadangan ') === 0) daftar.push({ f: f, n: f.getName() }); }
  daftar.sort(function (a, b) { return a.n < b.n ? 1 : -1; });
  daftar.slice(PB_CADANGAN_SIMPAN).forEach(function (x) { try { x.f.setTrashed(true); } catch (e) { console.error('Gagal hapus cadangan lama: ' + e); } });
  return nama;
}
function pasangCadangan() {
  hapusCadangan();
  ScriptApp.newTrigger('cadangkan').timeBased().everyDays(1).atHour(2).create();
  return 'Cadangan harian dipasang (sekitar pukul 02.00).';
}
function hapusCadangan() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'cadangkan') ScriptApp.deleteTrigger(t); });
}

// Satu kali: akun admin yang namanya masih "Manajer" diganti menjadi "Admin" (bila nama itu belum dipakai orang lain),
// dan judul kolom peran di tab Pengguna ikut disesuaikan.
function gantiNamaAdmin_(user) {
  if (user.nama !== 'Admin' && user.nama !== 'Manajer') return;
  try {
    const sh = tabSheet_('Pengguna');
    if (String(sh.getRange(1, 7).getValue()) === 'Manajer') sh.getRange(1, 7).setValue('Admin');
    if (user.nama !== 'Manajer') return;
    dalamKunciBA_(function () {
      const baris = bacaTab_('Pengguna').filter(function (x) { return !x.del && x.v; });
      if (baris.some(function (x) { return String(x.v[1]).trim() === 'Admin'; })) return;
      const r = baris.find(function (x) { return String(x.v[0]).toLowerCase() === String(user.email).toLowerCase(); });
      if (!r) return;
      const v = r.v.slice(); v[1] = 'Admin';
      tulisBaris_('Pengguna', r, v, seqBaru_());
      user.nama = 'Admin';
    });
  } catch (e) { console.log('Gagal mengganti nama admin: ' + e); }
}
