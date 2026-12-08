# Memasang penomoran BA otomatis (akun Google baru)

1. Buat Google Sheet kosong, misalnya "Penomoran BA BBSPJPPI".
2. Menu **Extensions > Apps Script**, hapus isi bawaan, tempel isi `PenomoranBA.gs`, simpan.
3. **Project Settings (ikon roda gigi) > Script properties > Add**:
   - `API_KEY` = teks acak panjang buatan Anda (jangan ditulis di tempat lain selain portal).
   - (opsional, hanya untuk bulan ini) bila sebagian nomor bulan berjalan sudah terpakai di sistem lama: `PERIODE_AWAL` = `2026-12` dan `URUT_AWAL` = nomor berikutnya (mis. 7 bila nomor 006 sudah dipakai). Bulan-bulan berikutnya otomatis mulai dari 001.
4. **Deploy > New deployment > Web app**: Execute as **Me**, Who has access **Anyone**. Salin alamat yang berakhiran `/exec`. Setujui izin yang diminta.
5. Di portal: **Tim dan data > Penomoran BA otomatis**, isi alamat `/exec` dan `API_KEY`, lalu Simpan.
6. Uji di tahap Berita acara dengan "Ambil Nomor Otomatis". Nomor tercatat di sheet "Log Nomor BA".

Bila kode diubah, lakukan **Deploy > Manage deployments > Edit > New version**.
Format nomor dan reset bulanan dapat diubah di bagian atas dan fungsi `doPost`.
