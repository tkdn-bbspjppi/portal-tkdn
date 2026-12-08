/* Penyesuaian tampilan monitoring di dalam portal (tidak mengubah data atau logika) */
(function () {
  const map = { '#4099ff': '#176f6a', '#2ed8b6': '#2b7a57', '#ffb64d': '#e3a21a', '#ff5370': '#a8392a', '#1e3c72': '#0e3b43', '#2a5298': '#176f6a',
    '#73b4ff': '#6fb0aa', '#59e0c5': '#8cc3b8', '#a389d4': '#7d7299', '#536dfe': '#3f6d8e', '#198754': '#2b7a57', '#dc3545': '#a8392a', '#0d6efd': '#176f6a' };
  const swap = c => Array.isArray(c) ? c.map(swap) : typeof c === 'string' ? map[c.toLowerCase()] || c : c;
  if (window.Chart) {
    Chart.defaults.font.family = '"Public Sans", system-ui, sans-serif';
    Chart.defaults.color = '#53696e';
    Chart.register({ id: 'temaPortal', beforeUpdate(chart) {
      chart.data.datasets.forEach(d => ['backgroundColor', 'borderColor', 'pointBackgroundColor'].forEach(k => { if (d[k]) d[k] = swap(d[k]); }));
    } });
  }
  const NAMA = { 'tab-dash': 'Dasbor monitoring', 'tab-input': 'Input proyek', 'tab-penawaran': 'Data penawaran', 'tab-update': 'Update progres', 'tab-beban': 'Beban verifikator' };
  addEventListener('DOMContentLoaded', () => {
    const content = document.querySelector('.tab-content');
    if (!content) return;
    const h = document.createElement('h1');
    h.className = 't-title';
    const set = () => { h.textContent = NAMA[content.querySelector('.tab-pane.active')?.id] || NAMA['tab-dash']; };
    content.parentElement.prepend(h);
    new MutationObserver(set).observe(content, { subtree: true, attributes: true, attributeFilter: ['class'] });
    set();
  });
})();
