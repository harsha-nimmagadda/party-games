/**
 * Punchline Duel UI, "Open Mic": a small brick-walled comedy club. The first 10 seats write, everybody votes. All big
 * pieces (writing desk, stage, lists) are built once and updated, so typing, focus and running reveals survive updates.
 * viewer === null is somebody who only watches.
 */
import { bigButton, burstConfetti, PartyScreen } from '../../party/kit';
import { h } from '../../ui/dom';
import type { GameUI, Seat, UICtx } from '../types';
import { longestWord, nameList, plural } from '../_reveal/reveal';
import { face, mic, points } from './art';
import { draft } from './draft';
import { DuelStage, nextAfter } from './duel';
import { AUDIENCE_MAX, FINAL_VOTE_PTS, finalPlayMs, maxPicks, SOLO_PLAY_MS, type PDAction, type PDPriv, type PDPub, type PDSettings, type PDView } from './engine';
import { audienceLine, Countdown10, PickList, standings } from './finale';
import { PROMPTS } from './prompts';
import { hush, play } from './sounds';
import { Writer } from './writer';

/** The prompt in neon, with one line above and one below. */
function sign(label: string, main: string, sub = ''): HTMLElement {
  const b = h('p', { class: 'pd-sign-main', text: main });
  b.style.setProperty('--long', String(longestWord(main)));
  return h('div', { class: `pd-sign${main.length > 44 ? ' long' : ''}` }, h('small', { class: 'pd-sign-label', text: label }), b, sub ? h('small', { class: 'pd-sign-sub', text: sub }) : null);
}

