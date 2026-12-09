// Service worker: the only place that talks to the network or reads the verb data.
// - 'lookup' / 'examples' / 'conjugate' serve the card and the popup
// - a right-click menu mirrors the selection path for pages that swallow mouseup
import { lookup } from './lib/lookup.js';
import { tableOf } from './lib/conjugation.js';
import { examples } from './lib/sources.js';

// Nothing here may throw synchronously: a listener that throws leaves the
// sender waiting until the port closes.
chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  try {
    if (msg?.type === 'lookup') { lookup(msg.word).then(reply, (e) => reply({ error: String(e) })); return true; }
    if (msg?.type === 'examples') { examples(msg.word, msg.page).then(reply, () => reply({ items: [], more: false })); return true; }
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
