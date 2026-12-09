// Network layer. Three free, key-less sources, each asked for one thing:
// - fr.wiktionary wikitext  → IPA + human-recorded audio file name
// - en.wiktionary wikitext  → English senses by part of speech + curated examples
// - tatoeba                 → paged real-world French sentences, no translation:
//                             reading them unaided is the point
// Everything is fetched from the service worker, so host_permissions cover CORS.
import { frSection, entries, pronunciation, ipaFromEnglish, frEntries } from './wikitext.js';

const UA = 'french-dict (chrome extension)';

// Wikimedia answers 429 to bursts; one short retry is enough in practice.
async function wikitext(host, title, retry = true) {
  const url = `https://${host}/w/api.php?action=query&format=json&formatversion=2`
    + `&prop=revisions&rvprop=content&rvslots=main&origin=*&titles=${encodeURIComponent(title)}`;
  const r = await fetch(url, { headers: { 'Api-User-Agent': UA } });
  if (r.status === 429 || r.status === 503) {
    if (!retry) return null;
    await new Promise((res) => setTimeout(res, 700));
    return wikitext(host, title, false);
  }
  if (!r.ok) return null;
  const page = (await r.json())?.query?.pages?.[0];
  return page?.revisions?.[0]?.slots?.main?.content ?? null;
}

export function audioUrl(file) {
  return file ? `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file)}` : null;
}

// Returns the English senses and, as a fallback, the IPA found on that page.
export async function senses(word) {
  const fr = frSection(await wikitext('en.wiktionary.org', word), 'en');
  return fr ? { entries: entries(fr), ipa: ipaFromEnglish(fr) } : { entries: [], ipa: null };
}

// One request to fr.wiktionary gives both the pronunciation and the
// French-language definitions.
export async function french(word) {
  const fr = frSection(await wikitext('fr.wiktionary.org', word), 'fr');
  if (!fr) return { ipa: null, audio: null, entries: [] };
  return { ...pronunciation(fr), entries: frEntries(fr) };
}

const PER_PAGE = 10;

// Tatoeba pages server-side; `page` is 1-based and `more` says whether to keep going.
export async function examples(word, page = 1) {
  const url = `https://tatoeba.org/en/api_v0/search?from=fra&sort=relevance&word_count_min=8`
    + `&query=${encodeURIComponent(word)}&page=${page}`;
  const r = await fetch(url);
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
  return { items, more: page * PER_PAGE < total, total };
}
