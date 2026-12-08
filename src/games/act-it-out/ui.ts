/**
 * Act It Out UI (party kit). Everyone sees the timer, the category hint and the scores; only the actor ever sees
 * the prompt (privateView). Pass & play: the curtain hands the phone to the actor for the ready + play phases
 * (passTo), then the recap is the shared screen (viewer null).
 */
import { avatar, bigButton, burstConfetti, buttonRow, injectStyle, note, PartyScreen, playerOptions, promptCard, revealList, scoreboard, SecretCard, teamBadge, teamColor, teamName, VoteGrid, type RevealRow } from '../../party/kit';
import type { GameUI, PlayerInfo, Seat, UICtx } from '../types';
import { h } from '../../ui/dom';
import type { AAction, APriv, APub, ASettings, AView } from './engine';
import { CAT_NAMES, GESTURES } from './cards';

const CSS = `
.aio .aio-word { font-size: clamp(2rem, 10vw, 3.4rem); animation: aio-pop .28s ease-out; }
@keyframes aio-pop { from { transform: scale(.8); opacity: 0; } to { transform: scale(1); opacity: 1; } }
.aio .aio-actor { display: flex; align-items: center; justify-content: center; gap: 10px; flex-wrap: wrap; }
.aio .aio-chips { display: flex; gap: 8px; justify-content: center; flex-wrap: wrap; }
.aio .aio-chip { padding: 4px 12px; border-radius: 999px; background: var(--panel); border: 1px solid var(--border-soft); font-weight: 800; font-size: .9rem; }
.aio .aio-cheat { background: var(--panel); border: 1px solid var(--border-soft); border-radius: 14px; padding: 8px 12px; }
.aio .aio-cheat summary { cursor: pointer; font-weight: 800; min-height: 32px; display: flex; align-items: center; }
.aio .aio-cheat ul { list-style: none; margin: 6px 0 2px; padding: 0; display: grid; gap: 6px; }
.aio .aio-cheat li { display: flex; gap: 8px; justify-content: space-between; font-size: .88rem; }
.aio .aio-cheat li b { color: var(--accent); text-align: left; }
.aio .aio-cheat li span { color: var(--dim); text-align: right; }
.aio .aio-recap-dot { font-weight: 900; margin-right: 6px; }
.aio .aio-teamscores { display: flex; gap: 8px; justify-content: center; flex-wrap: wrap; }
.aio .aio-teamscore { min-width: 70px; text-align: center; padding: 6px 12px; border-radius: 12px; border: 2px solid var(--team); background: var(--panel); font-weight: 900; }
.aio .aio-teamscore.me { background: var(--team); color: #1b1035; }
.aio .aio-teamscore small { display: block; font-size: .7rem; text-transform: uppercase; letter-spacing: .08em; opacity: .85; }
.aio .aio-teamscore em { font-style: normal; font-size: 1.5rem; }
.aio .aio-last { text-align: center; font-weight: 800; animation: aio-pop .3s ease-out; }
.aio .aio-last.got { color: var(--good); }
.aio .aio-last.skip { color: var(--dim); }
@media (prefers-reduced-motion: reduce) { .aio .aio-word, .aio .aio-last { animation: none; } }
`;

