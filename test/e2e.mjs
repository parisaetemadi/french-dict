// Loads the real extension in Chromium and checks what a user actually gets.
// Catches what the offline harness cannot: a resource that 404s only once the
// extension is installed, a card that never stops loading, a dead button.
// Run: npm run test:e2e   (add a word to test just that one)
import pw from 'playwright';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const EXT = new URL('../src', import.meta.url).pathname.replace(/\/$/, '');
const WORDS = process.argv.slice(2).length ? process.argv.slice(2)
  : ['Recommandé', 'pomme', 'mangeais', 'le mot', 'francais'];

const page_dir = mkdtempSync(join(tmpdir(), 'fd-page-'));
mkdirSync(page_dir, { recursive: true });

const ctx = await pw.chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'fd-')), {
  headless: false,
  args: ['--headless=new', '--no-sandbox', '--ignore-certificate-errors',
    `--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`,
    process.env.HTTPS_PROXY ? `--proxy-server=${process.env.HTTPS_PROXY}` : ''].filter(Boolean),
});

const checks = [];
const skipped = [];
const check = (name, ok, detail = '') => checks.push([name, ok, detail]);

const page = await ctx.newPage();

// Wiktionary rate-limits shared IPs. When it is refusing us, the checks that
// need definitions are reported as skipped rather than failed, so a real
// regression is never hidden behind a 429.
await page.goto('about:blank');
const wikiUp = await page.evaluate(async () => {
  try {
    const r = await fetch('https://fr.wiktionary.org/w/api.php?action=query&format=json'
      + '&formatversion=2&prop=revisions&rvprop=content&rvslots=main&origin=*&titles=pomme');
    if (!r.ok) return false;
    const c = (await r.json())?.query?.pages?.[0]?.revisions?.[0]?.slots?.main?.content;
    return Boolean(c && c.length > 500);
  } catch { return false; }
});
const needsSources = (name, ok, detail) => (wikiUp ? check(name, ok, detail) : skipped.push(name));
const retries = [];
const failedRequests = [];
const pageErrors = [];
page.on('requestfailed', (r) => failedRequests.push(`${r.url()} :: ${r.failure()?.errorText}`));
page.on('pageerror', (e) => pageErrors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') pageErrors.push(m.text()); });

for (const word of WORDS) {
  const file = join(page_dir, 'index.html');
  writeFileSync(file, `<!doctype html><meta charset=utf-8><body style="font:17px Georgia;padding:40px">
    <p>Voici <span id=w>${word}</span> dans une phrase.</p></body>`);
  await page.goto(`file://${file}`);

  await page.evaluate(() => {
    const r = document.createRange();
    r.selectNodeContents(document.getElementById('w'));
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });

  const gotPill = await page.waitForSelector('.fd-pill', { timeout: 5000 }).then(() => true, () => false);
  check(`${word}: pill appears`, gotPill);
  if (!gotPill) continue;

  await page.click('.fd-pill');
  const t0 = Date.now();
  // A card is settled once it has stopped saying "…". Its sentences arrive
  // separately now, so they get their own short wait afterwards; if they never
  // come, the checks that need them are skipped, not hung on.
  const settled = await page.waitForFunction(() => {
    const c = document.querySelector('.fd-card');
    return c && c.textContent.trim() !== '…';
  }, null, { timeout: 30000 }).then(() => true, () => false);
  await page.waitForFunction(() => {
    const c = document.querySelector('.fd-card');
    return c && (c.querySelector('.fd-ex') || c.querySelector('.fd-empty') || c.querySelector('.fd-guess'));
  }, null, { timeout: 10000 }).catch(() => {});
  check(`${word}: card settles`, settled, settled ? `${Date.now() - t0}ms` : 'still loading after 30s');
  if (!settled) continue;

  const state = await page.evaluate(() => {
    const c = document.querySelector('.fd-card');
    const text = (s) => [...c.querySelectorAll(s)].map((n) => n.textContent.trim());
    return {
      word: c.querySelector('.fd-word')?.textContent,
      asked: c.querySelector('.fd-asked')?.textContent || null,
      senses: text('.fd-senses li').length,
      tenses: text('.fd-tense').length,
      examples: text('.fd-ex').length,
      guesses: text('.fd-guess'),
      english: text('.fd-en').length,
      hasMore: Boolean([...c.querySelectorAll('.fd-btn')].some((b) => /exemples/i.test(b.textContent))),
    };
  });

  if (word === 'francais') {
    needsSources(`${word}: resolves to français`, state.word === 'français', `got ${state.word}`);
  } else if (word === 'le mot') {
    needsSources(`${word}: resolves to mot`, state.word === 'mot', `got ${state.word}`);
    needsSources(`${word}: shows what was asked`, /le mot/.test(state.asked || ''), state.asked || 'none');
  } else {
    if (state.senses === 0) retries.push(word);
    else needsSources(`${word}: has definitions`, true, `${state.senses} senses`);
    // Sentences come from the same two services, so a refusal from either
    // skips these rather than failing them.
    needsSources(`${word}: has examples`, state.examples > 0, `${state.examples} examples`);
    check(`${word}: no English in examples`, state.english === 0);
    if (word === 'mangeais' || word === 'Recommandé') {
      // every mood, not just the one on screen
      const total = await page.evaluate(async () => {
        const c = document.querySelector('.fd-card');
        const tabs = [...c.querySelectorAll('.fd-tab')];
        let n = 0;
        for (const t of tabs) { t.click(); n += c.querySelectorAll('.fd-tense').length; }
        return { n, moods: tabs.length };
      });
      check(`${word}: four moods`, total.moods === 4, `${total.moods} moods`);
      check(`${word}: sixteen tenses`, total.n === 16, `${total.n} tenses`);
    }
  }

  // The fonts must come from the extension, not the page.
  const fonts = await page.evaluate(() => [...document.fonts].map((f) => `${f.family}:${f.status}`));
  check(`${word}: no font errors`, !fonts.some((f) => f.endsWith('error')), fonts.join(' '));

  if (state.hasMore) {
    // Examples live on the FR tab only, so make sure that is the one shown.
    await page.evaluate(() => document.querySelector('.fd-langbtn[data-lang="fr"]')?.click());
    const before = await page.$$eval('.fd-ex', (n) => n.length);
    await page.click('.fd-more .fd-btn');
    await page.waitForTimeout(4000);
    const after = await page.$$eval('.fd-ex', (n) => n.length);
    needsSources(`${word}: more examples appends`, after > before, `${before} → ${after}`);
  }

  await page.keyboard.press('Escape');
}

// A definition that did not arrive is retried once, slowly: Wiktionary rate-
// limits shared addresses, and a flaky check that fails the suite is worse
// than a slow one.
for (const word of retries) {
  await page.waitForTimeout(8000);
  const file = join(page_dir, 'index.html');
  writeFileSync(file, `<!doctype html><meta charset=utf-8><body><p><span id=w>${word}</span></p></body>`);
  await page.goto(`file://${file}`);
  await page.evaluate(() => {
    const r = document.createRange();
    r.selectNodeContents(document.getElementById('w'));
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
  await page.waitForSelector('.fd-pill', { timeout: 5000 }).catch(() => {});
  await page.click('.fd-pill').catch(() => {});
  await page.waitForFunction(() => {
    const c = document.querySelector('.fd-card');
    return c && c.textContent.trim() !== '…';
  }, null, { timeout: 30000 }).catch(() => {});
  const n = await page.$$eval('.fd-senses li', (x) => x.length).catch(() => 0);
  needsSources(`${word}: has definitions (retry)`, n > 0, `${n} senses`);
}

// A word already looked up must come back from chrome.storage, not the
// network: the service worker is shut down between lookups, so without the
// stored copy every repeat lookup would pay full price again.
const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
const admin = await ctx.newPage();
await admin.goto(`chrome-extension://${sw.url().split('/')[2]}/popup.html`);
await admin.evaluate(() => chrome.runtime.sendMessage({ type: 'lookup', word: 'pomme' }));
const stored = await admin.evaluate(() => new Promise((r) => {
  chrome.storage.local.get('fd:w:pomme', (v) => r(v['fd:w:pomme'] || null));
}));
check('lookup is stored on disk', Boolean(stored?.v?.headword === 'pomme'),
  stored ? `${JSON.stringify(stored).length} bytes` : 'nothing stored');
const warmStart = Date.now();
await admin.evaluate(() => chrome.runtime.sendMessage({ type: 'lookup', word: 'pomme' }));
const warm = Date.now() - warmStart;
check('repeat lookup is instant', warm < 300, `${warm}ms`);

// The sentence card, drawn from a fixed answer so the check does not spend
// the day's translation allowance: two lines, one speaker each, French words
// still clickable.
const sentence = await admin.evaluate(() => {
  const card = window.FD.render({
    kind: 'sentence', headword: "Je ne veux pas avoir l'air idiot.", found: true,
    source: { text: "Je ne veux pas avoir l'air idiot.", lang: 'fr' },
    target: { text: "I don't want to look like an idiot.", lang: 'en' },
    senses: [], frenchSenses: [], suggestions: [], examples: { items: [] },
  });
  document.body.append(card);
  const clicks = card.querySelectorAll('.fd-click');
  let asked = null;
  card.addEventListener('fd-word', (e) => { asked = e.detail; });
  clicks[clicks.length - 1].click();
  return {
    lines: card.querySelectorAll('.fd-line').length,
    says: card.querySelectorAll('.fd-line .fd-say').length,
    fr: card.querySelector('.fd-fr-line .fd-linetext')?.textContent,
    en: card.querySelector('.fd-en-line .fd-linetext')?.textContent,
    clickable: clicks.length,
    asked,
  };
});
check('sentence: both languages', sentence.lines === 2, `${sentence.lines} lines`);
check('sentence: each can be read aloud', sentence.says === 2, `${sentence.says} buttons`);
check('sentence: French kept intact', sentence.fr === "Je ne veux pas avoir l'air idiot.", sentence.fr);
check('sentence: English translation shown', /look like an idiot/.test(sentence.en || ''), sentence.en);
check('sentence: French words look up', sentence.asked === 'idiot', `clicked -> ${sentence.asked}`);
check('sentence: English not clickable', sentence.clickable === 7, `${sentence.clickable} clickable`);

// A word found inside a longer selection: that selection must be readable
// and translatable from the card, without a fresh search.
const asked = await admin.evaluate(async () => {
  const card = window.FD.render({
    headword: 'ville', asked: 'la ville est belle', found: true,
    senses: [], frenchSenses: [{ pos: 'Nom', senses: [{ gloss: 'Une cité.', examples: [] }] }],
    suggestions: [], examples: { items: [], more: false, total: 0 },
  });
  document.body.append(card);
  const row = card.querySelector('.fd-asked');
  return {
    text: row?.querySelector('.fd-askedtext')?.textContent,
    hear: Boolean(row?.querySelector('.fd-askedsay')),
    button: row?.querySelector('.fd-askedbtn')?.textContent,
  };
});
check('selection: whole phrase kept', asked.text === '« la ville est belle »', asked.text);
check('selection: can be heard', asked.hear);
check('selection: can be translated', asked.button === 'Traduire', asked.button);

// Gender is read before any definition, so it sits beside the headword as
// the article the word takes, and the head must still fit the popup.
const gendered = await admin.evaluate(() => {
  const out = {};
  for (const [word, gender, key] of [['chance', 'féminin', 'f'], ['chien', 'masculin', 'm'],
    ['circonscription', 'féminin', 'long']]) {
    const card = window.FD.render({
      headword: word, ipa: 'ʃɑ̃s', found: true, gender, senses: [],
      frenchSenses: [{ pos: 'Nom', gender, senses: [{ gloss: 'Une chose.', examples: [] }] }],
      suggestions: [], examples: { items: [], more: false, total: 0 },
    });
    document.body.append(card);
    const head = card.querySelector('.fd-head');
    out[key] = { tag: card.querySelector('.fd-genre')?.textContent,
      fits: head.scrollWidth <= head.clientWidth + 2,
      pos: card.querySelector('.fd-pos')?.textContent };
  }
  return out;
});
check('feminine noun says une', gendered.f.tag === 'une', gendered.f.tag);
check('masculine noun says un', gendered.m.tag === 'un', gendered.m.tag);
check('gender is not repeated below', gendered.f.pos === 'Nom', gendered.f.pos);
check('head fits with a long word', gendered.long.fits);

// Clicking a conjugated form must say the pronoun with it.
const spoken = await admin.evaluate(async () => {
  const said = [];
  const real = speechSynthesis.speak.bind(speechSynthesis);
  speechSynthesis.speak = (u) => { said.push(u.text); };
  const card = window.FD.render({
    headword: 'chercher', found: true, senses: [], frenchSenses: [], suggestions: [],
    examples: { items: [], more: false, total: 0 },
    conjugation: { lemma: 'chercher', aux: 'avoir', forms: { Infinitif: 'chercher' },
      groups: [{ mood: 'Indicatif', tense: 'Imparfait', rows: [
      { display: 'je cherchais', form: 'cherchais' },
      { display: 'nous cherchions', form: 'cherchions' }] }] },
  });
  document.body.append(card);
  [...card.querySelectorAll('.fd-form')].find((f) => /cherchions/.test(f.textContent))?.click();
  await new Promise((r) => setTimeout(r, 300));
  speechSynthesis.speak = real;
  return said;
});
check('a conjugated form is read with its pronoun',
  spoken.includes('nous cherchions'), spoken.join(' | ') || 'nothing spoken');

// The EN tab shows the English meaning only: conjugation and the French
// examples are already on the FR tab.
const tabs = await admin.evaluate(async () => {
  const card = window.FD.render({
    headword: 'chuter', found: true,
    senses: [{ pos: 'Verb', senses: [{ gloss: 'to fall', examples: [] }] }],
    frenchSenses: [{ pos: 'Verbe', senses: [{ gloss: 'Tomber.', examples: [] }] }],
    suggestions: [],
    examples: { items: [{ fr: 'Les prix ont chuté cette année.', en: '' }], more: false, total: 1 },
    conjugation: { lemma: 'chuter', aux: 'avoir', forms: { Infinitif: 'chuter' },
      groups: [{ mood: 'Indicatif', tense: 'Présent', rows: [{ display: 'je chute', form: 'chute' }] }] },
  });
  document.body.append(card);
  const vis = (s) => [...card.querySelectorAll(s)].filter((n) => n.offsetParent !== null).length;
  const state = () => ({ tenses: vis('.fd-tense'), examples: vis('.fd-ex'),
    senses: [...card.querySelectorAll('.fd-senses li')].map((n) => n.textContent.trim()) });
  const press = async (code) => {
    card.querySelector(`.fd-langbtn[data-lang="${code}"]`).click();
    await new Promise((r) => setTimeout(r, 50));
    return state();
  };
  return { en: await press('en'), fr: await press('fr') };
});
check('EN tab hides the conjugation', tabs.en.tenses === 0, `${tabs.en.tenses} tenses`);
check('EN tab hides the French examples', tabs.en.examples === 0, `${tabs.en.examples} examples`);
check('EN tab keeps the English meaning', tabs.en.senses.join('') === 'to fall',
  tabs.en.senses.join(' | '));
check('FR tab still shows the conjugation', tabs.fr.tenses > 0, `${tabs.fr.tenses} tenses`);
check('FR tab still shows the examples', tabs.fr.examples > 0, `${tabs.fr.examples} examples`);

check('no failed requests', failedRequests.length === 0, failedRequests.slice(0, 3).join(' | '));
check('no page errors', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));

await ctx.close();

if (!wikiUp) {
  console.log('! Wiktionary is rate-limiting this machine — '
    + `${skipped.length} definition checks skipped (${skipped.join(', ')})\n`);
}

let bad = 0;
for (const [name, ok, detail] of checks) {
  if (!ok) bad += 1;
  console.log(`${ok ? '✓' : '✗'} ${name}${detail ? `   ${detail}` : ''}`);
}
console.log(`\n${checks.length - bad} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
