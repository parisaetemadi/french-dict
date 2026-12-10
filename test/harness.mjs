// Offline test harness: runs the real lookup pipeline against saved fixtures.
// - stubs chrome.runtime.getURL + fetch so the shipped data shards load from disk
//   and the three network sources are served from test/fixtures
// - LIVE=1 lets the same checks run against the real APIs
import { readFileSync, existsSync } from 'node:fs';

const root = new URL('..', import.meta.url).pathname;
const fx = (f) => JSON.parse(readFileSync(`${root}test/fixtures/${f}`, 'utf8'));
const live = process.env.LIVE === '1';

const pages = (file) => Object.fromEntries(
  fx(file).query.pages.filter((p) => p.revisions).map((p) => [p.title, p.revisions[0].slots.main.content]),
);
const EN = pages('en.json');
const FR = pages('fr.json');

const titlesOf = (u) => decodeURIComponent(u.split('titles=')[1]).split('|');

// The real API is asked with redirects=1, so a title that holds nothing but
// "#REDIRECT [[x]]" comes back as x's content with a redirects entry saying so.
// French Wiktionary writes its locutions with a typographic apostrophe and
// redirects the straight-apostrophe spelling to them, so the fixtures have to
// behave the same way or that whole class of word goes untested.
const REDIRECT = /^\s*#(?:REDIRECT|REDIRECTION)\s*\[\[([^\]|#]+)/i;

const wikiResponse = (store, titles, follow) => {
  const redirects = [];
  const pages = titles.map((asked) => {
    let title = asked;
    const hop = follow ? REDIRECT.exec(store[title] || '') : null;
    if (hop) {
      title = hop[1].trim();
      redirects.push({ from: asked, to: title });
    }
    return { title, ...(store[title] ? { revisions: [{ slots: { main: { content: store[title] } } }] } : {}) };
  });
  return { ok: true, status: 200, json: async () => ({ query: { pages, redirects } }) };
};

globalThis.chrome = { runtime: { getURL: (p) => `${root}src/${p}` } };

const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  const u = String(url);
  if (u.startsWith('http') && live) return realFetch(u, opts);
  const follows = u.includes('redirects=1');
  if (u.includes('en.wiktionary.org')) return wikiResponse(EN, titlesOf(u), follows);
  if (u.includes('fr.wiktionary.org')) return wikiResponse(FR, titlesOf(u), follows);
  // MyMemory, from a stub: the live service allows only a few thousand
  // characters a day, and an unknown sentence answers the way it does when
  // that allowance is gone, so the quota path is covered too.
  if (u.includes('mymemory')) {
    const q = new URL(u).searchParams;
    const key = `${q.get('langpair')} ${q.get('q')}`;
    const table = fx('translate.json');
    const hit = table[key];
    return {
      ok: true,
      status: 200,
      json: async () => ({
        responseStatus: 200,
        responseData: { translatedText: hit
          || 'MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS FOR TODAY.' },
        matches: [],
      }),
    };
  }

  if (u.includes('tatoeba.org')) {
    const q = decodeURIComponent(new URL(u).searchParams.get('query'));
    const f = `tatoeba-${q}.json`;
    const body = existsSync(`${root}test/fixtures/${f}`) ? fx(f) : { paging: { Sentences: { count: 0 } }, results: [] };
    return { ok: true, status: 200, json: async () => body };
  }
  const path = u.replace('file://', '');
  if (!existsSync(path)) return { ok: false, status: 404 };
  return { ok: true, status: 200, json: async () => JSON.parse(readFileSync(path, 'utf8')) };
};

export const { lookup, sentencesFor } = await import(`${root}src/lib/lookup.js`);
export const { tableOf, lemmaOf } = await import(`${root}src/lib/conjugation.js`);
export const { knows } = await import(`${root}src/lib/spell.js`);
