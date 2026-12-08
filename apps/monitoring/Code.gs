/* =========================================================
   BACKEND FINAL: V70 + SEQUENTIAL UPLOAD + AUTO WA FONNTE
   (Versi Bersih & Multi-Termin - Fix Format Tanggal UI)
   ========================================================= */

// --- 1. KONFIGURASI API WA (FONNTE) ---
const WA_TOKEN = "GANTI_DENGAN_TOKEN_FONNTE_ANDA"; // <--- TEMPEL TOKEN FONNTE DISINI

const STAGE_ORDER = ["DITOLAK", "Dikembalikan (Admin)", "Verifikasi Admin", "Dikembalikan ke Perusahaan", "Perusahaan Kirim Dokumen", "Verifikasi Lapangan", "Pembuatan LHV", "Review QC", "Revisi LHV", "Kirim LVI", "Kirim P4DN", "Sertifikat Terbit"];
const SLA_ADMIN = 2;
const SLA_TUNGGU_PERUSAHAAN = 5; // [SK Kaban BSKJI 139/2026] Perbaikan Dokumen oleh Pelaku Usaha: 5 hari kerja
const SLA_VERIF = 10;
const CYCLE_TARGET = 8; 
const BATAS_JEDA_PERINGATAN = 5; // hari kerja: jeda (menunggu perusahaan) melebihi ini ditandai merah & diingatkan via WA

// [SK Kaban BSKJI 139/2026 - Lampiran I, Bagian II SOP] Referensi baku mutu SLA per tahapan,
// dipetakan ke nama tahapan internal aplikasi. Dipakai untuk label referensi di dashboard
// & laporan durasi tahapan (getStageDurationReport / getSkReference), TIDAK mengubah nilai
// "tahapan" yang tersimpan di sheet DataProyek (agar data historis & dropdown tetap valid).
const SK_REFERENCE = {
  "Verifikasi Admin":        { sopNo: 2,  sopNama: "Penerimaan Dokumen oleh LVI (cek kelengkapan)",              slaHari: 2,  ket: "Termasuk saat berkas perbaikan diterima kembali dari perusahaan." },
  "Dikembalikan (Admin)":    { sopNo: 3,  sopNama: "Perbaikan Dokumen oleh Pelaku Usaha (dikembalikan Admin)",   slaHari: 5,  ket: "Jeda otomatis (di luar SLA LVI)." },
  "Perusahaan Kirim Dokumen":{ sopNo: 3,  sopNama: "Perbaikan Dokumen oleh Pelaku Usaha / menunggu data dukung", slaHari: 5, ket: "Bisa dijeda manual (tombol Stop SLA) saat menunggu data perusahaan." },
  "Dikembalikan ke Perusahaan":{ sopNo: 3,sopNama: "Perbaikan Dokumen oleh Pelaku Usaha (pasca verlap)",         slaHari: 5,  ket: "Jeda otomatis (di luar SLA LVI)." },
  "Verifikasi Lapangan":     { sopNo: 5,  sopNama: "Verifikasi Lapangan oleh LVI",                                slaHari: 5,  ket: "Bagian dari gabungan SLA Verlap s.d. Kirim P4DN (10 hari)." },
  "Pembuatan LHV":           { sopNo: 6,  sopNama: "Evaluasi Penghitungan & Verifikasi Nilai TKDN (Tim Evaluator)", slaHari: null, ket: "Tidak diatur eksplisit di SK; bagian dari gabungan 10 hari." },
  "Review QC":               { sopNo: 6,  sopNama: "Evaluasi Penghitungan & Verifikasi Nilai TKDN (Tim Evaluator)", slaHari: null, ket: "Tidak diatur eksplisit di SK; bagian dari gabungan 10 hari." },
  "Revisi LHV":              { sopNo: 6,  sopNama: "Perbaikan rancangan LHV hasil koreksi Tim Evaluator",         slaHari: null, ket: "Tidak diatur eksplisit di SK; bagian dari gabungan 10 hari." },
  "Kirim LVI":               { sopNo: 7,  sopNama: "Penyampaian Permohonan Penandasahan ke P4DN",                 slaHari: 5,  ket: "Paling lama 5 hari kerja sejak surat tugas verlap terbit." },
  "Dikembalikan ke LVI":     { sopNo: 9,  sopNama: "Perbaikan Dokumen Permohonan Penandasahan (dikembalikan P4DN)",slaHari: 3,  ket: "Jeda otomatis (di luar SLA LVI)." },
  "Kirim P4DN":              { sopNo: 8,  sopNama: "Pemeriksaan Kelengkapan Permohonan Penandasahan oleh P4DN",   slaHari: 1,  ket: "Bagian dari gabungan 10 hari." },
  "Sertifikat Terbit":       { sopNo: 10, sopNama: "Penandasahan (Penerbitan Sertifikat TKDN/BMP)",                slaHari: 1,  ket: "Penerbitan Tanda Sah." }
};
const HOLIDAYS = [
  "2025-01-01", "2025-01-27", "2025-03-29", "2025-12-25", "2025-12-26", "2026-01-01", "2026-01-16", "2026-02-16", "2026-02-17", "2026-03-18", "2026-03-19", "2026-03-20", "2026-03-23", "2026-03-24", "2026-04-03", "2026-05-01", "2026-05-14", "2026-05-15", "2026-05-27", "2026-05-28", "2026-06-01", "2026-06-16", "2026-08-17", "2026-08-25", "2026-12-24", "2026-12-25"
]; 

function doGet(e) {
  return HtmlService.createTemplateFromFile('Index').evaluate()
      .setTitle('Sistem TKDN Enterprise')
      .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
      .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

// --- 2. FUNGSI KIRIM WA OTOMATIS (FONNTE) ---
function sendWaFonnte(target, message) {
  if (!WA_TOKEN || WA_TOKEN === "GANTI_DENGAN_TOKEN_FONNTE_ANDA") return; 
  try {
    let hp = String(target).trim().replace(/[^0-9]/g, '');
    if (hp.startsWith('0')) hp = '62' + hp.slice(1);
    
    UrlFetchApp.fetch("https://api.fonnte.com/send", {
      "method": "post",
      "payload": { "target": hp, "message": message },
      "headers": { "Authorization": WA_TOKEN }
    });
  } catch(e) {
    console.log("Gagal Kirim WA: " + e.message);
  }
}

// --- 3. FUNGSI CEK SLA HARIAN (TRIGGER) ---
function checkSLAandNotify() {
  const data = getDataDashboard(); 
  
  data.forEach(row => {
    // [JEDA] Ingatkan verifikator bila menunggu data perusahaan sudah melewati batas peringatan
    if (row.jedaAktif && row.jedaMelebihi) {
      let cJ = getContactUser(row.verifikator);
      if (cJ && cJ.hp) sendWaFonnte(cJ.hp, `[SISTEM TKDN] ⏸️ *Jeda SLA Berkepanjangan*\n\nHalo ${row.verifikator},\nProyek *${row.perusahaan}* (ID: ${row.id}) sudah dijeda ${row.jedaHariBerjalan} hari kerja menunggu data perusahaan.\nMohon tindak lanjuti ke perusahaan.`);
    }
    if (row.sla !== "SELESAI" && row.sla !== "DITOLAK" && row.sla !== "PAUSED") {
      let message = "";
      
      if (row.sla === "WARNING") {
        message = `[SISTEM TKDN] ⚠️ *Peringatan SLA*\n\nHalo ${row.verifikator},\nProyek *${row.perusahaan}* (ID: ${row.id}) mendekati batas waktu (H-1).\nMohon segera diselesaikan.\n\nTahapan Saat Ini: ${row.tahapan}`;
      } else if (row.sla === "OVERDUE") {
         message = `[SISTEM TKDN] 🚨 *SLA TERLAMBAT*\n\nHalo ${row.verifikator},\nProyek *${row.perusahaan}* (ID: ${row.id}) sudah melewati batas waktu (OVERDUE)!\nMohon prioritas pengerjaan.\n\nDurasi Berjalan: ${row.durasi} Hari`;
      }
      
      if (message !== "") {
        let contact = getContactUser(row.verifikator);
        if (contact && contact.hp) sendWaFonnte(contact.hp, message);
      }
    }
  });
}

function loginUser(u, p) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName("DataUser"); 
  const data = sheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0]).toLowerCase() == String(u).toLowerCase() && String(data[i][1]) == String(p)) {
      return { status: "SUCCESS", username: data[i][0], nama: String(data[i][2]).trim(), role: data[i][3] };
    }
  }
  throw new Error("Username atau Password Salah!");
}

