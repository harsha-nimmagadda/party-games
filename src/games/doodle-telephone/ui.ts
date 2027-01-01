/**
 * Doodle Telephone UI. One grid for every screen (theme.css), `data-view` says which:
 *   pick   choose or write my first phrase        turn   the reveal, one page at a time
 *   draw   draw the words I was handed            close  a book is closed: first against last words, stars
 *   say    put the drawing I was handed in words  over   all books are read (the results open on top)
 *   wait   my page is sent: who are we waiting for
 * Everything that can be typed into or drawn on is made once and only moved, so nothing is lost when others send pages.
 * What I am working on is also kept on the device (memory.ts) and comes back after a reload. When the time is up the phone
 * sends what is there; the host waits a moment longer for it.
 */
import { PartyScreen, seatColor, TextEntry } from '../../party/kit';
import { decodeStrokes, encodeStrokes, type Stroke } from '../../party/draw';
import { h } from '../../ui/dom';
import { InkPad, readInk } from '../_ink/ink';
import type { GameUI, Seat, UICtx } from '../types';
import { can, line, star } from './art';
import { caption, compare, lostBefore, lostText, Names, page, words } from './book';
import { BACK_MIN_MS, DRAW_CAP, LAST_CALL_MS, TEXT_MAX, type DTAction, type DTPriv, type DTPub, type DTSettings, type DTView, type RevEntry } from './engine';
import { guide, guideSeen } from './guide';
import { LOOK, SCRAP } from './look';
import { bestCopy, readDraft, saveDraft } from './memory';
import { play } from './sounds';

type Task = { step: number; kind: 'pick' | 'draw' | 'say'; src: string; opts: string[]; mine: string | null };
type Reveal = NonNullable<DTPub['reveal']>;

/** An optimistic "sent" that the host never confirmed is given up after this. */
const SURE_MS = 4000;
const calm = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
/** One code per stroke, so that undo works on a drawing that comes back. */
const split = (d: string): string[] => (decodeStrokes(d) ?? []).map((s) => encodeStrokes([s]));
const button = (cls: string, text: string, click: () => void) => h('button', { class: `btn ${cls}`.trim(), text, attrs: { type: 'button' }, on: { click } });

