/**
 * One Clue UI ("Firefly Jar"). Every clue is a firefly:
 *  - clue givers peek at the secret word, send one word (two with three players), then check all clues together;
 *  - the guesser waits with the jar, then opens it and sees only the clues still glowing;
 *  - pass & play uses the same screens one after another, plus a shared screen for each result.
 * Text boxes and lists are created once and patched, so typing, scroll and animations survive the frequent updates.
 */
import { avatar, bigButton, note, PartyScreen, TextEntry } from '../../party/kit';
import { h } from '../../ui/dom';
import type { GameUI, PlayerInfo, Seat, UICtx } from '../types';
import { firefly, garden, jar, lantern, setJar, type LanternState } from './art';
import { MAX_CLUE, MAX_GUESS, R_DUP, R_MANUAL, R_MULTI, R_OK, R_SECRET, rating, sameClue, tooClose, writers, type ClueRow, type OCAction, type OCPriv, type OCPub, type OCSettings, type OCView } from './engine';
import { guide, guideSeen } from './guide';
import { wordList } from './results';
import { play } from './sounds';

type Giver = Extract<OCPriv, { role: 'giver' }>;

const REASON: Record<number, string> = { [R_OK]: 'Glowing', [R_DUP]: 'Out: same clue', [R_SECRET]: 'Out: too close', [R_MULTI]: 'Out: not one word', [R_MANUAL]: 'Out: your team' };
const PHASE_LABEL: Record<OCPub['phase'], string> = { clue: 'Write clues', check: 'Check clues', guess: 'Guess', reveal: 'Result', over: 'The end' };
const PATH_LABEL: Record<LanternState, string> = { w: 'won', l: 'missed', p: 'passed', b: 'lost', now: 'now', todo: 'to come' };
/** The jar opens by itself after this long, so nobody is stuck on it. */
const JAR_MS = 3500;

const plural = (k: number, one: string, many = `${one}s`): string => `${k} ${k === 1 ? one : many}`;

/** The secret word under a flap: tap to look, tap to hide. While shut, the word is not on the page at all. */
class Peek {
  private text = h('span', { class: 'oc-peek-text' });
  private tip = h('span', { class: 'oc-peek-tip' });
  readonly el = h('button', { class: 'oc-peek', attrs: { type: 'button' }, on: { click: () => (play('tap'), this.toggle()) } }, this.text, this.tip);
  private word = '';
  private open = false;

  set(word: string): void {
    this.word = word;
    this.sync();
  }
  toggle(force?: boolean): void {
    this.open = force ?? !this.open;
    this.sync();
  }
  private sync(): void {
    this.el.classList.toggle('open', this.open);
    this.el.setAttribute('aria-expanded', String(this.open));
    this.text.textContent = this.open ? this.word : 'Tap to see the secret word';
    this.tip.textContent = this.open ? 'Hide' : 'Look';
  }
}

/** All clues of a card with their state. Tiles stay put while people switch clues on and off. */
class ClueList {
  readonly el = h('div', { class: 'oc-clues', attrs: { role: 'list' } });
  private key = '';
  private tiles: { el: HTMLElement; state: HTMLElement; btn: HTMLButtonElement | null }[] = [];

  constructor(private players: PlayerInfo[], private onTap: (r: ClueRow) => void) {}

