/**
 * On Your Head UI.
 *  - The GUESSER (online: on their own phone; pass & play: after the "pass the phone" curtain) gets a full-screen stage
 *    while the 3-2-1 and the turn run: huge card, landscape friendly, tilt (nod down = got it, up = pass), tap halves,
 *    fallback buttons, haptics + sounds + a full-screen green / orange flash for every result.
 *  - Everybody else (online) sees the same card on a PartyScreen so they can shout clues, plus timer and tally.
 *  - Recap and final scores are shared screens (viewer null in pass & play).
 * The card is not secret (the guesser's phone is on their forehead), so there is no private view.
 */
import { bigButton, burstConfetti, injectStyle, note, PartyScreen, promptCard, scoreboard } from '../../party/kit';
import { Tilt, tiltFallback, type TiltResult } from '../../party/tilt';
import { WakeLock } from '../../party/wakelock';
import { h } from '../../ui/dom';
import type { GameUI, Seat, UICtx } from '../types';
import { deckById } from './decks';
import { COUNT_MS, type OYAction, type OYPriv, type OYPub, type OYSettings } from './engine';

const CSS = `
.oy .oy-card { position: relative; border-radius: 24px; padding: 18px 16px 22px; text-align: center; background: var(--panel); border: 3px solid var(--deck, var(--accent)); overflow: hidden; }
.oy .oy-card::after { content: ''; position: absolute; inset: 0; opacity: 0; pointer-events: none; }
.oy .oy-card.flash-good::after { background: #2ecc71; animation: oy-flash .6s ease-out; }
.oy .oy-card.flash-bad::after { background: #ff9f1a; animation: oy-flash .6s ease-out; }
.oy .oy-deck { font-weight: 900; text-transform: uppercase; letter-spacing: .12em; font-size: .8rem; color: var(--deck, var(--accent)); }
.oy .oy-text { font-family: var(--font-display); font-weight: 900; line-height: 1.05; overflow-wrap: anywhere; margin-top: 8px; font-size: clamp(2.4rem, 13vw, 4.6rem); animation: oy-pop .25s ease-out; }
.oy .oy-text.lg { font-size: clamp(2rem, 10vw, 3.6rem); }
.oy .oy-text.md { font-size: clamp(1.6rem, 7.5vw, 2.8rem); }
.oy .oy-bigdigit { font-family: var(--font-display); font-weight: 900; font-size: clamp(3.4rem, 22vw, 7rem); line-height: 1; }
.oy .oy-log { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; list-style: none; margin: 0; padding: 0; }
.oy .oy-chip { padding: 8px 14px; border-radius: 999px; font-weight: 800; border: 2px solid var(--border-soft); background: var(--panel); }
.oy .oy-chip.ok { border-color: var(--good); color: var(--good); }
.oy .oy-chip.no { border-color: var(--warn); color: var(--warn); }
.oy .oy-chip.ok::before { content: '✓ '; }
.oy .oy-chip.no::before { content: '⤴ '; }
.oy .oy-tally { text-align: center; font-weight: 800; color: var(--dim); }
.oy .oy-toggle { align-self: center; }
@keyframes oy-flash { 0% { opacity: .9; } 100% { opacity: 0; } }
@keyframes oy-pop { 0% { transform: scale(.85); opacity: .3; } 100% { transform: scale(1); opacity: 1; } }

.oy-stage { position: fixed; inset: 0; z-index: 800; display: flex; flex-direction: column; color: #fff; background: #1b1035; background: color-mix(in srgb, var(--deck, #ffd23f) 38%, #1b1035); padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left); user-select: none; -webkit-user-select: none; touch-action: manipulation; }
.oy-stage[hidden] { display: none; }
.oy-top { flex: none; display: flex; align-items: center; gap: 14px; padding: 10px 16px 6px; }
.oy-time { font-family: var(--font-display); font-weight: 900; font-size: clamp(1.6rem, 6vw, 2.6rem); font-variant-numeric: tabular-nums; min-width: 2.4em; }
.oy-stage.low .oy-time { color: #ff6b6b; }
.oy-bar { flex: 1; height: 12px; border-radius: 99px; background: rgba(255, 255, 255, .18); overflow: hidden; }
.oy-bar i { display: block; height: 100%; width: 100%; background: #fff; transform-origin: left; transform: scaleX(1); transition: transform .25s linear; }
.oy-score { font-weight: 900; font-size: clamp(1.1rem, 4vw, 1.6rem); padding: 4px 14px; border-radius: 99px; background: rgba(0, 0, 0, .3); }
.oy-mode { font-size: .72rem; font-weight: 800; opacity: .75; text-transform: uppercase; letter-spacing: .08em; }
.oy-main { flex: 1; min-height: 0; position: relative; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 6px 18px; text-align: center; }
.oy-deck-label { font-weight: 900; text-transform: uppercase; letter-spacing: .14em; font-size: clamp(.8rem, 2.6vh, 1.1rem); opacity: .85; }
.oy-cardtext { font-family: var(--font-display); font-weight: 900; line-height: 1.04; overflow-wrap: anywhere; font-size: clamp(2.4rem, min(15vw, 24vh), 9rem); text-shadow: 0 4px 0 rgba(0, 0, 0, .25); animation: oy-pop .22s ease-out; }
.oy-cardtext.lg { font-size: clamp(2rem, min(11vw, 19vh), 7rem); }
.oy-cardtext.md { font-size: clamp(1.7rem, min(8vw, 14vh), 5rem); }
.oy-count { font-family: var(--font-display); font-weight: 900; font-size: clamp(5rem, min(34vw, 50vh), 14rem); line-height: 1; }
.oy-count.msg { font-size: clamp(2rem, min(9vw, 14vh), 4.5rem); line-height: 1.1; }
.oy-zone { position: absolute; top: 0; bottom: 0; width: 50%; border: 0; background: transparent; color: inherit; font: inherit; padding: 0 0 8px; display: flex; align-items: flex-end; cursor: pointer; -webkit-tap-highlight-color: transparent; }
.oy-zone.left { left: 0; justify-content: flex-start; }
.oy-zone.right { right: 0; justify-content: flex-end; }
.oy-zone span { font-weight: 900; font-size: .8rem; letter-spacing: .1em; text-transform: uppercase; opacity: .55; padding: 0 14px; }
.oy-zone.left span { color: #ffc063; }
.oy-zone.right span { color: #7dffb0; }
.oy-zone:active { background: rgba(255, 255, 255, .06); }
.oy-foot { flex: none; padding: 6px 16px 12px; }
.oy-foot .pk-tilt-fallback { gap: 12px; }
.oy-flash { position: absolute; inset: 0; z-index: 5; pointer-events: none; opacity: 0; display: flex; align-items: center; justify-content: center; font-family: var(--font-display); font-weight: 900; font-size: clamp(2.4rem, min(14vw, 22vh), 7rem); color: #fff; text-shadow: 0 4px 0 rgba(0, 0, 0, .3); }
.oy-flash.good { background: #1fbf6a; animation: oy-flash .6s ease-out; }
.oy-flash.bad { background: #ff8a00; animation: oy-flash .6s ease-out; }
@media (max-height: 520px) {
  .oy-top { padding: 6px 14px 2px; }
  .oy-foot { padding: 4px 14px 8px; }
  .oy-foot .btn.big { min-height: 44px; padding: 6px 10px; font-size: 1rem; }
}
@media (prefers-reduced-motion: reduce) { .oy-cardtext, .oy .oy-text { animation: none; } }
`;

