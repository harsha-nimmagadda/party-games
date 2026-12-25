/**
 * Act It Out UI, "The Silent Picture". Everybody sees who is on stage, the category, the number of words, the reel and
 * the scores; the prompt itself is only ever in the actor's private view and only on screen while the curtain is held
 * open (props.ts). Regions are rebuilt when their content changes, so a hold, a focus or an animation survives updates.
 * Pass & play: the phone is with the actor from the curtain until the result; the result is on the shared screen.
 */
import { bigButton, buttonRow } from '../../party/kit';
import { h, type Child } from '../../ui/dom';
import type { GameUI, Seat, UICtx } from '../types';
import { clapper, face, signIcon, studioTag } from './art';
import { CAT_NAMES, CAT_TIPS, GESTURES } from './cards';
import { liveMembers, openGuessing, winners, type AAction, type APriv, type APub, type ASettings, type AView, type CardLog } from './engine';
import { guide, guideSeen } from './guide';
import { PeekCard, ReelClock, sized, titleSize } from './props';
import { play } from './sounds';
import { list, plural, points, ranksOf, studio } from './studios';

const TAP_GAP_MS = 400;
const IRIS_MS = 320;
const calm = (): boolean => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** A part of the screen that is rebuilt only when its signature changes. */
class Region {
  readonly el: HTMLElement;
  private sig = '';
  constructor(cls: string) {
    this.el = h('div', { class: cls });
  }
  set(sig: string, build: () => Child[]): void {
    if (sig === this.sig) return;
    this.sig = sig;
    this.el.replaceChildren();
    for (const c of build()) if (c) this.el.append(c);
    this.el.scrollTop = 0;
    this.el.hidden = this.el.childElementCount === 0;
  }
}

/** An ornate title card. */
function titleCard(small: string, main: string | Node, sub: Child = null, cls = ''): HTMLElement {
  return h('div', { class: `aio-title ${cls}`.trim() }, small ? h('small', { text: small }) : null, typeof main === 'string' ? sized(h('b', { class: titleSize(main), text: main }), main) : main, typeof sub === 'string' ? h('p', { text: sub }) : sub);
}

