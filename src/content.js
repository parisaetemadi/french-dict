// In-page behaviour: select French text, get the card.
// - a selection shows a small pill; clicking it (or the right-click menu) opens the card
// - "open on selection" can be turned on in options for no-click lookups
// - the card closes on outside click, Escape, or scroll away
(() => {
  // A relative url() in an injected stylesheet is resolved against the page,
  // so the bundled fonts have to be declared with absolute extension URLs.
  const faces = document.createElement('style');
  faces.textContent = [
    ['FD Garamond', 'eb-garamond.woff2', 'normal'],
    ['FD Garamond', 'eb-garamond-italic.woff2', 'italic'],
    ['FD Sans', 'work-sans.woff2', 'normal'],
  ].map(([family, file, style]) => `@font-face{font-family:'${family}';`
    + `src:url('${chrome.runtime.getURL(`fonts/${file}`)}') format('woff2');`
    + `font-weight:400 600;font-style:${style};font-display:swap}`).join('');
  (document.head || document.documentElement).append(faces);

  let pill;
  let card;
  let settings = { instant: false, minLen: 2 };

  chrome.storage.local.get('settings')
    .then(({ settings: s }) => { if (s) settings = { ...settings, ...s }; })
    .catch(() => {});

  const clear = () => { pill?.remove(); pill = null; };
  const close = () => { card?.remove(); card = null; };

  function place(node, rect) {
    const top = window.scrollY + rect.bottom + 8;
    const left = Math.min(window.scrollX + rect.left, window.scrollX + document.documentElement.clientWidth - node.offsetWidth - 12);
    node.style.top = `${top}px`;
    node.style.left = `${Math.max(window.scrollX + 8, left)}px`;
  }

  async function open(word, rect) {
    clear();
    close();
    const loading = document.createElement('div');
    loading.className = 'fd-card';
    loading.innerHTML = '<div class="fd-empty">…</div>';
    document.body.append(loading);
    place(loading, rect);
    card = loading;

    const data = await Promise.race([
      window.FD.ask({ type: 'lookup', word }),
      new Promise((res) => setTimeout(() => res({ error: 'timeout' }), 20000)),
    ]);
    if (card !== loading) return;
    const next = window.FD.render({ examples: { items: [], more: false, total: 0 }, senses: [], ...data });
    next.addEventListener('fd-word', (e) => open(e.detail, rect));
    document.body.append(next);
    place(next, rect);
    loading.remove();
    card = next;
  }

  document.addEventListener('mouseup', (e) => {
    if (card?.contains(e.target) || pill?.contains(e.target)) return;
    setTimeout(() => {
      const sel = window.getSelection();
      const text = sel?.toString().trim() ?? '';
      clear();
      const words = text.split(/\s+/).length;
      // A whole sentence is a fair thing to select: it gets translated
      // rather than looked up.
      if (!text || text.length < settings.minLen || text.length > 320 || words > 40 || !/\p{L}/u.test(text)) {
        if (!text) close();
        return;
      }
      const rect = sel.getRangeAt(0).getBoundingClientRect();
      if (settings.instant) { open(text, rect); return; }
      pill = document.createElement('button');
      pill.className = 'fd-pill';
      pill.textContent = 'é';
      pill.title = `Chercher « ${text} »`;
      pill.addEventListener('mousedown', (ev) => { ev.preventDefault(); ev.stopPropagation(); open(text, rect); });
      document.body.append(pill);
      place(pill, rect);
      Promise.resolve(window.FD.ask({ type: 'prefetch', word: text })).catch(() => {});
    }, 10);
  });

  document.addEventListener('mousedown', (e) => {
    if (!card?.contains(e.target) && !pill?.contains(e.target)) { close(); clear(); }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { close(); clear(); } });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type !== 'show' || !msg.word) return;
    const sel = window.getSelection();
    const rect = sel?.rangeCount
      ? sel.getRangeAt(0).getBoundingClientRect()
      : { bottom: 40, left: 40 };
    open(msg.word.trim(), rect);
  });
})();
