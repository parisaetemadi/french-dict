// Measures the whole corpus in one run: every input, what came back, and
// whether it is the right answer. One hand-picked word proves nothing; this is
// the number that has to stay at 50/50.
import { lookup } from './harness.mjs';
import { CORPUS } from './corpus.mjs';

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
  // Sentences must be on the card the moment it opens, taken from the page
  // that was fetched for the definitions — not after a second request.
  if (spec.want && !d.examples?.items?.length) reasons.push('no sentences without a second request');

  if (reasons.length) bad.push([input, reasons.join('; ')]);
  else pass += 1;
}

for (const [input, why] of bad) console.log(`✗ ${input.padEnd(20)} ${why}`);
console.log(`\ncorpus: ${pass}/${CORPUS.length} right`);
process.exit(bad.length ? 1 : 0);