export function createUI(ctx: UICtx<AAction, ASettings>): GameUI<APub, APriv> {
  injectStyle('act-it-out', CSS);
  const scr = new PartyScreen(ctx.mount, { className: 'aio' });
  scr.countdown.onLow = () => ctx.sound('tick');
  const players = ctx.players;
  const name = (s: Seat) => players[s]?.name ?? '?';
  const secret = new SecretCard('Tap to peek at your prompt');
  const cheat = h(
    'details',
    { class: 'aio-cheat' },
    h('summary', { text: 'Gesture cheat-sheet' }),
    h('ul', {}, ...GESTURES.map((g) => h('li', {}, h('b', { text: g.sign }), h('span', { text: g.means })))),
  );
  let picking = false;
  let last: { view: AView; viewer: Seat | null; canAct: boolean } | null = null;
  let key = '';
  let lastCards = 0;
  let lastPhase = '';
  let lastTurn = -1;

  const act = (a: AAction, seat?: Seat) => {
    picking = false;
    ctx.act(a, seat);
  };
  const rerender = () => last && render(last.view, last.viewer, last.canAct);
  const shared = (viewer: Seat | null) => ctx.mode === 'pass' && viewer === null;
  const firstLive = (p: APub): Seat => Math.max(0, p.gone.findIndex((g) => !g));

  const hint = (pub: APub): string => {
    const c = pub.card;
    if (!c || c.cat < 0) return 'Hints are off';
    return `${CAT_NAMES[c.cat]} · ${c.words} ${c.words === 1 ? 'word' : 'words'}`;
  };

  /** Team score chips (teams) or nothing. */
  function teamStrip(pub: APub, mine: number): HTMLElement | null {
    if (pub.mode !== 'teams') return null;
    return h(
      'div',
      { class: 'aio-teamscores' },
      ...pub.teamScores.map((sc, t) => {
        const el = h('div', { class: `aio-teamscore${t === mine ? ' me' : ''}` }, h('small', { text: teamName(t) }), h('em', { text: String(sc) }));
        el.style.setProperty('--team', teamColor(t));
        return el;
      }),
    );
  }

  function teamBoard(pub: APub): HTMLElement {
    const fake: PlayerInfo[] = pub.teamScores.map((_, t) => ({ seat: t, name: `${teamName(t)} team`, kind: 'human' }));
    return scoreboard(fake, pub.teamScores, { delta: pub.teamDelta, teams: pub.teamScores.map((_, t) => t) });
  }

  function actorLine(pub: APub): HTMLElement {
    return h('span', { class: 'aio-actor' }, avatar(name(pub.actor), pub.actor, 'md'), name(pub.actor), pub.mode === 'teams' ? teamBadge(pub.team) : null);
  }

  const goalNote = (pub: APub) => (pub.target > 0 ? `First to ${pub.target} wins` : `${pub.total - pub.turn - 1} turn${pub.total - pub.turn - 1 === 1 ? '' : 's'} left after this`);

  function render(view: AView, viewer: Seat | null, canAct: boolean): void {
    const { pub, priv } = view;
    const sh = shared(viewer);
    const tkey = `${pub.turn}:${pub.phase}`;
    if (tkey !== key) {
      key = tkey;
      picking = false;
      secret.toggle(pub.phase === 'ready');
    }
    if (pub.phase !== lastPhase || pub.turn !== lastTurn) {
      if (pub.phase === 'play' && lastPhase !== 'play') ctx.sound('start');
      else if (pub.phase === 'ready') ctx.sound('turn');
      else if (pub.phase === 'over' && lastPhase !== 'over') {
        ctx.sound('win');
        burstConfetti();
      }
      lastPhase = pub.phase;
      lastTurn = pub.turn;
      lastCards = pub.cards.length;
    } else if (pub.cards.length > lastCards) {
      const e = pub.cards[pub.cards.length - 1]!;
      ctx.sound(e.r === 0 ? 'hit' : 'miss');
      lastCards = pub.cards.length;
    }
    const teams = pub.mode === 'teams';
    scr.setHeader(pub.phase === 'over' ? 'Game over' : `Turn ${pub.turn + 1} of ${pub.total}`, LABEL[pub.phase]);
    const timerOn = pub.phase === 'play' || (pub.phase === 'ready' && pub.timer) || (pub.phase === 'recap' && pub.timer);
    scr.countdown.sync(timerOn && pub.timer ? pub.timer.n : null, pub.timer?.limitMs ?? 0);

    const isActor = viewer !== null && viewer === pub.actor;

    switch (pub.phase) {
      case 'ready': {
        if (isActor && priv) {
          scr.setPrompt(promptCard('Your prompt', h('span', { class: 'aio-word', text: priv.w }), { sub: hint(pub), tone: 'secret' }));
          scr.setBody(
            note(teams ? `Act it out without speaking. ${name(pub.actor)}'s team guesses. Get as many cards as you can!` : 'Act it out without speaking or pointing at words. Anyone can shout guesses.'),
            h('div', { class: 'aio-chips' }, h('span', { class: 'aio-chip', text: `${pub.seconds}s` }), h('span', { class: 'aio-chip', text: pub.skipsLeft < 0 ? 'Free skips' : `${pub.skipsLeft} skip${pub.skipsLeft === 1 ? '' : 's'}` })),
            cheat,
          );
          scr.setFooter(bigButton('Start the clock', () => act({ t: 'start' }), { variant: 'primary', sub: ctx.mode === 'pass' ? 'Everyone else: do not peek!' : 'Memorise it first' }));
          return;
        }
        scr.setPrompt(promptCard(teams ? `${teamName(pub.team)} team's turn` : 'Next up', actorLine(pub), { sub: hint(pub), tone: 'team', color: teams ? teamColor(pub.team) : undefined }));
        scr.setBody(note(`${name(pub.actor)} is reading the prompt…`, { pulse: true }), teamStrip(pub, pub.team), cheat);
        scr.setFooter();
        return;
      }

      case 'play': {
        if (isActor && priv) {
          if (teams) {
            scr.setPrompt(promptCard(hint(pub), h('span', { class: 'aio-word', text: priv.w }), { sub: `${pub.cards.filter((c) => c.r === 0).length} guessed this turn`, tone: 'secret' }));
          } else {
            secret.set(promptCard('Your prompt', h('span', { class: 'aio-word', text: priv.w }), { sub: hint(pub), tone: 'secret' }));
            scr.setPrompt(secret.el);
          }
          if (picking && !teams) {
            const grid = new VoteGrid(players, { onPick: (ids) => act({ t: 'got', by: ids[0]! }, sh ? pub.actor : undefined) });
            grid.update({ options: playerOptions(players, (p) => p.seat !== pub.actor && !pub.gone[p.seat]), selected: [] });
            scr.setBody(note('Who shouted the answer?'), grid.el);
            scr.setFooter(bigButton('Back', () => ((picking = false), rerender()), { variant: 'ghost' }));
            return;
          }
          const lastLog = pub.cards[pub.cards.length - 1];
          scr.setBody(teams ? teamStrip(pub, pub.team) : note('Keep acting! Tap the card to peek again.'), teams && lastLog ? h('p', { class: `aio-last ${lastLog.r === 0 ? 'got' : 'skip'}` , text: `${lastLog.r === 0 ? 'Got it' : 'Skipped'}: ${lastLog.w}` }) : null);
          const skipBtn = bigButton('Skip', () => act({ t: 'skip' }), { sub: pub.skipsLeft < 0 ? 'free' : `${pub.skipsLeft} left`, disabled: pub.skipsLeft === 0 });
          const gotBtn = bigButton('Got it!', () => (teams ? act({ t: 'got', by: null }) : ((picking = true), rerender())), { variant: 'good' });
          scr.setFooter(buttonRow(skipBtn, gotBtn), teams ? bigButton('End turn early', () => act({ t: 'stop' }), { variant: 'ghost' }) : bigButton('Give up', () => act({ t: 'stop' }), { variant: 'ghost' }));
          return;
        }
        scr.setPrompt(promptCard(teams ? `${teamName(pub.team)} team guesses` : 'Guess it!', actorLine(pub), { sub: hint(pub), tone: 'team', color: teams ? teamColor(pub.team) : undefined }));
        const lastLog = teams ? pub.cards[pub.cards.length - 1] : undefined;
        scr.setBody(
          note(teams ? `${pub.cards.filter((c) => c.r === 0).length} guessed so far. Shout your guesses!` : `${name(pub.actor)} is acting. Shout your guesses out loud!`, { pulse: true }),
          lastLog ? h('p', { class: `aio-last ${lastLog.r === 0 ? 'got' : 'skip'}`, text: `${lastLog.r === 0 ? 'Got it' : 'Skipped'}: ${lastLog.w}` }) : null,
          teamStrip(pub, pub.team),
          cheat,
        );
        scr.setFooter();
        return;
      }

      case 'recap': {
        const got = pub.cards.filter((c) => c.r === 0);
        const rows: RevealRow[] = pub.cards.map((c) => ({
          label: c.w,
          value: c.r === 0 ? (c.by >= 0 ? `✓ ${name(c.by)}` : '✓ got it') : c.r === 1 ? 'skipped' : "time's up",
          seat: c.by >= 0 ? c.by : undefined,
          highlight: c.r === 0,
        }));
        if (teams) scr.setPrompt(promptCard(`${teamName(pub.team)} team`, `${got.length} ${got.length === 1 ? 'card' : 'cards'}!`, { sub: `${name(pub.actor)} acted`, tone: got.length ? 'good' : 'bad', color: teamColor(pub.team) }));
        else if (got.length) scr.setPrompt(promptCard(`${name(got[0]!.by)} got it!`, got[0]!.w, { sub: `+1 for ${name(got[0]!.by)} and ${name(pub.actor)}`, tone: 'good' }));
        else scr.setPrompt(promptCard('Nobody got it', pub.cards[pub.cards.length - 1]?.w ?? '—', { sub: `${name(pub.actor)} was acting`, tone: 'bad' }));
        scr.setBody(teams ? revealList(players, rows) : null, teams ? teamBoard(pub) : scoreboard(players, pub.scores, { delta: pub.delta, me: ctx.localSeats.length === 1 ? ctx.localSeats[0] : null, limit: 16 }), note(pub.final ? 'That was the last turn!' : goalNote(pub)));
        scr.setFooter(canAct || sh ? bigButton(pub.final ? 'Final scores' : 'Next turn', () => act({ t: 'next' }, sh ? firstLive(pub) : undefined), { variant: 'primary' }) : null);
        return;
      }

      case 'over': {
        const best = Math.max(0, ...(teams ? pub.teamScores : pub.scores));
        if (teams) {
          const winners = pub.teamScores.map((v, t) => (v === best && best > 0 ? t : -1)).filter((t) => t >= 0);
          scr.setPrompt(promptCard(winners.length ? 'Winners' : 'Game over', winners.length ? winners.map((t) => `${teamName(t)} team`).join(' & ') : 'No points scored', { sub: best ? `${best} cards` : undefined, tone: 'good' }));
          scr.setBody(teamBoard({ ...pub, teamDelta: pub.teamDelta.map(() => 0) }));
        } else {
          const winners = pub.scores.map((v, i) => (v === best && best > 0 ? i : -1)).filter((i) => i >= 0);
          scr.setPrompt(promptCard(winners.length ? 'Star performer' : 'Game over', winners.length ? winners.map(name).join(' & ') : 'No points scored', { sub: best ? `${best} points` : undefined, tone: 'good' }));
          scr.setBody(scoreboard(players, pub.scores, { me: ctx.localSeats.length === 1 ? ctx.localSeats[0] : null }));
        }
        scr.setFooter();
        return;
      }
    }
  }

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

const LABEL: Record<APub['phase'], string> = { ready: 'Get ready', play: 'Act!', recap: 'Recap', over: 'Game over' };
