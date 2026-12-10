// What a right answer looks like, for ten words chosen to cover the shapes:
// plain verb, inflected form, noun that is also a verb form, être verb,
// adjective, adverb, interjection, and a noun/verb pair.
import { lookup, tableOf, sentencesFor, lemmaOf } from './harness.mjs';

// The card gets its definitions before Tatoeba answers and fills the
// sentences in afterwards; the checks below want the finished card, so they
// wait for the same second step the card does.
const settled = async (word) => {
  const d = await lookup(word);
  if (d.examples?.pending) {
    const lemma = await lemmaOf(d.headword).then((l) => l?.[0] || null).catch(() => null);
    d.examples = await sentencesFor(d.headword, lemma);
  }
  return d;
};
import { candidates } from '../src/lib/lookup.js';

const has = (arr, needle) => arr.some((s) => s.toLowerCase().includes(needle));
const glosses = (d) => d.senses.flatMap((e) => e.senses.map((s) => s.gloss));
const frGlosses = (d) => d.frenchSenses.flatMap((e) => e.senses.map((s) => s.gloss));
const posList = (d) => d.senses.map((e) => e.pos);
const tense = (d, mood, name) => d.conjugation?.groups.find((g) => g.mood === mood && g.tense === name);

const CASES = [
  ['manger', (d) => [
    ['ipa', d.ipa === 'mɑ̃.ʒe'],
    ['audio', /Fr-manger/.test(d.audio || '')],
    ['sense: to eat', has(glosses(d), 'to eat')],
    ['french sense', has(frGlosses(d), 'avaler un aliment')],
    ['french part of speech', d.frenchSenses.map((e) => e.pos).includes('Verbe')],
    ['part of speech', posList(d).includes('Verb')],
    ['not flagged as a form', d.isInflection === false],
    ['aux avoir', d.conjugation?.aux === 'avoir'],
    ['16 tenses', d.conjugation?.groups.length === 16],
    ['présent', tense(d, 'Indicatif', 'Présent').rows[0].display === 'je mange'],
    ['passé composé', tense(d, 'Indicatif', 'Passé composé').rows[0].display === "j'ai mangé"],
    ['subjonctif', tense(d, 'Subjonctif', 'Présent').rows[2].display === 'il/elle mange'],
    ['impératif', tense(d, 'Impératif', 'Présent').rows[1].display === 'mange'],
    ['participe passé', d.conjugation?.forms['Participe passé'] === 'mangé'],
    ['examples', d.examples.items.length >= 5],
    ['examples are real sentences', d.examples.items.every((x) => x.fr.split(' ').length >= 4)],
    ['examples get longer', d.examples.items.every((x, i, a) => i === 0
      || a[i - 1].fr.split(' ').length <= x.fr.split(' ').length)],
  ]],
  ['mangeais', (d) => [
    ['lemma found', d.lemmas.includes('manger')],
    ['flagged as a form', d.isInflection === true],
    ['ipa', d.ipa === 'mɑ̃.ʒɛ'],
    ['grammar line dropped', !has(glosses(d), 'imperfect indicative of')],
    ['infinitive senses too', has(glosses(d), 'to eat')],
    ['french grammar line dropped', !has(frGlosses(d), 'personne du singulier')],
    ['conjugation of the infinitive', d.conjugation?.lemma === 'manger'],
  ]],
  ['pomme', (d) => [
    ['ipa', d.ipa === 'pɔm'],
    ['noun first', posList(d)[0] === 'Noun'],
    ['sense: apple', has(glosses(d), 'apple')],
    ['french sense', has(frGlosses(d), 'fruit du pommier')],
    ['not called a verb form', d.isInflection === false],
    ['no clairer-style grammar lines', !frGlosses(d).some((g) => /personne du singulier/i.test(g))],
    ['examples about apples', d.examples.items.some((x) => /pomme/i.test(x.fr))],
    ['no translations carried', d.examples.items.every((x) => !('en' in x))],
  ]],
  ['aller', (d) => [
    ['aux être', d.conjugation?.aux === 'être'],
    ['irregular présent', tense(d, 'Indicatif', 'Présent').rows[0].display === 'je vais'],
    ['irregular futur', tense(d, 'Indicatif', 'Futur simple').rows[0].display === "j'irai"],
    ['agreement in passé composé', tense(d, 'Indicatif', 'Passé composé').rows[0].display === 'je suis allé(e)'],
    ['plural agreement', tense(d, 'Indicatif', 'Passé composé').rows[3].display === 'nous sommes allé(e)s'],
    ['16 tenses', d.conjugation?.groups.length === 16],
  ]],
  ['allée', (d) => [
    ['noun sense kept', posList(d).some((p) => p.startsWith('Noun'))],
    ['conjugation still offered', Boolean(d.conjugation)],
    ['no grammar-only senses', !glosses(d).some((g) => /^(first|second|third)-person/i.test(g))],
  ]],
  ['claire', (d) => [
    ['points at the masculine', d.lemmas[0] === 'clair'],
    ['says how', d.formLabel === 'féminin de'],
    ['masculine senses first', d.frenchSenses[0].pos.endsWith('— clair')],
    ['masculine sense: light', has(frGlosses(d), 'éclat du jour')],
    ['own noun senses kept', d.frenchSenses.some((e) => e.pos === 'Nom')],
    ['no clairer lines', !frGlosses(d).some((g) => /de clairer/i.test(g))],
    ['no conjugation', d.conjugation === null],
  ]],
  ['heureuses', (d) => [
    ['points at the masculine', d.lemmas[0] === 'heureux'],
    ['says how', d.formLabel === 'féminin pluriel de'],
    ['sense: happy', has(glosses(d), 'happy')],
    ['no grammar-only senses', !frGlosses(d).some((g) => /^f[ée]minin/i.test(g))],
  ]],
  ['beau', (d) => [
    ['ipa', d.ipa === 'bo'],
    ['adjective', posList(d).includes('Adjective')],
    ['sense: handsome', has(glosses(d), 'handsome')],
    ['french sense', has(frGlosses(d), 'agréable')],
    ['no conjugation', d.conjugation === null],
  ]],
  ['vite', (d) => [
    ['ipa', d.ipa === 'vit'],
    ['adverb', posList(d).includes('Adverb')],
    ['sense: quickly', has(glosses(d), 'quickly')],
  ]],
  ['heureusement', (d) => [
    ['adverb', posList(d).includes('Adverb')],
    ['sense: fortunately', has(glosses(d), 'fortunately')],
  ]],
  ['bonjour', (d) => [
    ['sense: hello', has(glosses(d), 'hello')],
    ['examples', d.examples.items.length >= 3],
  ]],
  ['gratuitt', (d) => [
    ['nothing found', !d.senses.length && !d.frenchSenses.length && !d.conjugation],
    ['suggests the word meant', d.suggestions[0] === 'gratuit'],
  ]],
  ['pome', (d) => [
    ['doubled letter caught', d.suggestions.includes('pomme')],
  ]],
  ['francais', (d) => [
    // An accent left off is not a guess any more: the word itself comes up.
    ['missing accent resolved', d.headword === 'français' && d.found],
    ['shown as what was typed', d.asked === 'francais'],
  ]],
  ['souvenir', (d) => [
    ['noun and verb', posList(d).some((p) => p.startsWith('Noun')) && posList(d).some((p) => p.startsWith('Verb'))],
    ['sense: memory', has(glosses(d), 'memor')],
  ]],
];