function getDataDashboard() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName("DataProyek");
  if (!sheet || sheet.getLastRow() < 2) return [];

  const data = sheet.getDataRange().getValues(); 
  // [TAMBAHAN] Ambil juga data visual (persis seperti yang tampil di layar sheet)
  const displayData = sheet.getDataRange().getDisplayValues(); 

  data.shift(); 
  displayData.shift(); // [TAMBAHAN] Jangan lupa shift headernya juga

  // KUNCI PERBAIKAN FINAL: Memaksa Output Menggunakan Strip (YYYY-MM-DD)
  const parseTgl = (val) => {
     if (val instanceof Date) return Utilities.formatDate(val, "Asia/Jakarta", "yyyy-MM-dd");
     if (typeof val === 'string' && val.trim() !== "" && val.trim() !== "-") {
         let str = val.trim();
         if (str.includes('/')) {
             let p = str.split('/');
             if (p.length === 3 && p[2].length === 4) return `${p[2]}-${p[1].padStart(2,'0')}-${p[0].padStart(2,'0')}`;
             if (p.length === 3 && p[0].length === 4) return `${p[0]}-${p[1].padStart(2,'0')}-${p[2].padStart(2,'0')}`;
         }
         if (str.includes('-')) {
             let p = str.split('-');
             if (p.length === 3 && p[2].length === 4) return `${p[2]}-${p[1].padStart(2,'0')}-${p[0].padStart(2,'0')}`;
             if (p.length === 3 && p[0].length === 4) return `${p[0]}-${p[1].padStart(2,'0')}-${p[2].padStart(2,'0')}`;
         }
         let d = new Date(str);
         if (!isNaN(d.getTime())) return Utilities.formatDate(d, "Asia/Jakarta", "yyyy-MM-dd");
     }
     return "";
  };

  // [PERUBAHAN] Tambahkan 'index' di dalam map
  return data.map((row, index) => {
    let tglMasukAwal = parseTgl(row[13]); 
    let tglAdminSLA  = parseTgl(row[14]); 
    let tglVerifLap  = parseTgl(row[15]); 
    let tglSertif    = parseTgl(row[20]); 
    let tglP4dn      = parseTgl(row[19]);
    let tglMulaiPending = parseTgl(row[27]);
    
    let tahapan      = String(row[11]).trim(); 

    let displayInDate = getLatestDate([tglMasukAwal, tglAdminSLA]);
    let displayVerifDate = (tglVerifLap && tglVerifLap !== "") ? tglVerifLap : "-";
    
    let activeAnchorDate = "";
    const verifStages = ["Verifikasi Lapangan", "Pembuatan LHV", "Review QC", "Revisi LHV", "Kirim LVI", "Kirim P4DN", "Sertifikat Terbit", "Dikembalikan ke Perusahaan"];
    if (verifStages.includes(tahapan)) {
      activeAnchorDate = tglVerifLap; 
    } else {
      activeAnchorDate = (tglAdminSLA && tglAdminSLA !== "") ? tglAdminSLA : tglMasukAwal;
    }

    let tglMulaiArgo = tglAdminSLA; 
    if (!tglMulaiArgo || tglMulaiArgo === "-") tglMulaiArgo = tglMasukAwal; 

    let realTotalDuration = 0;
    if (tglMulaiArgo && tglMulaiArgo !== "-") {
        let startD = new Date(tglMulaiArgo);
        let endD = (tglSertif && tglSertif !== "-") ? new Date(tglSertif) : new Date();
        if (!isNaN(startD.getTime())) realTotalDuration = hitungHariKerja(startD, endD);
    }

    // [FITUR JEDA MANUAL] Tombol "Stop SLA" independen dari tahapan (tidak mengubah status
    // resmi di SIINas). Dipakai terutama di tahap "Perusahaan Kirim Dokumen" saat menunggu
    // data dukung perusahaan, agar waktu tunggu tidak dihitung sebagai SLA kerja LVI.
    let jedaAktif = String(row[28]).trim().toUpperCase() === "TRUE";
    let isPaused = tahapan.includes("Dikembalikan") || jedaAktif;

    let akumulasiPending = parseInt(row[26]) || 0; 
    let durasiPerusahaan = akumulasiPending;

    if (isPaused && tglMulaiPending && tglMulaiPending !== "") {
        let pStart = new Date(tglMulaiPending);
        let pEnd = new Date();
        if (!isNaN(pStart.getTime())) {
            let hariTambahan = hitungHariKerja(pStart, pEnd);
            durasiPerusahaan += (hariTambahan > 0 ? hariTambahan : 0); 
        }
    }

    // [JEDA] lama jeda manual yang sedang berjalan (hari kerja), untuk peringatan di dashboard
    let jedaHariBerjalan = 0;
    if (jedaAktif && tglMulaiPending && tglMulaiPending !== "") {
        let jS = new Date(tglMulaiPending);
        if (!isNaN(jS.getTime())) jedaHariBerjalan = hitungHariKerja(jS, new Date());
    }

    let durasiBBSPJPPI = realTotalDuration - durasiPerusahaan;
    if (durasiBBSPJPPI < 0) durasiBBSPJPPI = 0;

    let batasSLA = (tahapan === "Verifikasi Admin") ? SLA_ADMIN
                  : (tahapan === "Perusahaan Kirim Dokumen") ? SLA_TUNGGU_PERUSAHAAN
                  : SLA_VERIF;
    
    let statusSLA = "WAITING"; 
    let statusKepatuhan = "WAITING"; 
    
    let isDitolak = tahapan.toUpperCase().includes("DITOLAK") || tahapan.toUpperCase().includes("TOLAK");

    if (tahapan === "Sertifikat Terbit") {
        statusSLA = "SELESAI"; 
        statusKepatuhan = (durasiBBSPJPPI > batasSLA) ? "OVERDUE" : "AMAN"; 
    }
    else if (isDitolak) {
        statusSLA = "DITOLAK";
        statusKepatuhan = "DITOLAK";
        durasiBBSPJPPI = 0;   
        realTotalDuration = 0; 
    }
    else if (isPaused) {
        statusSLA = "PAUSED";
        statusKepatuhan = "PAUSED";
    }
    else {
        if (durasiBBSPJPPI > batasSLA) {
            statusSLA = "OVERDUE";
            statusKepatuhan = "OVERDUE";
        }
        else if (durasiBBSPJPPI >= batasSLA - 1) {
            statusSLA = "WARNING";
            statusKepatuhan = "WARNING";
        }
        else {
            statusSLA = "AMAN";
            statusKepatuhan = "AMAN";
        }
    }

    let cycleInfo = hitungCycleTime(activeAnchorDate, tglP4dn);

    return {
      id: String(row[0]), jenis: String(row[1]), perusahaan: String(row[2]), noWO: String(row[3]), produk: String(row[4]), 
      tipe: String(row[5]), kbli: String(row[6]), kodeHS: String(row[7]), peraturan: String(row[8]), 
      verifikator: String(row[9]).trim(), qcName: String(row[10]).trim(), 
      tahapan: tahapan, dokumen: String(row[12]), tglMasuk: tglMasukAwal, 
      tglDisplayIn: displayInDate, tglVerif: displayVerifDate, tglAnchor: activeAnchorDate,
      histLhv: parseTgl(row[16]), histQc: parseTgl(row[17]), histLvi: parseTgl(row[18]), histP4dn: tglP4dn, 
      tglSertif: tglSertif, noSertifikat: String(row[21] || "-"), 
      
      // [KUNCI PERBAIKAN]: Gunakan displayData[index] khusus untuk nilaiAkhir agar format % terbawa
      nilaiAkhir: String(displayData[index][22] || "-"), 
      
      catatanAdmin: String(row[24] || ""), catatanVerif: String(row[25] || ""), 
      durasi: durasiBBSPJPPI, batas: batasSLA, sla: statusSLA,
      grandDurasi: durasiBBSPJPPI, grandStatus: statusKepatuhan, 
      durasiKasar: realTotalDuration, durasiKlien: durasiPerusahaan, 
      cycleDurasi: cycleInfo.durasi, cycleStatus: cycleInfo.status,
      akumulasiPending: akumulasiPending, tglMulaiPending: tglMulaiPending,
      jedaAktif: jedaAktif,
      jedaHariBerjalan: jedaHariBerjalan,
      jedaMelebihi: (jedaAktif && jedaHariBerjalan > BATAS_JEDA_PERINGATAN)
    };
  });
}

