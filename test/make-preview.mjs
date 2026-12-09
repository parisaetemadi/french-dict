// Writes test/preview.data.js from the fixtures, so the card can be rendered
// and screenshotted without the network or Chrome's extension APIs.
import { writeFileSync } from 'node:fs';
import { lookup } from './harness.mjs';

const word = process.argv[2] || 'apprendre';
const data = await lookup(word);
writeFileSync(new URL('preview.data.js', import.meta.url),
  `window.PREVIEW = ${JSON.stringify(data, null, 1)};\n`);
console.log(word, '→ senses', data.senses.length, '| fr', data.frenchSenses.length,
  '| tenses', data.conjugation?.groups.length ?? 0, '| examples', data.examples.items.length);
