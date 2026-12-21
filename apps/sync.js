/* Sinkron data portal dengan Google Sheet (mode online) dan login Google.
   Hanya aktif bila apps/config.js berisi "backend". Perubahan lokal dikirim per baris,
   perubahan orang lain diambil berkala. Hak akses diperiksa di server (Backend.gs). */
(function () {
  const CFG = window.TKDN_CONFIG || {};
  if (!(CFG.backend && location.protocol !== 'file:')) { window.TKDNSYNC = null; return; }

  const SHEETS = ['Pengguna', 'DataProyek', 'RiwayatJeda', 'RiwayatTahapan', 'PortalJob', 'DataMaster', 'DataPenawaran', 'DataPembayaran', 'RiwayatRevisiPembayaran'];
  const SKEY = 'tkdn_sync_state_v1', TKEY = 'tkdn_tok';
  let st = { seq: 0, user: '', synced: {} };
  try { st = Object.assign(st, JSON.parse(localStorage.getItem(SKEY) || '{}')); } catch (e) {}
  const save = () => { try { localStorage.setItem(SKEY, JSON.stringify(st)); } catch (e) {} };
  const G = () => window.GASSHEETS;

  const rep = function (k, v) { return this[k] instanceof Date ? { $d: this[k].getTime() } : v; };
  const enc = v => JSON.parse(JSON.stringify(v, rep));
  const dec = v => JSON.parse(JSON.stringify(v), (k, x) => x && typeof x === 'object' && x.$d !== undefined ? new Date(x.$d) : x);
  const norm = v => { v = v.slice(); while (v.length && (v[v.length - 1] === '' || v[v.length - 1] == null)) v.pop(); return v; };
  const hash = v => JSON.stringify(v, rep);

  const me = { v: null };
  const api = { me: null, onChange: () => {}, onStatus: () => {}, status: '' };
  const status = (t) => { api.status = t; api.onStatus(t); };

  /* ---------- login ---------- */
  const tok = () => { try { return sessionStorage.getItem(TKEY) || ''; } catch (e) { return ''; } };
  const expired = t => { try { return JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).exp * 1000 < Date.now() + 30000; } catch (e) { return !t.startsWith('test:'); } };
  let loginDone = null;
  function overlay(msg, withButton) {
    let o = document.getElementById('tkdn-login');
    if (!o) {
      o = document.createElement('div'); o.id = 'tkdn-login';
      o.style.cssText = 'position:fixed;inset:0;z-index:99;background:#0e3b43;display:flex;align-items:center;justify-content:center;font-family:"Public Sans",system-ui,sans-serif';
      o.innerHTML = '<div style="background:#fff;border-radius:8px;padding:32px;width:min(92vw,380px);text-align:center"><div style="display:flex;justify-content:center;align-items:center;gap:14px;margin-bottom:16px"><img src="apps/assets/logo-kemenperin.png" alt="Kementerian Perindustrian" style="height:48px"><img src="apps/assets/logo-bbspjppi.png" alt="BBSPJPPI" style="height:48px"></div><h1 style="font:700 28px \'Barlow Semi Condensed\',sans-serif;margin:0 0 4px;color:#14262a">Sertifikasi TKDN</h1><p style="margin:0 0 20px;color:#53696e;font-size:14px">BBSPJPPI. Masuk dengan akun Google yang didaftarkan manajer.</p><div id="tkdn-gbtn" style="display:flex;justify-content:center;min-height:44px"></div><p id="tkdn-lmsg" style="margin:16px 0 0;color:#a8392a;font-size:14px"></p></div>';
      document.body.appendChild(o);
    }
    o.querySelector('#tkdn-lmsg').textContent = msg || '';
    o.style.display = 'flex';
    if (withButton) drawButton();
  }
  function drawButton() {
    const box = document.getElementById('tkdn-gbtn');
    const go = () => {
      google.accounts.id.initialize({ client_id: CFG.clientId, callback: r => { sessionStorage.setItem(TKEY, r.credential); if (loginDone) loginDone(); }, auto_select: true });
      box.innerHTML = ''; google.accounts.id.renderButton(box, { theme: 'outline', size: 'large', text: 'signin_with', locale: 'id' });
    };
    if (window.google && google.accounts && google.accounts.id) return go();
    if (document.getElementById('gsi')) return;
    const s = document.createElement('script'); s.id = 'gsi'; s.src = 'https://accounts.google.com/gsi/client'; s.async = true; s.onload = go;
    s.onerror = () => { document.getElementById('tkdn-lmsg').textContent = 'Layanan login Google tidak bisa dimuat. Periksa koneksi internet.'; };
    document.head.appendChild(s);
  }
  const needLogin = msg => new Promise(res => { loginDone = () => { document.getElementById('tkdn-login').style.display = 'none'; res(); }; overlay(msg, true); });

  /* ---------- panggilan ke server ---------- */
  async function call(action, body) {
    for (;;) {
      if (!tok() || expired(tok())) await needLogin(tok() ? 'Sesi login habis. Masuk lagi.' : '');
      let j;
      try {
        const r = await fetch(CFG.backend, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(Object.assign({ action, token: tok() }, body)), redirect: 'follow' });
        j = await r.json();
      } catch (e) { status('Tidak tersambung'); throw e; }
      if (j.ok) return j;
      if (j.kode === 'LOGIN') { sessionStorage.removeItem(TKEY); await needLogin(j.error); continue; }
      if (j.kode === 'NOUSER') { sessionStorage.removeItem(TKEY); overlay(j.error, true); await new Promise(r => { loginDone = () => { document.getElementById('tkdn-login').style.display = 'none'; r(); }; }); continue; }
      throw new Error(j.error || 'Kesalahan server');
    }
  }

  /* ---------- sinkron baris ---------- */
  const mark = (s, r, v, q) => { (st.synced[s] = st.synced[s] || {})[r] = { h: hash(norm(v)), q, v: norm(v) }; };
  function resetLocal() { try { localStorage.removeItem('tkdn_online_v1'); } catch (e) {} st = { seq: 0, user: '', synced: {} }; save(); }

  function diff() {
    const d = G().dump(), ops = [];
    SHEETS.forEach(s => {
      const t = d[s], have = new Set(), sy = st.synced[s] || {};
      if (t) t.rows.forEach((row, i) => {
        const r = t.rids[i], v = norm(row); have.add(r);
        if (!v.length) return;
        if (!sy[r] || sy[r].h !== hash(v)) ops.push({ s, r, d: 0, v: enc(v), b: sy[r] ? sy[r].q : 0 });
      });
      if (t || Object.keys(sy).length) Object.keys(sy).forEach(r => { if (!have.has(r)) ops.push({ s, r, d: 1, b: sy[r].q }); });
    });
    return ops;
  }

  let busy = false, again = false, notes = [];
  async function flush() {
    if (busy) { again = true; return; }
    busy = true;
    try {
      const ops = diff();
      if (!ops.length) return;
      status('Menyimpan...');
      const res = await call('push', { ops });
      const back = [];
      res.hasil.forEach((h, i) => {
        const op = ops.find(o => o.r === h.r && o.s === (h.s || o.s)) || ops[i];
        if (h.ok) {
          if (op.d) { if (st.synced[op.s]) delete st.synced[op.s][op.r]; } else mark(op.s, op.r, dec(op.v), h.q);
          return;
        }
        notes.push(h.why || 'ditolak');
        if (h.cur) {
          if (h.cur.d) { back.push({ s: op.s, r: op.r, d: 1 }); if (st.synced[op.s]) delete st.synced[op.s][op.r]; }
          else { back.push({ s: op.s, r: op.r, d: 0, v: dec(h.cur.v) }); mark(op.s, op.r, dec(h.cur.v), h.cur.q); }
        } else {
          /* ditolak karena hak akses: kembalikan ke nilai terakhir yang sah */
          const old = st.synced[op.s] && st.synced[op.s][op.r];
          if (old) back.push({ s: op.s, r: op.r, d: 0, v: dec(old.v) }); else back.push({ s: op.s, r: op.r, d: 1 });
        }
      });
      if (back.length) G().apply(back);
      save();
      if (back.length) api.onChange(back, notes.splice(0).join(' | '));
    } catch (e) { console.warn('flush', e); } finally {
      busy = false;
      if (again) { again = false; setTimeout(flush, 300); }
    }
  }

  async function pull() {
    const res = await call('pull', { since: st.seq });
    if (st.user && st.user !== res.me.email) { resetLocal(); return pull(); }
    if (res.full) { try { localStorage.removeItem('tkdn_online_v1'); } catch (e) {} st.synced = {}; }
    st.user = res.me.email; api.me = res.me;
    const list = res.ch.map(c => c.d ? { s: c.s, r: c.r, d: 1 } : { s: c.s, r: c.r, d: 0, v: dec(c.v) });
    if (list.length || res.full) G().apply(list);
    res.ch.forEach(c => { if (c.d) { if (st.synced[c.s]) delete st.synced[c.s][c.r]; } else mark(c.s, c.r, dec(c.v), c.q); });
    st.seq = res.seq; save();
    status('Tersinkron ' + new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }));
    return list;
  }

  let timer = null;
  const tick = async () => {
    if (document.hidden) return;
    try { await flush(); const l = await pull(); if (l.length) api.onChange(l, ''); } catch (e) { status('Tidak tersambung'); }
  };
  const soon = () => { clearTimeout(timer); timer = setTimeout(flush, 600); };

  api.start = async function () {
    status('Masuk...');
    if (!localStorage.getItem('tkdn_online_v1')) { st.seq = 0; st.synced = {}; }
    const list = await pull();
    window.addEventListener('gas-commit', soon);
    window.addEventListener('storage', e => { if (e.key === 'tkdn_online_v1') soon(); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
    setInterval(tick, CFG.interval || 15000);
    return list;
  };
  api.flush = flush;
  api.call = call;
  api.logout = function () { try { sessionStorage.removeItem(TKEY); } catch (e) {} resetLocal(); location.reload(); };
  window.TKDNSYNC = api;
})();
