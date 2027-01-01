/**
 * Werewolf UI, "Paper Village". The sky on top, the player's card, the village (one house per player) and one or two buttons.
 * At night every living player has the same screen, the same buttons and the same sounds: choose a house, read your card, go to
 * sleep. Whatever depends on a role is only inside the card, which is open only while it is held; the host never refuses a choice.
 * Pass & play: cards, night and votes in private (the shell's curtain), everything else on the shared screen (viewer null).
 * Parts are only rebuilt when their key changes, so that holding the card, choices and scrolling survive updates.
 */
import { bigButton, buttonRow, note, PartyScreen } from '../../party/kit';
import { sfx } from '../../shell/sfx';
import { h, type Child } from '../../ui/dom';
import { needed, PeekCard, shortList, tally } from '../_secret/secret';
import type { GameUI, Seat, UICtx } from '../types';
import { art, KEYHOLE, roleMark, Sky } from './art';
import { HUNTER, NONE, SKIP, type WWAction, type WWPriv, type WWPub, type WWSettings, type WWView } from './engine';
import { guide, guideSeen } from './guide';
import { LINES, NIGHTFALL, NIGHT_SIGNS, WIN_LINES } from './lines';
import { play } from './sounds';
import { Village, type HouseState } from './village';
import { aRole, cardFace, ROLE_INFO, setupList, voteGroups, voteLine } from './words';

/** Above this many players the dead move to the end of the village. */
const TOWN = 16;

