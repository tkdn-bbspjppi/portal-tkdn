/* Formulir Input proyek menurut jenis pekerjaan (disisipkan di portal; index.html monitoring tidak diubah).
   - TKDN Barang      : Jenis produk, Tipe produk, Kode HS
   - TKDN Jasa        : pilihan Jasa Industri / Jasa Lainnya + Nama Proyek
   - Gabungan         : Nama Proyek
   - jenis lainnya    : tanpa isian tersebut
   Nama Proyek disimpan di kolom Produk_Pekerjaan (kolom yang sama dengan produk), dan jenis jasa ikut
   di kolom Jenis_TKDN ("TKDN Jasa Industri" atau "TKDN Jasa Lainnya"), sehingga dasbor, filter, dan CSV tetap berjalan. */
(function () {
  addEventListener('DOMContentLoaded', () => {
    const sel = document.getElementById('inpJenis');
    const colProduk = document.getElementById('colProduk'), colTipe = document.getElementById('colTipe'), colHS = document.getElementById('colHS');
    if (!sel || !colProduk || !colTipe || !colHS) return;
    const form = sel.closest('form');
    const produk = colProduk.querySelector('input'), tipe = colTipe.querySelector('input'), hs = colHS.querySelector('input');
    const lblProduk = colProduk.querySelector('label');

    /* Pilihan "TKDN Jasa" menggantikan "TKDN Jasa Industri" */
    const optJasa = [...sel.options].find(o => /^TKDN Jasa/.test(o.text));
    if (optJasa) { optJasa.text = 'TKDN Jasa'; optJasa.value = 'TKDN Jasa Industri'; optJasa.dataset.jasa = '1'; }

    /* Kolom pilihan jenis jasa */
    const colJasa = document.createElement('div');
    colJasa.className = 'col-md-6 hidden'; colJasa.id = 'colJasa';
    colJasa.innerHTML = '<label class="fw-bold small">Jenis Jasa</label><select class="form-select" id="inpJenisJasa"><option value="Industri">Jasa Industri</option><option value="Lainnya">Jasa Lainnya</option></select>';
    colProduk.parentElement.insertBefore(colJasa, colProduk);
    const jasa = colJasa.querySelector('select');

    let mode = '';
    function pasang() {
      const o = sel.selectedOptions[0], isJasa = !!(o && o.dataset.jasa);
      if (isJasa) o.value = 'TKDN Jasa ' + (jasa.value === 'Lainnya' ? 'Lainnya' : 'Industri');
      const v = sel.value;
      const baru = v === 'TKDN Barang' ? 'barang' : isJasa ? 'jasa' : v === 'TKDN Gabungan Barang dan Jasa' ? 'gabungan' : 'lain';
      if (baru !== mode) { produk.value = ''; tipe.value = ''; hs.value = ''; mode = baru; }
      const tampil = (el, on) => el.classList.toggle('hidden', !on);
      tampil(colJasa, baru === 'jasa');
      tampil(colProduk, baru === 'barang' || baru === 'jasa' || baru === 'gabungan');
      tampil(colTipe, baru === 'barang'); tampil(colHS, baru === 'barang');
      colProduk.className = (baru === 'jasa' ? 'col-md-12' : 'col-md-6') + (colProduk.classList.contains('hidden') ? ' hidden' : '');
      lblProduk.textContent = baru === 'barang' ? 'Jenis Produk' : 'Nama Proyek';
      colTipe.querySelector('label').textContent = 'Tipe Produk';
      produk.required = baru === 'jasa' || baru === 'gabungan';
      produk.placeholder = baru === 'barang' ? '' : 'Tulis nama proyek';
    }
    /* Menggantikan fungsi bawaan; dipanggil oleh onchange pada pilihan Jenis */
    window.toggleInputFields = pasang;
    jasa.addEventListener('change', pasang);
    /* form.reset() tidak memicu onchange, jadi tampilan harus disesuaikan lagi setelah reset */
    if (form) form.addEventListener('reset', () => setTimeout(() => { jasa.value = 'Industri'; pasang(); }, 0));
    pasang();
  });
})();
