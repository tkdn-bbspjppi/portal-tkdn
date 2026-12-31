# Memasang Portal TKDN online (GitHub Pages + Google Sheet baru)

Data bersama disimpan di **Google Sheet baru** (terpisah dari data lama). Pengguna masuk dengan akun Gmail yang didaftarkan admin.

## 1. Google Sheet dan skrip
1. Buat Google Sheet kosong, misalnya "Data Portal TKDN".
2. **Extensions > Apps Script**, hapus isi bawaan, tempel seluruh isi `apps-script/Backend.gs`, simpan.

## 2. Client ID Google (untuk tombol Masuk)
1. Buka https://console.cloud.google.com, buat proyek baru (nama bebas).
2. **APIs & Services > OAuth consent screen**: tipe **External**, isi nama aplikasi dan email Anda. Setelah itu klik **Publish app** agar semua akun Gmail bisa masuk. Bila dibiarkan "Testing", hanya akun yang Anda daftarkan sebagai Test users (maks. 100) yang dapat masuk.
3. **Credentials > Create credentials > OAuth client ID > Web application**.
   - Authorized JavaScript origins: `https://tkdn-bbspjppi.github.io` (tanpa garis miring di akhir). Untuk uji lokal tambahkan `http://localhost:8000`.
4. Salin **Client ID** (berakhiran `.apps.googleusercontent.com`). Client Secret tidak dipakai.

## 3. Properti skrip
Apps Script > **Project Settings > Script properties**:
- `CLIENT_ID` = Client ID tadi.
- `ADMIN_AWAL` = email Gmail admin pertama. Hanya dipakai sekali saat daftar pengguna masih kosong.

## 4. Terbitkan
**Deploy > New deployment > Web app**: Execute as **Me**, Who has access **Anyone**. Setujui izin, lalu salin alamat `/exec` (berawalan `script.google.com`).
Data tetap hanya terbaca oleh akun yang terdaftar: server memeriksa token login Google di setiap permintaan.

## 5. Sambungkan portal
Edit `apps/config.js` di repositori:
```js
window.TKDN_CONFIG = {
  backend: 'https://script.google.com/macros/s/XXXX/exec',
  clientId: '1234-abcd.apps.googleusercontent.com'
};
```
Commit dan push. Aktifkan GitHub Pages (Settings > Pages > branch `main`, folder root).

## 6. Pertama kali
1. Admin pertama (email `ADMIN_AWAL`) membuka portal dan masuk dengan Google. Tab data di Sheet dibuat otomatis.
2. Di **Tim dan data**, admin menambah email verifikator dan QC, lalu mengatur peran.
3. Pengguna baru cukup membuka portal dan masuk dengan Google. Bila akunnya belum terdaftar, muncul formulir **Ajukan akses** (nama, no. HP, peran yang diminta). Permohonan masuk ke tab `Permohonan` di Sheet dan muncul di **Tim dan data > Permohonan akses** (ada angka penanda pada menu). Admin memilih **Setujui** atau **Tolak**. Setelah disetujui, pemohon menekan **Periksa lagi** dan langsung masuk dengan peran yang diminta; peran dapat diubah di tabel pengguna.
4. Akun yang ditolak tidak dapat mengajukan lagi sendiri. Admin masih dapat menambahkannya manual lewat **Tambah pengguna**.
5. **Pemberitahuan:** saat ada permohonan baru, semua admin menerima email (dan WhatsApp bila ada). Pemohon menerima email saat disetujui atau ditolak. Properti skrip opsional: `PORTAL_URL` (tautan portal di pesan), `FONNTE_TOKEN` (token Fonnte untuk WhatsApp, memakai No HP admin di tab Pengguna), `NOTIF` = `off` untuk mematikan semua pemberitahuan. Saat deploy, Google meminta izin kirim email; setujui. Kuota email Apps Script akun Gmail biasa sekitar 100 per hari.
6. Skrip membatasi 200 permohonan yang menunggu dan hanya satu permohonan per email. Setelah memperbarui `Backend.gs`, deploy ulang sebagai New version.

