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

const NON_VERB = /^(Noun|Adjective|Adverb|Pronoun|Preposition|Conjunction|Interjection|Determiner|Numeral|Article|Proper noun)/;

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

  const [sense, p, ex, conj] = await Promise.all([
    settle(senses(word), { entries: [], ipa: null }),
    settle(french(word), { ipa: null, audio: null, entries: [] }),
    settle(examples(word, 1), { items: [], more: false, total: 0 }),
    verb ? settle(tableOf(verb), null) : null,
  ]);

  // An inflected form's own page only says "imperfect of manger", so the
  // infinitive's senses are appended under their own heading.
  let allSenses = sense.entries;
  let allFrench = p.entries;
  if (verb && verb !== word) {
    const [lemmaEn, lemmaFr] = await Promise.all([
      settle(senses(verb), { entries: [] }),
      settle(french(verb), { entries: [] }),
    ]);
    allSenses = [...sense.entries, ...lemmaEn.entries.map((e) => ({ ...e, pos: `${e.pos} — ${verb}` }))];
    allFrench = [...p.entries, ...lemmaFr.entries.map((e) => ({ ...e, pos: `${e.pos} — ${verb}` }))];
  }

  // `pomme` is a noun that happens to also be a form of `pommer`: don't
  // announce it as a verb form when the word has a life of its own.
  const standsAlone = sense.entries.some((e) => NON_VERB.test(e.pos));

  if (verb && verb !== word) {
    allSenses = withoutGrammar(allSenses);
    allFrench = withoutGrammar(allFrench);
  }

  const found = Boolean(allSenses.length || allFrench.length || conj);
  const suggestions = found || !allowSuggestions ? [] : await settle(suggest(word), []);

  const result = {
    headword,
    found,
    suggestions,
    lemmas: lemmas || [],
    isInflection: Boolean(verb && verb !== word && !standsAlone),
    ipa: p.ipa || sense.ipa,
    audio: audioUrl(p.audio),
    senses: allSenses,
    frenchSenses: allFrench,
    conjugation: conj,
    examples: ex,
  };

  // Only successful entries are worth remembering: a miss may be retried later
  // as the last candidate, when it should also carry spelling suggestions.
  if (found) {
    if (recent.size >= REMEMBER) recent.delete(recent.keys().next().value);
    recent.set(word, result);
  }
  return result;
}
