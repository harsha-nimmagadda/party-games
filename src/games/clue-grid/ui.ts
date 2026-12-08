/**
 * Clue Grid UI (party kit). One screen per phone:
 *  - Navigators see the secret key tinted on the map and type a clue + number;
 *  - diggers of the crew on turn tap tiles to point at them (pointers are shown to everyone) and press "Dig";
 *  - everybody else watches. The map is re-rendered on each update; the clue box is persistent.
 * Shared screen (viewer null with several local humans, e.g. vs computer with two humans): the UI acts for the first
 * local digger of the crew on turn.
 */
import { avatar, bigButton, burstConfetti, buttonRow, injectStyle, note, PartyScreen, promptCard, teamColor, TextEntry } from '../../party/kit';
import { h } from '../../ui/dom';
import type { GameUI, Seat, UICtx } from '../types';
import { clueProblem, diggers, MAX_CLUE, SAND, TRAP, type CGAction, type CGPriv, type CGPub, type CGSettings, type CGView, type Team } from './engine';

const CREW = ['Pink', 'Cyan'] as const;
const NUMS: (number | null)[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 0, null];

const CSS = `
.cg { gap: 10px; }
.cg .cg-top { display: flex; flex-direction: column; gap: 8px; }
.cg .cg-crews { display: flex; gap: 8px; }
.cg .cg-crew { flex: 1 1 0; min-width: 0; display: flex; align-items: center; gap: 8px; padding: 6px 10px; border-radius: 16px; background: var(--panel); border: 2px solid transparent; color: var(--text); transition: border-color .2s, transform .2s; }
.cg .cg-crew.on { border-color: var(--crew); transform: scale(1.02); box-shadow: 0 0 18px -6px var(--crew); }
.cg .cg-crew-dot { width: 14px; height: 14px; border-radius: 50%; background: var(--crew); flex: none; }
.cg .cg-crew-name { font-weight: 900; flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cg .cg-crew-left { font-weight: 900; font-size: 1.35rem; color: var(--crew); font-variant-numeric: tabular-nums; }
.cg .cg-crew-wins { font-size: .75rem; font-weight: 800; color: var(--dim); }
.cg .cg-clue { display: flex; align-items: center; justify-content: center; gap: 10px; flex-wrap: wrap; padding: 8px 12px; border-radius: 18px; background: var(--panel-solid); border: 3px solid var(--crew, var(--border)); min-height: 52px; animation: pop-in .25s cubic-bezier(.2, 1.4, .5, 1); }
.cg .cg-clue-word { font-family: var(--font-display); font-weight: 900; font-size: clamp(1.3rem, 6vw, 1.9rem); letter-spacing: .04em; text-transform: uppercase; overflow-wrap: anywhere; }
.cg .cg-clue-num { font-weight: 900; font-size: 1.2rem; background: var(--crew); color: #1b1035; border-radius: 999px; min-width: 2.2em; padding: 2px 10px; text-align: center; }
.cg .cg-clue-sub { flex-basis: 100%; text-align: center; color: var(--dim); font-weight: 700; font-size: .85rem; }
.cg .cg-clue.wait { border-style: dashed; }
.cg .cg-grid { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 5px; }
.cg .cg-card {
  position: relative; min-height: 50px; aspect-ratio: 1.3; padding: 3px 2px 12px; border-radius: 10px; border: 0;
  background: #f6e7c4; color: #3a2508; box-shadow: 0 3px 0 #b8975a; font-weight: 900; text-transform: uppercase;
  font-size: clamp(.56rem, 2.55vw, .9rem); letter-spacing: .01em; line-height: 1.05; display: flex; align-items: center; justify-content: center;
  overflow: hidden; overflow-wrap: anywhere; transition: transform .08s;
}
.cg .cg-card.long { font-size: clamp(.48rem, 2.1vw, .78rem); }
.cg .cg-card:active:not(:disabled) { transform: translateY(2px); box-shadow: 0 1px 0 #b8975a; }
.cg .cg-card:disabled { cursor: default; }
.cg .cg-card.tap { cursor: pointer; }
.cg .cg-card.mine { box-shadow: 0 0 0 3px var(--accent), 0 3px 0 #b8975a; }
.cg .cg-card.k0, .cg .cg-card.k1 { box-shadow: inset 0 0 0 4px var(--kc), 0 3px 0 #b8975a; }
.cg .cg-card.k2 { box-shadow: inset 0 0 0 4px #c9b38a, 0 3px 0 #b8975a; opacity: .85; }
.cg .cg-card.k3 { box-shadow: inset 0 0 0 4px #1b1035, 0 3px 0 #b8975a; background: #e7d3ff; }
.cg .cg-card.k0.mine, .cg .cg-card.k1.mine, .cg .cg-card.k2.mine, .cg .cg-card.k3.mine { box-shadow: inset 0 0 0 4px var(--kc, #c9b38a), 0 0 0 3px var(--accent); }
.cg .cg-card.rv { color: #1b1035; box-shadow: 0 2px 0 rgba(8, 0, 30, .5); }
.cg .cg-card.rv .cg-w { opacity: .55; font-size: .85em; }
.cg .cg-card.rv.r0, .cg .cg-card.rv.r1 { background: var(--kc); }
.cg .cg-card.rv.r2 { background: #8c7a5a; color: #f6e7c4; }
.cg .cg-card.rv.r3 { background: #1b1035; color: #e7d3ff; }
.cg .cg-card.ghost { opacity: .6; }
.cg .cg-card .cg-ico { position: absolute; top: 2px; right: 3px; font-size: .8rem; line-height: 1; }
.cg .cg-card.flip { animation: cg-flip .55s ease-out both; }
@keyframes cg-flip { 0% { transform: rotateY(90deg) scale(.9); } 60% { transform: rotateY(-12deg) scale(1.06); } 100% { transform: none; } }
.cg .cg-card.r3.flip { animation: cg-flip .55s ease-out both, cg-shake .5s .55s ease-in-out; }
@keyframes cg-shake { 20%, 60% { transform: translateX(-4px) rotate(-3deg); } 40%, 80% { transform: translateX(4px) rotate(3deg); } }
.cg .cg-ptrs { position: absolute; left: 2px; bottom: 2px; display: flex; }
.cg .cg-ptrs .avatar { width: 15px; height: 15px; font-size: .45rem; margin-right: -4px; border: 1px solid #1b1035; }
.cg .cg-ptrs b { font-size: .6rem; margin-left: 6px; color: #3a2508; }
.cg .cg-log { display: flex; flex-wrap: wrap; gap: 6px; justify-content: center; }
.cg .cg-chip { display: inline-flex; gap: 6px; align-items: center; padding: 3px 10px; border-radius: 999px; background: var(--panel); border: 2px solid var(--crew); font-weight: 800; font-size: .82rem; }
.cg .cg-chip i { font-style: normal; color: var(--dim); }
.cg .cg-nums { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 6px; }
.cg .cg-num { min-height: 42px; border-radius: 14px; border: 2px solid var(--border); background: var(--panel); color: var(--text); font-weight: 900; font-size: 1.05rem; }
.cg .cg-num.on { background: var(--accent); color: var(--accent-ink); border-color: var(--accent); }
.cg .cg-hint { margin: 0; min-height: 1.2em; text-align: center; font-weight: 700; font-size: .85rem; color: var(--dim); }
.cg .cg-hint.bad { color: var(--danger); }
.cg .cg-role { text-align: center; font-weight: 800; font-size: .85rem; color: var(--dim); margin: 0; }
.cg .cg-role b { color: var(--crew); }
.cg .cg-legend { display: flex; gap: 10px; justify-content: center; flex-wrap: wrap; font-size: .78rem; font-weight: 700; color: var(--dim); }
@media (min-width: 560px) { .cg .cg-grid { gap: 8px; } .cg .cg-card { min-height: 64px; } }
`;

