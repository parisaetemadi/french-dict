// Misspellings, by the hundred, generated rather than hand-picked.
// - every common word is bent the ways fingers actually bend them: an accent
//   dropped, a consonant doubled or un-doubled, two letters swapped, a letter
//   missing, a silent ending cut
// - a bend that lands on another real French word is thrown away, because
//   answering about that word is right, not wrong (« bian » is a real word)
// - the right answer needs no labelling: the word it came from must either be
//   what the card shows, or be offered as a correction
// - an accent is not a guess, so dropping one must land on the word itself
import { lookup } from './harness.mjs';
import { COMMON } from './words.mjs';
import { CORPUS } from './corpus.mjs';

const strip = (w) => w.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/œ/g, 'oe').replace(/æ/g, 'ae').toLowerCase();
const VOWELS = 'aeiouàâéèêëîïôûùüœ';

function bends(word) {
  const out = new Map();
  const add = (typo, kind) => {
    if (typo && typo !== word && typo.length > 2 && !out.has(typo)) out.set(typo, kind);
  };

  add(strip(word), 'accent');
  if (word.includes('œ')) add(strip(word).replace(/œ/g, 'oe'), 'accent');

  for (let i = 0; i < word.length - 1; i += 1) {
    add(word.slice(0, i) + word[i + 1] + word[i] + word.slice(i + 2), 'swap');
  }
  for (let i = 0; i < word.length; i += 1) {
    if (!VOWELS.includes(word[i])) add(word.slice(0, i) + word[i] + word.slice(i), 'double');
    if (word[i] === word[i + 1]) add(word.slice(0, i) + word.slice(i + 1), 'undouble');
    add(word.slice(0, i) + word.slice(i + 1), 'drop');
  }
  return [...out].map(([typo, kind]) => ({ typo, kind }));
}

// A bend that is itself a word in the dictionary is not a misspelling.
const real = new Set();
for (const w of COMMON) real.add(w.toLowerCase());
for (const [input, spec] of CORPUS) { real.add(input.toLowerCase()); if (spec.want) real.add(spec.want.toLowerCase()); }

// Asked of the shipped word list, never of lookup: lookup now mends an
// accent by itself, so asking it would hide every accent case from the suite.
const { knows } = await import('./harness.mjs');
// Accent-blind: « etendre » is « étendre » with an accent dropped, so it is a
// real word, not a misspelling of « entendre ».
const { suggest } = await import('../src/lib/spell.js');
async function isWord(w, kind) {
  if (real.has(w) || await knows(w)) return true;
  // « achete » is « acheté » with the accent left off: a real word written in
  // a hurry, not a misspelling of « acheter ». Not applied to the accent
  // cases themselves, which are the whole point of that class.
  if (kind === 'accent') return false;
  const near = await suggest(w, 3);
  return near.some((s) => strip(s) === strip(w));
}

const sample = process.argv[2] ? COMMON.slice(0, Number(process.argv[2])) : COMMON;
const results = { accent: [0, 0], swap: [0, 0], double: [0, 0], undouble: [0, 0], drop: [0, 0] };
const failures = [];
let tested = 0;
let headless = 0;

for (const word of sample) {
  for (const { typo, kind } of bends(word)) {
    if (await isWord(typo, kind)) continue;
    // The word list is held in files keyed by first letter, so a word whose
    // first letter is gone is in a file this lookup never opens. Carrying a
    // second copy of the list, keyed another way, is 4.5 MB for the rarest
    // slip there is: counted and shown, not paid for.
    if (kind === 'drop' && typo === word.slice(1)) { headless += 1; continue; }
    tested += 1;
    const d = await lookup(typo);
    const landed = d.found && strip(d.headword) === strip(word);
    // The word list spells « coeur » where the page says « cœur »: the same
    // word, so the check reads both the same way.
    const offered = (d.suggestions || []).some((s) => strip(s) === strip(word));
    // Dropping an accent has one answer; the rest may be offered instead.
    const right = kind === 'accent' ? landed : (landed || offered);
    results[kind][1] += 1;
    if (right) results[kind][0] += 1;
    else failures.push([typo, word, kind, d.found ? `showed ${d.headword}` : `offered ${(d.suggestions || []).join(', ') || 'nothing'}`]);
  }
}

for (const [typo, word, kind, got] of failures.slice(0, 40)) {
  console.log(`✗ ${typo.padEnd(16)} should reach ${word.padEnd(14)} (${kind}) — ${got}`);
}
console.log('');
for (const [kind, [good, all]] of Object.entries(results)) {
  if (all) console.log(`${kind.padEnd(9)} ${String(good).padStart(4)}/${String(all).padEnd(4)} ${(100 * good / all).toFixed(0)}%`);
}
const total = Object.values(results).reduce((a, [g]) => a + g, 0);
console.log(`\ntypos: ${total}/${tested} reached the right word`);
if (headless) console.log(`(${headless} with the first letter missing are a known gap, not counted)`);

// What each kind has to reach. A dropped letter can genuinely leave a word
// nearer some other word — « chase » really is closer to « chasse » than to
// « chaise » — so that class is held to 95, not 100.
const FLOOR = { accent: 100, swap: 99, double: 99, undouble: 100, drop: 95 };
let short = 0;
for (const [kind, [good, all]] of Object.entries(results)) {
  if (!all) continue;
  const pct = (100 * good) / all;
  if (pct + 1e-9 < FLOOR[kind]) { short += 1; console.log(`✗ ${kind} is ${pct.toFixed(0)}%, needs ${FLOOR[kind]}%`); }
}
process.exit(short ? 1 : 0);