## Berkas di Google Drive
- Di halaman pekerjaan ada panel **Berkas pekerjaan**: verifikator, QC, dan admin pekerjaan itu dapat mengunggah hasil BA, LHV, atau lembar QC (PDF, Word, Excel, gambar, maks. 15 MB) dan mengunduhnya.
- Berkas disimpan di folder Drive **Portal TKDN BBSPJPPI/<ID proyek>** milik akun pemilik skrip. Berkas tidak dibagikan lewat tautan; unduhan hanya lewat portal setelah hak akses dicek.
- Saat Backend.gs diperbarui, pilih **Deploy > Manage deployments > Edit > New version**. Google akan meminta izin Drive tambahan; setujui. Alamat `/exec` tidak berubah.
- Opsional: properti skrip `DRIVE_FOLDER` berisi ID folder Drive yang ingin dipakai sebagai induk. Bila kosong, folder dibuat otomatis.

## Cara kerja dan batasan
- Tiap tab di Sheet berisi kolom `rid, seq, hapus, isi (JSON)` lalu salinan nilai yang terbaca manusia. Jangan mengubah tab ini dengan tangan; ubah lewat portal.
- Hak akses di server: verifikator dan QC hanya dapat mengubah pekerjaan mereka sendiri; penunjukan verifikator/QC, penghapusan, pengguna, dan data penawaran hanya admin.
- Perubahan orang lain muncul dalam sekitar 15 detik. Bila dua orang mengubah baris yang sama, perubahan yang terlambat ditolak dan data terbaru dimuat.
- Perhitungan SLA masih berjalan di peramban (Code.gs). Server memeriksa hak akses, bukan hasil hitungan.
- Isian BA, LHV, dan QC (draf dokumen) masih tersimpan di peramban pembuatnya; yang dibagikan adalah status dan ringkasannya. Agar dokumen dapat dibuka pengguna lain, unggah berkasnya di panel Berkas pekerjaan.
- Token login Google berlaku sekitar 1 jam; setelah itu portal meminta masuk lagi.
- Kuota Apps Script cukup untuk puluhan pengguna.

## Penomoran BA otomatis (mode online)
Di mode online, nomor BA diambil oleh `Backend.gs` itu sendiri, lewat login Google. **Tidak ada kunci API dan tidak perlu skrip penomoran terpisah.**

- Tombol "Ambil Nomor Otomatis" di tahap Berita acara memakai login portal. Hanya Admin dan Verifikator yang dapat mengambil nomor.
- Format `001/BBSPJPPI/BA-VL/TKDN/XII/2026`. Urutan kembali ke 001 setiap bulan.
- Setiap nomor dicatat di tab `Log Nomor BA` beserta perusahaan, verifikator, dan akun pengambilnya. Tab dibuat otomatis saat nomor pertama diambil. Nomor yang diambil bersamaan dijaga dengan penguncian.
- **Melanjutkan nomor dari sistem lama:** di Script properties isi `PERIODE_AWAL` dengan bulan berjalan (format `2026-12`, dua digit bulan) dan `URUT_AWAL` dengan nomor berikutnya (mis. `7` bila 006 sudah terpakai). Bulan sesudahnya otomatis mulai dari 001.
- Setelah mengganti `Backend.gs`, lakukan Deploy > Manage deployments > Edit > New version > Deploy.
- **Mengelola nomor (Admin):** di Tim dan data, panel Penomoran BA otomatis menampilkan nomor per bulan. Admin dapat:
  - mengubah perusahaan atau verifikator pada suatu nomor, misalnya menukar dua nomor yang bergeser (nomornya sendiri tidak berubah);
  - **Batalkan** atau **Aktifkan** satu nomor. Nomor batal tetap tercatat dan tidak dipakai ulang;
  - **Pesan nomor** atas nama orang lain, untuk bulan terpilih (termasuk bulan lalu), dengan nomor berikutnya atau salah satu nomor kosong.
  Setiap perubahan dicatat di kolom Diubah pada tab `Log Nomor BA`. Dokumen BA yang sudah terlanjur dibuat tidak berubah otomatis.
