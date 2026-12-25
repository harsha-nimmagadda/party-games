/**
 * Mind Dial UI. One persistent radio (tuner.ts), clue box and buttons, so dragging and typing survive the shell's many
 * updates; the text regions are only rebuilt when their content changes (so reveal animations play once).
 * Views: Reader / guesser / other team / spectator, and the shared pass-and-play screen (viewer null: one needle for the
 * whole table, acting with an explicit seat).
 */
import { avatar, initials } from '../../party/avatar';
import { seatColor } from '../../party/colors';
import { burstConfetti, clearConfetti } from '../../party/confetti';
import { Countdown } from '../../party/countdown';
import { bigButton, TextEntry } from '../../party/kit';
import { h, type Child } from '../../ui/dom';
import type { GameUI, Seat, UICtx } from '../types';
import { clueProblem } from './clue';
import { bestClue, CLUE_MAX, guessersOfPub, points, ranksOf, TEAMS, type MDAction, type MDPriv, type MDPub, type MDResult, type MDSettings, type MDView } from './engine';
import { guideCard, guideSeen } from './guide';
import { RadioSound } from './sound';
import { SPECTRA } from './spectra';
import { Tuner, type Pin } from './tuner';

const CONFETTI = ['#f2b544', '#fff3d6', '#d2322a', '#c9a76a', '#6cc9ba'];
const calmMotion = (): boolean => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** A region that is rebuilt only when its signature changes. */
class Region {
  readonly el: HTMLElement;
  private sig = '';
  constructor(cls: string, attrs: Record<string, string> = {}) {
    this.el = h('div', { class: cls, attrs });
  }
  set(sig: string, build: () => Child[]): void {
    if (sig === this.sig) return;
    this.sig = sig;
    this.el.replaceChildren();
    for (const c of build()) if (c) this.el.append(c);
    this.el.scrollTop = 0;
    this.el.hidden = this.el.childElementCount === 0;
  }
}

