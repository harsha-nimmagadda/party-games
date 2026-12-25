/**
 * Forbidden Words UI, "Red Tape". Who sees what:
 *  - describer: the open file, Skip / Got it;
 *  - watchers (the other team): the same file and the big red button;
 *  - the describer's teammates and spectators: a shut folder, the clock, the score and the finished words;
 *  - pass & play (shared screen, viewer null): the file comes from the public view. The describer holds the phone and
 *    presses Skip / Got it, a watcher next to them presses BUZZ; the buttons say so.
 * What happened to the last card is stamped on the strip above the word, which has its own space: it never covers the
 * next word. Buttons are made once and re-attached, so a tap is never lost to a re-render.
 */
import { avatar, bigButton, Countdown } from '../../party/kit';
import { h, type Child } from '../../ui/dom';
import type { GameUI, Seat, UICtx } from '../types';
import { stamp, teamLabel, teamMark } from './art';
import { CARDS } from './cards';
import { roundText, SUB_MS, whyText, type FWAction, type FWPriv, type FWPub, type FWSettings, type FWView, type LogEntry } from './engine';
import { caseFile } from './results';
import { play } from './sounds';
import { TEAMS } from './teams';

type Role = 'shared' | 'spec' | 'desc' | 'opp' | 'mate';

/** A new file is up: ignore a second tap that was meant for the last one. */
const TAP_GUARD_MS = 450;
const last = <T>(a: T[]): T | undefined => a[a.length - 1];
const signed = (n: number): string => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');
const sizeOf = (w: string): string => (w.length > 15 ? ' xl' : w.length > 10 ? ' l' : '');

