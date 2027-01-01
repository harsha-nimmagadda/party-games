/**
 * On Your Head UI.
 *  - The GUESSER gets the full-screen turn (stage.ts) while the countdown and the turn run. In pass & play the word is on it
 *    (the phone is on their forehead); online it is not, because there everybody else reads it on their own phone.
 *  - EVERYBODY ELSE online sees the word as big as it fits, the clock and the tally.
 *  - Recap: what was got and passed, corrected by the guesser, and who is next. Shared screen in pass & play.
 */
import { bigButton, note, PartyScreen } from '../../party/kit';
import { Tilt } from '../../party/tilt';
import { h, type Child } from '../../ui/dom';
import type { GameUI, Seat, UICtx } from '../types';
import { coach, deckTag, dress, mark } from './art';
import { cardDeck, cardText, deckById } from './decks';
import { TurnDevice } from './device';
import { type LogEntry, type OYAction, type OYPriv, type OYPub, type OYSettings, type Result } from './engine';
import { FitText } from './fit';
import { guide, guideSeen } from './guide';
import { NodSensor } from './nod';
import { play } from './sounds';
import { TurnStage, type Answer } from './stage';
import { plural } from './words';

/** One nod, one touch, one answer: nothing else counts for this long. */
const ANSWER_GAP_MS = 500;
/** No reading from the motion sensor by then: this device has none. */
const NO_SENSOR_MS = 1800;
const LOW_SECS = 5;

const buzz = (p: number | number[]): void => {
  try {
    if (navigator.userActivation?.hasBeenActive ?? true) navigator.vibrate?.(p);
  } catch {
    /* not supported */
  }
};

/** Nodding wanted? Remembered while the page is open. Undecided: yes on a forehead phone, no with the phone in the hand. */
let nodPref: boolean | null = null;

const RESULT_TEXT: Record<Result, string> = { got: 'Got it', pass: 'Passed', time: 'No answer' };