const sizeClass = (t: string): string => (t.length <= 10 ? '' : t.length <= 22 ? 'lg' : 'md');
const buzz = (p: number | number[]): void => {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') navigator.vibrate(p);
  } catch {
    /* ignore */
  }
};

let tiltPref = true;

export function createUI(ctx: UICtx<OYAction, OYSettings>): GameUI<OYPub, OYPriv> {
  injectStyle('on-your-head', CSS);
  const scr = new PartyScreen(ctx.mount, { className: 'oy' });
  const tilt = new Tilt();
  const wake = new WakeLock();
  const name = (s: Seat) => ctx.players[s]?.name ?? '?';
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

  // ---- guesser stage (built once) ----
  const timeEl = h('span', { class: 'oy-time', text: '0' });
  const barFill = h('i');
  const scoreEl = h('span', { class: 'oy-score', text: '0' });
  const modeEl = h('span', { class: 'oy-mode' });
  const deckLabel = h('div', { class: 'oy-deck-label' });
  const cardText = h('div', { class: 'oy-cardtext' });
  const countEl = h('div', { class: 'oy-count' });
  const flashEl = h('div', { class: 'oy-flash' });
  const zoneL = h('button', { class: 'oy-zone left', attrs: { type: 'button', 'aria-label': 'Pass' }, on: { click: () => fire('skip') } }, h('span', { text: '⤴ Pass' }));
  const zoneR = h('button', { class: 'oy-zone right', attrs: { type: 'button', 'aria-label': 'Got it' }, on: { click: () => fire('hit') } }, h('span', { text: 'Got it ⤵' }));
  const fallback = tiltFallback((r) => fire(r === 'correct' ? 'hit' : 'skip'));
  const foot = h('div', { class: 'oy-foot' }, fallback);
  const stage = h(
    'div',
    { class: 'oy-stage' },
    h('div', { class: 'oy-top' }, timeEl, h('span', { class: 'oy-bar' }, barFill), modeEl, scoreEl),
    h('div', { class: 'oy-main' }, deckLabel, cardText, countEl, zoneL, zoneR),
    foot,
    flashEl,
  );
  stage.hidden = true;
  document.body.append(stage);

  // ---- clues view (everyone else) ----
  const oCardDeck = h('div', { class: 'oy-deck' });
  const oCardText = h('div', { class: 'oy-text' });
  const oCard = h('div', { class: 'oy-card' }, oCardDeck, oCardText);

  // ---- state ----
  let last: { pub: OYPub; viewer: Seat | null; canAct: boolean } | null = null;
  let phaseKey = '';
  let prevLog = 0;
  let timerN = -1;
  let timerStart = performance.now();
  let ticker: ReturnType<typeof setInterval> | null = null;
  let lastDigit = -1;
  let lastSec = -1;
  let awaiting = false;
  let awaitTimer: ReturnType<typeof setTimeout> | null = null;
  let lastFire = 0;
  let tiltActive = false;
  let fsEntered = false;
  let locked = false;
  let bigDigit: HTMLElement | null = null;

  const amGuesser = (): boolean => !!last && last.viewer !== null && last.viewer === last.pub.guesser;

  function fire(kind: 'hit' | 'skip'): void {
    const p = last?.pub;
    if (!p || p.phase !== 'play' || !amGuesser() || awaiting) return;
    const t = performance.now();
    if (t - lastFire < 300) return;
    lastFire = t;
    awaiting = true;
    if (awaitTimer) clearTimeout(awaitTimer);
    awaitTimer = setTimeout(() => (awaiting = false), 1500);
    ctx.act({ t: kind });
  }

  const onTilt = (r: TiltResult) => fire(r === 'correct' ? 'hit' : 'skip');

  async function prepareDevice(): Promise<void> {
    const wantTilt = tiltPref && Tilt.supported();
    // Start both inside the click so the browser still sees the user gesture.
    const perm = wantTilt ? tilt.requestPermission() : Promise.resolve(false);
    let fs: Promise<void> = Promise.resolve();
    if (coarse && document.fullscreenEnabled && !document.fullscreenElement) {
      try {
        fs = document.documentElement.requestFullscreen().then(() => {
          fsEntered = true;
        });
      } catch {
        /* unsupported */
      }
    }
    // Fullscreen + landscape lock are a nice-to-have: never make the turn wait for them (some browsers never
    // settle these promises). Only the motion permission is awaited, and at most 3 s.
    if (coarse) {
      void fs
        .catch(() => undefined)
        .then(() => screen.orientation?.lock?.('landscape'))
        .then(() => {
          locked = true;
        })
        .catch(() => {
          /* not allowed here (iOS, desktop, no fullscreen): the layout works in any orientation */
        });
    }
    const timeout = new Promise<boolean>((r) => setTimeout(() => r(false), 3000));
    tiltActive = await Promise.race([perm.catch(() => false), timeout]);
  }

  function releaseDevice(): void {
    tilt.stop();
    if (locked) {
      try {
        screen.orientation?.unlock?.();
      } catch {
        /* ignore */
      }
      locked = false;
    }
    if (fsEntered) {
      fsEntered = false;
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    }
  }

  function flash(ok: boolean, onStage: boolean): void {
    if (onStage) {
      flashEl.textContent = ok ? 'GOT IT!' : 'PASS';
      flashEl.className = 'oy-flash';
      void flashEl.offsetWidth;
      flashEl.className = `oy-flash ${ok ? 'good' : 'bad'}`;
    } else {
      oCard.classList.remove('flash-good', 'flash-bad');
      void oCard.offsetWidth;
      oCard.classList.add(ok ? 'flash-good' : 'flash-bad');
    }
  }

  // ---- ticker (local clock for the 3-2-1 and the stage timer) ----
  function startTicker(): void {
    if (!ticker) ticker = setInterval(onTick, 200);
  }
  function stopTicker(): void {
    if (ticker) clearInterval(ticker);
    ticker = null;
  }

  function digitFor(el: number): number {
    return el < COUNT_MS - 3000 ? 0 : Math.max(1, Math.min(3, 3 - Math.floor((el - (COUNT_MS - 3000)) / 1000)));
  }

  function onTick(): void {
    const p = last?.pub;
    if (!p) return;
    const el = performance.now() - timerStart;
    const guesser = amGuesser();
    if (p.phase === 'count') {
      const d = digitFor(el);
      if (d !== lastDigit) {
        lastDigit = d;
        if (d > 0 && guesser) ctx.sound('tick');
      }
      const txt = d > 0 ? String(d) : 'Phone to forehead!';
      if (guesser) {
        if (countEl.textContent !== txt) countEl.textContent = txt;
        countEl.classList.toggle('msg', d === 0);
      }
      if (bigDigit && bigDigit.textContent !== txt) bigDigit.textContent = d > 0 ? txt : '…';
    } else if (p.phase === 'play' && p.timer) {
      const left = Math.max(0, p.timer.limitMs - el);
      const sec = Math.ceil(left / 1000);
      if (guesser) {
        barFill.style.transform = `scaleX(${(left / p.timer.limitMs).toFixed(3)})`;
        timeEl.textContent = String(sec);
        stage.classList.toggle('low', sec <= 5);
        if (sec !== lastSec && sec > 0 && sec <= 5) ctx.sound('tick');
      }
      lastSec = sec;
    }
  }

  // ---- transitions ----
  function enterPhase(p: OYPub): void {
    lastDigit = -1;
    lastSec = -1;
    prevLog = 0;
    awaiting = false;
    if (p.phase === 'play') {
      ctx.sound('start');
      if (amGuesser()) {
        void wake.acquire();
        if (tiltActive) tilt.start(onTilt);
        buzz(80);
      }
    } else {
      tilt.stop();
    }
    if (p.phase === 'recap') {
      releaseDevice();
      buzz([120, 60, 120]);
      ctx.sound('turn');
      if (p.log.some((e) => e.ok) && p.log.filter((e) => e.ok).length >= 5) burstConfetti();
    }
    if (p.phase === 'over') {
      releaseDevice();
      ctx.sound('win');
      burstConfetti();
    }
  }

  function results(p: OYPub): void {
    if (p.phase !== 'play') return;
    const guesser = amGuesser();
    for (let i = prevLog; i < p.log.length; i++) {
      const ok = p.log[i]!.ok;
      ctx.sound(ok ? 'hit' : 'miss');
      if (guesser) buzz(ok ? 70 : [40, 50, 40]);
      flash(ok, guesser);
    }
    if (p.log.length !== prevLog) awaiting = false;
    prevLog = p.log.length;
  }

  // ---- rendering ----
  const PHASE_LABEL: Record<OYPub['phase'], string> = { ready: 'Get ready', count: 'Get ready', play: 'Clues!', recap: 'Recap', over: 'Game over' };
  const deckFor = (id: string) => deckById(id);

  function setDeckColor(id: string): void {
    const c = deckFor(id)?.color ?? '#ffd23f';
    stage.style.setProperty('--deck', c);
    oCard.style.setProperty('--deck', c);
  }

  function renderStage(p: OYPub): void {
    const guessingNow = amGuesser() && (p.phase === 'count' || p.phase === 'play');
    stage.hidden = !guessingNow;
    if (!guessingNow) return;
    const playing = p.phase === 'play';
    scoreEl.textContent = `${p.log.filter((e) => e.ok).length}`;
    modeEl.textContent = playing ? (tiltActive ? 'tilt on' : 'tap mode') : '';
    deckLabel.hidden = !playing;
    cardText.hidden = !playing;
    countEl.hidden = playing;
    zoneL.hidden = zoneR.hidden = foot.hidden = !playing;
    if (playing && p.card) {
      setDeckColor(p.card.d);
      const d = deckFor(p.card.d);
      deckLabel.textContent = d ? `${d.emoji} ${d.name}` : '';
      if (cardText.textContent !== p.card.t) {
        cardText.textContent = p.card.t;
        cardText.className = `oy-cardtext ${sizeClass(p.card.t)}`.trim();
        cardText.style.animation = 'none';
        void cardText.offsetWidth;
        cardText.style.animation = '';
      }
    } else if (!playing) {
      setDeckColor(p.deck);
      onTick();
    }
    if (playing) {
      stage.classList.remove('low');
      onTick();
    }
  }

  function chips(log: OYPub['log']): HTMLElement {
    return h('ul', { class: 'oy-log' }, ...log.map((e) => h('li', { class: `oy-chip ${e.ok ? 'ok' : 'no'}`, text: e.t })));
  }

  function render(p: OYPub, viewer: Seat | null, canAct: boolean): void {
    const shared = ctx.mode === 'pass' && viewer === null;
    const guesser = viewer !== null && viewer === p.guesser;
    const gName = name(p.guesser);
    const hits = p.log.filter((e) => e.ok).length;
    bigDigit = null;
    scr.setHeader(`Turn ${p.turn} of ${p.turns}`, PHASE_LABEL[p.phase]);
    scr.countdown.sync(p.timer ? p.timer.n : null, p.timer?.limitMs ?? 0);
    const deckName = p.deck === 'mix' ? '🎲 Mixed decks' : `${deckFor(p.deck)?.emoji ?? ''} ${deckFor(p.deck)?.name ?? ''}`.trim();

    switch (p.phase) {
      case 'ready': {
        if (guesser) {
          scr.setPrompt(promptCard('Your turn', `Ready, ${gName}?`, { sub: deckName, tone: 'secret' }));
          const tiltBtn = Tilt.supported()
            ? h('button', { class: 'btn small oy-toggle', text: tiltPref ? 'Tilt controls: on' : 'Tilt controls: off (tap only)', attrs: { type: 'button' }, on: { click: () => ((tiltPref = !tiltPref), render(p, viewer, canAct)) } })
            : null;
          scr.setBody(
            note('Tap Start, then hold the phone against your forehead with the screen facing your friends. They give clues without saying the card.'),
            note(tiltPref && Tilt.supported() ? 'Nod DOWN when you got it, UP to pass. (Or tap the right / left half of the screen.)' : 'Tap the right half of the screen when you got it, the left half to pass.'),
            tiltBtn,
          );
          scr.setFooter(bigButton('Start', () => void prepareDevice().then(() => ctx.act({ t: 'start' })), { variant: 'primary', sub: coarse ? 'Landscape works best' : undefined }));
        } else {
          scr.setPrompt(promptCard(`${gName} is up`, 'Get ready to give clues!', { sub: deckName }));
          scr.setBody(note(`When ${gName} holds the phone to their forehead, shout clues, act it out, make noises. Never say the card itself.`), note(`Waiting for ${gName} to start…`, { pulse: true }));
          scr.setFooter();
        }
        return;
      }

      case 'count': {
        if (guesser) {
          scr.setPrompt();
          scr.setBody();
          scr.setFooter();
        } else {
          const big = h('div', { class: 'oy-bigdigit', text: '…' });
          bigDigit = big;
          scr.setPrompt(promptCard('Get ready', big, { sub: `${gName} is about to guess` }));
          scr.setBody(note('Clues start when the 3-2-1 ends.'));
          scr.setFooter();
          onTick();
        }
        return;
      }

      case 'play': {
        if (guesser) {
          scr.setPrompt();
          scr.setBody();
          scr.setFooter();
          return;
        }
        const c = p.card;
        if (c) {
          setDeckColor(c.d);
          const d = deckFor(c.d);
          oCardDeck.textContent = d ? `${d.emoji} ${d.name}` : '';
          if (oCardText.textContent !== c.t) {
            oCardText.textContent = c.t;
            oCardText.className = `oy-text ${sizeClass(c.t)}`.trim();
          }
        }
        scr.setPrompt(oCard);
        scr.setBody(h('p', { class: 'oy-tally', text: `${gName}: ${hits} got it · ${p.log.length - hits} passed` }), note(`Give ${gName} clues! Don't say any word on the card.`));
        scr.setFooter();
        return;
      }

      case 'recap':
      case 'over': {
        scr.setPrompt();
        if (p.phase === 'recap') {
          const missed = p.log.length - hits;
          scr.setPrompt(promptCard(`${gName}'s turn`, hits === 0 ? 'No luck this time' : `${hits} correct!`, { sub: `${missed} passed`, tone: hits > 0 ? 'good' : 'normal' }));
          const delta = p.scores.map((_, i) => (i === p.guesser ? hits : 0));
          scr.setBody(p.log.length ? chips(p.log) : note('No cards this turn.'), scoreboard(ctx.players, p.scores, { delta, me: ctx.localSeats.length === 1 ? ctx.localSeats[0] : null }));
          const isLast = p.turn >= p.turns;
          const actor = shared ? firstLive(p) : undefined;
          scr.setFooter(canAct || shared ? bigButton(isLast ? 'Final scores' : 'Next turn', () => ctx.act({ t: 'next' }, actor), { variant: 'primary' }) : null);
        } else {
          const top = Math.max(...p.scores);
          const winners = top > 0 ? p.scores.map((v, i) => (v === top ? name(i) : '')).filter(Boolean) : [];
          scr.setPrompt(promptCard('Game over', winners.length ? `${winners.join(' & ')} win${winners.length === 1 ? 's' : ''}!` : 'Nobody scored!', { sub: top > 0 ? `${top} card${top === 1 ? '' : 's'}` : undefined, tone: 'good' }));
          scr.setBody(scoreboard(ctx.players, p.scores, { me: ctx.localSeats.length === 1 ? ctx.localSeats[0] : null }));
          scr.setFooter();
        }
        return;
      }
    }
  }

  return {
    update(view, viewer, canAct) {
      const p = view.pub;
      last = { pub: p, viewer, canAct };
      if (p.timer && p.timer.n !== timerN) {
        timerN = p.timer.n;
        timerStart = performance.now();
      }
      const key = `${p.turn}:${p.phase}`;
      const changed = key !== phaseKey;
      if (changed) {
        const first = phaseKey === '';
        phaseKey = key;
        enterPhase(p);
        if (first) prevLog = p.log.length;
      }
      results(p);
      render(p, viewer, canAct);
      renderStage(p);
      if (p.phase === 'count' || p.phase === 'play') startTicker();
      else stopTicker();
    },
    destroy() {
      stopTicker();
      if (awaitTimer) clearTimeout(awaitTimer);
      releaseDevice();
      wake.release();
      stage.remove();
      scr.destroy();
    },
  };
}

const firstLive = (p: OYPub): Seat => (!p.gone[p.guesser] ? p.guesser : Math.max(0, p.gone.findIndex((g) => !g)));
