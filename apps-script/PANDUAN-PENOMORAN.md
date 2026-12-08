# Memasang penomoran BA otomatis (akun Google baru)

1. Buat Google Sheet kosong, misalnya "Penomoran BA BBSPJPPI".
2. Menu **Extensions > Apps Script**, hapus isi bawaan, tempel isi `PenomoranBA.gs`, simpan.
3. **Project Settings (ikon roda gigi) > Script properties > Add**:
   - `API_KEY` = teks acak panjang buatan Anda (jangan ditulis di tempat lain selain portal).
   - (opsional) `URUT_AWAL` = nomor pertama tahun berjalan, bila nomor sebelumnya sudah terpakai (mis. 37 bila nomor 36 sudah dipakai).
4. **Deploy > New deployment > Web app**: Execute as **Me**, Who has access **Anyone**. Salin alamat yang berakhiran `/exec`. Setujui izin yang diminta.
5. Di portal: **Tim dan data > Penomoran BA otomatis**, isi alamat `/exec` dan `API_KEY`, lalu Simpan.
6. Uji di tahap Berita acara dengan "Ambil Nomor Otomatis". Nomor tercatat di sheet "Log Nomor BA".

Bila kode diubah, lakukan **Deploy > Manage deployments > Edit > New version**.
Format nomor dan reset tahunan dapat diubah di bagian atas dan fungsi `doPost`.