function simpanUpdateTanggal(form) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheetProyek = ss.getSheetByName("DataProyek");
  const data = sheetProyek.getDataRange().getValues();
  
  let id = form.pilihIdProyek;
  let tahapan = form.tahapanUpdate;
  let tglInput = form.tglRealisasi;
  let updater = form.currentUser;
  let companyName = "";
  let currentVerif = "";
  let currentQC = "";

  let rowIdx = -1;
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0]) == String(id)) {
      rowIdx = i + 1; 
      companyName = data[i][2];
      currentVerif = data[i][9]; 
      currentQC = data[i][10];   
      break;
    }
  }
  if (rowIdx == -1) throw new Error("ID Proyek tidak ditemukan.");

  let tahapanLama = String(data[rowIdx-1][11] || "").trim();

  // [DASHBOARD DURASI TAHAPAN] Catat berapa lama proyek berada di tahapan LAMA sebelum
  // pindah ke tahapan baru, ke sheet "RiwayatTahapan". Dipakai oleh getStageDurationReport().
  if (tahapanLama && tahapanLama !== tahapan) {
    let tglMulaiTahapLama = data[rowIdx-1][29]; // Kolom 30
    if (tglMulaiTahapLama && tglMulaiTahapLama !== "") {
      let tStart = new Date(tglMulaiTahapLama);
      let tEnd = tglInput ? new Date(tglInput) : new Date();
      if (!isNaN(tStart.getTime()) && !isNaN(tEnd.getTime())) {
        let durasiTahap = hitungHariKerja(tStart, tEnd);
        logRiwayatTahapan(id, companyName, tahapanLama, tglMulaiTahapLama, tglInput, durasiTahap);
      }
    }
    sheetProyek.getRange(rowIdx, 30).setValue(tglInput || Utilities.formatDate(new Date(), "Asia/Jakarta", "dd/MM/yyyy"));
  }

  sheetProyek.getRange(rowIdx, 12).setValue(tahapan); 

  let newNote = form.keterangan; 
  if (newNote) {
     let waktuSekarang = new Date();
     let timestamp = Utilities.formatDate(waktuSekarang, "Asia/Jakarta", "dd/MM/yy HH:mm");
     let log = `[${timestamp} - ${tahapan}] ${updater}: ${newNote}`;
     let colNote = (tahapan.includes("Admin") || tahapan === "DITOLAK") ? 25 : 26; 
     let oldLog = data[rowIdx-1][colNote-1];
     sheetProyek.getRange(rowIdx, colNote).setValue(oldLog ? oldLog + "\n" + log : log);
  }

  if (tahapan === "Perusahaan Kirim Dokumen") {
      sheetProyek.getRange(rowIdx, 15).setValue(tglInput); 
      if(form.verifikatorBaru) {
          sheetProyek.getRange(rowIdx, 10).setValue(form.verifikatorBaru); 
          if(form.qcBaru) sheetProyek.getRange(rowIdx, 11).setValue(form.qcBaru); 
          
          let contact = getContactUser(form.verifikatorBaru);
          if (contact && contact.hp) {
              let msg = `[SISTEM TKDN] 📋 *TUGAS BARU*\n\nHalo ${form.verifikatorBaru},\nAnda telah ditunjuk sebagai Verifikator.\n\nPerusahaan: *${companyName}*\nID Proyek: ${id}\n\nSilakan cek dashboard untuk detailnya.`;
              sendWaFonnte(contact.hp, msg);
          }
      }
  } 
  else if (tahapan === "Review QC") {
      sheetProyek.getRange(rowIdx, 18).setValue(tglInput); 
      
      let targetQC = form.qcBaru ? form.qcBaru : currentQC; 
      if (targetQC) {
          let contact = getContactUser(targetQC);
          if (contact && contact.hp) {
              let msg = `[SISTEM TKDN] 🛡️ *REVIEW QC*\n\nHalo ${targetQC},\nProyek *${companyName}* (ID: ${id}) telah selesai dibuat LHV-nya dan masuk tahap Review QC.\n\nVerifikator: ${currentVerif}\nMohon segera diperiksa.`;
              sendWaFonnte(contact.hp, msg);
          }
      }
  }
  else if (tahapan === "Verifikasi Admin") sheetProyek.getRange(rowIdx, 14).setValue(tglInput); 
  else if (tahapan === "Verifikasi Lapangan") sheetProyek.getRange(rowIdx, 16).setValue(tglInput); 
  else if (tahapan === "Pembuatan LHV") sheetProyek.getRange(rowIdx, 17).setValue(tglInput); 
  else if (tahapan === "Kirim LVI") sheetProyek.getRange(rowIdx, 19).setValue(tglInput); 
  else if (tahapan === "Kirim P4DN") sheetProyek.getRange(rowIdx, 20).setValue(tglInput); 
  else if (tahapan === "Sertifikat Terbit") {
      sheetProyek.getRange(rowIdx, 21).setValue(tglInput); 
      if(form.noSertifikat) sheetProyek.getRange(rowIdx, 22).setValue(form.noSertifikat); 
      if(form.nilaiAkhir) sheetProyek.getRange(rowIdx, 23).setValue("'" + form.nilaiAkhir); 
  }

  let statusLama = data[rowIdx-1][11]; 
  let akumulasiLama = form.akumulasiPendingManual !== "" ? parseInt(form.akumulasiPendingManual) : (parseInt(data[rowIdx-1][26]) || 0); 
  let tglMulaiPendingLama = form.tglMulaiPendingManual !== "" ? form.tglMulaiPendingManual : data[rowIdx-1][27]; 
  let jedaAktifLama = String(data[rowIdx-1][28]).trim().toUpperCase() === "TRUE";

  let isStatusLamaPending = statusLama.includes("Dikembalikan") || jedaAktifLama; // termasuk jeda manual (tombol Stop SLA)
  let isTahapanBaruPending = tahapan.includes("Dikembalikan");

  // Pindah tahapan resmi selalu menonaktifkan jeda manual (tombol Stop SLA khusus dipakai
  // SAAT MASIH di tahapan yang sama; begitu tahapan berganti, jeda otomatis dianggap selesai
  // dan waktunya sudah terakumulasi lewat blok di bawah).
  sheetProyek.getRange(rowIdx, 29).setValue("FALSE");
  if (jedaAktifLama) tutupRiwayatJedaOtomatis_(id, tglInput, tahapan, updater);

  if (isStatusLamaPending && !isTahapanBaruPending) {
      if (tglMulaiPendingLama && tglMulaiPendingLama !== "") {
          let pStart = new Date(tglMulaiPendingLama);
          let pEnd = new Date(tglInput);
          if(!isNaN(pStart.getTime())) {
              akumulasiLama += hitungHariKerja(pStart, pEnd); 
          }
      }
      sheetProyek.getRange(rowIdx, 27).setValue(akumulasiLama); 
      sheetProyek.getRange(rowIdx, 28).clearContent(); 
  }
  else if (!isStatusLamaPending && isTahapanBaruPending) {
      sheetProyek.getRange(rowIdx, 27).setValue(akumulasiLama); 
      let tglArgoBaru = (form.tglMulaiPendingManual && form.tglMulaiPendingManual !== "") ? form.tglMulaiPendingManual : tglInput;
      sheetProyek.getRange(rowIdx, 28).setValue(tglArgoBaru); 
  }
  else {
      sheetProyek.getRange(rowIdx, 27).setValue(akumulasiLama);
      if (isTahapanBaruPending) {
           sheetProyek.getRange(rowIdx, 28).setValue(tglMulaiPendingLama);
      } else {
           sheetProyek.getRange(rowIdx, 28).clearContent();
      }
  }

  return { status: "OK" }; 
}

