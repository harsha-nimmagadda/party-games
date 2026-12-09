/**
 * Werewolf UI (party kit). Every living player gets a night screen that looks the same from across the table
 * (pick someone, then "Done"), so phones and the pass-and-play order reveal nothing. Night is dark, day is bright
 * (CSS only). Optional narrator voice (speechSynthesis) on the host's phone.
 */
import { avatar, bigButton, burstConfetti, buttonRow, injectStyle, note, PartyScreen, promptCard, revealList, SecretCard, VoteGrid, type RevealRow, type VoteOption } from '../../party/kit';
import { h } from '../../ui/dom';
import type { GameUI, PlayerInfo, Seat, UICtx } from '../types';
import { HEALER, NONE, SEER, VILLAGER, SKIP, WOLF, type Ev, type WWAction, type WWPriv, type WWPub, type WWSettings, type WWView } from './engine';
import { LINES, NIGHTFALL, ROLE_INFO, WIN_LINES } from './lines';

const CSS = `
.ww-stage { transition: background-color .8s ease; }
.ww-stage.ww-night { background: #0b0620; }
.ww-stage.ww-day { background: linear-gradient(180deg, #ffe7a3 0%, #ffc977 55%, #f59e5b 100%); }
.ww-stage.ww-day .pk-round, .ww-stage.ww-day .pk-note { color: #3a1d00; }
.ww-stage.ww-day .pk-phase { background: rgba(255, 255, 255, .55); color: #3a1d00; }
.ww .ww-sky { display: flex; justify-content: flex-end; height: 0; overflow: visible; pointer-events: none; }
.ww .ww-orb { width: 54px; height: 54px; border-radius: 50%; margin-top: -4px; transform: translateY(0); animation: ww-rise .9s ease-out; }
.ww-night .ww-orb { background: #f4f1d8; box-shadow: inset -12px -6px 0 #cfc9a6; }
.ww-day .ww-orb { background: #fff3a8; box-shadow: 0 0 0 8px rgba(255, 243, 168, .45); }
@keyframes ww-rise { from { transform: translateY(30px); opacity: 0; } to { transform: none; opacity: 1; } }
.ww .ww-news { display: flex; flex-direction: column; gap: 8px; text-align: left; }
.ww .ww-news p { margin: 0; font-size: 1.08rem; line-height: 1.4; font-weight: 700; opacity: 0; animation: ww-fade .7s ease-out forwards; animation-delay: var(--d, 0ms); }
.ww .ww-news .ww-role { font-weight: 900; color: var(--accent); }
@keyframes ww-fade { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
.ww .ww-big { font-size: 3rem; line-height: 1; display: block; margin-bottom: 4px; animation: ww-pop .6s cubic-bezier(.2, 1.6, .5, 1); }
@keyframes ww-pop { from { transform: scale(.3); opacity: 0; } to { transform: none; opacity: 1; } }
.ww .ww-chips { display: flex; flex-wrap: wrap; gap: 6px; justify-content: center; }
.ww .ww-chip { display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px 4px 4px; border-radius: 999px; background: var(--panel); border: 1px solid var(--border-soft); font-weight: 700; font-size: .9rem; }
.ww .ww-chip.done { opacity: .5; }
.ww .ww-chip.dead { opacity: .7; text-decoration: line-through; }
.ww .ww-section { display: flex; flex-direction: column; gap: 8px; }
.ww .ww-h { margin: 6px 0 0; font-size: .78rem; text-transform: uppercase; letter-spacing: .12em; font-weight: 900; color: var(--dim); text-align: center; }
.ww-day .ww-h { color: #5a3300; }
.ww .ww-seer { padding: 12px 14px; border-radius: 14px; background: var(--panel); border: 2px solid var(--accent); text-align: center; font-weight: 800; animation: ww-pop .5s ease-out; }
.ww .ww-seer.wolf { border-color: var(--danger); }
.ww .ww-done { animation: none !important; opacity: 1 !important; transform: none !important; }
.ww .ww-roleline { display: flex; align-items: center; justify-content: center; gap: 8px; font-weight: 800; }
`;

const PHASE_LABEL: Record<WWPub['phase'], string> = { roles: 'Roles', night: 'Night', hunter: 'Last shot', day: 'Discuss', vote: 'Vote', verdict: 'Verdict', over: 'Game over' };

