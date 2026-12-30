/* Tiruan layanan Google Apps Script untuk PROTOTIPE: Code.gs dijalankan di browser,
   "Spreadsheet" disimpan di localStorage. Di server Google asli file ini tidak dipakai.
   WhatsApp (Fonnte) tidak dikirim. */
(function () {
  const CFG = window.TKDN_CONFIG || {};
  /* mode online: data bersama lewat Google Sheet (lihat sync.js), disimpan di kunci terpisah dari prototipe lokal */
  const ONLINE = !!(CFG.backend && location.protocol !== 'file:');
  const KEY = ONLINE ? 'tkdn_online_v1' : 'tkdn_sheets_v1';
  const newRid = () => 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  /* id tetap tiap baris (sejajar dengan baris), dipakai untuk sinkron */
  const R = name => {
    const m = (book.__rid = book.__rid || {}), n = (book[name] || []).length, a = (m[name] = m[name] || []);
    while (a.length < n) a.push(newRid());
    a.length = n; return a;
  };
  const base = document.currentScript.src;
  let raw = null, book = {};
  const pack = () => JSON.stringify(book, function (k, v) { return this[k] instanceof Date ? { $d: this[k].getTime() } : v; });
  /* data dimuat ulang dari localStorage hanya bila ada perubahan dari jendela lain (peristiwa storage);
     membaca dan membandingkan teks sebesar beberapa MB di setiap akses sel membuat data ratusan proyek sangat lambat */
  let kotor = true;
  window.addEventListener('storage', e => { if (e.key === KEY || e.key === null) kotor = true; });
  function sync() {
    if (!kotor) return;
    kotor = false;
    const now = localStorage.getItem(KEY);
    if (now !== raw) { raw = now; book = now ? JSON.parse(now, (k, v) => v && v.$d !== undefined ? new Date(v.$d) : v) : {}; }
  }
  function commit() { raw = pack(); localStorage.setItem(KEY, raw); window.dispatchEvent(new Event('gas-commit')); }
  /* seperti Sheets: teks tanggal ISO menjadi tanggal, awalan ' memaksa teks */
  function cell(v) {
    if (v === undefined || v === null) return '';
    if (v instanceof Date) return new Date(v.getTime());
    if (typeof v === 'string') {
      if (v.startsWith("'")) return v.slice(1);
      const m = v.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (m) return new Date(+m[1], m[2] - 1, +m[3]);
    }
    return v;
  }
  function formatDate(d, tz, pattern) {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d).map(x => [x.type, x.value]));
    const map = { yyyy: p.year, yy: p.year.slice(2), MM: p.month, dd: p.day, HH: p.hour, mm: p.minute };
    return pattern.replace(/yyyy|yy|MM|dd|HH|mm/g, t => map[t]);
  }
  const show = v => v instanceof Date ? formatDate(v, 'Asia/Jakarta', 'dd/MM/yyyy') : String(v ?? '');
  function sheet(name) {
    const rows = () => (sync(), book[name]);
    const width = () => Math.max(1, ...rows().map(r => r.length), name === 'DataProyek' ? 30 : 1);
    const read = (r, c, nr, nc) => { const all = rows(); return Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => {
      const v = all[r - 1 + i]?.[c - 1 + j] ?? ''; return v instanceof Date ? new Date(v.getTime()) : v;
    })); };
    const write = (r, c, values) => {
      const all = rows();
      values.forEach((line, i) => line.forEach((v, j) => {
        while (all.length < r + i) all.push([]);
        const row = all[r - 1 + i];
        while (row.length < c + j) row.push('');
        row[c - 1 + j] = cell(v);
      }));
      commit();
    };
    const range = (r, c, nr = 1, nc = 1) => ({
      getValues: () => read(r, c, nr, nc), getValue: () => read(r, c, 1, 1)[0][0],
      getDisplayValues: () => read(r, c, nr, nc).map(x => x.map(show)),
      setValue(v) { write(r, c, Array.from({ length: nr }, () => Array(nc).fill(v))); return this; },
      setValues(v) { write(r, c, v); return this; },
      clearContent() { return this.setValue(''); }
    });
    return {
      getLastRow: () => rows().length,
      getDataRange: () => range(1, 1, Math.max(1, rows().length), width()),
      getRange: range,
      appendRow(v) { const rs = rows(); R(name); rs.push(v.map(cell)); commit(); },
      deleteRow(n) { const rs = rows(), a = R(name); rs.splice(n - 1, 1); a.splice(n - 1, 1); commit(); },
      setFrozenRows() {}
    };
  }
  const SpreadsheetApp = {
    getActiveSpreadsheet: () => ({
      getSheetByName: n => (sync(), book[n] ? sheet(n) : null),
      insertSheet: n => { sync(); book[n] = []; (book.__rid = book.__rid || {})[n] = []; commit(); return sheet(n); }
    })
  };
  const services = {
    SpreadsheetApp,
    Utilities: { formatDate },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    UrlFetchApp: { fetch() { console.info('Prototipe: pesan WhatsApp tidak dikirim'); } },
    HtmlService: {}
  };

  const xhr = new XMLHttpRequest();
  try { xhr.open('GET', new URL('monitoring/Code.gs', base), false); xhr.send(); } catch (e) { return; }
  if (xhr.status !== 200) return;
  const code = xhr.responseText;
  const names = [...code.matchAll(/^function\s+(\w+)\s*\(/gm)].map(m => m[1]);
  // Hari libur tambahan (hari-libur.json) digabungkan ke HOLIDAYS milik Code.gs tanpa mengubah Code.gs
  let libur = [];
  try {
    const hx = new XMLHttpRequest(); hx.open('GET', new URL('hari-libur.json', base), false); hx.send();
    if (hx.status === 200) {
      const arr = JSON.parse(hx.responseText);
      libur = arr.map(x => String(x.tanggal));
      window.TKDN_LIBUR = Object.fromEntries(arr.map(x => [String(x.tanggal), { nama: x.nama, jenis: x.jenis }]));
    }
  } catch (e) {}
  const tambah = '\ntry{__LIBUR.forEach(function(d){if(HOLIDAYS.indexOf(d)<0)HOLIDAYS.push(d)});window.TKDN_HOLIDAYS=HOLIDAYS}catch(e){}';
  window.GAS = new Function('__LIBUR', ...Object.keys(services), code + tambah + '\nreturn {' + names.join(',') + '};')(libur, ...Object.values(services));
  window.GASSHEETS = {
    ss: () => SpreadsheetApp.getActiveSpreadsheet(),
    exists: () => !!localStorage.getItem(KEY),
    replace(name, values) { sync(); book[name] = values.map(r => r.map(cell)); (book.__rid = book.__rid || {})[name] = values.map(newRid); commit(); },
    online: ONLINE,
    /* untuk sync.js: isi buku beserta id baris, dan penerapan perubahan dari server */
    dump() { sync(); const o = {}; Object.keys(book).filter(k => k !== '__rid').forEach(k => { o[k] = { rows: book[k], rids: R(k).slice() }; }); return o; },
    apply(list) {
      sync();
      list.forEach(c => {
        const rows = (book[c.s] = book[c.s] || []), a = R(c.s), i = a.indexOf(c.r);
        if (c.d) { if (i >= 0) { rows.splice(i, 1); a.splice(i, 1); } }
        else if (i >= 0) rows[i] = c.v.slice(); else { rows.push(c.v.slice()); a.push(c.r); }
      });
      commit();
    },
    clear() { localStorage.removeItem(KEY); raw = null; book = {}; kotor = true; },
    invalidate() { kotor = true; }
  };

  /* google.script.run */
  const plain = a => {
    if (!(a instanceof HTMLFormElement)) return a;
    const o = {};
    for (const [k, v] of new FormData(a)) o[k] = k in o ? [].concat(o[k], v) : v;
    return o;
  };
  const runner = (ok, fail) => new Proxy({}, {
    get(_, name) {
      if (name === 'withSuccessHandler') return f => runner(f, fail);
      if (name === 'withFailureHandler') return f => runner(ok, f);
      return (...args) => {
        const data = args.map(plain);
        setTimeout(() => {
          let out;
          try { out = GAS[name](...data); } catch (e) { return fail ? fail(e) : console.error(e); }
          if (ok) ok(out === undefined ? out : structuredClone(out));
        }, 30);
      };
    }
  });
  window.google = Object.assign(window.google || {}, { script: { get run() { return runner(); } } });
})();