// =========================================================
// FITUR: START / STOP SLA ("Menunggu Data Perusahaan") + RIWAYAT JEDA
// =========================================================
// Kolom DataProyek: 27 = AkumulasiPending (hari kerja), 28 = TglMulaiPending,
// 29 = JedaAktif (TRUE/FALSE). Setiap periode jeda dicatat di sheet "RiwayatJeda"
// (alasan, dokumen yang diminta, tgl stop, tgl dokumen lengkap, durasi, pencatat).
const JEDA_HEADERS = ["ID Proyek", "Perusahaan", "Tahapan Saat Stop", "Tgl Stop", "Alasan", "Dokumen Diminta",
                      "Dicatat Oleh (Stop)", "Tgl Start (Dokumen Lengkap)", "Catatan Start", "Dicatat Oleh (Start)",
                      "Durasi Jeda (Hari Kerja)", "Status", "Waktu Stop Dicatat", "Waktu Start Dicatat"];

function getOrCreateSheetJeda_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName("RiwayatJeda");
  if (!sheet) {
    sheet = ss.insertSheet("RiwayatJeda");
    sheet.appendRow(JEDA_HEADERS);
    sheet.setFrozenRows(1);
  } else if (sheet.getLastRow() === 0) {
    sheet.appendRow(JEDA_HEADERS);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

// Terima Date / "yyyy-MM-dd" / "dd/MM/yyyy" -> Date lokal jam 00:00 (null jika tidak valid)
function toDateObj_(v) {
  if (v instanceof Date) { return isNaN(v.getTime()) ? null : new Date(v.getFullYear(), v.getMonth(), v.getDate()); }
  let s = String(v || "").trim();
  if (!s || s === "-") return null;
  let m;
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return new Date(+m[1], +m[2] - 1, +m[3]);
  if ((m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/))) return new Date(+m[3], +m[2] - 1, +m[1]);
  let d = new Date(s);
  return isNaN(d.getTime()) ? null : new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function fmtTglJeda_(v) {
  let d = toDateObj_(v);
  return d ? Utilities.formatDate(d, "Asia/Jakarta", "dd/MM/yyyy") : "";
}

function todayObj_() {
  let n = Utilities.formatDate(new Date(), "Asia/Jakarta", "yyyy-MM-dd");
  return toDateObj_(n);
}

// Cari baris riwayat jeda yang masih AKTIF untuk sebuah proyek (dari bawah)
function cariBarisJedaAktif_(sheet, id) {
  const last = sheet.getLastRow();
  if (last < 2) return -1;
  const vals = sheet.getRange(2, 1, last - 1, JEDA_HEADERS.length).getValues();
  for (let i = vals.length - 1; i >= 0; i--) {
    if (String(vals[i][0]) === String(id) && String(vals[i][11]).trim() === "AKTIF") return i + 2;
  }
  return -1;
}

// info = { alasan, dokumen, catatan, user }
//  - aktifkan = true  -> STOP SLA  (tglJedaManual = tgl mulai menunggu; alasan & dokumen WAJIB)
//  - aktifkan = false -> START SLA (tglJedaManual = tgl dokumen dinyatakan lengkap)
function toggleJedaSLA(id, aktifkan, tglJedaManual, info) {
  info = info || {};
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheetProyek = ss.getSheetByName("DataProyek");
    const data = sheetProyek.getDataRange().getValues();

    let rowIdx = -1;
    for (let i = 1; i < data.length; i++) {
      if (String(data[i][0]) == String(id)) { rowIdx = i + 1; break; }
    }
    if (rowIdx == -1) throw new Error("ID Proyek tidak ditemukan.");

    const rowData = data[rowIdx - 1];
    const tahapanSaatIni = String(rowData[11] || "").trim();
    const perusahaan = String(rowData[2] || "");
    const jedaAktifSaatIni = String(rowData[28]).trim().toUpperCase() === "TRUE";
    const today = todayObj_();
    const sheetJeda = getOrCreateSheetJeda_();

    if (aktifkan) {
      // ---------- STOP SLA ----------
      if (tahapanSaatIni === "Sertifikat Terbit" || tahapanSaatIni.toUpperCase().includes("TOLAK"))
        throw new Error("Proyek sudah selesai/ditolak, SLA tidak bisa dijeda.");
      if (tahapanSaatIni.includes("Dikembalikan"))
        throw new Error("Proyek berstatus Dikembalikan (sudah otomatis jeda). Stop SLA manual tidak diperlukan.");
      if (jedaAktifSaatIni) throw new Error("SLA sudah dalam keadaan STOP untuk proyek ini.");

      const alasan = String(info.alasan || "").trim();
      const dokumen = String(info.dokumen || "").trim();
      if (alasan.length < 3) throw new Error("Alasan Stop SLA wajib diisi.");
      if (dokumen.length < 3) throw new Error("Dokumen/data yang diminta ke perusahaan wajib diisi.");

      const tglStop = toDateObj_(tglJedaManual) || today;
      if (tglStop.getTime() > today.getTime()) throw new Error("Tanggal Stop tidak boleh melebihi hari ini.");

      sheetProyek.getRange(rowIdx, 29).setValue("TRUE");
      sheetProyek.getRange(rowIdx, 28).setValue(tglStop);

      sheetJeda.appendRow([id, perusahaan, tahapanSaatIni, tglStop, alasan, dokumen,
                           String(info.user || ""), "", "", "", "", "AKTIF", new Date(), ""]);
      return { status: "OK", jedaAktif: true, tglMulaiJeda: fmtTglJeda_(tglStop) };
    }

    // ---------- START SLA ----------
    if (!jedaAktifSaatIni) throw new Error("SLA sedang tidak dalam keadaan STOP untuk proyek ini.");

    const tglMulai = toDateObj_(rowData[27]);
    const tglStart = toDateObj_(tglJedaManual) || today;
    if (tglStart.getTime() > today.getTime()) throw new Error("Tanggal dokumen lengkap tidak boleh melebihi hari ini.");
    if (tglMulai && tglStart.getTime() < tglMulai.getTime())
      throw new Error("Tanggal dokumen lengkap tidak boleh lebih awal dari tanggal Stop (" + fmtTglJeda_(tglMulai) + ").");

    const hariJeda = tglMulai ? hitungHariKerja(tglMulai, tglStart) : 0;
    const akumulasiBaru = (parseInt(rowData[26]) || 0) + hariJeda;

    sheetProyek.getRange(rowIdx, 29).setValue("FALSE");
    sheetProyek.getRange(rowIdx, 27).setValue(akumulasiBaru);
    sheetProyek.getRange(rowIdx, 28).clearContent();

    const bar = cariBarisJedaAktif_(sheetJeda, id);
    if (bar > 0) {
      sheetJeda.getRange(bar, 8, 1, 4).setValues([[tglStart, String(info.catatan || ""), String(info.user || ""), hariJeda]]);
      sheetJeda.getRange(bar, 12).setValue("SELESAI");
      sheetJeda.getRange(bar, 14).setValue(new Date());
    } else {
      // Jeda dimulai sebelum fitur riwayat ada: catat sebagai baris tertutup
      sheetJeda.appendRow([id, perusahaan, tahapanSaatIni, tglMulai || "", "(jeda dimulai sebelum fitur riwayat)", "",
                           "", tglStart, String(info.catatan || ""), String(info.user || ""), hariJeda, "SELESAI", "", new Date()]);
    }
    return { status: "OK", jedaAktif: false, akumulasiPending: akumulasiBaru, hariJeda: hariJeda };
  } finally {
    lock.releaseLock();
  }
}

