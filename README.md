# Portal TKDN BBSPJPPI (prototipe)

Portal alur sertifikasi TKDN: pilih verifikator, jadwal verlap, penunjukan QC, agenda, daftar hadir, berita acara, LHV, dan lembar hasil QC, dengan dasbor monitoring.

## Menjalankan
Windows: klik dua kali `Jalankan-Portal.bat`, lalu buka http://localhost:8000. Jangan membuka `index.html` langsung (file://).

## Catatan
- Data prototipe tersimpan di browser (localStorage), bukan di Google Sheet.
- Penomoran otomatis BA: isi di konsol browser `localStorage.setItem("tkdn_nomor_url","URL Apps Script")` dan `localStorage.setItem("tkdn_nomor_key","kunci")`. Kunci tidak disimpan di repositori.
- `apps/monitoring/Code.gs` dan `index.html` adalah file asli monitoring (tidak diubah); tema ada di `apps/theme`.
