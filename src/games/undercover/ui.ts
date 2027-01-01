/**
 * Undercover UI, "Night Departures". Own phone: a ticket that opens while it is held, whose turn it is to ask, and the board
 * with all places. Every seat gets the same screens and the same buttons, whatever their ticket says: only the words on the open
 * ticket differ, so a glance at a neighbour's phone gives nothing away.
 * Pass & play: tickets and the last vote in private (the shell's curtain), everything else on the shared screen (viewer null),
 * where each action names its seat.
 * Parts of the screen are only rebuilt when their key changes, so that holding a ticket, choices and scrolling survive updates.
 */
import { avatar } from '../../party/avatar';
import { bigButton, buttonRow, note, PartyScreen } from '../../party/kit';
import { h, type Child } from '../../ui/dom';
import { Ballot, PeekCard, shortList, voterChips } from '../_secret/secret';
import type { GameUI, Seat, UICtx } from '../types';
import { StationClock } from './art';
import { PlacesBoard } from './board';
import { askable, IDLE_MS, LAST_CALL_MS, yesNeeded, type UCAction, type UCPriv, type UCPub, type UCSettings, type UCView } from './engine';
import { FlapLine } from './flaps';
import { guide, guideSeen } from './guide';
import { QUESTIONS } from './locations';
import { RoundShow } from './round';
import { play } from './sounds';
import { ticketCover, ticketFace } from './ticket';
import { clockText, placeName } from './words';

const PHASE: Record<UCPub['phase'], string> = { reveal: 'Tickets', set: 'All set', talk: 'Questions', vote: 'Vote', final: 'Last vote', result: 'Result', over: 'Last stop' };
const LAST_CALL_S = 30;
const NOTE_MS = 15_000;

/** What this player has started but not finished: choosing somebody, or a place. `by` null = the shared phone asks who. */
type Pending = { kind: 'ask' | 'accuse' | 'name' | 'look'; by: Seat | null };