// Dipanggil saat tahapan resmi berpindah ketika jeda manual masih aktif
function tutupRiwayatJedaOtomatis_(id, tglInput, tahapanBaru, user) {
  try {
    const sheet = getOrCreateSheetJeda_();
    const bar = cariBarisJedaAktif_(sheet, id);
    if (bar < 0) return;
    const tglStop = toDateObj_(sheet.getRange(bar, 4).getValue());
    const tglTutup = toDateObj_(tglInput) || todayObj_();
    const hari = tglStop ? hitungHariKerja(tglStop, tglTutup) : 0;
    sheet.getRange(bar, 8, 1, 4).setValues([[tglTutup, "Ditutup otomatis: tahapan berpindah ke " + tahapanBaru, String(user || ""), hari]]);
    sheet.getRange(bar, 12).setValue("SELESAI (OTOMATIS)");
    sheet.getRange(bar, 14).setValue(new Date());
  } catch (e) {
    console.log("Gagal menutup RiwayatJeda: " + e.message);
  }
}

// Baca RiwayatJeda -> array objek. Jika idFilter diisi, hanya proyek itu.
// Untuk jeda yang masih AKTIF, durasi = hari kerja berjalan sampai hari ini.
function bacaRiwayatJeda_(idFilter) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("RiwayatJeda");
  if (!sheet || sheet.getLastRow() < 2) return [];
  const vals = sheet.getRange(2, 1, sheet.getLastRow() - 1, JEDA_HEADERS.length).getValues();
  const today = todayObj_();
  let out = [];
  vals.forEach(r => {
    if (r[0] === "" || r[0] === null) return;
    if (idFilter !== undefined && String(r[0]) !== String(idFilter)) return;
    const status = String(r[11]).trim();
    let durasi = r[10];
    if (status === "AKTIF") {
      const s = toDateObj_(r[3]);
      durasi = s ? hitungHariKerja(s, today) : 0;
    }
    out.push({
      id: String(r[0]), perusahaan: String(r[1]), tahapan: String(r[2]),
      tglStop: fmtTglJeda_(r[3]), alasan: String(r[4]), dokumen: String(r[5]),
      pencatatStop: String(r[6]), tglStart: fmtTglJeda_(r[7]), catatanStart: String(r[8]),
      pencatatStart: String(r[9]), durasi: (durasi === "" || durasi === null) ? 0 : Number(durasi) || 0, status: status
    });
  });
  return out;
}

// Riwayat jeda satu proyek untuk ditampilkan di UI (terbaru di atas)
function getRiwayatJeda(id) {
  return bacaRiwayatJeda_(id).reverse();
}

// Seluruh riwayat jeda (dipakai untuk ekspor CSV pelaporan), urut ID lalu tanggal stop
function getRiwayatJedaSemua() {
  return bacaRiwayatJeda_();
}

// =========================================================
// FITUR: RIWAYAT & DASHBOARD DURASI PER TAHAPAN (mengacu SK Kaban 139/2026)
// =========================================================
function getOrCreateSheetRiwayat_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName("RiwayatTahapan");
  if (!sheet) {
    sheet = ss.insertSheet("RiwayatTahapan");
    sheet.appendRow(["ID Proyek", "Perusahaan", "Tahapan", "Tgl Mulai", "Tgl Selesai", "Durasi (Hari Kerja)", "Dicatat Pada"]);
  }
  return sheet;
}

function logRiwayatTahapan(id, perusahaan, tahapan, tglMulai, tglSelesai, durasiHariKerja) {
  try {
    const sheet = getOrCreateSheetRiwayat_();
    sheet.appendRow([id, perusahaan, tahapan, tglMulai, tglSelesai, durasiHariKerja, new Date()]);
  } catch (e) {
    console.log("Gagal mencatat RiwayatTahapan: " + e.message);
  }
}

// Referensi SK Kaban 139/2026 untuk ditampilkan di frontend (mis. tooltip / kolom bantu)
function getSkReference() {
  return SK_REFERENCE;
}

// Agregasi: rata-rata & maksimum hari kerja yang dihabiskan proyek di tiap tahapan,
// untuk melihat tahapan mana yang paling sering jadi bottleneck.
function getStageDurationReport() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("RiwayatTahapan");
  if (!sheet || sheet.getLastRow() < 2) return [];

  const data = sheet.getDataRange().getValues();
  data.shift();

  let agg = {};
  data.forEach(r => {
    let tahapan = String(r[2] || "").trim();
    let durasi = parseFloat(r[5]) || 0;
    if (!tahapan) return;
    if (!agg[tahapan]) agg[tahapan] = { tahapan: tahapan, count: 0, totalDurasi: 0, maxDurasi: 0, maxId: "", maxPerusahaan: "" };
    agg[tahapan].count++;
    agg[tahapan].totalDurasi += durasi;
    if (durasi > agg[tahapan].maxDurasi) {
      agg[tahapan].maxDurasi = durasi;
      agg[tahapan].maxId = String(r[0]);
      agg[tahapan].maxPerusahaan = String(r[1]);
    }
  });

  let hasil = Object.values(agg).map(a => ({
    tahapan: a.tahapan,
    jumlahSampel: a.count,
    rataRata: Math.round((a.totalDurasi / a.count) * 10) / 10,
    maksimum: a.maxDurasi,
    proyekTerlama: a.maxId ? `${a.maxId} - ${a.maxPerusahaan}` : "-",
    referensiSK: SK_REFERENCE[a.tahapan] || null
  }));

  hasil.sort((x, y) => y.rataRata - x.rataRata);
  return hasil;
}

function getContactUser(name) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName("DataUser");
  const data = sheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][2]).toLowerCase() === String(name).toLowerCase()) {
       return { email: data[i][5], hp: data[i][6] }; 
    }
  }
  return null;
}