export function createUI(ctx: UICtx<DTAction, DTSettings>): GameUI<DTPub, DTPriv> {
  const { players } = ctx;
  const scr = new PartyScreen(ctx.mount, { className: 'dt' });
  const el = scr.el;
  const main = h('div', { class: 'dt-main' });
  const task = h('div', { class: 'dt-task' });
  const side = h('div', { class: 'dt-side' });
  const act = h('div', { class: 'dt-act' });
  scr.setBody(task, main, side, act);

  let names = new Names(players, ctx.localSeats.length === 1 ? ctx.localSeats[0]! : null);
  let view: DTView | null = null;
  let me: Seat | null = null;
  let key = '';
  let job: Task | null = null;
  /** The step I have just sent a page for and the host has not confirmed yet. */
  let sent: { step: number; at: number; v: string } | null = null;
  let dropPage: (() => void) | null = null;
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const later = (ms: number, f: () => void) => {
    const t = setTimeout(() => (timers.delete(t), f()), ms);
    timers.add(t);
  };

  // ---- things that live as long as the match ----

  let scratched = 0;
  const pad = new InkPad(LOOK, {
    limits: { chars: DRAW_CAP, strokes: 300, stroke: 1600 },
    onChange: () => (keepSoon(), syncDraw()),
    onMove: (d) => {
      if ((scratched += d) > 90 || d === 0) (scratched = 0), play('crayon');
    },
    onFull: () => (fullNote.hidden = false),
    labels: { clear: 'Start again' },
  });
  const fullNote = h('p', { class: 'dt-full', text: 'This page is full. Send it, or undo a bit.', attrs: { role: 'status', hidden: '' } });
  const sheet = h('div', { class: 'dt-sheet' }, h('div', { class: 'dt-page k-d' }, pad.el), fullNote);
  const sendDrawing = button('big primary dt-send', 'Fold and send', () => submit());
  const entry = new TextEntry({ max: TEXT_MAX, placeholder: 'I see...', submitText: 'Send', onSubmit: () => submit(), clearOnSubmit: false });
  entry.input.addEventListener('input', () => keepSoon());
  // Scrap paper for the wait: stays on this phone.
  let scrapInk = 1;
  const scrap = new InkPad(SCRAP, { limits: { chars: 12_000, strokes: 300, stroke: 1600 }, onChange: () => (wipe.disabled = scrap.empty) });
  const wipe = button('small dt-wipe', 'Wipe', () => (scrap.load(), (wipe.disabled = true)));
  const scrapBox = h('div', { class: 'dt-scrap' }, h('div', { class: 'dt-page' }, h('span', { class: 'dt-scrap-label', text: 'Scribble here!' }), scrap.el, wipe));
  scrap.canvas.addEventListener('pointerdown', () => (scrap.color = scrapInk = (scrapInk % 6) + 1), { capture: true });
  const rack = h('ul', { class: 'dt-rack' });
  const waitText = h('p', { class: 'dt-wait-text', attrs: { 'aria-live': 'polite' } });

  scr.countdown.onLow = (sec) => {
    if (job && !sent) play('tick');
    el.classList.toggle('hurry', sec > 0 && !!job);
  };

  // ---- my page ----

  let keepTimer: ReturnType<typeof setTimeout> | null = null;
  function keepSoon(): void {
    keepTimer ??= setTimeout(keep, 350);
  }
  /** Keep what I have so far on this device. */
  function keep(): void {
    if (keepTimer) clearTimeout(keepTimer);
    keepTimer = null;
    if (!job || sent || me === null || !view) return;
    const v = job.kind === 'draw' ? pad.snapshot().strokes.join('.') : entry.value;
    saveDraft(me, { id: view.pub.id, step: job.step, v });
  }
  const onHide = () => document.hidden && keep();
  window.addEventListener('pagehide', keep);
  document.addEventListener('visibilitychange', onHide);

  function syncDraw(): void {
    const none = pad.empty;
    if (sendDrawing.disabled !== none) sendDrawing.disabled = none;
    if (pad.fill < 0.97) fullNote.hidden = true;
  }

  function hand(a: DTAction, v: string, flyer: HTMLElement): void {
    if (!job || sent) return;
    keep();
    sent = { step: job.step, at: performance.now(), v };
    play('fold');
    fly(flyer);
    ctx.act(a);
    // The host usually answers at once; if this page got lost, hand the tools back.
    later(SURE_MS, () => {
      if (sent && performance.now() - sent.at >= SURE_MS - 50) (sent = null), render();
    });
    render();
  }

  function submit(): void {
    if (!job || sent) return;
    if (job.kind === 'draw') {
      pad.setEnabled(false); // also finishes the line in progress
      const strokes: Stroke[] = readInk(pad.snapshot().strokes);
      if (!strokes.length) return pad.setEnabled(true);
      const pic = pad.copy();
      pic.className = 'dt-pic';
      const d = encodeStrokes(strokes);
      hand({ t: 'draw', step: job.step, d }, d, pic);
    } else if (entry.value) {
      const text = entry.value;
      hand(job.kind === 'pick' ? { t: 'write', text } : { t: 'guess', step: job.step, text }, text, words(text));
    }
  }

  /** The page folds twice and slides away along the string. */
  function fly(content: HTMLElement): void {
    if (calm()) return;
    const from = (main.querySelector('.dt-page') ?? main).getBoundingClientRect();
    const box = el.getBoundingClientRect();
    const f = h('div', { class: 'dt-flyer', attrs: { 'aria-hidden': 'true' } }, h('div', { class: 'dt-page' }, content));
    f.style.cssText = `left:${from.left - box.left}px;top:${from.top - box.top}px;width:${Math.min(from.width, 560)}px`;
    el.append(f);
    later(1150, () => f.remove());
  }

  /** Time is up: send what is there. */
  const clock = setInterval(() => {
    if (!view?.pub.timer) return;
    const left = scr.countdown.left;
    if (job && !sent && left <= 200) submit();
    const back = act.querySelector<HTMLButtonElement>('.dt-back');
    if (back && left < BACK_MIN_MS) back.disabled = true;
  }, 150);

  function setTask(label: string, main: string | null, tone = ''): void {
    task.className = `dt-task ${tone}`.trim();
    task.replaceChildren(h('span', { class: 'dt-task-label', text: label }));
    if (main !== null) {
      const t = h('strong', { class: 'dt-task-main', text: main });
      t.style.setProperty('--long', String(Math.max(6, ...main.split(/\s+/).map((w) => w.length))));
      t.classList.toggle('long', main.length > 18);
      task.append(t);
    }
  }

  function openJob(pub: DTPub, j: Task): void {
    const draft = me === null ? null : readDraft(me, pub.id, j.step);
    play('arrive');
    if (j.kind === 'draw') {
      setTask('Draw this', j.src);
      pad.load(draft ? draft.split('.') : j.mine ? split(j.mine) : []);
      pad.setEnabled(true);
      syncDraw();
      main.replaceChildren(sheet);
      side.replaceChildren(pad.tools);
      act.replaceChildren(sendDrawing);
      return;
    }
    entry.input.value = draft ?? j.mine ?? '';
    entry.setDisabled(false);
    if (j.kind === 'say') {
      setTask('Write what you see', null);
      entry.input.placeholder = 'I see...';
      const p = page({ k: 'd', by: 0, v: j.src }, 'arrive');
      dropPage = p.drop;
      main.replaceChildren(h('div', { class: 'dt-sheet' }, p.el));
      side.replaceChildren(h('p', { class: 'dt-tip', text: 'A few words are best. The next player draws them.' }));
      act.replaceChildren(entry.el);
      return;
    }
    const write = pub.prompts === 'write';
    setTask(write ? 'Start your book with a secret phrase' : 'Start your book: pick your secret words', null);
    entry.input.placeholder = 'My own words...';
    const choose = (i: 0 | 1) => {
      const w = j.opts[i]!;
      if (write) {
        // A suggestion: put it in the box, so it can still be changed.
        entry.input.value = w;
        entry.input.dispatchEvent(new Event('input', { bubbles: true }));
        play('tap');
      } else hand({ t: 'pick', i }, w, words(w));
    };
    main.replaceChildren(
      h('div', { class: `dt-picks${write ? ' small' : ''}` }, ...j.opts.map((w, i) => h('button', { class: 'dt-page dt-pick', attrs: { type: 'button' }, on: { click: () => choose(i as 0 | 1) } }, words(w)))),
    );
    side.replaceChildren(h('p', { class: 'dt-tip', text: write ? 'Write your own, or tap a page to borrow its words.' : 'Nobody else sees them. Somebody will have to draw them!' }));
    act.replaceChildren(...(write ? [entry.el] : []));
  }

  // ---- waiting ----

  const waitingFor = (pub: DTPub): Seat[] => players.map((p) => p.seat).filter((s) => pub.busy[s] && !pub.done[s] && !(sent && s === me));

  function renderRack(pub: DTPub): void {
    const on = players.filter((p) => pub.busy[p.seat]);
    rack.style.setProperty('--cols', String(on.length > 6 ? Math.ceil(on.length / 2) : on.length));
    for (const p of on) {
      let li = rack.querySelector<HTMLElement>(`[data-seat="${p.seat}"]`);
      if (!li) {
        li = h('li', { attrs: { 'data-seat': String(p.seat) } }, can(seatColor(p.seat)), h('span', { class: 'dt-rack-name', text: names.who(p.seat) }), h('span', { class: 'dt-rack-state' }));
        rack.append(li);
      }
      const full = pub.done[p.seat]! || (!!sent && p.seat === me);
      const state = full ? 'sent' : 'busy';
      if (li.dataset.state !== state) {
        if (li.dataset.state && full && p.seat !== me) play('tick');
        li.dataset.state = state;
        li.lastElementChild!.textContent = full ? '✓ sent' : 'busy';
      }
    }
    for (const li of [...rack.children] as HTMLElement[]) if (!pub.busy[Number(li.dataset.seat)]) li.remove();
    const left = waitingFor(pub);
    const who = left.slice(0, 2).map((s) => names.of(s));
    waitText.textContent = !left.length ? 'All pages are in!' : left.length <= 2 ? `Waiting for ${who.join(' and ')}` : `Waiting for ${who.join(', ')} and ${left.length - 2} more`;
  }

  function openWait(pub: DTPub, priv: DTPriv | null, mine: RevEntry | null): void {
    const gone = me !== null && pub.gone[me];
    setTask(gone ? 'You left this match' : mine ? (pub.phase === 'setup' ? 'Your book is ready' : 'Your page is sent') : 'No page for you this time', null, 'good');
    const note = mine ? page(mine, 'mini') : null;
    dropPage = note?.drop ?? null;
    const trip = h('div', { class: 'dt-trip' }, can('#3d7ea6'), h('div', { class: 'dt-trip-line' }, line(), note ? h('div', { class: 'dt-rider' }, note.el) : null), can('#e4572e'));
    rack.replaceChildren();
    main.replaceChildren(h('div', { class: 'dt-wait' }, trip, waitText, rack));
    const fill = () => side.replaceChildren(scrapBox);
    if (guideSeen()) fill();
    else side.replaceChildren(guide(fill));
    scrap.setEnabled(true);
    wipe.disabled = scrap.empty;
    const step = priv?.ph === 'play' ? priv.step : -1;
    const back = mine ? button('dt-back', 'Take it back and change it', () => (play('peel'), ctx.act({ t: 'back', step }))) : null;
    act.replaceChildren(...(back ? [back] : []));
  }

  // ---- the reveal ----

  let peek: number | null = null;
  const onwards = h('span', { class: 'dt-ready', attrs: { 'aria-live': 'polite' } });

  function trail(pub: DTPub, r: Reveal): HTMLElement {
    const shown = Math.min(r.idx, r.len - 1);
    const row = h('div', { class: 'dt-trail', attrs: { role: 'group', 'aria-label': 'Pages so far' } });
    for (let j = 0; j < r.len; j++) {
      const e = r.entries[j];
      if (!e || j > shown) row.append(h('span', { class: 'dt-dot', attrs: { 'aria-hidden': 'true' } }));
      else if (!e.v) row.append(h('span', { class: 'dt-dot lost', text: '?', attrs: { title: lostText(names, [e.by]) } }));
      else {
        const j0 = j;
        const label = `Page ${j + 1}, ${names.who(e.by)}`;
        row.append(h('button', { class: `dt-step k-${e.k}`, text: e.k === 'd' ? '✎' : 'Aa', attrs: { type: 'button', 'aria-label': label, title: label }, on: { click: () => ((peek = j0 === shown ? null : j0), play('tap'), showPage(pub, r, false)) } }));
      }
    }
    return row;
  }

  function showPage(pub: DTPub, r: Reveal, fresh: boolean): void {
    dropPage?.();
    const j = peek ?? r.idx;
    const e = r.entries[j]!;
    const p = page(bestCopy(pub.id, r.book, j, e), fresh ? 'unfold' : '');
    dropPage = p.drop;
    if (fresh) p.el.append(h('i', { class: 'dt-flap top' }), h('i', { class: 'dt-flap bottom' }));
    const lost = lostBefore(r.entries, j);
    main.replaceChildren(h('div', { class: 'dt-reveal' }, caption(names, r.entries, j), h('div', { class: 'dt-sheet' }, p.el), h('p', { class: 'dt-lost', text: peek !== null ? 'An earlier page. Tap the last one to go back.' : lost.length ? lostText(names, lost) : '' })));
    side.querySelectorAll('.dt-step').forEach((b) => {
      const at = [...side.querySelector('.dt-trail')!.children].indexOf(b);
      b.classList.toggle('on', at === j);
      b.setAttribute('aria-pressed', String(at === j));
    });
  }

  function openTurn(pub: DTPub, r: Reveal): void {
    peek = null;
    setTask(names.book(r.book), null, 'title');
    side.replaceChildren(trail(pub, r));
    showPage(pub, r, true);
    play('unfold');
    const on = side.querySelector<HTMLElement>('.dt-step.on');
    if (on) on.parentElement!.scrollLeft = on.offsetLeft - 120;
    const here = me !== null && !pub.gone[me];
    const next = button('big primary', r.idx < r.len - 1 ? 'Next page' : 'Close the book', () => {
      next.disabled = true;
      later(1500, () => (next.disabled = false));
      play('tap');
      ctx.act({ t: 'next', book: r.book, idx: r.idx });
    });
    const hold = button('dt-hold', 'Hold this page', () => ctx.act({ t: 'hold', book: r.book, idx: r.idx }));
    act.replaceChildren(...(here ? [h('div', { class: 'dt-row' }, hold, next)] : []));
    syncTurn(r);
  }

  function syncTurn(r: Reveal): void {
    const hold = act.querySelector<HTMLButtonElement>('.dt-hold');
    if (!hold) return;
    hold.disabled = r.held;
    hold.textContent = r.held ? 'Held: take your time' : 'Hold this page';
  }

  /** Star choices of a closed book: made once, then only the numbers change. */
  let picks: { j: number; slot: 0 | 1; el: HTMLButtonElement; n: HTMLElement }[] = [];
  let drops: (() => void)[] = [];

  function openClose(pub: DTPub, r: Reveal): void {
    const c = compare(r.entries);
    play(c.made ? 'made' : 'close');
    setTask(names.book(r.book), null, 'title');
    picks = [];
    const choice = (j: number): HTMLElement => {
      const e = r.entries[j]!;
      const own = e.by === me;
      const slot = e.k === 'd' ? 0 : 1;
      const p = e.k === 'd' ? page(bestCopy(pub.id, r.book, j, e), 'mini') : null;
      if (p) drops.push(p.drop);
      const n = h('span', { class: 'dt-vote-n' });
      const b = h(
        'button',
        { class: `dt-vote ${e.k === 'd' ? 'pic' : 'txt'}`, attrs: { type: 'button' }, on: { click: () => (play(b.classList.contains('on') ? 'peel' : 'slap'), ctx.act({ t: 'star', book: r.book, entry: j })) } },
        p ? p.el : h('span', { class: 'dt-vote-text', text: e.v }),
        h('span', { class: 'dt-vote-who', text: own ? 'Yours' : names.of(e.by) }),
        h('span', { class: 'dt-vote-star' }, star(), star(true), n),
      );
      b.disabled = own || me === null || !!pub.gone[me];
      picks.push({ j, slot, el: b, n });
      return b;
    };
    const of = (k: 'd' | 'g') => r.entries.flatMap((e, j) => (e.k === k && e.v ? [j] : []));
    const group = (title: string, cls: string, list: number[]) => (list.length ? h('section', { class: cls }, h('h3', { text: title }), h('div', { class: 'dt-votes' }, ...list.map(choice))) : null);
    main.replaceChildren(h('div', { class: 'dt-close' }, c.el, h('div', { class: 'dt-vote-box' }, group('Star the best drawing', 'dt-vote-pics', of('d')), group('Star the best words', 'dt-vote-txts', of('g')))));
    side.replaceChildren();
    const last = r.pos + 1 >= r.count;
    const ready = button('big primary dt-go', last ? 'Done, finish up' : 'Done, next book', () => (play('tap'), ctx.act({ t: 'ready', book: r.book })));
    act.replaceChildren(...(me !== null && !pub.gone[me] ? [onwards, ready] : [onwards]));
  }

  function syncClose(pub: DTPub, r: Reveal): void {
    for (const p of picks) {
      const count = r.stars!.filter((s) => s[p.slot] === p.j).length;
      const mine = me !== null && r.stars![me]![p.slot] === p.j;
      p.n.textContent = count ? String(count) : '';
      p.el.classList.toggle('on', mine);
      p.el.classList.toggle('some', count > 0);
      p.el.setAttribute('aria-pressed', String(mine));
      const e = r.entries[p.j]!;
      p.el.setAttribute('aria-label', `${e.k === 'd' ? 'Drawing' : e.v} by ${names.of(e.by)}, ${plural(count, 'star')}`);
    }
    const here = players.filter((p) => !pub.gone[p.seat]);
    const yes = here.filter((p) => r.ready[p.seat]).length;
    const go = act.querySelector<HTMLButtonElement>('.dt-go');
    const mine = me !== null && r.ready[me];
    if (go && mine) {
      go.disabled = true;
      go.textContent = 'You are ready';
    }
    onwards.textContent = r.last ? `Last call for stars! ${LAST_CALL_MS / 1000} seconds` : yes ? `${yes} of ${here.length} ready` : 'One star for a drawing, one for words';
    onwards.classList.toggle('last', r.last);
  }

  function openOver(pub: DTPub): void {
    play('end');
    setTask('What went in, what came out', null, 'title');
    main.replaceChildren(
      h(
        'ul',
        { class: 'dt-tally' },
        ...(pub.books ?? []).map((b) => {
          const end = b.e.slice(1).reverse().find((e) => e.k === 'g' && e.v)?.v;
          return h('li', null, names.face(b.owner), h('span', null, h('q', { text: b.e[0]!.v }), ' became ', end ? h('q', { text: end }) : 'a picture'));
        }),
      ),
    );
    side.replaceChildren();
    act.replaceChildren();
  }

  // ---- one render for everything ----

  function render(): void {
    if (!view) return;
    const { pub, priv } = view;
    const t = pub.timer;
    scr.countdown.sync(t ? t.n : null, t?.limitMs ?? 0);
    const r = pub.reveal;

    // What is on my table?
    const now: Task | null =
      priv?.ph === 'setup' && pub.phase === 'setup'
        ? { step: -1, kind: 'pick', src: '', opts: priv.opts, mine: priv.mine }
        : priv?.ph === 'play' && pub.phase === 'play'
          ? { step: priv.step, kind: priv.kind === 'd' ? 'draw' : 'say', src: priv.src, opts: [], mine: priv.mine }
          : null;
    if (sent && (!now || now.step !== sent.step || priv?.sent)) sent = null;
    const working = now && !priv!.sent && !sent;
    job = working ? now : null;
    const what = pub.phase === 'setup' || pub.phase === 'play' ? (working ? now.kind : 'wait') : r ? (r.stars ? 'close' : 'turn') : 'over';

    scr.setHeader(pub.phase === 'setup' ? 'First page' : pub.phase === 'play' ? `Page ${pub.step + 1} of ${pub.len}` : r ? `Book ${r.pos + 1} of ${r.count}` : 'The end', { pick: 'Your words', draw: 'Draw', say: 'Describe', wait: 'Wait', turn: 'Read', close: 'Stars', over: '' }[what]);

    const next = `${what}|${pub.phase}|${pub.step}|${r ? `${r.book}|${r.idx}` : ''}`;
    if (next !== key) {
      key = next;
      dropPage?.();
      dropPage = null;
      for (const d of drops) d();
      drops = [];
      el.dataset.view = what;
      el.classList.remove('hurry');
      if (what !== 'draw') pad.setEnabled(false);
      if (what !== 'wait') scrap.setEnabled(false);
      if (what !== 'say' && what !== 'pick') entry.input.blur();
      if (working) openJob(pub, now);
      else if (what === 'wait') openWait(pub, priv, minePage(now));
      else if (what === 'turn') openTurn(pub, r!);
      else if (what === 'close') openClose(pub, r!);
      else openOver(pub);
    }
    if (r) r.entries.forEach((e, j) => bestCopy(pub.id, r.book, j, e));
    if (what === 'wait') renderRack(pub);
    else if (what === 'turn') syncTurn(r!);
    else if (what === 'close') syncClose(pub, r!);
  }

  /** My sent page (before the host confirms it: from my own table). */
  function minePage(now: Task | null): RevEntry | null {
    if (!now || me === null) return null;
    const v = sent?.v ?? now.mine;
    return v ? { k: now.kind === 'draw' ? 'd' : 'g', by: me, v } : null;
  }

  // ---- phone keyboard ----

  const vv = window.visualViewport;
  const onKb = () => {
    if (!vv) return;
    const kb = vv.scale > 1.05 ? 0 : Math.max(0, window.innerHeight - vv.height);
    el.classList.toggle('kb', kb > 120);
    el.style.setProperty('--kb', kb > 120 ? `${Math.round(kb)}px` : '0px');
  };
  vv?.addEventListener('resize', onKb);

  return {
    update(v, viewer) {
      view = v;
      if (viewer !== me) {
        me = viewer;
        names = new Names(players, me);
      }
      render();
    },
    destroy() {
      keep();
      clearInterval(clock);
      for (const t of timers) clearTimeout(t);
      window.removeEventListener('pagehide', keep);
      document.removeEventListener('visibilitychange', onHide);
      vv?.removeEventListener('resize', onKb);
      dropPage?.();
      for (const d of drops) d();
      pad.destroy();
      scrap.destroy();
      scr.destroy();
    },
  };
}
