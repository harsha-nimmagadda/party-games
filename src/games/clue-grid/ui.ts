/**
 * Clue Grid UI: one chart per phone, always 25 tiles without scrolling.
 *  - Navigators see the key tinted on the chart (crew symbol + pattern) and write a clue and a number;
 *  - diggers of the crew on turn plant a flag on a tile (everybody sees the flags) and dig it up;
 *  - everybody else watches.
 * The chart, the clue box and the banner are built once and then patched, so typing and motion survive updates.
 *
 * A dig is held back for a moment: when a view arrives with a newly dug tile, the tile shakes and sprays sand first and
 * only then is that view drawn (with the newest one that came in meanwhile).
 *
 * Shared device (viewer null with several local people): the UI acts for the first local digger of the crew on turn.
 */
import { burstConfetti, PartyScreen, TextEntry } from '../../party/kit';
import { openModal, type ModalHandle } from '../../ui/dialog';
import { h } from '../../ui/dom';
import type { GameUI, Seat, UICtx } from '../types';
import { clearWidths, fitSize, nice, sym, symOf } from './art';
import { clueProblem, CREWS, diggers, MAX_CLUE, SAND, TRAP, type CGAction, type CGPriv, type CGPub, type CGSettings, type CGView, type Clue, type Team } from './engine';
import { guideCard, guideSeen } from './guide';
import { clueList, KIND, numText, roundReason } from './results';
import { play } from './sounds';

const NUMS: (number | null)[] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, null];
const DIG_MS = 720;
const SWIRL_MS = 2300;
const GRAINS = 14;

const other = (t: Team): Team => (t === 0 ? 1 : 0);
const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

interface Tile {
  el: HTMLButtonElement;
  icon: HTMLElement;
  word: HTMLElement;
  flags: HTMLElement;
  /** What is drawn now, to patch only what changed. */
  sig: string;
}

/** One update from the shell. */
interface Shown {
  view: CGView;
  viewer: Seat | null;
  canAct: boolean;
}