- Sheet dari versi sebelumnya otomatis mendapat kolom Status dan Diubah saat nomor berikutnya diambil.
- Panel pengisian alamat dan kunci di Tim dan data tidak muncul lagi di mode online. Skrip `PenomoranBA.gs` hanya dipakai bila BA dijalankan sendiri tanpa portal (mode lokal atau halaman BA mandiri).

## Pemberitahuan email dan pengingat SLA
Dikirim dari akun Google pemilik skrip. Kuota akun Gmail biasa sekitar 100 email per hari, jadi pengingat harian dikirim sebagai **satu ringkasan per orang**, bukan satu email per pekerjaan. WhatsApp ikut terkirim bila `FONNTE_TOKEN` diisi dan No HP ada di tab Pengguna. Matikan semuanya dengan Script property `NOTIF` = `off`.

**Langsung saat perubahan tersimpan**
- **Penugasan:** verifikator atau QC yang baru ditunjuk menerima email berisi perusahaan, produk, ID proyek, dan jenis evaluasi. Tidak dikirim bila nama tidak berubah, dan tidak dikirim ke orang yang menugaskan dirinya sendiri.
- **Jadwal verifikasi lapangan:** verifikator menerima email saat tanggal verlap diisi atau diubah oleh orang lain.
- **Jeda SLA dimulai:** semua admin menerima email berisi perusahaan, verifikator, tanggal mulai jeda, dan dokumen yang diminta.

**Pengingat harian (pemicu waktu)**
1. Pasang sekali: di editor Apps Script pilih fungsi `pasangPengingat`, klik Run, lalu setujui izin yang diminta. Pengingat berjalan setiap hari sekitar pukul 07.00.
2. Agar jamnya WIB, buka Project Settings, centang "Show appsscript.json manifest file in editor", lalu pastikan berkas itu berisi `"timeZone": "Asia/Jakarta"`.
3. Isi pengingat: pekerjaan yang **melewati batas SLA** (status OVERDUE) dan pekerjaan yang **dijeda menunggu dokumen perusahaan lebih dari 5 hari kerja** (bisa diubah dengan Script property `JEDA_PENGINGAT_HARI`). Verifikator menerima daftar pekerjaannya sendiri. Setiap admin menerima ringkasan semuanya.
4. Tidak dikirim pada Sabtu, Minggu, dan hari libur. Pekerjaan yang tidak bermasalah tidak masuk email, dan bila tidak ada yang perlu diingatkan tidak ada email yang dikirim.
5. Coba dulu tanpa mengirim: jalankan `pratinjauPengingat`, lalu lihat isi pesannya di **Executions** (log). Hentikan pengingat dengan menjalankan `hapusPengingat`.

Perhitungan SLA di server mengikuti `Code.gs` monitoring (batas Verifikasi Admin 2 hari kerja, Perusahaan Kirim Dokumen 5, tahap lain 10, jeda tidak dihitung). **Daftar hari libur ada di `Backend.gs` pada `PB_LIBUR`** dan harus disamakan dengan `HOLIDAYS` di `Code.gs`. Tambahkan tahun berikutnya di kedua tempat. Jika aturan SLA di `Code.gs` berubah, ubah juga `PB_SLA` di `Backend.gs`.

## Regulasi (dasar hitung TKDN)
Admin mengelola daftar regulasi di **Tim dan data > Regulasi**: tambah, ubah, dan hapus. Daftar ini disimpan di tab `DataMaster` (kolom Peraturan) dan menjadi pilihan **Regulasi** pada Monitoring > Input proyek. Mengubah atau menghapus regulasi tidak mengubah proyek yang sudah dibuat. Minimal satu regulasi harus tersisa. Pengguna selain admin tidak melihat panel ini, dan perubahan dari mereka ditolak oleh server.

## Keamanan dan cadangan

