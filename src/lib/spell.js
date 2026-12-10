// "Vouliez-vous dire…" — offline near-match for a word we found nothing for.
// - candidates come from the shipped word list (verb infinitives + nouns) and
//   from the inflected-form index, so misspelt conjugations are caught too
// - a missing or wrong accent counts as half a mistake: écrire/ecrire should be
//   the first suggestion, not a distant one
// - bounded work: only one letter-shard is scanned, and only words of a
//   similar length, so this stays well under a frame even on the biggest shard
const cache = new Map();

// Accents off, and the ligatures with them: the word list holds « coeur »,
// so « cœur » has to be read as the same word or it matches nothing.
const strip = (w) => w.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/Œ/g, 'OE').replace(/Æ/g, 'AE');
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

// Two letters that changed places, which is one slip of the fingers.
function swapped(a, b) {
  if (a.length !== b.length) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i += 1;
  if (i >= a.length - 1) return false;
  if (a[i] !== b[i + 1] || a[i + 1] !== b[i]) return false;
  return a.slice(i + 2) === b.slice(i + 2);
}

// One letter missing, or one too many: « demandr » for « demander ».
function oneLetterApart(a, b) {
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  if (long.length - short.length !== 1) return false;
  let i = 0;
  while (i < short.length && short[i] === long[i]) i += 1;
  return short.slice(i) === long.slice(i + 1);
}

// Counting edits says « bian » is nearer « bina », a verb form almost nobody
// writes, than « bien », which is everywhere. Nothing in the word list says
// which words are common, so the words that are get named here and carry a
// small discount — enough to win a tie, not enough to beat a better match.
const EVERYDAY = new Set(`
bien être avoir faire dire aller voir savoir pouvoir falloir vouloir venir devoir croire
trouver donner parler aimer passer mettre prendre comprendre attendre rester tenir porter
montrer continuer penser suivre connaître paraître sembler laisser demander rendre
tout tous toute toutes rien chose temps jour année fois homme femme enfant monde vie main
jamais toujours souvent encore aussi alors ainsi depuis pendant avant après sous entre
très bien mal peu beaucoup assez trop plus moins mieux ici maintenant aujourd'hui demain hier
grand petit bon mauvais vrai faux jeune vieux nouveau beau long haut fort seul même autre
ville pays maison école travail eau pain nuit matin soir cœur tête yeux ami amour argent
oui non peut-être pourquoi comment quand où qui que quoi dont lequel
merci bonjour salut pardon déjà bientôt vite loin près dehors dedans
`.trim().split(/\s+/));

// What kind of mistake it was decides the ranking, not the raw edit count:
// a missing accent, a doubled letter, two letters swapped and a dropped
// letter are all "one edit", and they are not equally likely.
// Everything is judged with the accents and ligatures off, so « cœurr » and
// « coeur » are one letter apart, which is what they look like to the person
// who typed it.
const score = (word, candidate, doubles) => {
  const a = strip(word);
  const b = strip(candidate);
  if (a === b) return 0.4;
  const d = distance(a, b, 2);
  if (doubles.has(b)) return 0.6;
  if (swapped(a, b)) return 0.8;
  if (oneLetterApart(a, b)) return 0.9;
  return d;
};

const everyday = (c) => (EVERYDAY.has(c) ? 0.2 : 0);

// How wrong a suggestion is as a replacement for what was typed. An accent is
// the cheapest repair there is: "sur" for "sûr" is barely a mistake, while
// "bien" for "bian" is a real one.
export const repairCost = (word, candidate) =>
  (strip(word.toLowerCase()) === strip(candidate.toLowerCase()) ? 0.5 : 1);

// How much of the word's shape survives in the candidate. Two words one edit
// apart are common; this is what says « souvent » is nearer « suvent » than
// « suent » is, where counting edits calls them equal.
function pairs(w) {
  const out = new Set();
  for (let i = 0; i < w.length - 1; i += 1) out.add(w.slice(i, i + 2));
  return out;
}

const overlap = (a, b) => {
  let n = 0;
  for (const g of a) if (b.has(g)) n += 1;
  return n / Math.max(a.size, 1);
};

export async function suggest(word, limit = 4) {
  const w = word.toLowerCase();
  if (w.length < 3) return [];

  // The shard is chosen by first letter, so a word whose first two letters
  // changed places — « ocmprendre » — is in the shard of its second letter.
  const shards = [w, ...(w.length > 2 && strip(w)[1] !== strip(w)[0] ? [w.slice(1)] : [])];
  const loaded = await Promise.all(shards.flatMap((k) => [load('words', k), load('forms', k)]));
  const pool = [];
  for (const part of loaded) {
    if (Array.isArray(part)) pool.push(...part);
    else if (part) pool.push(...Object.keys(part));
  }

  const doubles = doubleVariants(strip(w));
  const shape = pairs(strip(w));
  const seen = new Set();
  const hits = [];
  const scan = (candidates) => {
    for (const c of candidates) {
      if (c === w || seen.has(c)) continue;
      if (Math.abs(c.length - w.length) > 2) continue;
      const s = score(w, c, doubles) - everyday(c);
      if (s <= 2) { hits.push([s, c]); seen.add(c); }
    }
  };
  scan(pool);

  // A word whose first letter never got typed is in none of the files above:
  // they are keyed by first letter. This one is keyed by the letter after it,
  // so « ttendre » is looked for where « attendre » lives. There is always a
  // near-miss that keeps its own first letter — « tendre » — so this is not
  // something to fall back on; it is read every time, and the shape of the
  // word decides between them.
  const headless = await load('heads', w);
  if (Array.isArray(headless)) scan(headless);

  // Among equally-distant candidates, the one that agrees with what was typed
  // for longest is almost always the word meant.
  const shared = (c) => {
    let i = 0;
    while (i < c.length && i < w.length && strip(c[i]) === strip(w[i])) i += 1;
    return i;
  };

  const near = new Map(hits.map(([, c]) => [c, overlap(shape, pairs(strip(c)))]));

  return hits
    .sort((a, b) => a[0] - b[0]
      || near.get(b[1]) - near.get(a[1])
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

// Is this a word the dictionary already knows? Asked by the typo harness, so
// that a misspelling which happens to be a real word is not counted as one.
export async function knows(word) {
  const w = word.toLowerCase();
  const [words, forms] = await Promise.all([load('words', w), load('forms', w)]);
  return (Array.isArray(words) && words.includes(w)) || Boolean(forms && forms[w]);
}
