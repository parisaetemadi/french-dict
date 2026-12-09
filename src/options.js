// Two settings, stored under `settings` and read by the content script.
const fields = { instant: 'checked', minLen: 'value', lang: 'value' };
const defaults = { instant: false, minLen: 2, lang: 'en' };

chrome.storage.local.get('settings').then(({ settings = {} }) => {
  const s = { ...defaults, ...settings };
  for (const [id, prop] of Object.entries(fields)) document.getElementById(id)[prop] = s[id];
});

for (const [id, prop] of Object.entries(fields)) {
  document.getElementById(id).addEventListener('change', async (e) => {
    const { settings = {} } = await chrome.storage.local.get('settings');
    const raw = prop === 'checked' ? e.target.checked : e.target.value;
    const v = id === 'minLen' ? Number(raw) || defaults.minLen : raw;
    await chrome.storage.local.set({ settings: { ...defaults, ...settings, [id]: v } });
  });
}
