/**
 * Penyimpanan bersama untuk aplikasi Form Evaluator QC TKDN.
 * Menyimpan daftar penandatangan (nama, peran, gambar tanda tangan) dan daftar
 * Dasar Penilaian di satu file JSON di Google Drive milik pemilik script.
 *
 * ISI DUA KODE di bawah (kode berbeda, panjang, acak), lalu deploy sebagai Web app
 * (lihat PANDUAN.md):
 *  - USER_KEY  : dibagikan ke semua pengguna. Boleh menambah penandatangan dan
 *                mengubah tanda tangan miliknya sendiri (dilindungi PIN).
 *  - ADMIN_KEY : untuk admin saja. Boleh semuanya (hapus, ubah, atur PIN,
 *                kelola Dasar Penilaian, pulihkan cadangan).
 */
const USER_KEY = 'GANTI-KODE-PENGGUNA';
const ADMIN_KEY = 'GANTI-KODE-ADMIN';
const FILE_NAME = 'QC TKDN - Data Master.json';

function doGet() {
  return ContentService.createTextOutput('QC TKDN API aktif');
}

function doPost(e) {
  let out;
  try {
    const req = JSON.parse(e.postData.contents);
    const role = roleOf_(req.key);
    const lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try { out = handle_(req, role); } finally { lock.releaseLock(); }
  } catch (err) {
    out = { ok: false, error: String((err && err.message) || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function set_(k) { return !!k && String(k).indexOf('GANTI') !== 0; }

function roleOf_(key) {
  if (!set_(USER_KEY) || !set_(ADMIN_KEY)) throw new Error('USER_KEY dan ADMIN_KEY belum diatur di Code.gs');
  if (USER_KEY === ADMIN_KEY) throw new Error('USER_KEY dan ADMIN_KEY tidak boleh sama');
  if (key === ADMIN_KEY) return 'admin';
  if (key === USER_KEY) return 'user';
  throw new Error('Kode akses salah');
}

function handle_(req, role) {
  const m = read_();
  const needAdmin = () => { if (role !== 'admin') throw new Error('Hanya admin yang boleh melakukan ini'); };
  switch (req.action) {
    case 'get':
      break;
    case 'saveFile': { // arsipkan hasil (PDF/Excel) ke folder Drive: Hasil / Jenis Evaluasi / Tahun
      const MIME = { pdf: 'application/pdf', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
      const name = safeName_(req.name);
      const ext = name.split('.').pop().toLowerCase();
      if (!MIME[ext]) throw new Error('Jenis file tidak didukung');
      const data = String(req.data || '');
      if (!data || data.length > 25000000) throw new Error('Ukuran file tidak valid');
      const jenis = safeName_(req.jenis) || 'Lainnya';
      const year = /^\d{4}$/.test(String(req.year)) ? String(req.year) : String(new Date().getFullYear());
      const folder = sub_(sub_(root_(), jenis), year);
      const finalName = uniqueName_(folder, name);
      const f = folder.createFile(Utilities.newBlob(Utilities.base64Decode(data), MIME[ext], finalName));
      return { ok: true, role: role, name: finalName, url: f.getUrl(), folderUrl: folder.getUrl() };
    }
    case 'connect': // admin: gabungkan data dari browser; pengguna: hanya membaca
      if (role === 'admin') {
        const inc = req.master || {};
        (inc.signers || []).forEach(raw => {
          const s = cleanSigner_(raw);
          if (!m.signers.some(x => x.id === s.id)) m.signers.push(s);
        });
        cleanRules_(inc.rules || []).forEach(r => { if (m.rules.indexOf(r) < 0) m.rules.push(r); });
        write_(m);
      }
      break;
    case 'addSigner': {
      const s = cleanSigner_(req.signer);
      if (m.signers.some(x => x.id === s.id)) throw new Error('ID penandatangan sudah ada');
      if (role !== 'admin' || req.pin) setPin_(s, req.pin);
      m.signers.push(s);
      write_(m);
      break;
    }
    case 'updateSigner': {
      const s = cleanSigner_(req.signer);
      const i = m.signers.findIndex(x => x.id === s.id);
      if (i < 0) throw new Error('Penandatangan tidak ditemukan');
      const old = m.signers[i];
      if (role !== 'admin') {
        if (!old.pinHash) throw new Error('Penandatangan ini belum memiliki PIN. Hubungi admin.');
        if (!checkPin_(old, req.pin)) { Utilities.sleep(800); throw new Error('PIN salah'); }
      }
      s.pinHash = old.pinHash; s.pinSalt = old.pinSalt;
      if (req.newPin) setPin_(s, req.newPin);
      m.signers[i] = s;
      write_(m);
      break;
    }
    case 'deleteSigner':
      needAdmin();
      m.signers = m.signers.filter(x => x.id !== String(req.id));
      write_(m);
      break;
    case 'setRules':
      needAdmin();
      m.rules = cleanRules_(req.rules);
      write_(m);
      break;
    case 'replaceAll': { // pulihkan cadangan; PIN yang ada dipertahankan
      needAdmin();
      const inc = req.master || {};
      m.signers = (inc.signers || []).map(raw => {
        const s = cleanSigner_(raw);
        const old = m.signers.find(x => x.id === s.id);
        if (old) { s.pinHash = old.pinHash; s.pinSalt = old.pinSalt; }
        return s;
      });
      m.rules = cleanRules_(inc.rules || []);
      write_(m);
      break;
    }
    default:
      throw new Error('Aksi tidak dikenal');
  }
  return { ok: true, role: role, master: { signers: m.signers.map(pub_), rules: m.rules }, rev: m.rev };
}

/* ---- Arsip Drive ---- */
function safeName_(s) { return String(s || '').replace(/[\\\/:*?"<>|\u0000-\u001f]/g, '').trim().slice(0, 120); }
function root_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('ROOT_ID');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) { /* dibuat ulang */ } }
  const f = DriveApp.createFolder('QC TKDN - Hasil');
  props.setProperty('ROOT_ID', f.getId());
  return f;
}
function sub_(parent, name) {
  const it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}
function uniqueName_(folder, name) {
  if (!folder.getFilesByName(name).hasNext()) return name;
  const dot = name.lastIndexOf('.');
  const base = name.slice(0, dot), ext = name.slice(dot);
  for (let n = 2; n < 100; n++) {
    const c = base + ' (' + n + ')' + ext;
    if (!folder.getFilesByName(c).hasNext()) return c;
  }
  return base + ' (' + Date.now() + ')' + ext;
}

/* ---- PIN ---- */
function hash_(salt, pin) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + ':' + pin, Utilities.Charset.UTF_8);
  return bytes.map(b => ((b & 0xff) + 0x100).toString(16).slice(1)).join('');
}
function setPin_(s, pin) {
  pin = String(pin || '');
  if (pin.length < 4 || pin.length > 12) throw new Error('PIN harus 4–12 karakter');
  s.pinSalt = Utilities.getUuid();
  s.pinHash = hash_(s.pinSalt, pin);
}
function checkPin_(s, pin) {
  return !!(s.pinHash && s.pinSalt && hash_(s.pinSalt, String(pin || '')) === s.pinHash);
}
function pub_(s) { // jangan kirim hash PIN ke browser
  return { id: s.id, name: s.name, assessor: s.assessor, pemeriksa: s.pemeriksa, sig: s.sig, sw: s.sw, sh: s.sh, hasPin: !!s.pinHash };
}

/* ---- validasi & penyimpanan ---- */
function cleanSigner_(s) {
  if (!s || typeof s !== 'object') throw new Error('Data penandatangan tidak valid');
  const id = String(s.id || '').slice(0, 64);
  const name = String(s.name || '').trim().slice(0, 200);
  if (!id || !name) throw new Error('ID dan nama wajib diisi');
  const sig = s.sig || null;
  if (sig !== null) {
    if (typeof sig !== 'string' || sig.indexOf('data:image/png;base64,') !== 0) throw new Error('Tanda tangan harus berupa PNG');
    if (sig.length > 2000000) throw new Error('Gambar tanda tangan terlalu besar');
  }
  return { id: id, name: name, assessor: !!s.assessor, pemeriksa: !!s.pemeriksa, sig: sig, sw: Number(s.sw) || 0, sh: Number(s.sh) || 0 };
}

function cleanRules_(rules) {
  if (!Array.isArray(rules)) throw new Error('Daftar aturan tidak valid');
  const out = [];
  rules.forEach(r => { const t = String(r || '').trim().slice(0, 300); if (t && out.indexOf(t) < 0) out.push(t); });
  return out;
}

function file_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('FILE_ID');
  if (id) { try { return DriveApp.getFileById(id); } catch (e) { /* dibuat ulang */ } }
  const f = DriveApp.createFile(FILE_NAME, JSON.stringify({ signers: [], rules: [], rev: 0 }), MimeType.PLAIN_TEXT);
  props.setProperty('FILE_ID', f.getId());
  return f;
}

function read_() {
  let m;
  try { m = JSON.parse(file_().getBlob().getDataAsString()); } catch (e) { m = {}; }
  m.signers = Array.isArray(m.signers) ? m.signers : [];
  m.rules = Array.isArray(m.rules) ? m.rules : [];
  m.rev = m.rev || 0;
  return m;
}

function write_(m) {
  m.rev = (m.rev || 0) + 1;
  file_().setContent(JSON.stringify(m));
}

/** Jalankan sekali dari editor untuk memberi izin akses Drive. */
function otorisasi() { file_(); }
