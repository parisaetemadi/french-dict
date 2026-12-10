# Working agreements

Standing instructions from the owner. Read this first; don't re-confirm them in chat.

**These agreements apply to every repo of the owner's, not only this one.**
Creating a new repo? Its first commit is a copy of this file. Working in an
existing one without a CLAUDE.md? Add it.

## Git
- **Commit straight to `main` and push.** No branches, no pull requests, no merges — the owner is the only committer here.
- **Never watch a PR.** Don't call `subscribe_pr_activity`; every wake event replays the whole conversation.
- **One commit per session**, not per fix. Batch related work.
- Risky change you want a record of? Say so in one line and ask — don't open a PR unprompted.

## Test before you commit
- **Run the thing yourself**, read the real output, fix what's broken. Find the bug before the owner does.
- Never report "it works" without having run it.
- For anything with judgement in it (search, scoring, matching), use a harness measuring real results against what a right answer looks like — not one hand-picked case.

## Saving tokens
- Bullets, not prose. Tables over paragraphs. No preamble, no recap, no "I'm about to…".
- Read only the files the task names. Don't survey the repo.
- `grep` and `sed -n` ranges over whole-file reads; targeted edits over rewrites.
- Batch independent tool calls into one turn.
- Don't re-read a file you just edited; don't re-verify what a tool already confirmed.
- **Don't ask permission** for deploys, settings, schema changes, or deleting what's been replaced. Decide, do it, report in one line. Ask only about decisions only the owner can make.

## Comments in code
- **No comment per chunk of code.** Don't narrate the code as you write it — it costs tokens and goes stale.
- Instead: **one short bullet list at the top of each file or section** saying what it does and why. Update it when the code changes.
- Inline comments only where the code can't say it itself: a non-obvious reason, a trap, a decision someone would otherwise undo.
- Delete dead code; never comment it out.

## Tool output discipline
- Pipe noisy commands: `cmd 2>&1 | tail -5`. Never let a stack trace print twice.
- A command that fails the same way twice: stop and change approach, don't retry a third time.
- Don't `cat` a JSON or data file to inspect it — query one field (`python3 -c`, `jq -r`).
- One scratch script, re-run with an argument. Never `shot2.js` … `shot8.js`.

## Answering style

- **Max 2-3 sentences. Direct, on point, no fluff.** No preamble, no recap, no restating
  the question, no listing what you did not do. Cut every sentence that is not the answer.
- **Show it as a visual, not more text.** When something is worth showing, draw it: a small
  bar chart, a diagram. Never a wall of prose or a stack of tables.
- **A visual only when it helps** - a number that moved, a before/after, a comparison.
  Nothing to show: give the answer and stop.

## Testing this extension
- Three suites, all must pass: `node test/lookup.test.mjs` (92 checks on ten
  words in depth), `node test/corpus.test.mjs` (50 words and phrases, right
  answer or nothing), `node test/e2e.mjs` (the real extension in Chromium).
- Fixtures are real Wiktionary pages. New case? Add it to `test/corpus.mjs`,
  capture the pages it needs, and keep the corpus at 50/50.
- Wiktionary rate-limits this container's IP. `fr=0` on a word that plainly
  has a page means 429, not a bug — check with one `curl` before chasing it.

## Before publishing
- `node scripts/preflight.mjs` — builds `dist/littre-<version>.zip`, runs all
  three suites and checks the manifest, icons, permissions and package. It must
  say **Ready**. If it notes the sources were rate-limited, some checks were
  skipped: run it again later before trusting a green result.
- `RELEASE.md` has the steps only a person can do (store listing, screenshots,
  privacy policy URL, permission justifications). `PRIVACY.md` is the policy
  the listing has to link to.

## Misspellings
- `node test/typos.test.mjs` bends 86 everyday words the five ways fingers bend
  them and checks each lands on the word it came from, or offers it: over 1000
  cases, generated, not hand-picked. Every change to `src/lib/spell.js` has to
  be measured by it, not by one word that looked right.
- A bend that lands on another real word is dropped from the count — « bian »
  is a word, so answering about it was never the bug.