**Yang sudah dijaga di server (`Backend.gs`)**
- Token login diperiksa bentuk, audiens, dan masa berlakunya sebelum memanggil Google, sehingga token sampah tidak menghabiskan kuota.
- Tiap perubahan data divalidasi: maksimal 200 perubahan per permintaan, 60 kolom per baris, 45.000 karakter per baris, ID baris hanya huruf, angka, `_` dan `-`, tab harus dikenal.
- Verifikator dan QC tidak bisa menimpa atau memindahkan riwayat, jeda, dan alur pekerjaan milik orang lain.
- Nama pengguna harus unik, karena kepemilikan pekerjaan dicocokkan lewat nama.
- Nilai yang diawali `=`, `+`, `-`, `@` ditulis sebagai teks supaya tidak menjadi rumus Google Sheet.
- Tipe berkas unggahan ditentukan server dari ekstensinya, ukuran diperiksa sebelum diproses, dan unggahan dibatasi 30 per jam per pengguna.
- Pengambilan nomor BA oleh verifikator dibatasi 30 per jam dan nomor maksimal 999 per bulan.
- Email dan WhatsApp dibatasi frekuensinya, dan teks dari pengguna dipotong serta tautannya dilucuti. Galat internal tidak dikirim ke pengguna, hanya kode acak yang bisa dicari di **Executions** Apps Script.
- Akun dianggap nonaktif bila kolom Aktif berisi false, 0, tidak, no, atau nonaktif.

**Cadangan otomatis (disarankan, sekali pasang)**
1. Di editor Apps Script jalankan fungsi `pasangCadangan`. Setujui izin Drive bila diminta.
2. Sheet disalin tiap hari sekitar pukul 02.00 ke folder Drive `Portal TKDN BBSPJPPI/Cadangan`. Hanya 14 salinan terakhir yang disimpan.
3. Untuk memulihkan: buka salinan yang diinginkan, atau salin tab yang rusak ke Sheet utama. Hentikan dengan `hapusCadangan`.

**Hal yang perlu dijaga manusia**
- Jadikan hanya sedikit orang sebagai Admin, dan cocokkan nama serta no. HP pemohon sebelum menyetujui akses.
- Jangan membagikan Google Sheet portal ke pengguna biasa. Semua akses data seharusnya lewat portal.
- Bila akun Google pemilik skrip dipakai untuk hal lain, pertimbangkan akun khusus untuk skrip ini.
- Jangan simpan kunci atau token di kode atau GitHub. Kunci penomoran lama di repositori `ba-verlap` akun lama harus dianggap bocor.
- Daftar libur di `Code.gs` dan `PB_LIBUR` di `Backend.gs` harus selalu sama.

## Impor data monitoring lama (Excel)

Untuk memindahkan data dari sistem monitoring yang lama:
1. Di Google Sheet lama pilih **File, Download, Microsoft Excel (.xlsx)**.
2. Di portal, masuk sebagai Admin, buka **Tim dan data**, lalu panel **Impor data monitoring lama (Excel)**. Pilih berkas tadi.
3. Periksa pratinjau: jumlah baris yang akan diimpor, yang sudah ada (dilewati), dan baris bermasalah.
4. Untuk verifikator dan QC yang namanya belum terdaftar, pilih akun terdaftar yang sama orangnya. Bila dibiarkan, nama tetap tertulis seperti data lama dan pekerjaannya tidak muncul di akun siapa pun. Nama yang sama persis dengan akun terdaftar dicocokkan otomatis.
5. Klik **Impor**. Jangan menutup halaman sampai muncul "Impor selesai". Di mode online data dikirim bertahap ke Google Sheet.

Yang diimpor: DataProyek, RiwayatJeda, RiwayatTahapan, DataPenawaran, DataPembayaran, dan daftar peraturan (DataMaster) yang belum ada.
Yang sengaja tidak diimpor: **DataUser** (berisi kata sandi; pengguna baru mendaftar lewat akun Google) dan DataLog.

Hal yang perlu diketahui:
- Impor aman diulang. Baris yang sudah ada (ID proyek, atau kombinasi ID, tahapan, dan tanggal untuk riwayat) dilewati.
- Tidak ada email atau WhatsApp yang dikirim saat impor, walaupun banyak proyek yang menunjuk verifikator.
- Proyek yang sudah selesai atau ditolak tampil di dasbor dan laporan, tetapi di menu Pekerjaan disembunyikan secara bawaan (tombol "Tampilkan pekerjaan selesai dan ditolak").
- Proyek yang masih berjalan dibuka di tahap yang sesuai dengan statusnya di monitoring. Isian BA, LHV, dan QC dari aplikasi lama tidak ikut, karena tersimpan di peramban pembuatnya.
- Setelah selesai, hapus berkas Excel itu dari komputer yang tidak perlu, terutama karena memuat data kontak dan kata sandi lama.

