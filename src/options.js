// Two settings, stored under `settings` and read by the content script.
// Settings page: two of these (voice, rate) only make sense once the browser
// has published its voice list, which it does asynchronously.
const fields = { instant: 'checked', minLen: 'value', lang: 'value', voice: 'value', rate: 'value', email: 'value' };
const defaults = { instant: false, minLen: 2, lang: 'en', voice: '', rate: 0.95, email: '' };

const SAMPLE = 'Je voudrais apprendre le français avec vous.';
const BETTER = /premium|enhanced|neural|siri|google/i;

function fillVoices(selected) {
  const sel = document.getElementById('voice');
  const voices = speechSynthesis.getVoices()
    .filter((v) => v.lang?.toLowerCase().startsWith('fr'))
    .sort((a, b) => (BETTER.test(b.name) ? 1 : 0) - (BETTER.test(a.name) ? 1 : 0)
      || a.name.localeCompare(b.name));
  sel.textContent = '';
  const auto = new Option('Automatique (la meilleure installée)', '');
  sel.append(auto);
  for (const v of voices) sel.append(new Option(`${v.name} — ${v.lang}`, v.name));
  sel.value = selected || '';
  document.getElementById('voicehint').textContent = voices.length
    ? 'Utilisée quand aucun enregistrement humain n’existe.'
    : 'Aucune voix française installée — ajoutez-en une dans les réglages du système.';
}

chrome.storage.local.get('settings').then(({ settings = {} }) => {
  const s = { ...defaults, ...settings };
  for (const [id, prop] of Object.entries(fields)) {
    if (id !== 'voice') document.getElementById(id)[prop] = s[id];
  }
  document.getElementById('ratelabel').textContent = `${Number(s.rate).toFixed(2)}×`;
  fillVoices(s.voice);
  speechSynthesis.addEventListener('voiceschanged', () => fillVoices(s.voice), { once: true });
});

const say = () => {
  const u = new SpeechSynthesisUtterance(SAMPLE);
  u.lang = 'fr-FR';
  u.rate = Number(document.getElementById('rate').value) || defaults.rate;
  const name = document.getElementById('voice').value;
  u.voice = speechSynthesis.getVoices().find((v) => v.name === name) || null;
  speechSynthesis.cancel();
  speechSynthesis.speak(u);
};

document.getElementById('try').addEventListener('click', say);
document.getElementById('voice').addEventListener('change', say);
document.getElementById('rate').addEventListener('input', (e) => {
  document.getElementById('ratelabel').textContent = `${Number(e.target.value).toFixed(2)}×`;
});
document.getElementById('rate').addEventListener('change', say);

for (const [id, prop] of Object.entries(fields)) {
  document.getElementById(id).addEventListener('change', async (e) => {
    const { settings = {} } = await chrome.storage.local.get('settings');
    const raw = prop === 'checked' ? e.target.checked : e.target.value;
    let v = raw;
    if (id === 'minLen') v = Number(raw) || defaults.minLen;
    if (id === 'rate') v = Number(raw) || defaults.rate;
    await chrome.storage.local.set({ settings: { ...defaults, ...settings, [id]: v } });
  });
}