  update(rows: ClueRow[], opts: { key: string; viewer: Seat | null; tappable: boolean }): void {
    // Clues that went out by themselves come last, twins next to each other.
    const auto = (r: ClueRow) => r.r !== R_OK && r.r !== R_MANUAL;
    const list = [...rows].sort((a, b) => Number(auto(a)) - Number(auto(b)) || (auto(a) ? a.r - b.r || Number(sameFirst(rows, a)) - Number(sameFirst(rows, b)) : 0) || a.s - b.s || a.i - b.i);
    const key = `${opts.key}|${opts.tappable}|${opts.viewer}|${list.map((r) => `${r.s}.${r.i}`).join()}`;
    if (key !== this.key) {
      const calm = this.key.startsWith(`${opts.key}|`);
      this.key = key;
      this.el.classList.toggle('many', list.length > 5);
      this.el.classList.toggle('calm', calm);
      this.tiles = list.map((r, k) => this.tile(r, k, opts));
      this.el.replaceChildren(...this.tiles.map((t) => t.el));
    }
    list.forEach((r, k) => {
      const t = this.tiles[k]!;
      const out = r.r !== R_OK;
      t.el.classList.toggle('out', out);
      t.el.classList.toggle('twin', r.r === R_DUP);
      const label = REASON[r.r] ?? '';
      if (t.state.textContent !== label) t.state.textContent = label;
      if (t.btn) {
        t.btn.textContent = out ? 'Light again' : 'Put out';
        t.btn.setAttribute('aria-label', `${out ? 'Light again' : 'Put out'}: ${r.t}`);
        t.btn.onclick = () => this.onTap(r);
      }
    });
  }

  private tile(r: ClueRow, k: number, opts: { viewer: Seat | null; tappable: boolean }): { el: HTMLElement; state: HTMLElement; btn: HTMLButtonElement | null } {
    const state = h('span', { class: 'oc-state' });
    const btn = opts.tappable && (r.r === R_OK || r.r === R_MANUAL) ? h('button', { class: 'oc-toggle', attrs: { type: 'button' } }) : null;
    const who = r.s === opts.viewer ? 'You' : (this.players[r.s]?.name ?? '?');
    const el = h(
      'div',
      { class: 'oc-tile', attrs: { role: 'listitem' } },
      firefly(),
      h('span', { class: 'oc-tile-main' }, h('span', { class: 'oc-tile-word' }, h('span', { text: r.t })), h('span', { class: 'oc-tile-by' }, h('span', { class: 'oc-tile-who', text: who }), state)),
      btn,
    );
    el.style.setProperty('--k', String(Math.min(k, 14)));
    el.style.setProperty('--dir', k % 2 ? '-1' : '1');
    return { el, state, btn };
  }
}

/** Index of the first clue with the same text: keeps twins side by side. */
const sameFirst = (rows: ClueRow[], r: ClueRow): number => rows.findIndex((x) => sameClue(x.t, r.t));

/** The clue givers and how far each one is: a firefly rises from a name when a clue is in. */
class ReadyList {
  readonly el = h('ul', { class: 'oc-ready', attrs: { 'aria-label': 'Clue givers' } });
  private key = '';
  private many = false;
  private items = new Map<Seat, { el: HTMLElement; text: HTMLElement }>();

  constructor(private players: PlayerInfo[], private me: Seat | null) {}

  update(pub: OCPub): void {
    const seats = writers(pub).sort((a, b) => a - b);
    const key = seats.join();
    if (key !== this.key) {
      this.key = key;
      this.items.clear();
      for (const s of seats) {
        const text = h('span', { class: 'oc-ready-state' });
        const name = this.players[s]?.name ?? '?';
        this.items.set(s, { text, el: h('li', { class: 'oc-ready-item' }, avatar(name, s, 'sm'), h('span', { class: 'oc-ready-name', text: s === this.me ? 'You' : name }), text, firefly()) });
      }
      this.many = seats.length > 6;
      this.el.classList.toggle('many', this.many);
      this.el.replaceChildren(...[...this.items.values()].map((x) => x.el));
    }
    for (const [s, it] of this.items) {
      const n = pub.submitted[s] ?? 0;
      const done = pub.phase === 'check' ? !!pub.ok[s] : n >= pub.per;
      it.el.classList.toggle('done', done);
      const long = done ? '✓ ready' : pub.phase === 'check' ? 'checking' : pub.per > 1 ? `${n} of ${pub.per}` : 'writing';
      // A crowd gets marks only, so that names fit; the words stay for screen readers.
      const text = !this.many ? long : done ? '✓' : pub.phase === 'clue' && n > 0 ? '½' : '…';
      if (it.text.textContent !== text) it.text.textContent = text;
      if (this.many) it.text.setAttribute('aria-label', long);
    }
  }
}

