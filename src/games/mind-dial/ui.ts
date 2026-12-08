/**
 * Mind Dial UI. One persistent dial (SVG), clue box and footer buttons so dragging / typing survive updates;
 * everything else is re-rendered from the view. Handles: reader / guesser / other team / spectator, and the shared
 * pass-and-play screen (viewer null: one dial for the whole group, acts with an explicit seat).
 */
import { avatar, bigButton, burstConfetti, injectStyle, note, PartyScreen, promptCard, revealList, scoreboard, seatColor, teamColor, teamName, TextEntry } from '../../party/kit';
import { h } from '../../ui/dom';
import type { GameUI, Seat, UICtx } from '../types';
import { Dial, type NeedleSpec } from './dial';
import { CLUE_MAX, guessersOfPub, type MDAction, type MDPriv, type MDPub, type MDSettings, type MDView } from './engine';
import { SPECTRA } from './spectra';

const CSS = `
.md .md-spec { display: flex; align-items: center; justify-content: center; gap: 10px; flex-wrap: wrap; font-size: 1.05rem; }
.md .md-spec b { padding: 4px 12px; border-radius: 999px; color: #1b1035; }
.md .md-spec b.l { background: var(--cyan); }
.md .md-spec b.r { background: var(--pink); }
.md .md-clue { font-size: 1.7rem; line-height: 1.15; word-break: break-word; }
.md .md-wrap { display: flex; flex-direction: column; align-items: center; gap: 8px; width: 100%; }
.md .md-dial { width: 100%; max-width: 440px; margin: 0 auto; }
.md .md-dial-svg { width: 100%; height: auto; display: block; touch-action: none; user-select: none; -webkit-user-select: none; outline: none; }
.md .md-dial.live .md-dial-svg { cursor: grab; }
.md .md-dial.live .md-dial-svg:focus-visible { filter: drop-shadow(0 0 6px var(--accent)); }
.md .md-dial.locked .md-mine { opacity: .55; }
.md .md-rim { stroke: #1b1035; stroke-width: 4; }
.md .md-track { opacity: .92; }
.md .md-hub { fill: #1b1035; stroke: var(--text); stroke-width: 3; }
.md .md-mine, .md .md-needle, .md .md-ghost { transform-origin: 150px 152px; }
.md .md-mine { transition: transform .05s linear; }
.md .md-mine-line { stroke: #fff; stroke-width: 6; stroke-linecap: round; }
.md .md-mine-knob { fill: var(--accent); stroke: #1b1035; stroke-width: 4; }
.md .md-dial.live .md-mine-knob { animation: md-breathe 1.4s ease-in-out infinite; transform-origin: 150px 20px; }
@keyframes md-breathe { 50% { r: 15px; } }
.md .md-ghost-line { stroke: var(--gc, #fff); stroke-width: 5; stroke-dasharray: 4 6; stroke-linecap: round; }
.md .md-ghost-dot { fill: var(--gc, #fff); }
.md .md-band { stroke: none; }
.md .md-band.z2 { fill: #ffe08a; opacity: .78; }
.md .md-band.z3 { fill: #ff8a3d; }
.md .md-band.z4 { fill: #fff; stroke: #1b1035; stroke-width: 2; }
.md .md-target-line { stroke: #1b1035; stroke-width: 3; }
.md .md-bands.pop .md-band, .md .md-bands.pop .md-target-line { animation: md-fade .5s ease-out 1.1s both; }
.md .md-bands.pop .md-band.z3 { animation-delay: 1.3s; }
.md .md-bands.pop .md-band.z4 { animation-delay: 1.5s; }
@keyframes md-fade { from { opacity: 0; } }
.md .md-ends { display: flex; justify-content: space-between; gap: 8px; width: 100%; max-width: 440px; font-weight: 900; }
.md .md-ends span { padding: 5px 12px; border-radius: 12px; color: #1b1035; max-width: 48%; overflow-wrap: anywhere; line-height: 1.1; }
.md .md-ends .l { background: var(--cyan); text-align: left; }
.md .md-ends .r { background: var(--pink); text-align: right; }
.md .md-chips { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; }
.md .md-chip { display: flex; align-items: center; gap: 6px; padding: 5px 10px 5px 6px; border-radius: 999px; background: var(--panel); border: 1px solid var(--border-soft); font-weight: 800; font-size: .88rem; }
.md .md-chip.wait { opacity: .6; }
.md .md-chip.done { border-color: var(--good); }
.md .md-legend { display: flex; gap: 14px; justify-content: center; font-weight: 800; font-size: .85rem; color: var(--dim); }
.md .md-legend i { display: inline-block; width: 12px; height: 12px; border-radius: 4px; margin-right: 5px; vertical-align: -1px; border: 1px solid #1b1035; }
.md .md-ctl { display: flex; gap: 10px; width: 100%; align-items: stretch; }
.md .md-ctl .pk-big { flex: 1; }
.md .md-ctl .md-nudge { flex: 0 0 64px; font-size: 1.5rem; }
.md .md-foot { display: flex; flex-direction: column; gap: 10px; width: 100%; }
.md .md-bet { display: flex; gap: 10px; }
.md .md-bet .pk-big { flex: 1; }
.md .md-bet .pk-big.on { outline: 4px solid var(--accent); }
.md .md-team { display: flex; gap: 10px; justify-content: center; }
.md .md-team b { padding: 8px 16px; border-radius: 16px; color: #1b1035; font-size: 1.15rem; }
.md .md-big { font-size: 2.4rem; font-family: var(--font-display); }
`;

