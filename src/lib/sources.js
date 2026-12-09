// Network layer. Three free, key-less sources, each asked for one thing:
// - fr.wiktionary wikitext  → IPA + human-recorded audio file name
// - en.wiktionary wikitext  → English senses by part of speech + curated examples
// - tatoeba                 → paged real-world sentences with English translations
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
  const url = `https://tatoeba.org/en/api_v0/search?from=fra&to=eng&sort=relevance&word_count_min=5`
    + `&query=${encodeURIComponent(word)}&page=${page}`;
  const r = await fetch(url);
  if (!r.ok) return { items: [], more: false, total: 0 };
  const d = await r.json();
  const total = d?.paging?.Sentences?.count ?? 0;
  const needle = word.toLowerCase();
  // Tatoeba matches loosely, so a search for a conjugated form returns a lot of
  // one-word imperatives. Prefer sentences that really contain the form and
  // that are long enough to show how it is used.
  const items = (d.results || []).map((s) => {
    const en = (s.translations || []).flat().find((t) => t.lang === 'eng');
    return { fr: s.text, en: en?.text || null };
  }).filter((x) => x.en).map((x) => {
    const words = x.fr.split(/\s+/).length;
    const exact = new RegExp(`\\b${needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(x.fr);
    return { ...x, _s: (exact ? 2 : 0) + (words >= 5 && words <= 25 ? 1 : 0) };
  }).sort((a, b) => b._s - a._s).map(({ _s, ...x }) => x);
  return { items, more: page * PER_PAGE < total, total };
}
