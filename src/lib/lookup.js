// Builds one dictionary entry: lemma from the offline data, senses, pronunciation
// and examples from the three sources, merged into what the card renders.
// - an inflected form also gets the infinitive's senses, under their own heading
// - a word that is also a noun or adjective is not announced as a verb form
// - a selection of several words is tried whole first (pomme de terre), then
//   without its leading article, then word by word
// - results are remembered for the life of the worker; the same word is often
//   looked up again on another page
import { lemmaOf, tableOf } from './conjugation.js';
import { sensesOf, frenchOf, french, senses, examples, audioUrl, translate } from './sources.js';
import { suggest, repairCost, frenchness } from './spell.js';
import { cached, remember, settings } from './store.js';

const settle = (p, fallback) => p.catch(() => fallback);

const EMPTY_EX = { items: [], more: false, total: 0, page: 1 };

const bare = (w) => w.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

const SHOWN = 12;

// The sentences Wiktionary prints under its own definitions, shortest first,
// and only the ones that actually use the word.
function pageExamples(pages, word) {
  // Match on the longest word, minus its ending, accents and apostrophes, so
  // « s'il vous plaît » is matched on "plai" and « aujourd’hui » on "aujourd".
  const plain = (t) => t.toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').replace(/[\u2019\u02bc']/g, '');
  const longest = plain(word).split(/[\s-]+/).sort((a, b) => b.length - a.length)[0] || '';
  const stem = longest.slice(0, Math.max(4, longest.length - 3));
  const seen = new Set();
  const out = [];
  for (const page of pages) {
    for (const ex of page?.examples || []) {
      const key = ex.fr.toLowerCase();
      if (seen.has(key) || !plain(ex.fr).includes(stem)) continue;
      seen.add(key);
      out.push(ex);
    }
  }
  return out.slice(0, SHOWN);
}

// Tatoeba stems its search, but a rare form can still return nothing worth
// showing; the infinitive always has sentences. Shared by the lookup and by
// the card's own request for the first page.
export async function sentencesFor(word, lemma) {
  const own = await settle(examples(word, 1), EMPTY_EX);
  if (own.items.length || !lemma || lemma === word) return { ...own, word };
  const fromLemma = await settle(examples(lemma, 1), null);
  return fromLemma?.items.length ? { ...fromLemma, word: lemma } : { ...own, word };
}

// Same idea on the English side, used when fr.wiktionary could not be reached.
const NON_VERB_EN = /^(Noun|Adjective|Adverb|Pronoun|Preposition|Conjunction|Interjection|Determiner|Numeral|Article|Proper noun)/;

// A French part of speech that is not a verb form; read off fr.wiktionary.
const NON_VERB_FR = new Set(['Nom', 'Nom propre', 'Adjectif', 'Adverbe', 'Pronom',
  'Préposition', 'Conjonction', 'Interjection', 'Article', 'Déterminant',
  'Numéral', 'Particule']);

// "Deuxième personne du pluriel de l'indicatif présent du verbe améliorer" says
// nothing the "forme de améliorer" line and the conjugation table do not. These
// grammar-only senses are dropped for an inflected form.
const GRAMMAR_ONLY = [
  /^(premi|deuxi|troisi)[èe][rm]e personne/i,
  /^(participe|f[ée]minin|masculin|pluriel|singulier)\b/i,
  /^(first|second|third)-person\b/i,
  /^(present|past|plural|feminine|masculine|singular)\b.*\bof\b/i,
  /\binflection of\b/i,
];

const isGrammar = (gloss) => GRAMMAR_ONLY.some((re) => re.test(gloss));

