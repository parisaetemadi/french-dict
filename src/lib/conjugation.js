// Offline verb conjugation: every tense, simple and compound.
// - data/forms/<letter>.json maps an inflected form to its infinitive(s)
// - data/verbs/<letter>.json holds the LEFFF simple tenses for each infinitive
// - compound tenses are built here from avoir/être + past participle, so the
//   shipped data stays half the size it would be if they were stored
// - ETRE lists the verbs that take être; BOTH ones that take either, with a
//   change of meaning, and are shown with avoir (the common reading)
const cache = new Map();

// Web pages use the typographic apostrophe; the data uses the straight one.
const norm = (w) => w.replace(/[\u2019\u02bc]/g, "'").toLowerCase();

// se souvenir / s'asseoir are stored under the bare verb; the pronoun only
// changes the auxiliary and the pronoun column.
const REFLEX = /^(se |s')/;

const shardKey = (w) => {
  const c = w.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()[0] || '_';
  return /[a-z]/.test(c) ? c : '_';
};

async function shard(dir, word) {
  const key = `${dir}/${shardKey(word)}`;
  if (!cache.has(key)) {
    cache.set(key, fetch(chrome.runtime.getURL(`data/${key}.json`))
      .then((r) => (r.ok ? r.json() : {}))
      .catch(() => ({})));
  }
  return cache.get(key);
}

export const PRONOUNS = ['je', 'tu', 'il/elle', 'nous', 'vous', 'ils/elles'];
const ELIDE = /^[aeiouâêîôûéèùh]/i;

const ETRE = new Set(['aller', 'arriver', 'décéder', 'devenir', 'entrer', 'intervenir',
  'mourir', 'naître', 'renaître', 'partir', 'repartir', 'parvenir', 'provenir', 'redevenir',
  'rentrer', 'repasser', 'rester', 'retomber', 'revenir', 'survenir', 'tomber', 'venir']);
const BOTH = new Set(['monter', 'remonter', 'descendre', 'redescendre', 'sortir', 'ressortir',
  'passer', 'retourner', 'demeurer', 'disparaître', 'apparaître', 'convenir']);

const SIMPLE = [
  ['P', 'Présent', 'Indicatif'],
  ['I', 'Imparfait', 'Indicatif'],
  ['J', 'Passé simple', 'Indicatif'],
  ['F', 'Futur simple', 'Indicatif'],
  ['C', 'Présent', 'Conditionnel'],
  ['S', 'Présent', 'Subjonctif'],
  ['T', 'Imparfait', 'Subjonctif'],
  ['Y', 'Présent', 'Impératif'],
];

// [compound tense label, mood, auxiliary tense code]
const COMPOUND = [
  ['Passé composé', 'Indicatif', 'P'],
  ['Plus-que-parfait', 'Indicatif', 'I'],
  ['Passé antérieur', 'Indicatif', 'J'],
  ['Futur antérieur', 'Indicatif', 'F'],
  ['Passé', 'Conditionnel', 'C'],
  ['Passé', 'Subjonctif', 'S'],
  ['Plus-que-parfait', 'Subjonctif', 'T'],
  ['Passé', 'Impératif', 'Y'],
];

export async function lemmaOf(word) {
  const w = norm(word);
  const s = await shard('forms', w);
  return s[w] ?? null;
}

const auxOf = (lemma) => (ETRE.has(lemma) ? 'être' : 'avoir');

// Participle agreement only shows up with être: je suis allé(e), nous sommes allé(e)s.
const participleFor = (pp, aux, person) => (aux === 'avoir' ? pp : `${pp}(e)${person >= 3 ? 's' : ''}`);

const REFLEX_PRON = ['me', 'te', 'se', 'nous', 'vous', 'se'];
const IMPER_REFLEX = ['', 'toi', '', 'nous', 'vous', ''];

// je + ai -> j'ai; me + assieds -> m'assieds.
const elide = (small, form) => (ELIDE.test(form) ? `${small.slice(0, -1)}'${form}` : `${small} ${form}`);

const joinPronoun = (pronoun, form, person, reflexive) => {
  if (!reflexive) {
    return pronoun === 'je' ? elide('je', form) : `${pronoun} ${form}`;
  }
  const r = REFLEX_PRON[person];
  const tail = r === 'nous' || r === 'vous' ? `${r} ${form}` : elide(r, form);
  return pronoun === 'je' ? elide('je', tail) : `${pronoun} ${tail}`;
};

export async function tableOf(input) {
  const asked = norm(input);
  const reflexive = REFLEX.test(asked);
  const lemma = reflexive ? asked.replace(REFLEX, '') : asked;
  const [verbs, auxData] = await Promise.all([shard('verbs', lemma), shard('verbs', 'avoir')]);
  const t = verbs[lemma];
  if (!t) return null;

  const aux = reflexive ? 'être' : auxOf(lemma);
  const auxTable = aux === 'avoir' ? auxData.avoir : (await shard('verbs', 'être'))['être'];
  const pp = t.K?.[0] || null;

  const simple = SIMPLE.filter(([c]) => t[c]).map(([code, tense, mood]) => ({
    mood,
    tense,
    rows: t[code].map((form, i) => ({
      pronoun: code === 'Y' ? ['', 'tu', '', 'nous', 'vous', ''][i] : PRONOUNS[i],
      form: form === 'NA' || !form ? null : form,
      display: form === 'NA' || !form ? null
        : (code === 'Y'
          ? (reflexive ? `${form}-${IMPER_REFLEX[i]}` : form)
          : joinPronoun(PRONOUNS[i], form, i, reflexive)),
    })),
  }));

  const compound = (pp && auxTable) ? COMPOUND.filter(([, , c]) => auxTable[c]).map(([tense, mood, code]) => ({
    mood,
    tense,
    rows: auxTable[code].map((a, i) => {
      if (a === 'NA' || !a) return { pronoun: PRONOUNS[i], form: null, display: null };
      const form = `${a} ${participleFor(pp, aux, i)}`;
      return {
        pronoun: code === 'Y' ? ['', 'tu', '', 'nous', 'vous', ''][i] : PRONOUNS[i],
        form,
        display: code === 'Y'
          ? `${IMPER_REFLEX[i] ? `${a}-${IMPER_REFLEX[i]}` : a} ${participleFor(pp, aux, i)}`
          : joinPronoun(PRONOUNS[i], form, i, reflexive),
      };
    }),
  })) : [];

  return {
    lemma: reflexive ? asked : lemma,
    aux: !reflexive && BOTH.has(lemma) ? 'avoir / être' : aux,
    forms: {
      Infinitif: lemma,
      'Infinitif passé': pp ? `${reflexive ? "s'" : ''}${aux === 'être' && reflexive ? 'être' : aux} ${pp}` : null,
      'Participe présent': t.G?.[0] || null,
      'Participe passé': pp,
    },
    groups: [...simple, ...compound],
  };
}