export function createUI(ctx: UICtx<FWAction, FWSettings>): GameUI<FWPub, FWPriv> {
  const players = ctx.players;
  const name = (s: Seat): string => players[s]?.name ?? '?';
  const shared = ctx.mode === 'pass';
  const team = (t: number): string => TEAMS[t]!.name;

  let cur: { pub: FWPub; priv: FWPriv | null; viewer: Seat | null; role: Role } | null = null;
  let mainKey = '';
  let cardKey = '';
  let cardSince = 0;
  let subKey = '';
  let subSince = 0;
  let wasHeld = false;
  let lastTurnKey = '';
  let lastK = -1;
  let timers: ReturnType<typeof setTimeout>[] = [];
  let pressTimer: ReturnType<typeof setTimeout> | null = null;

  // ---- frame ----
  const cd = new Countdown();
  cd.onLow = () => play('tick');
  const round = h('span', { class: 'fw-round' });
  const phase = h('span', { class: 'fw-phase' });
  const tape = h('i', { class: 'fw-tape-strip' });
  const tapeRow = h('div', { class: 'fw-tape' }, h('span', { class: 'fw-tape-track' }, tape), cd.el);
  const plates = [0, 1].map((t) => {
    const score = h('b');
    const role = h('small');
    const el = h('div', { class: 'fw-plate' }, teamMark(t), h('span', { class: 'fw-plate-n' }, h('span', { text: team(t) }), role), score);
    el.style.setProperty('--tc', TEAMS[t]!.color);
    return { el, score, role };
  });
  const main = h('div', { class: 'fw-main' });
  const foot = h('div', { class: 'fw-foot' });
  // "pk-head": the shell hides its own status line when the game shows round and phase itself.
  const root = h('div', { class: 'fw' }, h('div', { class: 'fw-top pk-head' }, h('div', { class: 'fw-line' }, round, phase), tapeRow), h('div', { class: 'fw-plates' }, ...plates.map((p) => p.el)), main, foot);
  ctx.mount.replaceChildren(root);
  const tapeTimer = setInterval(() => syncTape(), 250);

  let tapeN = -1;
  function syncTape(): void {
    const t = cur?.pub.timer;
    if (!t || !cur) return;
    // While a turn waits for its describer the tape shows the turn time still to play.
    const frac = Math.max(0, Math.min(1, cd.left / t.limitMs));
    if (t.n !== tapeN) {
      tapeN = t.n;
      tape.style.transition = 'none';
    } else tape.style.transition = '';
    tape.style.transform = `translateX(${((frac - 1) * 100).toFixed(2)}%)`;
  }

  // ---- buttons (made once) ----
  const cardK = (): number => cur?.priv?.k ?? cur?.pub.pc?.k ?? cur?.pub.k ?? 0;
  const seat = (s: Seat): Seat | undefined => (shared ? s : undefined);
  const firstLive = (pub: FWPub, t: number, after = -1): Seat | undefined => {
    const all = players.map((p) => p.seat).filter((i) => pub.teams[i] === t && !pub.gone[i] && i !== after);
    return all.find((i) => i > after) ?? all[0];
  };
  const act = (a: FWAction, s: Seat | undefined): void => ctx.act(a, s === undefined ? undefined : seat(s));

  const startBtn = bigButton('Start the clock', () => cur && act({ t: 'start' }, cur.pub.describer), { variant: 'primary' });
  const subBtn = h('button', {
    class: 'btn fw-sub',
    attrs: { type: 'button' },
    on: { click: () => cur && act({ t: 'sub' }, shared ? firstLive(cur.pub, cur.pub.team, cur.pub.describer) : undefined) },
  });
  const describe = (t: 'got' | 'skip'): void => {
    if (!cur || performance.now() - cardSince < TAP_GUARD_MS) return;
    act({ t, k: cardK() }, cur.pub.describer);
  };
  const gotBtn = bigButton('Got it', () => describe('got'), { variant: 'good' });
  const skipBtn = bigButton('Skip', () => describe('skip'));
  const nextBtn = bigButton('Next turn', () => cur && act({ t: 'next' }, cur.pub.describer), { variant: 'primary' });
  const buzzSub = h('small');
  const buzzBtn = h(
    'button',
    { class: 'fw-buzz', attrs: { type: 'button', 'aria-label': 'Buzz: a forbidden word was said' }, on: { click: () => cur && act({ t: 'buzz', k: cardK() }, firstLive(cur.pub, 1 - cur.pub.team)) } },
    h('span', { class: 'fw-buzz-ring' }, h('span', { class: 'fw-buzz-dome' }, h('b', { text: 'Buzz' }))),
    buzzSub,
  );

  function setBtn(b: HTMLElement, text: string, sub?: string): void {
    b.querySelector('.big-main')!.textContent = text;
    let s = b.querySelector('.big-sub');
    if (!sub) return s?.remove();
    if (!s) b.append((s = h('span', { class: 'big-sub' })));
    s.textContent = sub;
  }

  const later = (ms: number, f: () => void): void => void timers.push(setTimeout(f, ms));

  /** The button stays down while it is dead, and pops up when it is live. */
  function syncBuzz(): void {
    if (!cur || cur.pub.phase !== 'turn') return;
    const { pub, viewer } = cur;
    const fresh = isFresh();
    const left = pub.hold - (performance.now() - cardSince);
    const out = viewer !== null && pub.out === viewer;
    const held = !fresh || left > 0;
    if (wasHeld && !held && !out && (cur.role === 'opp' || shared)) play('armed');
    wasHeld = held;
    buzzBtn.disabled = held || out;
    buzzBtn.classList.toggle('down', held || out);
    buzzSub.textContent = out ? 'Your last buzz. Sit this one out.' : held ? 'New file, hands off…' : shared ? `${team(1 - pub.team)} press here` : 'Press when you hear a slip';
  }

  // ---- pieces ----
  const isFresh = (): boolean => !!cur && (shared ? !!cur.pub.pc : !!cur.priv && cur.priv.k === cur.pub.k);

  /** What became of the last card. Always there, so nothing moves when a stamp lands. */
  function lastStrip(pub: FWPub): HTMLElement {
    const e = last(pub.log);
    if (!e) return h('div', { class: 'fw-last' }, h('span', { class: 'fw-last-w', text: 'File 1' }));
    const by = e[1] === 2 && !shared && pub.buzz.by >= 0 ? `, by ${name(pub.buzz.by)}` : '';
    return h('div', { class: `fw-last r${e[1]}` }, stamp(e[1], 'hit'), h('span', { class: 'fw-last-w', text: `${CARDS[e[0]]?.w ?? '?'}${by}` }), e[2] !== 0 ? h('b', { text: signed(e[2]) }) : null);
  }

  function file(pub: FWPub, c: number | undefined, label: string): HTMLElement {
    const cd0 = c === undefined ? undefined : CARDS[c];
    return h(
      'article',
      { class: 'fw-file' },
      lastStrip(pub),
      h('p', { class: 'fw-file-label', text: cd0 ? label : 'Fetching the next file…' }),
      h('h3', { class: `fw-word${sizeOf(cd0?.w ?? '')}`, text: cd0?.w ?? '…' }),
      h('ul', { class: 'fw-bars', attrs: { 'aria-label': 'Forbidden words' } }, ...(cd0?.f ?? []).map((f) => h('li', { text: f }))),
    );
  }

  function slips(log: LogEntry[], opts: { newest?: boolean; none: string }): HTMLElement {
    if (log.length === 0) return h('p', { class: 'fw-note', text: opts.none });
    const rows = log.map(([c, r, p]) => h('li', { class: `fw-slip r${r}` }, h('span', { class: 'fw-slip-w', text: CARDS[c]?.w ?? '?' }), stamp(r), h('b', { text: p === 0 ? '' : signed(p) })));
    if (opts.newest) rows.reverse()[0]!.classList.add('new');
    else rows.forEach((r, i) => r.style.setProperty('--d', `${Math.min(i, 10) * 50}ms`));
    return h('ol', { class: `fw-slips${opts.newest ? '' : ' in'}` }, ...rows);
  }

  function tally(pub: FWPub): HTMLElement {
    const skips = pub.skipMode === 'limited' ? `${pub.skipsLeft ?? 0} skip${pub.skipsLeft === 1 ? '' : 's'} left` : pub.skipMode === 'penalty' ? 'A skip costs 1 point' : 'Free skips';
    return h('p', { class: 'fw-tally' }, h('span', { text: `${pub.got} cleared` }), h('span', { text: `${pub.buzzed} buzzed` }), h('span', { text: skips }));
  }

  function rosters(pub: FWPub): HTMLElement {
    return h(
      'div',
      { class: 'fw-rosters' },
      ...[0, 1].map((t) => {
        const list = players.filter((p) => pub.teams[p.seat] === t);
        const el = h(
          'section',
          { class: 'fw-roster' },
          h('h4', null, teamLabel(t)),
          h(
            'ul',
            null,
            ...list.map((p) => {
              const tag = pub.gone[p.seat] ? 'left' : p.seat === pub.describer ? 'describes' : !shared && p.seat === ctx.localSeats[0] ? 'you' : '';
              const li = h('li', { class: `${pub.gone[p.seat] ? 'gone' : ''}${p.seat === pub.describer ? ' desc' : ''}` }, avatar(p.name, p.seat, 'sm', TEAMS[t]!.color), h('span', { text: p.name }), tag ? h('em', { text: tag }) : null);
              return li;
            }),
          ),
        );
        el.style.setProperty('--tc', TEAMS[t]!.color);
        return el;
      }),
    );
  }

  /** News since the last turn: people moved, describers who did not come, time left after an interruption. */
  function notices(pub: FWPub): Child[] {
    const out: string[] = [];
    if (pub.log.length > 0 || pub.leftMs < pub.secs * 1000) out.push(`The turn was interrupted. It goes on with ${Math.ceil(pub.leftMs / 1000)} seconds and a new file.`);
    if (pub.moved.length > 0) out.push(...pub.moved.map((s) => `${s === ctx.localSeats[0] && !shared ? 'You now play' : `${name(s)} now plays`} for the ${team(pub.teams[s]!)}, to keep two on each team.`));
    if (pub.noShows > 0) out.push(`Nobody pressed Start, so ${name(pub.describer)} is up instead.`);
    return out.map((t) => h('p', { class: 'fw-news', text: t }));
  }

  /** Swap the main area only when its content really changed (a re-render would replay the animations). */
  function setMain(key: string, make: () => Child[]): void {
    if (key === mainKey) return;
    mainKey = key;
    main.replaceChildren();
    for (const n of make()) if (n) main.append(n);
    main.scrollTop = 0;
  }
  function setFoot(...nodes: HTMLElement[]): void {
    foot.hidden = nodes.length === 0;
    if (nodes.length !== foot.children.length || nodes.some((n, i) => foot.children[i] !== n)) foot.replaceChildren(...nodes);
  }
  const descZone = h('div', { class: 'fw-zone fw-zone-d' });
  const buzzZone = h('div', { class: 'fw-zone fw-zone-b' }, buzzBtn);
  const descLabel = h('span', { class: 'fw-zone-l' });
  descZone.append(descLabel, h('div', { class: 'fw-pair' }, skipBtn, gotBtn));

  // ---- phases ----
  function ready(pub: FWPub, role: Role, viewer: Seat | null): void {
    const who = name(pub.describer);
    const mine = team(pub.team);
    const theirs = team(1 - pub.team);
    const text = {
      shared: `Hand ${who} the phone. The other ${mine} look away. One of the ${theirs} sits beside ${who}, thumb on the red button.`,
      desc: `Get the ${mine} to say the word. Nobody on your team may see your screen.`,
      mate: 'Shout your guesses. Only the describer and the other team see the file.',
      opp: `You see the file too. Hit the red button if ${who} says a forbidden word.`,
      spec: `The ${mine} guess, the ${theirs} listen for slips.`,
    }[role];
    setMain(`ready:${pub.turn}:${pub.describer}:${pub.gone.join()}:${pub.teams.join()}:${pub.noShows}:${role}:${viewer}`, () => [
      h(
        'article',
        { class: 'fw-file fw-memo' },
        h('p', { class: 'fw-file-label' }, teamLabel(pub.team), h('span', { text: `· ${Math.ceil(pub.leftMs / 1000)} seconds` })),
        h('h3', { class: `fw-word${sizeOf(who)}`, text: who }),
        h('p', { class: 'fw-memo-r', text: role === 'desc' ? 'You describe this turn' : 'describes this turn' }),
        h('p', { class: 'fw-memo-t', text }),
      ),
      ...notices(pub),
      rosters(pub),
    ]);
    const key = `${pub.turn}:${pub.describer}:${pub.timer?.n ?? 0}`;
    if (key !== subKey) {
      subKey = key;
      subSince = performance.now();
    }
    if (role === 'shared') {
      setBtn(startBtn, `I'm ${who}: start`, 'opens the first file');
      subBtn.textContent = `${who} is not here`;
      setFoot(startBtn, subBtn);
    } else if (role === 'desc') {
      setBtn(startBtn, 'Start the clock', 'opens the first file');
      setFoot(startBtn);
    } else if (role === 'mate') {
      const wait = SUB_MS + 300 - (performance.now() - subSince);
      if (wait > 0) {
        setFoot(waiting(`Waiting for ${who} to start`));
        later(wait, () => cur && render(cur, cur.viewer));
      } else {
        subBtn.textContent = `${who} is not here? I'll describe`;
        setFoot(subBtn);
      }
    } else setFoot(waiting(`Waiting for ${who} to start`));
  }
  const waitEl = h('p', { class: 'fw-wait' });
  function waiting(text: string): HTMLElement {
    waitEl.textContent = text;
    return waitEl;
  }

  function turn(pub: FWPub, priv: FWPriv | null, role: Role): void {
    const who = name(pub.describer);
    const mine = team(pub.team);
    const fresh = isFresh();
    const c = !fresh ? undefined : shared ? pub.pc?.c : priv?.c;
    const key = `turn:${pub.turn}:${pub.describer}:${pub.k}:${role}`;
    if (role === 'mate' || role === 'spec') {
      setMain(key, () => [
        h(
          'article',
          { class: 'fw-file fw-shut' },
          h('p', { class: 'fw-file-label', text: `File ${pub.k + 1} · ${role === 'mate' ? 'not for your eyes' : 'sealed'}` }),
          h('h3', { class: 'fw-word l', text: role === 'mate' ? 'Say it out loud!' : `The ${mine} guess` }),
          h('p', { class: 'fw-shut-w' }, h('b', { text: who }), ' is describing'),
        ),
        h('div', { class: 'fw-count' }, h('b', { text: String(pub.got) }), h('span', { text: pub.got === 1 ? 'word cleared this turn' : 'words cleared this turn' })),
        slips(pub.log, { newest: true, none: 'Finished words land here.' }),
      ]);
      setFoot();
      return;
    }
    setMain(`${key}:${c}`, () => [
      file(pub, c, role === 'opp' ? `${who} must not say` : shared ? `${mine}, look away!` : 'Describe this word'),
      role === 'opp' ? tally(pub) : null,
      shared ? null : h('p', { class: 'fw-hint', text: role === 'desc' ? 'Hide this from your team!' : `Listen to ${who}. Any word on the file is a slip.` }),
    ]);
    const canSkip = pub.skipMode !== 'limited' || (pub.skipsLeft ?? 0) > 0;
    gotBtn.disabled = !fresh;
    skipBtn.disabled = !fresh || !canSkip;
    setBtn(skipBtn, 'Skip', pub.skipMode === 'free' ? 'free' : pub.skipMode === 'penalty' ? 'costs 1 point' : canSkip ? `${pub.skipsLeft} left` : 'none left');
    setBtn(gotBtn, 'Got it', '+1 point');
    syncBuzz();
    if (shared) {
      descLabel.replaceChildren('In the hands of ', h('b', { text: who }));
      setFoot(descZone, buzzZone);
    } else if (role === 'desc') {
      descLabel.replaceChildren();
      setFoot(descZone);
    } else setFoot(buzzZone);
  }

  function review(pub: FWPub, viewer: Seat | null): void {
    const none = pub.log.length === 0;
    const reg = pub.rounds;
    setMain(`review:${pub.turn}`, () => [
      h(
        'article',
        { class: 'fw-file fw-memo fw-verdict' },
        h('p', { class: 'fw-file-label' }, teamLabel(pub.team)),
        h('h3', { class: 'fw-word', text: none ? 'No show' : `${signed(pub.delta)} ${Math.abs(pub.delta) === 1 ? 'point' : 'points'}` }),
        h('p', { class: 'fw-memo-t', text: none ? 'Nobody came to describe, so this turn is lost.' : `${name(pub.describer)}: ${pub.got} cleared, ${pub.skipped} skipped, ${pub.buzzed} buzzed.` }),
      ),
      none ? null : slips(pub.log, { none: '' }),
    ]);
    if (!shared && (viewer === null || pub.gone[viewer])) return setFoot();
    const ends = pub.team === 1;
    const lastRound = ends && reg !== null && pub.round >= reg && pub.scores[0] !== pub.scores[1];
    const target = ends && pub.target !== null && Math.max(...pub.scores) >= pub.target && pub.scores[0] !== pub.scores[1];
    setBtn(nextBtn, lastRound || target ? 'Close the case' : 'Next turn', lastRound || target ? 'see the result' : `${team(1 - pub.team)} describe`);
    setFoot(nextBtn);
  }

  function render(view: FWView, viewer: Seat | null): void {
    const { pub, priv } = view;
    timers.forEach(clearTimeout);
    timers = [];
    const role: Role = shared ? 'shared' : viewer === null ? 'spec' : viewer === pub.describer ? 'desc' : pub.teams[viewer] !== pub.team ? 'opp' : 'mate';
    cur = { pub, priv, viewer, role };

    const ck = `${pub.turn}:${pub.describer}:${pub.k}:${pub.phase}`;
    if (ck !== cardKey) {
      cardKey = ck;
      cardSince = performance.now();
      wasHeld = true;
    }
    if (pub.phase === 'turn') {
      for (const ms of [pub.hold, TAP_GUARD_MS]) {
        const left = ms - (performance.now() - cardSince);
        if (left > 0) later(left + 20, syncBuzz);
      }
    }

    // Sounds follow public facts only.
    const tk = `${pub.turn}:${pub.phase}:${pub.describer}`;
    if (tk !== lastTurnKey) {
      if (lastTurnKey || pub.phase === 'ready') play(pub.phase === 'turn' ? 'go' : pub.phase === 'ready' ? 'call' : 'over');
      if (pub.phase === 'turn') lastK = pub.k;
      lastTurnKey = tk;
    } else if (pub.phase === 'turn' && pub.k > lastK) {
      const r = last(pub.log)?.[1];
      play(r === 0 ? 'cleared' : r === 2 ? 'buzz' : 'skip');
      if (r === 2) buzzed(role);
      lastK = pub.k;
    }

    root.dataset.phase = pub.phase;
    root.dataset.role = role;
    round.textContent = roundText(pub);
    phase.textContent = pub.phase === 'over' ? 'Case closed' : pub.target !== null ? `first to ${pub.target}` : '';
    cd.sync(pub.timer ? pub.timer.n : null, pub.timer?.limitMs ?? 0);
    tapeRow.hidden = !pub.timer;
    tapeRow.classList.toggle('quiet', pub.phase !== 'turn');
    syncTape();
    plates.forEach((p, t) => {
      const on = pub.phase !== 'over' && pub.team === t;
      p.el.classList.toggle('on', on);
      p.score.textContent = String(pub.scores[t]);
      p.role.textContent = pub.phase === 'over' ? (pub.winner === t ? 'winner' : '') : on ? (pub.phase === 'review' ? 'described' : 'describe') : pub.phase === 'review' ? 'listened' : 'listen';
    });

    switch (pub.phase) {
      case 'ready':
        return ready(pub, role, viewer);
      case 'turn':
        return turn(pub, priv, role);
      case 'review':
        return review(pub, viewer);
      case 'over':
        setMain('over', () => [
          h(
            'article',
            { class: 'fw-file fw-memo' },
            h('p', { class: 'fw-file-label' }, pub.winner === 0 || pub.winner === 1 ? teamLabel(pub.winner) : 'Verdict'),
            h('h3', { class: 'fw-word l', text: pub.winner === 2 ? "It's a tie!" : `The ${team(pub.winner ?? 0)} win!` }),
            h('p', { class: 'fw-memo-t', text: whyText(pub) }),
          ),
          caseFile(pub, players),
        ]);
        setFoot();
    }
  }

  /** A buzz: the button goes down, the file jolts at its edge, the phone shakes. Nothing covers the next word. */
  function buzzed(role: Role): void {
    root.classList.remove('jolt');
    void root.offsetWidth;
    root.classList.add('jolt');
    if (pressTimer) clearTimeout(pressTimer);
    pressTimer = setTimeout(() => root.classList.remove('jolt'), 600);
    if (role === 'mate' || role === 'spec') return;
    try {
      if (navigator.userActivation?.hasBeenActive ?? true) navigator.vibrate?.(160);
    } catch {
      /* no vibration */
    }
  }

  return {
    update: render,
    destroy() {
      timers.forEach(clearTimeout);
      if (pressTimer) clearTimeout(pressTimer);
      clearInterval(tapeTimer);
      cd.destroy();
      root.remove();
    },
  };
}
