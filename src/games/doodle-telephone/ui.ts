/**
 * Doodle Telephone UI (party kit). Every phone works at the same time:
 *  - setup: pick one of two secret words (or write a prompt);
 *  - play: draw the text you were handed on a fixed 4:3 pad, or guess the drawing you were handed;
 *    when the local countdown runs out the phone submits whatever is there (the engine waits a short grace);
 *  - reveal: the current book, entry by entry; anyone taps Next; star a favourite drawing and guess per book;
 *  - over: awards per book + the best doodle.
 * Inputs and canvases are created once and only re-attached when the layout changes, so typing and drawing survive
 * the frequent updates (other players submitting). Drawings already seen in the reveal are cached locally because
 * the public view only carries the newest two.
 */
import { avatar, bigButton, injectStyle, note, PartyScreen, promptCard, scoreboard, TextEntry, VoteGrid } from '../../party/kit';
import { decodeStrokes, DrawPad, encodeStrokes, SketchView, simplify, COORD_MAX, type Stroke } from '../../party/draw';
import { h } from '../../ui/dom';
import type { GameUI, Seat, UICtx } from '../types';
import { DRAW_CAP, TEXT_MAX, type DTAction, type DTPriv, type DTPub, type DTSettings, type DTView, type RevEntry } from './engine';

/** Visible logical height of the 4:3 pad (the square canvas is clipped). */
const VIS_H = Math.round(((COORD_MAX + 1) * 3) / 4) - 1;

const CSS = `
.dt .dt-clip { position: relative; flex: none; width: 100%; max-width: min(100%, max(220px, calc((100dvh - 440px) * 4 / 3))); aspect-ratio: 4 / 3; overflow: hidden; border-radius: 18px; margin: 0 auto; background: #fffdf6; box-shadow: 0 6px 0 rgba(8, 0, 30, .5); }
.dt .dt-clip .pk-sketch { display: block; width: 100%; max-width: none; aspect-ratio: 1; }
.dt .dt-clip .pk-canvas { border-radius: 0; box-shadow: none; }
.dt .dt-pad { display: flex; flex-direction: column; gap: 8px; width: 100%; }
.dt .dt-pad .pk-draw { gap: 6px; }
.dt .dt-pad .pk-tools { max-width: 520px; gap: 6px; }
.dt .dt-pad .pk-swatch { width: 32px; height: 32px; }
.dt .dt-pad .pk-size { width: 38px; height: 38px; }
.dt.dt-drawing .pk-body { overflow: hidden; overscroll-behavior: none; }
.dt.dt-drawing .pk-head { min-height: 26px; }
.dt .dt-task { display: flex; align-items: baseline; justify-content: center; gap: 10px; flex-wrap: wrap; padding: 8px 14px; border-radius: 20px; background: var(--panel-solid); border: 3px solid var(--accent); text-align: center; animation: pop-in .25s cubic-bezier(.2, 1.4, .5, 1); }
.dt .dt-task-label { font-size: .75rem; text-transform: uppercase; letter-spacing: .12em; font-weight: 900; color: var(--accent); }
.dt .dt-task-main { font-family: var(--font-display); font-size: clamp(1.3rem, 6vw, 2rem); font-weight: 900; line-height: 1.1; overflow-wrap: anywhere; }
.dt .dt-guess .dt-clip { max-width: min(100%, max(220px, calc((100dvh - 400px) * 4 / 3))); }
.dt .dt-prog { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; }
.dt .dt-chip { display: flex; align-items: center; gap: 6px; padding: 5px 12px 5px 5px; border-radius: 999px; background: var(--panel); border: 2px solid var(--border-soft); font-weight: 800; }
.dt .dt-chip.done { border-color: var(--good); }
.dt .dt-chip.done::after { content: '✓'; color: var(--good); font-weight: 900; }
.dt .dt-chip.wait { animation: pulse 1.6s ease-in-out infinite; }
.dt .dt-chain { display: flex; flex-direction: column; gap: 12px; padding-bottom: 8px; }
.dt .dt-card { display: flex; flex-direction: column; gap: 8px; padding: 12px; border-radius: 22px; background: var(--panel); border: 2px solid var(--border-soft); }
.dt .dt-card.new { animation: dt-flip .5s cubic-bezier(.2, 1.3, .5, 1) both; }
.dt .dt-card.k-p { border-color: var(--accent); }
.dt .dt-card-head { display: flex; align-items: center; gap: 8px; font-weight: 800; color: var(--dim); }
.dt .dt-card-head .dt-who { color: var(--text); }
.dt .dt-card-head .dt-star { margin-left: auto; }
.dt .dt-text { font-family: var(--font-display); font-size: clamp(1.4rem, 6.5vw, 2.1rem); font-weight: 900; text-align: center; overflow-wrap: anywhere; line-height: 1.15; padding: 4px 0; }
.dt .dt-text.empty { color: var(--dim); font-style: italic; font-size: 1.2rem; }
.dt .dt-card .dt-clip { max-width: min(100%, 460px); }
.dt .dt-missing { display: flex; align-items: center; justify-content: center; width: 100%; height: 100%; color: #6b5d8f; font-weight: 700; }
.dt .dt-star { min-height: 40px; min-width: 64px; padding: 4px 12px; border-radius: 999px; border: 2px solid var(--border); background: var(--panel-solid); color: var(--text); font-weight: 900; font-size: 1rem; }
.dt .dt-star.on { border-color: var(--accent); background: rgba(255, 210, 63, .22); color: var(--accent); animation: pop-in .25s ease-out; }
.dt .dt-star:disabled { opacity: .8; }
.dt .dt-awards { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.dt .dt-award { padding: 10px 12px; border-radius: 18px; background: var(--panel); animation: slide-in .35s ease-out both; animation-delay: var(--d, 0ms); }
.dt .dt-award-top { display: flex; align-items: center; gap: 8px; font-weight: 800; }
.dt .dt-award-chain { margin-top: 4px; font-weight: 700; overflow-wrap: anywhere; }
.dt .dt-award-chain b { color: var(--accent); }
.dt .dt-award-sub { color: var(--dim); font-size: .88rem; font-weight: 600; margin-top: 2px; }
.dt .dt-best { display: flex; flex-direction: column; gap: 8px; align-items: center; }
.dt .dt-best .dt-clip { max-width: min(100%, 420px); }
@keyframes dt-flip { from { opacity: 0; transform: perspective(600px) rotateX(-35deg) translateY(16px); } to { opacity: 1; transform: none; } }
`;

