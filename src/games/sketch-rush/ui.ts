/**
 * Sketch Rush UI. One easel that stays on screen for the whole match; the pieces around it are built once and shown or
 * hidden per phase (data-view), so typing, focus and the drawing survive the many updates while lines stream in.
 *
 * Drawer: InkPad + InkLink (src/games/_ink) keep the host's copy up to date, also while a line is being drawn.
 * Everyone else: InkView draws the new part of the picture at the speed it arrives.
 */
import { avatar, PartyScreen, TextEntry } from '../../party/kit';
import { h } from '../../ui/dom';
import { InkLink, inkGap, InkPad, inkSize, InkView, readInk } from '../_ink/ink';
import type { GameUI, Seat, UICtx } from '../types';
import { paintOf, splat } from './art';
import { GUESS_GAP_MS, GUESS_MAX, INK, skipNeed, turnId, type SRAction, type SRPriv, type SRPub, type SRSettings, type SRView } from './engine';
import { guide, guideSeen } from './guide';
import { LOOK } from './look';
import { bestOf, gotText, standings, strokesOf } from './results';
import { play } from './sounds';

type View = 'choose' | 'wait' | 'paint' | 'guess' | 'reveal' | 'over';
const LAST_SECONDS = 10;
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** Fast clicks and taps must not take the focus (and the phone keyboard) away from the guess box. */
const keepFocus = (e: Event): void => e.preventDefault();

