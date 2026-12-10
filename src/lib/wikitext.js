// Wikitext → plain text, and the bits of a Wiktionary page we show.
// - frSection(): slices the ==French== block (three-equals headings must not end it)
// - clean(): unwraps the handful of templates that carry meaning, drops the rest
// - inflection codes (`1//2 s impf indc`) are spelled out, since that is what a
//   learner selecting a conjugated form actually sees first
const SKIP_SECTIONS = new Set(['Etymology', 'Pronunciation', 'Anagrams', 'References',
  'Further reading', 'Derived terms', 'Related terms', 'Descendants', 'Conjugation',
  'Alternative forms', 'See also', 'Usage notes', 'Synonyms', 'Antonyms', 'Hyponyms',
  'Hypernyms', 'Coordinate terms', 'Quotations', 'Declension', 'Inflection']);

const PERSON = { 1: 'first-person', 2: 'second-person', 3: 'third-person' };
const NUMBER = { s: 'singular', p: 'plural' };
const MOOD = {
  pres: 'present', impf: 'imperfect', futr: 'future', phis: 'past historic',
  cond: 'conditional', ind: 'indicative', indc: 'indicative', sub: 'subjunctive',
  subj: 'subjunctive', imp: 'imperative', impr: 'imperative', ppr: 'present participle',
  pp: 'past participle', inf: 'infinitive', m: 'masculine', f: 'feminine',
};

function spellInflection(lemma, codes) {
  const parts = codes.split('|').filter(Boolean).flatMap((c) => c.split('//'));
  const words = parts.map((p) => PERSON[p] || NUMBER[p] || MOOD[p] || p);
  return `${words.join(' ')} of ${lemma}`;
}

function labels(raw) {
  const parts = raw.split('|').filter((p) => !p.includes('='));
  const out = [];
  for (let i = 0; i < parts.length; i += 1) {
    if (parts[i] === '_' || parts[i] === 'and' || parts[i] === 'or') {
      if (out.length) out[out.length - 1] += ` ${parts[i] === '_' ? '' : parts[i]} `.replace(/\s+/g, ' ');
    } else if (out.length && /\s$/.test(out[out.length - 1] || '')) {
      out[out.length - 1] += parts[i];
    } else {
      out.push(parts[i]);
    }
  }
  return `(${out.join(', ')})`;
}

