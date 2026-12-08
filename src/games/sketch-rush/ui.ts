/**
 * Sketch Rush UI (party kit). Persistent widgets: the DrawPad (drawer), a SketchView (everyone else), the guess box
 * and the feed. Sections of the screen are only replaced when their "key" changes, so typing, focus and the canvases
 * survive the frequent updates while strokes stream in.
 *
 * Drawer: every finished stroke is sent as one action (`stroke`, with its index on the pad), undo / clear as
 * `undo` with the new stroke count. If an action got lost (big rooms are best-effort) the pad re-sends what the
 * public view is missing, at most every 2 s. The canvas is square (logical 1024 x 1024) so every phone sees the
 * same picture; touch-action is off on it (no page scroll while drawing) and big contact areas (palms) are ignored.
 */
import { burstConfetti, bigButton, injectStyle, note, PartyScreen, promptCard, scoreboard, seatColor, TextEntry, VoteGrid, avatar } from '../../party/kit';
import { decodeStrokes, DrawPad, encodeStrokes, SketchView, type Stroke } from '../../party/draw';
import { h } from '../../ui/dom';
import { toast } from '../../ui/toast';
import type { GameUI, Seat, UICtx } from '../types';
import { GUESS_MAX, MAX_PUB_STROKES, STROKE_CHARS, type SRAction, type SRPriv, type SRPub, type SRSettings, type SRView } from './engine';

const CSS = `
.sr button { touch-action: manipulation; }
.sr .pk-body { overscroll-behavior: contain; }
.sr .sr-lay { display: flex; flex-direction: column; align-items: center; gap: 8px; width: 100%; }
.sr .pk-sketch { margin: 0 auto; }
.sr .pk-canvas { -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
.sr .sr-view .pk-canvas { box-shadow: 0 4px 0 rgba(8, 0, 30, .5); }
.sr.sr-me-drawing .pk-drawpad { max-width: min(100%, 58dvh); }
.sr .sr-wordbar { display: flex; align-items: center; justify-content: center; gap: 8px; flex-wrap: wrap; width: 100%; }
.sr .sr-word { font-family: var(--font-display); font-weight: 900; font-size: 1.35rem; padding: 4px 14px; border-radius: 999px; background: var(--panel-solid); border: 3px solid var(--accent); letter-spacing: .03em; }
.sr .sr-chip { font-weight: 800; font-size: .85rem; padding: 3px 10px; border-radius: 999px; background: var(--panel); color: var(--dim); }
.sr .sr-chip.warn { background: var(--danger); color: #2b0009; }
.sr .sr-mask { display: flex; flex-wrap: wrap; justify-content: center; align-items: flex-end; gap: 5px; font-family: var(--font-display); font-weight: 900; font-size: 1.35rem; min-height: 1.8em; }
.sr .sr-ch { display: inline-block; width: 1.05em; text-align: center; border-bottom: 3px solid var(--text); line-height: 1.25; }
.sr .sr-ch.sp { width: .7em; border-bottom-color: transparent; }
.sr .sr-ch.hint { color: var(--accent); border-bottom-color: var(--accent); animation: pop-in .35s cubic-bezier(.2, 1.4, .5, 1); }
.sr .sr-len { font-size: .8rem; color: var(--dim); font-weight: 800; margin-left: 6px; align-self: center; }
.sr .sr-who { display: flex; align-items: center; justify-content: center; gap: 8px; font-weight: 800; }
.sr .sr-feed { list-style: none; margin: 0; padding: 0; width: 100%; display: flex; flex-direction: column; gap: 4px; max-height: 24dvh; min-height: 40px; overflow-y: auto; overscroll-behavior: contain; }
.sr .sr-feed:empty::before { content: 'Guesses appear here'; color: var(--dim); font-weight: 600; text-align: center; padding: 8px; }
.sr .sr-feed li { padding: 4px 12px; border-radius: 12px; background: var(--panel); font-weight: 600; overflow-wrap: anywhere; animation: sr-in .2s ease-out; }
.sr .sr-feed li b { color: var(--ink); margin-right: 6px; }
.sr .sr-feed li.ok { background: rgba(59, 191, 92, .22); color: var(--good); font-weight: 900; }
.sr .sr-ticker { display: flex; gap: 6px; overflow: hidden; width: 100%; justify-content: center; flex-wrap: wrap; max-height: 64px; }
.sr .sr-ticker span { font-size: .85rem; font-weight: 700; padding: 3px 10px; border-radius: 999px; background: var(--panel); white-space: nowrap; max-width: 46%; overflow: hidden; text-overflow: ellipsis; animation: sr-in .2s ease-out; }
.sr .sr-ticker span.ok { background: rgba(59, 191, 92, .25); color: var(--good); }
.sr .sr-choices .pk-vote { min-height: 64px; }
.sr .sr-choices .pk-vote-label { font-size: 1.2rem; font-weight: 900; }
.sr .sr-reveal .pk-prompt-main { animation: sr-zoom .5s cubic-bezier(.2, 1.5, .4, 1); }
.sr .sr-small .pk-sketch { max-width: min(100%, 34dvh); }
.sr .sr-got { text-align: center; font-weight: 900; color: var(--good); font-size: 1.1rem; padding: 10px; border-radius: 16px; background: rgba(59, 191, 92, .15); }
@keyframes sr-in { from { opacity: 0; transform: translateY(6px); } }
@keyframes sr-zoom { from { transform: scale(.4); opacity: 0; } }
`;

