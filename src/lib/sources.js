// Network layer. Three free, key-less sources, each asked for one thing:
// - fr.wiktionary wikitext  → IPA + human-recorded audio file name
// - en.wiktionary wikitext  → English senses by part of speech + curated examples
// - tatoeba                 → paged real-world French sentences, no translation:
//                             reading them unaided is the point
// Everything is fetched from the service worker, so host_permissions cover CORS.
import { frSection, entries, pronunciation, ipaFromEnglish, frEntries, frExamples } from './wikitext.js';

const UA = 'french-dict (chrome extension)';
const TIMEOUT = 8000;

// Without this a stalled connection leaves the card on "…" for ever.
const timed = (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT) });

// Wikimedia asks clients to make requests in series and answers 429 to bursts,
// but the two Wiktionaries are separate services: queueing them against each
// other only wastes time, so each host gets its own queue.
const chains = new Map();
const GAP = 120;

function queued(host, fn) {
  const prev = chains.get(host) || Promise.resolve();
  const run = prev.then(fn, fn);
  const settle = () => new Promise((r) => setTimeout(r, GAP));
  chains.set(host, run.then(settle, settle));
  return run;
}

// One request can carry several titles, so a word and its infinitive cost one
// round trip rather than two.
async function wikiPages(host, titles, attempt = 0) {
  const wanted = [...new Set(titles.filter(Boolean))];
  if (!wanted.length) return new Map();
  return queued(host, () => fetchPages(host, wanted, attempt));
}

async function fetchPages(host, titles, attempt) {
  const url = `https://${host}/w/api.php?action=query&format=json&formatversion=2`
    + `&prop=revisions&rvprop=content&rvslots=main&origin=*&redirects=1`
    + `&titles=${titles.map(encodeURIComponent).join('%7C')}`;
  const r = await timed(url, { headers: { 'Api-User-Agent': UA } });
  if (r.status === 429 || r.status === 503) {
    if (attempt >= 2) return new Map();
    await new Promise((res) => setTimeout(res, 600 * (attempt + 1)));
    return fetchPages(host, titles, attempt + 1);
  }
  if (!r.ok) return new Map();

  const body = await r.json().catch(() => null);
  const out = new Map();
  // A title can be rewritten twice before it names a page: normalised (case,
  // spacing), then followed through a redirect. French Wiktionary writes its
  // locutions with a typographic apostrophe, so « à tout à l'heure » is a
  // 29-byte redirect to « à tout à l’heure » — asking without following it
  // gives a page with no French section at all. Each answer is mapped back to
  // the title the caller asked for.
  const asked = new Map(titles.map((t) => [t.toLowerCase(), t]));
  for (const n of body?.query?.normalized || []) {
    asked.set(n.to.toLowerCase(), asked.get(n.from.toLowerCase()) ?? n.from);
  }
  for (const r of body?.query?.redirects || []) {
    asked.set(r.to.toLowerCase(), asked.get(r.from.toLowerCase()) ?? r.from);
  }
  for (const page of body?.query?.pages || []) {
    const content = page?.revisions?.[0]?.slots?.main?.content;
    if (!content) continue;
    const key = asked.get(page.title.toLowerCase()) ?? page.title;
    out.set(key, content);
  }
  return out;
}

const wikitext = async (host, title) => (await wikiPages(host, [title])).get(title) ?? null;

export function audioUrl(file) {
  return file ? `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file)}` : null;
}

const EMPTY_EN = { entries: [], ipa: null };

const readEnglish = (wiki) => {
  const fr = frSection(wiki, 'en');
  return fr ? { entries: entries(fr), ipa: ipaFromEnglish(fr) } : EMPTY_EN;
};

// Returns the English senses and, as a fallback, the IPA found on that page.
export async function senses(word) {
  return readEnglish(await wikitext('en.wiktionary.org', word));
}

// Several words from one request; a missing page yields an empty entry.
export async function sensesOf(words) {
  const pages = await wikiPages('en.wiktionary.org', words);
  return new Map(words.map((w) => [w, readEnglish(pages.get(w) ?? null)]));
}

