// "Vouliez-vous dire…" — offline near-match for a word we found nothing for.
// - candidates come from the shipped word list (verb infinitives + nouns) and
//   from the inflected-form index, so misspelt conjugations are caught too
// - a missing or wrong accent counts as half a mistake: écrire/ecrire should be
//   the first suggestion, not a distant one
// - bounded work: only one letter-shard is scanned, and only words of a
//   similar length, so this stays well under a frame even on the biggest shard
const cache = new Map();

const strip = (w) => w.normalize('NFD').replace(/[̀-ͯ]/g, '');
const shardKey = (w) => {
  const c = strip(w).toLowerCase()[0] || '_';
  return /[a-z]/.test(c) ? c : '_';
};

async function load(dir, word) {
  const key = `${dir}/${shardKey(word)}`;
  if (!cache.has(key)) {
    cache.set(key, fetch(chrome.runtime.getURL(`data/${key}.json`))
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null));
  }
  return cache.get(key);
}

// Damerau-Levenshtein (optimal string alignment): swapping two letters counts
// as one mistake, which is what "chein" for "chien" actually is. Abandoned as
// soon as the distance cannot come in under `max`.
function distance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let twoBack = null;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      row[j] = Math.min(row[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        row[j] = Math.min(row[j], twoBack[j - 2] + 1);
      }
      if (row[j] < best) best = row[j];
    }
    if (best > max) return max + 1;
    twoBack = prev;
    prev = row;
  }
  return prev[b.length];
}

// The French double-consonant trap: pome/pomme, apeler/appeler, gratuitt.
// A single doubling or un-doubling is a likelier slip than any other edit.
function doubleVariants(w) {
  const out = new Set();
  for (let i = 0; i < w.length; i += 1) {
    out.add(w.slice(0, i) + w[i] + w.slice(i));
    if (w[i] === w[i + 1]) out.add(w.slice(0, i) + w.slice(i + 1));
  }
  return out;
}

const score = (word, candidate, doubles) => {
  const d = distance(word, candidate, 2);
  if (d === 0) return 0;
  // same letters, different accents: a near-miss rather than a typo
  if (strip(word) === strip(candidate)) return 0.4;
  if (doubles.has(candidate)) return 0.6;
  return d;
};

// How wrong a suggestion is as a replacement for what was typed. An accent is
// the cheapest repair there is: "sur" for "sûr" is barely a mistake, while
// "bien" for "bian" is a real one.
export const repairCost = (word, candidate) =>
  (strip(word.toLowerCase()) === strip(candidate.toLowerCase()) ? 0.5 : 1);

export async function suggest(word, limit = 3) {
  const w = word.toLowerCase();
  if (w.length < 3) return [];

  const [words, forms] = await Promise.all([load('words', w), load('forms', w)]);
  const pool = [
    ...(Array.isArray(words) ? words : []),
    ...(forms ? Object.keys(forms) : []),
  ];

  const doubles = doubleVariants(w);
  const seen = new Set();
  const hits = [];
  for (const c of pool) {
    if (c === w || seen.has(c)) continue;
    if (Math.abs(c.length - w.length) > 2) continue;
    const s = score(w, c, doubles);
    if (s <= 2) { hits.push([s, c]); seen.add(c); }
  }

  // Among equally-distant candidates, the one that agrees with what was typed
  // for longest is almost always the word meant.
  const shared = (c) => {
    let i = 0;
    while (i < c.length && i < w.length && strip(c[i]) === strip(w[i])) i += 1;
    return i;
  };

  return hits
    .sort((a, b) => a[0] - b[0]
      || shared(b[1]) - shared(a[1])
      || Math.abs(a[1].length - w.length) - Math.abs(b[1].length - w.length)
      || a[1].localeCompare(b[1]))
    .slice(0, limit)
    .map(([, c]) => c);
}

// Is this French or English? Decided against the shipped word list rather
// than by guessing from accents: a sentence may have none, and the answer
// settles which way round to translate.
export async function frenchness(text) {
  const tokens = (text.toLowerCase().match(/[\p{L}'’]+/gu) || [])
    .map((t) => t.replace(/[’]/g, "'"))
    .filter((t) => t.length >= 2);
  if (!tokens.length) return 1;

  let known = 0;
  for (const raw of tokens) {
    const t = raw.replace(/^[a-z]'/, '');
    const [words, forms] = await Promise.all([load('words', t), load('forms', t)]);
    if ((Array.isArray(words) && words.includes(t)) || (forms && forms[t])) known += 1;
  }
  return known / tokens.length;
}
