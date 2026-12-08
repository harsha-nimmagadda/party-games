/**
 * Undercover UI, built from the party kit (src/party/kit.ts). Shows how to handle:
 *  - online / big room: `viewer` = my seat, `view.priv` = my role (hidden behind a tap-to-reveal SecretCard);
 *  - spectators: viewer null, priv null;
 *  - pass & play: the curtain (summary.passTo) shows each player their role privately; the rest is the SHARED
 *    screen (viewer null), where every action names the acting seat with ctx.act(action, seat).
 * Everything is re-rendered from the view on each update(); the only local UI state is a multi-step picker.
 */
import { promptCard, note, bigButton, buttonRow, injectStyle, PartyScreen, playerOptions, revealList, scoreboard, SecretCard, VoteGrid, avatar, type VoteOption } from '../../party/kit';
import type { GameUI, PlayerInfo, Seat, UICtx } from '../types';
import { confirmDialog } from '../../ui/dialog';
import { h } from '../../ui/dom';
import type { UCAction, UCPriv, UCPub, UCSettings, UCView } from './engine';
import { LOCATIONS } from './locations';

const CSS = `
.uc .uc-locs { --cols: 2; }
@media (min-width: 560px) { .uc .uc-locs { --cols: 3; } }
.uc .uc-locs .pk-vote { min-height: 48px; padding: 8px 10px; }
.uc .uc-locs .pk-vote-label { font-size: .92rem; }
.uc .uc-accuse { display: flex; align-items: center; justify-content: center; gap: 10px; flex-wrap: wrap; }
.uc .uc-voters { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; }
.uc .uc-voter { display: flex; align-items: center; gap: 6px; padding: 6px 10px; border-radius: 999px; background: var(--panel); border: 1px solid var(--border-soft); }
.uc .uc-voter.done { opacity: .55; }
.uc .uc-voter .btn { min-height: 34px; }
`;

type Pending = { kind: 'accuse' | 'guess' | 'final'; by: Seat | null } | null;

