// Builds one dictionary entry: lemma from the offline data, senses, pronunciation
// and examples from the three sources, merged into what the card renders.
// - an inflected form also gets the infinitive's senses, under their own heading
// - a word that is also a noun or adjective is not announced as a verb form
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

export async function lookup(raw) {
  const word = raw.trim().toLowerCase().replace(/^[^\p{L}']+|[^\p{L}']+$/gu, '');
  if (!word) return { error: 'empty' };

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

  const found = allSenses.length || allFrench.length || conj;
  const suggestions = found ? [] : await settle(suggest(word), []);

  const result = {
    headword,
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

  if (recent.size >= REMEMBER) recent.delete(recent.keys().next().value);
  recent.set(word, result);
  return result;
}
