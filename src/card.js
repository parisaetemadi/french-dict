// Renders one dictionary card. Loaded as a plain script in both the content
// script and the popup, so it exposes a single global, FD.
// - render(data) builds the whole card; moods are tabs, examples paginate
// - speak() prefers the human Commons recording and falls back to fr-FR TTS
// - saved words live in chrome.storage.local under `saved`
(() => {
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };

  const MOOD_ORDER = ['Indicatif', 'Conditionnel', 'Subjonctif', 'Impératif'];

  const SPEAKER = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 5V4L8 9H4zm13.5 3a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4zM15 1.2v2.1a8.5 8.5 0 0 1 0 17.4v2.1A10.6 10.6 0 0 0 15 1.2z"/></svg>';

  // Voice quality, best first:
  // 1. a human recording from Wikimedia Commons, for a single word
  // 2. the chosen system voice, or the best French one installed
  // 3. any French voice at all
  let audio;
  let voicePref = null;
  let rate = 0.95;

  // macOS and Windows name their better voices; plain ones come last.
  const VOICE_RANK = /premium|enhanced|neural|siri|google/i;

  const frenchVoices = () => (window.speechSynthesis?.getVoices() || [])
    .filter((v) => v.lang?.toLowerCase().startsWith('fr'))
    .sort((a, b) => (VOICE_RANK.test(b.name) ? 1 : 0) - (VOICE_RANK.test(a.name) ? 1 : 0)
      || (a.lang === 'fr-FR' ? -1 : 1));

  function tts(text, lang = 'fr') {
    if (!window.speechSynthesis) return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang === 'en' ? 'en-US' : 'fr-FR';
    u.rate = rate;
    const all = lang === 'en'
      ? speechSynthesis.getVoices().filter((v) => /^en/i.test(v.lang))
      : frenchVoices();
    u.voice = (lang === 'fr' && all.find((v) => v.name === voicePref)) || all[0] || null;
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  }

  function play(url, fallback) {
    audio?.pause();
    audio = new Audio(url);
    audio.playbackRate = Math.max(0.5, Math.min(1, rate));
    audio.play().catch(() => tts(fallback));
  }

  // `word` asks for the recording of that exact word before falling back.
  function speak(text, url, word) {
    if (url) { play(url, text); return; }
    if (word) {
      ask({ type: 'audio', word }).then((r) => (r?.url ? play(r.url, text) : tts(text)));
      return;
    }
    tts(text);
  }

  // The service worker sleeps and is woken per message. If it fails to wake,
  // or dies mid-reply, the callback runs with no answer and Chrome records an
  // unchecked lastError; reading it and resolving keeps the card from hanging.
  const send = (msg) => new Promise((res) => {
    try {
      chrome.runtime.sendMessage(msg, (reply) => {
        const failed = chrome.runtime.lastError;
        res(reply ?? { error: failed ? 'no-response' : 'empty' });
      });
    } catch {
      res({ error: 'no-response' });
    }
  });

  // First use after the worker has been idle can land while it is still
  // starting, which answers nothing; one retry covers that.
  const ask = async (msg) => {
    const first = await send(msg);
    if (first?.error !== 'no-response') return first;
    await new Promise((r) => setTimeout(r, 400));
    return send(msg);
  };

  function highlight(sentence, word) {
    const frag = document.createDocumentFragment();
    const stem = word.length > 4 ? word.slice(0, Math.max(4, word.length - 2)) : word;
    const re = new RegExp(`(${stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\p{L}*)`, 'giu');
    let last = 0;
    for (const m of sentence.matchAll(re)) {
      frag.append(sentence.slice(last, m.index), el('b', null, m[0]));
      last = m.index + m[0].length;
    }
    frag.append(sentence.slice(last));
    return frag;
  }

  function conjugationBlock(conj) {
    const wrap = el('div');
    wrap.append(el('div', 'fd-label', `Conjugaison — ${conj.lemma} (${conj.aux})`));

    const principal = el('div', 'fd-grid fd-principal');
    for (const [k, v] of Object.entries(conj.forms)) {
      if (!v) continue;
      const s = el('span');
      s.append(el('em', null, `${k} · `), document.createTextNode(v));
      principal.append(s);
    }
    wrap.append(principal);

    const moods = [...new Set(conj.groups.map((g) => g.mood))]
      .sort((a, b) => MOOD_ORDER.indexOf(a) - MOOD_ORDER.indexOf(b));
    const tabs = el('div', 'fd-moods');
    const body = el('div');

    const show = (mood) => {
      [...tabs.children].forEach((t) => t.classList.toggle('fd-on', t.dataset.mood === mood));
      body.textContent = '';
      for (const g of conj.groups.filter((x) => x.mood === mood)) {
        const head = el('div', 'fd-tense');
        head.append(el('span', null, g.tense));
        const all = el('button', 'fd-mini');
        all.innerHTML = SPEAKER;
        all.title = `Écouter ${g.tense.toLowerCase()}`;
        all.addEventListener('click', () => speak(g.rows.filter((r) => r.display).map((r) => r.display).join(', ')));
        head.append(all);

        const grid = el('div', 'fd-grid');
        for (const r of g.rows) {
          if (!r.display) continue;
          const s = el('span', 'fd-form');
          s.append(document.createTextNode(r.display));
          s.title = 'Écouter';
          // The pronoun is half the point of a conjugation table, so the whole
          // line is spoken. Asking for a recording here would play one of the
          // bare form and drop the « nous ».
          s.addEventListener('click', () => speak(r.display));
          grid.append(s);
        }
        body.append(head, grid);
      }
    };

    for (const m of moods) {
      const b = el('button', 'fd-tab', m);
      b.dataset.mood = m;
      b.addEventListener('click', () => show(m));
      tabs.append(b);
    }
    wrap.append(tabs, body);
    show(moods[0]);
    return wrap;
  }

  function examplesBlock(data) {
    const wrap = el('div');
    wrap.append(el('div', 'fd-label', 'Exemples'));
    const list = el('div');

    const shown = new Set();
    const add = (items) => {
      for (const x of items) {
        const key = x.fr.toLowerCase().replace(/[^\p{L}]/gu, '');
        if (shown.has(key)) continue;
        shown.add(key);
        const p = el('div', 'fd-ex');
        p.title = 'Écouter';
        const fr = el('div', 'fd-fr');
        fr.append(highlight(x.fr, data.headword));
        const icon = el('span', 'fd-exsay');
        icon.innerHTML = SPEAKER;
        p.append(fr, icon);
        p.addEventListener('click', () => speak(x.fr));
        list.append(p);
      }
    };

    let page = data.examples.page || 1;
    let source = data.examples.word || data.headword;
    add(data.examples.items);

    const foot = el('div', 'fd-more');
    const more = el('button', 'fd-btn', "Plus d'exemples");
    const count = el('span', 'fd-count');
    const setCount = () => {
      const shown = list.querySelectorAll('.fd-ex').length;
      count.textContent = data.examples.total ? `${shown} / ${data.examples.total}` : '';
    };

    more.addEventListener('click', async () => {
      more.disabled = true;
      more.textContent = '…';
      const next = await ask({ type: 'examples', word: source, page: page + 1 });
      const items = next?.items || [];
      more.textContent = "Plus d'exemples";
      more.disabled = false;
      // A failed request must not advance the page or retire the button:
      // the user should be able to simply click again.
      if (!items.length) {
        if (next?.error) return;
        more.remove();
        return;
      }
      page += 1;
      add(items);
      setCount();
      if (!next.more) more.remove();
    });

    setCount();
    if (data.examples.more) foot.append(more);
    foot.append(count);
    wrap.append(list, foot);

    // The definitions do not wait for Tatoeba, so the first page of sentences
    // usually arrives a moment after the card is already on screen.
    if (data.examples.pending) {
      // Wiktionary's own sentences are already on screen; Tatoeba's join them.
      const waiting = data.examples.items.length ? null : el('div', 'fd-empty', '…');
      if (waiting) list.append(waiting);
      ask({ type: 'examples', word: source, page: 1 }).then((got) => {
        waiting?.remove();
        const items = got?.items || [];
        if (!items.length && !list.querySelector('.fd-ex')) {
          list.append(el('div', 'fd-empty', 'Aucun exemple trouvé.'));
          return;
        }
        source = got.word || source;
        data.examples.total = (got.total || 0) + data.examples.items.length;
        add(items);
        setCount();
        if (got.more) foot.prepend(more);
      });
    } else if (!data.examples.items.length) {
      list.append(el('div', 'fd-empty', 'Aucun exemple trouvé.'));
    }
    return wrap;
  }

  // A tab left open across an extension update keeps the old content script,
  // whose chrome.* handles are dead. Every call is guarded so that shows up as
  // a card without a star, not as an error in the user's face.
  const store = {
    async get(key, fallback) {
      try {
        return (await chrome.storage.local.get(key))?.[key] ?? fallback;
      } catch {
        return fallback;
      }
    },
    async set(obj) {
      try {
        await chrome.storage.local.set(obj);
        return true;
      } catch {
        return false;
      }
    },
  };

  const prefs = async () => ({ lang: 'en', voice: null, rate: 0.95, ...(await store.get('settings', {})) });

  prefs().then((p) => { voicePref = p.voice; rate = Number(p.rate) || 0.95; });

  async function setLang(lang) {
    const settings = await store.get('settings', {});
    await store.set({ settings: { ...settings, lang } });
  }

  const savedSet = () => store.get('saved', {});

  // "Vouliez-vous dire…" — shown whether or not the word itself turned up
  // something, because sentences can match a misspelling that no entry does.
  function guesses(card, list) {
    const wrap = el('div');
    wrap.append(el('div', 'fd-note', 'Vouliez-vous dire :'));
    const row = el('div', 'fd-guesses');
    for (const g of list) {
      const b = el('button', 'fd-guess', g);
      b.addEventListener('click', () => card.dispatchEvent(
        new CustomEvent('fd-word', { detail: g, bubbles: true })));
      row.append(b);
    }
    wrap.append(row);
    return wrap;
  }

  // A whole sentence: the two languages, each one read aloud, and every word
  // still a word you can look up.
  function sentenceCard(data) {
    const card = el('div', 'fd-card');

    const line = (part, cls) => {
      const row = el('div', `fd-line ${cls}`);
      const body = el('div', 'fd-linetext');
      for (const piece of part.text.split(/(\s+)/)) {
        if (!/\S/.test(piece)) { body.append(document.createTextNode(piece)); continue; }
        const bare = piece.replace(/^[^\p{L}'’-]+|[^\p{L}'’-]+$/gu, '');
        if (part.lang !== 'fr' || bare.length < 2) { body.append(document.createTextNode(piece)); continue; }
        const w = el('span', 'fd-click', piece);
        w.title = `Chercher « ${bare} »`;
        w.addEventListener('click', () => card.dispatchEvent(
          new CustomEvent('fd-word', { detail: bare, bubbles: true })));
        body.append(w);
      }
      const say = el('button', 'fd-say');
      say.innerHTML = SPEAKER;
      say.title = 'Écouter';
      say.addEventListener('click', () => tts(part.text, part.lang));
      row.append(body, say);
      return row;
    };

    card.append(el('div', 'fd-label', data.source.lang === 'fr' ? 'Phrase' : 'Sentence'));
    card.append(line(data.source, data.source.lang === 'fr' ? 'fd-fr-line' : 'fd-en-line'));

    if (data.target) {
      card.append(el('div', 'fd-label', data.target.lang === 'en' ? 'En anglais' : 'En français'));
      card.append(line(data.target, data.target.lang === 'fr' ? 'fd-fr-line' : 'fd-en-line'));
    } else {
      card.append(el('div', 'fd-note', data.error === 'quota'
        ? 'Limite de traduction du jour atteinte. Ajoutez votre adresse e-mail dans les options pour en obtenir davantage.'
        : 'Traduction indisponible pour le moment.'));
    }
    card.append(el('div', 'fd-foot', 'MyMemory'));
    return card;
  }

  function render(data) {
    if (data.kind === 'sentence') return sentenceCard(data);
    const card = el('div', 'fd-card');
    const empty = !data.senses?.length && !data.frenchSenses?.length
      && !data.conjugation && !data.examples?.pending && !data.examples?.items?.length;
    if (data.error || empty) {
      card.append(el('div', 'fd-word', data.asked || data.headword || '—'));
      const list = data.suggestions || [];
      if (!list.length) {
        const why = { timeout: 'Pas de réponse — vérifiez la connexion.',
          'no-response': 'L’extension n’a pas répondu — rechargez la page.' };
        card.append(el('div', 'fd-note', why[data.error] || 'Rien trouvé pour ce mot.'));
        return card;
      }
      card.append(guesses(card, list));
      return card;
    }

    // The word came out of something longer. That longer thing is what the
    // reader was looking at, so it can be heard and translated from here.
    if (data.asked && data.asked !== data.headword) {
      const row = el('div', 'fd-asked');
      row.append(el('span', 'fd-askedtext', `« ${data.asked} »`));
      if (data.asked.includes(' ')) {
        const hear = el('button', 'fd-askedsay');
        hear.innerHTML = SPEAKER;
        hear.title = 'Écouter la phrase';
        hear.addEventListener('click', () => speak(data.asked));
        const whole = el('button', 'fd-askedbtn', 'Traduire');
        whole.title = 'Traduire la phrase entière';
        whole.addEventListener('click', async () => {
          whole.disabled = true;
          whole.textContent = '…';
          const got = await ask({ type: 'sentence', text: data.asked });
          if (got?.found) { card.replaceWith(render(got)); return; }
          whole.textContent = got?.error === 'quota' ? 'Limite atteinte' : 'Indisponible';
        });
        row.append(hear, whole);
      }
      card.append(row);
    }

    const head = el('div', 'fd-head');
    head.append(el('div', 'fd-word', data.headword));
    // Gender decides un or une, so it is read before any definition is.
    const ARTICLE = { féminin: 'une', masculin: 'un', 'masculin et féminin': 'un · une',
      'féminin pluriel': 'des', 'masculin pluriel': 'des', neutre: '' };
    if (data.gender && ARTICLE[data.gender]) {
      const tag = el('div', 'fd-genre', ARTICLE[data.gender]);
      tag.title = data.gender;
      head.append(tag);
    }
    if (data.ipa) head.append(el('div', 'fd-ipa', `\\${data.ipa}\\`));
    head.append(el('div', 'fd-spacer'));

    const say = el('button', 'fd-say');
    say.innerHTML = SPEAKER;
    say.title = 'Prononcer';
    say.addEventListener('click', () => speak(data.headword, data.audio, data.headword));
    const star = el('button', 'fd-star', '☆');
    star.title = 'Enregistrer ce mot';
    savedSet().then((s) => {
      if (s[data.headword]) { star.textContent = '★'; star.classList.add('fd-on'); }
    });
    star.addEventListener('click', async () => {
      const saved = await savedSet();
      if (saved[data.headword]) delete saved[data.headword];
      else saved[data.headword] = { ipa: data.ipa, gloss: data.senses[0]?.senses[0]?.gloss || '', at: Date.now() };
      await store.set({ saved });
      const on = Boolean(saved[data.headword]);
      star.textContent = on ? '★' : '☆';
      star.classList.toggle('fd-on', on);
    });
    const toggle = el('div', 'fd-lang');
    const sensesBox = el('div');
    let frDraw = () => {};
    let chosen = false;

    const drawSenses = (lang) => {
      sensesBox.textContent = '';
      const list = lang === 'fr' ? data.frenchSenses : data.senses;
      [...toggle.children].forEach((b) => b.classList.toggle('fd-on', b.dataset.lang === lang));
      if (!list?.length) {
        sensesBox.append(el('div', 'fd-empty', lang === 'fr'
          ? 'Pas de définition française.' : 'No English definition.'));
        return;
      }
      for (const entry of list) {
        const head = el('div', 'fd-pos', entry.pos);
        // A noun's gender is what tells you whether to write un or une.
        // Only when it disagrees with the one beside the headword, which has
        // already been read by the time the eye gets here.
        if (entry.gender && entry.gender !== data.gender) {
          head.append(el('span', 'fd-gender', entry.gender));
        }
        sensesBox.append(head);
        const ul = el('ul', 'fd-senses');
        for (const sense of entry.senses.slice(0, 6)) {
          const li = el('li', null, sense.gloss);
          for (const ex of sense.examples.slice(0, 1)) {
            const u = el('span', 'fd-ux');
            u.append(el('i', null, ex.fr), document.createTextNode(ex.en ? ` — ${ex.en}` : ''));
            li.append(u);
          }
          ul.append(li);
        }
        sensesBox.append(ul);
      }
    };

    for (const [code, label] of [['fr', 'FR'], ['en', 'EN']]) {
      const b = el('button', 'fd-langbtn', label);
      b.dataset.lang = code;
      b.title = code === 'fr' ? 'Définitions en français' : 'English definitions';
      b.addEventListener('click', () => { chosen = true; setLang(code); frDraw(code); });
      toggle.append(b);
    }

    head.append(toggle, say, star);
    card.append(head);

    if (data.isInflection) {
      const note = el('div', 'fd-note');
      note.append(document.createTextNode(`${data.formLabel || 'forme de'} `),
        el('b', null, data.lemmas.join(', ')));
      card.append(note);
    }

    if (data.suggestions?.length) card.append(guesses(card, data.suggestions));

    card.append(sensesBox);

    // Conjugation and examples are French; on the EN tab they repeat what the
    // FR tab already shows, so they are built once and hidden there.
    const frOnly = [];
    if (data.conjugation) frOnly.push(conjugationBlock(data.conjugation));
    frOnly.push(examplesBlock(data));

    const draw = (lang) => {
      drawSenses(lang);
      for (const node of frOnly) node.hidden = lang !== 'fr';
    };
    frDraw = draw;

    // First paint happens before the saved language is known, so the French
    // blocks stay visible until it is: hiding then showing them again flickers.
    drawSenses(data.senses?.length ? 'en' : 'fr');
    prefs().then(({ lang }) => { if (!chosen) draw(lang); });

    for (const node of frOnly) card.append(node);
    card.append(el('div', 'fd-foot', 'Wiktionnaire · Tatoeba'));
    return card;
  }

  window.FD = { render, speak, ask, el };
})();
