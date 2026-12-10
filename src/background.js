// Service worker: the only place that talks to the network or reads the verb data.
// - 'lookup' / 'examples' / 'conjugate' serve the card and the popup
// - a right-click menu mirrors the selection path for pages that swallow mouseup
import { lookup } from './lib/lookup.js';
import { tableOf } from './lib/conjugation.js';
import { examples, french, audioUrl } from './lib/sources.js';

// One recording per word, remembered: a conjugation table is a lot of clicks.
const voices = new Map();

async function recording(word) {
  const key = word.toLowerCase();
  if (voices.has(key)) return voices.get(key);
  const url = await french(key).then((r) => audioUrl(r.audio)).catch(() => null);
  voices.set(key, url);
  return url;
}

// Nothing here may throw synchronously: a listener that throws leaves the
// sender waiting until the port closes.
chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  try {
    if (msg?.type === 'lookup') { lookup(msg.word).then(reply, (e) => reply({ error: String(e) })); return true; }
    // The pill warms a word up while the cursor is still travelling to it.
    if (msg?.type === 'prefetch') { lookup(msg.word).catch(() => {}); reply({ ok: true }); return false; }
    if (msg?.type === 'examples') { examples(msg.word, msg.page).then(reply, () => reply({ items: [], more: false })); return true; }
    if (msg?.type === 'audio') { recording(msg.word).then((url) => reply({ url }), () => reply({ url: null })); return true; }
    if (msg?.type === 'conjugate') { tableOf(msg.lemma).then(reply, () => reply(null)); return true; }
  } catch (e) {
    reply({ error: String(e) });
    return true;
  }
  return false;
});

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: 'fd-lookup', title: 'Chercher « %s »', contexts: ['selection'] });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === 'fd-lookup' && tab?.id) {
    chrome.tabs.sendMessage(tab.id, { type: 'show', word: info.selectionText });
  }
});