export function createUI(ctx: UICtx<WWAction, WWSettings>): GameUI<WWPub, WWPriv> {
  injectStyle('werewolf', CSS);
  ctx.mount.classList.add('ww-stage');
  const scr = new PartyScreen(ctx.mount, { className: 'ww' });
  scr.countdown.onLow = () => ctx.sound('tick');
  const secret = new SecretCard('Tap to see your role');
  const players = ctx.players;
  const name = (s: Seat) => players[s]?.name ?? '?';
  const st = ctx.settings;
  const voice = st.narrate && typeof window !== 'undefined' && 'speechSynthesis' in window && (ctx.mode === 'pass' || ctx.localSeats.includes(0));
  let pending: { kind: 'nominate'; by: Seat | null } | null = null;
  let last: { view: WWView; viewer: Seat | null; canAct: boolean } | null = null;
  let phaseKey = '';
  let lastViewer: Seat | null = null;
  let celebrated = false;
  /** Animated elements are built once per phase and reused, so re-renders do not replay their animations. */
  const memo = new Map<string, HTMLElement>();
  const keep = (key: string, build: () => HTMLElement): HTMLElement => {
    let el = memo.get(key);
    if (!el) {
      el = build();
      el.addEventListener('animationend', (e) => (e.target as Element).classList.add('ww-done'));
      memo.set(key, el);
    }
    return el;
  };
  const skyEl = h('div', { class: 'ww-sky' }, h('span', { class: 'ww-orb', attrs: { 'aria-hidden': 'true' } }));
  skyEl.addEventListener('animationend', (e) => (e.target as Element).classList.add('ww-done'));

  const act = (a: WWAction, seat?: Seat) => {
    pending = null;
    ctx.sound('click');
    ctx.act(a, seat);
  };
  const rerender = () => last && render(last.view, last.viewer, last.canAct);

  function speak(text: string): void {
    if (!voice) return;
    try {
      const u = new SpeechSynthesisUtterance(text);
      u.rate = 0.92;
      u.pitch = 0.85;
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(u);
    } catch {
      /* no voice: ignore */
    }
  }

  const roleName = (r: number) => `${ROLE_INFO[r]!.emoji} ${ROLE_INFO[r]!.name}`;

  /** Narrator lines for the current news, with revealed roles. */
  function newsLines(pub: WWPub): { text: string; role: string | null }[] {
    return pub.news.map((e: Ev) => {
      const text = LINES[e.k][e.f % LINES[e.k].length]!(e.s >= 0 ? name(e.s) : '', e.by >= 0 ? name(e.by) : '');
      const r = e.s >= 0 ? pub.roles[e.s]! : -1;
      return { text, role: e.s >= 0 && e.k !== 'noshot' ? (r >= 0 ? `${name(e.s)} was ${r === WOLF || r === VILLAGER ? 'a' : 'the'} ${roleName(r)}` : pub.phase === 'over' ? null : `${name(e.s)}’s role stays secret.`) : null };
    });
  }

  function newsCard(pub: WWPub, label: string): HTMLElement {
    return keep(`news:${label}:${JSON.stringify(pub.news)}:${pub.roles.join()}`, () => buildNews(pub, label));
  }

  function buildNews(pub: WWPub, label: string): HTMLElement {
    const box = h('div', { class: 'ww-news' });
    newsLines(pub).forEach((l, i) => {
      const p = h('p', { text: l.text });
      p.style.setProperty('--d', `${i * 900}ms`);
      box.append(p);
      if (l.role) {
        const q = h('p', { class: 'ww-role', text: l.role });
        q.style.setProperty('--d', `${i * 900 + 500}ms`);
        box.append(q);
      }
    });
    if (!box.childElementCount) box.append(h('p', { text: 'A new day begins.' }));
    return promptCard(label, box);
  }

  function chips(seats: Seat[], cls: (s: Seat) => string = () => '', extra: (s: Seat) => string = () => ''): HTMLElement {
    return h('div', { class: 'ww-chips' }, ...seats.map((s) => h('span', { class: `ww-chip ${cls(s)}`.trim() }, avatar(name(s), s, 'sm'), name(s) + extra(s))));
  }

  function graveyard(pub: WWPub, all?: number[]): HTMLElement | null {
    const dead = players.filter((p) => !pub.alive[p.seat]);
    if (!dead.length) return null;
    const role = (s: Seat) => (all ? all[s]! : pub.roles[s]!);
    return h('div', { class: 'ww-section' }, h('p', { class: 'ww-h', text: 'Graveyard' }), chips(dead.map((p) => p.seat), () => 'dead', (s) => (role(s) >= 0 ? ` · ${ROLE_INFO[role(s)]!.emoji}` : pub.gone[s] ? ' · left' : '')));
  }

  function setupLine(pub: WWPub): string {
    return pub.setup.map((k, r) => (k ? `${k}× ${ROLE_INFO[r]!.emoji} ${k > 1 ? ROLE_INFO[r]!.name.replace(/wolf$/, 'wolve') + 's' : ROLE_INFO[r]!.name}` : '')).filter(Boolean).join(' · ');
  }

  function roleCard(priv: WWPriv): HTMLElement {
    const info = ROLE_INFO[priv.r]!;
    const sub = priv.r === WOLF ? `${info.goal}${priv.pack && priv.pack.length > 1 ? ` Your pack: ${priv.pack.map(name).join(', ')}.` : ' You hunt alone.'}` : info.goal;
    return keep(`role:${priv.r}:${sub}`, () => promptCard('You are', h('span', null, h('span', { class: 'ww-big', text: info.emoji }), info.name), { sub, tone: priv.r === WOLF ? 'bad' : 'secret' }));
  }

  function grid(opts: VoteOption[], selected: number[], disabled: boolean, onPick: (id: number) => void): HTMLElement {
    const g = new VoteGrid(players, { onPick: (ids) => onPick(ids[0]!) });
    g.update({ options: opts, selected, disabled });
    return g.el;
  }

  const living = (pub: WWPub) => players.filter((p) => pub.alive[p.seat]);

  function nightScreen(pub: WWPub, priv: WWPriv, viewer: Seat, sky: HTMLElement): void {
    const info = ROLE_INFO[priv.r]!;
    const pick = priv.pick ?? NONE;
    const done = pub.acted[viewer]!;
    const wolf = priv.r === WOLF;
    scr.setPrompt(sky, promptCard(`Night ${pub.day} · you are the ${info.name}`, info.night, { tone: wolf ? 'bad' : 'secret' }));
    const parts: (HTMLElement | null)[] = [];
    let opts: VoteOption[];
    const others = living(pub).filter((p) => p.seat !== viewer);
    if (wolf) {
      const pack = priv.pack ?? [];
      const aims = priv.aims ?? [];
      opts = living(pub)
        .filter((p) => !pack.includes(p.seat))
        .map((p) => {
          const by = pack.filter((_, i) => aims[i] === p.seat);
          return { id: p.seat, label: p.name, seat: p.seat, sub: by.length ? `🐺 ${by.map(name).join(', ')}` : undefined };
        });
      const mates = pack.filter((w) => w !== viewer && pub.alive[w]);
      if (mates.length) {
        parts.push(h('p', { class: 'ww-h', text: 'Your pack' }), chips(mates, () => '', (w) => {
          const a = aims[pack.indexOf(w)];
          return a === undefined || a === NONE ? ' · thinking…' : a === SKIP ? ' · holds back' : ` → ${name(a)}`;
        }));
        const agreed = (() => {
          const live = pack.filter((w) => pub.alive[w]);
          const tally = new Map<number, number>();
          for (const w of live) {
            const a = aims[pack.indexOf(w)]!;
            if (a !== NONE) tally.set(a, (tally.get(a) ?? 0) + 1);
          }
          return [...tally.values()].some((k) => k * 2 > live.length);
        })();
        parts.push(note(agreed ? 'The pack agrees.' : ctx.mode === 'pass' ? 'Most points win; a tie is settled by fate.' : 'More than half of the pack must agree before dawn (or the timer decides).'));
      } else parts.push(note('You hunt alone tonight.'));
    } else if (priv.r === HEALER) {
      opts = living(pub).map((p) => ({ id: p.seat, label: p.seat === viewer ? `${p.name} (you)` : p.name, seat: p.seat, disabled: p.seat === priv.last, sub: p.seat === priv.last ? 'protected last night' : undefined }));
    } else {
      opts = others.map((p) => ({ id: p.seat, label: p.name, seat: p.seat }));
    }
    if (priv.r === SEER) {
      const checks = priv.checks ?? [];
      const now = pick >= 0 ? checks.find((c) => c[0] === pick) : undefined;
      if (now) parts.push(keep(`seer:${now[0]}`, () => h('div', { class: `ww-seer${now[1] ? ' wolf' : ''}` }, `${name(now[0])} is ${now[1] ? 'a WEREWOLF 🐺' : 'not a werewolf 🕊️'}`)));
      const past = checks.filter((c) => c !== now);
      if (past.length) parts.push(h('p', { class: 'ww-h', text: 'Your visions' }), chips(past.map((c) => c[0]), () => '', (s) => (checks.find((c) => c[0] === s)![1] ? ' · 🐺' : ' · 🕊️')));
    }
    const locked = wolf ? ctx.mode === 'pass' && done : pick !== NONE;
    parts.unshift(grid(opts, pick >= 0 ? [pick] : [], locked, (id) => {
      if (wolf || pick === NONE) act({ t: 'night', target: id });
    }));
    scr.setBody(...parts, graveyard(pub));
    if (done) scr.setFooter(note(`Sleeping… ${pub.acted.filter((a, i) => a && pub.alive[i]).length} of ${living(pub).length} done`, { pulse: true }));
    else
      scr.setFooter(
        buttonRow(
          pick === NONE ? bigButton('Skip tonight', () => act({ t: 'night', target: SKIP }), { variant: 'ghost' }) : null,
          bigButton(ctx.mode === 'pass' ? 'Done: pass it on' : 'Done: close my eyes', () => act({ t: 'done' }), { variant: 'primary', disabled: pick === NONE, sub: pick === SKIP ? 'skipping tonight' : undefined }),
        ),
      );
  }

  function render(view: WWView, viewer: Seat | null, canAct: boolean): void {
    const { pub, priv } = view;
    const shared = ctx.mode === 'pass' && viewer === null;
    const alive = viewer !== null && pub.alive[viewer] === true;
    const key = `${pub.day}:${pub.phase}`;
    const night = pub.phase === 'roles' || pub.phase === 'night';
    ctx.mount.classList.toggle('ww-night', night);
    ctx.mount.classList.toggle('ww-day', !night);
    if (viewer !== lastViewer) {
      lastViewer = viewer;
      secret.toggle(false); // pass & play: the next player starts with their card hidden
    }
    if (key !== phaseKey) {
      phaseKey = key;
      memo.clear();
      skyEl.firstElementChild?.classList.remove('ww-done');
      pending = null;
      secret.toggle(false);
      onPhase(pub);
    }
    scr.setHeader(pub.phase === 'roles' ? 'Werewolf' : pub.phase === 'over' ? 'The end' : `${night ? 'Night' : 'Day'} ${pub.day}`, PHASE_LABEL[pub.phase]);
    scr.countdown.sync(pub.timer ? pub.timer.n : null, pub.timer?.limitMs ?? 0);
    const sky = skyEl;

    switch (pub.phase) {
      case 'roles': {
        if (viewer === null || !priv) {
          scr.setPrompt(sky, promptCard('A new game', 'Everyone is checking their role', { sub: setupLine(pub) }));
          scr.setBody(note(`${pub.seen.filter(Boolean).length} of ${pub.n} ready`, { pulse: true }));
          scr.setFooter();
          return;
        }
        secret.set(roleCard(priv));
        scr.setPrompt(sky, secret.el);
        scr.setBody(note(`In this village: ${setupLine(pub)}`), note('Keep it secret. The first night starts once everyone is ready.'));
        scr.setFooter(pub.seen[viewer] ? note('Waiting for the others…', { pulse: true }) : bigButton(ctx.mode === 'pass' ? 'Got it: hide it' : 'Got it', () => act({ t: 'seen' }), { variant: 'primary' }));
        return;
      }

      case 'night': {
        if (viewer !== null && alive && priv) return nightScreen(pub, priv, viewer, sky);
        scr.setPrompt(sky, promptCard(`Night ${pub.day}`, 'The village sleeps', { sub: viewer !== null && !alive ? 'You are a ghost now: watch in silence.' : NIGHTFALL[pub.day % NIGHTFALL.length] }));
        scr.setBody(note(`${pub.acted.filter((a, i) => a && pub.alive[i]).length} of ${living(pub).length} done`, { pulse: true }), graveyard(pub, priv?.all), priv?.all ? allRoles(priv.all) : null);
        scr.setFooter();
        return;
      }

      case 'hunter': {
        const hs = pub.hunter!;
        scr.setPrompt(sky, newsCard(pub, `${name(hs)} was the Hunter! 🏹`));
        const mine = viewer === hs || (shared && ctx.localSeats.includes(hs));
        if (mine) {
          scr.setBody(note(`${name(hs)}: choose who goes down with you.`), grid(living(pub).filter((p) => p.seat !== hs).map((p) => ({ id: p.seat, label: p.name, seat: p.seat })), [], false, (id) => act({ t: 'shoot', target: id }, hs)), graveyard(pub, priv?.all));
          scr.setFooter(bigButton('Lower the bow', () => act({ t: 'shoot', target: SKIP }, hs), { variant: 'ghost' }));
        } else {
          scr.setBody(note(`${name(hs)} takes aim…`, { pulse: true }), graveyard(pub, priv?.all));
          scr.setFooter();
        }
        return;
      }

      case 'day': {
        scr.setPrompt(sky, newsCard(pub, `Dawn of day ${pub.day}`));
        const lv = living(pub);
        const nominated = lv.filter((p) => lv.some((q) => pub.nom[q.seat] === p.seat));
        const nomSub = (s: Seat) => {
          const by = lv.filter((q) => pub.nom[q.seat] === s).map((q) => q.name);
          return by.length ? `nominated by ${by.join(', ')}` : undefined;
        };
        const readyN = lv.filter((p) => pub.ready[p.seat]).length;
        const need = Math.floor(lv.length / 2) + 1;
        const nomList = nominated.length ? h('div', { class: 'ww-section' }, h('p', { class: 'ww-h', text: 'On trial' }), chips(nominated.map((p) => p.seat), () => '', (s) => ` · ${lv.filter((q) => pub.nom[q.seat] === s).length}`)) : null;
        if (shared) {
          if (pending) {
            if (pending.by === null) scr.setBody(note('Who is nominating?'), grid(lv.map((p) => ({ id: p.seat, label: p.name, seat: p.seat })), [], false, (s) => ((pending = { kind: 'nominate', by: s }), rerender())));
            else {
              const by = pending.by;
              scr.setBody(note(`${name(by)} nominates…`), grid(lv.filter((p) => p.seat !== by).map((p) => ({ id: p.seat, label: p.name, seat: p.seat, sub: nomSub(p.seat) })), pub.nom[by]! >= 0 ? [pub.nom[by]!] : [], false, (t) => act({ t: 'nominate', target: t }, by)));
            }
            scr.setFooter(bigButton('Cancel', () => ((pending = null), rerender()), { variant: 'ghost' }));
          } else {
            scr.setBody(note('Talk it over. Who is acting strange? Nominate suspects to put them on trial.'), nomList, graveyard(pub));
            scr.setFooter(buttonRow(bigButton('Nominate', () => ((pending = { kind: 'nominate', by: null }), rerender())), bigButton('Start the vote', () => act({ t: 'ready', on: true }, lv[0]?.seat), { variant: 'primary' })));
          }
          return;
        }
        if (alive && canAct) {
          const mine = pub.nom[viewer!]!;
          scr.setBody(
            note('Talk it over. Tap a player to nominate them for the vote (tap again to withdraw).'),
            grid(lv.filter((p) => p.seat !== viewer).map((p) => ({ id: p.seat, label: p.name, seat: p.seat, sub: nomSub(p.seat) })), mine >= 0 ? [mine] : [], false, (t) => act({ t: 'nominate', target: t === mine ? -1 : t })),
            graveyard(pub, priv?.all),
          );
          const on = pub.ready[viewer!]!;
          scr.setFooter(bigButton(on ? 'Not ready yet' : 'Ready to vote', () => act({ t: 'ready', on: !on }), { variant: on ? 'ghost' : 'primary', sub: `${readyN} of ${need} needed` }));
        } else {
          scr.setBody(note(viewer !== null ? 'Ghosts don’t talk. Watch and wait.' : 'The village is arguing…'), nomList, graveyard(pub, priv?.all), priv?.all ? allRoles(priv.all) : null);
          scr.setFooter();
        }
        return;
      }

      case 'vote': {
        const rule = st.rule === 'majority' ? 'More than half of the living must agree. Ties banish no one.' : 'Most votes is banished. Ties banish no one.';
        scr.setPrompt(sky, promptCard(`Day ${pub.day} · the vote`, 'Who is a werewolf?', { sub: rule, tone: 'bad' }));
        const lv = living(pub);
        const progress = chips(lv.map((p) => p.seat), (s) => (pub.voted[s] ? 'done' : ''), (s) => (pub.voted[s] ? ' ✓' : ''));
        if (alive && !pub.voted[viewer!]) {
          scr.setBody(grid(pub.cands.filter((c) => c !== viewer).map((c) => ({ id: c, label: name(c), seat: c })), [], false, (t) => act({ t: 'vote', target: t })), progress);
          scr.setFooter(bigButton('Skip my vote', () => act({ t: 'vote', target: SKIP }), { variant: 'ghost' }));
        } else {
          scr.setBody(note(`${lv.filter((p) => pub.voted[p.seat]).length} of ${lv.length} voted`, { pulse: true }), progress, graveyard(pub, priv?.all));
          scr.setFooter();
        }
        return;
      }

      case 'verdict':
      case 'over': {
        const over = pub.phase === 'over';
        if (over) {
          const village = pub.winner === 'village';
          scr.setPrompt(sky, keep('over', () => promptCard(village ? 'The village wins!' : 'The werewolves win!', h('span', null, h('span', { class: 'ww-big', text: village ? '🌞' : '🐺' }), village ? 'Peace at last' : 'Howl!'), { sub: WIN_LINES[village ? 'village' : 'wolves'], tone: village ? 'good' : 'bad' })));
          const rows: RevealRow[] = players.map((p) => ({ label: p.name, value: roleName(pub.roles[p.seat]!) + (pub.alive[p.seat] ? '' : ' 💀'), seat: p.seat, highlight: (pub.roles[p.seat] === WOLF) === !village }));
          scr.setBody(pub.news.length ? newsCard(pub, 'Last words from the narrator') : null, h('p', { class: 'ww-h', text: 'Everyone’s role' }), revealList(players, rows));
          scr.setFooter();
          return;
        }
        scr.setPrompt(sky, newsCard(pub, 'The verdict'));
        const rows: RevealRow[] = (pub.lastVotes ?? []).flatMap((v, i) => (v === NONE || !players[i] ? [] : [{ label: name(i), value: v === SKIP ? 'skipped' : `→ ${name(v)}`, seat: i }]));
        scr.setBody(rows.length ? h('p', { class: 'ww-h', text: 'Who voted for whom' }) : null, rows.length ? revealList(players, rows) : null, graveyard(pub, priv?.all));
        scr.setFooter((alive && canAct) || shared ? bigButton('Continue', () => act({ t: 'next' }, shared ? living(pub)[0]?.seat : undefined), { variant: 'primary' }) : null);
        return;
      }
    }
  }

  function allRoles(all: number[]): HTMLElement {
    return h('div', { class: 'ww-section' }, h('p', { class: 'ww-h', text: 'Ghost sight: every role' }), revealList(players, players.map((p: PlayerInfo) => ({ label: p.name, value: roleName(all[p.seat]!), seat: p.seat }))));
  }

  /** Sounds, narrator voice and confetti when a phase starts. */
  function onPhase(pub: WWPub): void {
    const lines = newsLines(pub).flatMap((l) => (l.role ? [l.text, l.role] : [l.text]));
    switch (pub.phase) {
      case 'night':
        ctx.sound('knock');
        speak(NIGHTFALL[pub.day % NIGHTFALL.length]!);
        break;
      case 'day':
        ctx.sound(pub.news.some((e) => e.k === 'killed') ? 'hit' : 'chip');
        speak(lines.join(' '));
        break;
      case 'verdict':
        ctx.sound(pub.news.some((e) => e.k === 'voted') ? 'lose' : 'miss');
        speak(lines.join(' '));
        break;
      case 'hunter':
        ctx.sound('flip');
        speak(`${lines.join(' ')} ${name(pub.hunter ?? 0)} was the Hunter, and takes aim.`);
        break;
      case 'over': {
        const village = pub.winner === 'village';
        const mine = ctx.localSeats.length === 1 ? (pub.roles[ctx.localSeats[0]!] === WOLF) !== village : true;
        ctx.sound(mine ? 'win' : 'lose');
        if (!celebrated && mine) {
          celebrated = true;
          burstConfetti(undefined, village ? {} : { colors: ['#ff4f4f', '#8b1e3f', '#ffd23f', '#2b165c'] });
        }
        speak(WIN_LINES[village ? 'village' : 'wolves']);
        break;
      }
      default:
        break;
    }
  }

  return {
    update(view, viewer, canAct) {
      last = { view, viewer, canAct };
      render(view, viewer, canAct);
    },
    destroy() {
      if (voice) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          /* ignore */
        }
      }
      ctx.mount.classList.remove('ww-stage', 'ww-night', 'ww-day');
      scr.destroy();
    },
  };
}