export function createUI(ctx: UICtx<CGAction, CGSettings>): GameUI<CGPub, CGPriv> {
  injectStyle('clue-grid', CSS);
  const scr = new PartyScreen(ctx.mount, { className: 'cg' });
  scr.countdown.onLow = () => ctx.sound('tick');
  const players = ctx.players;
  const name = (s: Seat) => players[s]?.name ?? '?';
  let last: { view: CGView; viewer: Seat | null; canAct: boolean } | null = null;

  // Persistent clue box.
  let num: number | null = 1;
  let clueBoard: string[] = [];
  const hint = h('p', { class: 'cg-hint' });
  const entry = new TextEntry({
    max: MAX_CLUE,
    placeholder: 'One-word clue',
    submitText: 'Send',
    clearOnSubmit: false,
    onSubmit: (text) => {
      const bad = clueProblem(text, clueBoard);
      if (bad) {
        showHint(bad, true);
        ctx.sound('error');
        return;
      }
      act({ t: 'clue', word: text, num });
    },
  });
  entry.input.setAttribute('autocapitalize', 'none');
  entry.input.addEventListener('input', () => {
    const v = entry.value;
    const bad = v ? clueProblem(v, clueBoard) : null;
    showHint(bad ?? numText(), !!bad);
  });
  const numsEl = h('div', { class: 'cg-nums', attrs: { role: 'radiogroup', 'aria-label': 'How many tiles' } });
  const numBtns = NUMS.map((v) =>
    h('button', {
      class: 'cg-num',
      text: v === null ? '∞' : String(v),
      attrs: { type: 'button', role: 'radio', 'aria-label': v === null ? 'unlimited' : String(v) },
      on: { click: () => ((num = v), syncNums(), showHint(numText(), false)) },
    }),
  );
  numsEl.append(...numBtns);
  const syncNums = () => numBtns.forEach((b, i) => (b.classList.toggle('on', NUMS[i] === num), b.setAttribute('aria-checked', String(NUMS[i] === num))));
  syncNums();
  const numText = () => (num === null || num === 0 ? `${num === 0 ? '0' : '∞'}: your crew may dig as many tiles as they like` : `${num}: your crew gets up to ${num + 1} digs`);
  function showHint(text: string, bad: boolean) {
    hint.textContent = text;
    hint.classList.toggle('bad', bad);
  }
  const clueBox = h('div', { class: 'cg-top' }, entry.el, numsEl, hint);

  // Local UI memory.
  let shownRev: number[] = [];
  let roundKey = '';
  let lastPhase = '';
  let lastClueKey = '';
  let optimisticPoint: number | null = null;

  const act = (a: CGAction, seat?: Seat) => ctx.act(a, seat);

  function crewPills(pub: CGPub): HTMLElement {
    const pill = (t: Team) => {
      const el = h(
        'div',
        { class: `cg-crew${pub.turn === t && (pub.phase === 'clue' || pub.phase === 'guess') ? ' on' : ''}` },
        h('i', { class: 'cg-crew-dot' }),
        h('span', { class: 'cg-crew-name', text: `${CREW[t]} crew` }),
        h('span', { class: 'cg-crew-wins', text: pub.rounds > 1 ? `${pub.wins[t]} won` : '' }),
        h('span', { class: 'cg-crew-left', text: String(pub.left[t]), attrs: { title: 'tiles left' } }),
      );
      el.style.setProperty('--crew', teamColor(t));
      return el;
    };
    return h('div', { class: 'cg-crews' }, pill(0), pill(1));
  }

  function clueBanner(pub: CGPub): HTMLElement {
    const t = pub.turn;
    let el: HTMLElement;
    if (pub.phase === 'guess' && pub.clue) {
      const c = pub.clue;
      const digs = pub.digs === null ? 'no dig limit' : `${pub.digs} dig${pub.digs === 1 ? '' : 's'} left`;
      el = h(
        'div',
        { class: 'cg-clue' },
        h('span', { class: 'cg-clue-word', text: c.word }),
        h('span', { class: 'cg-clue-num', text: c.num === null ? '∞' : String(c.num) }),
        h('span', { class: 'cg-clue-sub', text: `${name(c.by)} for the ${CREW[t]} crew · ${digs}` }),
      );
    } else {
      const g = pub.givers[t];
      el = h(
        'div',
        { class: 'cg-clue wait' },
        avatar(name(g), g, 'sm', teamColor(t)),
        h('span', { class: 'cg-clue-sub', text: `${pub.timeout ? "Time's up! " : ''}${name(g)} (${CREW[t]} navigator) is thinking of a clue…` }),
      );
      el.querySelector('.cg-clue-sub')!.setAttribute('style', 'flex-basis:auto');
    }
    el.style.setProperty('--crew', teamColor(t));
    return el;
  }

  /** The 5x5 map. `key` = what this phone may know (navigator key, or the revealed key after the round). */
  function grid(pub: CGPub, key: number[] | null, onTap: ((card: number) => void) | null, myPoint: number): HTMLElement {
    const fresh = new Set<number>();
    pub.rev.forEach((r, i) => r >= 0 && (shownRev[i] ?? -1) < 0 && shownRev.length === 25 && fresh.add(i));
    shownRev = pub.rev.slice();
    const pointers: Seat[][] = Array.from({ length: 25 }, () => []);
    pub.point.forEach((c, seat) => c >= 0 && !pub.gone[seat] && pointers[c]!.push(seat));
    const over = pub.phase === 'result' || pub.phase === 'over';
    return h(
      'div',
      { class: 'cg-grid', attrs: { role: 'grid', 'aria-label': 'Map' } },
      ...pub.words.map((w, i) => {
        const r = pub.rev[i]!;
        const k = key ? key[i]! : -1;
        const cls = ['cg-card'];
        if (w.length > 8) cls.push('long');
        if (r >= 0) cls.push('rv', `r${r}`);
        else if (k >= 0) cls.push(over ? `rv r${k}` : `k${k}`, ...(over ? ['ghost'] : []));
        if (fresh.has(i)) cls.push('flip');
        if (myPoint === i) cls.push('mine');
        const tappable = !!onTap && r < 0;
        if (tappable) cls.push('tap');
        const shown = r >= 0 ? r : k;
        const ico = shown === TRAP ? '🌀' : shown === SAND ? '' : shown >= 0 && (r >= 0 || over) ? '💎' : '';
        const ptr = pointers[i]!;
        const b = h(
          'button',
          { class: cls.join(' '), attrs: { type: 'button', 'aria-label': `${w}${r >= 0 ? `, ${KIND_TEXT[r]}` : ''}` }, on: tappable ? { click: () => onTap!(i) } : {} },
          h('span', { class: 'cg-w', text: w }),
          ico ? h('span', { class: 'cg-ico', text: ico }) : null,
          ptr.length && r < 0 ? h('span', { class: 'cg-ptrs' }, ...ptr.slice(0, 3).map((s) => avatar(name(s), s, 'sm')), ptr.length > 3 ? h('b', { text: `+${ptr.length - 3}` }) : null) : null,
        );
        if (shown === 0 || shown === 1) b.style.setProperty('--kc', teamColor(shown));
        b.disabled = !tappable;
        return b;
      }),
    );
  }

  function logChips(pub: CGPub): HTMLElement | null {
    const past = pub.phase === 'guess' ? pub.log.slice(0, -1) : pub.log;
    if (!past.length) return null;
    return h(
      'div',
      { class: 'cg-log', attrs: { 'aria-label': 'Clues so far' } },
      ...past.slice(-12).map((c) => {
        const el = h('span', { class: 'cg-chip' }, h('span', { text: c.word.toUpperCase() }), h('i', { text: `${c.num === null ? '∞' : c.num} · found ${c.got}` }));
        el.style.setProperty('--crew', teamColor(c.team));
        return el;
      }),
    );
  }

  function legend(): HTMLElement {
    return h('div', { class: 'cg-legend' }, h('span', { text: '💎 treasure' }), h('span', { text: '▫️ empty sand' }), h('span', { text: '🌀 whirlpool: never dig it!' }));
  }

  function sounds(pub: CGPub, viewer: Seat | null) {
    const rk = `${pub.round}`;
    if (rk !== roundKey) {
      roundKey = rk;
      shownRev = [];
      entry.clear();
      lastClueKey = '';
    }
    const ph = `${pub.round}:${pub.phase}:${pub.turn}:${pub.log.length}`;
    const mine: Team | null = viewer !== null ? (pub.team[viewer] ?? null) : null;
    if (pub.last && shownRev.length === 25 && shownRev[pub.last.card]! < 0 && pub.rev[pub.last.card]! >= 0) {
      const k = pub.last.kind;
      const side = mine ?? pub.turn;
      ctx.sound(k === TRAP ? 'lose' : k === side ? 'hit' : 'miss');
    }
    if (ph !== lastPhase) {
      const prev = lastPhase;
      lastPhase = ph;
      if (prev && pub.phase === 'result' && pub.result) {
        const won = mine === null || pub.result.winner === mine;
        if (won) burstConfetti(undefined, { colors: [teamColor(pub.result.winner), '#ffd23f', '#ffffff'] });
        ctx.sound(won ? 'win' : 'lose');
      } else if (prev && pub.phase === 'clue' && viewer !== null && pub.givers[pub.turn] === viewer) ctx.sound('turn');
    }
    const ck = pub.clue ? `${pub.round}:${pub.log.length}` : '';
    if (ck && ck !== lastClueKey) {
      lastClueKey = ck;
      if (pub.clue && pub.clue.by !== viewer) ctx.sound('flip');
      if (pub.clue && pub.clue.by === viewer) {
        entry.clear();
        showHint('', false);
      }
    }
  }

  function render(view: CGView, viewer: Seat | null, canAct: boolean): void {
    const { pub, priv } = view;
    const shared = viewer === null && ctx.localSeats.length > 1;
    sounds(pub, viewer);
    scr.setHeader(pub.rounds > 1 ? `Round ${pub.round} · best of ${pub.rounds}` : 'Clue Grid', PHASE_TEXT[pub.phase](pub));
    scr.countdown.sync(pub.timer ? pub.timer.n : null, pub.timer?.limitMs ?? 0);
    const turn = pub.turn;
    const myTeam: Team | null = viewer !== null ? (pub.team[viewer] ?? null) : null;
    const amGiver = viewer !== null && myTeam !== null && pub.givers[myTeam] === viewer;
    const roleLine = (): HTMLElement | null => {
      if (viewer === null || myTeam === null) return shared ? null : note('Watching');
      const el = h('p', { class: 'cg-role' }, 'You are ', h('b', { text: amGiver ? `${CREW[myTeam]} navigator` : `${CREW[myTeam]} crew` }), amGiver ? ': your tiles are outlined. Only you can see them!' : '');
      el.style.setProperty('--crew', teamColor(myTeam));
      return el;
    };

    if (pub.phase === 'result' || pub.phase === 'over') {
      const r = pub.result;
      const w = r?.winner ?? 0;
      const title = !r ? 'Round over' : r.how === 'trap' ? `${r.by !== null ? name(r.by) : 'Someone'} hit the whirlpool! 🌀` : r.how === 'forfeit' ? `The ${CREW[w === 0 ? 1 : 0]} crew left` : `${CREW[w]} crew found all their treasure!`;
      const over = pub.phase === 'over';
      const [a, b] = pub.wins;
      const card = promptCard(title, over ? `${CREW[a >= b ? 0 : 1]} crew wins!` : `${CREW[w]} crew wins the round`, { sub: `Rounds: Pink ${a} · Cyan ${b}`, color: teamColor(over ? (a >= b ? 0 : 1) : w) });
      scr.setPrompt(card);
      scr.setBody(grid(pub, pub.key, null, -1), logChips(pub));
      const localActor = viewer ?? (shared ? ctx.localSeats[0] : undefined);
      scr.setFooter(pub.phase === 'result' && (canAct || shared) ? bigButton(roundsDone(pub) ? 'See final score' : 'Next round', () => act({ t: 'next' }, viewer === null ? localActor : undefined), { variant: 'primary' }) : null);
      return;
    }

    scr.setPrompt(h('div', { class: 'cg-top' }, crewPills(pub), clueBanner(pub)));
    const key = priv?.key ?? null;

    if (pub.phase === 'clue') {
      clueBoard = pub.words;
      const myTurnToClue = amGiver && myTeam === turn && canAct;
      scr.setBody(roleLine(), grid(pub, key, null, -1), logChips(pub), key ? legend() : null);
      if (myTurnToClue) {
        entry.setDisabled(false);
        if (!hint.textContent) showHint(numText(), false);
        scr.setFooter(clueBox);
      } else scr.setFooter(note(amGiver ? 'Your turn comes next. Plan a clue that links several of your tiles!' : `Waiting for the ${CREW[turn]} navigator…`, { pulse: true }));
      return;
    }

    // guess
    const diggersNow = diggers(pub, turn);
    let actor: Seat | null = null;
    if (viewer !== null && canAct && diggersNow.includes(viewer)) actor = viewer;
    else if (shared) actor = diggersNow.find((s) => ctx.localSeats.includes(s)) ?? null;
    const serverPoint = actor !== null ? (pub.point[actor] ?? -1) : -1;
    if (optimisticPoint !== null && optimisticPoint === serverPoint) optimisticPoint = null;
    const myPoint = actor !== null ? (optimisticPoint ?? serverPoint) : -1;
    const seatArg = viewer === null && actor !== null ? actor : undefined;
    const onTap =
      actor !== null
        ? (card: number) => {
            const next = myPoint === card ? -1 : card;
            optimisticPoint = next;
            ctx.sound('click');
            act({ t: 'point', card: next }, seatArg);
            rerender();
          }
        : null;
    scr.setBody(roleLine(), grid(pub, key, onTap, myPoint), logChips(pub));
    if (actor === null) {
      scr.setFooter(note(myTeam === turn && amGiver ? 'Your crew is digging. No hints, no faces!' : `The ${CREW[turn]} crew is digging…`, { pulse: true }));
      return;
    }
    const pointed = myPoint >= 0 && pub.rev[myPoint] === -1 ? myPoint : -1;
    const endBtn = pub.made >= 1 ? bigButton('End turn', () => act({ t: 'pass' }, seatArg), { variant: 'ghost' }) : null;
    if (pointed >= 0) {
      scr.setFooter(buttonRow(bigButton(`Dig up ${pub.words[pointed]}`, () => ((optimisticPoint = null), act({ t: 'reveal', card: pointed }, seatArg)), { variant: 'primary', color: teamColor(turn) }), endBtn));
    } else {
      scr.setFooter(note(shared && actor !== null ? `${name(actor)}: tap a tile to point at it, then dig it up` : 'Tap a tile to point at it, then dig it up'), endBtn);
    }
  }

  const rerender = () => last && render(last.view, last.viewer, last.canAct);

  return {
    update(view, viewer, canAct) {
      last = { view, viewer, canAct };
      render(view, viewer, canAct);
    },
    destroy() {
      scr.destroy();
    },
  };
}

const KIND_TEXT = ['Pink treasure', 'Cyan treasure', 'empty sand', 'the whirlpool'];

const PHASE_TEXT: Record<CGPub['phase'], (p: CGPub) => string> = {
  clue: (p) => `${CREW[p.turn]} navigator`,
  guess: (p) => `${CREW[p.turn]} crew digs`,
  result: () => 'Round over',
  over: () => 'Game over',
};

const roundsDone = (p: CGPub): boolean => {
  const need = Math.floor(p.rounds / 2) + 1;
  return p.wins[0] >= need || p.wins[1] >= need;
};