## Pengguna yang pindah tugas

Di **Tim dan data**, panel **Pindah tugas atau nonaktifkan pengguna** (khusus Admin):
1. Pilih pengguna. Jumlah pekerjaan aktifnya ditampilkan di samping namanya.
2. Bila masih punya pekerjaan aktif, pilih orang yang menerimanya. Penerima harus punya peran yang sesuai dan tidak boleh sama dengan verifikator atau QC pekerjaan itu. Penerima mendapat email penugasan seperti biasa.
3. Klik **Nonaktifkan pengguna**. Ia tidak bisa masuk lagi, hilang dari pilihan penugasan, dan dari daftar beban verifikator.

Pekerjaan yang sudah selesai atau ditolak tetap tertulis atas namanya sebagai riwayat. Pengguna nonaktif bisa diaktifkan kembali dengan tombol **Aktifkan** di tabel pengguna. Akun sendiri dan admin aktif terakhir tidak bisa dinonaktifkan (dicek juga di server).

## Filter tahun di monitoring

Panel filter di dasbor punya pilihan **Tahun**. Daftar tahunnya dibaca dari data (menurut dasar rentang: tanggal masuk atau tanggal selesai), jadi tahun baru muncul otomatis saat ada proyek di tahun itu. Memilih tahun mengisi rentang tanggal 1 Januari sampai 31 Desember, dan semua kartu, grafik, tabel, dan jumlah perusahaan dilayani mengikuti.

Pilihan tahun juga ada di dialog **Download CSV** (mengisi rentang 1 Januari sampai 31 Desember sesuai dasar tanggal yang dipilih). Bila filter dasbor sedang aktif, dialog CSV langsung terisi dengan rentang yang sama. Menu **Beban verifikator** sudah punya pilihan tahun sendiri untuk jumlah pekerjaan selesai, sedangkan pekerjaan aktif selalu ditampilkan apa adanya.

## Isian Input proyek menurut jenis pekerjaan

Formulir **Monitoring > Input proyek** menyesuaikan isiannya dengan Jenis:

| Jenis | Isian tambahan |
|---|---|
| TKDN Barang | Jenis Produk, Tipe Produk, Kode HS |
| TKDN Jasa | Jenis Jasa (Jasa Industri atau Jasa Lainnya) dan Nama Proyek |
| TKDN Gabungan Barang dan Jasa | Nama Proyek |
| TKDN Barang + Brainware, Brainware, BMP | tidak ada |

- Nama Proyek tersimpan di kolom **Produk_Pekerjaan**, jadi tampil di dasbor, pencarian, CSV, dan menu Pekerjaan seperti produk.
- Jenis jasa ikut tersimpan di kolom **Jenis_TKDN** sebagai `TKDN Jasa Industri` atau `TKDN Jasa Lainnya`.
- Isian yang tidak berlaku dikosongkan saat jenis diganti, sehingga tidak ikut tersimpan.
- Pengaturan ada di `apps/theme/input-proyek.js`. Berkas `index.html` dan `Code.gs` monitoring tidak diubah untuk fitur ini.

### Mengubah data proyek yang sudah tersimpan

Admin membuka **Pekerjaan**, memilih proyek, lalu memakai panel **Ubah data proyek**. Isiannya mengikuti jenis: Barang (Jenis produk, Tipe produk, Kode HS, KBLI), Jasa (Jenis jasa, Nama proyek, KBLI), Gabungan (Nama proyek, KBLI). Panel terbuka otomatis bila produk masih kosong. Proyek selesai atau ditolak ada di balik tombol "Tampilkan pekerjaan selesai dan ditolak". Jangan mengubah barisnya langsung di Google Sheet.
