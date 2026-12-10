// Builds the offline conjugation data shipped with the extension.
// - reads the LEFFF conjugation table from french-verbs-lefff (Apache-2.0)
// - writes src/data/verbs/<letter>.json : lemma -> tense -> forms
// - writes src/data/forms/<letter>.json : inflected form -> [lemmas]
// - writes src/data/words/<letter>.json : ~336k known French words, for
//   "did you mean"; the spell checker also scans the forms shards, so
//   misspelt conjugations are caught as well
// - sharded by first letter so a lookup parses ~200KB, not 10MB
// Run: npm i && npm run build:data
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const lefff = require('french-verbs-lefff/dist/conjugations.json');
const frenchWords = require('an-array-of-french-words');

// The shard a word falls in when its first letter never got typed: keyed on
// the second letter, so « ttendre » is looked for where « attendre » is.
const second = (w) => {
  const c = w.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()[1];
  return /[a-z]/.test(c || '') ? c : null;
};

const shard = (w) => {
  const c = w.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()[0];
  return /[a-z]/.test(c) ? c : '_';
};

const verbs = {};
const forms = {};
for (const [lemma, tenses] of Object.entries(lefff)) {
  (verbs[shard(lemma)] ??= {})[lemma] = tenses;
  for (const [tense, arr] of Object.entries(tenses)) {
    if (tense === 'T') continue; // subjonctif imparfait: never selected in the wild
    for (const f of arr) {
      if (!f || f === 'NA') continue;
      const k = f.toLowerCase();
      const bucket = (forms[shard(k)] ??= {});
      bucket[k] ??= [];
      if (!bucket[k].includes(lemma)) bucket[k].push(lemma);
    }
  }
}

const words = {};
const addWord = (w) => {
  if (!w || w.length < 2 || /[^a-zà-öø-ÿ'’-]/i.test(w)) return;
  (words[shard(w)] ??= new Set()).add(w.toLowerCase());
};
for (const w of frenchWords) addWord(w);
for (const lemma of Object.keys(lefff)) addWord(lemma);

// Only words long enough to still be recognisable with a letter gone, and
// short enough to be something anybody types.
const heads = {};
for (const set of Object.values(words)) {
  for (const w of set) {
    if (w.length < 4 || w.length > 14) continue;
    const k = second(w);
    if (k) (heads[k] ??= new Set()).add(w);
  }
}
rmSync('src/data/heads', { recursive: true, force: true });
mkdirSync('src/data/heads', { recursive: true });
for (const [letter, set] of Object.entries(heads)) {
  writeFileSync(`src/data/heads/${letter}.json`, JSON.stringify([...set].sort()));
}
console.log('heads', Object.keys(heads).length, 'shards,',
  Object.values(heads).reduce((n, s) => n + s.size, 0), 'entries');

rmSync('src/data/words', { recursive: true, force: true });
mkdirSync('src/data/words', { recursive: true });
for (const [letter, set] of Object.entries(words)) {
  writeFileSync(`src/data/words/${letter}.json`, JSON.stringify([...set].sort()));
}
console.log('words', Object.keys(words).length, 'shards,',
  Object.values(words).reduce((n, s) => n + s.size, 0), 'entries');

for (const [dir, data] of [['verbs', verbs], ['forms', forms]]) {
  rmSync(`src/data/${dir}`, { recursive: true, force: true });
  mkdirSync(`src/data/${dir}`, { recursive: true });
  for (const [letter, obj] of Object.entries(data)) {
    writeFileSync(`src/data/${dir}/${letter}.json`, JSON.stringify(obj));
  }
  console.log(dir, Object.keys(data).length, 'shards,', Object.values(data).reduce((n, o) => n + Object.keys(o).length, 0), 'keys');
}