/** A square SketchView clipped to a 4:3 frame. */
function clip(el: HTMLElement): HTMLElement {
  return h('div', { class: 'dt-clip' }, el);
}

/** Strokes for display (null / malformed -> empty). */
const strokesOf = (v: string | null | undefined): Stroke[] => (v ? (decodeStrokes(v) ?? []) : []);

export function createUI(ctx: UICtx<DTAction, DTSettings>): GameUI<DTPub, DTPriv> {
  injectStyle('doodle-telephone', CSS);
  const scr = new PartyScreen(ctx.mount, { className: 'dt' });
  scr.countdown.onLow = () => ctx.sound('tick');
  const players = ctx.players;
  const name = (s: Seat) => players[s]?.name ?? '?';

  // ---- persistent widgets ----
  const pad = new DrawPad({ maxChars: DRAW_CAP, onStroke: () => ctx.sound('pen') });
  pad.root.prepend(clip(pad.el));
  const padWrap = h('div', { class: 'dt-pad' }, pad.root);
  const guessSketch = new SketchView();
  const guessWrap = h('div', { class: 'dt-guess' }, clip(guessSketch.el));
  const guessEntry = new TextEntry({ max: TEXT_MAX, placeholder: 'What is it?', submitText: 'Guess', onSubmit: (t) => submitGuess(t), clearOnSubmit: false });
  const writeEntry = new TextEntry({ max: TEXT_MAX, placeholder: 'Write your own prompt…', submitText: 'Use it', onSubmit: (t) => act({ t: 'write', text: t }), clearOnSubmit: false });
  const pickGrid = new VoteGrid(players, { columns: 1, onPick: (ids) => act({ t: 'pick', i: ids[0] === 1 ? 1 : 0 }) });
  const prog = h('div', { class: 'dt-prog' });
  const chain = h('div', { class: 'dt-chain' });

  let layoutKey = '';
  let timerKey: number | null = null;
  let deadline = 0;
  /** Step we already submitted for (avoid double submits). */
  let sentKey = '';
  let task: { key: string; kind: 'd' | 'g' | 'setup'; step: number } | null = null;
  let autoTimer: ReturnType<typeof setInterval> | null = null;

  // Reveal state.
  const cache = new Map<string, string>();
  let revBook = -1;
  const cards: { el: HTMLElement; star: HTMLElement | null; sketch: SketchView | null; drawn: string | null }[] = [];
  let overShown = false;
  let bestSketch: SketchView | null = null;

  const act = (a: DTAction) => ctx.act(a);

  function submitGuess(text: string): void {
    if (!task || task.kind !== 'g' || sentKey === task.key) return;
    sentKey = task.key;
    act({ t: 'guess', step: task.step, text });
    ctx.sound('click');
  }

  function submitDrawing(): void {
    if (!task || task.kind !== 'd' || sentKey === task.key) return;
    sentKey = task.key;
    const strokes = pad.strokesNow.map((s) => ({ ...s, p: s.p.map((v, i) => (i % 2 ? Math.min(v, VIS_H) : v)) }));
    let d = encodeStrokes(strokes);
    if (d.length > DRAW_CAP) d = encodeStrokes(strokes.map((s) => ({ ...s, p: simplify(s.p, 8) })));
    pad.setEnabled(false);
    act({ t: 'draw', step: task.step, d });
    ctx.sound('scribble');
  }

  /** Local deadline reached: send what is there. */
  function autoSubmit(): void {
    if (!task || sentKey === task.key || performance.now() < deadline - 150) return;
    if (task.kind === 'd') submitDrawing();
    else if (task.kind === 'g') submitGuess(guessEntry.value);
    else if (writeEntry.value) {
      sentKey = task.key;
      act({ t: 'write', text: writeEntry.value });
    }
  }

  function progress(pub: DTPub): void {
    prog.replaceChildren(
      ...players
        .filter((p) => pub.busy[p.seat] && !pub.gone[p.seat])
        .map((p) => h('span', { class: `dt-chip ${pub.done[p.seat] ? 'done' : 'wait'}` }, avatar(p.name, p.seat, 'sm'), h('span', { text: p.name }))),
    );
  }

  function taskCard(label: string, main: string): HTMLElement {
    return h('div', { class: 'dt-task' }, h('span', { class: 'dt-task-label', text: label }), h('span', { class: 'dt-task-main', text: main }));
  }

  // ---- reveal ----

  function resetChain(): void {
    for (const c of cards) c.sketch?.destroy();
    cards.length = 0;
    chain.replaceChildren();
  }

  function entryCard(e: RevEntry, owner: Seat, fresh: boolean): (typeof cards)[number] {
    const head = h('div', { class: 'dt-card-head' }, avatar(name(e.by), e.by, 'sm'));
    const el = h('div', { class: `dt-card k-${e.k}${fresh ? ' new' : ''}` }, head);
    let sketch: SketchView | null = null;
    if (e.k === 'p') {
      head.append(h('span', { text: `${name(owner)}'s book starts with` }));
      el.append(h('div', { class: 'dt-text', text: e.v ?? '' }));
    } else if (e.k === 'g') {
      head.append(h('span', { class: 'dt-who', text: name(e.by) }), h('span', { text: 'guessed' }));
      el.append(h('div', { class: `dt-text${e.v ? '' : ' empty'}`, text: e.v ? e.v : '(no guess)' }));
    } else {
      head.append(h('span', { class: 'dt-who', text: name(e.by) }), h('span', { text: 'drew' }));
      sketch = new SketchView();
      el.append(clip(sketch.el));
    }
    return { el, star: null, sketch, drawn: null };
  }

  function renderReveal(pub: DTPub, viewer: Seat | null): void {
    const r = pub.reveal!;
    if (r.book !== revBook) {
      resetChain();
      revBook = r.book;
    }
    // Cache the drawings we can see now.
    r.entries.forEach((e, j) => {
      if (e.k === 'd' && e.v !== null) cache.set(`${r.book}:${j}`, e.v);
    });
    let added = false;
    for (let j = cards.length; j < r.entries.length; j++) {
      const c = entryCard(r.entries[j]!, r.book, j > 0);
      cards.push(c);
      chain.append(c.el);
      added = true;
    }
    // Paint drawings (from the view or the cache).
    r.entries.forEach((e, j) => {
      const c = cards[j]!;
      if (e.k !== 'd' || !c.sketch) return;
      const v = e.v ?? cache.get(`${r.book}:${j}`) ?? null;
      if (v === c.drawn) return;
      c.drawn = v;
      c.sketch.set(strokesOf(v));
      if (v === null) c.sketch.el.replaceChildren(h('div', { class: 'dt-missing', text: 'Drawing not loaded' }));
    });
    // Stars once the book is complete.
    const stars = r.stars;
    r.entries.forEach((e, j) => {
      const c = cards[j]!;
      if (!stars || e.k === 'p' || (e.k === 'd' && !(e.v ?? cache.get(`${r.book}:${j}`)))) {
        c.star?.remove();
        c.star = null;
        return;
      }
      const slot = e.k === 'd' ? 0 : 1;
      const count = stars.filter((p) => p[slot] === j).length;
      const mine = viewer !== null && stars[viewer]?.[slot] === j;
      const canStar = viewer !== null && e.by !== viewer && !pub.gone[viewer];
      const btn = h('button', { class: `dt-star${mine ? ' on' : ''}`, text: `${mine ? '★' : '☆'} ${count}`, attrs: { type: 'button', 'aria-label': `Star (${count})`, 'aria-pressed': String(mine) } });
      btn.disabled = !canStar;
      btn.addEventListener('click', () => {
        ctx.sound('click');
        act({ t: 'star', book: r.book, entry: j });
      });
      const head = c.el.querySelector('.dt-card-head')!;
      if (c.star) c.star.replaceWith(btn);
      else head.append(btn);
      c.star = btn;
    });
    if (added && cards.length > 1) {
      ctx.sound(r.entries[r.entries.length - 1]!.k === 'd' ? 'flip' : 'deal');
      const el = cards[cards.length - 1]!.el;
      requestAnimationFrame(() => el.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' }));
    }
  }

  function renderOver(pub: DTPub): void {
    const parts: HTMLElement[] = [];
    if (pub.best) {
      bestSketch?.destroy();
      bestSketch = new SketchView();
      bestSketch.set(strokesOf(pub.best.v));
      parts.push(h('div', { class: 'dt-best' }, note(`🏆 Doodle of the night: ${name(pub.best.by)} (★ ${pub.best.stars}) in ${name(pub.best.book)}'s book`), clip(bestSketch.el)));
    }
    const list = h(
      'ol',
      { class: 'dt-awards' },
      ...(pub.awards ?? []).map((a, i) => {
        const li = h(
          'li',
          { class: 'dt-award' },
          h('div', { class: 'dt-award-top' }, avatar(name(a.owner), a.owner, 'sm'), h('span', { text: `${name(a.owner)}'s book` })),
          h('div', { class: 'dt-award-chain' }, h('b', { text: a.prompt }), a.last !== null ? ` → ${a.last || '(no guess)'}` : ''),
          a.doodle ? h('div', { class: 'dt-award-sub', text: `Best doodle: ${name(a.doodle.by)} ★${a.doodle.stars}` }) : null,
          a.guess ? h('div', { class: 'dt-award-sub', text: `Best guess: “${a.guess.v || '(no guess)'}” by ${name(a.guess.by)} ★${a.guess.stars}` }) : null,
        );
        li.style.setProperty('--d', `${i * 120}ms`);
        return li;
      }),
    );
    parts.push(list, note('Stars received'), scoreboard(players, pub.scores, { me: ctx.localSeats.length === 1 ? ctx.localSeats[0] : null }));
    scr.setBody(...parts);
  }

  // ---- main render ----

  function render(view: DTView, viewer: Seat | null): void {
    const { pub, priv } = view;
    const myTurn = viewer !== null && !pub.gone[viewer] && pub.busy[viewer] && !pub.done[viewer];
    scr.countdown.sync(pub.timer ? pub.timer.n : null, pub.timer?.limitMs ?? 0);
    if (pub.timer && pub.timer.n !== timerKey) {
      timerKey = pub.timer.n;
      deadline = performance.now() + pub.timer.limitMs;
    }
    if (!pub.timer) timerKey = null;

    // The task on my plate right now.
    task = null;
    if (myTurn && priv?.ph === 'setup' && pub.phase === 'setup') task = { key: `setup:${timerKey}`, kind: 'setup', step: 0 };
    if (myTurn && priv?.ph === 'play' && pub.phase === 'play') task = { key: `play:${priv.step}:${timerKey}`, kind: priv.kind, step: priv.step };

    const waiting = !task || sentKey === task.key;
    const key = `${pub.phase}:${pub.phase === 'play' ? pub.step : ''}:${task && !waiting ? task.key : 'wait'}:${pub.phase === 'reveal' ? pub.reveal?.book : ''}`;
    const fresh = key !== layoutKey;
    layoutKey = key;
    scr.el.classList.toggle('dt-drawing', !waiting && task?.kind === 'd');

    switch (pub.phase) {
      case 'setup': {
        scr.setHeader('Doodle Telephone', 'Pick a prompt');
        progress(pub);
        if (!fresh) return;
        if (priv?.ph === 'setup' && !waiting) {
          scr.setPrompt(promptCard('Start your book', 'Pick a secret prompt', { sub: 'Nobody else sees it. The next player will draw it.', tone: 'secret' }));
          pickGrid.update({ options: priv.opts.map((w, i) => ({ id: i, label: w })), selected: [] });
          scr.setBody(pickGrid.el, pub.prompts === 'write' ? note('…or write your own:') : null, pub.prompts === 'write' ? writeEntry.el : null);
          writeEntry.setDisabled(false);
        } else {
          const mine = priv?.ph === 'setup' ? priv.mine : null;
          scr.setPrompt(mine ? promptCard('Your book starts with', mine, { tone: 'secret', sub: 'Shh! Waiting for the others…' }) : promptCard('Get ready', 'Everyone is picking a prompt'));
          scr.setBody(prog);
        }
        scr.setFooter();
        return;
      }

      case 'play': {
        scr.setHeader(`Step ${pub.step + 1} of ${pub.len}`, pub.kind === 'g' ? 'Guess!' : 'Draw!');
        progress(pub);
        if (!fresh) return;
        if (task && !waiting && priv?.ph === 'play') {
          if (priv.kind === 'd') {
            pad.setStrokes([]);
            pad.setEnabled(true);
            scr.setPrompt(taskCard('Draw', priv.src));
            scr.setBody(padWrap);
            scr.setFooter(bigButton('Done drawing', () => submitDrawing(), { variant: 'primary' }));
          } else {
            guessSketch.set(strokesOf(priv.src));
            guessEntry.clear();
            guessEntry.setDisabled(false);
            scr.setPrompt(taskCard('Guess', 'What is this drawing?'));
            scr.setBody(guessWrap, priv.src ? null : note('A blank page! Make something up.'));
            scr.setFooter(guessEntry.el);
          }
          return;
        }
        const busy = viewer !== null && pub.busy[viewer];
        scr.setPrompt(
          viewer === null
            ? promptCard('Spectating', 'Books are on the move', { sub: 'Everything is revealed at the end.' })
            : busy
              ? promptCard('Sent!', 'Waiting for the others', { sub: 'The books pass on when everyone is done.', tone: 'good' })
              : promptCard('Take a breather', 'Nothing for you this step', { sub: 'The books pass on when everyone is done.' }),
        );
        scr.setBody(prog);
        scr.setFooter();
        return;
      }

      case 'reveal': {
        const r = pub.reveal!;
        scr.setHeader(`Book ${r.pos + 1} of ${r.count}`, `${name(r.book)}'s book`);
        if (fresh) {
          scr.setPrompt();
          scr.setBody(chain);
        }
        renderReveal(pub, viewer);
        const complete = r.idx >= r.len - 1;
        const lastBook = r.pos + 1 >= r.count;
        const canTap = viewer !== null && !pub.gone[viewer];
        const label = !complete ? (r.entries[r.idx]!.k === 'p' ? 'Pass it on ▶' : 'Next ▶') : lastBook ? 'Finish & awards' : 'Next book ▶';
        const sub = complete ? 'Star your favourite drawing and guess first!' : `${r.idx + 1} of ${r.len}`;
        scr.setFooter(canTap ? bigButton(label, () => act({ t: 'next', book: r.book, idx: r.idx }), { variant: 'primary', sub }) : note(sub));
        return;
      }

      case 'over': {
        scr.setHeader('Doodle Telephone', 'Awards');
        if (overShown && !fresh) return;
        overShown = true;
        resetChain();
        scr.setPrompt(promptCard("That's a wrap!", 'The books are closed', { sub: 'Thanks for playing. Here is what got the stars.', tone: 'good' }));
        renderOver(pub);
        scr.setFooter();
        return;
      }
    }
  }

  autoTimer = setInterval(autoSubmit, 250);

  return {
    update(view, viewer) {
      render(view, viewer);
    },
    destroy() {
      if (autoTimer) clearInterval(autoTimer);
      autoTimer = null;
      resetChain();
      bestSketch?.destroy();
      pad.destroy();
      guessSketch.destroy();
      scr.destroy();
    },
  };
}
