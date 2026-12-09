// Toolbar popup: type a word, or reopen one you starred.
// - debounced lookup, rendered with the same card as the in-page entry
// - the saved list stays folded behind "Voir les précédents"
// - export writes front,back CSV, which Anki imports as-is
const out = document.getElementById('out');
const q = document.getElementById('q');
const prev = document.getElementById('prev');
const list = document.getElementById('list');
const toggle = document.getElementById('toggle');

let timer;
let last = '';

async function run(word) {
  if (!word || word === last) return;
  last = word;
  out.textContent = '';
  const loading = window.FD.el('div', 'fd-card');
  loading.append(window.FD.el('div', 'fd-empty', '…'));
  out.append(loading);
  const data = await window.FD.ask({ type: 'lookup', word });
  if (last !== word) return;
  out.textContent = '';
  const entry = window.FD.render({ examples: { items: [], more: false, total: 0 }, senses: [], ...data });
  entry.addEventListener('fd-word', (e) => { q.value = e.detail; run(e.detail); });
  out.append(entry);
  drawSaved();
}

q.addEventListener('input', () => {
  clearTimeout(timer);
  const v = q.value.trim();
  if (!v) { out.textContent = ''; last = ''; return; }
  timer = setTimeout(() => run(v), 320);
});
q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { clearTimeout(timer); run(q.value.trim()); } });

toggle.addEventListener('click', () => {
  list.hidden = !list.hidden;
  toggle.textContent = list.hidden ? 'Voir les précédents' : 'Masquer les précédents';
});

async function drawSaved() {
  const { saved = {} } = await chrome.storage.local.get('saved');
  const words = Object.entries(saved).sort((a, b) => b[1].at - a[1].at);
  prev.hidden = !words.length;
  list.textContent = '';
  if (!words.length) return;

  for (const [w, meta] of words.slice(0, 60)) {
    const row = window.FD.el('div', 'row');
    const b = window.FD.el('b', null, w);
    b.addEventListener('click', () => { q.value = w; run(w); });
    const del = window.FD.el('button', 'fd-btn fd-icon', '×');
    del.title = 'Retirer';
    del.addEventListener('click', async () => {
      const { saved: s = {} } = await chrome.storage.local.get('saved');
      delete s[w];
      await chrome.storage.local.set({ saved: s });
      drawSaved();
    });
    row.append(b, del);
    list.append(row);
  }

  const csv = window.FD.el('button', 'fd-btn export', 'Exporter CSV');
  csv.addEventListener('click', () => {
    const rows = words.map(([w, m]) => [w, [m.ipa ? `\\${m.ipa}\\` : '', m.gloss].filter(Boolean).join(' ')]
      .map((f) => `"${String(f).replace(/"/g, '""')}"`).join(','));
    const url = URL.createObjectURL(new Blob([rows.join('\n')], { type: 'text/csv' }));
    Object.assign(document.createElement('a'), { href: url, download: 'mes-mots.csv' }).click();
  });
  list.append(csv);
}

drawSaved();