// "Féminin singulier de clair" is not a definition, it is a pointer. The word
// it points at is what the reader actually wants, so it is fetched and shown
// first, under a note saying how the two are related.
const FORM_OF = [
  [/^f[ée]minin\s+pluriel\s+de\s+([\p{L}'’-]+)/iu, 'féminin pluriel de'],
  [/^f[ée]minin\s+(?:singulier\s+)?de\s+([\p{L}'’-]+)/iu, 'féminin de'],
  [/^masculin\s+pluriel\s+de\s+([\p{L}'’-]+)/iu, 'masculin pluriel de'],
  [/^pluriel\s+de\s+([\p{L}'’-]+)/iu, 'pluriel de'],
  [/^feminine\s+plural\s+of\s+([\p{L}'’-]+)/iu, 'féminin pluriel de'],
  [/^feminine\s+(?:singular\s+)?of\s+([\p{L}'’-]+)/iu, 'féminin de'],
  [/^masculine\s+plural\s+of\s+([\p{L}'’-]+)/iu, 'masculin pluriel de'],
  [/^plural\s+of\s+([\p{L}'’-]+)/iu, 'pluriel de'],
];

function formOf(entries, word) {
  for (const entry of entries) {
    for (const { gloss } of entry.senses) {
      for (const [re, label] of FORM_OF) {
        const m = re.exec(gloss);
        if (m && m[1].toLowerCase() !== word) return { base: m[1].toLowerCase(), label };
      }
    }
  }
  return null;
}

const withoutGrammar = (entries) => entries
  .map((e) => ({ ...e, senses: e.senses.filter((x) => !isGrammar(x.gloss)) }))
  .filter((e) => e.senses.length);

// Words that carry no entry of their own worth showing when something follows.
const LEADING = new Set(['le', 'la', 'les', "l'", 'un', 'une', 'des', 'du', 'de', "d'",
  'au', 'aux', 'à', 'ce', 'cet', 'cette', 'ces', 'mon', 'ma', 'mes', 'ton', 'ta', 'tes',
  'son', 'sa', 'ses', 'notre', 'nos', 'votre', 'vos', 'leur', 'leurs', 'en', 'y',
  'je', 'tu', 'il', 'elle', 'on', 'nous', 'vous', 'ils', 'elles', 'ne', 'pas', 'que', "qu'"]);

const tidy = (s) => s.toLowerCase()
  .replace(/[\u2019\u02bc]/g, "'")
  .replace(/\s+/g, ' ')
  .trim()
  .replace(/^[^\p{L}']+|[^\p{L}']+$/gu, '');

// What to try, in order, for whatever the user selected.
export function candidates(raw) {
  const phrase = tidy(raw);
  if (!phrase) return [];
  const parts = phrase.split(' ');
  if (parts.length === 1) return [phrase];

  const out = [phrase];
  let rest = [...parts];
  while (rest.length > 1 && LEADING.has(rest[0])) rest = rest.slice(1);
  const trimmed = rest.join(' ');
  if (trimmed && trimmed !== phrase) out.push(trimmed);

  // Last resort: the longest remaining word, which is the one carrying meaning.
  const longest = [...rest].sort((a, b) => b.length - a.length)[0];
  if (longest && !out.includes(longest)) out.push(longest);
  return out.slice(0, 3);
}

// The pill asks for a word before the click that opens it, so the same lookup
// is often wanted twice within a second: the second one joins the first.
const inflight = new Map();

export function lookup(raw) {
  const key = String(raw || '').trim().toLowerCase();
  if (inflight.has(key)) return inflight.get(key);
  const run = resolve(raw).finally(() => inflight.delete(key));
  inflight.set(key, run);
  return run;
}

// Long enough that no dictionary page could hold it; shorter than this and
// the dictionary is asked first, since « la pomme de terre » is four words.
const SENTENCE_WORDS = 5;

async function resolve(raw) {
  const text = String(raw).trim().replace(/\s+/g, ' ');
  const words = text ? text.split(' ').length : 0;
  if (words >= SENTENCE_WORDS) return sentence(text);

  const tries = candidates(raw);
  if (!tries.length) return { error: 'empty' };
  const asked = tries[0];
  const phrases = tries.filter((t) => t.includes(' '));
  const singles = tries.filter((t) => !t.includes(' '));

  // Every spelling of the phrase worth trying — as typed, without its article,
  // and the near-spellings of both — is asked for in one request. Trying them
  // one lookup at a time was four round trips before the card could say
  // anything, and a phrase is where a lookup was slowest.
  if (phrases.length) {
    const probe = [...phrases];
    for (const variant of await mends(phrases[phrases.length - 1])) {
      if (!probe.includes(variant)) probe.push(variant);
    }
    const pages = await settle(frenchOf(probe), new Map());
    const winner = probe.find((v) => (pages.get(v)?.entries || []).length);
    if (winner) {
      const hit = await entryFor(winner, false);
      if (hit.found) return winner === asked ? hit : { ...hit, asked };
    }
  }

  for (const [i, word] of singles.entries()) {
    const hit = await entryFor(word, i === singles.length - 1);
    if (hit.found) return word === asked ? hit : { ...hit, asked };
    if (i === singles.length - 1) {
      // A missing accent is not really a guess: « decider » can only be
      // « décider ». Anything else — a doubled letter, two letters swapped —
      // stays a suggestion for the reader to pick.
      const accentOnly = (hit.suggestions || []).find((g) => bare(g) === bare(word));
      if (accentOnly) {
        const fixed = await entryFor(accentOnly, false);
        if (fixed.found) return { ...fixed, asked };
      }

      // Several words, none of them in the dictionary: translate it instead of
      // insisting it is a word somebody misspelt.
      if (words > 1) {
        const whole = await sentence(text);
        if (whole.found) return whole;
      }
      return word === asked ? hit : { ...hit, asked };
    }
  }
  return { error: 'empty' };
}

// A sentence has no entry: what it needs is the other language, read aloud.
export async function sentence(text) {
  const pair = (await frenchness(text).catch(() => 1)) >= 0.5 ? 'fr|en' : 'en|fr';
  const key = `${pair} ${text.toLowerCase()}`;
  const seen = await cached(key, 't');
  if (seen) return seen;

  const { email } = await settings().catch(() => ({}));
  const got = await settle(translate(text, pair, email), null);
  const [from, to] = pair.split('|');
  const result = {
    kind: 'sentence',
    headword: text,
    found: Boolean(got?.text),
    error: got?.text ? null : (got?.error || 'failed'),
    source: { text, lang: from },
    target: got?.text ? { text: got.text, lang: to } : null,
    senses: [], frenchSenses: [], suggestions: [], examples: { ...EMPTY_EX },
  };
  if (result.found) remember(key, result, 't');
  return result;
}

const MENDS = 8;

// Words too short for the spell checker, which needs three letters to work
// with. Each is a bare vowel away from a real one, and they turn up in exactly
// the phrases people mistype: "tout a fait", "ou est-il".
const SHORT_ACCENTS = { a: ['à'], ou: ['où'], la: ['là'], ca: ['ça'], ma: ['m\u2019a'] };

// Near-spellings of a whole phrase, cheapest repair first.
async function mends(phrase) {
  const tokens = phrase.split(' ');
  if (tokens.length < 2 || tokens.length > 4) return [];

  // One alternative per word, not two: a second guess for one word pushes the
  // combination that fixes both out of reach.
  const perToken = await Promise.all(tokens.map(async (t) => {
    const near = t.length < 3 ? (SHORT_ACCENTS[t] || []) : await settle(suggest(t, 1), []);
    return [[t, 0], ...near.map((w) => [w, repairCost(t, w)])];
  }));

  let combos = [[[], 0]];
  for (const options of perToken) {
    combos = combos
      .flatMap(([words, cost]) => options.map(([w, c]) => [[...words, w], cost + c]))
      .sort((a, b) => a[1] - b[1])
      .slice(0, 12);
  }

  // Some of these are written with a hyphen — "peut-être", "c'est-à-dire" —
  // so each spelling is tried both ways, cheapest repair first.
  const variants = [];
  for (const [words] of combos) {
    for (const joined of [words.join(' '), words.join('-')]) {
      if (joined !== phrase && !variants.includes(joined)) variants.push(joined);
    }
  }
  variants.length = Math.min(variants.length, MENDS);
  return variants;
}

async function entryFor(word, allowSuggestions) {
  const seen = await cached(word);
  if (seen) return seen;

  const lemmas = await lemmaOf(word);
  const headword = word;
  const verb = lemmas?.[0] || null;

  // Everything the entry can need from the network is asked for at once: each
  // Wiktionary carries the word and its infinitive in a single request, and the
  // two hosts answer in parallel. Deciding first and fetching after cost three
  // round trips in series for no better answer.
  const titles = verb && verb !== word ? [word, verb] : [word];
  // The sentences are asked for now but not waited for: Tatoeba takes about
  // three times as long as Wiktionary, and the definitions, pronunciation and
  // conjugation are the whole card as far as the eye is concerned. The card
  // asks for the sentences itself and drops them in when they land — on the
  // very request started here, not a second one.
  const sentences = settle(sentencesFor(word, verb), EMPTY_EX);
  const [frPages, enPages, conj] = await Promise.all([
    settle(frenchOf(titles), new Map()),
    settle(sensesOf(titles), new Map()),
    verb ? settle(tableOf(verb), null) : null,
  ]);
  const NO_FR = { ipa: null, audio: null, entries: [], examples: [] };
  const NO_EN = { entries: [], ipa: null };
  const p = frPages.get(word) || NO_FR;
  const own = enPages.get(word) || NO_EN;

  // `pomme` is a noun that happens to also be a form of `pommer`: a word with
  // a life of its own is not announced, or padded out, as a verb form.
  let sense = NO_EN;
  let standsAlone = p.entries.some((e) => NON_VERB_FR.has(e.pos));

  // If the French page said nothing, the English one decides whether the word
  // is anything more than a verb form.
  if (!standsAlone && !p.entries.length && verb && verb !== word) {
    sense = own;
    standsAlone = own.entries.some((e) => NON_VERB_EN.test(e.pos));
  }

  const inflection = Boolean(verb && verb !== word && !standsAlone);

  // Step two: the English page. For an inflected form its own page only says
  // "imperfect of manger", so the infinitive's two pages are fetched instead.
  let allFrench = p.entries;
  if (inflection) {
    const lemmaEn = enPages.get(verb) || NO_EN;
    const lemmaFr = frPages.get(verb) || NO_FR;
    sense = { entries: lemmaEn.entries.map((e) => ({ ...e, pos: `${e.pos} — ${verb}` })), ipa: lemmaEn.ipa };
    allFrench = [...p.entries, ...lemmaFr.entries.map((e) => ({ ...e, pos: `${e.pos} — ${verb}` }))];
  } else if (!sense.entries.length) {
    sense = own;
  }

  // A word that is only the feminine or plural of another: show that one.
  // `allée` points at `allé`, which is itself a participle: that is a verb,
  // not a separate word, so the conjugation stays and the pointer is ignored.
  const pointer = formOf([...p.entries, ...sense.entries], word);
  const pointsAtVerbForm = pointer ? Boolean(await lemmaOf(pointer.base)) : false;
  let baseLabel = null;
  let baseWord = null;
  let basePage = null;
  if (pointer && !pointsAtVerbForm) {
    baseWord = pointer.base;
    baseLabel = pointer.label;
    const [baseFr, baseEn] = await Promise.all([
      settle(french(pointer.base), NO_FR),
      settle(senses(pointer.base), NO_EN),
    ]);
    basePage = baseFr;
    const tag = (e) => ({ ...e, pos: `${e.pos} — ${pointer.base}` });
    allFrench = [...baseFr.entries.map(tag), ...allFrench];
    sense = { ...sense, entries: [...baseEn.entries.map(tag), ...sense.entries] };
  }

  let allSenses = sense.entries;


  // Grammar-only lines never earn their space: the note above and the
  // conjugation table below already say it, and say it better.
  allSenses = withoutGrammar(allSenses);
  allFrench = withoutGrammar(allFrench);

  // Gender belongs to the French word, so the English side is told about it
  // too rather than leaving the reader to switch tabs for it.
  const gender = allFrench.find((e) => e.gender)?.gender || null;

  const found = Boolean(allSenses.length || allFrench.length || conj);

  // Nothing was found, so the card has no shape yet: whether it shows
  // sentences and a star or a list of guesses depends on what Tatoeba says.
  // The French page illustrates its own senses, so those sentences are on the
  // card the instant it opens — no request of their own. Tatoeba's arrive
  // afterwards and are added to them.
  const onPage = pageExamples([p, frPages.get(verb), basePage], word);
  const exs = found
    ? { items: onPage, more: false, total: onPage.length, page: 1, word, pending: true }
    : await sentences;
  const suggestions = found || !allowSuggestions ? [] : await settle(suggest(word), []);

  const result = {
    headword,
    found,
    suggestions,
    lemmas: baseWord ? [baseWord] : (lemmas || []),
    isInflection: inflection || Boolean(baseWord),
    formLabel: baseLabel || 'forme de',
    ipa: p.ipa || sense.ipa,
    audio: audioUrl(p.audio),
    senses: allSenses,
    frenchSenses: allFrench,
    gender,
    // A table is worth keeping for a participle like `recommandé`, which is
    // also an adjective and a noun. It is only noise when the word is simply
    // the feminine or plural of another word, as `claire` is of `clair`.
    conjugation: baseWord ? null : conj,
    examples: exs,
  };

  // Only successful entries are worth remembering: a miss may be retried later
  // as the last candidate, when it should also carry spelling suggestions.
  if (found) remember(word, result);
  return result;
}
