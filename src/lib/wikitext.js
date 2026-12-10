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
    if (senses.length) out.push({ pos, senses, ...(genderOf(sec[2]) ? { gender: genderOf(sec[2]) } : {}) });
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

// « chance » is feminine, « chien » masculine: the page says so with a bare
// {{f}} or {{m}} on the headword line, which is the line nobody was reading.
const GENDERS = {
  f: 'féminin', m: 'masculin', mf: 'masculin et féminin', n: 'neutre',
  fp: 'féminin pluriel', mp: 'masculin pluriel',
  fplur: 'féminin pluriel', mplur: 'masculin pluriel',
};

function genderOf(body) {
  for (const line of body.split('\n')) {
    if (!line.startsWith("'''")) continue;
    for (const [, tag] of line.matchAll(/\{\{([a-z]+)\}\}/g)) {
      if (GENDERS[tag]) return GENDERS[tag];
    }
    return null;
  }
  return null;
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
    if (senses.length) out.push({ pos, senses, ...(genderOf(sec[2]) ? { gender: genderOf(sec[2]) } : {}) });
  }
  return out;
}

// Sentences that come free with the page.
// - fr.wiktionary illustrates most senses with {{exemple|lang=fr|…}}, so the
//   card can show sentences the moment it opens instead of waiting on Tatoeba
// - templates nest, so the block is read by counting braces rather than with
//   a regex, and only the first unnamed parameter is the sentence itself
// - same shape as Tatoeba's: shortest first, nothing too short to be useful
function closingBrace(text, open) {
  let depth = 0;
  for (let i = open; i < text.length - 1; i += 1) {
    if (text[i] === '{' && text[i + 1] === '{') { depth += 1; i += 1; } else if (text[i] === '}' && text[i + 1] === '}') {
      depth -= 1;
      if (depth === 0) return i;
      i += 1;
    }
  }
  return -1;
}

function topLevelParts(body) {
  const parts = [];
  let depth = 0;
  let last = 0;
  for (let i = 0; i < body.length; i += 1) {
    const two = body.slice(i, i + 2);
    if (two === '{{' || two === '[[') { depth += 1; i += 1; } else if (two === '}}' || two === ']]') { depth -= 1; i += 1; } else if (body[i] === '|' && depth === 0) {
      parts.push(body.slice(last, i));
      last = i + 1;
    }
  }
  parts.push(body.slice(last));
  return parts;
}

export function frExamples(section) {
  const seen = new Set();
  const out = [];
  for (let i = section.indexOf('{{exemple'); i !== -1; i = section.indexOf('{{exemple', i + 1)) {
    const end = closingBrace(section, i);
    if (end === -1) continue;
    const body = section.slice(i + 2, end);
    const [, ...params] = topLevelParts(body);
    const raw = params.find((x) => x.trim() && !/^\s*[a-zà-ÿ_-]+\s*=/i.test(x));
    if (!raw) continue;
    const fr = cleanFr(raw.replace(/\n/g, ' '));
    const key = fr.toLowerCase();
    if (fr.split(' ').length < 5 || fr.length > 220 || seen.has(key)) continue;
    seen.add(key);
    out.push({ fr });
  }
  return out.sort((a, b) => a.fr.split(' ').length - b.fr.split(' ').length || a.fr.length - b.fr.length);
}
