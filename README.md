# Portal TKDN BBSPJPPI (prototipe)

Portal alur sertifikasi TKDN: pilih verifikator, jadwal verlap, penunjukan QC, agenda, daftar hadir, berita acara, LHV, dan lembar hasil QC, dengan dasbor monitoring.

## Menjalankan
Windows: klik dua kali `Jalankan-Portal.bat`, lalu buka http://localhost:8000. Jangan membuka `index.html` langsung (file://).

## Catatan
- Data prototipe tersimpan di browser (localStorage), bukan di Google Sheet.
- Penomoran otomatis BA: di mode online memakai login Google portal (tanpa kunci), dicatat di tab `Log Nomor BA`. Di mode lokal, manajer mengisi alamat dan kunci di Tim dan data (tersimpan hanya di peramban). Sumber aplikasi BA: https://github.com/tkdn-bbspjppi/ba-verlap.
- `apps/monitoring/Code.gs` dan `index.html` adalah file asli monitoring (tidak diubah); tema ada di `apps/theme`.