export function createUI(ctx: UICtx<OCAction, OCSettings>): GameUI<OCPub, OCPriv> {
  const scr = new PartyScreen(ctx.mount, { className: 'oc' });
  scr.countdown.onLow = () => ctx.sound('tick');
  const path = h('div', { class: 'oc-path', attrs: { role: 'img' } });
  scr.el.querySelector('.pk-head')!.append(path);
  const passMode = ctx.mode === 'pass';
  const me = ctx.localSeats.length === 1 ? ctx.localSeats[0]! : null;
  const name = (s: Seat) => ctx.players[s]?.name ?? '?';
  const finePointer = window.matchMedia?.('(hover: hover) and (pointer: fine)').matches ?? false;

  const peek = new Peek();
  const ready = new ReadyList(ctx.players, me);
  const clueList = new ClueList(ctx.players, (r) => {
    play('tap');
    ctx.act({ t: 'cancel', seat: r.s, i: r.i, on: r.r === R_OK });
  });
  const waitJar = jar(0);
  const hint = h('p', { class: 'oc-hint', attrs: { 'aria-live': 'polite' } });
  const checkNote = h('p', { class: 'oc-tip' });

  // ---- text boxes -------------------------------------------------------------------------------
  let curWord = '';
  let curMine: string[] = [];
  const HINT = 'One word. If someone writes the same, both go dark.';
  const clueProblem = (t: string): string | null => {
    if (/\s/.test(t.trim())) return 'One word only, no spaces.';
    if (curWord && tooClose(t, curWord)) return 'Too close to the secret word.';
    if (curMine.some((c) => sameClue(c, t))) return 'You already sent that one. Think of another.';
    return null;
  };
  const setHint = (text: string, bad = false) => {
    if (hint.textContent !== text) hint.textContent = text;
    hint.classList.toggle('bad', bad);
  };
  const clueEntry = new TextEntry({
    max: MAX_CLUE,
    placeholder: 'One word',
    submitText: 'Send',
    clearOnSubmit: false,
    onSubmit: (t) => {
      const bad = clueProblem(t);
      if (bad) {
        setHint(bad, true);
        ctx.sound('error');
        return;
      }
      ctx.act({ t: 'clue', text: t });
    },
  });
  clueEntry.input.addEventListener('input', () => {
    const v = clueEntry.value;
    const bad = v ? clueProblem(v) : null;
    setHint(bad ?? HINT, !!bad);
  });
  const guessEntry = new TextEntry({ max: MAX_GUESS, placeholder: 'Your guess', submitText: 'Guess', onSubmit: (t) => ctx.act({ t: 'guess', text: t }) });

  // ---- phone keyboard: keep the input and its button above it -------------------------------------
  const vv = window.visualViewport;
  const onViewport = () => {
    if (!vv) return;
    const kb = vv.scale > 1.05 ? 0 : Math.max(0, window.innerHeight - vv.height);
    const open = kb > 120;
    scr.el.classList.toggle('kb', open);
    scr.el.style.setProperty('--kb', open ? `${Math.round(kb)}px` : '0px');
  };
  vv?.addEventListener('resize', onViewport);
  onViewport();

  // ---- keyed slots: rebuilt only when what they show changes ----------------------------------------
  const keys = { prompt: '', body: '', foot: '' };
  const slot = (which: keyof typeof keys, key: string, build: () => (HTMLElement | null)[]): boolean => {
    if (keys[which] === key) return false;
    keys[which] = key;
    const nodes = build();
    if (which === 'prompt') scr.setPrompt(...nodes);
    else if (which === 'foot') scr.setFooter(...nodes);
    else {
      scr.setBody(...nodes);
      scr.body.scrollTop = 0;
    }
    return true;
  };
  const say = (title: string, text = '', cls = ''): HTMLElement => h('div', { class: `oc-say ${cls}`.trim() }, h('h3', { text: title }), text ? h('p', { text }) : null);

  let jarTimer: ReturnType<typeof setTimeout> | null = null;
  const stopJar = () => {
    if (jarTimer) clearTimeout(jarTimer);
    jarTimer = null;
  };
  let entryKey = '';
  let phaseKey = '';
  let pathKey = '';
  let sent = 0;
  let allReady = 0;

  function renderPath(pub: OCPub): void {
    const st: LanternState[] = Array.from({ length: pub.cards }, (_, j) => pub.history[j]?.r ?? (j === pub.pos && pub.phase !== 'over' ? 'now' : 'todo'));
    const key = st.join();
    if (key === pathKey) return;
    const old = pathKey.split(',');
    const first = pathKey === '';
    pathKey = key;
    path.replaceChildren(
      ...st.map((x, j) => {
        const el = lantern(x);
        if (!first && old[j] !== x && x !== 'todo') el.classList.add('new');
        return el;
      }),
    );
    path.setAttribute('aria-label', `Cards: ${st.map((x) => PATH_LABEL[x]).join(', ')}`);
  }

  /** What the guesser sees: a jar to open, then the lights that are left. */
  function guessBody(clues: string[], live: boolean): HTMLElement[] {
    const wall = h('div', { class: `oc-wall${clues.length > 6 ? ' many' : ''}` });
    const j = jar(clues.length);
    const btn = h('button', { class: 'oc-openjar', attrs: { type: 'button' } }, j, h('span', { class: 'oc-openjar-text', text: 'Open the jar' }));
    const box = h('div', { class: 'oc-guess' }, wall, btn);
    const open = (quiet = false) => {
      stopJar();
      if (box.classList.contains('open')) return;
      box.classList.add('open');
      btn.disabled = true;
      wall.replaceChildren(
        ...(clues.length
          ? clues.map((t, i) => {
              const el = h('span', { class: 'oc-light' }, firefly(), h('span', { class: 'oc-light-word', text: t }));
              el.style.setProperty('--k', String(i));
              return el;
            })
          : [note('Every clue went out. Take a wild guess, or pass.')]),
      );
      if (!quiet) {
        play('jar');
        play('lights', clues.length);
      }
    };
    if (live) {
      btn.addEventListener('click', () => open());
      jarTimer = setTimeout(() => open(), JAR_MS);
    } else open(true);
    return [box];
  }

  function resetEntries(key: string): void {
    if (key === entryKey) return;
    entryKey = key;
    peek.toggle(passMode); // the curtain already keeps others out
    clueEntry.clear();
    guessEntry.clear();
    sent = -1;
    setHint(HINT);
  }

  function phaseSounds(pub: OCPub): void {
    const pk = `${pub.history.length}:${pub.pos}:${pub.phase}`;
    if (pk === phaseKey) return;
    phaseKey = pk;
    allReady = pub.submitted.reduce((a, b) => a + b, 0);
    if (pub.phase === 'check') play('check');
    else if (pub.phase === 'reveal' && pub.reveal) play(pub.reveal.res === 'w' ? 'lantern' : 'dark');
    else if (pub.phase === 'over') play('garden', pub.won);
  }

  function render(view: OCView, viewer: Seat | null, canAct: boolean): void {
    const { pub, priv } = view;
    const giver: Giver | null = priv?.role === 'giver' ? priv : null;
    const amGuesser = viewer !== null && viewer === pub.guesser;
    const gName = name(pub.guesser);
    const card = `${pub.history.length}:${pub.guesser}`;
    const base = `${card}:${viewer}:${pub.phase}`;
    const last = pub.history.length >= pub.cards;

    if (pub.phase !== 'guess' || !amGuesser) stopJar();
    phaseSounds(pub);
    renderPath(pub);
    if (pub.phase === 'clue' || passMode) resetEntries(`${card}:${viewer}${pub.phase === 'guess' ? 'g' : ''}`);
    curWord = giver?.word ?? '';
    curMine = giver?.mine ?? [];
    if (giver) peek.set(giver.word);

    scr.setHeader(pub.phase === 'over' ? 'Match over' : `Card ${Math.min(pub.pos + 1, pub.cards)} of ${pub.cards}`, PHASE_LABEL[pub.phase]);
    scr.countdown.sync(pub.timer ? pub.timer.n : null, pub.timer?.limitMs ?? 0);
    scr.el.dataset.phase = pub.phase;
    scr.el.dataset.role = amGuesser ? 'guesser' : giver ? 'giver' : 'all';

    const total = pub.submitted.reduce((a, b) => a + b, 0);
    if (pub.phase === 'clue' || pub.phase === 'check') {
      ready.update(pub);
      setJar(waitJar, total);
      if (pub.phase === 'clue' && total > allReady && !passMode) play('ready');
      allReady = total;
      const all = writers(pub);
      const n = pub.phase === 'clue' ? all.filter((s) => pub.submitted[s]! >= pub.per).length : pub.ok.filter(Boolean).length;
      const text = `${n} of ${pub.phase === 'clue' ? all.length : pub.need} ready`;
      if (checkNote.textContent !== text) checkNote.textContent = text;
    }

    switch (pub.phase) {
      case 'clue': {
        if (!giver) {
          slot('prompt', base, () => [amGuesser ? say('You guess this one', 'The others are writing clues for you. No peeking at their phones!') : say(`${gName} guesses this one`, 'The others are writing clues.')]);
          const g = amGuesser && !guideSeen();
          slot('body', `${base}:${g}`, () => [g ? guide(() => undefined) : null, h('div', { class: 'oc-jarwrap' }, waitJar), checkNote, ready.el]);
          slot('foot', base, () => []);
          return;
        }
        const mine = giver.mine;
        if (sent !== mine.length) {
          // My clue has landed (or a new card began): clear the box for the next one.
          if (sent >= 0 && mine.length > sent) play('send');
          sent = mine.length;
          clueEntry.clear();
          setHint(HINT);
        }
        const doneW = mine.length >= pub.per;
        const what = doneW ? (pub.per > 1 ? 'Both clues sent' : 'Clue sent') : pub.per > 1 ? `Clue ${mine.length + 1} of 2 for ${gName}` : `Your clue for ${gName}`;
        slot('prompt', `${base}:${what}`, () => [h('div', { class: 'oc-task' }, h('h3', { text: what }), peek.el)]);
        const g = doneW && !passMode && !guideSeen();
        const fresh = slot('body', `${base}:${mine.join(' ')}:${doneW}:${g}`, () => {
          const flies = mine.map((c) => h('span', { class: 'oc-light mine' }, firefly(), h('span', { class: 'oc-light-word', text: c })));
          if (!doneW) return [clueEntry.el, hint, flies.length ? h('div', { class: 'oc-mine' }, ...flies) : null, passMode ? null : ready.el];
          return [h('div', { class: 'oc-mine big' }, ...flies), passMode ? note('Glowing in the jar.') : checkNote, g ? guide(() => undefined) : null, passMode ? null : ready.el];
        });
        clueEntry.setDisabled(!canAct);
        if (fresh && !doneW && finePointer && canAct) clueEntry.focus();
        slot('foot', base, () => []);
        return;
      }

      case 'check': {
        if (!giver) {
          slot('prompt', base, () => [say(amGuesser ? 'Almost your turn' : `${gName} guesses next`, 'The others are checking the clues. Twins go dark.')]);
          slot('body', base, () => [h('div', { class: 'oc-jarwrap' }, waitJar), checkNote, ready.el]);
          slot('foot', base, () => []);
          return;
        }
        const lit = giver.rows.filter((r) => r.r === R_OK).length;
        clueList.update(giver.rows, { key: `${card}:check`, viewer: passMode ? null : viewer, tappable: canAct });
        slot('prompt', `${base}:${lit}`, () => [h('div', { class: 'oc-task slim' }, h('h3', { text: `${lit} of ${giver.rows.length} glowing` }), peek.el)]);
        slot('body', base, () => [clueList.el]);
        const have = pub.ok.filter(Boolean).length;
        const more = scr.body.scrollHeight > scr.body.clientHeight + 20 ? ` Scroll to see all ${giver.rows.length}.` : '';
        slot('foot', `${base}:${canAct}:${have}:${more}`, () => [
          h('p', { class: 'oc-tip', text: passMode ? `Everyone except ${gName}: look together. Put out clues that are nearly the same.${more}` : `Nearly the same, or a translation? Put it out.${more}` }),
          canAct ? bigButton('Looks good', () => ctx.act({ t: 'ok' }), { variant: 'primary', sub: passMode ? `then pass the phone to ${gName}` : `${have} of ${pub.need} ready` }) : note(`You are ready. ${have} of ${pub.need} so far.`),
        ]);
        return;
      }

      case 'guess': {
        if (amGuesser) {
          const clues = priv?.role === 'guesser' ? priv.clues : [];
          slot('prompt', base, () => [say('What is the word?', clues.length ? `${plural(clues.length, 'clue is', 'clues are')} still glowing.` : 'No clue is left.', 'slim')]);
          slot('body', base, () => (stopJar(), guessBody(clues, canAct)));
          slot('foot', `${base}:${canAct}`, () =>
            canAct ? [guessEntry.el, h('div', { class: 'oc-passrow' }, h('span', { text: 'Wrong: this card and the next are lost.' }), h('button', { class: 'btn small', text: 'Pass, lose only this', attrs: { type: 'button' }, on: { click: () => ctx.act({ t: 'pass' }) } }))] : [],
          );
          return;
        }
        if (giver) {
          clueList.update(giver.rows, { key: `${card}:check`, viewer: passMode ? null : viewer, tappable: false });
          slot('prompt', base, () => [h('div', { class: 'oc-task' }, h('h3', { text: `${gName} is guessing. No hints!` }), peek.el)]);
          slot('body', base, () => [clueList.el]);
        } else {
          slot('prompt', base, () => [say(`${gName} is guessing`, `${plural(pub.survivors ?? 0, 'clue is', 'clues are')} still glowing.`)]);
          slot('body', base, () => [h('div', { class: 'oc-jarwrap' }, jar(pub.survivors ?? 0))]);
        }
        slot('foot', base, () => []);
        return;
      }

      case 'reveal': {
        const r = pub.reveal;
        if (!r) return;
        const who = r.guesser === me ? 'You' : name(r.guesser);
        const title = r.res === 'w' ? 'Lantern lit!' : r.res === 'p' ? 'Passed' : 'Not this one';
        const line = r.res === 'w' ? `${who} got it.` : r.res === 'p' ? `${who} passed. This card is lost.` : `${who} said "${r.guess ?? ''}". This card is lost${r.burned ? `, and the next one too: ${r.burned}` : ''}.`;
        slot('prompt', base, () => [
          h('div', { class: `oc-result ${r.res}` }, lantern(r.res), h('div', { class: 'oc-result-text' }, h('span', { class: 'oc-result-title', text: title }), h('b', { class: 'oc-result-word', text: r.word }), h('p', { text: line }))),
        ]);
        clueList.update(r.clues, { key: `${card}:reveal`, viewer: passMode ? null : viewer, tappable: false });
        slot('body', base, () => [r.clues.length ? clueList.el : note('Nobody wrote a clue.')]);
        const seat = passMode ? ctx.localSeats[0] : undefined;
        const can = passMode || (viewer !== null && canAct);
        slot('foot', `${base}:${can}`, () => [can ? bigButton(last ? 'See the garden' : 'Next card', () => ctx.act({ t: 'next' }, seat), { variant: 'primary' }) : null]);
        return;
      }

      case 'over': {
        slot('prompt', base, () => [say(pub.aborted ? 'The match stopped early' : `${pub.won} of ${pub.cards} lanterns lit`, pub.aborted ? 'Too few players were left.' : rating(pub.won, pub.cards))]);
        slot('body', base, () => [garden(pub.history, pub.cards), wordList(pub.history, ctx.players)]);
        slot('foot', base, () => []);
        return;
      }
    }
  }

  return {
    update: render,
    destroy() {
      stopJar();
      vv?.removeEventListener('resize', onViewport);
      scr.destroy();
    },
  };
}
