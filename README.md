# Portal TKDN BBSPJPPI (prototipe)

Portal alur sertifikasi TKDN: pilih verifikator, jadwal verlap, penunjukan QC, agenda, daftar hadir, berita acara, LHV, dan lembar hasil QC, dengan dasbor monitoring.

## Menjalankan
Windows: klik dua kali `Jalankan-Portal.bat`, lalu buka http://localhost:8000. Jangan membuka `index.html` langsung (file://).

## Catatan
- Data prototipe tersimpan di browser (localStorage), bukan di Google Sheet.
- Penomoran otomatis BA: di mode online memakai login Google portal (tanpa kunci), dicatat di tab `Log Nomor BA`. Di mode lokal, admin mengisi alamat dan kunci di Tim dan data (tersimpan hanya di peramban). Sumber aplikasi BA: https://github.com/tkdn-bbspjppi/ba-verlap.
- `apps/monitoring/Code.gs` dan `index.html` adalah file asli monitoring (tidak diubah); tema ada di `apps/theme`.

## Hari libur dan cuti bersama
Daftar tambahan ada di `apps/hari-libur.json` (tanggal, nama, jenis). Isinya digabungkan ke `HOLIDAYS` milik `Code.gs` monitoring saat dimuat, sehingga `Code.gs` tidak perlu diubah. Dipakai untuk menghitung hari kerja SLA. Sudah berisi libur nasional dan cuti bersama 2027. Untuk tahun berikutnya cukup tambahkan baris baru di berkas itu, lalu muat ulang dengan Ctrl+F5.

## Filter rentang tanggal di dasbor monitoring
Panel di atas kartu dasbor (`apps/theme/rentang.js`, dipasang lewat `apps/monitoring/host.html`; `index.html` dan `Code.gs` monitoring tidak diubah). Rentang dapat berdasarkan **tanggal masuk** (berkas dari perusahaan) atau **tanggal selesai** (sertifikat terbit). Batas awal atau akhir boleh dikosongkan. Kartu, grafik, dan tabel mengikuti rentang. Statistik **Perusahaan dilayani** menghitung perusahaan unik dalam rentang. Nama disamakan dulu (huruf kecil, tanpa titik dan koma, tanpa awalan PT/CV), sehingga "PT. ABC" dan "PT ABC" dihitung satu perusahaan.