function getMasterData() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheetUser = ss.getSheetByName("DataUser");
  const sheetMaster = ss.getSheetByName("DataMaster");
  
  let verifs = []; let qcs = []; let regs = [];
  
  if (sheetUser) {
    let d = sheetUser.getDataRange().getValues();
    for(let i = 1; i < d.length; i++){
      let n = String(d[i][2]).trim(); 
      let r = String(d[i][3]).trim().toLowerCase(); 
      let exp = parseInt(d[i][4]) || 0; 
      
      let nameLower = n.toLowerCase();
      if(nameLower.includes("admin") || nameLower.includes("superadmin") || nameLower.includes("itbalai") || r.includes("admin")) {
         continue; 
      }

      if(r === "verifikator") verifs.push(n);
      if(r === "qc" || (r === "verifikator" && exp >= 3)) qcs.push(n);
    }
  }

  const qcEksternal = [
    "Deni Cahyadi", 
    "Chaidir Akbar", 
    "Andreas Kurnia Adi Prabowo"
  ];
  qcs = qcs.concat(qcEksternal);
  
  if (sheetMaster) {
    let d = sheetMaster.getRange(2, 2, sheetMaster.getLastRow() - 1, 1).getValues();
    d.forEach(row => {
      if(row[0]) regs.push(String(row[0]).trim());
    });
  }
  
  return { 
    verifikators: [...new Set(verifs)], 
    qualifiedQCs: [...new Set(qcs)], 
    peraturans: regs 
  };
}

function simpanProyekBaru(form) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName("DataProyek");
  if (!sheet) sheet = ss.insertSheet("DataProyek");
  let d = sheet.getDataRange().getValues();
  for(let i=1;i<d.length;i++){if(String(d[i][0])===String(form.idProyek)) throw new Error("ID Proyek Sudah Ada!");}
  
  let doc = form.kelengkapanDokumen ? (Array.isArray(form.kelengkapanDokumen) ? form.kelengkapanDokumen.join(", ") : form.kelengkapanDokumen) : "Belum Lengkap";
  
  sheet.appendRow([
      form.idProyek, form.jenisTkdn, form.namaPerusahaan, "", form.produk, form.tipe, 
      form.kbli, form.kodeHS, form.peraturan, "-", "-", "Verifikasi Admin", 
      "Ada: "+doc, form.tglMasuk, form.tglMasuk, "", "", "", "", "", "", "", "", "", "", "", 0, "",
      "FALSE", form.tglMasuk
  ]);
  
  return "Berhasil";
}

function hapusDataProyek(id){
  const s = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("DataProyek");
  let d = s.getDataRange().getValues();
  for(let i=1;i<d.length;i++){if(String(d[i][0])==String(id)){s.deleteRow(i+1);return;}}
}

function gantiPasswordUser(u,o,n){
  const s = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("DataUser");
  let d = s.getDataRange().getValues();
  for(let i=1;i<d.length;i++){if(d[i][0]==u && d[i][1]==o){s.getRange(i+1,2).setValue(n);return "Sukses";}}
  throw new Error("Password Lama Salah");
}

function getLatestDate(arr){ let m=0,s="-"; arr.forEach(d=>{if(d&&d!=="-"&&d!==""){let t=new Date(d).getTime();if(!isNaN(t)&&t>m){m=t;s=d;}}}); return s; }
function hitungStatusSLA(st, anc){ 
  if(st==="Sertifikat Terbit")return{durasi:0,batas:0,status:"SELESAI"};
  if(st==="DITOLAK")return{durasi:0,batas:0,status:"DITOLAK"};
  if(String(st).includes("Dikembalikan"))return{durasi:0,batas:0,status:"PAUSED"};
  if(!anc||anc===""||anc==="-"||anc==="Invalid Date")return{durasi:0,batas:0,status:"WAITING"};
  let h=hitungHariKerja(new Date(anc), new Date());
  let l=(st==="Verifikasi Admin"||st==="Perusahaan Kirim Dokumen")?SLA_ADMIN:SLA_VERIF;
  return {durasi:h,batas:l,status:(h>l)?"OVERDUE":(h>=l-1?"WARNING":"AMAN")};
}
function hitungCycleTime(s,e){
  if(!s||s==="")return{durasi:0,status:"WAITING"};
  let d=hitungHariKerja(new Date(s), e?new Date(e):new Date());
  return {durasi:d, status:(d>CYCLE_TARGET)?"OVERDUE":(d>=CYCLE_TARGET-1?"WARNING":"AMAN")};
}
function hitungHariKerja(s,e){
  let c=0, d=new Date(s); d.setHours(0,0,0,0);
  let t=new Date(e); t.setHours(0,0,0,0);
  while(d<t){
    let w=d.getDay(), y=d.getFullYear(), m=String(d.getMonth()+1).padStart(2,'0'), da=String(d.getDate()).padStart(2,'0');
    if(w!=0&&w!=6&&!HOLIDAYS.includes(`${y}-${m}-${da}`)) c++;
    d.setDate(d.getDate()+1);
  }
  return c;
}

// =========================================================
// MODUL TAMBAHAN: DATA PENAWARAN & KEUANGAN (KHUSUS ADMIN)
// =========================================================

function getPenawaranData() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheetPen = ss.getSheetByName("DataPenawaran");
  const sheetBayar = ss.getSheetByName("DataPembayaran");
  
  if (!sheetPen) return [];
  const dataPen = sheetPen.getDataRange().getDisplayValues();
  dataPen.shift(); 
  
  let petaPembayaran = {};
  if (sheetBayar && sheetBayar.getLastRow() > 1) {
    const dataBayar = sheetBayar.getDataRange().getDisplayValues();
    dataBayar.shift();
    dataBayar.forEach(r => {
      let noPen = String(r[0]).trim();
      if (!petaPembayaran[noPen]) petaPembayaran[noPen] = [];
      petaPembayaran[noPen].push({
        termin: r[1],
        tanggal: r[2],
        nominal: parseFloat(String(r[3]).replace(/[^0-9]/g, '')) || 0
      });
    });
  }
  
  return dataPen.map(r => {
    let noPen = String(r[0]).trim();
    let hargaPenawaran = parseFloat(String(r[5]).replace(/[^0-9]/g, '')) || 0;
    
    let listTermin = petaPembayaran[noPen] || [];
    let totalBayarReal = listTermin.reduce((sum, item) => sum + item.nominal, 0);
    
    return {
      noPenawaran: noPen,         // Kolom A
      perusahaan: r[1],           // Kolom B
      jenis: r[2],                // Kolom C
      jmlProduk: r[3],            // Kolom D
      tglPenawaran: r[4],         // Kolom E
      hargaPenawaran: hargaPenawaran, // Kolom F
      status: r[6],               // Kolom G
      nominalBayar1: r[7],        // Kolom H
      ket: r[8],                  // Kolom I
      sumber: r[9] || "BBSPJPPI", // Kolom J (Sumber Klien)
      jadwalVerlap: r[10] || "",  // Kolom K
      noSertifikat: r[11] || "",  // Kolom L
      tglSertifikat: r[12] || "", // Kolom M
      nilaiTkdn: r[13] || "",     // Kolom N
      totalTerbit: r[14] || 0,    // Kolom O
      noWO: r[15] || "",          // Kolom P
      bayarTotal: totalBayarReal, 
      listTermin: listTermin
    };
  });
}