export function clean(s) {
  let t = s;
  t = t.replace(/'''?/g, '');
  t = t.replace(/\{\{(?:lb|label|tlb)\|[a-z-]+\|([^{}]*)\}\}/g, (_, g) => labels(g));
  t = t.replace(/\{\{(?:inflection of|infl of)\|[a-z-]+\|([^{}|]*)\|[^{}|]*\|([^{}]*)\}\}/g,
    (_, lemma, codes) => spellInflection(lemma, codes));
  t = t.replace(/\{\{(?:past participle of|present participle of|feminine singular of|feminine plural of|masculine plural of|plural of|feminine of)\|[a-z-]+\|([^{}|]*)[^{}]*\}\}/g,
    (m, lemma) => `${m.slice(2, m.indexOf('|'))} ${lemma}`);
  t = t.replace(/\{\{(?:l|m|link|mention|ll)\|[a-z-]+\|([^{}|]*)[^{}]*\}\}/g, '$1');
  t = t.replace(/\{\{(?:q|qualifier|gloss|gl|i|n-g|non-gloss definition)\|([^{}]*)\}\}/g, '($1)');
  t = t.replace(/\{\{[^{}]*\}\}/g, '');
  t = t.replace(/\[\[[^\]|]*\|([^\]]*)\]\]/g, '$1');
  t = t.replace(/\[\[([^\]]*)\]\]/g, '$1');
  t = t.replace(/<[^>]+>/g, '');
  return t.replace(/\s{2,}/g, ' ').replace(/\(\s*\)/g, '').trim().replace(/^[,;]\s*|[,;]\s*$/g, '');
}

// en.wiktionary heads the section "==French=="; fr.wiktionary uses "== {{langue|fr}} ==".
export function frSection(wikitext, host = 'en') {
  if (!wikitext) return null;
  const re = host === 'fr'
    ? /==\s*\{\{langue\|fr\}\}\s*==(.*?)(?=\n==\s*\{\{langue\||$)/s
    : /==\s*French\s*==(.*?)(?=\n==[^=]|$)/s;
  const m = re.exec(wikitext);
  return m ? m[1] : null;
}

// [{ pos, senses: [{ gloss, examples: [{fr, en}] }] }]
export function entries(frWikitext) {
  const out = [];
  const re = /\n===+ *([A-Za-z][A-Za-z ]*?) *=+\n(.*?)(?=\n===|$)/gs;
  for (const sec of frWikitext.matchAll(re)) {
    const pos = sec[1].trim();
    if (SKIP_SECTIONS.has(pos)) continue;
    const senses = [];
    for (const line of sec[2].split('\n')) {
      if (/^# [^:*#]/.test(line)) {
        const gloss = clean(line.slice(2));
        if (gloss) senses.push({ gloss, examples: [] });
      } else if (/^#[:*]/.test(line) && senses.length) {
        const ux = /\{\{(?:ux|uxi|usex)\|fr\|(.*?)\}\}\s*$/s.exec(line);
        if (ux) {
          const [fr, en] = ux[1].split('|').filter((p) => !/^[a-z]+=/.test(p) || p.startsWith('t='));
          if (fr) senses[senses.length - 1].examples.push({ fr: clean(fr), en: clean((en || '').replace(/^t=/, '')) });
        }
      }
    }
    if (senses.length) out.push({ pos, senses });
  }
  return out;
}

// en.wiktionary writes IPA as {{IPA|fr|/.../}}; used only when fr.wiktionary
// gave nothing, since it sometimes lists a dialect form first.
export function ipaFromEnglish(frWikitextEn) {
  const m = /\{\{IPA\|fr\|([^{}|]+)/.exec(frWikitextEn || '');
  return m ? m[1].replace(/^[/[]|[/\]]$/g, '').trim() || null : null;
}

export function pronunciation(frWikitextFr) {
  const t = frWikitextFr || '';
  const ipa = [...t.matchAll(/\{\{pron\|([^{}|]+)\|fr\}\}/g)].map((m) => m[1].trim()).filter(Boolean);
  const audio = [...t.matchAll(/\{\{écouter\|[^{}]*?audio=([^{}|]+)/g)].map((m) => m[1].trim());
  return { ipa: ipa[0] || null, audio: audio[0] || null };
}

// --- French Wiktionary ------------------------------------------------------
// Its sections are "=== {{S|nom|fr}} ===" and its definitions are "# " lines
// with domain labels like {{fruits|fr}}. Parsed separately from the English
// side because the two wikis share almost no markup conventions.
// French Wiktionary qualifies a part of speech freely — "pronom indéfini",
// "adjectif numéral", "locution-phrase" — so the head word decides the label
// and the qualifier is dropped. An exact list silently lost whole entries:
// « quelque chose » is a "pronom indéfini" and was coming back blank.
const FR_POS_HEADS = [
  ['nom propre', 'Nom propre'], ['nom', 'Nom'], ['verbe', 'Verbe'],
  ['adjectif numéral', 'Numéral'], ['adjectif', 'Adjectif'], ['adverbe', 'Adverbe'],
  ['pronom', 'Pronom'], ['préposition', 'Préposition'], ['postposition', 'Postposition'],
  ['conjonction', 'Conjonction'], ['interjection', 'Interjection'],
  ['article', 'Article'], ['déterminant', 'Déterminant'], ['particule', 'Particule'],
  ['onomatopée', 'Onomatopée'], ['locution-phrase', 'Locution'], ['locution', 'Locution'],
  ['symbole', 'Symbole'], ['préfixe', 'Préfixe'], ['suffixe', 'Suffixe'],
];

const FR_FORMS = {
  verbe: 'Forme de verbe', nom: 'Forme de nom', 'nom propre': 'Forme de nom propre',
  adjectif: 'Forme d’adjectif', pronom: 'Forme de pronom', article: 'Forme d’article',
};

function frPos(raw) {
  const name = raw.trim().toLowerCase();
  const flex = /^(?:flexion|forme) de (.+)$/.exec(name);
  if (flex) return FR_FORMS[flex[1].trim()] || null;
  for (const [head, label] of FR_POS_HEADS) {
    if (name === head || name.startsWith(`${head} `) || name.startsWith(`${head}-`)) return label;
  }
  return null;
}

export function cleanFr(line) {
  let t = line;
  t = t.replace(/'{2,}/g, '');
  t = t.replace(/\{\{(?:lien|l|lang)\|([^{}|]*)[^{}]*\}\}/g, '$1');
  t = t.replace(/\{\{(?:note|ébauche-déf|source|réf)[^{}]*\}\}/g, '');
  t = t.replace(/\{\{([a-zà-ÿ'’ -]+)\|fr(?:\|[^{}]*)?\}\}/gi, (_, w) => `(${w.trim()})`);
  t = t.replace(/\{\{[^{}]*\}\}/g, '');
  t = t.replace(/\[\[[^\]|]*\|([^\]]*)\]\]/g, '$1');
  t = t.replace(/\[\[([^\]]*)\]\]/g, '$1');
  t = t.replace(/<[^>]+>/g, '');
  return t.replace(/\s{2,}/g, ' ').replace(/\(\s*\)/g, '').replace(/\s+([,.;])/g, '$1').trim();
}

export function frEntries(section) {
  const out = [];
  // A heading can carry a footnote after the template — « pronom indéfini »
  // on quelque chose does — so anything but an equals sign is allowed between
  // the template and the closing rule.
  const re = /\n===+ *\{\{S\|([^}|]+)(?:\|fr[^}]*)?\}\}[^=\n]*=+\n(.*?)(?=\n===|$)/gs;
  for (const sec of section.matchAll(re)) {
    const pos = frPos(sec[1]);
    if (!pos) continue;
    const senses = [];
    for (const line of sec[2].split('\n')) {
      if (!/^# [^:*#]/.test(line)) continue;
      const gloss = cleanFr(line.slice(2));
      if (gloss) senses.push({ gloss, examples: [] });
    }
    if (senses.length) out.push({ pos, senses });
  }
  return out;
}
