// Measures the whole corpus in one run: every input, what came back, and
// whether it is the right answer. One hand-picked word proves nothing; this is
// the number that has to stay at 50/50.
import { lookup } from './harness.mjs';
import { CORPUS, SENTENCES } from './corpus.mjs';

const same = (a, b) => String(a).normalize('NFC').replace(/[’ʼ]/g, "'")
  === String(b).normalize('NFC').replace(/[’ʼ]/g, "'");

let pass = 0;
const bad = [];

for (const [input, spec] of CORPUS) {
  const d = await lookup(input);
  const reasons = [];

  if (spec.want) {
    if (!same(d.headword, spec.want)) reasons.push(`got « ${d.headword} »`);
    if (!d.found) reasons.push('nothing found');
    const defined = (d.senses?.length || 0) + (d.frenchSenses?.length || 0) > 0;
    if (!defined && !d.conjugation) reasons.push('no definition');
  }
  if (spec.suggest) {
    if (d.found) reasons.push(`« ${input} » was treated as a real word`);
    if (!(d.suggestions || []).some((s) => same(s, spec.suggest))) {
      reasons.push(`no « ${spec.suggest} » in [${(d.suggestions || []).join(', ')}]`);
    }
  }
  if (spec.conj && !d.conjugation) reasons.push('no conjugation table');
  if (spec.gender && d.gender !== spec.gender) reasons.push(`gender is ${d.gender || 'missing'}`);
  // Sentences must be on the card the moment it opens, taken from the page
  // that was fetched for the definitions — not after a second request.
  if (spec.want && !d.examples?.items?.length) reasons.push('no sentences without a second request');

  if (reasons.length) bad.push([input, reasons.join('; ')]);
  else pass += 1;
}

for (const [text, spec] of SENTENCES) {
  const d = await lookup(text);
  const reasons = [];
  if (d.kind !== 'sentence') reasons.push(`treated as a ${d.kind || 'word'}`);
  if (d.source?.lang !== spec.from) reasons.push(`read as ${d.source?.lang}`);
  if (spec.quota) {
    if (d.found || d.error !== 'quota') reasons.push('quota refusal not reported');
  } else {
    if (!d.found) reasons.push(`no translation (${d.error})`);
    if (d.target?.lang !== spec.to) reasons.push(`translated to ${d.target?.lang}`);
    if (spec.says && !new RegExp(spec.says, 'i').test(d.target?.text || '')) {
      reasons.push(`« ${spec.says} » missing from « ${d.target?.text} »`);
    }
  }
  if (reasons.length) bad.push([text.slice(0, 18), reasons.join('; ')]);
  else pass += 1;
}

const total = CORPUS.length + SENTENCES.length;
for (const [input, why] of bad) console.log(`✗ ${input.padEnd(20)} ${why}`);
console.log(`\ncorpus: ${pass}/${total} right  (${CORPUS.length} words and phrases, ${SENTENCES.length} sentences)`);
process.exit(bad.length ? 1 : 0);