export function createUI(ctx: UICtx<PDAction, PDSettings>): GameUI<PDPub, PDPriv> {
  const scr = new PartyScreen(ctx.mount, { className: 'pd' });
  const players = ctx.players;
  const name = (s: Seat) => players[s]?.name ?? '?';
  let last: { view: PDView; viewer: Seat | null } | null = null;
  const again = () => last && render(last.view, last.viewer);

  let signKey = '';
  const setSign = (label: string, main: string, sub = '') => {
    const k = JSON.stringify([label, main, sub]);
    if (k === signKey) return;
    signKey = k;
    scr.setPrompt(sign(label, main, sub));
  };
  let bodyKey = '';
  /** Swaps the body only when it is another one. */
  const setBody = (key: string, ...nodes: (HTMLElement | null)[]): boolean => {
    if (key === bodyKey) return false;
    bodyKey = key;
    scr.setBody(...nodes);
    scr.body.scrollTop = 0;
    return true;
  };

  // ---- writing ----
  const writer = new Writer(scr.el, (p, text) => {
    play('send');
    const round = last?.view.pub.round;
    ctx.act(round === 3 ? { t: 'fanswer', text } : { t: 'answer', p, text });
  });
  const steps = h('div', { class: 'pd-steps' });
  const lineup = h('div', { class: 'pd-lineup' });
  const waitText = h('p', { class: 'pd-wait', attrs: { 'aria-live': 'polite' } });
  const empty = h('div', { class: 'pd-empty', attrs: { 'aria-hidden': 'true' } }, h('i', { class: 'pd-cone' }), mic());
  let timeUp: ReturnType<typeof setTimeout> | null = null;
  scr.countdown.onLow = (left) => {
    const phase = last?.view.pub.phase;
    if (phase === 'write' || phase === 'vote') play('tick');
    if (phase !== 'write' || left > 1) return;
    if (timeUp) clearTimeout(timeUp);
    timeUp = setTimeout(() => writer.timeUp(), Math.max(0, scr.countdown.left - 60));
  };

  /** Who the room is waiting for, by name. */
  function waiting(seats: Seat[], done: boolean[], verb: string): void {
    const open = seats.filter((s) => !done[s]);
    waitText.textContent = open.length === 0 ? 'Everybody is ready.' : open.length <= 3 ? `Waiting for ${nameList(open.map(name))}.` : `${seats.length - open.length} of ${seats.length} ${verb}.`;
    const few = seats.length <= 16;
    lineup.hidden = !few;
    if (few) lineup.replaceChildren(...seats.map((s) => h('span', { class: `pd-seat${done[s] ? ' done' : ''}` }, face(name(s), s), h('span', { class: 'pd-seat-name', text: name(s) }), h('span', { class: 'pd-seat-mark', text: done[s] ? '✓' : '…', attrs: { role: 'img', 'aria-label': done[s] ? 'ready' : 'not yet' } }))));
  }

  // ---- stage ----
  /** My vote, from the tap until the host confirms it. */
  let sent = { key: '', side: -1 };
  const stage = new DuelStage(players, (side) => {
    const pub = last?.view.pub;
    if (!pub || pub.prompt === null) return;
    play('tap');
    sent = { key: `${pub.round}:${pub.prompt}`, side };
    ctx.act({ t: 'vote', p: pub.prompt, side });
    again();
  });
  const list = new PickList();
  list.onChange = again;
  const chart = new Countdown10(players);

  // ---- next ----
  const nextBtn = bigButton('Next', () => {
    nextPressed = true;
    nextBtn.disabled = true;
    nextLabel('Ready ✓');
    ctx.act({ t: 'next' });
  }, { variant: 'primary' });
  const nextLabel = (t: string) => (nextBtn.firstElementChild!.textContent = t);
  let nextPressed = false;
  let nextKey = '';
  let nextTimer: ReturnType<typeof setTimeout> | null = null;
  /** "Next" stays closed until the show has really been seen. */
  function next(key: string, me: Seat | null, label: string, afterMs: number): void {
    if (nextKey === key) return;
    nextKey = key;
    nextPressed = false;
    if (nextTimer) clearTimeout(nextTimer);
    nextBtn.disabled = true;
    nextLabel(label);
    nextTimer = setTimeout(() => !nextPressed && (nextBtn.disabled = false), afterMs);
    scr.setFooter(me === null ? null : nextBtn);
  }
  const noFooter = () => {
    if (nextKey === '-') return;
    nextKey = '-';
    scr.setFooter();
  };

  let phaseKey = '';

  function render(view: PDView, viewer: Seat | null): void {
    const { pub, priv } = view;
    const me = viewer !== null && viewer < pub.n && !pub.gone[viewer] ? viewer : null;
    const writes = me !== null && me < pub.c;
    const key = `${pub.round}:${pub.phase}:${pub.timer?.n ?? 0}`;
    const fresh = key !== phaseKey;
    phaseKey = key;
    scr.el.dataset.phase = pub.phase;
    scr.countdown.sync(pub.timer ? pub.timer.n : null, pub.timer?.limitMs ?? 0);
    const round = pub.round === 3 ? 'The final' : pub.round === 2 ? 'Round 2' : 'Round 1 of 2';
    const double = pub.round === 2 ? 'double points' : '';
    if (pub.phase !== 'write') {
      if (timeUp) clearTimeout(timeUp);
      timeUp = null;
      writer.close();
    }

    switch (pub.phase) {
      case 'write': {
        scr.setHeader([round, double].filter(Boolean).join(' · '));
        if (fresh) play('round');
        noFooter();
        const writers = players.map((p) => p.seat).filter((s) => s < pub.c && !pub.gone[s]);
        const w = priv?.k === 'w' && priv.r === pub.round ? priv.w : null;
        const todo = pub.round === 3 ? (writes && !pub.done[me!] ? pub.prompt : null) : (w?.find((e) => e.x === 0)?.p ?? null);
        if (writes && todo !== null) {
          const total = pub.round === 3 ? 1 : w!.length;
          const at = pub.round === 3 ? 0 : w!.findIndex((e) => e.p === todo);
          setSign(pub.round === 3 ? 'One prompt for everybody' : `Your prompt ${at + 1} of ${total}`, PROMPTS[todo] ?? '');
          steps.replaceChildren(...Array.from({ length: total }, (_, i) => h('i', { class: i < at ? 'done' : i === at ? 'now' : '' })));
          steps.hidden = total < 2;
          setBody('write', steps, writer.el, waitText, empty);
          const others = writers.filter((s) => s !== me && !pub.done[s]);
          waitText.textContent = others.length === 0 && writers.length > 1 ? 'Everybody else is ready. No rush!' : pub.round === 3 ? 'The room will pick its favorites.' : 'Somebody else has this prompt too.';
          writer.open(todo);
          return;
        }
        writer.close();
        waiting(writers, pub.done, 'writers are ready');
        if (writes && !w && pub.round < 3) setSign(round, 'One moment…');
        else if (writes) setSign(pub.round === 3 ? 'The final prompt' : round, pub.round === 3 && pub.prompt !== null ? PROMPTS[pub.prompt]! : 'Your lines are in the hat', pub.round === 3 ? 'Your answer is in the hat.' : 'The show starts when everybody is ready.');
        else if (pub.round === 3 && pub.prompt !== null) setSign('The final prompt', PROMPTS[pub.prompt]!, me === null ? 'The writers are at it.' : 'The writers are at it. You will pick the best ones.');
        else setSign(me === null ? 'You are watching' : 'You are the audience', 'The writers are at it', me === null ? 'The show starts soon.' : 'You do not write, but you vote in every duel.');
        setBody('wait', waitText, lineup, empty);
        return;
      }

      case 'vote': {
        if (pub.round < 3) {
          scr.setHeader(`Round ${pub.round} · Duel ${pub.duel + 1} of ${pub.duels}`);
          noFooter();
          setSign(double ? 'For double points' : 'The prompt', PROMPTS[pub.prompt ?? 0] ?? '');
          setBody('stage', stage.el);
          stage.vote(pub, priv, me, sent.key === `${pub.round}:${pub.prompt}` ? sent.side : -1);
          return;
        }
        scr.setHeader('The final · Vote');
        if (fresh) play('lights');
        const mine = priv?.k === 'f' ? priv : null;
        const answers = pub.answers ?? [];
        const max = maxPicks(answers.length);
        const locked = (me !== null && pub.done[me]) || (mine !== null && mine.picks.length > 0) ? (mine?.picks.length ? mine.picks : list.picks) : null;
        setSign(max === 1 ? 'Pick your favorite' : `Pick up to ${max} favorites`, PROMPTS[pub.prompt ?? 0] ?? '');
        list.update(answers, mine?.own ?? -1, locked, me !== null && mine !== null);
        const voters = players.map((p) => p.seat).filter((s) => !pub.gone[s]);
        if (locked || me === null) waiting(voters, pub.done, 'have picked');
        else waitText.textContent = me >= pub.c ? 'Every pick of the audience counts too.' : 'Every pick is worth 300 points.';
        setBody(`picks:${locked || me === null ? 1 : 0}`, list.el, waitText, locked || me === null ? lineup : null);
        const n = list.picks.length;
        const fk = `pick:${me === null || locked ? 'off' : n}`;
        if (fk !== nextKey) {
          nextKey = fk;
          scr.setFooter(
            me === null || locked
              ? null
              : bigButton(n ? `Send ${plural(n, 'pick')}` : max === 1 ? 'Tap your favorite' : 'Tap your favorites', () => (play('send'), ctx.act({ t: 'fvote', picks: list.picks })), { variant: 'primary', disabled: n === 0 }),
          );
        }
        return;
      }

      case 'reveal': {
        if (pub.round < 3) {
          scr.setHeader(`Round ${pub.round} · Duel ${pub.duel + 1} of ${pub.duels}`);
          const r = pub.res;
          if (!r) return;
          setSign(double ? 'For double points' : 'The prompt', PROMPTS[pub.prompt ?? 0] ?? '');
          setBody('stage', stage.el);
          next(key, me, 'Next', nextAfter(r, SOLO_PLAY_MS));
          stage.reveal(pub, me);
          return;
        }
        if (!pub.fres) return;
        scr.setHeader('The final · The votes');
        const f = pub.fres;
        const none = f.cv.every((v, i) => v + f.av[i]! === 0);
        const crowd = f.pts.some((v, i) => v !== (f.cv[i]! + f.av[i]!) * FINAL_VOTE_PTS);
        setSign('And the room says…', PROMPTS[pub.prompt ?? 0] ?? '', none ? `No votes, so every answer gets ${FINAL_VOTE_PTS} points.` : crowd ? `The audience counts as ${AUDIENCE_MAX} voters together.` : '');
        setBody('chart', chart.el);
        next(key, me, 'To the results', finalPlayMs(pub.fres.author.length) + 250);
        chart.play(pub, me);
        return;
      }

      case 'board': {
        scr.setHeader(`After round ${pub.round}`);
        if (fresh) play('round');
        setSign(pub.duels === 0 ? 'Nobody wrote a line this time' : 'The scores so far', pub.round === 1 ? 'Next: round 2' : 'Next: the final', pub.round === 1 ? 'Two new prompts for everybody, and every duel is worth double.' : 'One prompt for everybody. Then the room picks its favorites.');
        setBody(key, standings(players, pub.scores, pub.c, pub.gone, me), audienceLine(players, pub.c, 'Voting along:'));
        next(key, me, pub.round === 1 ? 'Start round 2' : 'Start the final', 1_700);
        return;
      }

      case 'over': {
        scr.setHeader('That was the show');
        const e = pub.ended!;
        const top = e.winners.length ? pub.scores[e.winners[0]!]! : 0;
        setSign(e.few ? 'Too few players left' : 'Top of the bill', e.winners.length ? nameList(e.winners.map(name)) : 'A very quiet night', e.winners.length ? `${points(top)} points` : 'Nobody scored.');
        setBody('over', standings(players, pub.scores, pub.c, e.left, me));
        noFooter();
        if (fresh) {
          draft.clear();
          play('neon');
          if (viewer !== null && e.winners.includes(viewer)) burstConfetti();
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
      if (timeUp) clearTimeout(timeUp);
      if (nextTimer) clearTimeout(nextTimer);
      stage.destroy();
      chart.destroy();
      writer.destroy();
      hush();
      scr.destroy();
    },
  };
}