function updatePembayaran(noPenawaran, nilaiBayarBaru, tglBayar) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheetBayar = ss.getSheetByName("DataPembayaran");
  const sheetPen = ss.getSheetByName("DataPenawaran");
  const dataPen = sheetPen.getDataRange().getValues();
  
  let nominal = parseFloat(String(nilaiBayarBaru).replace(/[^0-9]/g, '')) || 0;
  let cleanNoPen = String(noPenawaran).trim();
  
  let terminKe = 1;
  if (sheetBayar && sheetBayar.getLastRow() > 1) {
    let dataBayar = sheetBayar.getDataRange().getValues();
    for (let i = 1; i < dataBayar.length; i++) {
      if (String(dataBayar[i][0]).trim() === cleanNoPen) {
        terminKe++;
      }
    }
  }
  
  sheetBayar.appendRow([cleanNoPen, terminKe, tglBayar, nominal]);
  
  let totalBayarBaru = 0;
  let dataBayarTerbaru = sheetBayar.getDataRange().getValues();
  for (let i = 1; i < dataBayarTerbaru.length; i++) {
    if (String(dataBayarTerbaru[i][0]).trim() === cleanNoPen) {
      totalBayarBaru += parseFloat(dataBayarTerbaru[i][3]) || 0;
    }
  }
  
  for (let i = 1; i < dataPen.length; i++) {
    if (String(dataPen[i][0]).trim() === cleanNoPen) {
      let hargaPenawaran = parseFloat(String(dataPen[i][5]).replace(/[^0-9]/g, '')) || 0;
      
      let statusBaru = "Belum Bayar";
      if (totalBayarBaru >= hargaPenawaran) statusBaru = "Lunas";
      else if (totalBayarBaru > 0) statusBaru = "Sebagian";
      
      sheetPen.getRange(i+1, 7).setValue(statusBaru);     // Kolom G (Status Lunas/Sebagian)
      sheetPen.getRange(i+1, 8).setValue(totalBayarBaru); // Kolom H (Total Akumulasi Bayar)
      
      // --- PENAMBAHAN PENCATATAN TERMIN 1, 2, 3 KE SPREADSHEET ---
      // Kolom 17 = Q, Kolom 18 = R, Kolom 19 = S
      if (terminKe === 1) sheetPen.getRange(i+1, 17).setValue(nominal);
      if (terminKe === 2) sheetPen.getRange(i+1, 18).setValue(nominal);
      if (terminKe === 3) sheetPen.getRange(i+1, 19).setValue(nominal);
      
      return "Berhasil mencatat Pembayaran Termin " + terminKe + " sebesar Rp " + nominal.toLocaleString('id-ID');
    }
  }
  throw new Error("Nomor Penawaran tidak ditemukan.");
}

function updateOperasionalPenawaran(form) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("DataPenawaran");
  const data = sheet.getDataRange().getValues();
  
  for(let i=1; i<data.length; i++) {
    if(String(data[i][0]).trim() === String(form.noPenawaran).trim()) {
      sheet.getRange(i+1, 11).setValue(form.jadwalVerlap);  // Kolom K
      sheet.getRange(i+1, 12).setValue(form.noSertifikat);  // Kolom L
      sheet.getRange(i+1, 13).setValue(form.tglSertifikat); // Kolom M
      sheet.getRange(i+1, 14).setValue(form.nilaiTkdn);     // Kolom N
      sheet.getRange(i+1, 15).setValue(form.totalTerbit);   // Kolom O
      return "Data Operasional & Sertifikat Berhasil Disimpan!";
    }
  }
  throw new Error("No Penawaran tidak ditemukan.");
}

function terbitkanWorkingOrder(noPenawaran, noWOManual, idProyekSIINas) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheetPen = ss.getSheetByName("DataPenawaran");
  const sheetProyek = ss.getSheetByName("DataProyek"); 
  
  const dataPen = sheetPen.getDataRange().getValues();
  let rowIndex = -1;
  let rowData = null;

  for(let i=1; i<dataPen.length; i++) {
    if(String(dataPen[i][0]).trim() === String(noPenawaran).trim()) {
      rowIndex = i + 1;
      rowData = dataPen[i];
      break;
    }
  }

  if(rowIndex === -1) throw new Error("Data Penawaran tidak ditemukan.");
  if(rowData[15]) throw new Error("WO sudah pernah diterbitkan!"); // Cek Kolom P

  sheetPen.getRange(rowIndex, 16).setValue(noWOManual); // Simpan ke Kolom P

  let rowBaru = new Array(30).fill(""); 
  let tglMasuk = Utilities.formatDate(new Date(), "Asia/Jakarta", "dd/MM/yyyy");

  rowBaru[0]  = idProyekSIINas || "";             
  rowBaru[1]  = rowData[2] || "";                 
  rowBaru[2]  = rowData[1] || "";                 
  rowBaru[3]  = noWOManual;                       
  rowBaru[4]  = (rowData[3] || "0") + " Produk";  
  
  rowBaru[11] = "Verifikasi Admin";               
  rowBaru[13] = tglMasuk;                         
  
  rowBaru[23] = "System: WO Diterbitkan";         
  rowBaru[24] = "Klien: " + (rowData[9] || "");  // Ambil Sumber Klien (Kolom J)
  rowBaru[26] = 0;      // AkumulasiPending
  rowBaru[28] = "FALSE"; // JedaAktif
  rowBaru[29] = tglMasuk; // TglMulaiTahapSaatIni (untuk dashboard durasi tahapan)

  sheetProyek.appendRow(rowBaru);

  return "WO Terbit. SIINas: " + idProyekSIINas;
}

// Menghapus penawaran beserta seluruh catatan pembayarannya di DataPembayaran.
// Pembayaran yang dihapus dicatat di sheet RiwayatRevisiPembayaran (audit).
function hapusDataPenawaran(noPenawaran) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheetPen = ss.getSheetByName("DataPenawaran");
    const sheetBayar = ss.getSheetByName("DataPembayaran");
    const noPen = String(noPenawaran).trim();

    const data = sheetPen.getDataRange().getValues();
    let row = -1;
    for (let i = 1; i < data.length; i++) {
      if (String(data[i][0]).trim() === noPen) { row = i + 1; break; }
    }
    if (row === -1) throw new Error("Data tidak ditemukan.");

    // 1) Hapus pembayaran terkait (dari bawah ke atas agar nomor baris tidak bergeser)
    let dihapus = [];
    if (sheetBayar && sheetBayar.getLastRow() > 1) {
      const v = sheetBayar.getRange(2, 1, sheetBayar.getLastRow() - 1, 4).getValues();
      for (let i = v.length - 1; i >= 0; i--) {
        if (String(v[i][0]).trim() === noPen) {
          dihapus.push({ termin: v[i][1], tgl: v[i][2], nominal: parseFloat(v[i][3]) || 0 });
          sheetBayar.deleteRow(i + 2);
        }
      }
    }

    // 2) Catat ke log audit (tidak menggagalkan penghapusan bila gagal)
    if (dihapus.length > 0) {
      try {
        const log = getOrCreateSheetRevisiBayar_();
        const now = new Date();
        dihapus.reverse().forEach(d => {
          log.appendRow([now, noPen, d.termin, "HAPUS (penawaran dihapus)", d.nominal, "", fmtTglJeda_(d.tgl), "", "Penawaran dihapus", ""]);
        });
      } catch (e) {
        console.log("Gagal mencatat log hapus penawaran: " + e.message);
      }
    }

    // 3) Hapus baris penawaran
    sheetPen.deleteRow(row);

    return "Data Penawaran berhasil dihapus" + (dihapus.length ? " beserta " + dihapus.length + " catatan pembayarannya." : ".");
  } finally {
    lock.releaseLock();
  }
}

function simpanPenawaranBaru(form) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("DataPenawaran");
  let d = sheet.getDataRange().getValues();
  
  for(let i=1; i<d.length; i++){
    if(String(d[i][0]).trim() === String(form.noPenawaran).trim()) {
      throw new Error("No Penawaran tersebut sudah ada di database!");
    }
  }
  
  // Format 16 Kolom (A sampai P)
  sheet.appendRow([
    form.noPenawaran, form.namaPerusahaan, form.jenisTkdn, form.jmlProduk, 
    form.tglPenawaran, form.hargaPenawaran, "Belum Bayar",  
    "", form.keterangan || "", form.sumberKlien || "BBSPJPPI",
    "", "", "", "", 0, "" 
  ]);
  
  return "Data Penawaran baru berhasil disimpan!";
}

