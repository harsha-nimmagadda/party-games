/**
 * Big Fat Fib UI, the Museum of Doubtful Facts: a cabinet of curiosities where half the labels are lies. The fact hangs on
 * a brass plaque; labels stand under glass until the curator stamps them. All big pieces are built once and updated, so
 * typing, focus and a running reveal survive updates. viewer === null is somebody who only watches.
 */
import { bigButton, PartyScreen } from '../../party/kit';
import { h } from '../../ui/dom';
import type { GameUI, Seat, UICtx } from '../types';
import { nameList } from '../_reveal/reveal';
import { face, Plaque } from './art';
import { Board } from './board';
import { Desk } from './desk';
import { points, times, TRUTH_PTS, type BFAction, type BFPriv, type BFPub, type BFSettings, type BFView } from './engine';
import { Exhibit } from './exhibit';
import { Gallery } from './gallery';
import { play } from './sounds';
import { Show } from './show';

export function createUI(ctx: UICtx<BFAction, BFSettings>): GameUI<BFPub, BFPriv> {
  const scr = new PartyScreen(ctx.mount, { className: 'bf' });
  const players = ctx.players;
  const name = (s: Seat) => players[s]?.name ?? '?';
  let last: { view: BFView; viewer: Seat | null } | null = null;
  const again = () => last && render(last.view, last.viewer);

  const plaque = new Plaque();
  scr.setPrompt(plaque.el);
  let bodyKey = '';
  const setBody = (key: string, ...nodes: (HTMLElement | null)[]): void => {
    if (key === bodyKey) return;
    bodyKey = key;
    scr.setBody(...nodes);
    scr.body.scrollTop = 0;
  };
  let footKey = '';
  const setFooter = (key: string, make: () => HTMLElement | null): void => {
    if (key === footKey) return;
    footKey = key;
    scr.setFooter(make());
  };

  const waitText = h('p', { class: 'bf-wait', attrs: { 'aria-live': 'polite' } });
  const lineup = h('div', { class: 'bf-lineup' });
  /** Who the room is waiting for, by name. */
  function waiting(done: boolean[], gone: boolean[], what: string): void {
    const seats = players.map((p) => p.seat).filter((s) => !gone[s]);
    const open = seats.filter((s) => !done[s]);
    waitText.textContent = open.length === 0 ? 'Everybody is ready.' : open.length <= 3 ? `Waiting for ${nameList(open.map(name))}.` : `${seats.length - open.length} of ${seats.length} ${what}.`;
    lineup.classList.toggle('crowd', seats.length > 6);
    lineup.replaceChildren(...seats.map((s) => h('span', { class: `bf-seat${done[s] ? ' done' : ''}` }, face(name(s), s), h('span', { class: 'bf-seat-name', text: name(s) }), h('b', { text: done[s] ? '✓' : '…', attrs: { role: 'img', 'aria-label': done[s] ? 'ready' : 'not yet' } }))));
  }

  // ---- writing ----
  const mine = new Exhibit(30);
  const preview = h('div', { class: 'bf-preview' }, mine.el);
  const desk = new Desk(scr.el, {
    send: (text) => (play('send'), ctx.act({ t: 'lie', text })),
    borrow: () => (play('send'), ctx.act({ t: 'auto' })),
    type: (text) => mine.write(text ? text.toUpperCase() : 'Your label', text ? 'paper' : 'empty'),
    refuse: () => play('refuse'),
  });

  // ---- picking ----
  let sel = -1;
  let selRound = '';
  const gallery = new Gallery((i) => {
    sel = i;
    play('tap');
    again();
  });
  const lock = () => {
    if (sel < 0) return;
    play('send');
    ctx.act({ t: 'pick', a: sel });
  };

  // ---- reveal, scores ----
  const show = new Show(players);
  const board = new Board(players, (a) => (play('tap'), ctx.act({ t: 'like', a })));
  const winner = new Exhibit(40);
  const final = h('p', { class: 'bf-wait' });

  // ---- time ----
  let timeUp: ReturnType<typeof setTimeout> | null = null;
  let nextTimer: ReturnType<typeof setTimeout> | null = null;
  const noTimeUp = () => {
    if (timeUp) clearTimeout(timeUp);
    timeUp = null;
  };
  scr.countdown.onLow = (left) => {
    const phase = last?.view.pub.phase;
    if (phase !== 'write' && phase !== 'pick') return;
    play('tick');
    if (left > 1) return;
    noTimeUp();
    // What is typed or chosen by now counts.
    timeUp = setTimeout(() => (last?.view.pub.phase === 'write' ? desk.timeUp() : last?.view.priv?.pick === -1 && lock()), Math.max(0, scr.countdown.left - 40));
  };

  let phaseKey = '';
  /** The round whose true answer hangs on the plaque already. */
  let shownTruth = '';
  /** A rematch starts again at round 1 with the same screen. */
  let match = 0;

  function render(view: BFView, viewer: Seat | null): void {
    const { pub, priv } = view;
    const me = viewer !== null && viewer < pub.n && !pub.gone[viewer] ? viewer : null;
    const rd = `${match}.${pub.round}`;
    const key = `${rd}:${pub.phase}`;
    const fresh = key !== phaseKey;
    phaseKey = key;
    scr.el.dataset.phase = pub.phase;
    scr.el.classList.toggle('crowd', (pub.phase === 'pick' || pub.phase === 'reveal') && pub.answers.length > 8);
    scr.countdown.sync(pub.timer ? pub.timer.n : null, pub.timer?.limitMs ?? 0);
    const x = times(pub.round, pub.rounds);
    scr.setHeader(`Round ${pub.round} of ${pub.rounds}${x === 2 && pub.phase !== 'over' ? ' · double points' : ''}`);
    if (fresh) noTimeUp();
    if (pub.phase !== 'write') desk.close();
    if (pub.phase !== 'reveal') show.stop();

    switch (pub.phase) {
      case 'write': {
        if (fresh) {
          play('round');
          mine.set('Your label', '', 'empty');
        }
        setFooter('-', () => null);
        if (me !== null && priv !== null && priv.lie === null) {
          plaque.set('Strange but true', pub.prompt, x === 2 ? 'The last round: all points count double.' : 'Fill the blank with a fib that sounds true.');
          setBody(`write:${rd}`, desk.el, preview);
          desk.open(`${rd}:${pub.prompt}`, priv.warn, 'for half the points');
          return;
        }
        desk.close();
        plaque.set('Strange but true', pub.prompt);
        waiting(pub.written, pub.gone, 'fibs are in');
        if (priv?.lie) {
          mine.write(priv.lie.toUpperCase());
          setBody(`written:${rd}`, h('p', { class: 'bf-head', text: priv.half ? 'Your borrowed fib' : 'Your fib is under glass' }), preview, waitText, lineup);
        } else {
          mine.write('Coming soon', 'empty');
          setBody('watch', h('p', { class: 'bf-head', text: 'The fibs are being written' }), preview, waitText, lineup);
        }
        return;
      }

      case 'pick': {
        if (fresh) play('doors');
        if (selRound !== rd) {
          selRound = rd;
          sel = -1;
        }
        const own = priv?.mine ?? -1;
        const locked = priv !== null && priv.pick >= 0;
        const open = me !== null && priv !== null && !locked;
        plaque.set('Which label is true?', pub.prompt, x === 2 ? `The truth is worth ${TRUTH_PTS * x} points now.` : '');
        gallery.update(rd, pub.answers, { mine: own, picked: locked ? priv.pick : sel, open });
        setBody(`pick:${rd}`, gallery.el);
        waiting(pub.picked, pub.gone, 'have picked');
        setFooter(`pick:${open ? sel : 'wait'}`, () => (open ? bigButton(sel < 0 ? 'Tap the label you believe' : `I believe label ${String.fromCharCode(65 + sel)}`, lock, { variant: 'primary', disabled: sel < 0 }) : waitText));
        return;
      }

      case 'reveal': {
        setFooter('-', () => null);
        if (pub.step.size === 0) {
          // All labels once more; everybody has picked, the curator is on the way.
          if (fresh) play('doors');
          plaque.set('The curator is coming', pub.prompt, `One of these ${pub.answers.length} labels is true.`);
          gallery.update(rd, pub.answers, { mine: priv?.mine ?? -1, picked: priv?.pick ?? -1, open: false });
          setBody(`pick:${rd}`, gallery.el);
          return;
        }
        const done = shownTruth === rd;
        plaque.set(done ? 'The true fact' : 'The reveal', pub.prompt, '', done ? pub.truth : null);
        show.onTruth = () => {
          shownTruth = rd;
          plaque.set('The true fact', pub.prompt, '', pub.truth);
        };
        setBody(`show:${rd}`, show.el);
        show.update(rd, pub, me);
        return;
      }

      case 'result': {
        shownTruth = rd;
        plaque.set('The true fact', pub.prompt, '', pub.truth);
        board.update(rd, pub, me);
        setBody(`board:${rd}`, board.el);
        setFooter(`next:${rd}:${me === null}`, () => {
          if (me === null) return null;
          const b = bigButton(pub.round >= pub.rounds ? 'To the awards' : pub.round === pub.rounds - 1 ? 'Last round' : 'Next fact', () => {
            b.disabled = true;
            b.firstElementChild!.textContent = 'Ready ✓';
            ctx.act({ t: 'next' });
          }, { variant: 'primary', disabled: true });
          if (nextTimer) clearTimeout(nextTimer);
          nextTimer = setTimeout(() => (b.disabled = false), 900);
          return b;
        });
        return;
      }

      case 'over': {
        setFooter('-', () => null);
        const e = pub.ended!;
        const top = e.winners.length ? pub.scores[e.winners[0]!]! : 0;
        scr.setHeader('Closing time');
        plaque.set(e.few ? 'Everybody else has left' : 'The Museum of Doubtful Facts', e.few ? 'The museum closed early' : 'Thank you for your visit', '');
        if (fresh) {
          play('close');
          winner.set(e.winners.length ? nameList(e.winners.map(name)).toUpperCase() : e.rounds ? (e.few ? 'NO WINNER' : 'NOBODY') : 'SEE YOU SOON', e.winners.length ? 'First prize' : e.rounds ? 'No prize' : 'Closed');
          final.textContent = e.winners.length ? `${points(top)}${e.winners.length > 1 ? ' each' : ''}` : e.few && e.rounds ? 'Everybody else left before the end.' : e.rounds ? 'No points, no prize.' : 'No round was finished.';
          setBody('over', h('div', { class: 'bf-preview big' }, winner.el), final);
          winner.pop(e.winners.slice(0, 6).map((s) => face(name(s), s)));
          winner.lift();
          match++;
          phaseKey = `${match}.${pub.round}:over`;
        }
      }
    }
  }
  return {
    update(view, viewer) {
      last = { view, viewer };
      render(view, viewer);
    },
    destroy() {
      noTimeUp();
      if (nextTimer) clearTimeout(nextTimer);
      desk.destroy();
      mine.destroy();
      winner.destroy();
      gallery.destroy();
      show.destroy();
      scr.destroy();
    },
  };
}
