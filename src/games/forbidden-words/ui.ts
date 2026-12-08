/**
 * Forbidden Words UI. Roles on screen:
 *  - describer: sees the card, Got it / Skip buttons (their teammates must not look);
 *  - opposing team: sees the same card (to catch slips) and a big BUZZ button;
 *  - describer's teammates + spectators: no card, they just shout guesses (voice chat / same room);
 *  - pass & play (shared screen, viewer null): the card comes from the public view, with a "teammates look away"
 *    banner; Got / Skip act as the describer, BUZZ acts as an opposing player.
 * Persistent buttons are created once and re-attached on each update, so taps are never lost to a re-render.
 */
import { avatar, bigButton, burstConfetti, injectStyle, note, PartyScreen, promptCard, teamBadge, teamColor, teamName } from '../../party/kit';
import type { GameUI, PlayerInfo, Seat, UICtx } from '../types';
import { h } from '../../ui/dom';
import { CARDS } from './cards';
import type { FWAction, FWPriv, FWPub, FWSettings, FWView } from './engine';

const CSS = `
.fw .fw-teams { display: flex; gap: 8px; }
.fw .fw-team { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: center; padding: 8px 6px; border-radius: 16px; background: var(--panel); border: 2px solid var(--border-soft); position: relative; }
.fw .fw-team.on { border-color: var(--tc); box-shadow: 0 0 0 2px var(--tc) inset; }
.fw .fw-team-name { font-size: .72rem; font-weight: 900; letter-spacing: .1em; text-transform: uppercase; color: var(--tc); }
.fw .fw-team-score { font-family: var(--font-display); font-size: 2rem; font-weight: 900; line-height: 1.1; }
.fw .fw-team-sub { font-size: .72rem; color: var(--dim); font-weight: 700; }
.fw .fw-roster { display: flex; flex-wrap: wrap; gap: 6px; justify-content: center; }
.fw .fw-chip { display: inline-flex; align-items: center; gap: 5px; padding: 3px 9px 3px 3px; border-radius: 999px; background: var(--panel); border: 2px solid var(--border-soft); font-weight: 700; font-size: .85rem; }
.fw .fw-chip.desc { border-color: var(--accent); }
.fw .fw-chip.gone { opacity: .4; text-decoration: line-through; }
.fw .fw-ros-block { display: flex; flex-direction: column; gap: 6px; align-items: center; }
.fw .fw-card { background: #fffaf0; color: #1b1035; border: 4px solid #1b1035; border-radius: 22px; padding: 14px 12px 12px; text-align: center; box-shadow: 0 8px 0 rgba(0,0,0,.3); animation: fw-in .26s ease-out; position: relative; width: 100%; box-sizing: border-box; }
.fw .fw-card.opp { background: #f1fbff; }
.fw .fw-card.dim { opacity: .5; }
.fw .fw-tag { font-size: .7rem; font-weight: 900; letter-spacing: .14em; text-transform: uppercase; color: #6a4fb3; }
.fw .fw-word { font-family: var(--font-display); font-weight: 900; font-size: clamp(1.9rem, 9.5vw, 3rem); line-height: 1.05; text-transform: uppercase; margin: 4px 0 10px; overflow-wrap: anywhere; }
.fw .fw-forbid { display: grid; grid-template-columns: 1fr; gap: 6px; }
.fw .fw-no { background: #ff3d5a; color: #fff; border-radius: 12px; padding: 7px 10px; font-weight: 900; font-size: clamp(1rem, 5vw, 1.3rem); text-transform: uppercase; letter-spacing: .03em; overflow-wrap: anywhere; }
.fw .fw-no::before { content: '\\2716\\00a0'; opacity: .75; font-size: .8em; }
@keyframes fw-in { from { transform: translateY(14px) scale(.96) rotate(-1.5deg); opacity: 0; } to { transform: none; opacity: 1; } }
.fw .fw-stats { display: flex; justify-content: center; gap: 10px; flex-wrap: wrap; font-weight: 800; color: var(--dim); font-size: .9rem; }
.fw .fw-stats b { color: var(--text); }
.fw .fw-warn { background: rgba(255, 210, 63, .16); border: 2px dashed var(--accent); color: var(--accent); border-radius: 14px; padding: 8px 12px; font-weight: 800; text-align: center; font-size: .9rem; }
.fw .fw-guess { text-align: center; font-family: var(--font-display); font-size: clamp(1.4rem, 6vw, 2rem); font-weight: 900; }
.fw .fw-big-n { font-family: var(--font-display); font-size: 4rem; font-weight: 900; line-height: 1; text-align: center; color: var(--accent); }
.fw .fw-foot-col { display: flex; flex-direction: column; gap: 8px; width: 100%; }
.fw .fw-buzz-btn { width: 100%; min-height: 92px; border-radius: 24px; border: 4px solid #1b1035; background: #ff3d5a; color: #fff; font-family: var(--font-display); font-size: 2.4rem; font-weight: 900; letter-spacing: .06em; box-shadow: 0 7px 0 #a01630; cursor: pointer; touch-action: manipulation; }
.fw .fw-buzz-btn:active { transform: translateY(5px); box-shadow: 0 2px 0 #a01630; }
.fw .fw-buzz-btn:disabled { opacity: .5; }
.fw .fw-log { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.fw .fw-row { display: flex; align-items: center; gap: 10px; padding: 8px 12px; border-radius: 14px; background: var(--panel); border: 2px solid var(--border-soft); animation: fw-in .3s ease-out both; animation-delay: var(--d, 0ms); }
.fw .fw-row .ic { width: 1.6rem; text-align: center; font-weight: 900; font-size: 1.2rem; }
.fw .fw-row .w { flex: 1; font-weight: 800; text-transform: uppercase; overflow-wrap: anywhere; }
.fw .fw-row .pt { font-weight: 900; }
.fw .fw-row.r0 { border-color: var(--good); } .fw .fw-row.r0 .ic, .fw .fw-row.r0 .pt { color: var(--good); }
.fw .fw-row.r2 { border-color: var(--danger); } .fw .fw-row.r2 .ic, .fw .fw-row.r2 .pt { color: var(--danger); }
.fw .fw-row.r1, .fw .fw-row.r3 { opacity: .8; }
.fw .fw-h { font-size: .75rem; text-transform: uppercase; letter-spacing: .12em; font-weight: 900; color: var(--dim); text-align: center; }
.fw-overlay { position: fixed; inset: 0; z-index: 60; pointer-events: none; display: flex; flex-direction: column; align-items: center; justify-content: center; background: rgba(255, 30, 70, .42); animation: fw-flash 1.25s ease-out forwards; }
.fw-overlay .t { font-family: var(--font-display); font-weight: 900; font-size: clamp(4rem, 26vw, 9rem); color: #fff; text-shadow: 0 6px 0 #a01630, 0 0 30px rgba(0,0,0,.4); animation: fw-boom .5s cubic-bezier(.2,1.6,.4,1) both; transform: rotate(-6deg); }
.fw-overlay .s { color: #fff; font-weight: 900; font-size: 1.3rem; text-shadow: 0 2px 0 #a01630; }
@keyframes fw-boom { from { transform: scale(.2) rotate(-18deg); opacity: 0; } to { transform: scale(1) rotate(-6deg); opacity: 1; } }
@keyframes fw-flash { 0% { opacity: 0; } 10% { opacity: 1; } 70% { opacity: 1; } 100% { opacity: 0; } }
`;