export function createUI(ctx: UICtx<CGAction, CGSettings>): GameUI<CGPub, CGPriv> {
  const scr = new PartyScreen(ctx.mount, { className: 'cg' });
  scr.countdown.onLow = () => ctx.sound('tick');
  const name = (s: Seat) => ctx.players[s]?.name ?? 'Someone';
  const shared = ctx.localSeats.length > 1;

  let cur: Shown | null = null;
  let waiting: Shown | null = null;
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const later = (ms: number, fn: () => void) => {
    const t = setTimeout(() => (timers.delete(t), fn()), ms);
    timers.add(t);
    return t;
  };
  const act = (a: CGAction, seat?: Seat) => ctx.act(a, seat);

  // ---- top: crews, banner, clue log -------------------------------------------------------------
  const pill = (t: Team) => {
    const pips = h('span', { class: 'cg-pips' });
    const left = h('b', { class: 'cg-left' });
    const el = h('div', { class: `cg-crew t${t}` }, sym(symOf(t)), h('span', { class: 'cg-crew-name' }, h('span', null, CREWS[t].short, h('span', { class: 'cg-word-crew', text: ' crew' })), pips), h('span', { class: 'cg-crew-left' }, left, h('small', { text: 'left' })));
    return { el, pips, left };
  };
  const pills = [pill(0), pill(1)] as const;
  const banner = h('div', { class: 'cg-banner', attrs: { 'aria-live': 'polite' } });
  const logBar = h('button', { class: 'cg-logbar', attrs: { type: 'button' }, on: { click: () => openLog() } });
  scr.setPrompt(h('div', { class: 'cg-top' }, h('div', { class: 'cg-crews' }, pills[0].el, pills[1].el), banner, logBar));
  let logModal: ModalHandle | null = null;

  // ---- the chart ----------------------------------------------------------------------------------
  let onTile: ((card: number) => void) | null = null;
  const tiles: Tile[] = Array.from({ length: 25 }, (_, i) => {
    const icon = h('span', { class: 'cg-ico' });
    const word = h('span', { class: 'cg-w' });
    const flags = h('span', { class: 'cg-flags' });
    const el = h('button', { class: 'cg-tile', attrs: { type: 'button' }, on: { click: () => onTile?.(i) } }, icon, word, flags);
    // Towards the middle of the chart, for the whirlpool.
    el.style.setProperty('--cx', String(2 - (i % 5)));
    el.style.setProperty('--cy', String(2 - Math.floor(i / 5)));
    return { el, icon, word, flags, sig: '' };
  });
  const grid = h('div', { class: 'cg-grid', attrs: { role: 'group', 'aria-label': 'Chart' } }, ...tiles.map((t) => t.el));
  const chart = h('div', { class: 'cg-chart' }, grid);
  scr.setBody(chart);

  /** The largest word size that fits each tile, long words included. */
  function fit() {
    const r = tiles[0]!.el.getBoundingClientRect();
    // During the whirlpool the tiles are scaled: keep the sizes.
    if (r.width < 20 || grid.classList.contains('swirl')) return;
    const w = tiles[0]!.el.clientWidth;
    const hgt = tiles[0]!.el.clientHeight;
    const big = Math.min(26, Math.max(14, Math.min(hgt * 0.38, w * 0.3)));
    for (const t of tiles) {
      const text = t.word.textContent ?? '';
      if (!text) continue;
      const dug = t.el.classList.contains('rv');
      t.word.style.fontSize = `${fitSize(text, w - 3, dug ? Math.max(12, big * 0.8) : big)}px`;
    }
  }
  const watch = new ResizeObserver(fit);
  watch.observe(grid);
  void document.fonts?.load('600 16px "Cabin Condensed"').then(() => {
    clearWidths();
    fit();
  });

  // ---- clue box (Navigator) -------------------------------------------------------------------------
  let num: number | null = 1;
  let board: string[] = [];
  const info = h('span', { class: 'cg-info', attrs: { 'aria-live': 'polite' } });
  const entry = new TextEntry({
    max: MAX_CLUE,
    placeholder: 'One-word clue',
    submitText: 'Send',
    clearOnSubmit: false,
    onSubmit: (text) => {
      const bad = clueProblem(text, board);
      if (bad) {
        syncClue();
        ctx.sound('error');
      } else act({ t: 'clue', word: text, num });
    },
  });
  entry.input.setAttribute('autocapitalize', 'none');
  entry.input.addEventListener('input', () => syncClue());
  const step = (d: number) => {
    num = NUMS[Math.max(0, Math.min(NUMS.length - 1, NUMS.indexOf(num) + d))]!;
    syncClue();
  };
  const less = h('button', { class: 'cg-step', text: '−', attrs: { type: 'button', 'aria-label': 'Fewer tiles' }, on: { click: () => step(-1) } });
  const more = h('button', { class: 'cg-step', text: '+', attrs: { type: 'button', 'aria-label': 'More tiles' }, on: { click: () => step(1) } });
  const numEl = h('b', { class: 'cg-num' });
  const clueBox = h('div', { class: 'cg-cluebox' }, entry.el, h('div', { class: 'cg-stepper' }, less, h('div', { class: 'cg-numbox' }, numEl, info), more));
  function syncClue() {
    const bad = entry.value ? clueProblem(entry.value, board) : null;
    numEl.textContent = numText(num);
    less.disabled = num === NUMS[0];
    more.disabled = num === null;
    info.textContent = bad ?? (num === null || num === 0 ? 'no dig limit' : `${num === 1 ? 'tile' : 'tiles'}, up to ${num + 1} digs`);
    info.classList.toggle('bad', !!bad);
  }

  // ---- footer: rebuilt only when its content changes (keeps the keyboard open) ---------------------
  let footKey = '';
  function foot(key: string, make: () => (HTMLElement | null)[]) {
    if (key === footKey) return;
    footKey = key;
    scr.setFooter(...make());
  }
  const button = (text: string, cls: string, onClick: (() => void) | null) => {
    const b = h('button', { class: `btn big ${cls}`, text, attrs: { type: 'button' }, on: onClick ? { click: onClick } : {} });
    b.disabled = !onClick;
    return b;
  };
  const say = (text: string) => foot(`say:${text}`, () => [h('p', { class: 'cg-say', text })]);

  // ---- small announcements ---------------------------------------------------------------------------
  function ribbon(text: string) {
    chart.querySelector('.cg-ribbon')?.remove();
    const el = h('div', { class: 'cg-ribbon', text, attrs: { role: 'status' } });
    chart.append(el);
    later(4200, () => el.remove());
  }

  function spray(card: number) {
    if (calm()) return;
    const t = tiles[card]!.el;
    const box = h('span', { class: 'cg-spray', attrs: { 'aria-hidden': 'true' } });
    box.style.left = `${t.offsetLeft + t.offsetWidth / 2}px`;
    box.style.top = `${t.offsetTop + t.offsetHeight / 2}px`;
    for (let i = 0; i < GRAINS; i++) {
      const g = h('i');
      const a = -Math.PI * (0.1 + (0.8 * (i + Math.random())) / GRAINS);
      const d = 26 + Math.random() * 40;
      g.style.setProperty('--x', `${Math.cos(a) * d}px`);
      g.style.setProperty('--y', `${Math.sin(a) * d}px`);
      g.style.setProperty('--d', `${(i % 2) * 300 + Math.random() * 90}ms`);
      box.append(g);
    }
    chart.append(box);
    later(1300, () => box.remove());
  }

  // ---- drawing ---------------------------------------------------------------------------------------
  let shownRound = 0;
  let shownRev: number[] = [];
  let lastMark = '';
  let lastClue = '';
  let movedKey = '';
  let bannerSig = '';
  let myFlag: number | null = null;
  /** The whirlpool plays before the rest of the chart is uncovered. */
  let swirling = false;

  function drawTiles(pub: CGPub, key: number[] | null, tap: boolean, mine: number, team: Team | null, fresh: Set<number>) {
    const done = pub.phase === 'result' || pub.phase === 'over';
    const flags: Seat[][] = Array.from({ length: 25 }, () => []);
    pub.point.forEach((c, seat) => c >= 0 && !pub.gone[seat] && flags[c]!.push(seat));
    tiles.forEach((t, i) => {
      const r = pub.rev[i]!;
      const k = key ? key[i]! : -1;
      const w = nice(pub.words[i]!);
      const last = pub.last?.card === i && r >= 0;
      const who = r < 0 ? flags[i]! : [];
      const cls = ['cg-tile'];
      if (r >= 0) cls.push('rv', `r${r}`);
      else if (k >= 0) cls.push(`k${k}`, ...(done ? ['ghost'] : []));
      if (team !== null && k === team && r < 0 && !done) cls.push('ours');
      if (last) cls.push('last');
      if (mine === i) cls.push('mine');
      if (tap && r < 0) cls.push('tap');
      const sig = `${cls.join(' ')}|${w}|${who.join()}|${pub.turn}`;
      const isNew = fresh.has(i);
      if (sig === t.sig && !isNew) return;
      t.sig = sig;
      t.el.className = cls.join(' ') + (isNew ? ' fresh' : '');
      t.el.disabled = !(tap && r < 0);
      if (t.word.textContent !== w) t.word.textContent = w;
      const shown = r >= 0 ? r : k;
      t.icon.replaceChildren(...(shown >= 0 ? [sym(symOf(shown))] : []));
      t.flags.replaceChildren(
        ...who.slice(0, who.length > 2 ? 1 : 2).map((s) => h('span', { class: `cg-flag t${pub.turn}${mine === i && ctx.localSeats.includes(s) ? ' me' : ''}`, text: Array.from(name(s)).slice(0, 3).join('') })),
        ...(who.length > 2 ? [h('span', { class: `cg-flag t${pub.turn}`, text: `+${who.length - 1}` })] : []),
      );
      const state = r >= 0 ? `, dug up: ${KIND[r]}${last ? ', last dig' : ''}` : k >= 0 ? `, ${KIND[k]}` : '';
      t.el.setAttribute('aria-label', `${w}${state}${who.length ? `, flags: ${who.map(name).join(', ')}` : ''}`);
      t.el.setAttribute('aria-pressed', String(mine === i));
    });
    fit();
  }

  function drawTop(pub: CGPub, viewer: Seat | null) {
    const playing = pub.phase === 'clue' || pub.phase === 'guess';
    const need = Math.floor(pub.rounds / 2) + 1;
    ([0, 1] as Team[]).forEach((t) => {
      const p = pills[t];
      const on = playing && !pub.hold && pub.turn === t;
      p.el.classList.toggle('on', on);
      p.el.setAttribute('aria-label', `${CREWS[t].name}: ${pub.left[t]} left${pub.rounds > 1 ? `, ${pub.wins[t]} of ${need} rounds won` : ''}${on ? ', on turn' : ''}`);
      p.left.textContent = String(pub.left[t]);
      p.pips.replaceChildren(...(pub.rounds > 1 ? Array.from({ length: need }, (_, i) => h('i', { class: i < pub.wins[t] ? 'won' : '' })) : []));
    });
    // Only when it says something new: flags come and go under the same clue.
    const [cls, ...nodes] = bannerFor(pub, viewer);
    const sig = `${cls}|${pub.log.length}|${nodes.map((n) => n.textContent).join('|')}`;
    if (sig !== bannerSig) {
      const sameClue = pub.phase === 'guess' && bannerSig.startsWith(`${cls}|${pub.log.length}|`);
      bannerSig = sig;
      banner.className = `cg-banner ${cls}${sameClue ? ' still' : ''}`;
      banner.replaceChildren(...nodes);
    }
    const past = (pub.phase === 'guess' ? pub.log.slice(0, -1) : pub.log).slice().reverse();
    logBar.disabled = pub.log.length === 0;
    logBar.setAttribute('aria-label', `All clues of this round (${pub.log.length})`);
    logBar.replaceChildren(
      h('span', { class: 'cg-logbar-in' }, ...(past.length ? past.slice(0, 6).map(chip) : [h('span', { class: 'cg-none', text: pub.phase === 'guess' ? 'First clue of the round' : 'No clues yet' })])),
      pub.log.length ? h('b', { class: 'cg-all', text: `All ${pub.log.length}` }) : '',
    );
  }

  const chip = (c: Clue) => h('span', { class: `cg-chip t${c.team}` }, sym(symOf(c.team)), h('b', { text: `${c.word} ${numText(c.num)}` }), h('small', { text: `found ${c.got}` }));

  function two(main: string, sub: string): HTMLElement {
    return h('span', { class: 'cg-two' }, h('b', { text: main }), h('small', { text: sub }));
  }

  function bannerFor(pub: CGPub, viewer: Seat | null): [string, ...HTMLElement[]] {
    const t = pub.turn;
    if (pub.phase === 'result' || pub.phase === 'over') {
      const r = pub.result!;
      if (swirling) return ['t3', sym('whirl'), two('The whirlpool!', `${r.by === null ? 'Somebody' : name(r.by)} dug it up.`)];
      return [`t${r.winner} done`, sym(symOf(r.winner)), two(`${CREWS[r.winner].name} wins the round`, roundReason(r, name, pub.log, pub.key ?? []))];
    }
    if (pub.phase === 'guess' && pub.clue) {
      const c = pub.clue;
      const digs = pub.digs === null ? 'no dig limit' : `${pub.digs} ${pub.digs === 1 ? 'dig' : 'digs'} left`;
      const word = h('b', { class: 'cg-clue-word', text: c.word });
      // Long clues stay on one line.
      word.style.setProperty('--n', String(Math.max(9, Array.from(c.word).length)));
      return [`t${t} clue${Array.from(c.word).length > 13 ? ' long' : ''}`, h('span', { class: 'cg-clue-main' }, word, h('b', { class: 'cg-clue-num', text: numText(c.num) })), h('span', { class: 'cg-clue-sub' }, sym('shovel'), h('b', { text: digs }), h('small', { text: `clue by ${name(c.by)}` }))];
    }
    if (pub.hold && pub.last) {
      const l = pub.last;
      const digger = pub.team[l.by]!;
      const good = l.kind === digger;
      const what = l.kind === SAND ? 'empty sand' : good ? `${CREWS[digger].short} treasure` : `the other crew's treasure`;
      return [`k${l.kind}`, sym(symOf(l.kind)), two(`${nice(pub.words[l.card]!)}: ${what}`, `${good ? 'No digs left.' : `${name(l.by)}'s dig ends the turn.`} Next: ${CREWS[t].name}`)];
    }
    const g = pub.givers[t];
    const late = pub.timeout ? 'Time ran out. ' : '';
    if (viewer === g) return [`t${t} wait`, sym('compass'), two('Your clue, Navigator', `${late}Link your ${t === 0 ? 'gems' : 'shells'} with one word.`)];
    return [`t${t} wait`, sym('compass'), two(`${name(g)} is writing a clue`, `${late}Navigator of the ${CREWS[t].name}`)];
  }

  function openLog() {
    const pub = cur?.view.pub;
    if (!pub || !pub.log.length) return;
    logModal = openModal({ title: 'Clues this round', variant: 'small', transient: true, body: [clueList(pub.log, pub.words, pub.rev, name)], onClose: () => (logModal = null) });
  }

  // ---- first-time guide: a card over the chart, never in the way of a timed turn -------------------------
  let guide: HTMLElement | null = null;
  function syncGuide(pub: CGPub, viewer: Seat | null, canAct: boolean) {
    const busy = (canAct && pub.timer !== null) || pub.phase === 'result' || pub.phase === 'over';
    if (guide && busy) {
      guide.remove();
      guide = null;
    } else if (!guide && !busy && !guideSeen() && (viewer !== null || shared)) {
      guide = guideCard(() => {
        guide?.remove();
        guide = null;
      });
      scr.el.append(guide);
    }
  }

  // ---- one view ------------------------------------------------------------------------------------------
  function render(): void {
    if (!cur) return;
    const { view, viewer, canAct } = cur;
    const { pub, priv } = view;
    const team: Team | null = viewer !== null ? (pub.team[viewer] ?? null) : null;
    const giver = viewer !== null && team !== null && pub.givers[team] === viewer;
    const newRound = pub.round !== shownRound;
    if (newRound) {
      shownRound = pub.round;
      shownRev = pub.rev.slice();
      entry.clear();
      num = 1;
      lastClue = '';
      myFlag = null;
      logModal?.close();
    }
    const fresh = new Set<number>();
    pub.rev.forEach((r, i) => r >= 0 && (shownRev[i] ?? -1) < 0 && fresh.add(i));
    shownRev = pub.rev.slice();
    effects(pub, viewer, team, fresh);

    scr.setHeader(pub.rounds > 1 ? `Round ${pub.round}` : 'One round', team === null ? (shared ? '' : 'Watching') : `You: ${CREWS[team].short} ${giver ? 'Navigator' : 'digger'}`);
    scr.el.dataset.crew = team === null ? '' : String(team);
    scr.countdown.sync(pub.timer ? pub.timer.n : null, pub.timer?.limitMs ?? 0);
    drawTop(pub, viewer);
    syncGuide(pub, viewer, canAct);
    onTile = null;

    if (pub.phase === 'result' || pub.phase === 'over') {
      drawTiles(pub, swirling ? null : pub.key, false, -1, team, fresh);
      const local = viewer === null && shared ? ctx.localSeats[0] : undefined;
      const mayGo = pub.phase === 'result' && !swirling && (canAct || local !== undefined);
      foot(mayGo ? `next:${roundsDone(pub)}` : 'none', () => (mayGo ? [button(roundsDone(pub) ? 'See the results' : 'Next round', 'primary', () => act({ t: 'next' }, local))] : []));
      return;
    }

    const key = priv?.key ?? null;
    if (pub.phase === 'clue') {
      drawTiles(pub, key, false, -1, team, fresh);
      board = pub.words;
      if (pub.hold === 2) {
        const next = name(pub.givers[pub.turn]);
        foot(`pass:${next}`, () => [button(`Pass the phone to ${next}`, 'primary', () => act({ t: 'next' }, ctx.localSeats[0]))]);
      } else if (giver && team === pub.turn) {
        syncClue();
        foot('clue', () => [clueBox]);
      } else say(giver ? 'You are next. Plan a clue that links several of your tiles.' : team === pub.turn ? 'Your crew digs as soon as the clue is here.' : `The ${CREWS[pub.turn].name} digs next.`);
      return;
    }

    // guess
    const crewNow = diggers(pub, pub.turn);
    const actor = viewer !== null ? (canAct && crewNow.includes(viewer) ? viewer : null) : shared ? (crewNow.find((s) => ctx.localSeats.includes(s)) ?? null) : null;
    if (actor === null) {
      drawTiles(pub, key, false, -1, team, fresh);
      say(giver && team === pub.turn ? 'Your crew is digging. No hints, no faces!' : `The ${CREWS[pub.turn].name} is digging.`);
      return;
    }
    const seat = viewer === null ? actor : undefined;
    const sent = pub.point[actor] ?? -1;
    if (myFlag !== null && (myFlag === sent || (myFlag >= 0 && pub.rev[myFlag]! >= 0))) myFlag = null;
    const at = myFlag ?? sent;
    drawTiles(pub, key, true, at, team, fresh);
    onTile = (card) => {
      if (waiting) return;
      myFlag = at === card ? -1 : card;
      play('flag');
      act({ t: 'point', card: myFlag }, seat);
      render();
    };
    const canEnd = pub.made >= 1;
    foot(`dig:${at}:${canEnd}:${pub.turn}:${actor}`, () => [
      h(
        'div',
        { class: 'cg-dig' },
        button(at >= 0 ? `Dig up ${nice(pub.words[at]!)}` : shared ? `${CREWS[pub.turn].short}: tap a tile` : 'Tap a tile first', `t${pub.turn}`, at >= 0 ? () => dig(at, seat) : null),
        canEnd ? button('End turn', 'ghost', () => !waiting && act({ t: 'pass' }, seat)) : null,
      ),
    ]);
  }

  function dig(card: number, seat?: Seat) {
    if (waiting) return;
    myFlag = null;
    act({ t: 'reveal', card }, seat);
  }

  /** Sounds and big moments, once per change. */
  function effects(pub: CGPub, viewer: Seat | null, team: Team | null, fresh: Set<number>) {
    const mark = `${pub.round}:${pub.phase}`;
    const first = lastMark === '';
    const changed = mark !== lastMark;
    lastMark = mark;
    if (fresh.size && pub.last) {
      const k = pub.last.kind;
      const digger = pub.team[pub.last.by]!;
      if (k === TRAP) play('whirl');
      else if (k === SAND) play('sand');
      else if (k === digger) play(k === 0 ? 'gem' : 'shell');
      else play('theirs');
    }
    if (changed && !first && pub.phase === 'result' && pub.result) {
      const r = pub.result;
      const cheer = () => {
        if (team !== null && team !== r.winner) return;
        play('round');
        burstConfetti(chart, { colors: [CREWS[r.winner].color, '#f0b93a', '#fff3dc'] });
      };
      if (r.how === 'trap' && fresh.size && !calm()) {
        swirling = true;
        later(500, () => grid.classList.add('swirl'));
        later(SWIRL_MS, () => {
          swirling = false;
          grid.classList.remove('swirl');
          render();
          cheer();
        });
      } else cheer();
    }
    const clue = pub.clue ? `${pub.round}:${pub.log.length}` : '';
    if (clue && clue !== lastClue) {
      if (!first) play('clue');
      if (pub.clue!.by === viewer || shared) {
        entry.clear();
        num = 1;
      }
    }
    if (clue) lastClue = clue;
    const mv = pub.moved ? `${pub.round}:${pub.moved.seat}` : '';
    if (mv && mv !== movedKey) {
      const me = pub.moved!.seat === viewer;
      ribbon(`${me ? 'You join' : `${name(pub.moved!.seat)} joins`} the ${CREWS[pub.moved!.team].name}, so both crews can play on.`);
    }
    movedKey = mv;
  }

  return {
    update(view, viewer, canAct) {
      const next = { view, viewer, canAct };
      if (waiting) {
        waiting = next;
        return;
      }
      const pub = view.pub;
      // A newly dug tile on the chart that is already on screen: dig first, then show it.
      const fresh = cur && pub.round === shownRound ? pub.rev.findIndex((r, i) => r >= 0 && (shownRev[i] ?? -1) < 0) : -1;
      if (fresh < 0) {
        cur = next;
        render();
        return;
      }
      waiting = next;
      tiles[fresh]!.el.classList.add('digging');
      play('scoop');
      spray(fresh);
      later(calm() ? 260 : DIG_MS, () => {
        cur = waiting;
        waiting = null;
        tiles[fresh]!.el.classList.remove('digging');
        render();
      });
    },
    destroy() {
      for (const t of timers) clearTimeout(t);
      timers.clear();
      watch.disconnect();
      logModal?.close();
      scr.destroy();
    },
  };
}

const roundsDone = (p: CGPub): boolean => Math.max(...p.wins) > Math.floor(p.rounds / 2) || ([0, 1] as Team[]).some((t) => p.team.filter((x, i) => x === t && !p.gone[i]).length < 2 && p.team.filter((x, i) => x === other(t) && !p.gone[i]).length < 3);
