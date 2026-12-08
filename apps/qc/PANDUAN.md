# Penyimpanan Bersama Tanda Tangan (Google Apps Script)

Daftar penandatangan dan tanda tangan disimpan di satu file JSON di **Google Drive** milik admin lewat
Google Apps Script. Tanpa server tambahan dan gratis. Pemasangan dilakukan **sekali saja**.

## Dua tingkat kode akses

| Kode | Dibagikan ke | Hak |
|---|---|---|
| `USER_KEY` | Semua pengguna | Memilih nama, membuat dokumen, menambah penandatangan baru (wajib membuat PIN), memperbarui tanda tangan **miliknya sendiri** dengan PIN |
| `ADMIN_KEY` | 2 admin saja | Semua hak pengguna, ditambah mengubah siapa pun, mengatur ulang PIN, menghapus penandatangan, mengelola Dasar Penilaian, dan pulihkan cadangan |

PIN (4–12 karakter) dibuat pemilik tanda tangan saat mendaftar. Di server PIN hanya disimpan dalam bentuk hash dan tidak pernah dikirim ke browser.

## Pemasangan

1. Buka <https://script.google.com> dan klik **Proyek baru** (pakai akun lembaga yang stabil).
2. Hapus isi `Code.gs` bawaan, lalu tempel seluruh isi file `apps-script/Code.gs` dari repo ini.
3. Ubah dua baris berikut menjadi **kode rahasia acak yang berbeda dan panjang** (16 karakter atau lebih). Jangan tulis kode ini di GitHub:
   ```js
   const USER_KEY = '...';
   const ADMIN_KEY = '...';
   ```
4. Pilih fungsi `otorisasi` pada menu fungsi, klik **Jalankan**, lalu setujui izin akses Google Drive.
5. Klik **Deploy → Deployment baru → jenis: Aplikasi web**:
   - *Jalankan sebagai*: **Saya**
   - *Yang memiliki akses*: **Siapa saja** (yang melindungi data adalah kode akses)
6. Klik **Deploy**, lalu salin **URL aplikasi web** yang berakhiran `/exec`.

## Menghubungkan aplikasi

1. Buka aplikasi, tab **Penandatangan & Data**, kartu **Penyimpanan Bersama**.
2. Tempel URL `/exec` dan kode akses (admin memakai `ADMIN_KEY`, pengguna lain `USER_KEY`), lalu klik **Hubungkan**.
3. Saat admin menghubungkan, penandatangan yang sudah ada di browser itu otomatis digabung ke server (tidak ada yang dihapus).
4. Penandatangan yang dibuat sebelum ada PIN ditandai **belum ada PIN**. Admin perlu membuka **Ubah** lalu mengisi PIN agar pemiliknya bisa memperbarui sendiri.

Agar pengguna hanya perlu mengisi kode akses, isi `DEFAULT_SYNC_URL` di `index.html` dengan URL `/exec`.

## Arsip otomatis ke Google Drive

Setiap kali pengguna yang sudah terhubung mengklik **Unduh Excel** atau **Unduh PDF**, salinan file juga disimpan ke Drive pemilik script:

```
QC TKDN - Hasil / <Jenis Evaluasi> / <Tahun> / QC <Jenis> - <Perusahaan> - <Tanggal>.pdf|xlsx
```

- Folder dibuat otomatis pada penyimpanan pertama. Nama file yang sama diberi akhiran `(2)`, `(3)`, dan seterusnya, sehingga tidak ada yang tertimpa.
- Jika penyimpanan ke Drive gagal (misalnya koneksi putus), file tetap terunduh ke komputer dan aplikasi menampilkan pemberitahuan.
- Folder dimiliki pemilik script. **Bagikan folder** `QC TKDN - Hasil` lewat Google Drive kepada orang yang perlu membukanya.
- Tidak butuh izin tambahan jika Anda sudah menjalankan `otorisasi` sebelumnya. Cukup tempel `Code.gs` terbaru dan deploy versi baru.
- Pengguna yang tidak terhubung ke penyimpanan bersama hanya mengunduh seperti biasa.

## Mengelola

- **Mengubah `Code.gs` kemudian:** simpan, lalu **Deploy → Kelola deployment → ikon pensil → Versi: Versi baru → Deploy**. URL tetap sama.
- **Mengganti kode akses** (misalnya saat ada anggota keluar): ubah `USER_KEY` dan/atau `ADMIN_KEY`, deploy versi baru, lalu bagikan kode baru. Pengguna perlu memasukkan kode baru di kartu Penyimpanan Bersama.
- **Lupa PIN:** admin membuka **Ubah** pada nama itu dan mengisi PIN baru.
- **Cadangan:** admin mengunduh cadangan `.json` dari aplikasi secara berkala. File `QC TKDN - Data Master.json` di Drive juga bisa dipulihkan lewat Riwayat versi Google Drive.
- **Akun Google Workspace:** jika organisasi membatasi akses "Siapa saja" pada aplikasi web, minta admin domain mengizinkannya.
- Isian formulir (nama perusahaan, centang, dll.) **tidak** disimpan di server. Hanya daftar penandatangan dan Dasar Penilaian.