export function createUI(ctx: UICtx<MDAction, MDSettings>): GameUI<MDPub, MDPriv> {
  injectStyle('mind-dial', CSS);
  const scr = new PartyScreen(ctx.mount, { className: 'md' });
  scr.countdown.onLow = () => ctx.sound('tick');
  const players = ctx.players;
  const name = (s: Seat) => players[s]?.name ?? '?';
  const big = ctx.mode === 'big';

  // ---- persistent widgets
  const dial = new Dial();
  const lblL = h('span', { class: 'l' });
  const lblR = h('span', { class: 'r' });
  const ends = h('div', { class: 'md-ends' }, lblL, lblR);
  const above = h('div', { class: 'md-wrap' });
  const dialWrap = h('div', { class: 'md-wrap' }, dial.el, ends);
  const below = h('div', { class: 'md-wrap' });
  scr.setBody(above, dialWrap, below);

  const clueBox = new TextEntry({ max: CLUE_MAX, placeholder: 'Your clue (no numbers!)', submitText: 'Send', onSubmit: (text) => ctx.act({ t: 'clue', text }) });
  const lockBtn = bigButton('Lock in', () => lock(), { variant: 'primary' });
  const minus = h('button', { class: 'btn big md-nudge', text: '◀', attrs: { type: 'button', 'aria-label': 'Nudge left' }, on: { click: () => dial.nudge(-1) } });
  const plus = h('button', { class: 'btn big md-nudge', text: '▶', attrs: { type: 'button', 'aria-label': 'Nudge right' }, on: { click: () => dial.nudge(1) } });
  const ctl = h('div', { class: 'md-ctl' }, minus, lockBtn, plus);
  const betL = bigButton('◀ Further left', () => bet(1), { sub: 'target is left of their dial' });
  const betR = bigButton('Further right ▶', () => bet(2), { sub: 'target is right of their dial' });
  const betRow = h('div', { class: 'md-bet' }, betL, betR);
  const nextHost = h('div', { class: 'md-foot' });
  const foot = h('div', { class: 'md-foot' }, clueBox.el, ctl, betRow, nextHost);
  scr.setFooter(foot);
  const footWrap = scr.el.querySelector('.pk-foot') as HTMLElement;

  // ---- local state
  let roundKey = '';
  let localPos = 50;
  let touched = false;
  let announced = '';
  let focusedClue = false;
  let sendTimer: ReturnType<typeof setTimeout> | null = null;
  let lastSent = 0;
  let cur: { pub: MDPub; viewer: Seat | null } | null = null;

  const shared = () => ctx.mode === 'pass' && (cur?.viewer ?? null) === null;
  const actSeat = (pub: MDPub): Seat | undefined => (shared() ? (guessersOfPub(pub).find((i) => pub.done[i] === '0') ?? guessersOfPub(pub)[0]) : undefined);

  function lock() {
    if (!cur) return;
    const v = dial.current ?? localPos;
    ctx.sound('claim');
    ctx.act({ t: 'lock', v }, actSeat(cur.pub));
  }
  function bet(side: 1 | 2) {
    ctx.sound('click');
    ctx.act({ t: 'bet', side });
    betL.classList.toggle('on', side === 1);
    betR.classList.toggle('on', side === 2);
  }
  dial.onChange = (v, final) => {
    localPos = v;
    touched = true;
    if (!cur || ctx.mode === 'pass') return;
    const send = () => {
      sendTimer = null;
      lastSent = performance.now();
      ctx.act({ t: 'pos', v: localPos });
    };
    if (final) {
      if (sendTimer) clearTimeout(sendTimer);
      send();
    } else if (!big && !sendTimer) {
      // Throttled while dragging: at most ~2 per second.
      sendTimer = setTimeout(send, Math.max(0, 500 - (performance.now() - lastSent)));
    }
  };

  const bar = (...c: (Node | null)[]) => h('div', { class: 'md-chips' }, ...c);
  function chips(pub: MDPub, seats: Seat[], title?: string): HTMLElement | null {
    if (seats.length === 0) return null;
    if (seats.length > 24) {
      const d = seats.filter((i) => pub.done[i] === '1').length;
      return note(`${d} of ${seats.length} ${title ?? 'ready'}`, { pulse: d < seats.length });
    }
    return bar(...seats.map((i) => h('span', { class: `md-chip ${pub.done[i] === '1' ? 'done' : 'wait'}` }, avatar(name(i), i, 'sm'), name(i), pub.done[i] === '1' ? ' ✓' : '')));
  }

  const specNode = (spec: number) => {
    const [l, r] = SPECTRA[spec]!;
    return h('span', { class: 'md-spec' }, h('b', { class: 'l', text: l }), '↔', h('b', { class: 'r', text: r }));
  };

  function colorOf(pub: MDPub, seat: Seat): string {
    return pub.team ? teamColor(pub.team[seat]!) : seatColor(seat);
  }

  function render(view: MDView, viewer: Seat | null, canAct: boolean): void {
    const { pub, priv } = view;
    cur = { pub, viewer };
    const key = `${pub.round}`;
    if (key !== roundKey) {
      roundKey = key;
      localPos = 50;
      touched = false;
      focusedClue = false;
      betL.classList.remove('on');
      betR.classList.remove('on');
      dial.setValue(null);
      dial.setNeedles([]);
      dial.setGhost(null);
      dial.setTarget(null);
      dial.setLocked(false);
      clueBox.clear();
    }
    const [L, R] = SPECTRA[pub.spec]!;
    lblL.textContent = L;
    lblR.textContent = R;
    scr.setHeader(`Round ${pub.round} of ${pub.rounds}`, { clue: 'Clue', guess: 'Guess', bet: 'Bets', reveal: 'Reveal', over: 'Game over' }[pub.phase]);
    scr.countdown.sync(pub.timer ? pub.timer.n : null, pub.timer?.limitMs ?? 0);
    const isReader = viewer === pub.reader;
    const isShared = ctx.mode === 'pass' && viewer === null;
    const gs = guessersOfPub(pub);
    const iGuess = viewer !== null && gs.includes(viewer);
    dial.setInteractive(false);
    ctl.hidden = clueBox.el.hidden = betRow.hidden = nextHost.hidden = true;
    clueBox.setDisabled(true);
    above.replaceChildren();
    below.replaceChildren();
    dialWrap.hidden = pub.phase === 'over';

    switch (pub.phase) {
      case 'clue': {
        scr.setPrompt(promptCard(isReader ? 'You are the Reader' : `${name(pub.reader)} is the Reader`, specNode(pub.spec), { sub: pub.teams ? `${teamName(pub.team![pub.reader]!)} team guesses` : undefined, tone: isReader ? 'secret' : 'normal', color: pub.team ? teamColor(pub.team[pub.reader]!) : undefined }));
        dial.setTarget(isReader && priv && 'target' in priv ? priv.target : null, false, true);
        if (pub.skipped !== null) above.append(note(`${name(pub.skipped)} ran out of time, so their turn was skipped.`));
        if (isReader && canAct) {
          above.append(note('The marked zone is the secret target. Give a short clue that places something there. No numbers!'));
          clueBox.el.hidden = false;
          clueBox.setDisabled(false);
          if (!focusedClue) {
            focusedClue = true;
            ctx.sound('turn');
            setTimeout(() => clueBox.focus(), 50);
          }
        } else above.append(note(`${name(pub.reader)} is thinking of a clue…`, { pulse: true }));
        break;
      }
      case 'guess': {
        const locked = viewer !== null && pub.done[viewer] === '1';
        const active = (isShared && gs.some((i) => pub.done[i] === '0')) || (iGuess && !locked && canAct);
        scr.setPrompt(promptCard(`${name(pub.reader)}'s clue`, h('span', { class: 'md-clue', text: `“${pub.clue ?? ''}”` }), { sub: isShared ? 'Guessers: slide ONE dial together, then lock in' : undefined, color: pub.team ? teamColor(pub.team[pub.reader]!) : undefined }));
        if (isReader && priv && 'target' in priv) dial.setTarget(priv.target);
        else dial.setTarget(null);
        if (active) {
          if (!touched && priv && 'pos' in priv) localPos = priv.pos;
          dial.setValue(localPos);
          dial.setInteractive(true);
          ctl.hidden = false;
          if (announced !== key) {
            announced = key;
            ctx.sound('turn');
          }
          above.append(note(isShared ? 'Talk it over, drag the dial to where you all think the target is.' : 'Drag the dial to where you think the target is.'));
        } else if (locked) {
          dial.setValue(touched ? localPos : priv && 'pos' in priv ? priv.pos : localPos);
          dial.setLocked(true);
          above.append(note('Locked in! Waiting for the others…', { pulse: true }));
        } else if (isReader) above.append(note('Poker face: they are placing their dials.', { pulse: true }));
        else if (pub.teams && viewer !== null && !gs.includes(viewer)) above.append(note(`${teamName(pub.team![pub.reader]!)} team is guessing. You bet on their dial next.`, { pulse: true }));
        else above.append(note('Waiting for the guessers…', { pulse: true }));
        below.append(chips(pub, gs, 'locked in') ?? note(''));
        break;
      }
      case 'bet': {
        scr.setPrompt(promptCard('Bet time!', h('span', { class: 'md-clue', text: `“${pub.clue ?? ''}”` }), { sub: `${teamName(pub.team![pub.reader]!)} team dial is shown. Is the target further left or right?` }));
        dial.setNeedles(pub.teamAt !== null ? [{ v: pub.teamAt, color: teamColor(pub.team![pub.reader]!), big: true }] : []);
        if (isReader && priv && 'target' in priv) dial.setTarget(priv.target);
        const bettor = viewer !== null && pub.team![viewer] !== pub.team![pub.reader];
        if (bettor && canAct) {
          betRow.hidden = false;
          above.append(note('Bet for a bonus point (the team must not hit the bullseye).'));
        } else above.append(note(bettor ? 'Bet placed! Waiting…' : 'The other team is betting…', { pulse: !bettor || !canAct }));
        const bs = Array.from({ length: pub.n }, (_, i) => i).filter((i) => pub.gone[i] === '0' && pub.team![i] !== pub.team![pub.reader]);
        below.append(chips(pub, bs, 'bet') ?? note(''));
        break;
      }
      case 'reveal':
      case 'over': {
        const r = pub.result;
        if (!r || pub.phase === 'over') {
          scr.setPrompt(promptCard('Game over', 'Final scores'));
          below.append(finalBoard(pub));
          if (announced !== 'over') {
            announced = 'over';
            burstConfetti(scr.el);
          }
          break;
        }
        const first = announced !== `r${key}`;
        const seatsWithNeedle = Array.from({ length: pub.n }, (_, i) => i).filter((i) => r.needles[i]! >= 0);
        const needles: NeedleSpec[] = seatsWithNeedle.map((i) => ({ v: r.needles[i]!, color: colorOf(pub, i) }));
        if (r.teamAt !== null && pub.team) needles.push({ v: r.teamAt, color: teamColor(pub.team[pub.reader]!), big: true });
        if (first) {
          dial.setTarget(r.target, true);
          dial.setNeedles(needles, true);
          dial.setValue(null);
        }
        const best = Math.max(0, ...r.pts, r.teamPts ?? 0);
        scr.setPrompt(promptCard(`${name(pub.reader)}'s clue`, h('span', { class: 'md-clue', text: `“${pub.clue ?? ''}”` }), { sub: `${SPECTRA[pub.spec]![0]} ↔ ${SPECTRA[pub.spec]![1]}`, tone: best >= 4 ? 'good' : 'normal' }));
        above.append(h('div', { class: 'md-legend' }, ...[['#fff', '4'], ['#ff8a3d', '3'], ['#ffe08a', '2']].map(([c, t]) => h('span', {}, h('i', { attrs: { style: `background:${c}` } }), `${t} pts`))));
        below.append(resultRows(pub, r), scoreboard(players, pub.scores, { delta: r.delta, teams: pub.team ?? undefined, limit: big ? 10 : 16, me: ctx.localSeats.length === 1 ? ctx.localSeats[0] : null }));
        if (first) {
          announced = `r${key}`;
          setTimeout(() => {
            if (!cur || cur.pub.round !== pub.round) return;
            const mine = viewer !== null ? (r.delta[viewer] ?? 0) : best;
            ctx.sound(best >= 4 ? 'win' : mine > 0 ? 'hit' : 'miss');
            if (best >= 4) burstConfetti(scr.el);
          }, 1500);
        }
        if (pub.phase === 'reveal' && (canAct || isShared)) {
          nextHost.hidden = false;
          nextHost.replaceChildren(bigButton(pub.round >= pub.rounds ? 'Final scores' : 'Next round', () => ctx.act({ t: 'next' }, isShared ? firstLive(pub) : undefined), { variant: 'primary' }));
        }
        break;
      }
    }
    footWrap.hidden = [clueBox.el, ctl, betRow, nextHost].every((e) => e.hidden);
  }

  function resultRows(pub: MDPub, r: NonNullable<MDPub['result']>): HTMLElement {
    const rows: { label: string; value?: string; seat?: Seat; color?: string; highlight?: boolean }[] = [];
    const gs = guessersOfPub(pub);
    const order = gs.slice().sort((a, b) => r.pts[b]! - r.pts[a]! || a - b);
    if (pub.teams && r.teamAt !== null) rows.push({ label: `${teamName(pub.team![pub.reader]!)} team dial`, value: `${r.teamPts ?? 0} pts`, color: teamColor(pub.team![pub.reader]!), highlight: (r.teamPts ?? 0) >= 4 });
    if (!pub.teams) rows.push({ label: `${name(pub.reader)} (Reader)`, value: `+${r.delta[pub.reader] ?? 0}`, seat: pub.reader, color: seatColor(pub.reader) });
    const shown = order.slice(0, 10);
    for (const i of shown) rows.push({ label: name(i), value: r.needles[i]! < 0 ? 'no guess' : `${r.pts[i]} pt${r.pts[i] === 1 ? '' : 's'}${r.pts[i] === 4 ? ' · bullseye!' : ''}`, seat: i, color: colorOf(pub, i), highlight: r.pts[i] === 4 });
    if (order.length > shown.length) rows.push({ label: `…and ${order.length - shown.length} more` });
    if (r.bets !== null && pub.teams) {
      const other = 1 - pub.team![pub.reader]!;
      rows.push({ label: `${teamName(other)} team bets`, value: r.betWon ? '+1 point!' : 'no bonus', color: teamColor(other), highlight: !!r.betWon });
    }
    return revealList(players, rows, { stepMs: 120 });
  }

  function finalBoard(pub: MDPub): HTMLElement {
    if (pub.teams && pub.teamScores) {
      return h(
        'div',
        { class: 'md-wrap' },
        h('div', { class: 'md-team' }, ...[0, 1].map((t) => h('b', { text: `${teamName(t)} ${pub.teamScores![t]}`, attrs: { style: `background:${teamColor(t)}` } }))),
        scoreboard(players, pub.scores, { teams: pub.team ?? undefined, limit: 16 }),
      );
    }
    return scoreboard(players, pub.scores, { limit: big ? 10 : 16 });
  }

  const firstLive = (pub: MDPub): Seat => Math.max(0, pub.gone.indexOf('0'));

  return {
    update(view, viewer, canAct) {
      render(view, viewer, canAct);
    },
    destroy() {
      if (sendTimer) clearTimeout(sendTimer);
      dial.destroy();
      scr.destroy();
    },
  };
}