export function createUI(ctx: UICtx<AAction, ASettings>): GameUI<APub, APriv> {
  const players = ctx.players;
  const name = (s: Seat): string => players[s]?.name ?? '?';
  const pass = ctx.mode === 'pass';
  const me = ctx.localSeats.length === 1 ? ctx.localSeats[0]! : -1;

  // ---- lasting parts
  const sceneEl = h('span', { class: 'aio-scene' });
  const infoEl = h('span', { class: 'aio-info' });
  const slot = h('span', { class: 'aio-reel-slot' });
  const head = h('div', { class: 'aio-head pk-head' }, sceneEl, infoEl, slot);
  const prompt = new Region('pk-prompt-wrap aio-prompt');
  const body = new Region('pk-body aio-body');
  const foot = new Region('pk-foot aio-foot');
  const iris = h('div', { class: 'aio-iris', attrs: { 'aria-hidden': 'true' } }, ...Array.from({ length: 8 }, () => h('i')));
  const film = h('div', { class: 'aio-film', attrs: { 'aria-hidden': 'true' } });
  const root = h('div', { class: 'aio pk-screen' }, head, prompt.el, body.el, foot.el);
  const frame = h('div', { class: 'aio-frame' }, root, film, iris);
  ctx.mount.replaceChildren(frame);

  const reel = new ReelClock(() => cur?.view.pub.phase === 'play' && play('rattle'));
  const peek = new PeekCard(() => {
    play('curtain');
    const pub = cur?.view.pub;
    if (!pub || pub.phase !== 'ready' || seen === turnKey(pub)) return;
    seen = turnKey(pub);
    // Tells the table that somebody is there; without it an absent actor's turn is passed on.
    if (!pass && !pub.here) ctx.act({ t: 'here' });
    render();
  });
  const signs = h(
    'ul',
    { class: 'aio-signs' },
    ...GESTURES.map((g, i) => h('li', {}, signIcon(i), h('span', {}, h('b', { text: g.means }), h('small', { text: g.sign })))),
  );
  const signBox = (open: boolean): HTMLElement => {
    const d = h('details', { class: 'aio-signbox' }, h('summary', { text: 'What the hand signs mean' }), signs);
    d.open = open;
    return d;
  };

  const holdText = window.matchMedia?.('(hover: hover)').matches ? 'Hold to open (or hold Space)' : 'Hold to open the curtain';

  // ---- local state
  let cur: { view: AView; viewer: Seat | null; canAct: boolean } | null = null;
  let shown: { phase: APub['phase']; turn: number; cards: number } | null = null;
  let seen = '';
  let lastTap = 0;
  let sceneTimer: ReturnType<typeof setTimeout> | null = null;
  let flashTimer: ReturnType<typeof setTimeout> | null = null;

  const turnKey = (p: APub): string => `${p.turn}:${p.actor}`;
  const act = (a: AAction, seat?: Seat): void => {
    // A quick double tap must not count two cards, or tear a ticket that just appeared under the finger.
    const now = performance.now();
    if (now - lastTap < TAP_GAP_MS) return;
    lastTap = now;
    ctx.act(a, seat);
  };

  // ---- small pieces
  const catName = (pub: APub): string => (pub.card && pub.card.cat >= 0 ? CAT_NAMES[pub.card.cat]! : '');
  const hintText = (pub: APub): string => (catName(pub) ? `${catName(pub)}, ${plural(pub.card!.words, 'word').replace(' ', '\u00a0')}` : 'No hints in this match');

  /** Category and one film frame per word. */
  function hintCard(pub: APub, tip: boolean): HTMLElement {
    const c = pub.card;
    if (!c || c.cat < 0) return titleCard(tip ? '' : 'The card', 'No hints', tip ? 'The category is a secret in this match. Watch the hands!' : null, 'aio-hint');
    return titleCard(
      tip ? '' : 'The card',
      CAT_NAMES[c.cat]!,
      h('div', { class: 'aio-words' }, h('span', { class: 'aio-frames', attrs: { 'aria-hidden': 'true' } }, ...Array.from({ length: Math.min(12, c.words) }, (_, i) => h('i', { text: String(i + 1) }))), h('span', { text: plural(c.words, 'word') }), tip ? h('p', { text: CAT_TIPS[c.cat] ?? '' }) : null),
      'aio-hint',
    );
  }

  function actorLine(pub: APub, small: string): HTMLElement {
    return h('div', { class: 'aio-star' }, face(pub.actor, 'big'), h('div', {}, h('small', { text: small }), h('b', { text: name(pub.actor) }), pub.mode === 'teams' ? studioTag(pub.team) : null));
  }

  /** Studios and their points. */
  function studioRow(pub: APub): HTMLElement | null {
    if (pub.mode !== 'teams') return null;
    return h(
      'div',
      { class: 'aio-studios' },
      ...pub.teamScores.map((sc, t) => {
        const el = h('div', { class: `aio-studio-score${t === pub.team ? ' on' : ''}` }, studioTag(t), h('b', { text: String(sc), attrs: { 'aria-label': points(sc) } }));
        el.style.setProperty('--team', studio(t).color);
        return el;
      }),
    );
  }

  const say = (text: string, cls = ''): HTMLElement => h('p', { class: `aio-say ${cls}`.trim(), text });

  function lastLine(pub: APub): HTMLElement | null {
    const e = pub.mode === 'teams' ? pub.cards[pub.cards.length - 1] : undefined;
    return e ? h('p', { class: `aio-last ${e.r === 0 ? 'got' : 'cut'}` }, h('b', { text: e.r === 0 ? '✓ Got it' : '✂ Skipped' }), ` ${e.w}`) : null;
  }

  const hits = (pub: APub): number => pub.cards.filter((c) => c.r === 0).length;

  /** What this reader should be doing while somebody acts. */
  function job(pub: APub, viewer: Seat | null): string {
    if (pub.mode !== 'teams') return 'Shout your guesses out loud!';
    if (openGuessing(pub)) return `${studio(pub.team).name} has one player left, so everyone may guess!`;
    if (viewer !== null && pub.teamOf[viewer] === pub.team) return 'Your studio is on. Shout your guesses!';
    return `Only ${studio(pub.team).name} guesses now. Watch and keep quiet!`;
  }

  /** Said once, before the first scene, when the table is too small for the teams that were chosen. */
  function teamNote(pub: APub): HTMLElement | null {
    if (pub.turn > 0 || ctx.settings.mode !== 'teams') return null;
    if (pub.mode !== 'teams') return say(`Teams need 4 players. With ${players.length} there are no teams: everybody plays for themselves.`, 'note');
    return pub.teamCount < ctx.settings.teams ? say(`${players.length} players make ${pub.teamCount} teams.`, 'note') : null;
  }

  function board(pub: APub): HTMLElement {
    if (pub.mode === 'teams') {
      const ranks = ranksOf(pub.teamScores);
      const order = pub.teamScores.map((_, t) => t).sort((a, b) => ranks[a]! - ranks[b]! || a - b);
      return h('ol', { class: 'aio-board teams' }, ...order.map((t) => h('li', {}, h('span', { class: 'aio-rank', text: String(ranks[t]) }), studioTag(t), delta(pub.teamDelta[t]!), h('b', { text: String(pub.teamScores[t]), attrs: { 'aria-label': points(pub.teamScores[t]!) } }))));
    }
    const ranks = ranksOf(pub.scores);
    const order = players.map((p) => p.seat).sort((a, b) => ranks[a]! - ranks[b]! || a - b);
    return h(
      'ol',
      { class: `aio-board${players.length > 6 ? ' many' : ''}` },
      ...order.map((s) =>
        h('li', { class: `${s === me ? 'me' : ''}${pub.gone[s] ? ' gone' : ''}`.trim() }, h('span', { class: 'aio-rank', text: String(ranks[s]) }), face(s), h('span', { class: 'aio-board-name', text: name(s) }), delta(pub.delta[s]!), h('b', { text: String(pub.scores[s]), attrs: { 'aria-label': points(pub.scores[s]!) } })),
      ),
    );
  }
  const delta = (d: number): HTMLElement | null => (d > 0 ? h('span', { class: 'aio-delta', text: `+${d}` }) : null);

  /** What happens next, and why the match goes on or ends. */
  function outlook(pub: APub): string {
    const sc = pub.mode === 'teams' ? pub.teamScores : pub.scores.map((v, i) => (pub.early[i] ? -1 : v));
    const top = Math.max(0, ...sc);
    const who = winners(pub).map((i) => (pub.mode === 'teams' ? studio(i).name : name(i)));
    if (pub.final) return pub.why === 'target' ? `${list(who)} leads with ${points(top)} after a full round. That is the end!` : 'That was the last scene.';
    if (pub.target > 0 && top >= pub.target) {
      if (pub.roundLeft > 0) return `${who.length > 3 ? `${who.length} players have` : `${list(who)} ${who.length > 1 ? 'have' : 'has'}`} reached ${pub.target}. Everyone gets equal turns: ${plural(pub.roundLeft, 'scene')} to go in this round.`;
      return 'A tie at the top! One more round.';
    }
    return `${plural(pub.total - pub.turn - 1, 'scene')} to go${pub.target > 0 ? `, or until somebody leads with ${pub.target}` : ''}.`;
  }

  // ---- scenes
  function render(): void {
    if (!cur) return;
    const { pub, priv } = cur.view;
    const viewer = cur.viewer;
    const shared = pass && viewer === null;
    const teams = pub.mode === 'teams';
    const actor = viewer !== null && viewer === pub.actor;
    const key = JSON.stringify([pub.phase, pub.turn, pub.actor, viewer, pub.gone]);

    cues(pub, actor);
    sceneEl.textContent = pub.phase === 'over' ? 'The End' : `Scene ${pub.turn + 1} of ${pub.total}`;
    infoEl.textContent = pub.phase === 'over' ? '' : pub.target > 0 ? `Stops early at ${pub.target}` : me >= 0 && !teams ? `You: ${points(pub.scores[me]!)}` : '';
    frame.dataset.phase = pub.phase;
    frame.classList.toggle('actor', actor);
    frame.classList.toggle('pass', pass);
    reel.sync(pub.phase === 'over' ? null : pub.timer, pub.phase === 'play' ? pub.seconds * 1000 : (pub.timer?.limitMs ?? 1), pub.phase === 'play');
    if (pub.phase !== 'play') slot.replaceChildren(reel.el);
    if (actor && priv) peek.set(priv.w, hintText(pub), holdText);
    else peek.set('', '', holdText);

    switch (pub.phase) {
      case 'ready':
        if (actor) readyActor(pub, key);
        else readyOthers(pub, key, viewer);
        return;
      case 'play':
        if (actor) playActor(pub, key);
        else playOthers(pub, key, viewer);
        return;
      case 'who':
        if (actor) pickTicket(pub, key);
        else {
          prompt.set(key, () => [h('div', { class: 'aio-verdict' }, clapper('shut'), titleCard('Cut!', 'Somebody has it!', `${name(pub.actor)} is picking the ticket.`))]);
          body.set(key, () => [board(pub)]);
          foot.set(key, () => []);
        }
        return;
      case 'recap':
        recap(pub, key, shared);
        return;
      case 'over':
        prompt.set(key, () => [titleCard('', 'The End', 'Now for the closing credits.', 'aio-end')]);
        body.set(key, () => []);
        foot.set(key, () => []);
    }
  }

  function readyActor(pub: APub, key: string): void {
    const teams = pub.mode === 'teams';
    const looked = seen === turnKey(pub) || (!pass && pub.here);
    const mates = teams ? liveMembers(pub, pub.team).filter((s) => s !== pub.actor) : [];
    const helpers = !teams || !mates.length ? 'Everyone else guesses.' : `Guessing for you: ${list(mates.map(name))}.`;
    prompt.set(key, () => [actorLine(pub, pass ? 'You hold the phone' : 'You are on stage')]);
    body.set(`${key}${ctx.settings.mode}`, () => [
      teamNote(pub),
      peek.el,
      say(`${helpers} ${teams ? 'Get through as many cards as you can.' : 'You get one card.'}`),
      pass ? say('Then lay the phone down, reel up. It keeps the time and rattles for the last 10 seconds.', 'note') : null,
      h('ul', { class: 'aio-dont' }, ...['No talking', 'No sounds', 'No pointing'].map((t) => h('li', { text: t }))),
      signBox(false),
    ]);
    foot.set(`${key}${looked}`, () => [bigButton(looked ? 'Start the reel' : 'Look at your card first', () => act({ t: 'start' }), { variant: 'primary', sub: looked ? plural(pub.seconds, 'second') : 'Hold the curtain to read it', disabled: !looked })]);
  }

  function readyOthers(pub: APub, key: string, viewer: Seat | null): void {
    prompt.set(key, () => [actorLine(pub, 'Next on stage'), hintCard(pub, false)]);
    body.set(`${key}${pub.here}${pub.teamScores}${guideSeen()}`, () => [
      teamNote(pub),
      say(pub.here ? `${name(pub.actor)} is reading the card. Get ready to guess!` : `Waiting for ${name(pub.actor)} to look at the card.`),
      guideSeen() ? null : guide(() => render()),
      studioRow(pub),
      pub.mode === 'teams' ? say(job(pub, viewer), 'note') : null,
      signBox(true),
    ]);
    foot.set(key, () => []);
  }

  function playActor(pub: APub, key: string): void {
    const teams = pub.mode === 'teams';
    prompt.set(key, () => {
      return [h('div', { class: 'aio-stagebox' }, reel.el, pass ? hintCard(pub, true) : h('div', { class: 'aio-mini' }, h('small', { text: teams ? studio(pub.team).name : 'Your card' }), h('b', { text: hintText(pub) })))];
    });
    if (pass || teams) {
      // The next card has other words.
      const box = prompt.el.querySelector('.aio-stagebox');
      if (box && box.childElementCount > 1 && box.getAttribute('data-card') !== String(pub.cards.length)) {
        box.lastElementChild!.replaceWith(pass ? hintCard(pub, true) : h('div', { class: 'aio-mini' }, h('small', { text: `${studio(pub.team).name}: ${plural(hits(pub), 'card')}` }), h('b', { text: hintText(pub) })));
        box.setAttribute('data-card', String(pub.cards.length));
      }
    }
    body.set(key, () => [peek.el, h('div', { class: 'aio-live', attrs: { 'aria-live': 'polite' } }), pass ? say('Lay the phone down so everyone can watch the reel. The card only shows while you hold the curtain.', 'note') : null]);
    body.el.querySelector('.aio-live')?.replaceChildren(...[lastLine(pub) ?? say(teams ? 'Got it? Next card!' : 'Forgot it? Hold the curtain again.')]);
    foot.set(key, () => {
      const skip = bigButton('Skip', () => act({ t: 'skip' }), { sub: ' ' });
      skip.classList.add('aio-skip');
      const got = bigButton('Got it!', () => act({ t: 'got', by: null }), { variant: 'good', sub: teams ? '1 point, next card' : 'then pick who' });
      got.prepend(clapper());
      return [buttonRow(pub.skipsLeft === 0 && !pub.cards.length ? null : skip, got), bigButton(teams ? 'End the turn early' : 'Give up', () => act({ t: 'stop' }), { variant: 'ghost' })];
    });
    const skip = foot.el.querySelector<HTMLButtonElement>('.aio-skip');
    if (skip) {
      skip.disabled = pub.skipsLeft === 0;
      skip.querySelector('.big-sub')!.textContent = pub.skipsLeft < 0 ? 'as often as you like' : pub.skipsLeft === 0 ? 'none left' : `${pub.skipsLeft} left`;
    }
  }

  function playOthers(pub: APub, key: string, viewer: Seat | null): void {
    const k = `${key}${pub.cards.length}`;
    prompt.set(k, () => [h('div', { class: 'aio-stagebox' }, reel.el, actorLine(pub, 'On stage')), hintCard(pub, true)]);
    body.set(key, () => [say(job(pub, viewer), 'loud'), h('div', { class: 'aio-live', attrs: { 'aria-live': 'polite' } }), signBox(true)]);
    const kids = [lastLine(pub), studioRow(pub)].filter((x): x is HTMLElement => !!x);
    body.el.querySelector('.aio-live')?.replaceChildren(...kids);
    foot.set(key, () => []);
  }

  function pickTicket(pub: APub, key: string): void {
    prompt.set(key, () => [titleCard('Cut!', 'Who got it?', 'Tap the ticket of whoever guessed it.')]);
    const seats = players.map((p) => p.seat).filter((s) => s !== pub.actor && !pub.gone[s]);
    body.set(key, () => [
      h(
        'div',
        { class: `aio-tickets${seats.length > 9 ? ' many' : seats.length > 4 ? ' some' : ''}`, attrs: { role: 'group', 'aria-label': 'Who guessed it?' } },
        ...seats.map((s) => h('button', { class: 'aio-ticket', attrs: { type: 'button' }, on: { click: () => act({ t: 'got', by: s }) } }, face(s), h('span', { class: `aio-ticket-name${name(s).length > 10 ? ' long' : ''}`, text: name(s) }))),
      ),
    ]);
    foot.set(key, () => [bigButton('Nobody yet, keep acting', () => act({ t: 'back' }), { variant: 'ghost' })]);
  }

  function recap(pub: APub, key: string, shared: boolean): void {
    const teams = pub.mode === 'teams';
    const who = name(pub.actor);
    const word = pub.cards[pub.cards.length - 1];
    const absent = pub.end === 'away' || pub.end === 'left';
    prompt.set(key, () => {
      const why = pub.end === 'away' ? `${who} did not show up, so the turn is skipped.` : pub.end === 'left' ? `${who} left the set.` : '';
      if (teams) {
        const n = hits(pub);
        const card = titleCard(absent ? 'Cut!' : pub.end === 'stop' ? 'Cut! Turn ended early' : 'The film ran out', n ? plural(n, 'card') : 'No cards', h('p', {}, studioTag(pub.team), ` ${why || `with ${who} on stage`}`));
        return [h('div', { class: 'aio-verdict' }, n > 0 ? clapper('shut') : null, burnt(card, pub.end === 'time'))];
      }
      if (word?.r === 0) {
        const by = word.by >= 0;
        return [h('div', { class: 'aio-verdict' }, by ? ticketStub(word.by) : clapper('shut'), titleCard(by ? `${name(word.by)} got it!` : 'Somebody got it', word.w, by ? `1 point each for ${name(word.by)} and ${who}` : 'Nobody was named, so no points.'))];
      }
      if (!word) return [h('div', { class: 'aio-verdict' }, titleCard('Cut!', 'No scene', why))];
      return [h('div', { class: 'aio-verdict' }, burnt(titleCard(pub.end === 'time' ? 'The film ran out' : 'Cut!', word.w, why || (pub.end === 'stop' ? `${who} gave up. Nobody got it.` : `Nobody got it. ${who} was on stage.`)), pub.end === 'time'))];
    });
    const skipped = pub.cards.filter((c) => c.r === 1);
    body.set(key, () => [
      say(outlook(pub), 'loud'),
      pub.next >= 0 ? h('div', { class: 'aio-next' }, face(pub.next), h('span', {}, h('small', { text: pass ? 'Next, hand the phone to' : 'Next on stage' }), h('b', { text: pub.next === me ? 'You!' : name(pub.next) })), teams ? studioTag(pub.teamOf[pub.next]!) : null) : null,
      teams ? null : skipped.length ? say(`Skipped: ${skipped.map((c) => c.w).join(', ')}`) : null,
      board(pub),
      teams && pub.cards.length ? strip(pub.cards) : null,
    ]);
    const canNext = shared || (me >= 0 && !pub.gone[me]);
    foot.set(key, () => [canNext ? bigButton(pub.final ? 'Roll the credits' : 'Next scene', () => act({ t: 'next' }, shared ? Math.max(0, pub.gone.indexOf(false)) : undefined), { variant: 'primary' }) : null]);
  }

  const ticketStub = (s: Seat): HTMLElement => h('div', { class: 'aio-ticket stub', attrs: { 'aria-hidden': 'true' } }, face(s), h('span', { class: `aio-ticket-name${name(s).length > 10 ? ' long' : ''}`, text: name(s) }));

  /** The film sticks and burns away; the card behind it is the answer. */
  function burnt(card: HTMLElement, on: boolean): HTMLElement {
    if (on && !calm()) card.append(h('span', { class: 'aio-burn', attrs: { 'aria-hidden': 'true' } }, h('i'), h('i'), h('i'), h('i')));
    return card;
  }

  const MARK = ['✓', '✂', '✕'];
  const MARK_TEXT = ['guessed', 'skipped', 'not guessed'];
  const strip = (cards: CardLog[]): HTMLElement =>
    h('ol', { class: 'aio-filmstrip' }, ...cards.map((c) => h('li', { class: `r${c.r}` }, h('i', { text: MARK[c.r]!, attrs: { 'aria-hidden': 'true' } }), h('b', { text: c.w }), h('small', { text: MARK_TEXT[c.r]! }))));

  // ---- sound, buzz and the clapper that snaps over the scene
  function cues(pub: APub, actor: boolean): void {
    const old = shown;
    shown = { phase: pub.phase, turn: pub.turn, cards: pub.cards.length };
    if (!old) return;
    if (old.phase !== pub.phase || old.turn !== pub.turn) {
      if (pub.phase === 'ready') play('scene');
      else if (pub.phase === 'play' && old.phase === 'ready') play('roll');
      else if (pub.phase === 'who') play('clap');
      else if (pub.phase === 'recap') {
        play(pub.end === 'got' ? 'ticket' : pub.end === 'time' ? 'burn' : 'cut');
        // The actor has their back to the phone.
        if (actor && pub.end === 'time' && navigator.userActivation?.hasBeenActive) navigator.vibrate?.(250);
      }
    } else if (pub.phase === 'play' && pub.cards.length > old.cards) {
      const got = pub.cards[pub.cards.length - 1]!.r === 0;
      play(got ? 'clap' : 'skip');
      if (got) snap();
    }
  }

  function snap(): void {
    if (calm()) return;
    if (flashTimer) clearTimeout(flashTimer);
    frame.querySelector('.aio-snap')?.remove();
    const el = h('div', { class: 'aio-snap', attrs: { 'aria-hidden': 'true' } }, clapper('shut'));
    frame.append(el);
    flashTimer = setTimeout(() => el.remove(), 900);
  }

  // ---- the iris between scenes
  function openIris(): void {
    if (calm()) return;
    iris.classList.add('instant', 'shut');
    void iris.offsetWidth;
    iris.classList.remove('instant', 'shut');
  }

  return {
    update(view, viewer, canAct) {
      const before = cur?.view.pub;
      cur = { view, viewer, canAct };
      if (sceneTimer) return; // drawn when the iris has closed
      const cut = !!before && before.phase === 'recap' && view.pub.phase !== 'recap';
      if (cut && !pass && !calm() && root.offsetWidth > 0) {
        iris.classList.remove('instant');
        iris.classList.add('shut');
        sceneTimer = setTimeout(() => {
          sceneTimer = null;
          render();
          openIris();
        }, IRIS_MS);
        return;
      }
      render();
      if (!before || cut) openIris();
    },
    destroy() {
      if (sceneTimer) clearTimeout(sceneTimer);
      if (flashTimer) clearTimeout(flashTimer);
      peek.destroy();
      reel.destroy();
      frame.remove();
    },
  };
}
