// Builds one dictionary entry: lemma from the offline data, senses, pronunciation
// and examples from the three sources, merged into what the card renders.
// - an inflected form also gets the infinitive's senses, under their own heading
// - a word that is also a noun or adjective is not announced as a verb form
// - a selection of several words is tried whole first (pomme de terre), then
//   without its leading article, then word by word
// - results are remembered for the life of the worker; the same word is often
//   looked up again on another page
import { lemmaOf, tableOf } from './conjugation.js';
import { senses, french, examples, audioUrl } from './sources.js';
import { suggest } from './spell.js';

const settle = (p, fallback) => p.catch(() => fallback);

// Looking a word up twice in a session is common (same word, different page).
const recent = new Map();
const REMEMBER = 60;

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

export async function lookup(raw) {
  const tries = candidates(raw);
  if (!tries.length) return { error: 'empty' };

  for (const [i, candidate] of tries.entries()) {
    const hit = await entryFor(candidate, i === tries.length - 1);
    if (hit.found || i === tries.length - 1) {
      return tries[0] === candidate ? hit : { ...hit, asked: tries[0] };
    }
  }
  return { error: 'empty' };
}

async function entryFor(word, allowSuggestions) {
  if (recent.has(word)) return recent.get(word);

  const lemmas = await lemmaOf(word);
  const headword = word;
  const verb = lemmas?.[0] || null;

  // Step one: the French page (definitions + pronunciation), the sentences and
  // the offline conjugation. Wiktionary pages are queued, so asking for fewer
  // of them is what keeps a lookup quick and off the rate limiter.
  const [p, ex, conj] = await Promise.all([
    settle(french(word), { ipa: null, audio: null, entries: [] }),
    settle(examples(word, 1), { items: [], more: false, total: 0 }),
    verb ? settle(tableOf(verb), null) : null,
  ]);

  // `pomme` is a noun that happens to also be a form of `pommer`: a word with
  // a life of its own is not announced, or padded out, as a verb form.
  let sense = { entries: [], ipa: null };
  let standsAlone = p.entries.some((e) => NON_VERB_FR.has(e.pos));

  // If the French page could not be fetched, ask the English one before
  // assuming the word is nothing but a verb form.
  if (!standsAlone && !p.entries.length && verb && verb !== word) {
    sense = await settle(senses(word), { entries: [], ipa: null });
    standsAlone = sense.entries.some((e) => NON_VERB_EN.test(e.pos));
  }

  const inflection = Boolean(verb && verb !== word && !standsAlone);

  // Step two: the English page. For an inflected form its own page only says
  // "imperfect of manger", so the infinitive's two pages are fetched instead.
  let allFrench = p.entries;
  if (inflection) {
    const [lemmaEn, lemmaFr] = await Promise.all([
      settle(senses(verb), { entries: [], ipa: null }),
      settle(french(verb), { entries: [] }),
    ]);
    sense = { entries: lemmaEn.entries.map((e) => ({ ...e, pos: `${e.pos} — ${verb}` })), ipa: lemmaEn.ipa };
    allFrench = [...p.entries, ...lemmaFr.entries.map((e) => ({ ...e, pos: `${e.pos} — ${verb}` }))];
  } else if (!sense.entries.length) {
    sense = await settle(senses(word), { entries: [], ipa: null });
  }

  // A word that is only the feminine or plural of another: show that one.
  // `allée` points at `allé`, which is itself a participle: that is a verb,
  // not a separate word, so the conjugation stays and the pointer is ignored.
  const pointer = formOf([...p.entries, ...sense.entries], word);
  const pointsAtVerbForm = pointer ? Boolean(await lemmaOf(pointer.base)) : false;
  let baseLabel = null;
  let baseWord = null;
  if (pointer && !pointsAtVerbForm) {
    baseWord = pointer.base;
    baseLabel = pointer.label;
    const [baseFr, baseEn] = await Promise.all([
      settle(french(pointer.base), { entries: [] }),
      settle(senses(pointer.base), { entries: [], ipa: null }),
    ]);
    const tag = (e) => ({ ...e, pos: `${e.pos} — ${pointer.base}` });
    allFrench = [...baseFr.entries.map(tag), ...allFrench];
    sense = { ...sense, entries: [...baseEn.entries.map(tag), ...sense.entries] };
  }

  let allSenses = sense.entries;

  // Tatoeba stems its search, but a rare form can still return nothing worth
  // showing; the infinitive always has sentences.
  let exs = { ...ex, word };
  if (!exs.items.length && verb && verb !== word) {
    const fromLemma = await settle(examples(verb, 1), null);
    if (fromLemma?.items.length) exs = { ...fromLemma, word: verb };
  }

  // Grammar-only lines never earn their space: the note above and the
  // conjugation table below already say it, and say it better.
  allSenses = withoutGrammar(allSenses);
  allFrench = withoutGrammar(allFrench);

  const found = Boolean(allSenses.length || allFrench.length || conj);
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
    // A table is worth keeping for a participle like `recommandé`, which is
    // also an adjective and a noun. It is only noise when the word is simply
    // the feminine or plural of another word, as `claire` is of `clair`.
    conjugation: baseWord ? null : conj,
    examples: exs,
  };

  // Only successful entries are worth remembering: a miss may be retried later
  // as the last candidate, when it should also carry spelling suggestions.
  if (found) {
    if (recent.size >= REMEMBER) recent.delete(recent.keys().next().value);
    recent.set(word, result);
  }
  return result;
}
