// Builds the offline conjugation data shipped with the extension.
// - reads the LEFFF conjugation table from french-verbs-lefff (Apache-2.0)
// - writes src/data/verbs/<letter>.json : lemma -> tense -> forms
// - writes src/data/forms/<letter>.json : inflected form -> [lemmas]
// - sharded by first letter so a lookup parses ~200KB, not 10MB
// Run: npm i && npm run build:data
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';

const lefff = createRequire(import.meta.url)('french-verbs-lefff/dist/conjugations.json');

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

for (const [dir, data] of [['verbs', verbs], ['forms', forms]]) {
  rmSync(`src/data/${dir}`, { recursive: true, force: true });
  mkdirSync(`src/data/${dir}`, { recursive: true });
  for (const [letter, obj] of Object.entries(data)) {
    writeFileSync(`src/data/${dir}/${letter}.json`, JSON.stringify(obj));
  }
  console.log(dir, Object.keys(data).length, 'shards,', Object.values(data).reduce((n, o) => n + Object.keys(o).length, 0), 'keys');
}