export function createUI(ctx: UICtx<UCAction, UCSettings>): GameUI<UCPub, UCPriv> {
  injectStyle('undercover', CSS);
  const scr = new PartyScreen(ctx.mount, { className: 'uc' });
  scr.countdown.onLow = () => ctx.sound('tick');
  const secret = new SecretCard('Tap to see your role');
  const players = ctx.players;
  const name = (s: Seat) => players[s]?.name ?? '?';
  let pending: Pending = null;
  let last: { view: UCView; viewer: Seat | null; canAct: boolean } | null = null;
  let lastPhaseKey = '';

  /** Act for `seat` (shared screen) or for the viewer. */
  const act = (a: UCAction, seat?: Seat) => {
    pending = null;
    ctx.act(a, seat);
  };
  const rerender = () => last && render(last.view, last.viewer, last.canAct);

  function roleCard(priv: UCPriv | null): HTMLElement {
    if (!priv) return promptCard('Your role', 'Watching', { sub: 'You will get a role next round' });
    if (priv.spy) {
      const sub = priv.fellow.length ? `Fellow spies: ${priv.fellow.map(name).join(', ')}` : 'Blend in and work out the location!';
      return promptCard('You are', '🕵️ The Spy', { sub, tone: 'secret' });
    }
    const loc = LOCATIONS[priv.loc]!;
    return promptCard('Location', `${loc.emoji} ${loc.name}`, { sub: `Your role: ${loc.roles[priv.role] ?? ''}`, tone: 'good' });
  }

  function locationGrid(onPick: ((loc: number) => void) | null, highlight?: number[]): HTMLElement {
    const grid = new VoteGrid(players, { columns: 2, onPick: (ids) => onPick?.(ids[0]!) });
    grid.el.classList.add('uc-locs');
    grid.update({ options: LOCATIONS.map((l, i) => ({ id: i, label: `${l.emoji} ${l.name}` })), selected: [], highlight });
    return grid.el;
  }

  function playerPicker(opts: VoteOption[], onPick: (seat: Seat) => void): HTMLElement {
    const g = new VoteGrid(players, { onPick: (ids) => onPick(ids[0]!) });
    g.update({ options: opts, selected: [] });
    return g.el;
  }

  const confirmGuess = (loc: number, seat?: Seat) =>
    void confirmDialog({ title: `Guess ${LOCATIONS[loc]!.name}?`, text: 'This ends the round for everyone.', ok: 'Guess', cancel: 'Not yet' }).then((y) => {
      if (y) act({ t: 'guess', loc }, seat);
    });

  function render(view: UCView, viewer: Seat | null, canAct: boolean): void {
    const { pub, priv } = view;
    const shared = ctx.mode === 'pass' && viewer === null;
    const live = (p: PlayerInfo) => !pub.gone[p.seat];
    const phaseKey = `${pub.round}:${pub.phase}`;
    if (phaseKey !== lastPhaseKey) {
      // New phase: drop half-finished pickers, hide the role card again.
      lastPhaseKey = phaseKey;
      pending = null;
      secret.toggle(false);
    }
    scr.setHeader(`Round ${pub.round} of ${pub.rounds}`, PHASE_LABEL[pub.phase]);
    scr.countdown.sync(pub.timer ? pub.timer.n : null, pub.timer?.limitMs ?? 0);

    switch (pub.phase) {
      case 'reveal': {
        if (viewer === null) {
          scr.setPrompt(promptCard('Get ready', 'Everyone is checking their role', { sub: `${pub.spyCount === 1 ? 'One spy is' : `${pub.spyCount} spies are`} hiding among you` }));
          scr.setBody(note(`${pub.seen.filter(Boolean).length} of ${pub.n} ready`, { pulse: true }));
          scr.setFooter();
          return;
        }
        scr.setPrompt(roleCard(priv));
        scr.setBody(note(priv?.spy ? 'Listen carefully, ask vague questions, and guess the location before you are caught.' : 'Ask and answer questions that prove you know the place, without giving it away to the spy.'));
        scr.setFooter(pub.seen[viewer] ? note('Waiting for the others…', { pulse: true }) : bigButton(ctx.mode === 'pass' ? 'Got it: hide it' : "Got it, I'm ready", () => act({ t: 'seen' }), { variant: 'primary' }));
        return;
      }

      case 'talk': {
        const lv = pub.lastVote;
        const lastNote = lv ? note(`The vote on ${name(lv.target)} failed: ${lv.yes.length} yes, ${lv.no.length} no (${lv.no.map(name).join(', ')}).`) : null;
        if (shared) {
          scr.setPrompt(promptCard('Find the spy!', 'Ask each other questions', { sub: 'Anyone can call a vote; a spy can stop the clock and guess the place.' }));
          if (pending?.kind === 'accuse') {
            if (pending.by === null) scr.setBody(note('Who is calling the vote?'), playerPicker(playerOptions(players, (p) => live(p) && !pub.accused[p.seat]), (s) => ((pending = { kind: 'accuse', by: s }), rerender())));
            else {
              const by = pending.by;
              scr.setBody(note(`${name(by)} accuses…`), playerPicker(playerOptions(players, (p) => live(p) && p.seat !== by), (t) => act({ t: 'accuse', target: t }, by)));
            }
          } else if (pending?.kind === 'guess') {
            if (pending.by === null) scr.setBody(note('Spy, who are you? (Only a spy can guess.)'), playerPicker(playerOptions(players, live), (s) => ((pending = { kind: 'guess', by: s }), rerender())));
            else {
              const by = pending.by;
              scr.setBody(note(`${name(by)}, pick the location`), locationGrid((loc) => confirmGuess(loc, by)));
            }
          } else scr.setBody(lastNote, note('Possible locations'), locationGrid(null));
          scr.setFooter(
            pending
              ? bigButton('Cancel', () => ((pending = null), rerender()), { variant: 'ghost' })
              : buttonRow(bigButton('Call a vote', () => ((pending = { kind: 'accuse', by: null }), rerender()), { variant: 'primary' }), bigButton('Spy: guess', () => ((pending = { kind: 'guess', by: null }), rerender()))),
          );
          return;
        }
        // Own phone (or spectator).
        secret.set(roleCard(priv));
        scr.setPrompt(viewer === null ? promptCard('Spectating', 'Find the spy!', { sub: 'The location stays secret until the round ends.' }) : secret.el);
        if (pending?.kind === 'accuse' && viewer !== null) {
          scr.setBody(note('Who do you accuse?'), playerPicker(playerOptions(players, (p) => live(p) && p.seat !== viewer), (t) => act({ t: 'accuse', target: t })));
          scr.setFooter(bigButton('Cancel', () => ((pending = null), rerender()), { variant: 'ghost' }));
          return;
        }
        const spy = !!priv?.spy && canAct;
        scr.setBody(lastNote, note(spy ? 'Spy: tap the location to guess it (ends the round)' : 'Possible locations'), locationGrid(spy ? (loc) => confirmGuess(loc) : null));
        scr.setFooter(viewer !== null && canAct && !pub.accused[viewer] ? bigButton('Call a vote', () => ((pending = { kind: 'accuse', by: viewer }), rerender()), { variant: 'primary', sub: 'Once per round' }) : null);
        return;
      }

      case 'vote': {
        const a = pub.accuse!;
        scr.setPrompt(
          promptCard('Accusation!', h('span', { class: 'uc-accuse' }, avatar(name(a.by), a.by, 'md'), `${name(a.by)} accuses ${name(a.target)}`, avatar(name(a.target), a.target, 'md')), {
            sub: `Everyone but ${name(a.target)} votes. All yes reveals them.${pub.talkLeft !== null ? ` Clock paused at ${fmt(pub.talkLeft)}.` : ''}`,
            tone: 'bad',
          }),
        );
        const voters = players.filter((p) => live(p) && p.seat !== a.target);
        scr.setBody(
          h(
            'div',
            { class: 'uc-voters' },
            ...voters.map((p) => {
              const done = a.voted[p.seat]!;
              return h(
                'div',
                { class: `uc-voter${done ? ' done' : ''}` },
                avatar(p.name, p.seat, 'sm'),
                h('span', { text: p.name }),
                done ? h('span', { text: '✓' }) : null,
                shared && !done ? h('button', { class: 'btn small good', text: 'Yes', attrs: { type: 'button' }, on: { click: () => act({ t: 'vote', yes: true }, p.seat) } }) : null,
                shared && !done ? h('button', { class: 'btn small danger', text: 'No', attrs: { type: 'button' }, on: { click: () => act({ t: 'vote', yes: false }, p.seat) } }) : null,
              );
            }),
          ),
        );
        const mine = viewer !== null && canAct;
        scr.setFooter(mine ? buttonRow(bigButton('No', () => act({ t: 'vote', yes: false }), { variant: 'danger' }), bigButton(`Yes, it's ${name(a.target)}`, () => act({ t: 'vote', yes: true }), { variant: 'good' })) : viewer === a.target ? note('Everyone is voting on you. Plead your case!') : null);
        return;
      }

      case 'final': {
        scr.setPrompt(promptCard("Time's up!", 'Vote for the spy', { sub: 'The single most-voted player is revealed.' }));
        const votedCount = pub.finalVoted?.filter(Boolean).length ?? 0;
        if (shared) {
          if (pending?.kind === 'final' && pending.by !== null) {
            const by = pending.by;
            scr.setBody(note(`${name(by)} votes for…`), playerPicker(playerOptions(players, (p) => live(p) && p.seat !== by), (t) => act({ t: 'final', target: t }, by)));
            scr.setFooter(bigButton('Cancel', () => ((pending = null), rerender()), { variant: 'ghost' }));
          } else {
            scr.setBody(note(`Who is voting? (${votedCount} voted)`), playerPicker(playerOptions(players, (p) => live(p) && !pub.finalVoted?.[p.seat]), (s) => ((pending = { kind: 'final', by: s }), rerender())));
            scr.setFooter();
          }
          return;
        }
        if (viewer !== null && canAct) {
          scr.setBody(playerPicker(playerOptions(players, (p) => live(p) && p.seat !== viewer), (t) => act({ t: 'final', target: t })), priv?.spy ? note('Spy: you can still guess the location instead:') : null, priv?.spy ? locationGrid((loc) => confirmGuess(loc)) : null);
        } else scr.setBody(note(`${votedCount} of ${pub.gone.filter((g) => !g).length} voted`, { pulse: true }));
        scr.setFooter();
        return;
      }

      case 'result':
      case 'over': {
        const r = pub.result;
        if (r) {
          const loc = LOCATIONS[r.loc]!;
          scr.setPrompt(promptCard(RESULT_TEXT[r.kind](r.who !== null ? name(r.who) : 'nobody', r.by !== null ? name(r.by) : ''), r.townWins ? 'The town wins!' : r.kind === 'spiesLeft' ? 'No contest' : 'The spies win!', { sub: `The location was ${loc.emoji} ${loc.name}`, tone: r.townWins ? 'good' : 'bad' }));
          const rows = [
            ...r.spies.map((s) => ({ label: name(s), value: '🕵️ spy', seat: s, highlight: true })),
            ...(r.guess !== null ? [{ label: 'Spy guessed', value: `${LOCATIONS[r.guess]!.emoji} ${LOCATIONS[r.guess]!.name}` }] : []),
          ];
          scr.setBody(revealList(players, rows), scoreboard(players, pub.scores, { delta: r.delta, me: ctx.localSeats.length === 1 ? ctx.localSeats[0] : null }));
        } else {
          scr.setPrompt(promptCard('Game over', 'Final scores'));
          scr.setBody(scoreboard(players, pub.scores));
        }
        const last = pub.round >= pub.rounds;
        scr.setFooter(pub.phase === 'result' && (canAct || shared) ? bigButton(last ? 'Final scores' : 'Next round', () => act({ t: 'next' }, shared ? firstLive(pub) : undefined), { variant: 'primary' }) : null);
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

const PHASE_LABEL: Record<UCPub['phase'], string> = { reveal: 'Roles', talk: 'Discuss', vote: 'Vote', final: 'Final vote', result: 'Reveal', over: 'Game over' };

const RESULT_TEXT: Record<NonNullable<UCPub['result']>['kind'], (who: string, by: string) => string> = {
  caught: (who, by) => `${by} caught ${who}`,
  wrongAccuse: (who) => `${who} was innocent`,
  spyGuessed: (who) => `${who} guessed the place`,
  spyMissed: (who) => `${who} guessed wrong`,
  finalCaught: (who) => `${who} was voted out`,
  finalMissed: (who) => (who === 'nobody' ? 'The vote was a tie' : `${who} was innocent`),
  spiesLeft: () => 'The spy left the game',
};

const firstLive = (p: UCPub): Seat => Math.max(0, p.gone.findIndex((g) => !g));
const fmt = (ms: number) => {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
