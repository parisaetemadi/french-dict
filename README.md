# Littré — French dictionary for Chrome

Select a French word on any page and get the whole entry in place: meaning in
French *or* English, pronunciation, every tense of the verb, and real sentences
you can page through. No copy-paste, no tab switch, no account, no cost.

## What it shows

| | |
|---|---|
| Definitions | French (Wiktionnaire) and English (Wiktionary), one click apart |
| Pronunciation | IPA + the human recording from Wikimedia Commons, falling back to the browser's French voice |
| Hear any form | click a conjugated form for its own human recording where Lingua Libre has one, or the speaker on a tense to hear all six |
| Voice | pick which French voice reads, and how fast, in the options |
| Conjugation | all 16 tenses, simple and compound, reflexives and agreement included — offline |
| Examples | French sentences from Tatoeba, no translation, each batch ordered from plain to involved; click one to hear it |
| Saved words | star a word, export the list as CSV for Anki |
| Spelling | a typo gets "Vouliez-vous dire…" — offline, from a 336k-word list, and it knows the French traps (missing accents, doubled consonants, swapped letters) |

An inflected form resolves to the word it belongs to: *mangeais* gives you
`manger`, *claire* gives you **féminin de clair** with clair's definitions on
top. Lines that only restate the grammar are dropped — the note and the
conjugation table say it better. Selecting several words works
too: *la pomme de terre* is tried whole, then without its article, then on the
word carrying the meaning.

## Install

1. `npm install && npm run build:data` (writes `src/data/`, ~13 MB)
2. Chrome → `chrome://extensions` → **Developer mode** on → **Load unpacked** → pick `src/`

Then select any French word. A small `é` appears; click it. Turn on
*Ouvrir la fiche dès la sélection* in the options to skip that click.

## Tests

`npm test` runs the real lookup pipeline against saved Wiktionary and Tatoeba
responses in `test/fixtures/`, checking 64 specific facts (is `aller` conjugated
with *être*, does `pomme` stop claiming to be a verb form, do examples come back
translated). `npm run test:live` runs the same checks against the live APIs.

`npm run test:e2e` loads the real extension in Chromium and checks what a user
actually gets: the pill appears on a selection, the card settles rather than
sitting on "…", the bundled fonts load from the extension and not the page,
every mood and all sixteen tenses are there, "plus d'exemples" appends, and a
typo is offered a correction. Wiktionary rate-limits shared addresses, so the
checks that need definitions are retried once and then reported as skipped.

`npm run preview -- <word>` then opening `test/preview.html` renders the card
from fixtures, with no network and no Chrome — the way to work on the design.

## Where the data comes from

| Source | Used for | Licence |
|---|---|---|
| fr.wiktionary.org | French definitions, IPA, audio file names | CC BY-SA |
| en.wiktionary.org | English definitions, usage examples | CC BY-SA |
| tatoeba.org | bilingual example sentences | CC BY |
| [french-verbs-lefff](https://github.com/RosaeNLP/rosaenlp) | 7 826 verbs' simple tenses, bundled offline | Apache-2.0 |
| [an-array-of-french-words](https://github.com/words/an-array-of-french-words) | 336 k words for spelling suggestions, bundled offline | MIT |

Nothing is sent anywhere else, and no key is needed.
