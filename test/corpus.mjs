// The inputs the dictionary is measured against, and what a right answer is.
// - `want` is the headword the card must end up showing
// - `suggest` means the word does not exist and the named correction must be offered
// Chosen to cover: plain verbs, inflections, nouns that are also verb forms,
// être verbs, feminines, adjectives, adverbs, interjections, typos, phrases
// with an article, apostrophe locutions, hyphen locutions and accent slips.
export const CORPUS = [
  // plain words
  ['manger', { want: 'manger', conj: true }],
  ['prendre', { want: 'prendre', conj: true }],
  ['finir', { want: 'finir', conj: true }],
  ['écrire', { want: 'écrire', conj: true }],
  ['être', { want: 'être', conj: true }],
  ['avoir', { want: 'avoir', conj: true }],
  ['chien', { want: 'chien', gender: 'masculin' }],
  ['maison', { want: 'maison', gender: 'féminin' }],
  ['bonjour', { want: 'bonjour' }],
  ['beau', { want: 'beau' }],
  ['vite', { want: 'vite' }],
  ['heureusement', { want: 'heureusement' }],
  ['souvenir', { want: 'souvenir' }],
  ['pomme', { want: 'pomme', gender: 'féminin' }],
  ['aujourd’hui', { want: 'aujourd’hui' }],

  // inflected forms
  ['mangeais', { want: 'mangeais', conj: true }],
  ['allée', { want: 'allée', conj: true }],
  ['veux', { want: 'veux', conj: true }],
  ['voulu', { want: 'voulu', conj: true }],
  ['heureuses', { want: 'heureuses' }],
  ['claire', { want: 'claire' }],

  // an accent left off is not a guess: these must land on the word itself
  ['ecrire', { want: 'écrire', conj: true }],
  ['francais', { want: 'français' }],
  ['decider', { want: 'décider', conj: true }],
  ['tete', { want: 'tête' }],
  ['ecole', { want: 'école' }],
  ['deja', { want: 'déjà' }],

  // misspellings: the word does not exist, a correction must be offered
  ['chein', { suggest: 'chien' }],
  ['pome', { suggest: 'pomme' }],
  ['gratuitt', { suggest: 'gratuit' }],
  ['bonjur', { suggest: 'bonjour' }],

  // phrases: article dropped, or the phrase has a page of its own
  ['le mot', { want: 'mot' }],
  ['les enfants', { want: 'enfants', gender: 'masculin et féminin' }],
  ['la pomme de terre', { want: 'pomme de terre' }],
  ['pomme de terre', { want: 'pomme de terre' }],
  ['je mangeais', { want: 'mangeais', conj: true }],
  ['au revoir', { want: 'au revoir' }],
  ['de rien', { want: 'de rien' }],
  ['quelque chose', { want: 'quelque chose' }],
  ['tout de suite', { want: 'tout de suite' }],
  ['mise à jour', { want: 'mise à jour' }],

  // apostrophe locutions: fr.wiktionary titles these with a typographic
  // apostrophe and redirects the straight one to them
  ["à tout à l'heure", { want: "à tout à l'heure" }],
  ["tout à l'heure", { want: "tout à l'heure" }],
  ["s'il vous plaît", { want: "s'il vous plaît" }],
  ["n'importe quoi", { want: "n'importe quoi" }],
  ["c'est-à-dire", { want: "c'est-à-dire" }],

  // misspelt phrases: the phrase meant must win over any one word of it
  ['bien sûr', { want: 'bien sûr' }],
  ['bien sur', { want: 'bien sûr' }],
  ['bian sur', { want: 'bien sûr' }],
  ['tout a fait', { want: 'tout à fait' }],
  ['tout à fait', { want: 'tout à fait' }],
  ['peut etre', { want: 'peut-être' }],
  ['peut-être', { want: 'peut-être' }],
  ["s'il vous plait", { want: "s'il vous plaît" }],
];

// Whole sentences, which no dictionary page covers: the card translates them
// the other way and reads either side aloud.
export const SENTENCES = [
  ["Je ne veux pas avoir l'air idiot.", { from: 'fr', to: 'en', says: 'idiot' }],
  ["Tom est entouré d'une foule d'idiots.", { from: 'fr', to: 'en', says: 'Tom' }],
  ['Where is the train station please', { from: 'en', to: 'fr', says: 'gare' }],
  ['I would like a coffee', { from: 'en', to: 'fr', says: 'café' }],
  ['Une phrase que personne ne connaît du tout ici.', { from: 'fr', to: 'en', quota: true }],
];