export function createUI(ctx: UICtx<WWAction, WWSettings>): GameUI<WWPub, WWPriv> {
  const players = ctx.players;
  const pass = ctx.mode === 'pass';
  // A name stays in one piece when a sentence wraps.
  const name = (s: Seat): string => (players[s]?.name ?? '?').replace(/\s+/g, '\u00a0');
  const scr = new PartyScreen(ctx.mount, { className: `ww${pass ? ' ww-pass' : ''}` });
  ctx.mount.classList.add('ww-stage');
  scr.countdown.onLow = () => play('tock');
  const sky = new Sky();
  const village = new Village(players);
  const voice = ctx.settings.narrate && typeof window !== 'undefined' && 'speechSynthesis' in window && (pass || ctx.localSeats.includes(0));

  let last: { view: WWView; viewer: Seat | null; canAct: boolean } | null = null;
  let sel: Seat | null = null;
  let message = '';
  let phaseKey = '';
  let screenKey = '';
  /** What happens is only acted out for people who were there, not after a reload. */
  let fresh = false;
  let lastPick = NONE;
  let guideEl: HTMLElement | null = null;

  const coverText = h('small', { text: 'Hold to look' });
  let faceEl: HTMLElement | null = null;
  const card = new PeekCard({
    label: 'Your card. Hold to look, let go to close.',
    cover: () => h('span', { class: 'ww-card-cover' }, art('ww-keyhole', KEYHOLE), h('span', {}, h('b', { text: 'Your card' }), coverText)),
    face: () => {
      faceEl = h('span', { class: 'ww-card-face' });
      fillFace();
      return faceEl;
    },
    onLook: () => rerender(),
    onToggle: (open) => {
      if (!open) faceEl = null;
      play('paper');
    },
  });

  function fillFace(): void {
    const v = last?.view;
    const me = last?.viewer ?? null;
    if (!faceEl || !v?.priv || me === null) return;
    const f = cardFace(v.pub, v.priv, me, name);
    faceEl.replaceChildren(h('span', { class: 'ww-face-head' }, roleMark(f.role), h('b', { text: f.title })), ...f.lines.map((t) => h('span', { class: 'ww-face-line', text: t })));
  }

  const ticker = setInterval(moveOrb, 1000);
  function moveOrb(): void {
    const p = last?.view.pub;
    if (!p) return;
    if (p.timer && scr.countdown.left > 0) sky.progress(1 - scr.countdown.left / p.timer.limitMs);
    else if (p.phase === 'night' && pass) sky.progress(p.asleep / Math.max(1, living(p).length));
    else sky.progress(p.phase === 'day' ? 1 : 0.5);
  }

  const rerender = (): void => {
    if (last) render(last.view, last.viewer, last.canAct);
  };
  const act = (a: WWAction, seat?: Seat): void => {
    message = '';
    ctx.act(a, seat);
  };

  const keys = { p: '', b: '', f: '' };
  const put = (slot: 'p' | 'b' | 'f', key: string, build: () => Child[]): void => {
    if (keys[slot] === key) return;
    keys[slot] = key;
    const nodes = build();
    if (slot === 'p') scr.setPrompt(...nodes);
    else if (slot === 'b') scr.setBody(...nodes);
    else scr.setFooter(...nodes);
  };
  const button = (text: string, run: () => void, variant: 'primary' | 'ghost' | 'danger' = 'primary', off = false): HTMLButtonElement => bigButton(text, run, { variant, disabled: off });
  const hint = (text: string): HTMLElement => h('p', { class: 'ww-hint', text });

  const living = (p: WWPub): Seat[] => players.map((x) => x.seat).filter((s) => p.alive[s]);

  // ---- the narrator -------------------------------------------------------------------------------

  function newsLines(p: WWPub): { text: string; role: string }[] {
    return p.news.map((e) => {
      const line = LINES[e.k][e.f % LINES[e.k].length]!(e.s >= 0 ? name(e.s) : '', e.by >= 0 ? name(e.by) : '');
      const r = e.s >= 0 ? p.roles[e.s]! : -1;
      return { text: line, role: e.s < 0 ? '' : r >= 0 ? `${name(e.s)} was ${aRole(r)}.` : `The role of ${name(e.s)} stays secret.` };
    });
  }
  const tale = (p: WWPub, more: Child[] = []): HTMLElement =>
    h('section', { class: `ww-tale${fresh ? ' fresh' : ''}`, attrs: { 'aria-live': 'polite' } }, ...newsLines(p).map((l) => h('p', {}, l.text, l.role ? h('b', { text: ` ${l.role}` }) : null)), ...more);

  function speak(text: string): void {
    if (!voice || sfx.muted) return;
    try {
      const u = new SpeechSynthesisUtterance(text);
      u.rate = 0.92;
      u.pitch = 0.85;
      u.volume = sfx.volume;
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(u);
    } catch {
      /* no voice: the text is on the screen anyway */
    }
  }

  /** Sounds and voice when a phase starts: the same on every phone. */
  function announce(p: WWPub): void {
    const all = newsLines(p).flatMap((l) => [l.text, l.role]).filter(Boolean).join(' ');
    const newest = p.news[p.news.length - 1]?.k;
    switch (p.phase) {
      case 'night':
        play('nightfall');
        return speak(NIGHTFALL[p.day % NIGHTFALL.length]!);
      case 'dawn':
        play('toll');
        return speak(all);
      case 'hunter':
        if (p.news.some((e) => e.k === 'killed') && !pass) play('toll');
        else play('bell');
        return speak(`${pass ? '' : all} ${name(p.hunter ?? 0)} was the hunter, and takes aim.`);
      case 'day':
        play(newest === 'shot' ? 'arrow' : p.news.some((e) => e.k === 'killed') ? 'toll' : 'morning');
        return speak(all);
      case 'vote':
        return play('bell');
      case 'verdict':
        play(newest === 'shot' ? 'arrow' : newest === 'voted' ? 'toll' : 'lantern');
        return speak(all);
      case 'over':
        play(p.winner === 'wolves' ? 'howl' : 'bell');
        return speak(WIN_LINES[p.winner === 'wolves' ? 'wolves' : 'village']);
    }
  }

  // ---- the village ----------------------------------------------------------------------------------

  function paintVillage(p: WWPub, viewer: Seat | null, label: string, extra: (s: Seat) => Partial<HouseState> = () => ({}), first: readonly Seat[] = [], walk = false): void {
    let order = players.map((x) => x.seat);
    if (players.length > TOWN) order = [...order.filter((s) => p.alive[s]), ...order.filter((s) => !p.alive[s])];
    if (first.length) order = [...first, ...order.filter((s) => !first.includes(s))];
    const fell = new Set(p.news.filter((e) => e.k !== 'left' && e.s >= 0).map((e) => e.s));
    village.update(
      label,
      order.map((s) => {
        const r = p.roles[s]!;
        return {
          seat: s,
          lit: p.alive[s]!,
          dying: fell.has(s),
          me: s === viewer && !pass,
          tag: r >= 0 ? ROLE_INFO[r]!.name.toLowerCase() : p.alive[s] ? '' : p.gone[s] ? 'left' : 'out',
          ...extra(s),
        };
      }),
      walk && fresh,
    );
  }

  const choose = (only: (s: Seat) => boolean): void => {
    village.onTap = (s) => {
      if (!only(s)) return;
      sel = s;
      message = '';
      ctx.sound('click');
      rerender();
    };
  };

  // ---- phases ---------------------------------------------------------------------------------------

  function render(view: WWView, viewer: Seat | null, canAct: boolean): void {
    const { pub: p, priv } = view;
    const first = phaseKey === '';
    const pk = `${p.day}:${p.phase}:${p.phase === 'verdict' ? p.news.length : ''}`;
    if (pk !== phaseKey) {
      phaseKey = pk;
      fresh = !first;
      if (!first || p.phase === 'roles') announce(p);
    }
    const sk = `${pk}:${viewer ?? 'all'}`;
    if (sk !== screenKey) {
      screenKey = sk;
      sel = null;
      message = '';
      lastPick = NONE;
      keys.p = keys.b = keys.f = '';
      scr.body.scrollTop = 0;
      village.onTap = () => undefined;
    }
    if (sel !== null && !p.alive[sel]) sel = null;
    card.reset(`${sk}:${priv?.pick ?? ''}`);
    fillFace();
    // The paper slides at dusk and dawn, not when the screen first appears.
    ctx.mount.classList.toggle('move', !first);
    ctx.mount.dataset.sky = p.phase === 'roles' || p.phase === 'night' || (p.phase === 'over' && p.winner === 'wolves') ? 'night' : 'day';
    scr.el.dataset.phase = p.phase;
    // Nothing to hurry for while everybody reads.
    scr.countdown.lowSec = p.phase === 'verdict' || p.phase === 'dawn' ? 0 : 10;
    scr.countdown.sync(p.timer ? p.timer.n : null, p.timer?.limitMs ?? 0);
    moveOrb();

    const shared = pass && viewer === null;
    const alive = viewer !== null && p.alive[viewer] === true;
    const holder = viewer !== null && priv !== null && p.phase !== 'over' && p.phase !== 'hunter';
    put('p', `${holder}`, () => [sky.el, holder ? card.el : null]);
    coverText.textContent = p.phase === 'night' && priv?.done === false && priv.pick !== NONE && !card.looked ? 'Hold to read what came of it' : 'Hold to look';

    switch (p.phase) {
      case 'roles':
        return renderRoles(p, viewer, priv);
      case 'night':
        return alive && priv ? renderNight(p, priv, viewer) : renderNightOut(p, viewer);
      case 'day':
        return renderDay(p, viewer, alive && canAct, shared);
      case 'vote':
        return renderVote(p, priv, viewer, alive);
      case 'hunter':
        return renderHunter(p, viewer);
      case 'dawn':
      case 'verdict':
        return renderVerdict(p, priv, viewer, alive, shared);
      case 'over':
        return renderOver(p);
    }
  }

  function renderRoles(p: WWPub, viewer: Seat | null, priv: WWPriv | null): void {
    const here = players.map((x) => x.seat).filter((s) => !p.gone[s]);
    const todo = here.filter((s) => !p.seen[s]);
    sky.say('Dusk', 'Who lives here?');
    scr.setHeader(`${here.length - todo.length} of ${here.length} ready`);
    paintVillage(p, viewer, 'The village', (s) => ({ tag: p.gone[s] ? 'left' : p.seen[s] ? 'ready' : '' }));
    const mine = viewer !== null && priv !== null;
    const teach = mine && !guideSeen();
    put('b', `${teach}`, () => [
      teach ? (guideEl ??= guide(() => ((guideEl = null), (keys.b = ''), rerender()))) : h('section', { class: 'ww-tale' }, h('p', {}, 'In this village live ', h('b', { text: `${setupList(p.setup)}.` }), ' Nobody knows who is who.')),
      village.el,
    ]);
    const seen = viewer !== null && p.seen[viewer] === true;
    put('f', `${mine}:${seen ? todo.join() : card.looked}`, () =>
      !mine ? [] : seen ? [note(`Waiting for ${shortList(todo.map(name))}`)] : [button(!card.looked ? 'Hold your card first' : pass ? 'Done: pass the phone on' : 'I know who I am', () => act({ t: 'seen' }), 'primary', !card.looked)],
    );
  }

  function renderNight(p: WWPub, q: WWPriv, me: Seat): void {
    const pick = q.pick ?? NONE;
    const done = q.done === true;
    if (lastPick >= 0 && pick === NONE && !p.alive[lastPick]) {
      message = `${name(lastPick)} left the village. Choose another house.`;
      sel = null;
    }
    lastPick = pick;
    const to = sel !== null && sel !== pick ? sel : null;
    sky.say(`Night ${p.day}`, NIGHT_SIGNS[p.day % NIGHT_SIGNS.length]!);
    scr.setHeader(`${p.asleep} of ${living(p).length} asleep`);
    choose((s) => p.alive[s] === true);
    const mark = to ?? pick;
    paintVillage(p, me, 'Choose a house', (s) => ({ tap: !done && p.alive[s], on: s === mark, ...(pass && s === me ? { me: true } : {}) }));
    // The same words for every role: nothing here may depend on what the card says.
    const text = done ? 'You are asleep. The night ends when everybody is, or when the time is up.' : message || (pick === NONE ? 'Choose a house. Your own means you stay home.' : card.looked ? 'You may choose again until you go to sleep.' : 'Now hold your card and read what came of it.');
    put('b', text, () => [hint(text), village.el]);
    put('f', `${to}:${pick}:${done}:${card.looked}`, () => {
      if (done) return [button('Asleep', () => undefined, 'primary', true)];
      if (to !== null) return [button(to === me ? 'Stay home' : `Go to ${name(to)}`, () => (play('knock'), act({ t: 'night', target: to })))];
      if (pick === NONE) return [button('Choose a house', () => undefined, 'primary', true)];
      return [button(!card.looked ? 'Read your card first' : pass ? 'Sleep, and pass the phone on' : 'Go to sleep', () => (play('sleep'), act({ t: 'done' })), 'primary', !card.looked)];
    });
  }

  function renderNightOut(p: WWPub, viewer: Seat | null): void {
    sky.say(`Night ${p.day}`, NIGHT_SIGNS[p.day % NIGHT_SIGNS.length]!);
    scr.setHeader(`${p.asleep} of ${living(p).length} asleep`);
    paintVillage(p, viewer, 'The village');
    put('b', 'out', () => [hint(viewer === null ? 'The village sleeps. You are watching.' : 'You are out of the game. Watch, and keep quiet.'), village.el]);
    put('f', 'out', () => []);
  }

  function renderDay(p: WWPub, viewer: Seat | null, acts: boolean, shared: boolean): void {
    const lv = living(p);
    const by = (s: Seat): Seat[] => lv.filter((q) => p.nom[q] === s);
    const ready = lv.filter((s) => p.ready[s]).length;
    const need = needed(lv.length, 1 / 2);
    const up = shared && !p.timer;
    sky.say(`Day ${p.day}`, up ? 'Time is up' : 'Time to talk');
    scr.setHeader(up ? 'The bell has rung' : shared ? 'Talk it over' : `${ready} of ${need} ready to vote`);
    const mine = viewer !== null ? p.nom[viewer]! : -1;
    village.onTap = (s) => {
      if (shared) {
        // At one table it does not matter who accuses: the phone notes it for somebody who is still free.
        const from = by(s)[0] ?? lv.find((q) => q !== s && p.nom[q] === -1);
        if (from === undefined) return;
        play('lantern');
        return act({ t: 'nominate', target: by(s).length ? -1 : s }, from);
      }
      if (!acts || s === viewer) return;
      play('lantern');
      act({ t: 'nominate', target: s === mine ? -1 : s });
    };
    paintVillage(p, viewer, 'The village by day', (s) => {
      const k = by(s).length;
      return { tap: p.alive[s] && (shared || (acts && s !== viewer)), on: shared ? k > 0 : mine === s, lanterns: k, lanternText: k ? `${k} accuse` : '', ...(k ? { tag: 'accused' } : {}) };
    });
    const text = shared ? 'Tap everyone who should stand trial. With nobody accused, you can vote for anyone.' : acts ? 'Tap a house to accuse. Tap it again to take it back.' : viewer === null ? 'The village is talking.' : 'You are out of the game. Watch, and keep quiet.';
    const loss = p.news.length > 0;
    put('b', `${JSON.stringify(p.news)}:${text}`, () => [loss ? tale(p) : null, hint(text), village.el]);
    const on = viewer !== null && p.ready[viewer] === true;
    put('f', `${acts}:${on}:${shared}:${lv[0]}`, () => {
      if (shared) return [button('Start the vote', () => act({ t: 'ready', on: true }, lv[0]))];
      return acts ? [button(on ? 'Keep talking' : 'Ready to vote', () => act({ t: 'ready', on: !on }), on ? 'ghost' : 'primary')] : [];
    });
  }

  function renderVote(p: WWPub, q: WWPriv | null, viewer: Seat | null, alive: boolean): void {
    const lv = living(p);
    const voted = lv.filter((s) => p.voted[s]).length;
    const mine = alive && viewer !== null && !p.voted[viewer];
    const trial = p.cands.length < lv.length;
    sky.say('The vote', trial ? (p.cands.length === 1 ? `${name(p.cands[0]!)} stands trial` : `${p.cands.length} stand trial`) : 'Anyone may be banished');
    scr.setHeader(`${voted} of ${lv.length} voted`);
    choose((s) => mine && s !== viewer && p.cands.includes(s));
    if (sel !== null && !p.cands.includes(sel)) sel = null;
    const my = q?.vote ?? NONE;
    paintVillage(
      p,
      viewer,
      mine ? 'Choose who to banish' : 'The village votes',
      (s) => ({ tap: mine && s !== viewer && p.cands.includes(s), dim: trial && !p.cands.includes(s), on: mine ? s === sel : s === my, ...(p.alive[s] ? { tag: p.cands.includes(s) && trial ? 'accused' : p.voted[s] ? 'voted' : '' } : {}) }),
      trial ? p.cands : [],
    );
    const rule = p.majority ? `${needed(lv.length, 1 / 2)} of ${lv.length} votes banish. A tie banishes nobody.` : 'The most votes banish. A tie banishes nobody.';
    const alone = viewer !== null && p.cands.every((c) => c === viewer);
    const told = !alive || mine ? '' : alone ? 'Only you stand trial, so you have no vote. ' : my >= 0 ? `You voted for ${name(my)}. ` : 'You voted for nobody. ';
    put('b', `${told}${rule}${p.cands.join()}`, () => [hint(told + rule), village.el]);
    put('f', `${mine}:${sel}`, () => {
      if (!mine) return [];
      const to = sel;
      return [buttonRow(button('Nobody', () => act({ t: 'vote', target: SKIP }), 'ghost'), button(to === null ? 'Choose a house' : `Vote for ${name(to)}`, () => to !== null && (play('lantern'), act({ t: 'vote', target: to })), 'primary', to === null))];
    });
  }

  function renderHunter(p: WWPub, viewer: Seat | null): void {
    const hs = p.hunter ?? 0;
    const mine = viewer === hs;
    sky.say('The last arrow', `${mine ? 'You take' : `${name(hs)} takes`} aim`);
    scr.setHeader(`${name(hs)} was the hunter`);
    choose((s) => mine && p.alive[s] === true);
    paintVillage(p, viewer, mine ? 'Choose who to shoot' : 'The village', (s) => ({ tap: mine && p.alive[s], on: mine && s === sel }));
    const text = mine ? 'You are out, but one arrow is left. Choose who goes with you.' : `${name(hs)} may take one player along.`;
    put('b', text, () => [pass ? null : tale(p), hint(text), village.el]);
    put('f', `${mine}:${sel}`, () => {
      if (!mine) return [];
      const to = sel;
      return [buttonRow(button('Do not shoot', () => act({ t: 'shoot', target: SKIP }), 'ghost'), button(to === null ? 'Choose a house' : `Shoot ${name(to)}`, () => to !== null && act({ t: 'shoot', target: to }), 'primary', to === null))];
    });
  }

  function renderVerdict(p: WWPub, q: WWPriv | null, viewer: Seat | null, alive: boolean, shared: boolean): void {
    const shot = p.news.some((e) => e.k === 'shot' || e.k === 'noshot');
    const dawn = p.phase === 'dawn';
    const votes = dawn || shot ? null : p.lastVotes;
    const out = p.news.find((e) => e.k === 'voted')?.s ?? -1;
    sky.say(dawn ? 'Dawn' : shot ? 'The last arrow' : 'The verdict', dawn ? 'The village wakes up' : out >= 0 && !shot ? `${name(out)} must go` : shot ? 'The day is over' : 'Nobody must go');
    scr.setHeader(`Day ${p.day}`);
    const counts = votes ? tally(p.n, votes, players.map((x) => x.seat)).counts : null;
    const groups = votes ? voteGroups(votes, (s) => p.alive[s] === true || s === out) : [];
    const hit = groups.filter((g) => g.target >= 0).map((g) => g.target);
    paintVillage(p, viewer, 'The village', (s) => ({ lanterns: counts?.[s] ?? 0, lanternText: counts?.[s] ? `${counts[s]} ${counts[s] === 1 ? 'vote' : 'votes'}` : '' }), players.length > 9 ? hit : [], true);
    const waits = viewer !== null && q?.r === HUNTER && viewer === out && !p.gone[viewer] && !shot;
    put('b', `${JSON.stringify([p.news, p.roles, votes])}:${waits}`, () => [
      tale(p, [votes ? h('p', { class: 'ww-count', text: voteLine(votes, p.lastOf, out, p.majority, name) }) : null, waits ? h('p', { class: 'ww-count', text: 'You are the hunter: your last arrow comes next.' }) : null]),
      village.el,
      groups.length ? h('ul', { class: 'ww-groups' }, ...groups.map((g) => h('li', {}, h('b', { text: g.target < 0 ? 'Nobody' : name(g.target) }), h('span', { text: `${g.voters.length}` }), h('p', { text: shortList(g.voters.map(name), 99) })))) : null,
    ]);
    const first = living(p)[0];
    put('f', `${alive}:${shared}:${first}`, () => (alive || shared ? [button('Go on', () => act({ t: 'next' }, shared ? first : undefined))] : []));
  }

  function renderOver(p: WWPub): void {
    const wolves = p.winner === 'wolves';
    sky.say(wolves ? 'The wolves win' : 'The village wins', '');
    scr.setHeader('The end');
    const votes = p.news.some((e) => e.k === 'voted') ? p.lastVotes : null;
    const counts = votes ? tally(p.n, votes, players.map((x) => x.seat)).counts : null;
    paintVillage(p, null, 'Who was who', (s) => ({ lanterns: counts?.[s] ?? 0 }), [], true);
    put('b', 'over', () => [tale(p, [h('p', { class: 'ww-count', text: WIN_LINES[wolves ? 'wolves' : 'village'] })]), village.el]);
    put('f', 'over', () => []);
  }

  return {
    update(view, viewer, canAct) {
      last = { view, viewer, canAct };
      render(view, viewer, canAct);
    },
    destroy() {
      clearInterval(ticker);
      card.destroy();
      if (voice) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          /* ignore */
        }
      }
      ctx.mount.classList.remove('ww-stage', 'move');
      delete ctx.mount.dataset.sky;
      scr.destroy();
    },
  };
}
