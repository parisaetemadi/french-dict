// Toolbar popup: type a word, or review the words you starred.
// - debounced lookup reusing the same card renderer as the in-page card
// - saved list exports as CSV (front,back) which Anki imports directly
const out = document.getElementById('out');
const hint = document.getElementById('hint');
const q = document.getElementById('q');
const savedBox = document.getElementById('saved');

let timer;
let last = '';

async function run(word) {
  if (!word || word === last) return;
  last = word;
  hint.hidden = true;
  out.textContent = '';
  const loading = window.FD.el('div', 'fd-card');
  loading.append(window.FD.el('div', 'fd-empty', '…'));
  out.append(loading);
  const data = await window.FD.ask({ type: 'lookup', word });
  if (last !== word) return;
  out.textContent = '';
  out.append(window.FD.render({ examples: { items: [], more: false, total: 0 }, senses: [], ...data }));
  drawSaved();
}

q.addEventListener('input', () => {
  clearTimeout(timer);
  const v = q.value.trim();
  if (!v) { out.textContent = ''; hint.hidden = false; last = ''; return; }
  timer = setTimeout(() => run(v), 320);
});
q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { clearTimeout(timer); run(q.value.trim()); } });

async function drawSaved() {
  const { saved = {} } = await chrome.storage.local.get('saved');
  const words = Object.entries(saved).sort((a, b) => b[1].at - a[1].at);
  savedBox.textContent = '';
  if (!words.length) return;

  const h = window.FD.el('h3', null, `Mes mots — ${words.length}`);
  savedBox.append(h);
  for (const [w, meta] of words.slice(0, 40)) {
    const row = window.FD.el('div', 'row');
    const b = window.FD.el('b', null, w);
    b.style.cursor = 'pointer';
    b.addEventListener('click', () => { q.value = w; run(w); });
    row.append(b, window.FD.el('span', null, meta.gloss || ''));
    const del = window.FD.el('button', 'fd-btn fd-icon', '×');
    del.addEventListener('click', async () => {
      const { saved: s = {} } = await chrome.storage.local.get('saved');
      delete s[w];
      await chrome.storage.local.set({ saved: s });
      drawSaved();
    });
    row.append(del);
    savedBox.append(row);
  }

  const csv = window.FD.el('button', 'fd-btn', 'Exporter CSV');
  csv.style.marginTop = '10px';
  csv.addEventListener('click', () => {
    const rows = words.map(([w, m]) => [w, [m.ipa ? `\\${m.ipa}\\` : '', m.gloss].filter(Boolean).join(' ')]
      .map((f) => `"${String(f).replace(/"/g, '""')}"`).join(','));
    const url = URL.createObjectURL(new Blob([rows.join('\n')], { type: 'text/csv' }));
    chrome.downloads?.download?.({ url, filename: 'mes-mots.csv' })
      ?? Object.assign(document.createElement('a'), { href: url, download: 'mes-mots.csv' }).click();
  });
  savedBox.append(csv);
}

drawSaved();
