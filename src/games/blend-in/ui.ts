/**
 * Blend In UI, "Swatch": a paint shop's colour chart. Own phone: a tin lid that opens while it is held, the chart of 16 words and
 * the wall, where every clue is a stroke beside its player's name. Every seat gets the same screens, colours, sounds and
 * buttons: only the words under the open lid differ, so a glance at a neighbour's phone gives nothing away.
 * Pass & play: the card, the vote and the last guess in private (the shell's curtain), everything else on the shared screen
 * (viewer null), where each action names its seat.
 * Parts of the screen are only rebuilt when their key changes, so that holding the lid, choices, typing and scrolling survive
 * updates.
 */
import { avatar } from '../../party/avatar';
import { bigButton, note, PartyScreen, TextEntry } from '../../party/kit';
import { h, type Child } from '../../ui/dom';
import { needed } from '../_secret/count';
import { Ballot, PeekCard, shortList, voterChips } from '../_secret/secret';
import type { GameUI, Seat, UICtx } from '../types';
import { lidArt, runs, strokeColor } from './art';
import { chart, clueOf, countList, scoreList, wall } from './board';
import { clueProblem, problemText } from './clue';
import { CLUE_MAX, MIN_LIVE, topicAt, type BIAction, type BIPriv, type BIPub, type BISettings, type BIView } from './engine';
import { guide, guideSeen } from './guide';
import { play } from './sounds';
import { fit } from './type';
import { headline, list, story, wordOf } from './words';

type Slot = 'title' | 'main' | 'side' | 'foot';