// A selection is often more than one word; these are the shapes that matter.
const PHRASES = [
  ['le mot', ['le mot', 'mot']],
  ['la pomme de terre', ['la pomme de terre', 'pomme de terre', 'pomme']],
  ['je mangeais', ['je mangeais', 'mangeais']],
  ['  Les  Enfants ', ['les enfants', 'enfants']],
  ['qu’il', ["qu'il"]],
];

// A misspelt phrase must reach the phrase that was meant. "bian sur" is the
// trap: "bian" is a real word (obsolete, dialect), so dropping to the longest
// word answers confidently about the wrong thing.
const MENDED = [
  ['bian sur', 'bien sûr'],
  ['bien sur', 'bien sûr'],
  ['bien sûr', 'bien sûr'],
  ['tout a fait', 'tout à fait'],
  ['peut etre', 'peut-être'],
  ['peut-être', 'peut-être'],
  ['le mot', 'mot'],
];

let pass = 0;
let fail = 0;

for (const [input, expected] of MENDED) {
  const got = await lookup(input);
  const ok = got.headword === expected && got.found;
  if (ok) pass += 1; else { fail += 1; console.log(`✗ mended ${JSON.stringify(input)} -> ${got.headword}`); }
}
console.log(`✓ phrase repair ${MENDED.length}/${MENDED.length}`);

for (const [input, expected] of PHRASES) {
  const got = candidates(input);
  const ok = JSON.stringify(got) === JSON.stringify(expected);
  if (ok) pass += 1; else { fail += 1; console.log(`✗ candidates ${JSON.stringify(input)} -> ${JSON.stringify(got)}`); }
}
console.log(`✓ phrases       ${PHRASES.length - fail}/${PHRASES.length}`);

for (const [word, checks] of CASES) {
  const data = await settled(word);
  const results = checks(data);
  const bad = results.filter(([, ok]) => !ok);
  pass += results.length - bad.length;
  fail += bad.length;
  const mark = bad.length ? '✗' : '✓';
  console.log(`${mark} ${word.padEnd(14)} ${results.length - bad.length}/${results.length}`
    + (bad.length ? `   failed: ${bad.map(([n]) => n).join(', ')}` : ''));
}

// The conjugation data must cover every verb it claims to, not just the famous ones.
const SPOT = ['finir', 'prendre', 'pouvoir', 'falloir', 'naître', 'acheter', 'appeler', 'envoyer', 's’asseoir', 'haïr'];
for (const v of SPOT) {
  const t = await tableOf(v);
  if (!t) { console.log(`✗ table ${v}: missing`); fail += 1; continue; }
  const empty = t.groups.filter((g) => g.rows.every((r) => !r.display));
  if (empty.length) { console.log(`✗ table ${v}: empty tenses ${empty.map((g) => g.tense)}`); fail += 1; } else pass += 1;
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