const RES_ICON = ['✓', '↷', '✖', '⏱'];
const RES_TEXT = ['Got it', 'Skipped', 'Buzzed', 'Time ran out'];

export function createUI(ctx: UICtx<FWAction, FWSettings>): GameUI<FWPub, FWPriv> {
  injectStyle('forbidden-words', CSS);
  const scr = new PartyScreen(ctx.mount, { className: 'fw' });
  scr.countdown.onLow = () => ctx.sound('tick');
  const players = ctx.players;
  const name = (s: Seat) => players[s]?.name ?? '?';
  const shared = ctx.mode === 'pass';

  let cur: { pub: FWPub; priv: FWPriv | null; viewer: Seat | null } | null = null;
  let lastTurnKey = '';
  let lastBuzzN = -1;
  let lastGot = 0;
  let lastSkipped = 0;
  let lastPhase = '';
  let overlay: HTMLElement | null = null;
  let overlayTimer: ReturnType<typeof setTimeout> | null = null;

  // ---- persistent buttons ----
  const cardK = (): number => (cur ? cur.priv?.k ?? cur.pub.pc?.k ?? cur.pub.k : 0);
  const cardFresh = (): boolean => !!cur && (shared ? !!cur.pub.pc : !!cur.priv && cur.priv.k === cur.pub.k);
  const oppSeat = (pub: FWPub): Seat | undefined => pub.teams.findIndex((t, i) => t !== pub.team && !pub.gone[i]) >= 0 ? pub.teams.findIndex((t, i) => t !== pub.team && !pub.gone[i]) : undefined;
  const seatFor = (s: Seat | undefined): Seat | undefined => (shared ? s : undefined);

  const startBtn = bigButton('Start the clock', () => cur && ctx.act({ t: 'start' }, seatFor(cur.pub.describer)), { variant: 'primary' });
  const gotBtn = bigButton('Got it!', () => cur && ctx.act({ t: 'got', k: cardK() }, seatFor(cur.pub.describer)), { variant: 'good' });
  const skipBtn = bigButton('Skip', () => cur && ctx.act({ t: 'skip', k: cardK() }, seatFor(cur.pub.describer)));
  const buzzBtn = h('button', { class: 'fw-buzz-btn', text: 'BUZZ!', attrs: { type: 'button' }, on: { click: () => cur && ctx.act({ t: 'buzz', k: cardK() }, seatFor(oppSeat(cur.pub))) } });
  const nextBtn = bigButton('Next turn', () => cur && ctx.act({ t: 'next' }, seatFor(cur.pub.describer)), { variant: 'primary' });
  const gotSkipRow = h('div', { class: 'pk-row' }, skipBtn, gotBtn);

  function setBtnText(b: HTMLElement, main: string, sub?: string): void {
    const m = b.querySelector('.big-main');
    if (m && m.textContent !== main) m.textContent = main;
    let sEl = b.querySelector('.big-sub');
    if (sub) {
      if (!sEl) b.append((sEl = h('span', { class: 'big-sub' })));
      if (sEl.textContent !== sub) sEl.textContent = sub;
    } else sEl?.remove();
  }

  // ---- pieces ----
  function teamStrip(pub: FWPub): HTMLElement {
    const target = pub.target !== null ? `first to ${pub.target}` : `${pub.rounds} rounds`;
    return h(
      'div',
      { class: 'fw-teams' },
      ...[0, 1].map((t) => {
        const el = h('div', { class: `fw-team${pub.phase !== 'over' && pub.team === t ? ' on' : ''}` }, h('span', { class: 'fw-team-name', text: `${teamName(t)} team` }), h('span', { class: 'fw-team-score', text: String(pub.scores[t]) }), h('span', { class: 'fw-team-sub', text: pub.phase !== 'over' && pub.team === t ? 'on turn' : target }));
        el.style.setProperty('--tc', teamColor(t));
        return el;
      }),
    );
  }

  function roster(pub: FWPub): HTMLElement {
    return h(
      'div',
      { class: 'fw-ros-block' },
      ...[0, 1].map((t) => {
        const chips = players
          .filter((p) => pub.teams[p.seat] === t)
          .map((p: PlayerInfo) => h('span', { class: `fw-chip${pub.phase !== 'over' && p.seat === pub.describer && pub.team === t ? ' desc' : ''}${pub.gone[p.seat] ? ' gone' : ''}` }, avatar(p.name, p.seat, 'sm', teamColor(t)), p.seat === ctx.localSeats[0] && !shared ? `${p.name} (you)` : p.name));
        return h('div', { class: 'fw-roster' }, teamBadge(t), ...chips);
      }),
    );
  }

  function cardNode(c: number, kind: 'desc' | 'opp', dim = false): HTMLElement {
    const cd = CARDS[c];
    if (!cd) return h('div', { class: 'fw-card dim' });
    return h(
      'div',
      { class: `fw-card ${kind}${dim ? ' dim' : ''}` },
      h('div', { class: 'fw-tag', text: kind === 'desc' ? 'Describe this word' : 'Watch for these slips' }),
      h('div', { class: 'fw-word', text: cd.w }),
      h('div', { class: 'fw-forbid' }, ...cd.f.map((f) => h('div', { class: 'fw-no', text: f }))),
    );
  }

  function showBuzz(by: number): void {
    overlay?.remove();
    if (overlayTimer) clearTimeout(overlayTimer);
    overlay = h('div', { class: 'fw-overlay' }, h('div', { class: 't', text: 'BUZZ!' }), by >= 0 ? h('div', { class: 's', text: `${name(by)} caught a slip: -1` }) : null);
    document.body.append(overlay);
    overlayTimer = setTimeout(() => {
      overlay?.remove();
      overlay = null;
    }, 1300);
    ctx.sound('error');
    try {
      navigator.vibrate?.(180);
    } catch {
      /* no vibration */
    }
  }

  function render(view: FWView, viewer: Seat | null): void {
    const { pub, priv } = view;
    cur = { pub, priv, viewer };
    const key = `${pub.turn}:${pub.phase}`;
    const role: 'shared' | 'spec' | 'desc' | 'opp' | 'mate' = shared ? 'shared' : viewer === null ? 'spec' : viewer === pub.describer ? 'desc' : pub.teams[viewer] !== pub.team ? 'opp' : 'mate';
    const tc = teamColor(pub.team);

    // Sounds / overlay from view changes.
    if (lastBuzzN < 0) lastBuzzN = pub.buzz.n;
    else if (pub.buzz.n > lastBuzzN) {
      lastBuzzN = pub.buzz.n;
      showBuzz(pub.buzz.by);
    }
    if (key !== lastTurnKey) {
      if (pub.phase === 'turn') ctx.sound('start');
      else if (pub.phase === 'ready') ctx.sound('turn');
      else if (pub.phase === 'review') ctx.sound('chips');
      else if (pub.phase === 'over' && lastPhase !== 'over') {
        const mine = viewer !== null ? pub.teams[viewer] === pub.winner : shared;
        ctx.sound(mine ? 'win' : 'lose');
        if (mine && pub.winner !== 2) burstConfetti();
      }
      lastTurnKey = key;
      lastGot = 0;
      lastSkipped = 0;
    }
    if (pub.got > lastGot) ctx.sound('hit');
    if (pub.skipped > lastSkipped) ctx.sound('flip');
    lastGot = pub.got;
    lastSkipped = pub.skipped;
    lastPhase = pub.phase;

    const roundLabel = pub.rounds ? `Round ${pub.round} of ${pub.rounds}` : `Round ${pub.round}`;
    scr.setHeader(roundLabel, { ready: 'Get ready', turn: 'Go!', review: 'Turn recap', over: 'Game over' }[pub.phase]);
    scr.countdown.sync(pub.timer ? pub.timer.n : null, pub.timer?.limitMs ?? 0);

    switch (pub.phase) {
      case 'ready': {
        scr.setPrompt(promptCard(`${teamName(pub.team)} team's turn`, name(pub.describer), { tone: 'team', color: tc, sub: `${role === 'desc' ? 'You are' : `${name(pub.describer)} is`} the describer · ${pub.secs} seconds` }));
        let tip: string;
        if (shared) tip = `Hand the phone to ${name(pub.describer)}. Their teammates look away; the other team sits close enough to see the card and BUZZ.`;
        else if (role === 'desc') tip = 'Your teammates must not see your screen. The other team will watch your card for slips.';
        else if (role === 'opp') tip = 'You will see the card. When the describer says a forbidden word (or the word itself), hit BUZZ.';
        else if (role === 'mate') tip = 'You will NOT see the card: guess out loud as fast as you can!';
        else tip = 'Waiting for the describer to start the clock.';
        scr.setBody(teamStrip(pub), note(tip), roster(pub));
        if (role === 'desc' || shared) {
          setBtnText(startBtn, shared ? `Start: ${name(pub.describer)} is ready` : 'Start the clock', shared ? 'only the describer looks' : 'card appears when you tap');
          scr.setFooter(startBtn);
        } else scr.setFooter();
        return;
      }

      case 'turn': {
        const stats = h('div', { class: 'fw-stats' }, h('span', {}, 'Got ', h('b', { text: String(pub.got) })), h('span', {}, 'Buzzed ', h('b', { text: String(pub.buzzed) })), pub.skipMode === 'limited' ? h('span', {}, 'Skips left ', h('b', { text: String(pub.skipsLeft ?? 0) })) : pub.skipMode === 'penalty' ? h('span', { text: 'Skip = -1' }) : h('span', { text: 'Free skips' }));
        const c = shared ? pub.pc?.c : priv?.c;
        const fresh = cardFresh();
        if (role === 'desc' || shared) {
          scr.setPrompt(c !== undefined ? cardNode(c, 'desc', !fresh) : promptCard('', 'Loading card…'));
          const skipOk = fresh && (pub.skipMode !== 'limited' || (pub.skipsLeft ?? 0) > 0);
          gotBtn.disabled = !fresh;
          skipBtn.disabled = !skipOk;
          setBtnText(skipBtn, 'Skip', pub.skipMode === 'free' ? 'free' : pub.skipMode === 'penalty' ? '-1 point' : `${pub.skipsLeft ?? 0} left`);
          setBtnText(gotBtn, 'Got it!', '+1');
          buzzBtn.disabled = !fresh;
          if (shared) {
            scr.setBody(h('div', { class: 'fw-warn', text: `${teamName(pub.team)} team: look away! Only ${name(pub.describer)} and the other team see this card.` }), stats);
            scr.setFooter(h('div', { class: 'fw-foot-col' }, gotSkipRow, h('div', {}, buzzBtn)));
          } else {
            scr.setBody(h('div', { class: 'fw-warn', text: 'Hide this screen from your teammates!' }), stats, note('Describe without using the word, the red words or gestures.'));
            scr.setFooter(gotSkipRow);
          }
        } else if (role === 'opp') {
          scr.setPrompt(c !== undefined ? cardNode(c, 'opp', !fresh) : promptCard('', 'Loading card…'));
          buzzBtn.disabled = !fresh;
          scr.setBody(stats, note(`${name(pub.describer)} is describing for ${teamName(pub.team)} team. Hear a red word? BUZZ!`));
          scr.setFooter(buzzBtn);
        } else {
          scr.setPrompt(promptCard(`${teamName(pub.team)} team`, role === 'mate' ? 'Guess out loud!' : 'Guessing…', { tone: 'team', color: tc, sub: `${name(pub.describer)} is describing. Only the other team can see the card.` }));
          scr.setBody(h('div', { class: 'fw-big-n', text: String(pub.got) }), h('div', { class: 'fw-guess', text: pub.got === 1 ? 'word guessed' : 'words guessed' }), stats);
          scr.setFooter();
        }
        return;
      }

      case 'review':
      case 'over': {
        const log = pub.log ?? [];
        const rows = log.map(([c, r], i) => {
          const row = h(
            'li',
            { class: `fw-row r${r}` },
            h('span', { class: 'ic', text: RES_ICON[r] }),
            h('span', { class: 'w', text: CARDS[c]?.w ?? '?' }),
            h('span', { class: 'pt', text: r === 0 ? '+1' : r === 2 ? '-1' : r === 1 && pub.skipMode === 'penalty' ? '-1' : RES_TEXT[r]! }),
          );
          row.style.setProperty('--d', `${Math.min(i, 12) * 60}ms`);
          return row;
        });
        const list = rows.length ? h('ol', { class: 'fw-log' }, ...rows) : note('No cards this turn.');
        if (pub.phase === 'over') {
          const win = pub.winner === 2 || pub.winner === null ? null : pub.winner;
          scr.setPrompt(promptCard('Game over', win === null ? "It's a tie!" : `${teamName(win)} team wins!`, { tone: win === null ? 'secret' : 'good', color: win === null ? undefined : teamColor(win), sub: `${pub.scores[0]} to ${pub.scores[1]}` }));
          scr.setBody(teamStrip(pub), roster(pub), h('div', { class: 'fw-h', text: 'Last turn' }), list);
          scr.setFooter();
          return;
        }
        const d = pub.delta;
        scr.setPrompt(promptCard(`${teamName(pub.team)} team's turn is over`, `${d > 0 ? '+' : ''}${d} point${Math.abs(d) === 1 ? '' : 's'}`, { tone: d >= 0 ? 'good' : 'bad', sub: `${pub.got} got it · ${pub.skipped} skipped · ${pub.buzzed} buzzed` }));
        scr.setBody(teamStrip(pub), list);
        const canNext = shared || (viewer !== null && !pub.gone[viewer]);
        const nextTeam = pub.team === 0 ? 1 : 0;
        const roundEnds = pub.team === 1;
        setBtnText(nextBtn, roundEnds ? 'Continue' : 'Next turn', roundEnds ? 'round complete' : `${teamName(nextTeam)} team is up`);
        scr.setFooter(canNext ? nextBtn : null);
        return;
      }
    }
  }

  return {
    update(view, viewer) {
      render(view, viewer);
    },
    destroy() {
      if (overlayTimer) clearTimeout(overlayTimer);
      overlay?.remove();
      scr.destroy();
    },
  };
}
