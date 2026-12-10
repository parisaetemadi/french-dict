# Publishing to the Chrome Web Store

Run `node scripts/preflight.mjs` first. It builds `dist/littre-<version>.zip`,
runs all three suites and checks the manifest, the icons, the permissions and
the package. It must say **Ready** before anything below.

## What the preflight cannot check — do these by hand

| Step | Where | Notes |
|---|---|---|
| Developer account | chrome.google.com/webstore/devconsole | One-off 5 USD fee |
| Upload the zip | Dev console → New item | `dist/littre-<version>.zip` |
| Privacy policy URL | Listing → Privacy | `PRIVACY.md` has to be at a public URL |
| Screenshots | Listing → Graphic assets | 1280×800 or 640×400, at least one, up to five |
| Category | Listing | Education, language |
| Single purpose | Privacy practices | "Looks up French words and phrases the user selects" |

## Permission justifications to paste into the review form

- **storage** — keeps the user's saved words, their options and a local cache
  of entries already looked up.
- **contextMenus** — adds a right-click entry to look up the selection.
- **Host access (Wiktionary, Tatoeba, Wikimedia Commons, MyMemory)** —
  the dictionary, the example sentences, the pronunciation recordings and the
  sentence translation. The extension talks to no other server.
- **All sites** — the card must be able to appear on whatever page the user is
  reading. Only the user's own selection is read; nothing else on the page is.

## Data use, as the form asks it

Declare: **personally identifiable information — no**, unless the user chooses
to enter an email in Options for the translation allowance; that is optional,
empty by default, and sent only to MyMemory. Declare **website content — yes**:
the selected word or sentence goes to the dictionary services. Nothing is sold,
nothing is used for advertising, nothing is used for anything but answering the
lookup.

## Version

Bump `version` in `src/manifest.json` before each upload; the store refuses a
version it has already seen.