// =========================================================
// FITUR: REVISI PEMBAYARAN (koreksi nominal/tanggal, hapus termin) + LOG AUDIT
// =========================================================
const REVISI_BAYAR_HEADERS = ["Waktu", "No Penawaran", "Termin", "Aksi", "Nominal Lama", "Nominal Baru",
                              "Tgl Lama", "Tgl Baru", "Alasan", "Dicatat Oleh"];

function getOrCreateSheetRevisiBayar_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName("RiwayatRevisiPembayaran");
  if (!sheet) {
    sheet = ss.insertSheet("RiwayatRevisiPembayaran");
    sheet.appendRow(REVISI_BAYAR_HEADERS);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

// Hitung ulang Status (G), Total Bayar (H) dan nominal Termin 1-3 (Q,R,S) di DataPenawaran
// berdasarkan isi DataPembayaran. Dipakai setelah revisi agar semuanya selalu konsisten.
function sinkronPenawaranDariPembayaran_(sheetPen, sheetBayar, noPen) {
  const dataPen = sheetPen.getDataRange().getValues();
  let penRow = -1, harga = 0;
  for (let i = 1; i < dataPen.length; i++) {
    if (String(dataPen[i][0]).trim() === noPen) {
      penRow = i + 1;
      harga = parseFloat(String(dataPen[i][5]).replace(/[^0-9]/g, '')) || 0;
      break;
    }
  }
  if (penRow === -1) throw new Error("Nomor Penawaran tidak ditemukan.");

  let total = 0;
  let perTermin = {};
  if (sheetBayar.getLastRow() > 1) {
    const vals = sheetBayar.getRange(2, 1, sheetBayar.getLastRow() - 1, 4).getValues();
    vals.forEach(r => {
      if (String(r[0]).trim() !== noPen) return;
      const nom = parseFloat(r[3]) || 0;
      total += nom;
      perTermin[parseInt(r[1])] = nom;
    });
  }

  let status = "Belum Bayar";
  if (total > 0 && total >= harga) status = "Lunas";
  else if (total > 0) status = "Sebagian";

  sheetPen.getRange(penRow, 7).setValue(status);
  sheetPen.getRange(penRow, 8).setValue(total);
  for (let t = 1; t <= 3; t++) {
    sheetPen.getRange(penRow, 16 + t).setValue(perTermin[t] !== undefined ? perTermin[t] : "");
  }
  return { status: status, total: total };
}

// perubahan = [{ termin: 1, nominal: 5000000, tglBayar: "2026-03-12", hapus: false }, ...]
// Hanya termin yang disebut di array yang diubah/dihapus.
function revisiPembayaran(noPenawaran, perubahan, alasan, user) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheetBayar = ss.getSheetByName("DataPembayaran");
    const sheetPen = ss.getSheetByName("DataPenawaran");
    if (!sheetBayar || !sheetPen) throw new Error("Sheet DataPembayaran / DataPenawaran tidak ditemukan.");

    const noPen = String(noPenawaran).trim();
    alasan = String(alasan || "").trim();
    if (alasan.length < 3) throw new Error("Alasan revisi wajib diisi.");
    if (!Array.isArray(perubahan) || perubahan.length === 0) throw new Error("Tidak ada perubahan yang dikirim.");

    // Harga penawaran
    const dataPen = sheetPen.getDataRange().getValues();
    let harga = -1;
    for (let i = 1; i < dataPen.length; i++) {
      if (String(dataPen[i][0]).trim() === noPen) {
        harga = parseFloat(String(dataPen[i][5]).replace(/[^0-9]/g, '')) || 0;
        break;
      }
    }
    if (harga < 0) throw new Error("Nomor Penawaran tidak ditemukan.");

    // Baris pembayaran milik penawaran ini
    const last = sheetBayar.getLastRow();
    if (last < 2) throw new Error("Belum ada data pembayaran.");
    const vals = sheetBayar.getRange(2, 1, last - 1, 4).getValues();
    let rows = []; // {row, termin, nominal, tgl}
    vals.forEach((r, idx) => {
      if (String(r[0]).trim() === noPen) rows.push({ row: idx + 2, termin: parseInt(r[1]), nominal: parseFloat(r[3]) || 0, tgl: r[2] });
    });
    if (rows.length === 0) throw new Error("Belum ada data pembayaran untuk penawaran ini.");

    // Validasi & susun rencana perubahan
    let plan = [];
    let totalAkhir = 0;
    const perubahanMap = {};
    perubahan.forEach(p => { perubahanMap[parseInt(p.termin)] = p; });
    perubahan.forEach(p => {
      if (!rows.some(r => r.termin === parseInt(p.termin))) throw new Error("Termin " + p.termin + " tidak ditemukan.");
    });

    rows.forEach(r => {
      const p = perubahanMap[r.termin];
      if (!p) { totalAkhir += r.nominal; return; }
      if (p.hapus) { plan.push({ r: r, aksi: "HAPUS" }); return; }
      const nomBaru = parseFloat(String(p.nominal).replace(/[^0-9]/g, '')) || 0;
      if (nomBaru <= 0) throw new Error("Nominal Termin " + r.termin + " tidak valid.");
      const tglBaru = toDateObj_(p.tglBayar);
      if (!tglBaru) throw new Error("Tanggal Termin " + r.termin + " tidak valid.");
      totalAkhir += nomBaru;
      plan.push({ r: r, aksi: "UBAH", nomBaru: nomBaru, tglBaru: tglBaru });
    });
    if (totalAkhir > harga) {
      throw new Error("Total pembayaran setelah revisi (Rp " + totalAkhir.toLocaleString('id-ID') + ") melebihi harga penawaran (Rp " + harga.toLocaleString('id-ID') + ").");
    }

    // Catat log audit
    const log = getOrCreateSheetRevisiBayar_();
    const now = new Date();
    plan.forEach(x => {
      log.appendRow([now, noPen, x.r.termin, x.aksi, x.r.nominal, x.aksi === "UBAH" ? x.nomBaru : "",
                     fmtTglJeda_(x.r.tgl), x.aksi === "UBAH" ? fmtTglJeda_(x.tglBaru) : "", alasan, String(user || "")]);
    });

    // Terapkan perubahan nilai dulu
    plan.filter(x => x.aksi === "UBAH").forEach(x => {
      sheetBayar.getRange(x.r.row, 3).setValue(x.tglBaru);
      sheetBayar.getRange(x.r.row, 4).setValue(x.nomBaru);
    });
    // Hapus baris dari bawah ke atas agar nomor baris tidak bergeser
    plan.filter(x => x.aksi === "HAPUS").map(x => x.r.row).sort((a, b) => b - a).forEach(rw => sheetBayar.deleteRow(rw));

    // Penomoran ulang termin (1,2,3,...) supaya tidak ada nomor yang bolong
    const last2 = sheetBayar.getLastRow();
    if (last2 >= 2) {
      const v2 = sheetBayar.getRange(2, 1, last2 - 1, 2).getValues();
      let n = 0;
      v2.forEach((r, idx) => {
        if (String(r[0]).trim() === noPen) { n++; if (parseInt(r[1]) !== n) sheetBayar.getRange(idx + 2, 2).setValue(n); }
      });
    }

    const hasil = sinkronPenawaranDariPembayaran_(sheetPen, sheetBayar, noPen);
    return "Revisi tersimpan. Total diterima sekarang Rp " + hasil.total.toLocaleString('id-ID') + " (Status: " + hasil.status + ").";
  } finally {
    lock.releaseLock();
  }
}