export function createUI(ctx: UICtx<BIAction, BISettings>): GameUI<BIPub, BIPriv> {
  const players = ctx.players;
  const pass = ctx.mode === 'pass';
  const me = ctx.localSeats.length === 1 ? ctx.localSeats[0]! : null;
  const name = (s: Seat): string => players[s]?.name ?? '?';
  const names = (l: readonly Seat[]): string => list(l.map(name));
  const scr = new PartyScreen(ctx.mount, { className: 'bi' });
  scr.countdown.onLow = () => play('tick');
  const titleEl = h('header', { class: 'bi-title', attrs: { 'aria-live': 'polite' } });
  const main = h('div', { class: 'bi-main' });
  const side = h('div', { class: 'bi-side' });
  const ballot = new Ballot(players);
  let last: { view: BIView; viewer: Seat | null; canAct: boolean } | null = null;
  let phaseKey = '';
  let cell: number | null = null;
  let guideOpen = false;
  /** Turn already painted, to animate and sound each new stroke once. */
  let painted = { round: '', turn: -1 };
  let fresh: Seat | null = null;

  const peek = new PeekCard({
    label: 'Your card. Hold to look, let go to close.',
    cover: () => h('span', { class: 'bi-cover' }, lidArt(), h('span', {}, h('b', { text: 'Hold to peek' }), h('small', { text: 'Let go to close it' }))),
    face,
    onLook: () => rerender(),
    onToggle: () => play('lid'),
  });
  scr.setPrompt(titleEl, peek.el);
  scr.setBody(main, side);

  /** Same shape for everyone: a small line, big words, a small line. */
  function face(): Node {
    const p = last?.view;
    const priv = p?.priv;
    if (!p || !priv) return h('span');
    const [top, word, sub] = priv.blender
      ? ['You are', 'the Blender', priv.mates.length ? `With ${names(priv.mates)}. Fit in!` : p.pub.outed.length ? 'The only one left. Fit in!' : 'You have no word. Fit in!']
      : ['Your word', wordOf(p.pub.topic, priv.word), 'Hint at it, stay vague.'];
    return h('span', { class: 'bi-face' }, h('small', { text: top }), fit(h('b', { text: word }), word, 'syne'), h('small', { class: 'bi-face-sub', text: sub }));
  }

  const entryNote = h('p', { class: 'bi-refused', attrs: { role: 'alert', hidden: '' } });
  const entry = new TextEntry({
    max: CLUE_MAX,
    placeholder: 'One word',
    submitText: 'Paint it',
    clearOnSubmit: false,
    onSubmit: (text) => {
      const p = last?.view.pub;
      if (!p) return;
      const bad = clueProblem(text, topicAt(p.topic).words, p.clues);
      entryNote.hidden = !bad;
      entryNote.textContent = bad ? problemText(bad) : '';
      if (bad) return play('refuse');
      ctx.act({ t: 'clue', text });
    },
  });
  entry.input.setAttribute('aria-label', 'Your clue, one word');
  entry.input.addEventListener('input', () => (entryNote.hidden = true));
  const entryBox = h('div', { class: 'bi-entry' }, entryNote, entry.el);

  const rerender = (): void => {
    if (last) render(last.view, last.viewer, last.canAct);
  };

  const keys: Record<Slot, string> = { title: '', main: '', side: '', foot: '' };
  const put = (slot: Slot, key: string, build: () => Child[]): void => {
    if (keys[slot] === key) return;
    keys[slot] = key;
    const nodes = build().filter((n): n is Node => !!n && typeof n !== 'string');
    if (slot === 'foot') return scr.setFooter(...nodes);
    const el = slot === 'title' ? titleEl : slot === 'main' ? main : side;
    el.replaceChildren(...nodes);
    el.hidden = nodes.length === 0;
  };
  const title = (text: string, sub = '', outed: string = ''): void => put('title', `${text}|${sub}|${outed}`, () => [h('h3', { text }), sub ? h('p', { text: sub }) : null, outed ? h('p', { class: 'bi-outed', text: outed }) : null]);
  const big = (text: string, run: () => void, sub?: string): HTMLButtonElement => bigButton(text, run, { variant: 'primary', sub });
  const wait = (seats: Seat[], start = ''): HTMLElement => note(`${start}${seats.length ? `Waiting for ${shortList(seats.map(name))}.` : 'One moment.'}`);

  const live = (p: BIPub): Seat[] => players.map((x) => x.seat).filter((s) => !p.gone[s]);

  /** Public news: a Blender left, so fewer are looked for. */
  const outedText = (p: BIPub): string => (p.outed.length ? `${names(p.outed)} left and was a Blender. ${p.k === 1 ? 'One is' : `${p.k} are`} left.` : '');
  const question = (p: BIPub): string => (p.k === 1 ? 'Who is the Blender?' : `Who are the ${p.k} Blenders?`);

  const putChart = (slot: 'main' | 'side', p: BIPub, deal = false): void => put(slot, `chart:${p.round}:${p.topic}`, () => [chart(p.topic, { deal })]);
  const putWall = (slot: 'main' | 'side', p: BIPub, extra: () => Child[] = () => [], key = ''): void =>
    put(slot, `wall:${p.round}:${p.topic}:${p.turn}:${p.phase === 'clues'}:${p.gone.map(Number).join('')}:${key}`, () => [...extra(), wall(p, players, { me, fresh })]);

  function newPhase(p: BIPub, viewer: Seat | null): void {
    cell = null;
    entry.clear();
    entryNote.hidden = true;
    keys.foot = '';
    scr.body.scrollTop = 0;
    main.scrollTop = side.scrollTop = 0;
    switch (p.phase) {
      case 'look':
        if (!pass || viewer === live(p)[0]) play('chart');
        return;
      case 'discuss':
        return play('talk');
      case 'vote':
        return play('dab');
      case 'verdict':
        return p.verdict?.kind === 'none' ? play('blank') : play('drips', Math.max(0, ...(p.verdict?.counts ?? [])));
      case 'guess':
        return play('talk');
      case 'result':
        return play(!p.result || p.result.void ? 'blank' : p.result.townWins ? 'run' : p.result.how.includes('free') ? 'away' : 'named');
      default:
        return;
    }
  }

  function render(view: BIView, viewer: Seat | null, canAct: boolean): void {
    const { pub: p, priv } = view;
    const shared = pass && viewer === null;
    const mine = viewer !== null && canAct;
    const rk = `${p.round}:${p.topic}`;
    const key = `${rk}:${p.phase}:${p.revote ? 'r' : ''}:${viewer ?? 'x'}`;
    peek.reset(`${rk}:${viewer ?? 'x'}`);
    const first = phaseKey === '';
    if (key !== phaseKey) {
      phaseKey = key;
      newPhase(p, viewer);
    }
    // A new stroke on the wall. Coming in late paints nothing.
    fresh = null;
    if (p.clues.length) {
      const turn = p.phase === 'clues' ? p.turn : p.order.length;
      if (!first && painted.round === rk && turn > painted.turn && p.clues[turn - 1]) {
        fresh = p.order[turn - 1]!;
        play('brush');
      }
      painted = { round: rk, turn };
    } else painted = { round: rk, turn: 0 };

    scr.el.dataset.phase = p.phase;
    scr.setHeader(`Round ${p.round} of ${p.rounds}`, topicAt(p.topic).name);
    scr.countdown.sync(p.timer ? p.timer.n : null, p.timer?.limitMs ?? 0);
    const secretPhase = p.phase === 'look' || p.phase === 'clues' || p.phase === 'discuss' || p.phase === 'vote';
    peek.el.hidden = viewer === null || !priv || !secretPhase;
    if (peek.el.hidden) peek.close();

    switch (p.phase) {
      case 'look':
        return look(p, viewer, mine);
      case 'clues':
        return clues(p, viewer, mine, shared);
      case 'discuss':
        return discuss(p, viewer, mine, shared);
      case 'vote':
        return vote(p, viewer, mine);
      case 'verdict':
        return verdict(p, mine, shared);
      case 'guess':
        return guess(p, viewer, mine);
      case 'result':
      case 'over':
        return result(p, mine, shared);
    }
  }

  function look(p: BIPub, viewer: Seat | null, mine: boolean): void {
    title('One secret word', p.k === 1 ? 'One of you does not know it: the Blender.' : `${p.k} of you do not know it: the Blenders.`, outedText(p));
    if (guideOpen) put('main', 'guide', () => [guide(() => ((guideOpen = false), rerender()))]);
    else {
      const offer = viewer !== null && !guideSeen() && p.round === 1;
      put('main', `chart:${p.round}:${p.topic}:${offer}`, () => [
        offer ? h('button', { class: 'btn small bi-first', text: 'First time? See how it works', attrs: { type: 'button' }, on: { click: () => ((guideOpen = true), rerender()) } }) : null,
        chart(p.topic, { deal: true }),
      ]);
    }
    put('side', '', () => []);
    const todo = live(p).filter((s) => !p.seen[s]);
    if (!mine) return put('foot', `w:${todo.join()}`, () => [wait(todo)]);
    put('foot', `m:${peek.looked}`, () => {
      const b = big(!peek.looked ? 'Peek at your card first' : pass ? 'Done, close it' : "I'm ready", () => ((guideOpen = false), ctx.act({ t: 'seen' })));
      b.disabled = !peek.looked;
      return [b];
    });
  }

  function clues(p: BIPub, viewer: Seat | null, mine: boolean, shared: boolean): void {
    const cur = p.order[p.turn];
    const next = p.order.slice(p.turn + 1).find((s) => !p.gone[s]);
    const then = next === undefined ? 'The last clue.' : `Then ${next === viewer ? 'you' : name(next)}.`;
    if (cur === undefined) title('One moment');
    else if (mine) title('Your turn', p.spoken ? 'Say one word that is not on the chart.' : 'One word that is not on the chart.', outedText(p));
    else if (shared) title(`${name(cur)}, say one word`, p.turn === 0 ? `Phone in the middle, please. No words from the chart. ${then}` : `Not on the chart, not said before. ${then}`);
    else title(`${name(cur)}'s turn`, then, outedText(p));
    putChart('main', p);
    putWall('side', p);
    if (shared && cur !== undefined) put('foot', `s:${p.turn}`, () => [big(`${name(cur)} said it`, () => ctx.act({ t: 'done' }, cur))]);
    else if (mine && p.spoken) put('foot', `m:${p.turn}`, () => [big('I said it', () => ctx.act({ t: 'done' }))]);
    else if (mine) {
      const had = keys.foot === `t:${p.turn}`;
      put('foot', `t:${p.turn}`, () => [entryBox]);
      if (!had) {
        entry.clear();
        entryNote.hidden = true;
        entry.focus();
      }
    } else put('foot', 'none', () => []);
  }

  function discuss(p: BIPub, viewer: Seat | null, mine: boolean, shared: boolean): void {
    title(question(p), 'Talk it over. Whose clue could mean anything?', outedText(p));
    putChart('main', p);
    putWall('side', p);
    const all = live(p);
    const have = all.filter((s) => p.ready[s]).length;
    const need = needed(all.length, 1 / 2);
    if (shared) return put('foot', 's', () => [big('Start the vote', () => ctx.act({ t: 'ready' }, all[0]), 'The phone goes round')]);
    const more = need - have;
    if (mine) return put('foot', `m:${have}:${need}`, () => [big('Ready to vote', () => ctx.act({ t: 'ready' }), `${have} ready, ${need} needed`)]);
    put('foot', `w:${more}`, () => [note(`${viewer !== null && p.ready[viewer] ? 'You are ready. ' : ''}The vote starts when ${more} more ${more === 1 ? 'is' : 'are'} ready.`)]);
  }

  function vote(p: BIPub, viewer: Seat | null, mine: boolean): void {
    const rv = p.revote;
    const all = live(p);
    const sub = rv ? `Tie: ${names(rv.cands)}.${rv.secured.length ? ` ${names(rv.secured)} ${rv.secured.length === 1 ? 'is' : 'are'} accused already.` : ''}` : mine ? 'Tap a name, then confirm.' : 'Votes stay secret until the count.';
    title(rv ? 'Vote again' : question(p), sub, outedText(p));
    if (mine) {
      const open = (rv ? rv.cands : p.order).filter((s) => !p.gone[s] && s !== viewer);
      ballot.update(`${p.round}:${p.topic}:${viewer}:${rv ? 2 : 1}`, question(p), {
        options: open,
        sub: (s) => (p.spoken ? undefined : clueOf(p, s).text),
        idle: 'Tap a name',
        confirm: (s) => `Vote for ${name(s)}`,
        onConfirm: (target) => {
          play('vote');
          ctx.act({ t: 'vote', target });
        },
      });
      for (const el of ballot.el.children) {
        const s = Number((el as HTMLElement).dataset.seat);
        const c = clueOf(p, s);
        (el as HTMLElement).style.setProperty('--c', strokeColor(p.order.indexOf(s)));
        el.classList.toggle('none', c.kind !== 'clue');
        const small = el.querySelector('small');
        if (small) fit(small, c.text);
      }
      put('main', `ballot:${rk(p)}`, () => [ballot.el]);
      put('foot', 'ballot', () => [ballot.button]);
    } else {
      if (pass) {
        put('main', 'voted', () => []);
        put('foot', 'voted', () => [note('Your vote is in.')]);
        return putChart('side', p);
      }
      const chips = (): HTMLElement => voterChips(players, all, (s) => p.voted[s]!);
      putWall('main', p, () => [chips()], p.voted.map(Number).join(''));
      put('foot', `w:${p.voted.map(Number).join('')}`, () => [wait(all.filter((s) => !p.voted[s]), viewer !== null && p.voted[viewer] ? 'Your vote is in. ' : '')]);
    }
    putChart('side', p);
  }
  const rk = (p: BIPub): string => `${p.round}:${p.topic}:${p.revote ? 'r' : ''}`;

  function verdict(p: BIPub, mine: boolean, shared: boolean): void {
    const v = p.verdict!;
    const rv = p.revote;
    const hits = p.guessers;
    if (v.kind === 'tie' && rv) title('It is a tie', `${names(rv.cands)} have ${v.counts[rv.cands[0]!] === 1 ? '1 vote' : `${v.counts[rv.cands[0]!]} votes`} each. Everyone votes again.`, outedText(p));
    else if (v.kind === 'none') title('Nobody is accused', 'Nobody voted.', outedText(p));
    else title(`${names(p.accused)} ${p.accused.length === 1 ? 'is' : 'are'} accused`, 'The votes are in.', outedText(p));
    const drip = Math.min(9, Math.max(0, ...v.counts)) * 130 + 650;
    put('main', `count:${rk(p)}:${v.kind}:${p.accused.join()}:${hits.join()}:${rv?.cands.join()}`, () => [
      countList(p, players),
      ...(v.kind === 'accused'
        ? p.accused.map((s, i) => {
            const hit = hits.includes(s);
            const el = h('p', { class: `bi-unmask${hit ? ' hit' : ''}` }, hit ? runs() : null, avatar(name(s), s, 'sm'), h('span', { text: hit ? `${name(s)} is ${p.k > 1 || p.outed.length ? 'a' : 'the'} Blender!` : `${name(s)} is not ${p.k > 1 || p.outed.length ? 'a' : 'the'} Blender.` }));
            el.style.setProperty('--d', `${drip + i * 700}ms`);
            return el;
          })
        : []),
    ]);
    putWall('side', p);
    const text = v.kind === 'tie' ? 'Vote again' : hits.length ? (pass ? `Pass the phone to ${name(hits[0]!)}` : 'On to the last guess') : 'Show the result';
    const sub = hits.length ? 'One guess at the secret word' : undefined;
    nextButton(text, p, mine, shared, sub);
  }

  const nextButton = (text: string, p: BIPub, mine: boolean, shared: boolean, sub?: string): void => {
    if (mine || shared) put('foot', `n:${text}`, () => [big(text, () => ctx.act({ t: 'next' }, shared ? live(p)[0] : undefined), sub)]);
    else put('foot', 'none', () => []);
  };

  function guess(p: BIPub, viewer: Seat | null, mine: boolean): void {
    const todo = p.guessers.filter((s) => !p.guessed[s]);
    if (mine) {
      title('You were caught', 'Name the secret word and you still get a point. One guess.');
      put('main', `pick:${rk(p)}`, () => [
        chart(p.topic, {
          pick: (i) => {
            cell = i;
            play('dab');
            main.querySelectorAll('.bi-card').forEach((c, j) => (c.classList.toggle('on', i === j), c.setAttribute('aria-pressed', String(i === j))));
            rerender();
          },
        }),
      ]);
      put('foot', `g:${cell}`, () => {
        const b = big(cell === null ? 'Tap a word' : `Guess "${wordOf(p.topic, cell)}"`, () => cell !== null && ctx.act({ t: 'guess', cell }));
        b.disabled = cell === null;
        return [b];
      });
    } else {
      const done = viewer !== null && p.guessers.includes(viewer);
      title(done ? 'Your guess is in' : `${names(todo)} ${todo.length === 1 ? 'was' : 'were'} caught`, done ? 'You will see in a moment.' : 'One guess at the secret word. Do not help!');
      putChart('main', p);
      put('foot', `w:${todo.join()}`, () => [pass ? note('Your guess is in.') : wait(todo)]);
    }
    putWall('side', p);
  }

  function result(p: BIPub, mine: boolean, shared: boolean): void {
    const r = p.result;
    const over = p.phase === 'over';
    const delta = r && !over ? r.delta : undefined;
    if (over) title(p.end === 'tooFew' ? 'The match ended early' : 'The wall is finished', p.end === 'tooFew' ? `Fewer than ${MIN_LIVE} players are left.` : 'Here are the final scores.');
    else if (r) title(headline(r, name), story(r, p, name));
    put('main', `result:${p.round}:${p.topic}:${over}:${p.gone.map(Number).join('')}`, () => {
      if (!r) return [scoreList(players, p, { me })];
      const word = wordOf(p.topic, r.secret);
      const card = h('div', { class: `bi-reveal${r.townWins ? ' caught' : ''}` }, r.townWins ? runs() : null, h('small', { text: 'The word was' }), fit(h('b', { text: word }), word, 'syne'));
      card.style.setProperty('--c', strokeColor(Math.floor(r.secret / 4)));
      return [card, scoreList(players, p, { delta, me })];
    });
    put('side', `after:${p.round}:${p.topic}:${over}`, () => {
      if (!r || over) return [];
      const rows = live(p).filter((s) => r.votes.includes(s));
      rows.sort((a, b) => r.votes.filter((x) => x === b).length - r.votes.filter((x) => x === a).length || a - b);
      return [
        h('h4', { text: 'Who voted for whom' }),
        rows.length
          ? h('ul', { class: 'bi-ballots' }, ...rows.map((s) => h('li', { class: r.blenders.includes(s) ? 'odd' : '' }, h('b', { text: name(s) }), r.blenders.includes(s) ? h('em', { text: 'Blender' }) : null, h('span', { text: `from ${names(r.votes.flatMap((t, v) => (t === s ? [v] : [])))}` }))))
          : note('Nobody voted.'),
        p.spoken || !p.clues.length ? null : h('h4', { text: 'The clues' }),
        p.spoken || !p.clues.length ? null : wall(p, players, { me }),
      ];
    });
    if (over) return put('foot', 'over', () => []);
    const end = live(p).length < MIN_LIVE || (p.round >= p.rounds && !r?.void);
    nextButton(end ? 'Final scores' : r?.void ? 'Play this round again' : 'Next round', p, mine, shared);
  }

  return {
    update(view, viewer, canAct) {
      last = { view, viewer, canAct };
      render(view, viewer, canAct);
    },
    destroy() {
      peek.destroy();
      scr.destroy();
    },
  };
}