// One request to fr.wiktionary gives both the pronunciation and the
// French-language definitions.
export async function french(word) {
  return readFrench(await wikitext('fr.wiktionary.org', word));
}

export async function frenchOf(words) {
  const pages = await wikiPages('fr.wiktionary.org', words);
  return new Map(words.map((w) => [w, readFrench(pages.get(w) ?? null)]));
}

function readFrench(wiki) {
  const fr = frSection(wiki, 'fr');
  if (!fr) return { ipa: null, audio: null, entries: [], examples: [] };
  return { ...pronunciation(fr), entries: frEntries(fr), examples: frExamples(fr) };
}

const PER_PAGE = 10;

// Tatoeba pages server-side; `page` is 1-based and `more` says whether to keep
// going. A page can come back empty once the short sentences are filtered out,
// so up to two further pages are pulled before giving up.
// The card asks for the first page of sentences a moment after a lookup has
// already asked for it. Sharing the one request means the card's ask is
// answered the instant the request lands, instead of starting a second one.
const sentenceRuns = new Map();

export function examples(word, page = 1) {
  const key = `${word}|${page}`;
  if (sentenceRuns.has(key)) return sentenceRuns.get(key);
  const run = fetchExamples(word, page);
  sentenceRuns.set(key, run);
  if (sentenceRuns.size > 40) sentenceRuns.delete(sentenceRuns.keys().next().value);
  return run;
}

async function fetchExamples(word, page = 1, depth = 0) {
  const got = await onePage(word, page);
  if (got.items.length || !got.more || depth >= 2) return got;
  const next = await examples(word, page + 1, depth + 1);
  return { ...next, page: next.page ?? page + 1 };
}

async function onePage(word, page) {
  const url = `https://tatoeba.org/en/api_v0/search?from=fra&sort=relevance&word_count_min=8`
    + `&query=${encodeURIComponent(word)}&page=${page}`;
  const r = await timed(url);
  if (!r.ok) return { items: [], more: false, total: 0 };
  const d = await r.json();
  const total = d?.paging?.Sentences?.count ?? 0;
  // Tatoeba matches loosely and returns a lot of three-word imperatives.
  // Keep real sentences, and order each batch from plain to involved so
  // reading down the list gets harder rather than jumping about.
  const items = (d.results || [])
    .map((s) => ({ fr: s.text, words: s.text.trim().split(/\s+/).length }))
    .filter((x) => x.words >= 5)
    .sort((a, b) => a.words - b.words || a.fr.length - b.fr.length)
    .map(({ fr }) => ({ fr }));
  return { items, more: page * PER_PAGE < total, total, page };
}

// Whole sentences, which no dictionary page covers.
// - MyMemory is free and needs no key; anonymous use is capped at 5000
//   characters a day per address, which an email in the options raises
// - a refusal or a quota notice comes back as null, never as text that would
//   be shown to the user as if it were a translation
const QUOTA = /MYMEMORY WARNING|YOU USED ALL AVAILABLE FREE TRANSLATIONS|INVALID (?:EMAIL|LANGUAGE)/i;

export async function translate(text, pair, email) {
  const body = text.trim().slice(0, 480);
  if (!body) return null;
  const url = 'https://api.mymemory.translated.net/get'
    + `?q=${encodeURIComponent(body)}&langpair=${encodeURIComponent(pair)}`
    + (email ? `&de=${encodeURIComponent(email)}` : '');
  const r = await timed(url, { headers: { Accept: 'application/json' } }).catch(() => null);
  if (!r?.ok) return null;
  const data = await r.json().catch(() => null);
  const out = data?.responseData?.translatedText;
  if (!out || QUOTA.test(out)) return { error: QUOTA.test(out || '') ? 'quota' : 'failed' };
  // The best of the stored matches is often cleaner than the machine one.
  const best = (data.matches || [])
    .filter((m) => m.translation && !QUOTA.test(m.translation) && Number(m.quality) >= 70)
    .sort((a, b) => (b.match || 0) - (a.match || 0))[0];
  const pick = best && (best.match || 0) >= 0.98 ? best.translation : out;
  return { text: String(pick).trim() };
}