export function createUI(ctx: UICtx<OYAction, OYSettings>): GameUI<OYPub, OYPriv> {
  const pass = ctx.mode === 'pass';
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  const canNod = coarse && Tilt.supported();
  const name = (s: Seat): string => ctx.players[s]?.name ?? '?';
  const me = (): Seat | null => last?.viewer ?? null;

  const scr = new PartyScreen(ctx.mount, { className: 'oyh' });
  const stage = new TurnStage(answer, () => ctx.act({ t: 'stop' }));
  ctx.mount.append(stage.el);
  const device = new TurnDevice();
  const nod = new NodSensor();

  // ---- what everybody else sees ----
  const word = new FitText('oyh-word');
  const cardTag = h('div', { class: 'oyh-tag-host' });
  const cardClock = h('span', { class: 'oyh-clock', attrs: { role: 'timer', 'aria-label': 'Seconds left' } });
  const card = h('div', { class: 'oyh-card' }, h('span', { class: 'oyh-band top' }), h('span', { class: 'oyh-band bottom' }), h('div', { class: 'oyh-card-top' }, cardTag, cardClock), word.el);
  const tally = h('p', { class: 'oyh-tallies' });

  let last: { pub: OYPub; priv: OYPriv | null; viewer: Seat | null; canAct: boolean } | null = null;
  let turnKey = '';
  let screenKey = '';
  let seen = 0;
  let ticker: ReturnType<typeof setInterval> | null = null;
  let lastSay = '';
  let lastSec = -1;
  let lastAnswer = 0;
  let waitingFor = -1;
  let waitTimer: ReturnType<typeof setTimeout> | null = null;
  let starting = false;
  let startTimer: ReturnType<typeof setTimeout> | null = null;
  let nodding = false;
  let refused = false;
  let playSince = 0;
  let recap: { key: string; list: HTMLElement; paint(p: OYPub, canFix: boolean): void } | null = null;
  let dead = false;

  const guessing = (): boolean => !!last && last.viewer !== null && last.viewer === last.pub.guesser;
  const wantsNod = (): boolean => canNod && (nodPref ?? pass);

  // ---- answers ----
  function answer(a: Answer): void {
    const p = last?.pub;
    if (!p || p.phase !== 'play' || !guessing()) return;
    const now = performance.now();
    if (now - lastAnswer < ANSWER_GAP_MS || waitingFor === p.log.length) return;
    lastAnswer = now;
    waitingFor = p.log.length;
    if (waitTimer) clearTimeout(waitTimer);
    waitTimer = setTimeout(() => (waitingFor = -1), 1500); // the message got lost: allow another try
    ctx.act({ t: a, k: p.log.length });
  }

  async function start(btn: HTMLButtonElement): Promise<void> {
    if (starting) return;
    starting = true;
    btn.disabled = true;
    const turn = last?.pub.turn;
    nodding = false;
    refused = false;
    const nods = wantsNod();
    // Both have to be asked for inside the tap. Only the motion question is waited for, and not for ever.
    const allowed = nods ? Promise.race([NodSensor.allow(), new Promise<boolean>((r) => (startTimer = setTimeout(() => r(false), 20_000)))]) : Promise.resolve(false);
    if (coarse && (pass || nods)) void device.enter();
    const ok = await allowed;
    if (startTimer) clearTimeout(startTimer);
    if (dead || last?.pub.turn !== turn || last?.pub.phase !== 'ready' || !guessing()) return release();
    nodding = ok;
    refused = nods && !ok;
    if (nodding) nod.start((n) => answer(n === 'got' ? 'hit' : 'skip'));
    ctx.act({ t: 'start' });
    // Refused by the game (should not happen): do not leave the phone in full screen.
    startTimer = setTimeout(() => last?.pub.phase === 'ready' && release(), 4000);
  }

  /** Everything a turn switched on goes off: full screen, landscape, motion sensor. Safe to call at any time. */
  function release(): void {
    starting = false;
    if (startTimer) clearTimeout(startTimer);
    startTimer = null;
    nodding = false;
    nod.stop();
    device.exit();
  }

  // ---- clocks (all from the shared countdown, which also knows about rejoining half-way) ----
  function onTick(): void {
    const p = last?.pub;
    if (!p) return;
    const left = scr.countdown.left;
    if (p.phase === 'count') {
      const sec = Math.ceil(left / 1000);
      const first = left > 3000;
      const say = first ? (guessing() ? (pass || nodding ? 'Phone on your forehead!' : 'Get ready!') : 'Get ready!') : left <= 0 ? 'Go!' : String(Math.min(3, sec));
      if (guessing()) stage.say(say, !first);
      const big = scr.body.querySelector('.oyh-wait-digit');
      if (big && big.textContent !== say) big.textContent = say;
      if (say !== lastSay && !first && left > 0) play(sec >= 3 ? 'three' : sec === 2 ? 'two' : 'one', !guessing());
      lastSay = say;
    } else if (p.phase === 'play') {
      const sec = Math.ceil(left / 1000);
      const text = left <= 0 ? 'Time!' : String(sec);
      const low = sec <= LOW_SECS;
      if (guessing()) {
        stage.time(text, low);
        const since = performance.now() - playSince;
        stage.note(nodding && !nod.hasData && since > NO_SENSOR_MS && since < NO_SENSOR_MS + 6000 ? 'No motion sensor here: tap the sides' : '');
      } else {
        if (cardClock.textContent !== text) cardClock.textContent = text;
        card.classList.toggle('low', low);
      }
      if (sec !== lastSec && low && sec > 0) play('low', !guessing());
      lastSec = sec;
    }
  }

  function run(on: boolean): void {
    if (on && !ticker) ticker = setInterval(onTick, 100);
    if (!on && ticker) {
      clearInterval(ticker);
      ticker = null;
    }
  }

  // ---- phase changes ----
  function enter(p: OYPub, first: boolean): void {
    lastSay = '';
    lastSec = -1;
    waitingFor = -1;
    seen = first ? p.log.length : 0;
    const mine = guessing();
    if (p.phase === 'play') {
      playSince = performance.now();
      if (!first) play('go', !mine);
      if (mine && !first) buzz(80);
    }
    if (p.phase === 'recap' && !first) {
      play('end', !(mine || pass));
      buzz([120, 60, 120]);
    }
    if (p.phase === 'ready' && mine && !first) play('ready');
    const turnOn = mine && (p.phase === 'count' || p.phase === 'play');
    if (!turnOn) release();
    else starting = false;
  }

  function results(p: OYPub): void {
    if (p.phase !== 'play') return;
    for (let i = seen; i < p.log.length; i++) {
      const e = p.log[i]!;
      const got = e.r === 'got';
      play(got ? 'got' : 'pass', !guessing());
      if (guessing()) {
        buzz(got ? 70 : [40, 50, 40]);
        stage.react(got, e.c);
      } else {
        card.classList.remove('got', 'pass');
        void card.offsetWidth;
        card.classList.add(got ? 'got' : 'pass');
      }
    }
    seen = p.log.length;
  }

  // ---- screens ----
  const HEAD: Record<OYPub['phase'], string> = { ready: 'Get ready', count: 'Get ready', play: 'Clues!', recap: 'Recap', over: 'Game over' };
  const sign = (small: string, big: string, ...rest: Child[]): HTMLElement => h('div', { class: 'oyh-sign' }, small ? h('small', { text: small }) : null, h('b', { text: big }), ...rest);
  const line = (text: string): HTMLElement => h('p', { class: 'oyh-line', text });
  const step = (m: 'got' | 'pass', title: string, text: string): HTMLElement => h('li', { class: `oyh-how ${m}` }, mark(m), h('span', {}, h('b', { text: title }), h('small', { text })));

  function readyGuesser(p: OYPub): void {
    const deck = deckById(p.deck) ?? null;
    const nods = wantsNod();
    scr.setPrompt(
      sign(
        '',
        `Ready, ${name(p.guesser)}?`,
        h('p', {
          text: pass
            ? 'You guess. Hold the phone to your forehead, screen to your friends: only they may see the word.'
            : 'You guess. The word shows on every phone but yours. Listen to the clues, in the room or over voice chat.',
        }),
        deckTag(deck),
      ),
    );
    const how = h(
      'ul',
      { class: 'oyh-hows' },
      step('pass', 'Pass', nods ? 'Nod up, or tap the left side' : 'Tap the left side'),
      step('got', 'Got it', nods ? 'Nod down, or tap the right side' : 'Tap the right side'),
    );
    const again = () => ((screenKey = ''), render(p));
    const choice = canNod
      ? h(
          'div',
          { class: 'oyh-choice', attrs: { role: 'group', 'aria-label': 'How to answer' } },
          ...[true, false].map((on) =>
            h('button', { class: `seg${nods === on ? ' on' : ''}`, attrs: { type: 'button', 'aria-pressed': String(nods === on) }, on: { click: () => ((nodPref = on), again()) } }, h('span', { class: 'seg-main', text: on ? 'Nod or tap' : 'Tap only' })),
          ),
        )
      : coarse
        ? null
        : line('Keyboard: left arrow to pass, right arrow for got it.');
    const rest = [how, choice, nods && !pass ? line('To nod, hold the phone upright at your forehead first.') : null, coarse && pass ? line('The words are biggest with the phone on its side.') : null];
    // Online the clock is running, so the guide stays on the start page and in "?" there.
    if (pass && !guideSeen()) scr.setBody(guide(() => scr.setBody(...rest)));
    else scr.setBody(...rest);
    const btn = bigButton('Start', () => void start(btn), { variant: 'primary', sub: `${ctx.settings.secs} seconds` });
    btn.disabled = starting;
    scr.setFooter(btn);
  }

  function readyOthers(p: OYPub): void {
    const g = name(p.guesser);
    scr.setPrompt(sign('Next to guess', g, h('p', { text: `You will see the word here. ${g} will not.` }), deckTag(deckById(p.deck) ?? null)));
    scr.setBody(
      h('ul', { class: 'oyh-hows' }, h('li', { class: 'oyh-how' }, mark('got'), h('span', {}, h('b', { text: 'Do' }), h('small', { text: 'Describe it, act it out, make noises' }))), h('li', { class: 'oyh-how' }, mark('pass'), h('span', {}, h('b', { text: 'Do not' }), h('small', { text: 'Say any word that is on the card' })))),
      note(`Waiting for ${g} to press Start`),
    );
    scr.setFooter();
  }

  function playOthers(p: OYPub, priv: OYPriv | null): void {
    const g = name(p.guesser);
    if (screenKey !== `play:${p.turn}`) {
      screenKey = `play:${p.turn}`;
      scr.setPrompt(h('div', { class: 'oyh-brief' }, h('b', { text: `Help ${g} guess!` }), h('p', { text: `${g} cannot see this word. Do not say it.` }), tally));
      scr.setBody(card);
      scr.setFooter();
    }
    const got = p.log.filter((e) => e.r === 'got').length;
    tally.replaceChildren(mark('got'), h('span', { text: `${got} got` }), mark('pass'), h('span', { text: `${p.log.length - got} passed` }));
    if (priv) {
      const d = cardDeck(priv.card);
      if (card.dataset.card !== String(priv.card)) {
        card.dataset.card = String(priv.card);
        dress(card, d);
        cardTag.replaceChildren(deckTag(d));
      }
      word.set(cardText(priv.card));
    } else word.set('');
  }

  function buildRecap(key: string): NonNullable<typeof recap> {
    const list = h('ol', { class: 'oyh-recap' });
    let rows: { el: HTMLElement; icon: HTMLElement; state: HTMLElement; r: Result | null }[] = [];
    let fixable: boolean | null = null;
    const paint = (q: OYPub, canFix: boolean): void => {
      if (fixable !== canFix) {
        fixable = canFix;
        rows = q.log.map((e: LogEntry, i) => {
          const icon = h('span', { class: 'oyh-recap-mark' });
          const state = h('span', { class: 'oyh-recap-state' });
          const inner = [icon, h('b', { text: cardText(e.c) }), state];
          const el = canFix
            ? h('button', { class: 'oyh-recap-row', attrs: { type: 'button' }, on: { click: () => fix(i) } }, ...inner)
            : h('div', { class: 'oyh-recap-row' }, ...inner);
          return { el, icon, state, r: null };
        });
        list.replaceChildren(...rows.map((r) => h('li', {}, r.el)));
      }
      q.log.forEach((e, i) => {
        const row = rows[i];
        if (!row || row.r === e.r) return;
        row.r = e.r;
        row.icon.replaceChildren(mark(e.r));
        row.state.textContent = RESULT_TEXT[e.r];
        row.el.className = `oyh-recap-row ${e.r}`;
        if (canFix) row.el.setAttribute('aria-label', `${cardText(e.c)}: ${RESULT_TEXT[e.r]}. Change to ${e.r === 'got' ? 'passed' : 'got it'}`);
      });
    };
    return { key, list, paint };
  }

  function fix(i: number): void {
    const p = last?.pub;
    const e = p?.log[i];
    if (!p || !e || p.phase !== 'recap') return;
    play('swap');
    ctx.act({ t: 'fix', i, ok: e.r !== 'got' }, p.guesser);
  }

  function renderRecap(p: OYPub, canAct: boolean): void {
    const shared = pass && me() === null;
    const canFix = (shared || guessing()) && !p.gone[p.guesser] && p.log.length > 0;
    const g = name(p.guesser);
    const key = `recap:${p.turn}`;
    if (recap?.key !== key) recap = buildRecap(key);
    recap.paint(p, canFix);
    const got = p.log.filter((e) => e.r === 'got').length;
    const sig = `${key}:${got}:${canFix}:${canAct}:${p.next}:${p.gone.join()}`;
    if (sig === screenKey) return;
    const fresh = !screenKey.startsWith(`${key}:`) || !!p.gone[p.guesser];
    screenKey = sig;
    scr.setPrompt(
      sign(
        guessing() ? 'Your turn is over' : `${g}'s turn is over`,
        plural(got, 'point'),
        h('p', { text: p.next === null ? 'That was the last turn.' : `Next to guess: ${p.next === me() ? 'you' : name(p.next)}` }),
      ),
    );
    if (fresh || !recap.list.isConnected)
      scr.setBody(
        p.log.length ? (canFix ? h('p', { class: 'oyh-line strong', text: shared ? `Something wrong, ${g}? Tap a word to change it.` : 'Something wrong? Tap a word to change it.' }) : line(p.gone[p.guesser] ? `${g} has left the match.` : `${g} can still correct this list.`)) : note('No cards this turn.'),
        p.log.length ? recap.list : null,
      );
    const label = p.next === null ? 'See the results' : pass ? `Hand over to ${name(p.next)}` : 'Next turn';
    const actor = shared ? firstLive(p) : undefined;
    scr.setFooter(canAct || shared ? bigButton(label, () => ctx.act({ t: 'next' }, actor), { variant: 'primary' }) : null);
  }

  function render(p: OYPub): void {
    const mine = guessing();
    scr.setHeader(`Turn ${p.turn} of ${p.turns}`, HEAD[p.phase]);
    scr.countdown.sync(p.timer ? p.timer.n : null, p.timer?.limitMs ?? 0);
    if (p.phase === 'play' && !mine) return playOthers(p, last!.priv);
    if (p.phase === 'recap') return renderRecap(p, last!.canAct);
    const key = `${p.phase}:${p.turn}:${mine}`;
    if (key === screenKey) return;
    screenKey = key;
    switch (p.phase) {
      case 'ready':
        return mine ? readyGuesser(p) : readyOthers(p);
      case 'count':
      case 'play':
        scr.setPrompt(mine ? null : sign('Get your clues ready', name(p.guesser)));
        scr.setBody(mine ? null : h('div', { class: 'oyh-wait' }, h('b', { class: 'oyh-wait-digit', text: 'Get ready!' }), h('p', { text: 'The word shows up here in a moment.' })));
        return scr.setFooter();
      case 'over':
        scr.setPrompt(sign('', 'That was the final whistle!', h('p', { text: p.scores.some((v) => v > 0) ? 'Here come the medals.' : 'Nobody scored this time.' }), coach()));
        scr.setBody();
        return scr.setFooter();
    }
  }

  function renderStage(p: OYPub): void {
    if (!guessing() || (p.phase !== 'count' && p.phase !== 'play')) return stage.hide();
    if (p.phase === 'count') stage.showCount(p.deck, refused ? 'Motion is not allowed, so tap the sides' : nodding ? 'Nod down: got it. Nod up: pass.' : 'Right side: got it. Left side: pass.');
    else stage.showPlay(p.deck, last!.priv?.card ?? null, p.log.filter((e) => e.r === 'got').length);
  }

  return {
    update(view, viewer, canAct) {
      const p = view.pub;
      last = { pub: p, priv: view.priv, viewer, canAct };
      // The clock first: everything below reads it.
      scr.countdown.sync(p.timer ? p.timer.n : null, p.timer?.limitMs ?? 0);
      const key = `${p.turn}:${p.phase}:${p.guesser}`;
      if (key !== turnKey) {
        const first = turnKey === '';
        turnKey = key;
        enter(p, first);
      }
      render(p);
      renderStage(p);
      results(p);
      run(p.phase === 'count' || p.phase === 'play');
      onTick();
    },
    destroy() {
      dead = true;
      run(false);
      if (waitTimer) clearTimeout(waitTimer);
      release();
      stage.destroy();
      word.destroy();
      scr.destroy();
    },
  };
}

const firstLive = (p: OYPub): Seat => (!p.gone[p.guesser] ? p.guesser : Math.max(0, p.gone.findIndex((g) => !g)));
