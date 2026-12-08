/**
 * Blend In UI (party kit). Own phone: the secret card (tap to peek) holds the word or "Blender"; the public grid,
 * the clue board and the vote all sit below it. Pass & play: a curtain per player for the card and the vote, then
 * a shared screen for clues, discussion and the reveal (actions name the acting seat).
 */
import { avatar, bigButton, burstConfetti, injectStyle, note, PartyScreen, playerOptions, promptCard, revealList, scoreboard, SecretCard, TextEntry, VoteGrid } from '../../party/kit';
import { confirmDialog } from '../../ui/dialog';
import { h } from '../../ui/dom';
import type { GameUI, Seat, UICtx } from '../types';
import { CLUE_MAX, topicAt, type BIAction, type BIPriv, type BIPub, type BISettings, type BIView } from './engine';

const CSS = `
.bi .bi-topic { display: flex; align-items: center; justify-content: center; gap: 8px; font-weight: 800; letter-spacing: .02em; margin: 2px 0 8px; }
.bi .bi-topic span:first-child { font-size: 1.5rem; }
.bi .bi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
.bi .bi-cell { display: flex; align-items: center; justify-content: center; text-align: center; min-height: 52px; padding: 4px 3px; border-radius: 10px;
  background: var(--panel); border: 1px solid var(--border-soft); color: inherit; font: inherit; font-size: .74rem; font-weight: 700; line-height: 1.1;
  overflow-wrap: anywhere; hyphens: auto; position: relative; }
@media (min-width: 520px) { .bi .bi-cell { font-size: .9rem; min-height: 60px; } .bi .bi-grid { gap: 8px; } }
.bi button.bi-cell { cursor: pointer; }
.bi button.bi-cell:active { transform: scale(.96); }
.bi .bi-cell.tap { border-color: var(--accent); }
.bi .bi-cell.secret { background: linear-gradient(135deg, #ffd23f, #ff9f43); color: #1b1035; border-color: #1b1035; animation: bi-glow 1.1s ease-in-out 3; }
.bi .bi-cell.guessed { outline: 3px solid #ff4fa3; outline-offset: -2px; }
.bi .bi-cell.guessed::after { content: '🦎'; position: absolute; top: -8px; right: -4px; font-size: 1rem; }
.bi .bi-cell.dim { opacity: .55; }
@keyframes bi-glow { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.12); } }
@keyframes bi-pop { 0% { transform: scale(.3); opacity: 0; } 70% { transform: scale(1.12); opacity: 1; } 100% { transform: scale(1); } }
@keyframes bi-pulse { 0%, 100% { box-shadow: 0 0 0 0 rgba(255,210,63,.55); } 50% { box-shadow: 0 0 0 8px rgba(255,210,63,0); } }
.bi .bi-word { display: inline-block; animation: bi-pop .6s cubic-bezier(.2,1.3,.4,1) both; }
.bi .bi-board { display: flex; flex-direction: column; gap: 6px; margin: 4px 0 10px; }
.bi .bi-row { display: flex; align-items: center; gap: 8px; padding: 6px 10px; border-radius: 12px; background: var(--panel); border: 1px solid var(--border-soft); min-height: 44px; }
.bi .bi-row.now { border-color: #ffd23f; animation: bi-pulse 1.4s ease-in-out infinite; }
.bi .bi-row.gone { opacity: .4; }
.bi .bi-row .bi-name { font-size: .8rem; opacity: .8; flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bi .bi-clue { margin-left: auto; font-weight: 800; font-size: 1.05rem; text-align: right; overflow-wrap: anywhere; animation: bi-pop .35s ease both; }
.bi .bi-clue.dim { font-weight: 500; opacity: .6; font-size: .85rem; animation: none; }
.bi .bi-me { background: #ffd23f; color: #1b1035; border-radius: 6px; padding: 0 5px; font-size: .65rem; font-weight: 800; }
.bi .bi-turn { text-align: center; font-weight: 800; color: #ffd23f; margin: 0 0 8px; animation: bi-pop .4s ease both; }
.bi .bi-chips { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; margin: 8px 0; }
.bi .bi-chip { display: flex; align-items: center; gap: 6px; padding: 5px 10px; border-radius: 999px; background: var(--panel); border: 1px solid var(--border-soft); font-size: .85rem; }
.bi .bi-chip.done { opacity: .5; }
.bi .bi-big { font-size: 2rem; font-weight: 900; line-height: 1.1; }
.bi .bi-sec-word { font-size: 2.1rem; font-weight: 900; line-height: 1.1; overflow-wrap: anywhere; }
.bi .pk-vote-label { overflow-wrap: anywhere; }
`;

