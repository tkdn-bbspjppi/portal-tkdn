/**
 * Penomoran Berita Acara (BA) otomatis - BBSPJPPI
 * Format: 001/BBSPJPPI/BA-VL/TKDN/VIII/2026  (urutan/kode/bulan romawi/tahun)
 * Urutan kembali ke 001 setiap bulan. Kunci API TIDAK ditulis di kode: simpan di
 * Project Settings > Script properties dengan nama API_KEY.
 * Proyek harus dibuat dari Google Sheet (Extensions > Apps Script) agar log tersimpan.
 */
const KODE = 'BBSPJPPI/BA-VL/TKDN';      // bagian tengah nomor
const SHEET = 'Log Nomor BA';
const ROMAWI = ['I','II','III','IV','V','VI','VII','VIII','IX','X','XI','XII'];

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    const req = JSON.parse(e.postData.contents || '{}');
    const kunci = PropertiesService.getScriptProperties().getProperty('API_KEY');
    if (!kunci || req.api_key !== kunci) return out({ status: 'error', message: 'Kunci tidak valid.' });

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    let sh = ss.getSheetByName(SHEET);
    if (!sh) {
      sh = ss.insertSheet(SHEET);
      sh.appendRow(['Waktu', 'Tahun', 'Bulan', 'Urut', 'Nomor BA', 'Perusahaan', 'Verifikator']);
      sh.setFrozenRows(1);
    }
    const now = new Date();
    const tahun = Number(Utilities.formatDate(now, 'Asia/Jakarta', 'yyyy'));
    const bulan = Number(Utilities.formatDate(now, 'Asia/Jakarta', 'M'));
    const data = sh.getDataRange().getValues().slice(1);
    const props = PropertiesService.getScriptProperties();
    const periode = tahun + '-' + String(bulan).padStart(2, '0');
    // URUT_AWAL hanya berlaku untuk bulan yang tertulis di PERIODE_AWAL (mis. 2026-12)
    const awal = props.getProperty('PERIODE_AWAL') === periode ? Number(props.getProperty('URUT_AWAL') || 1) : 1;
    let maks = awal - 1;
    data.forEach(r => { if (Number(r[1]) === tahun && Number(r[2]) === bulan && Number(r[3]) > maks) maks = Number(r[3]); });
    const urut = maks + 1;
    const no = String(urut).padStart(3, '0') + '/' + KODE + '/' + ROMAWI[bulan - 1] + '/' + tahun;
    sh.appendRow([now, tahun, bulan, urut, no, clean(req.nama_perusahaan), clean(req.nama_verifikator)]);
    return out({ status: 'success', no_ba: no });
  } catch (err) {
    return out({ status: 'error', message: String(err) });
  } finally {
    try { lock.releaseLock(); } catch (x) {}
  }
}

function doGet() { return out({ status: 'ok', message: 'Penomoran BA aktif.' }); }
function clean(s) { s = String(s || ''); return /^[=+\-@]/.test(s) ? "'" + s : s; } // cegah formula injection
function out(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