export function createUI(ctx: UICtx<SRAction, SRSettings>): GameUI<SRPub, SRPriv> {
  injectStyle('sketch-rush', CSS);
  const players = ctx.players;
  const name = (s: Seat) => players[s]?.name ?? '?';
  const scr = new PartyScreen(ctx.mount, { className: 'sr' });
  scr.countdown.onLow = () => ctx.sound('tick');

  // ---- persistent widgets ----
  const view = new SketchView('sr-view');
  let sentLen = 0;
  /** Last time we sent a drawing action (resync waits 2 s after it). */
  let lastFix = 0;
  /** The drawer touched the pad this turn (then never overwrite it from the public view). */
  let touched = false;
  let padOn: boolean | null = null;
  const enablePad = (on: boolean) => {
    if (padOn === on) return;
    padOn = on;
    pad.setEnabled(on);
  };
  const pad = new DrawPad({
    maxStrokes: MAX_PUB_STROKES,
    // Leave room for per-stroke encoding overhead so the host never refuses a stroke the pad accepted.
    maxChars: STROKE_CHARS - 1200,
    onStroke: (st) => {
      const i = pad.strokesNow.length - 1;
      touched = true;
      lastFix = performance.now();
      ctx.act({ t: 'stroke', i, d: encodeStrokes([st]) });
      ctx.sound('pen');
    },
    onChange: (strokes) => {
      touched = true;
      if (strokes.length < sentLen) {
        lastFix = performance.now();
        ctx.act({ t: 'undo', k: strokes.length });
      }
      sentLen = strokes.length;
      syncPadNote();
    },
  });
  // Palm rejection: ignore big touch contacts, and touches altogether once a pen has been used.
  let penSeen = false;
  const palm = (e: PointerEvent) => {
    if (e.pointerType === 'pen') penSeen = true;
    if (e.pointerType === 'touch' && (penSeen || e.width > 48 || e.height > 48)) {
      e.stopPropagation();
      e.preventDefault();
    }
  };
  pad.el.addEventListener('pointerdown', palm, { capture: true });
  // Never let a touch on the canvas scroll or zoom the page (belt and braces next to touch-action: none).
  const noScroll = (e: TouchEvent) => {
    if (e.target === pad.canvas) e.preventDefault();
  };
  pad.el.addEventListener('touchmove', noScroll, { passive: false });

  const padWord = h('span', { class: 'sr-word' });
  const padChip = h('span', { class: 'sr-chip' });
  const ticker = h('div', { class: 'sr-ticker', attrs: { 'aria-live': 'polite' } });
  const drawLay = h('div', { class: 'sr-lay' }, h('div', { class: 'sr-wordbar' }, h('span', { class: 'sr-chip', text: 'Draw' }), padWord, padChip), pad.root, ticker);

  const maskEl = h('div', { class: 'sr-mask', attrs: { 'aria-label': 'The word' } });
  const whoEl = h('div', { class: 'sr-who' });
  const feedEl = h('ol', { class: 'sr-feed', attrs: { 'aria-live': 'polite' } });
  const guessLay = h('div', { class: 'sr-lay' }, maskEl, view.el, whoEl, feedEl);
  const entry = new TextEntry({ max: GUESS_MAX, placeholder: 'Type your guess…', submitText: 'Guess', onSubmit: (g) => ctx.act({ t: 'guess', g }) });

  // ---- keyed sections ----
  let keys = { prompt: '', body: '', foot: '' };
  const prompt = (key: string, make: () => HTMLElement | null) => {
    if (keys.prompt === key) return;
    keys.prompt = key;
    const el = make();
    scr.setPrompt(el);
  };
  const body = (key: string, ...nodes: (HTMLElement | null)[]) => {
    if (keys.body === key) return;
    keys.body = key;
    scr.setBody(...nodes);
  };
  const foot = (key: string, make: () => (HTMLElement | null)[]) => {
    if (keys.foot === key) return;
    keys.foot = key;
    scr.setFooter(...make());
  };

  // ---- strokes ----
  const decoded = new Map<string, Stroke>();
  const strokesOf = (list: string[]): Stroke[] => {
    const out: Stroke[] = [];
    for (const d of list) {
      let st = decoded.get(d);
      if (!st) {
        const r = decodeStrokes(d, { maxStrokes: 1 });
        if (!r || r.length !== 1) continue;
        st = r[0]!;
        decoded.set(d, st);
      }
      out.push(st);
    }
    return out;
  };

  let pubFull = false;
  function syncPadNote(): void {
    const full = pubFull || encodeStrokes(pad.strokesNow).length > STROKE_CHARS - 1600 || pad.strokesNow.length >= MAX_PUB_STROKES - 1;
    if (full) {
      padChip.textContent = 'Canvas full: undo or clear';
      padChip.classList.add('warn');
    } else {
      padChip.classList.remove('warn');
      padChip.textContent = guessNote;
    }
  }
  let guessNote = '';

  // ---- local memory between updates ----
  let turnKey = '';
  let lastFeedN = -1;
  let lastClose = 0;
  let gotIt = false;
  let celebrated = '';

  function renderMask(mask: string, wordLen: number): void {
    const prev = maskEl.dataset.m ?? '';
    if (prev === mask) return;
    maskEl.dataset.m = mask;
    const chars = Array.from(mask);
    const prevChars = Array.from(prev);
    maskEl.replaceChildren(
      ...chars.map((c, i) => {
        const sp = c === ' ';
        const hint = c !== '_' && !sp && /[\p{L}\p{N}]/u.test(c);
        const el = h('span', { class: `sr-ch${sp ? ' sp' : ''}${hint ? ' hint' : ''}`, text: c === '_' || sp ? ' ' : c });
        if (hint && prevChars[i] === c) el.style.animation = 'none';
        return el;
      }),
      h('span', { class: 'sr-len', text: `${wordLen}` }),
    );
  }

  function renderFeed(pub: SRPub, viewer: Seat | null): void {
    if (pub.feedN === lastFeedN) return;
    const fresh = lastFeedN < 0 ? 0 : Math.min(pub.feed.length, pub.feedN - lastFeedN);
    lastFeedN = pub.feedN;
    const atBottom = feedEl.scrollHeight - feedEl.scrollTop - feedEl.clientHeight < 40;
    feedEl.replaceChildren(
      ...pub.feed.map((f) => {
        const li = h('li', { class: f.ok ? 'ok' : '' }, f.ok ? `🎉 ${name(f.s)} got it!` : h('b', { text: name(f.s) }), f.ok ? null : f.g ?? '');
        li.style.setProperty('--ink', seatColor(f.s));
        return li;
      }),
    );
    if (atBottom || fresh) feedEl.scrollTop = feedEl.scrollHeight;
    ticker.replaceChildren(...pub.feed.slice(-4).map((f) => h('span', { class: f.ok ? 'ok' : '', text: f.ok ? `✓ ${name(f.s)}` : `${name(f.s)}: ${f.g ?? ''}` })));
    // Sounds for fresh entries.
    const news = pub.feed.slice(pub.feed.length - fresh);
    if (news.some((f) => f.ok && f.s !== viewer)) ctx.sound('chip');
    else if (news.some((f) => !f.ok && f.s === viewer)) ctx.sound('miss');
  }

  function render(v: SRView, viewer: Seat | null, canAct: boolean): void {
    const { pub, priv } = v;
    const me = viewer;
    const amDrawer = me !== null && me === pub.drawer && !pub.gone[me];
    const tk = `${pub.round}:${pub.turn}:${pub.drawer}`;
    if (tk !== turnKey) {
      turnKey = tk;
      lastFeedN = -1;
      lastClose = priv?.close?.n ?? 0;
      gotIt = false;
      decoded.clear();
      pad.setStrokes([]);
      sentLen = 0;
      touched = false;
      view.set([]);
      maskEl.dataset.m = '';
      if (pub.phase === 'pick') ctx.sound('turn');
    }
    scr.el.classList.toggle('sr-me-drawing', amDrawer && pub.phase === 'draw');
    scr.setHeader(`Round ${pub.round} of ${pub.rounds}`, pub.phase === 'over' ? 'Game over' : `Turn ${pub.turn} of ${pub.turns}`);
    scr.countdown.sync(pub.timer ? pub.timer.n : null, pub.timer?.limitMs ?? 0);
    const live = pub.gone.filter((g) => !g).length;

    switch (pub.phase) {
      case 'pick': {
        enablePad(false);
        if (amDrawer && priv?.choices) {
          const choices = priv.choices;
          prompt(`pick-me:${tk}`, () => promptCard('Your turn to draw!', 'Pick a word', { sub: 'Only you can see these. No letters or numbers in your drawing!', tone: 'secret' }));
          body(`pick-me:${tk}:${choices.join('|')}`, choiceGrid(choices));
          foot('none', () => []);
        } else {
          prompt(`pick:${tk}`, () => promptCard('Next up', h('span', { class: 'sr-who' }, avatar(name(pub.drawer), pub.drawer, 'lg'), name(pub.drawer)), { sub: 'is choosing a word to draw…' }));
          body(`pick:${tk}`, scoreboard(players, pub.scores, { limit: 10, me }));
          foot('none', () => []);
        }
        return;
      }

      case 'draw': {
        renderFeed(pub, me);
        const got = pub.guessed.filter((g) => g >= 0).length;
        if (amDrawer) {
          enablePad(true);
          if (priv?.word && padWord.textContent !== priv.word) padWord.textContent = priv.word;
          // Reconnected mid-turn: start from what everyone sees.
          if (!touched && pad.strokesNow.length === 0 && pub.strokes.length > 0) {
            touched = true;
            pad.setStrokes(strokesOf(pub.strokes));
            sentLen = pad.strokesNow.length;
          }
          resync(pub);
          pubFull = pub.full;
          guessNote = `${got} of ${live - 1} guessed`;
          syncPadNote();
          prompt('none', () => null);
          body(`draw-me:${tk}`, drawLay);
          foot('none', () => []);
          return;
        }
        enablePad(false);
        // The reveal screen borrows the sketch view: put it back.
        if (view.el.parentElement !== guessLay) guessLay.insertBefore(view.el, whoEl);
        view.set(strokesOf(pub.strokes));
        const word = priv?.word;
        renderMask(word ?? pub.mask ?? '', Array.from((pub.mask ?? '').replace(/[^\p{L}\p{N}]/gu, '')).length);
        whoEl.replaceChildren(avatar(name(pub.drawer), pub.drawer, 'sm'), h('span', { text: `${name(pub.drawer)} is drawing · ${got} of ${live - 1} got it` }));
        prompt('none', () => null);
        body(`draw:${tk}`, guessLay);
        // Private near miss.
        if (priv?.close && priv.close.n !== lastClose) {
          lastClose = priv.close.n;
          toast(`“${priv.close.g}” is so close!`, { color: 'var(--accent)' });
          ctx.sound('flip');
        }
        if (me === null) foot('spect', () => [note('Spectating: you can guess next match')]);
        else if (word) {
          if (!gotIt) {
            gotIt = true;
            ctx.sound('win');
            burstConfetti(scr.el, { count: 40 });
          }
          foot(`got:${tk}`, () => [h('div', { class: 'sr-got', text: `You got it! It's “${word}”` })]);
        } else {
          entry.setDisabled(!canAct);
          foot('entry', () => [entry.el]);
        }
        return;
      }

      case 'reveal':
      case 'over': {
        enablePad(false);
        const r = pub.result;
        view.set(strokesOf(pub.strokes));
        if (pub.phase === 'over') {
          const top = Math.max(0, ...pub.scores);
          const winners = top > 0 ? pub.scores.map((s, i) => (s === top ? i : -1)).filter((i) => i >= 0) : [];
          prompt('over', () => promptCard('Game over', winners.length ? `${winners.map(name).join(' & ')} win${winners.length === 1 ? 's' : ''}!` : 'Nobody scored', { sub: r ? `The last word was “${r.word}”` : undefined, tone: 'good' }));
          body('over', scoreboard(players, pub.scores, { me, limit: 50 }));
          foot('none', () => []);
          if (celebrated !== 'over') {
            celebrated = 'over';
            burstConfetti(scr.el);
            ctx.sound(me !== null && winners.includes(me) ? 'win' : 'deal');
          }
          return;
        }
        if (!r) return;
        const right = pub.guessed.filter((g) => g >= 0).length;
        const sub = r.why === 'left' ? `${name(r.drawer)} left the game` : r.why === 'all' ? 'Everybody got it!' : right ? `Time's up: ${right} of ${live - 1} got it` : "Time's up: nobody got it";
        prompt(`rev:${tk}`, () => {
          const c = promptCard('The word was', r.word, { sub, tone: right ? 'good' : 'bad' });
          c.classList.add('sr-reveal');
          return c;
        });
        const lay = h('div', { class: 'sr-lay sr-small' }, view.el);
        body(`rev:${tk}`, lay, scoreboard(players, pub.scores, { delta: r.delta, me, limit: 12 }));
        foot(`rev:${tk}:${canAct}`, () => [canAct || me !== null ? bigButton('Next', () => ctx.act({ t: 'next' }), { variant: 'primary' }) : null]);
        if (celebrated !== tk) {
          celebrated = tk;
          ctx.sound('flip');
          if (me !== null && (r.delta[me] ?? 0) > 0 && me === r.drawer) burstConfetti(scr.el, { count: 30 });
        }
        return;
      }
    }
  }

  function choiceGrid(choices: string[]): HTMLElement {
    const g = new VoteGrid(players, { onPick: (ids) => ctx.act({ t: 'pick', i: ids[0]! }) });
    g.el.classList.add('sr-choices');
    g.update({ options: choices.map((w, i) => ({ id: i, label: w })), selected: [] });
    return g.el;
  }

  /** Re-send what the host is missing (lost actions in big rooms), at most every 2 s. */
  function resync(pub: SRPub): void {
    const mine = pad.strokesNow;
    const now = performance.now();
    if (pub.strokes.length === mine.length || now - lastFix < 2000) return;
    if (pub.strokes.length < mine.length) {
      if (pub.full) return;
      const i = pub.strokes.length;
      // Only once the pad's stroke has had time to arrive (lastFix doubles as "last sent").
      lastFix = now;
      ctx.act({ t: 'stroke', i, d: encodeStrokes([mine[i]!]) });
    } else {
      lastFix = now;
      ctx.act({ t: 'undo', k: mine.length });
    }
  }

  return {
    update(view, viewer, canAct) {
      render(view, viewer, canAct);
    },
    destroy() {
      pad.el.removeEventListener('pointerdown', palm, { capture: true });
      pad.el.removeEventListener('touchmove', noScroll);
      pad.destroy();
      view.destroy();
      scr.destroy();
      keys = { prompt: '', body: '', foot: '' };
    },
  };
}