const PHASE_LABEL: Record<BIPub['phase'], string> = { look: 'Your card', clues: 'Clues', discuss: 'Discuss', vote: 'Vote', guess: 'Last guess', result: 'Reveal', over: 'Game over' };

export function createUI(ctx: UICtx<BIAction, BISettings>): GameUI<BIPub, BIPriv> {
  injectStyle('blend-in', CSS);
  const scr = new PartyScreen(ctx.mount, { className: 'bi' });
  scr.countdown.onLow = () => ctx.sound('tick');
  const secret = new SecretCard('Tap to see your card');
  const players = ctx.players;
  const name = (s: Seat) => players[s]?.name ?? '?';
  const names = (l: Seat[]) => l.map(name).join(' and ');
  let last: { view: BIView; viewer: Seat | null; canAct: boolean } | null = null;
  let phaseKey = '';
  let footKey = '';
  let voteSel: number | null = null;
  let announced = '';
  let turnKey = '';

  const clueEntry = new TextEntry({ max: CLUE_MAX, placeholder: 'One word clue', submitText: 'Give clue', onSubmit: (text) => last && ctx.act({ t: 'clue', text }, last.view.pub.order[last.view.pub.turn]) });
  const voteGrid = new VoteGrid(players, {
    onPick: (ids) => {
      voteSel = ids[0] ?? null;
      if (last) render(last.view, last.viewer, last.canAct);
    },
  });

  const act = (a: BIAction, seat?: Seat) => ctx.act(a, seat);

  function privCard(priv: BIPriv | null): HTMLElement {
    if (!priv) return promptCard('Your card', 'Watching', { sub: 'You get a card next round' });
    if (priv.blender) {
      const sub = priv.mates.length ? `Fellow Blender: ${names(priv.mates)}. Blend in!` : 'You do not know the word. Listen, then blend in!';
      return promptCard('You are', h('span', { class: 'bi-big', text: '🦎 the Blender' }), { sub, tone: 'secret' });
    }
    return promptCard('The secret word is', h('span', { class: 'bi-sec-word', text: topicAt(last?.view.pub.topic ?? 0).words[priv.word]! }), { sub: 'Hint at it without giving it away', tone: 'good' });
  }

  function gridEl(pub: BIPub, o: { pick?: (cell: number) => void; secret?: number; guesses?: number[]; dim?: boolean } = {}): HTMLElement {
    const t = topicAt(pub.topic);
    return h(
      'div',
      { class: 'bi-grid' },
      ...t.words.map((w, i) => {
        const cls = `bi-cell${o.pick ? ' tap' : ''}${o.secret === i ? ' secret' : ''}${o.guesses?.includes(i) ? ' guessed' : ''}${o.dim ? ' dim' : ''}`;
        return o.pick ? h('button', { class: cls, text: w, attrs: { type: 'button' }, on: { click: () => o.pick!(i) } }) : h('div', { class: cls, text: w });
      }),
    );
  }

  const topicChip = (pub: BIPub) => {
    const t = topicAt(pub.topic);
    return h('div', { class: 'bi-topic' }, h('span', { text: t.emoji }), h('span', { text: t.name }));
  };

  function board(pub: BIPub, viewer: Seat | null): HTMLElement {
    return h(
      'div',
      { class: 'bi-board' },
      ...pub.order.map((seat, i) => {
        const c = pub.clues[i];
        const now = pub.phase === 'clues' && pub.turn === i;
        const gone = pub.gone[seat];
        const txt = c ? c : c === '' ? (pub.spoken ? '✓ said it' : '(passed)') : now ? (pub.spoken ? 'speaking…' : 'thinking…') : '';
        return h(
          'div',
          { class: `bi-row${now ? ' now' : ''}${gone ? ' gone' : ''}` },
          avatar(name(seat), seat, 'sm'),
          h('span', { class: 'bi-name', text: name(seat) }),
          viewer === seat ? h('span', { class: 'bi-me', text: 'YOU' }) : null,
          h('span', { class: `bi-clue${c ? '' : ' dim'}`, text: txt }),
        );
      }),
    );
  }

  function progress(items: { seat: Seat; done: boolean }[]): HTMLElement {
    return h('div', { class: 'bi-chips' }, ...items.map((it) => h('div', { class: `bi-chip${it.done ? ' done' : ''}` }, avatar(name(it.seat), it.seat, 'sm'), h('span', { text: name(it.seat) }), it.done ? h('span', { text: '✓' }) : null)));
  }

  function setFoot(key: string, ...nodes: (HTMLElement | null)[]) {
    if (key && key === footKey) return;
    footKey = key;
    scr.setFooter(...nodes);
  }

  const confirmGuess = (pub: BIPub, cell: number, seat?: Seat) =>
    void confirmDialog({ title: `Guess "${topicAt(pub.topic).words[cell]}"?`, text: 'This is your one and only guess.', ok: 'Guess', cancel: 'Not yet' }).then((y) => {
      if (y) act({ t: 'guess', cell }, seat);
    });

  const firstLive = (p: BIPub): Seat => Math.max(0, p.gone.findIndex((g) => !g));

  function render(view: BIView, viewer: Seat | null, canAct: boolean): void {
    const { pub, priv } = view;
    const shared = ctx.mode === 'pass' && viewer === null;
    const key = `${pub.round}:${pub.phase}${pub.revote ? 'r' : ''}:${viewer ?? 'x'}`;
    const newPhase = key !== phaseKey;
    if (newPhase) {
      voteSel = null;
      phaseKey = key;
      secret.toggle(false);
      footKey = '';
    }
    const announceKey = `${pub.round}:${pub.phase}`;
    const fresh = announceKey !== announced;
    announced = announceKey;
    scr.setHeader(`Round ${pub.round} of ${pub.rounds}`, PHASE_LABEL[pub.phase]);
    scr.countdown.sync(pub.timer ? pub.timer.n : null, pub.timer?.limitMs ?? 0);
    secret.set(privCard(priv));
    const mine = viewer !== null && canAct;

    switch (pub.phase) {
      case 'look': {
        if (fresh) ctx.sound('deal');
        if (viewer === null) {
          scr.setPrompt(promptCard('Get ready', 'Everyone is checking their card', { sub: `${pub.k === 1 ? 'One Blender is' : `${pub.k} Blenders are`} hiding among you` }));
          scr.setBody(topicChip(pub), gridEl(pub), note(`${pub.seen.filter(Boolean).length} of ${pub.n} ready`, { pulse: true }));
          setFoot('');
          return;
        }
        scr.setPrompt(secret.el);
        scr.setBody(topicChip(pub), gridEl(pub), note(priv?.blender ? 'You will hear everyone’s clue word. Make yours sound like you know it!' : 'Everyone but the Blender sees this word. Think of a clue that hints at it.'));
        setFoot('look', pub.seen[viewer] ? note('Waiting for the others…', { pulse: true }) : bigButton(ctx.mode === 'pass' ? 'Got it: hide it' : "Got it, I'm ready", () => act({ t: 'seen' }), { variant: 'primary' }));
        return;
      }

      case 'clues': {
        const cur = pub.order[pub.turn];
        const myTurn = viewer !== null && cur === viewer && canAct;
        const spoken = pub.spoken;
        const tk = `${pub.round}:${pub.turn}`;
        if (myTurn && tk !== turnKey) ctx.sound('turn');
        turnKey = myTurn ? tk : '';
        if (shared) scr.setPrompt(promptCard(spoken ? 'Say your clue out loud' : 'Clue time', cur !== undefined ? `${name(cur)}'s turn` : '', { sub: 'One word that hints at the secret word.' }));
        else if (viewer === null) scr.setPrompt(promptCard('Clue time', cur !== undefined ? `${name(cur)}'s turn` : '', { sub: 'Spectating' }));
        else scr.setPrompt(secret.el);
        scr.setBody(myTurn ? h('p', { class: 'bi-turn', text: spoken ? 'Your turn: say ONE word!' : 'Your turn: type ONE word!' }) : null, topicChip(pub), board(pub, viewer), gridEl(pub));
        if (shared && cur !== undefined) setFoot(`c:${pub.round}:${pub.turn}:s`, bigButton(`${name(cur)}: Done`, () => act({ t: 'done' }, cur), { variant: 'primary' }));
        else if (myTurn && spoken) setFoot(`c:${pub.round}:${pub.turn}:m`, bigButton('Done: I said it', () => act({ t: 'done' }), { variant: 'primary' }));
        else if (myTurn) {
          const had = footKey === `c:${pub.round}:${pub.turn}:t`;
          setFoot(`c:${pub.round}:${pub.turn}:t`, clueEntry.el);
          if (!had) clueEntry.focus();
        } else setFoot(`c:${pub.round}:${pub.turn}:w`, cur !== undefined ? note(`Waiting for ${name(cur)}…`, { pulse: true }) : null);
        return;
      }

      case 'discuss': {
        if (fresh) ctx.sound('knock');
        scr.setPrompt(shared || viewer === null ? promptCard('Talk it out', 'Who is the Blender?', { sub: 'Who gave a clue that was a bit too vague?' }) : secret.el);
        scr.setBody(h('p', { class: 'bi-turn', text: 'Who is faking it?' }), topicChip(pub), board(pub, viewer), gridEl(pub));
        const left = pub.ready.filter((r, i) => !r && !pub.gone[i]).length;
        if (shared) setFoot('d:s', bigButton('Ready to vote', () => act({ t: 'ready' }, firstLive(pub)), { variant: 'primary' }));
        else if (mine) setFoot('d:m', bigButton('Ready to vote', () => act({ t: 'ready' }), { variant: 'primary', sub: 'Everyone ready skips the timer' }));
        else setFoot(`d:w:${left}`, note(viewer === null ? `${left} not ready` : 'Waiting for the others…', { pulse: true }));
        return;
      }

      case 'vote': {
        if (fresh) ctx.sound('knock');
        const rv = pub.revote;
        scr.setPrompt(
          viewer !== null && !shared && !mine
            ? secret.el
            : promptCard(rv ? 'Tie! Vote again' : 'Vote', pub.k === 1 ? 'Who is the Blender?' : `Who are the ${pub.k} Blenders?`, { sub: rv ? `Between ${names(rv.cands)}` : 'Pick one player. Everyone votes at once.', tone: 'bad' }),
        );
        const voters = pub.voted.map((v, i) => ({ seat: i, done: v })).filter((x) => !pub.gone[x.seat]);
        const sec = rv && rv.secured.length ? note(`Already accused: ${names(rv.secured)}`) : null;
        if (mine) {
          const opts = playerOptions(players, (p) => !pub.gone[p.seat] && p.seat !== viewer && (!rv || rv.cands.includes(p.seat)));
          voteGrid.update({ options: opts, selected: voteSel !== null ? [voteSel] : [] });
          scr.setBody(sec, board(pub, viewer), voteGrid.el);
          setFoot(`v:${pub.round}:${rv ? 'r' : 'a'}:${voteSel}`, bigButton(voteSel === null ? 'Pick a player' : `Vote for ${name(voteSel)}`, () => voteSel !== null && act({ t: 'vote', target: voteSel }), { variant: 'primary', disabled: voteSel === null }));
        } else {
          scr.setBody(sec, board(pub, viewer), note(viewer !== null && pub.voted[viewer] ? 'Vote locked in. Waiting for the others…' : 'Votes are secret until everyone has voted.', { pulse: true }), progress(voters));
          setFoot('v:w');
        }
        return;
      }

      case 'guess': {
        if (fresh) ctx.sound('miss');
        const todo = pub.guessers.filter((g) => !pub.guessed[g]);
        const g0 = todo[0];
        const pickFor = (seat: Seat) => (cell: number) => confirmGuess(pub, cell, seat);
        const isGuesser = viewer !== null && todo.includes(viewer);
        scr.setPrompt(
          promptCard(isGuesser ? 'You were caught!' : `${names(pub.guessers)} ${pub.guessers.length > 1 ? 'were' : 'was'} caught!`, isGuesser || shared ? 'Guess the secret word' : 'One last guess…', {
            sub: isGuesser ? 'Tap the word you think it is. Get it right and you still escape.' : 'The Blender gets one guess at the secret word.',
            tone: 'bad',
          }),
        );
        if (shared && g0 !== undefined) {
          scr.setBody(note(`${name(g0)}, tap your guess`), topicChip(pub), gridEl(pub, { pick: pickFor(g0) }));
        } else if (isGuesser) {
          scr.setBody(topicChip(pub), gridEl(pub, { pick: pickFor(viewer!) }));
        } else {
          scr.setBody(viewer !== null && priv ? secret.el : null, note('Waiting for the guess…', { pulse: true }), topicChip(pub), gridEl(pub, { dim: true }));
        }
        setFoot('g');
        return;
      }

      case 'result':
      case 'over': {
        const r = pub.result;
        const over = pub.phase === 'over';
        if (r && !over) {
          const iAmBlender = viewer !== null && r.blenders.includes(viewer);
          const myWin = viewer === null ? r.townWins : iAmBlender ? !r.townWins : r.townWins;
          const word = topicAt(pub.topic).words[r.secret]!;
          if (fresh) {
            ctx.sound('flip');
            setTimeout(() => ctx.sound(r.void ? 'click' : myWin ? 'win' : 'lose'), 500);
            if (!r.void && (myWin || shared)) burstConfetti();
          }
          let head: string;
          let sub: string;
          const bn = names(r.blenders);
          if (r.void) {
            head = 'Round cancelled';
            sub = 'The Blender left the game.';
          } else if (r.townWins) {
            head = `${bn} ${r.blenders.length > 1 ? 'were' : 'was'} the Blender${r.blenders.length > 1 ? 's' : ''}: caught!`;
            sub = 'Caught and the guess missed. Everyone else scores 2.';
          } else if (r.how.includes('guessed') && !r.how.includes('free')) {
            head = `${bn} guessed the word!`;
            sub = 'Caught, but guessed right: escapes for 1 point.';
          } else {
            head = `${bn} slipped through!`;
            sub = r.accused.length ? `The vote went to ${names(r.accused)}.` : 'Nobody was accused.';
          }
          scr.setPrompt(promptCard(head, h('span', { class: 'bi-word bi-big', text: word }), { sub, tone: r.void ? 'normal' : myWin ? 'good' : 'bad' }));
          const rows = r.blenders.map((b, i) => ({ label: name(b), seat: b, value: r.how[i] === 'free' ? '🦎 escaped' : r.how[i] === 'guessed' ? '🦎 guessed it' : '🦎 caught', highlight: true }));
          const reveal: Record<number, Seat[]> = {};
          r.votes.forEach((t, v) => {
            if (t >= 0) (reveal[t] ||= []).push(v);
          });
          const rg = new VoteGrid(players, { columns: 2, onPick: () => undefined });
          rg.update({ options: playerOptions(players, (p) => !pub.gone[p.seat]), selected: [], disabled: true, reveal, highlight: r.blenders });
          scr.setBody(revealList(players, rows), topicChip(pub), gridEl(pub, { secret: r.secret, guesses: r.guesses.filter((g) => g >= 0 && g !== r.secret) }), note('Who voted for whom'), rg.el, scoreboard(players, pub.scores, { delta: r.delta, me: ctx.localSeats.length === 1 ? ctx.localSeats[0] : null }));
        } else {
          if (fresh && over) {
            ctx.sound('win');
            burstConfetti();
          }
          scr.setPrompt(promptCard('Game over', 'Final scores'));
          scr.setBody(scoreboard(players, pub.scores));
        }
        const lastRound = pub.round >= pub.rounds;
        setFoot(over ? 'o' : 'r', !over && (canAct || shared) ? bigButton(lastRound ? 'Final scores' : 'Next round', () => act({ t: 'next' }, shared ? firstLive(pub) : undefined), { variant: 'primary' }) : null);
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