export function createUI(ctx: UICtx<UCAction, UCSettings>): GameUI<UCPub, UCPriv> {
  const players = ctx.players;
  const pass = ctx.mode === 'pass';
  const name = (s: Seat): string => players[s]?.name ?? '?';
  const scr = new PartyScreen(ctx.mount, { className: `uc${pass ? ' uc-pass' : ''}` });
  const clock = new StationClock();
  scr.countdown.el.before(clock.el);
  scr.countdown.lowSec = 10;
  const board = new PlacesBoard();
  const ballot = new Ballot(players);
  const flaps = new FlapLine();
  const askBox = h('section', { class: 'uc-ask', attrs: { 'aria-live': 'polite' } });
  let last: { view: UCView; viewer: Seat | null; canAct: boolean } | null = null;
  const ticket = new PeekCard({
    label: 'Your ticket. Hold to look, let go to close.',
    cover: ticketCover,
    face: () => ticketFace(last?.view.priv ?? null, name),
    onLook: () => rerender(),
    onToggle: () => play('paper'),
  });
  let guideEl: HTMLElement | null = null;
  let pending: Pending | null = null;
  let message = '';
  let sayTimer: ReturnType<typeof setTimeout> | null = null;
  let idea = Math.floor(Math.random() * QUESTIONS.length);
  let show: { round: number; view: RoundShow } | null = null;
  let phaseKey = '';
  let screenKey = '';
  let askN = -1;
  let idle = false;
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  /** Shared phone: what each person said in the open vote (the public view only says that they voted). */
  let hands = new Map<Seat, boolean>();

  scr.countdown.onLow = () => play('tock');
  let warned = false;
  /** The note about a failed vote makes room for the board again after a while. */
  let noteTimer: ReturnType<typeof setTimeout> | null = null;
  let noteOld = false;
  const ticker = setInterval(() => {
    const p = last?.view.pub;
    if (!p) return;
    const left = scr.countdown.left;
    clock.set(p.phase === 'talk' ? left : (p.talkLeft ?? 0));
    const call = p.phase === 'talk' && left > 0 && left <= LAST_CALL_S * 1000;
    if (call && !warned) {
      warned = true;
      play('lastcall');
      rerender();
    }
  }, 250);

  const rerender = (): void => {
    if (last) render(last.view, last.viewer, last.canAct);
  };
  const say = (text: string): void => {
    message = text;
    if (sayTimer) clearTimeout(sayTimer);
    sayTimer = setTimeout(() => ((message = ''), rerender()), 7000);
    rerender();
  };
  const begin = (p: Pending | null): void => {
    pending = p;
    message = '';
    rerender();
  };
  const act = (a: UCAction, seat?: Seat): void => {
    pending = null;
    message = '';
    ctx.act(a, seat);
    rerender();
  };

  const keys = { p: '', b: '', f: '', a: '' };
  const put = (slot: 'p' | 'b' | 'f', key: string, build: () => Child[]): void => {
    if (keys[slot] === key) return;
    keys[slot] = key;
    const nodes = build();
    if (slot === 'p') scr.setPrompt(...nodes);
    else if (slot === 'b') scr.setBody(...nodes);
    else scr.setFooter(...nodes);
  };
  const big = (text: string, run: () => void, variant?: 'primary' | 'danger' | 'ghost', sub?: string): HTMLButtonElement => bigButton(text, run, { variant, sub });
  const cancel = (): HTMLElement => big('Back', () => begin(null), 'ghost');
  const title = (text: string, sub = ''): HTMLElement => h('header', { class: 'uc-title' }, h('h3', { text }), sub ? h('p', { text: sub }) : null);
  const waiting = (seats: Seat[]): HTMLElement => note(seats.length ? `Waiting for ${shortList(seats.map(name))}` : 'One moment…');
  const who = (p: UCPub): Seat[] => players.map((x) => x.seat).filter((s) => !p.gone[s]);

  function newPhase(from: string, p: UCPub): void {
    pending = null;
    message = '';
    warned = false;
    hands = new Map();
    ticket.close();
    if (p.phase !== 'result' && p.phase !== 'over') dropShow();
    switch (p.phase) {
      case 'reveal':
        flaps.spin('Where are we?');
        return play('flaps');
      case 'set':
        return flaps.set('All aboard');
      case 'talk':
        noteOld = false;
        if (noteTimer) clearTimeout(noteTimer);
        noteTimer = setTimeout(() => ((noteOld = true), rerender()), NOTE_MS);
        return play(from === 'vote' ? 'tock' : 'chime');
      case 'vote':
        play('halt');
        return play('whistle');
      case 'final':
        play('halt');
        return play('lastcall');
      case 'over':
        return play('depart');
    }
  }

  function dropShow(): void {
    show?.view.destroy();
    show = null;
  }

  function render(view: UCView, viewer: Seat | null, canAct: boolean): void {
    const { pub: p, priv } = view;
    const shared = pass && viewer === null;
    if (phaseKey !== `${p.round}:${p.phase}`) {
      const from = phaseKey.split(':')[1] ?? '';
      phaseKey = `${p.round}:${p.phase}`;
      newPhase(from, p);
    }
    const sk = `${phaseKey}:${viewer ?? 'all'}`;
    if (sk !== screenKey) {
      screenKey = sk;
      pending = null;
      message = '';
      keys.p = keys.b = keys.f = keys.a = '';
    }
    ticket.reset(`${p.round}:${viewer ?? 'all'}`);
    if (askN !== p.ask.n) {
      askN = p.ask.n;
      idle = false;
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(() => ((idle = true), rerender()), IDLE_MS + 800);
      if (p.phase === 'talk' && p.ask.by === viewer && !pass) ctx.sound('turn');
      idea = (idea + 1) % QUESTIONS.length;
      if (pending?.kind === 'ask') pending = null;
    }
    scr.el.dataset.phase = p.phase;
    scr.setHeader(`Round ${p.round} of ${p.rounds}`, PHASE[p.phase]);
    scr.countdown.sync(p.timer ? p.timer.n : null, p.timer?.limitMs ?? 0);
    clock.el.hidden = p.phase !== 'talk' && p.phase !== 'vote';
    clock.el.classList.toggle('halt', p.phase !== 'talk');

    switch (p.phase) {
      case 'reveal':
        return renderTickets(p, viewer);
      case 'set':
        put('p', 'set', () => [flaps.el, title('Everyone has a ticket', `Put the phone in the middle, where all can see it. ${name(p.ask.by)} asks first.`)]);
        put('b', 'set', () => [howTo(p)]);
        return put('f', 'set', () => [big('Start the clock', () => act({ t: 'go' }, who(p)[0]), 'primary')]);
      case 'talk':
        if (pass && viewer !== null) return renderLookAgain();
        return renderTalk(p, priv, viewer, shared);
      case 'vote':
        return renderVote(p, viewer, canAct, shared);
      case 'final':
        return renderFinal(p, viewer, canAct);
      case 'result':
      case 'over':
        return renderResult(p, viewer, canAct, shared);
    }
  }

  // ---- tickets --------------------------------------------------------------------------------

  function howTo(p: UCPub): HTMLElement {
    return h(
      'ul',
      { class: 'uc-how' },
      h('li', { text: p.spyCount === 1 ? 'One ticket is blank: its owner is the spy.' : `${p.spyCount} tickets are blank: their owners are the spies.` }),
      h('li', { text: 'Ask each other about the place. Whoever is asked asks next.' }),
      h('li', { text: 'Accuse a suspect, and the clock stops for a vote.' }),
      h('li', { text: 'The spy can name the place while the clock runs.' }),
    );
  }

  function renderTickets(p: UCPub, viewer: Seat | null): void {
    if (viewer === null) {
      put('p', 'r', () => [flaps.el, title('The tickets are being handed out', 'Everybody looks at their own.')]);
      const n = who(p).filter((s) => p.seen[s]).length;
      put('b', `r${n}`, () => [howTo(p), note(`${n} of ${who(p).length} are ready`)]);
      return put('f', 'r', () => []);
    }
    put('p', 'r', () => [flaps.el, ticket.el]);
    const seen = p.seen[viewer]!;
    const todo = who(p).filter((s) => !p.seen[s]);
    const teach = !guideSeen() && p.round === 1;
    put('b', `r${teach}`, () => [teach ? (guideEl ??= guide(() => ((guideEl = null), rerender()))) : howTo(p)]);
    put('f', `r${seen ? todo.join() : ticket.looked}`, () => {
      if (seen) return [waiting(todo)];
      const b = big(!ticket.looked ? 'Look at your ticket first' : pass ? 'Done: pass the phone on' : 'I have seen it', () => act({ t: 'seen' }), 'primary');
      b.disabled = !ticket.looked;
      return [b];
    });
  }

  /** Pass & play: one person checks their ticket again while the clock runs. */
  function renderLookAgain(): void {
    put('p', 'again', () => [ticket.el]);
    put('b', 'again', () => [note('The clock is still running.')]);
    put('f', 'again', () => [big('Done: back to the table', () => act({ t: 'seen' }), 'primary')]);
  }

  // ---- talk -----------------------------------------------------------------------------------

  function renderAsk(p: UCPub, viewer: Seat | null, shared: boolean): void {
    const mine = viewer === p.ask.by;
    const canTake = !shared && viewer !== null && !mine && idle;
    const key = `${p.ask.n}:${mine}:${shared}:${canTake}:${idea}`;
    if (keys.a === key) return;
    keys.a = key;
    askBox.classList.toggle('mine', mine || shared);
    const line = mine ? 'Your turn to ask' : `${name(p.ask.by)} asks`;
    const choose = h('button', { class: 'btn small primary', text: shared ? 'Who is asked?' : 'Choose who', attrs: { type: 'button' }, on: { click: () => begin({ kind: 'ask', by: p.ask.by }) } });
    const take = h('button', { class: 'btn small', text: 'I will ask', attrs: { type: 'button' }, on: { click: () => act({ t: 'take' }) } });
    askBox.replaceChildren(
      avatar(name(p.ask.by), p.ask.by, 'sm'),
      mine || shared
        ? h('button', { class: 'uc-ask-who', attrs: { type: 'button', title: 'Another question' }, on: { click: () => ((idea = (idea + 1) % QUESTIONS.length), rerender()) } }, h('b', { text: line }), h('small', { text: `"${QUESTIONS[idea]}" ` }, h('i', { text: '↻', attrs: { role: 'img', 'aria-label': 'Another question' } })))
        : h('p', { class: 'uc-ask-who' }, h('b', { text: line }), h('small', { text: 'Whoever is asked asks next' })),
      ...(mine || shared ? [choose] : canTake ? [take] : []),
    );
  }

  function renderTalk(p: UCPub, priv: UCPriv | null, viewer: Seat | null, shared: boolean): void {
    renderAsk(p, viewer, shared);
    // While somebody is being chosen, the space belongs to the choice.
    askBox.hidden = pending !== null;
    put('p', 'talk', () => [viewer !== null ? ticket.el : shared ? null : title('You are watching', 'The place stays secret until the round ends.'), askBox]);
    const lv = noteOld ? null : p.lastVote;
    const call = warned;
    const info = (): Child[] => [
      message ? h('p', { class: 'uc-message', text: message, attrs: { role: 'status' } }) : null,
      lv && !message ? h('p', { class: 'uc-message', text: failedText(p) }) : null,
      call && !message ? h('p', { class: 'uc-message call', text: 'Last call! A spy who wants to name the place must do it now.' }) : null,
    ];
    if (!pending) {
      const marks = viewer !== null && !shared;
      board.sync(marks ? 'mark' : 'read', marks ? { match: p.id, round: p.round, seat: viewer } : null);
      put('b', `talk:${p.ask.n}:${lv ? `${lv.by}-${lv.target}` : ''}:${call}:${message}`, () => [
        ...info(),
        board.el,
        marks ? h('p', { class: 'uc-hint', text: 'Tap a place to cross it off. Only you see this.' }) : null,
        shared ? h('button', { class: 'btn small uc-again', text: 'Look at a ticket again', attrs: { type: 'button' }, on: { click: () => begin({ kind: 'look', by: null }) } }) : null,
      ]);
      const used = viewer !== null ? p.accused[viewer]! : who(p).every((s) => p.accused[s]);
      put('f', `talk:${used}`, () => {
        if (viewer === null && !shared) return [];
        const a = big('Accuse', () => begin({ kind: 'accuse', by: shared ? null : viewer }), 'danger', used ? 'Used this round' : shared ? 'Once each per round' : 'Once per round');
        a.disabled = used;
        // Everybody has this button: only a blank ticket can use it, but nobody can see who could.
        return [buttonRow(a, big('Name the place', () => begin({ kind: 'name', by: shared ? null : viewer }), undefined, 'Spy only'))];
      });
      return;
    }
    const pd = pending;
    const live = who(p);
    const foot = (): Child[] => [h('div', { class: 'uc-foot' }, cancel(), ballot.button)];
    if (pd.by === null) {
      // Shared phone: first, who is it?
      const q = { ask: '', accuse: 'Who is accusing?', name: 'Spy, who are you?', look: 'Whose ticket?' }[pd.kind];
      const sub = { ask: '', accuse: 'Everyone can accuse once per round.', name: 'Only with a blank ticket. You show that you are the spy, and the round ends.', look: 'Pass them the phone. The clock keeps running.' }[pd.kind];
      ballot.update(`who:${pd.kind}`, q, {
        options: pd.kind === 'accuse' ? live.filter((s) => !p.accused[s]) : live,
        idle: 'Choose a name',
        confirm: (s) => (pd.kind === 'name' ? `${name(s)} is the spy` : name(s)),
        onConfirm: (s) => (pd.kind === 'look' ? act({ t: 'look' }, s) : begin({ kind: pd.kind, by: s })),
      });
      put('b', `who:${pd.kind}:${message}`, () => [title(q, sub), ballot.el]);
      return put('f', `who:${pd.kind}`, foot);
    }
    const by = pd.by;
    if (pd.kind === 'name') {
      board.sync('pick', null);
      put('b', `name:${by}:${message}:${call}`, () => [...info().slice(0, 1), h('p', { class: 'uc-hint strong', text: 'For the spy: this ends the round. Right, and you win it. Wrong, and the others do.' }), board.el]);
      const go = (): void => {
        const loc = board.choice;
        if (loc === null) return;
        if (!shared && !priv?.spy) {
          begin(null);
          return say('Only a blank ticket can name the place. Yours is real, so nothing was sent.');
        }
        act({ t: 'guess', loc }, by);
        if (shared && last?.view.pub.phase === 'talk') {
          say(`Nothing happened: the ticket of ${name(by)} is not blank.`);
        }
      };
      board.onPick = () => rerender();
      const loc = board.choice;
      return put('f', `name:${by}:${loc}`, () => {
        const b = big(loc === null ? 'Choose a place' : `It is the ${placeName(loc)}`, go, 'primary');
        b.disabled = loc === null;
        return [h('div', { class: 'uc-foot' }, cancel(), b)];
      });
    }
    const ask = pd.kind === 'ask';
    const q = ask ? (shared ? `Who does ${name(by)} ask?` : 'Who do you ask?') : shared ? `Who does ${name(by)} accuse?` : 'Who do you accuse?';
    ballot.update(`${pd.kind}:${by}:${p.ask.n}`, q, {
      options: ask ? askable(p) : live.filter((s) => s !== by),
      idle: 'Choose a name',
      confirm: (s) => `${ask ? 'Ask' : 'Accuse'} ${name(s)}`,
      onConfirm: (s) => act(ask ? { t: 'ask', target: s } : { t: 'accuse', target: s }, by),
    });
    const need = yesNeeded(live.length - 1);
    put('b', `${pd.kind}:${by}:${live.length}`, () => [title(q, ask ? 'Ask out loud. They answer, then it is their turn to ask.' : `The clock stops for a vote. ${need} of ${live.length - 1} must say yes, and yours counts.`), ballot.el]);
    put('f', `${pd.kind}:${by}`, foot);
  }

  const failedText = (p: UCPub): string => {
    const v = p.lastVote!;
    const cast = v.yes.length + v.no.length;
    return `${name(v.target)} is off the hook: ${v.yes.length} of ${cast} said yes, ${v.need} needed.${v.no.length ? ` No: ${shortList(v.no.map(name), 4)}.` : ''}`;
  };

  // ---- votes ----------------------------------------------------------------------------------

  function renderVote(p: UCPub, viewer: Seat | null, canAct: boolean, shared: boolean): void {
    const a = p.accuse!;
    const voters = who(p).filter((s) => s !== a.target);
    const todo = voters.filter((s) => !a.voted[s]);
    put('p', `vote:${a.by}:${a.target}:${voters.length}`, () => [
      h(
        'section',
        { class: 'uc-accusation', attrs: { role: 'alert' } },
        h('p', { class: 'uc-kicker', text: p.talkLeft !== null ? `The clock stopped at ${clockText(Math.max(p.talkLeft, LAST_CALL_MS))}` : 'The clock stopped' }),
        h('div', { class: 'uc-versus' }, h('span', {}, avatar(name(a.by), a.by, 'md'), h('b', { text: name(a.by) })), h('em', { text: 'accuses' }), h('span', {}, avatar(name(a.target), a.target, 'md'), h('b', { text: name(a.target) }))),
        h('p', { text: `${a.need} of ${voters.length} must say yes to turn over ${viewer === a.target ? 'your' : 'this'} ticket.` }),
      ),
    ]);
    if (shared) {
      put('b', `vote:${voters.map((s) => `${s}${hands.get(s) ?? ''}`).join()}`, () => [
        h('p', { class: 'uc-hint strong', text: `${name(a.target)}, defend yourself. Then everyone shows a thumb, up or down.` }),
        h('ul', { class: 'uc-hands' }, ...voters.map((s) => handRow(s, s === a.by, a.voted[s]!))),
      ]);
      return put('f', `vote:${todo.length > 0}`, () => [big('Everyone else says yes', () => todoNow().forEach((s) => ctx.act({ t: 'vote', yes: true }, s)), 'primary')]);
    }
    put('b', `vote:${voters.length}:${todo.join()}`, () => [voterChips(players, voters, (s) => a.voted[s]!), h('p', { class: 'uc-hint', text: 'Anyone who does not vote in time is left out. If the vote fails, the clock goes on.' })]);
    put('f', `vote:${canAct}:${todo.join()}`, () => {
      if (viewer === a.target) return [h('p', { class: 'uc-message', text: 'You are accused. Defend yourself!' })];
      if (viewer === null || !canAct) return [waiting(todo)];
      return [buttonRow(big('No', () => act({ t: 'vote', yes: false }), undefined, 'Not convinced'), big('Yes', () => act({ t: 'vote', yes: true }), 'danger', 'This is a spy'))];
    });
  }

  const todoNow = (): Seat[] => {
    const p = last?.view.pub;
    return p?.accuse ? who(p).filter((s) => s !== p.accuse!.target && !p.accuse!.voted[s]) : [];
  };

  function handRow(s: Seat, accuser: boolean, voted: boolean): HTMLElement {
    const say = (yes: boolean): HTMLElement => {
      const on = voted && (accuser ? yes : hands.get(s) === yes);
      const b = h('button', { class: `btn small${on ? ' on' : ''}`, text: yes ? 'Yes' : 'No', attrs: { type: 'button', 'aria-pressed': String(on), 'aria-label': `${name(s)}: ${yes ? 'yes' : 'no'}` }, on: { click: () => (hands.set(s, yes), ctx.act({ t: 'vote', yes }, s)) } });
      b.disabled = accuser || on;
      return b;
    };
    return h('li', {}, avatar(name(s), s, 'sm'), h('b', { text: name(s) }), say(false), say(true));
  }

  function renderFinal(p: UCPub, viewer: Seat | null, canAct: boolean): void {
    const live = who(p);
    const todo = live.filter((s) => !p.finalVoted?.[s]);
    const q = p.spyCount === 1 ? 'Who has the blank ticket?' : 'Who has a blank ticket?';
    put('p', 'final', () => [title(q, `Time is up. The one with the most votes is turned over. A tie lets the ${p.spyCount === 1 ? 'spy' : 'spies'} get away.`)]);
    if (viewer !== null && canAct) {
      ballot.update(`final:${p.round}:${viewer}`, q, { options: live.filter((s) => s !== viewer), idle: 'Choose a name', confirm: (s) => `Vote for ${name(s)}`, onConfirm: (s) => act({ t: 'final', target: s }) });
      put('b', 'final:vote', () => [ballot.el]);
      return put('f', 'final:vote', () => [ballot.button]);
    }
    if (pass) {
      put('b', 'final:done', () => [h('p', { class: 'uc-message', text: 'Your vote is in the box.' })]);
      return put('f', 'final:done', () => []);
    }
    put('b', `final:${todo.join()}:${live.length}`, () => [voterChips(players, live, (s) => p.finalVoted?.[s] ?? false)]);
    put('f', `final:${todo.join()}`, () => [waiting(todo)]);
  }

  // ---- result ---------------------------------------------------------------------------------

  function renderResult(p: UCPub, viewer: Seat | null, canAct: boolean, shared: boolean): void {
    if (!p.result) return;
    if (show?.round !== p.round) {
      dropShow();
      show = { round: p.round, view: new RoundShow(p.result, p, players, ctx.localSeats.length === 1 ? ctx.localSeats[0]! : null, () => rerender()) };
    }
    const s = show.view;
    put('p', 'result', () => [s.top]);
    put('b', 'result', () => [s.body]);
    const next = p.phase === 'result' && (shared || (viewer !== null && canAct));
    put('f', `result:${s.done}:${next}`, () => {
      if (p.phase === 'over') return [];
      const b = big(p.round >= p.rounds ? 'Final results' : 'Next round', () => act({ t: 'next' }, shared ? who(p)[0] : undefined), 'primary');
      b.disabled = !s.done;
      return next ? [b] : [];
    });
  }

  return {
    update(view, viewer, canAct) {
      last = { view, viewer, canAct };
      render(view, viewer, canAct);
    },
    destroy() {
      clearInterval(ticker);
      if (idleTimer) clearTimeout(idleTimer);
      if (noteTimer) clearTimeout(noteTimer);
      if (sayTimer) clearTimeout(sayTimer);
      dropShow();
      flaps.stop();
      ticket.destroy();
      scr.destroy();
    },
  };
}