export function createUI(ctx: UICtx<MDAction, MDSettings>): GameUI<MDPub, MDPriv> {
  const players = ctx.players;
  const name = (s: Seat) => players[s]?.name ?? '?';
  const big = ctx.mode === 'big';
  const sound = new RadioSound();

  // ---- persistent widgets
  const cd = new Countdown();
  const roundEl = h('span', { class: 'md-round' });
  const phaseEl = h('span', { class: 'md-phase' });
  const head = h('div', { class: 'md-head pk-head' }, roundEl, phaseEl, cd.el);
  const card = new Region('md-card');
  const info = new Region('md-info');
  const tuner = new Tuner();
  const lockBtn = bigButton('Lock it in', () => lock(), { variant: 'primary' });
  lockBtn.classList.add('md-lock');
  const status = h('div', { class: 'md-status', attrs: { 'aria-live': 'polite' } });
  tuner.slot.append(lockBtn, status);

  const clueBox = new TextEntry({ max: CLUE_MAX, placeholder: 'Your clue', submitText: 'On air', clearOnSubmit: false, autocomplete: true, onSubmit: (text) => sendClue(text) });
  const clueErr = h('p', { class: 'md-err', attrs: { role: 'alert', hidden: '' } });
  const clueWrap = h('div', { class: 'md-clue-entry' }, clueBox.el, clueErr);
  const betL = bigButton('‹ More left', () => bet(1));
  const betR = bigButton('More right ›', () => bet(2));
  const betRow = h('div', { class: 'md-bet' }, betL, betR);
  const nextBtn = bigButton('Next round', () => cur && ctx.act({ t: 'next' }, shared() ? Math.max(0, cur.pub.gone.indexOf('0')) : undefined), { variant: 'primary' });
  const foot = h('div', { class: 'md-foot' }, clueWrap, betRow, nextBtn);
  const root = h('div', { class: 'md' }, head, card.el, tuner.el, info.el, foot);
  ctx.mount.replaceChildren(root);

  // ---- local state
  let roundKey = '';
  let touched = false;
  let focused = false;
  let myBet: 0 | 1 | 2 = 0;
  let revealed = '';
  let cur: { pub: MDPub; viewer: Seat | null } | null = null;
  let dirty = false;
  let sendTimer: ReturnType<typeof setTimeout> | null = null;
  let errTimer: ReturnType<typeof setTimeout> | null = null;
  let partyTimer: ReturnType<typeof setTimeout> | null = null;
  let lastSent = 0;

  const shared = () => ctx.mode === 'pass' && (cur?.viewer ?? null) === null;

  // ---- acting
  function showErr(text: string | null, shake = false): void {
    clueErr.textContent = text ?? '';
    clueErr.hidden = !text;
    clueBox.input.setAttribute('aria-invalid', String(!!text));
    clueWrap.classList.remove('shake');
    if (shake) {
      void clueWrap.offsetWidth;
      clueWrap.classList.add('shake');
    }
  }
  function sendClue(text: string): void {
    const p = clueProblem(text);
    showErr(p, !!p);
    if (p) return ctx.sound('error');
    sound.lock();
    ctx.act({ t: 'clue', text });
  }
  clueBox.input.addEventListener('input', () => {
    if (errTimer) clearTimeout(errTimer);
    if (!clueErr.hidden && !clueProblem(clueBox.value)) showErr(null);
    // Not while a word is half typed ("six" on the way to "sixties music").
    errTimer = setTimeout(() => showErr(clueProblem(clueBox.value)), 900);
  });

  function lock(): void {
    if (!cur || !touched) return;
    dropDraft();
    sound.lock();
    const gs = guessersOfPub(cur.pub);
    ctx.act({ t: 'lock', v: tuner.current }, shared() ? (gs.find((i) => cur!.pub.done[i] === '0') ?? gs[0]) : undefined);
  }
  function bet(side: 1 | 2): void {
    myBet = side;
    sound.lock();
    ctx.act({ t: 'bet', side });
  }

  // The host uses the last draft when time runs out. Only the host sees it; nobody else is told.
  function sendDraft(): void {
    if (sendTimer) clearTimeout(sendTimer);
    sendTimer = null;
    if (!dirty || !cur || cur.pub.phase !== 'guess' || ctx.mode === 'pass') return;
    dirty = false;
    lastSent = performance.now();
    ctx.act({ t: 'pos', v: tuner.current });
  }
  function dropDraft(): void {
    if (sendTimer) clearTimeout(sendTimer);
    sendTimer = null;
    dirty = false;
  }
  tuner.onChange = (v, final) => {
    if (!touched) {
      touched = true;
      syncLock();
    }
    sound.tune(v);
    if (ctx.mode === 'pass') return;
    dirty = true;
    // At most ~3 a second in a room; in a big room (gossip mesh) mostly when the finger lifts.
    const gap = big ? (final ? 700 : 4000) : final ? 150 : 350;
    if (final && sendTimer) (clearTimeout(sendTimer), (sendTimer = null));
    sendTimer ??= setTimeout(sendDraft, Math.max(0, gap - (performance.now() - lastSent)));
  };
  cd.onLow = () => {
    ctx.sound('tick');
    sendDraft();
  };
  function syncLock(): void {
    lockBtn.disabled = !touched;
    lockBtn.querySelector('.big-main')!.textContent = touched ? 'Lock it in' : 'Tune first';
  }

  // ---- pieces
  const text = (cls: string, t: string) => h('p', { class: cls, text: t });
  const label = (t: string, color?: string) => {
    const e = h('div', { class: 'md-label pk-prompt-label', text: t });
    if (color) e.style.setProperty('--team', color), e.classList.add('team');
    return e;
  };
  const clueText = (pub: MDPub) => h('div', { class: `md-clue${(pub.clue ?? '').length > 22 ? ' long' : ''}`, text: `“${pub.clue ?? ''}”` });
  const teamOf = (pub: MDPub, s: Seat) => (pub.team ? TEAMS[pub.team[s]!]! : null);

  function chips(pub: MDPub, seats: Seat[], done: string, wait: string): HTMLElement | null {
    if (!seats.length) return null;
    const ready = seats.filter((i) => pub.done[i] === '1').length;
    if (seats.length > 6) {
      const fill = h('i');
      fill.style.transform = `scaleX(${ready / seats.length})`;
      const open = seats.filter((i) => pub.done[i] === '0');
      const who = open.slice(0, open.length > 4 ? 3 : 4).map(name).join(', ') + (open.length > 4 ? ` and ${open.length - 3} more` : '');
      return h('div', { class: 'md-count' }, h('b', { text: `${ready} of ${seats.length} ${done}` }), h('span', { class: 'md-count-bar' }, fill), open.length ? h('span', { class: 'md-count-who', text: `${wait[0]!.toUpperCase()}${wait.slice(1)}: ${who}` }) : null);
    }
    return h(
      'ul',
      { class: 'md-chips' },
      ...seats.map((i) => {
        const ok = pub.done[i] === '1';
        return h('li', { class: ok ? 'done' : '', attrs: { 'aria-label': `${name(i)}: ${ok ? done : wait}` } }, avatar(name(i), i, 'sm'), h('span', { text: name(i) }), h('b', { text: ok ? '✓' : '…' }));
      }),
    );
  }

  /** First-time guide for people who are only waiting (or on one phone, where nothing is timed). */
  function guide(): HTMLElement {
    const host = h('div', { class: 'md-guide-host' });
    const btn = h('button', { class: 'btn small ghost', text: 'How it works', attrs: { type: 'button' } });
    const open = () => host.replaceChildren(guideCard(() => host.replaceChildren(btn)));
    btn.addEventListener('click', open);
    // One phone: the start screen has just shown it.
    if (guideSeen() || ctx.mode === 'pass') host.append(btn);
    else open();
    return host;
  }

  function render(view: MDView, viewer: Seat | null, canAct: boolean): void {
    const { pub, priv } = view;
    cur = { pub, viewer };
    const key = `${pub.round}:${pub.reader}:${pub.spec}`;
    if (key !== roundKey) {
      roundKey = key;
      touched = focused = false;
      myBet = 0;
      dropDraft();
      if (partyTimer) clearTimeout(partyTimer);
      clearConfetti();
      sound.destroy();
      tuner.setStatic(0);
      tuner.setPins([]);
      tuner.setTarget(null);
      tuner.setNeedle(null);
      clueBox.clear();
      showErr(null);
    }
    const isShared = ctx.mode === 'pass' && viewer === null;
    const isReader = viewer === pub.reader;
    const gs = guessersOfPub(pub);
    const iGuess = viewer !== null && gs.includes(viewer);
    const reader = name(pub.reader);
    const rTeam = teamOf(pub, pub.reader);
    const target = priv && 'target' in priv ? priv.target : null;

    roundEl.textContent = `Round ${pub.round} of ${pub.rounds}`;
    phaseEl.textContent = { clue: 'Clue', guess: 'Tune in', bet: 'Bets', reveal: 'Reveal', over: 'Off air' }[pub.phase];
    cd.sync(pub.timer ? pub.timer.n : null, pub.timer?.limitMs ?? 0);
    root.dataset.phase = pub.phase;
    const face = pub.phase === 'guess' && (isShared || iGuess);
    root.classList.toggle('wide', face);
    if (pub.phase !== 'over') tuner.setEnds(...SPECTRA[pub.spec]!);
    clueWrap.hidden = betRow.hidden = nextBtn.hidden = true;
    clueBox.setDisabled(true);

    switch (pub.phase) {
      case 'clue': {
        const mine = isReader && canAct;
        tuner.setLive(false);
        tuner.setNeedle(null);
        tuner.setTarget(target);
        card.set(`c${key}${mine}`, () =>
          mine
            ? [label('You are the Reader', rTeam?.color), h('div', { class: 'md-title', text: 'Which clue lands on the 4?' })]
            : [label(rTeam ? `${rTeam.name} tunes in next` : 'Stand by', rTeam?.color), h('div', { class: 'md-title', text: `${reader} is picking a clue` })],
        );
        info.set(`c${key}${mine}${pub.skipped}`, () => [
          pub.skipped !== null && !mine ? text('md-note', `${name(pub.skipped)} did not send a clue in time, so that turn was skipped.`) : null,
          mine ? text('md-note', 'Name a thing, a place, a person or a feeling. No numbers!') : null,
          !mine || ctx.mode === 'pass' ? guide() : null,
        ]);
        if (mine) {
          clueWrap.hidden = false;
          clueBox.setDisabled(false);
          if (!focused) {
            focused = true;
            // Phones: do not cover the station with a keyboard before it was seen.
            if (window.matchMedia?.('(hover: hover) and (pointer: fine)').matches) setTimeout(() => clueBox.focus(), 60);
          }
        }
        break;
      }
      case 'guess': {
        const locked = viewer !== null && pub.done[viewer] === '1';
        const live = isShared || (iGuess && !locked && canAct);
        const saved = priv && 'pos' in priv ? priv.pos : null;
        if (!touched && saved !== null) {
          touched = true;
          tuner.setNeedle(saved);
        } else if (face) tuner.setNeedle(tuner.current, touched);
        else tuner.setNeedle(null);
        if (face && !touched) tuner.setNeedle(50, false);
        tuner.setTarget(target);
        tuner.setHint('Drag the needle to tune');
        tuner.setLive(live);
        lockBtn.hidden = !live;
        status.hidden = live;
        status.textContent = locked ? '✓ Locked in' : '';
        syncLock();
        card.set(`g${key}${isShared}${iGuess}`, () => [
          label(isReader ? 'Your clue is on air' : isShared ? `${reader}'s clue: tune in together` : `${reader}'s clue`, rTeam?.color),
          clueText(pub),
        ]);
        info.set(`g${key}${pub.done}${pub.gone}${locked}`, () => [
          isReader ? text('md-note', 'Poker face! The others are tuning in.') : !isShared && !iGuess && rTeam ? text('md-note', `${rTeam.name} is tuning in. ${viewer !== null && ctx.settings.bets ? 'Your team bets next.' : ''}`) : null,
          isShared ? text('md-note', `Put the phone in the middle and agree on one spot. ${reader} stays quiet!`) : chips(pub, gs, 'locked in', 'still tuning'),
        ]);
        break;
      }
      case 'bet': {
        const bettor = viewer !== null && pub.team![viewer] !== pub.team![pub.reader];
        const active = bettor && canAct;
        tuner.setLive(false);
        tuner.setNeedle(pub.teamAt, true, rTeam!.name);
        tuner.setTarget(target);
        card.set(`b${key}`, () => [label(`${rTeam!.name} heard: “${pub.clue ?? ''}”`, rTeam!.color), h('div', { class: 'md-title', text: 'Is the station more left or more right?' })]);
        betRow.hidden = !active;
        const bs = Array.from({ length: pub.n }, (_, i) => i).filter((i) => pub.gone[i] === '0' && pub.team![i] !== pub.team![pub.reader]);
        info.set(`b${key}${pub.done}${pub.gone}${active}${myBet}`, () => [
          text('md-note', active ? 'A right bet earns 1 point, unless they hit the 4.' : bettor ? `Bet placed${myBet ? `: more ${myBet === 1 ? 'left' : 'right'}` : ''}.` : 'The other team is betting on this needle.'),
          chips(pub, bs, 'bet placed', 'still betting'),
        ]);
        break;
      }
      case 'reveal': {
        const r = pub.result;
        if (!r) break;
        const first = revealed !== key;
        revealed = key;
        reveal(pub, r, viewer, isShared, first);
        nextBtn.hidden = !(canAct || isShared);
        nextBtn.querySelector('.big-main')!.textContent = pub.round >= pub.rounds ? 'Final result' : 'Next round';
        break;
      }
      case 'over': {
        const best = bestClue(pub.log ?? []);
        tuner.setLive(false);
        tuner.setPins([]);
        tuner.setStatic(0);
        if (best) tuner.setEnds(...SPECTRA[best.spec]!);
        tuner.setTarget(best ? best.target : null, { closed: 'Off air' });
        tuner.setNeedle(best && best.at >= 0 ? best.at : null, true, 'Average');
        card.set('over', () => (best ? [label(`Best clue, by ${name(best.reader)}`), h('div', { class: 'md-clue', text: `“${best.clue}”` })] : [label('Off air'), h('div', { class: 'md-title', text: 'Thanks for listening' })]));
        info.set('over', () => [text('md-note', 'That was the last round. Here come the results.')]);
        break;
      }
    }
    foot.hidden = clueWrap.hidden && betRow.hidden && nextBtn.hidden;
  }

  // ---- reveal
  const offBy = (v: number, t: number) => (v < 0 ? 'no guess' : v === t ? 'spot on' : `${Math.abs(v - t)} off`);

  const offCap = (v: number, t: number) => (v === t ? 'Spot on' : offBy(v, t));

  function reveal(pub: MDPub, r: MDResult, viewer: Seat | null, isShared: boolean, first: boolean): void {
    const one = !!pub.coop || !!pub.team;
    const seats = Array.from({ length: pub.n }, (_, i) => i).filter((i) => r.needles[i]! >= 0);
    const own = viewer !== null && !pub.team && r.needles[viewer]! >= 0 ? viewer : -1;
    const pins: Pin[] = pub.coop ? [] : seats.filter((i) => i !== own).map((i) => ({ v: r.needles[i]!, text: initials(name(i)), color: teamOf(pub, i)?.color ?? seatColor(i) }));
    const still = calmMotion();
    const over = still || !pins.length ? 0 : Math.min(1500, 300 + pins.length * 130);
    const openAt = still ? 0 : 450 + over;
    if (first) root.style.setProperty('--after', `${openAt + (still ? 0 : 650)}ms`);
    tuner.setLive(false);
    if (one) tuner.setNeedle(r.teamAt, true, pub.coop ? 'Together' : TEAMS[pub.team![pub.reader]!]!.name);
    else tuner.setNeedle(own >= 0 ? r.needles[own]! : null, true, 'You');
    tuner.setPins(pins, over);
    tuner.setTarget(r.target, { delayMs: openAt });
    const top = one ? (r.teamPts ?? 0) : Math.max(0, ...r.pts);
    const mine = one || viewer === null ? top : viewer === pub.reader ? Math.min(4, r.delta[viewer]!) : r.pts[viewer]!;
    if (first) {
      tuner.setStatic(still ? 0 : openAt + 500);
      sound.reveal(mine, pins.length, openAt / 1000);
      if (partyTimer) clearTimeout(partyTimer);
      if (mine >= 4) partyTimer = setTimeout(() => burstConfetti(root, { colors: CONFETTI, count: 32 }), openAt + 700);
    }
    const key = roundKey;
    card.set(`r${key}`, () => [label(`${name(pub.reader)}'s clue`, teamOf(pub, pub.reader)?.color), clueText(pub)]);
    info.set(`r${key}${viewer}`, () => [verdict(pub, r, viewer, isShared), pub.coop ? coopLine(pub) : pub.team ? teamTable(pub, r) : seatsTable(pub, r, viewer)]);
  }

  function verdict(pub: MDPub, r: MDResult, viewer: Seat | null, isShared: boolean): HTMLElement {
    const by = (p: number) => ['Off the station', '', 'Nearby', 'So close', 'Right on the station!'][p] ?? '';
    let main: string;
    let sub: string;
    if (pub.coop || pub.team) {
      const p = r.teamPts ?? 0;
      main = r.teamAt === null ? 'No guess in time' : by(p);
      sub = `${r.teamAt === null ? '' : `${offCap(r.teamAt, r.target)}, `}${points(p)}${isShared || pub.coop ? '' : ` for ${TEAMS[pub.team![pub.reader]!]!.name}`}`;
    } else if (viewer === pub.reader) {
      const p = r.delta[viewer]!;
      main = p >= 3 ? 'Great clue!' : p >= 1 ? 'They got the idea' : 'Lost in the static';
      sub = `Your clue earned you ${points(p)}`;
    } else if (viewer !== null && pub.gone[viewer] === '0') {
      const v = r.needles[viewer]!;
      main = v < 0 ? 'You did not tune in' : by(r.pts[viewer]!);
      sub = v < 0 ? 'Move the needle and it counts, even if you do not lock it in' : `${offCap(v, r.target)}, ${points(r.pts[viewer]!)}`;
    } else {
      const n = r.pts.filter((p) => p === 4).length;
      main = n ? `${n} right on the station` : 'Nobody hit the 4';
      sub = `The clue earned ${points(r.delta[pub.reader]!)}`;
    }
    return h('div', { class: 'md-verdict after' }, h('b', { text: main }), h('span', { text: sub }));
  }

  function coopLine(pub: MDPub): HTMLElement {
    const c = pub.coop!;
    const fill = h('i');
    fill.style.transform = `scaleX(${c.score / (4 * pub.rounds)})`;
    return h('div', { class: 'md-count after' }, h('b', { text: `Together: ${c.score} of ${points(c.max)} so far` }), h('span', { class: 'md-count-bar' }, fill));
  }

  const row = (i: number, cls: string, ...c: Child[]) => {
    const li = h('li', { class: `md-row after ${cls}` }, ...c);
    li.style.setProperty('--d', `${Math.min(i, 10) * 70}ms`);
    return li;
  };

  function seatsTable(pub: MDPub, r: MDResult, viewer: Seat | null): HTMLElement {
    const gs = guessersOfPub(pub);
    const me = ctx.localSeats.length === 1 ? ctx.localSeats[0]! : -1;
    const far = (i: Seat) => (r.needles[i]! < 0 ? 999 : Math.abs(r.needles[i]! - r.target));
    const mk = (s: Seat, i: number) =>
      row(i, s === viewer ? 'me' : '', avatar(name(s), s, 'sm'), h('span', { class: 'md-row-name' }, h('b', { text: name(s) }), h('small', { text: s === pub.reader ? 'Reader: the average' : offBy(r.needles[s]!, r.target) })), h('span', { class: `md-plus p${s === pub.reader ? 'r' : r.pts[s]!}`, text: `+${r.delta[s]!}` }), h('span', { class: 'md-row-score', text: String(pub.scores[s]!), attrs: { 'aria-label': `total ${pub.scores[s]!}` } }));
    const headRow = h('li', { class: 'md-row md-row-head after', attrs: { 'aria-hidden': 'true' } }, h('span', { class: 'md-row-name' }), h('span', { class: 'md-plus', text: 'round' }), h('span', { class: 'md-row-score', text: 'total' }));
    const order = gs.slice().sort((a, b) => far(a) - far(b) || a - b);
    if (gs.length <= 16) return h('ol', { class: 'md-list md-table' }, headRow, mk(pub.reader, 0), ...order.map((s, i) => mk(s, i + 1)));
    // Crowd: how many landed where, then the leaders and me.
    const count = (p: number) => gs.filter((i) => r.pts[i] === p).length;
    const tiles = h('div', { class: 'md-tiles after' }, ...[4, 3, 2, 0].map((p) => h('div', { class: `z${p}` }, h('b', { text: String(count(p)) }), h('span', { text: p ? `got ${p}` : 'missed' }))));
    const ranks = ranksOf(pub.scores);
    const lead = players.map((p) => p.seat).filter((s) => pub.gone[s] === '0').sort((a, b) => ranks[a]! - ranks[b]! || a - b);
    const rk = (s: Seat, i: number) => row(i, s === me ? 'me' : '', h('span', { class: 'md-rank', text: String(ranks[s]) }), avatar(name(s), s, 'sm'), h('span', { class: 'md-row-name' }, h('b', { text: name(s) }), h('small', { text: s === pub.reader ? 'Reader' : offBy(r.needles[s]!, r.target) })), h('span', { class: 'md-plus', text: `+${r.delta[s]!}` }), h('span', { class: 'md-row-score', text: String(pub.scores[s]!) }));
    const shown = lead.slice(0, 5);
    const list = h('ol', { class: 'md-list' }, h('li', { class: 'md-label after', text: 'Top of the match' }), ...shown.map(rk));
    if (me >= 0 && !shown.includes(me)) list.append(rk(me, 6));
    return h('div', { class: 'md-crowd' }, tiles, list);
  }

  function teamTable(pub: MDPub, r: MDResult): HTMLElement {
    const t = pub.team![pub.reader]!;
    const score = h('div', { class: 'md-versus after' }, ...[0, 1].map((k) => {
      const plus = k === t ? (r.teamPts ?? 0) : r.betWon ? 1 : 0;
      const b = h('div', {}, h('span', { text: TEAMS[k]!.name }), h('b', { text: String(pub.teamScores![k]) }), h('small', { text: plus ? `+${plus} this round` : 'no points this round' }));
      b.style.setProperty('--team', TEAMS[k]!.color);
      return b;
    }));
    const bets = r.bets ? r.bets.filter((b) => b > 0) : [];
    const line = r.bets === null ? null : bets.length === 0 ? `${TEAMS[1 - t]!.name} did not bet.` : r.betWon ? `${TEAMS[1 - t]!.name} won the bet.` : r.teamPts === 4 ? 'The needle hit the 4, so the bets are off.' : `${TEAMS[1 - t]!.name} lost the bet.`;
    const gs = guessersOfPub(pub);
    return h('div', { class: 'md-crowd' }, score, line ? h('p', { class: 'md-note after', text: line }) : null, h('ol', { class: 'md-list md-table' }, ...gs.map((s, i) => row(i, '', avatar(name(s), s, 'sm', TEAMS[t]!.color), h('span', { class: 'md-row-name' }, h('b', { text: name(s) })), h('span', { class: 'md-row-off', text: offBy(r.needles[s]!, r.target) })))));
  }

  return {
    update: render,
    destroy() {
      for (const t of [sendTimer, errTimer, partyTimer]) if (t) clearTimeout(t);
      cd.destroy();
      sound.destroy();
      tuner.destroy();
      root.remove();
    },
  };
}