export function createUI(ctx: UICtx<SRAction, SRSettings>): GameUI<SRPub, SRPriv> {
  const { players } = ctx;
  const name = (s: Seat) => players[s]?.name ?? '?';
  const scr = new PartyScreen(ctx.mount, { className: 'sr' });
  const el = scr.el;
  let last: SRPub | null = null;
  let me: Seat | null = null;
  let current: View | null = null;
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const later = (ms: number, f: () => void) => {
    const t = setTimeout(() => {
      timers.delete(t);
      f();
    }, ms);
    timers.add(t);
    return t;
  };

  // ---- the easel --------------------------------------------------------------------------------
  const view = new InkView(LOOK);
  let scratchAt = 0;
  const pad = new InkPad(LOOK, {
    limits: INK,
    labels: { thin: 'Thin brush', medium: 'Medium brush', thick: 'Thick brush', clear: 'Clean sheet' },
    onChange: () => {
      link.poke();
      padNote();
    },
    onMove: () => {
      const now = performance.now();
      if (now - scratchAt < 85) return;
      scratchAt = now;
      play('scratch');
    },
    onFull: () => {
      fullUntil = performance.now() + 4000;
      padNote();
      later(4100, padNote);
    },
  });
  const others = Math.max(1, players.length - 1);
  const link: InkLink = new InkLink({
    pull: () => pad.snapshot(),
    send: (m) => ctx.act({ t: 'ink', ...m }),
    gap: () => inkGap(ctx.mode === 'big', others, last ? inkSize(last.strokes, last.live) : 0),
    limits: INK,
  });
  const noteEl = h('div', { class: 'sr-note' });
  const splats = h('div', { class: 'sr-splats', attrs: { 'aria-hidden': 'true' } });
  const paper = h('div', { class: 'sr-paper' }, view.el, pad.el, noteEl);
  const easel = h('div', { class: 'sr-easel' }, paper, h('i', { class: 'sr-clip' }), h('i', { class: 'sr-ledge' }), splats);

  // ---- the word ----------------------------------------------------------------------------------
  const wordMain = h('div', { class: 'sr-word-main' });
  const wordSub = h('div', { class: 'sr-word-sub', attrs: { 'aria-live': 'polite' } });
  const quitBtn = h('button', { class: 'btn small sr-quit', attrs: { type: 'button' }, on: { click: () => quit() } });
  const skipBtn = h('button', { class: 'btn small sr-skip', attrs: { type: 'button' }, on: { pointerdown: keepFocus, mousedown: keepFocus, click: () => skip() } });
  const word = h('div', { class: 'sr-word' }, h('div', { class: 'sr-word-text' }, wordMain, wordSub), quitBtn, skipBtn);

  // ---- beside the easel ----------------------------------------------------------------------------
  const guesses = h('ol', { attrs: { 'aria-live': 'polite', 'aria-label': 'Guesses' } });
  const feed = h('div', { class: 'sr-feed' }, guesses);
  const near = h('p', { class: 'sr-near', attrs: { role: 'status', hidden: '' } });
  const board = h('div', { class: 'sr-board' });
  const side = h('div', { class: 'sr-side' }, pad.tools, feed, near, board);

  // ---- actions --------------------------------------------------------------------------------------
  let nextGuessAt = 0;
  const entry = new TextEntry({
    max: GUESS_MAX,
    placeholder: 'Your guess',
    submitText: 'Guess',
    onSubmit: (g) => {
      near.hidden = true;
      // The host ignores guesses that come faster than this: hold a quick second one back instead of losing it.
      const now = performance.now();
      const wait = Math.max(0, nextGuessAt - now);
      nextGuessAt = now + wait + GUESS_GAP_MS + 80;
      if (wait) later(wait, () => ctx.act({ t: 'guess', g }));
      else ctx.act({ t: 'guess', g });
      play('tap');
    },
  });
  const send = entry.el.querySelector('button');
  send?.addEventListener('mousedown', keepFocus);
  const status = h('p', { class: 'sr-status', attrs: { role: 'status' } });
  const nextBtn = h('button', { class: 'btn big primary', attrs: { type: 'button' }, on: { click: () => ctx.act({ t: 'next' }) } });
  const act = h('div', { class: 'sr-act' }, entry.el, status, nextBtn);

  scr.setBody(word, easel, side, act);

  // ---- phone keyboard: keep the paper and the box above it ------------------------------------------
  const vv = window.visualViewport;
  const onViewport = () => {
    if (!vv) return;
    const kb = vv.scale > 1.05 ? 0 : Math.max(0, window.innerHeight - vv.height);
    const open = kb > 120;
    el.classList.toggle('kb', open);
    el.style.setProperty('--kb', open ? `${Math.round(kb)}px` : '0px');
    if (open) window.scrollTo(0, 0);
  };
  vv?.addEventListener('resize', onViewport);
  onViewport();

  // ---- clock -----------------------------------------------------------------------------------------
  scr.countdown.onLow = () => {
    if (current === 'guess' || current === 'paint') {
      el.classList.add('hurry');
      play('tick');
    } else if (current === 'choose') play('tick');
  };

  // ---- drawer ------------------------------------------------------------------------------------------
  let fullUntil = 0;
  let sure = false;
  let sureTimer: ReturnType<typeof setTimeout> | null = null;
  const setSure = (on: boolean) => {
    if (sureTimer) clearTimeout(sureTimer);
    sureTimer = on ? later(3500, () => setSure(false)) : null;
    sure = on;
    quitBtn.textContent = on ? 'Sure?' : 'Give up';
    quitBtn.setAttribute('aria-label', on ? 'Yes, give up this drawing' : 'Give up this drawing');
    quitBtn.classList.toggle('sure', on);
  };
  const quit = () => {
    if (!sure) return setSure(true);
    setSure(false);
    ctx.act({ t: 'quit' });
  };
  setSure(false);

  function sub(text: string, warn = false): void {
    wordSub.classList.remove('names');
    if (wordSub.textContent !== text) wordSub.textContent = text;
    wordSub.classList.toggle('warn', warn);
  }

  /** "Zoe is drawing. 8 letters.": a long name gives way, the rest stays readable. */
  function subNamed(who: string, rest: string): void {
    wordSub.classList.remove('warn');
    if (wordSub.textContent !== who + rest) wordSub.replaceChildren(h('span', { text: who }), h('span', { text: rest }));
    wordSub.classList.add('names');
  }

  /** The line under the drawer's word: what matters most right now. */
  function padNote(): void {
    if (current !== 'paint' || !last) return;
    if (performance.now() < fullUntil) sub('Paper full: undo or clean sheet.', true);
    else if (last.idle && pad.empty) sub('Blank! Draw or your turn ends.', true);
    else if (pad.fill > 0.85) sub('The paper is almost full.', true);
    else if (last.auto && pad.empty) sub('Time ran out: we picked this.');
    else sub('Draw this. No letters or numbers.');
  }

  const skip = () => {
    if (!last || me === null) return;
    ctx.act({ t: 'skip', on: !last.skip.includes(me) });
    play('tap');
  };

  // ---- turns: the old sheet comes off -------------------------------------------------------------------
  function ripOff(): void {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const old = view.copy();
    if (!old.width) return;
    old.className = 'sr-rip';
    paper.append(old);
    play('rip');
    later(900, () => old.remove());
  }

  function throwSplat(seat: Seat, mine: boolean): void {
    if (splats.childElementCount >= 3) splats.firstElementChild?.remove();
    const [ink, text] = paintOf(seat);
    const s = h('div', { class: `sr-splat${mine ? ' mine' : ''}` }, splat(seat + 2, ink), h('b', { text: mine ? 'You got it!' : name(seat) }));
    s.style.color = text;
    // Along the edge of the paper, away from the middle of the picture.
    const k = (seat * 7 + splats.childElementCount * 3) % 4;
    // The artist's sheet stays free: there they land in the top corners.
    const spot = current === 'paint' ? { x: ['0%', '73%', '2%', '71%'], y: ['-1%', '0%', '3%', '4%'] } : { x: ['4%', '58%', '6%', '56%'], y: ['8%', '14%', '70%', '64%'] };
    s.style.setProperty('--x', spot.x[k]!);
    s.style.setProperty('--y', spot.y[k]!);
    s.style.setProperty('--r', `${((seat * 37) % 17) - 8}deg`);
    splats.append(s);
    later(mine ? 2600 : 2000, () => s.remove());
  }

  // ---- blanks -----------------------------------------------------------------------------------------------
  let maskKey = '';
  function blanks(mask: string): void {
    if (maskKey === mask) return;
    const before = Array.from(maskKey);
    maskKey = mask;
    const cells = Array.from(mask);
    let i = 0;
    const words = mask.split(' ').map((w) => {
      const box = h('span', { class: 'sr-w' });
      for (const c of Array.from(w)) {
        const letter = /[\p{L}\p{N}]/u.test(c);
        const cell = h('span', { class: `sr-ch${letter ? ' hint' : c === '_' ? '' : ' mark'}`, text: c === '_' ? '' : c });
        if (letter && before.length === cells.length && before[i] === '_') cell.classList.add('new');
        box.append(cell);
        i++;
      }
      i++;
      return box;
    });
    wordMain.replaceChildren(h('span', { class: 'sr-blanks', attrs: { 'aria-hidden': 'true' } }, ...words), h('span', { class: 'sr-sr', text: `The word: ${cells.map((c) => (c === '_' ? 'blank' : c === ' ' ? 'space' : c)).join(' ')}` }));
    const one = cells.length <= 17;
    wordMain.style.setProperty('--n', String(one ? cells.length : Math.max(...mask.split(' ').map((w) => Array.from(w).length))));
  }
  function plainWord(w: string): void {
    const key = `=${w}`;
    if (maskKey === key) return;
    maskKey = key;
    wordMain.replaceChildren(h('b', { class: 'sr-plain', text: w }));
  }
  const lengthText = (mask: string): string => {
    const letters = Array.from(mask).filter((c) => c === '_' || /[\p{L}\p{N}]/u.test(c)).length;
    const words = mask.split(' ').length;
    return words > 1 ? `${plural(words, 'word')}, ${plural(letters, 'letter')}` : plural(letters, 'letter');
  };

  // ---- feed ----------------------------------------------------------------------------------------------------
  let feedN = -1;
  function renderFeed(pub: SRPub): void {
    if (pub.feedN === feedN) return;
    const first = feedN < 0;
    const fresh = first ? 0 : Math.min(pub.feed.length, pub.feedN - feedN);
    feedN = pub.feedN;
    guesses.replaceChildren(
      ...pub.feed.map((f, i) => {
        const [ink] = paintOf(f.s);
        const who = me === f.s ? 'You' : name(f.s);
        const li = f.ok
          ? h('li', { class: 'ok' }, splat(f.s + 2, ink), h('span', null, h('b', { text: who }), ' got it!'))
          : h('li', null, h('b', { text: who }), h('span', { text: f.g ?? '' }));
        li.style.setProperty('--ink', ink);
        if (i >= pub.feed.length - fresh) li.classList.add('new');
        return li;
      }),
    );
    feed.scrollTop = 0; // the newest: the list is laid out from the bottom
    const news = pub.feed.slice(pub.feed.length - fresh);
    const right = news.filter((f) => f.ok);
    for (const f of right) throwSplat(f.s, f.s === me);
    if (right.some((f) => f.s === me)) play('mine');
    else if (right.length) play('splat');
    else if (news.some((f) => f.s === me)) play('wrong');
  }

  // ---- render ----------------------------------------------------------------------------------------------------
  let sheetKey = '';
  let boardKey = '';
  let closeN = 0;
  let endKey = '';

  function setBoard(key: string, make: () => HTMLElement | null): void {
    if (boardKey === key) return;
    boardKey = key;
    const n = make();
    board.replaceChildren(...(n ? [n] : []));
  }
  let noteKey = '';
  function setNote(key: string, make: () => Node[]): void {
    noteEl.hidden = key === '';
    if (noteKey === key) return;
    noteKey = key;
    noteEl.replaceChildren(...make());
  }

  function show(v: View): boolean {
    if (current === v) return false;
    current = v;
    el.dataset.view = v;
    el.classList.remove('hurry');
    const on = (e: HTMLElement, ...views: View[]) => (e.hidden = !views.includes(v));
    on(view.el, 'guess', 'reveal', 'over');
    on(pad.el, 'paint');
    on(pad.tools, 'paint');
    on(feed, 'paint', 'guess');
    on(board, 'wait', 'choose', 'reveal');
    on(quitBtn, 'paint');
    skipBtn.hidden = true;
    near.hidden = true;
    pad.setEnabled(v === 'paint');
    if (v !== 'paint') {
      link.stop();
      setSure(false);
    }
    return true;
  }

  function render({ pub, priv: raw }: SRView, viewer: Seat | null, canAct: boolean): void {
    me = viewer;
    const before = last;
    last = pub;
    const priv = raw && raw.k === turnId(pub) ? raw : null;
    const drawer = pub.drawer;
    const mine = me !== null && me === drawer && !pub.gone[me];
    const who = name(drawer);
    const sheet = `${turnId(pub)}:${drawer}`;
    if (sheet !== sheetKey && pub.phase !== 'over') {
      if (sheetKey) ripOff();
      sheetKey = sheet;
      feedN = -1;
      closeN = 0;
      maskKey = '';
      fullUntil = 0;
      view.set([], null, true);
      pad.load();
      splats.replaceChildren();
    }
    const live = pub.gone.filter((g) => !g).length;
    const of = Math.max(0, live - (pub.gone[drawer] ? 0 : 1));
    const got = pub.guessed.filter((g, i) => g >= 0 && !pub.gone[i]).length;
    const round = `Round ${pub.round} of ${pub.rounds}`;
    scr.setHeader(pub.phase === 'over' ? 'Class is over' : round, pub.phase === 'over' ? '' : pub.phase === 'draw' ? `${got} of ${of} got it` : `Drawing ${pub.turn} of ${pub.turns}`);
    scr.countdown.lowSec = pub.phase === 'draw' ? LAST_SECONDS : pub.phase === 'pick' ? 5 : 3;
    scr.countdown.sync(pub.timer ? pub.timer.n : null, pub.timer?.limitMs ?? 0);
    entry.el.hidden = status.hidden = nextBtn.hidden = true;

    switch (pub.phase) {
      case 'pick': {
        const choices = mine ? priv?.choices : undefined;
        if (show(mine ? 'choose' : 'wait') && before) play('clip');
        if (mine) {
          plainWord('Your turn to draw!');
          sub('Only you can see these words.');
          setNote(`choose:${sheet}:${choices?.join('|') ?? ''}`, () =>
            choices
              ? [
                  h('h3', { text: 'Pick your word' }),
                  ...choices.map((w, i) =>
                    h('button', { class: 'sr-choice', text: w, attrs: { type: 'button' }, on: { click: (e) => ((e.currentTarget as HTMLElement).classList.add('on'), play('tap'), ctx.act({ t: 'pick', i })) } }),
                  ),
                ]
              : [h('p', { text: 'Getting your words…' })],
          );
        } else {
          plainWord(`${who} draws next`);
          sub(me === null ? 'You can play in the next match.' : 'Get ready to guess!');
          setNote(`wait:${sheet}`, () => [avatar(who, drawer, 'lg'), h('p', null, h('b', { text: who }), ' is picking a word…')]);
        }
        const start = pub.scores.every((s) => s === 0);
        setBoard(`pick:${sheet}:${mine}`, () => (mine ? h('p', { class: 'sr-tip', text: 'Each right guess gives you 2 points.' }) : start ? (guideSeen() ? null : guide(() => {})) : standings(players, pub.scores, { me, gone: pub.gone, limit: 10 })));
        return;
      }

      case 'draw': {
        setNote('', () => []);
        if (mine) {
          if (show('paint')) {
            // Came back in the middle of my turn: go on from what everyone sees.
            pad.load(pub.strokes);
            link.start(pub.strokes, pub.ink);
            play('clip');
          } else link.confirm(pub.strokes, pub.live, pub.ink);
          plainWord(priv?.word ?? '…');
          padNote();
          renderFeed(pub);
          return;
        }
        const fresh = show('guess');
        view.set(readInk(pub.strokes), pub.live ? (readInk([pub.live])[0] ?? null) : null, fresh);
        const solved = me !== null && pub.guessed[me]! >= 0;
        if (solved && priv?.word) plainWord(priv.word);
        else blanks(pub.mask ?? '');
        if (pub.idle) sub('Nothing drawn yet. This turn ends soon.', true);
        else subNamed(who, pub.skipOpen ? ' is drawing.' : ` is drawing. ${lengthText(pub.mask ?? '')}.`);
        renderFeed(pub);
        const guessing = of - got;
        const mayskip = me !== null && !solved && pub.skipOpen && !pub.gone[me];
        skipBtn.hidden = !mayskip;
        if (mayskip) {
          const on = pub.skip.includes(me!);
          const need = skipNeed(guessing);
          const text = need > 1 ? `Skip? ${pub.skip.length} of ${need}` : 'Skip';
          if (skipBtn.textContent !== text) skipBtn.textContent = text;
          skipBtn.classList.toggle('on', on);
          skipBtn.setAttribute('aria-pressed', String(on));
          skipBtn.title = need > 1 ? `Give up on this drawing. It ends when ${need} people want to skip.` : 'Give up on this drawing';
          skipBtn.setAttribute('aria-label', `${text}. ${skipBtn.title}`);
        }
        if (priv?.close && priv.close.n !== closeN) {
          closeN = priv.close.n;
          if (!fresh) play('near');
          near.textContent = `“${priv.close.g}” is so close! Only you can see this.`;
          near.hidden = false;
        }
        if (me === null || solved) {
          near.hidden = true;
          status.hidden = false;
          status.classList.toggle('good', solved);
          const left = guessing;
          const text = me === null ? 'You are watching. You can play in the next match.' : `You got it! Waiting for ${plural(left, 'more person', 'more people')}.`;
          if (status.textContent !== text) status.textContent = text;
        } else {
          entry.el.hidden = false;
          entry.setDisabled(!canAct);
          if (fresh) {
            entry.clear();
            if (matchMedia('(hover: hover) and (pointer: fine)').matches) entry.focus();
          }
        }
        return;
      }

      case 'reveal': {
        const r = pub.result;
        if (!r) return;
        setNote(pub.strokes.length ? '' : `blank:${sheet}`, () => [h('p', { text: 'A blank sheet.' })]);
        const first = show('reveal');
        view.set(readInk(pub.strokes), null, mine || !before);
        plainWord(r.word);
        const why: Record<typeof r.why, string> = {
          all: of > 1 ? 'Everyone got it!' : `${name(pub.guessed.findIndex((g) => g >= 0))} got it!`,
          time: `Time is up. ${gotText(got, of)}.`,
          left: `${who} left the class.`,
          idle: `${who} did not draw anything.`,
          quit: `${who} gave up on this one. ${gotText(got, of)}.`,
          skip: `The class skipped this one. ${gotText(got, of)}.`,
        };
        sub(why[r.why]);
        setBoard(`rev:${sheet}:${pub.gone.join()}`, () => standings(players, pub.scores, { delta: r.delta, me, gone: pub.gone, limit: 12 }));
        const lastTurn = pub.round >= pub.rounds && pub.turn >= pub.turns;
        nextBtn.hidden = me === null || pub.gone[me]!;
        const label = lastTurn ? 'See the wall' : 'Next drawing';
        if (nextBtn.textContent !== label) nextBtn.textContent = label;
        if (first && endKey !== sheet) {
          endKey = sheet;
          play(r.why === 'all' ? 'bell' : r.why === 'time' ? 'bell' : 'end');
          // The last right guess ends the turn, so its splat belongs here.
          if (before?.phase === 'draw') {
            const n = pub.feed[pub.feed.length - 1];
            if (n?.ok && pub.feedN > before.feedN) {
              throwSplat(n.s, n.s === me);
              play(n.s === me ? 'mine' : 'splat');
            }
          }
        }
        return;
      }

      case 'over': {
        if (!show('over')) return;
        const top = Math.max(0, ...pub.scores);
        const winners = top > 0 ? pub.scores.flatMap((s, i) => (s === top ? [i] : [])) : [];
        const names = winners.length > 3 ? `${winners.length} players` : winners.map(name).join(' & ');
        plainWord('Pencils down!');
        sub(winners.length ? `${names} ${winners.length === 1 ? 'wins' : 'share the win'} with ${plural(top, 'point')}.` : 'Nobody scored this time.');
        const best = pub.wall[bestOf(pub.wall)];
        setNote(best ? '' : 'over', () => [h('p', { text: 'No drawings to hang up.' })]);
        splats.replaceChildren();
        view.set([], null, true);
        if (best) {
          view.set(strokesOf(best), null, true);
          view.replay(1600);
          status.hidden = false;
          status.classList.remove('good');
          status.textContent = `${best.word} by ${name(best.s)}. ${gotText(best.got, best.of)}.`;
        }
        play('class');
        return;
      }
    }
  }

  return {
    update: render,
    destroy() {
      for (const t of timers) clearTimeout(t);
      timers.clear();
      vv?.removeEventListener('resize', onViewport);
      link.stop();
      pad.destroy();
      view.destroy();
      scr.destroy();
    },
  };
}
