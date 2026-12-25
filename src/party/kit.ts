/**
 * PARTY KIT: DOM building blocks for game UIs (party games are text and button heavy). Every widget here:
 *  - inserts player text with textContent only (never innerHTML),
 *  - is created ONCE and then updated (so typed text, focus and scroll survive the shell's frequent update() calls),
 *  - uses the theme classes in src/style.css (pk-*), big touch targets, works from 360 px wide.
 *
 *   const scr = new PartyScreen(ctx.mount);            // header (round / phase / timer), prompt card, body, footer
 *   scr.setHeader('Round 2 of 5', 'Vote!');
 *   scr.setPrompt(promptCard('The secret word', 'Lighthouse'));
 *   scr.setBody(myVoteGrid.el);
 *   scr.setFooter(bigButton('Done', () => ctx.act({ t: 'done' }), { variant: 'primary' }));
 *
 * Other pieces: ./countdown.ts (timer bar), ./avatar.ts, ./colors.ts (seat / team colours), ./confetti.ts,
 * ./draw.ts (drawing pad + compact stroke encoding), ./tilt.ts (phone-on-forehead tilt), ./wakelock.ts.
 */
import type { PlayerInfo, Seat } from '../games/types';
import { h, type Child } from '../ui/dom';
import { avatar } from './avatar';
import { seatColor, teamColor, teamName } from './colors';
import { clearConfetti } from './confetti';
import { Countdown } from './countdown';

export { avatar, playerTag, initials } from './avatar';
export { seatColor, teamColor, teamName, TEAM_COLORS, TEAM_NAMES, MAX_TEAMS } from './colors';
export { burstConfetti } from './confetti';
export { Countdown } from './countdown';

// ---- layout -----------------------------------------------------------------------------------

/**
 * Standard party screen: a header row (round label, phase label, optional countdown), a big prompt card, a
 * scrolling body and a sticky footer for the main actions. Sections are hidden while empty.
 */
export class PartyScreen {
  readonly el: HTMLElement;
  readonly countdown = new Countdown();
  private roundEl = h('span', { class: 'pk-round' });
  private phaseEl = h('span', { class: 'pk-phase' });
  private promptEl = h('div', { class: 'pk-prompt-wrap' });
  private bodyEl = h('div', { class: 'pk-body' });
  private footEl = h('div', { class: 'pk-foot' });

  constructor(mount: HTMLElement, opts: { className?: string } = {}) {
    this.el = h(
      'div',
      { class: `pk-screen ${opts.className ?? ''}`.trim() },
      h('div', { class: 'pk-head' }, this.roundEl, this.phaseEl, this.countdown.el),
      this.promptEl,
      this.bodyEl,
      this.footEl,
    );
    mount.replaceChildren(this.el);
    this.promptEl.hidden = this.footEl.hidden = true;
  }

  setHeader(round: string, phase = ''): void {
    if (this.roundEl.textContent !== round) this.roundEl.textContent = round;
    if (this.phaseEl.textContent !== phase) {
      if (this.phaseEl.textContent) clearConfetti();
      this.phaseEl.textContent = phase;
    }
  }

  setPrompt(...nodes: Child[]): void {
    this.promptEl.replaceChildren();
    for (const n of nodes) if (n) this.promptEl.append(n);
    this.promptEl.hidden = this.promptEl.childElementCount === 0;
  }

  setBody(...nodes: Child[]): void {
    this.bodyEl.replaceChildren();
    for (const n of nodes) if (n) this.bodyEl.append(n);
  }

  setFooter(...nodes: Child[]): void {
    this.footEl.replaceChildren();
    for (const n of nodes) if (n) this.footEl.append(n);
    this.footEl.hidden = this.footEl.childElementCount === 0;
  }

  /** The body element, for games that manage their own children (keep persistent widgets there). */
  get body(): HTMLElement {
    return this.bodyEl;
  }

  destroy(): void {
    this.countdown.destroy();
    this.el.remove();
  }
}

/** Big prompt card: small label on top, large main text, optional sub line. `tone` tints it. */
export function promptCard(label: string, main: string | Node, opts: { sub?: string; tone?: 'normal' | 'secret' | 'good' | 'bad' | 'team'; color?: string } = {}): HTMLElement {
  const card = h(
    'div',
    { class: `pk-prompt tone-${opts.tone ?? 'normal'}` },
    label ? h('div', { class: 'pk-prompt-label', text: label }) : null,
    typeof main === 'string' ? h('div', { class: 'pk-prompt-main', text: main }) : h('div', { class: 'pk-prompt-main' }, main),
    opts.sub ? h('div', { class: 'pk-prompt-sub', text: opts.sub }) : null,
  );
  if (opts.color) card.style.setProperty('--tone', opts.color);
  return card;
}

/** Short centred note ("Waiting for the others…"). */
export function note(text: string, opts: { pulse?: boolean } = {}): HTMLElement {
  return h('p', { class: `pk-note${opts.pulse ? ' pulse' : ''}`, text });
}

// ---- buttons ----------------------------------------------------------------------------------

export interface BigButtonOpts {
  variant?: 'primary' | 'danger' | 'good' | 'ghost';
  sub?: string;
  disabled?: boolean;
  /** Accent colour (e.g. a team colour) for the button background. */
  color?: string;
}

/** Large touch-friendly button (min 56 px high). */
export function bigButton(text: string, onClick: () => void, opts: BigButtonOpts = {}): HTMLButtonElement {
  const b = h(
    'button',
    { class: `btn big pk-big ${opts.variant ?? ''}`.trim(), attrs: { type: 'button' }, on: { click: () => onClick() } },
    h('span', { class: 'big-main', text }),
    opts.sub ? h('span', { class: 'big-sub', text: opts.sub }) : null,
  );
  b.disabled = !!opts.disabled;
  if (opts.color) b.style.setProperty('--btn', opts.color);
  return b;
}

/** A row of buttons that share the width (wraps on narrow screens). */
export function buttonRow(...buttons: (HTMLElement | null | false)[]): HTMLElement {
  return h('div', { class: 'pk-row' }, ...buttons);
}

// ---- text entry -------------------------------------------------------------------------------

export interface TextEntryOpts {
  max: number;
  placeholder?: string;
  multiline?: boolean;
  submitText?: string;
  /** Called with the trimmed text (non-empty). Clean it again in parseAction: never trust the UI. */
  onSubmit: (text: string) => void;
  /** Clear the box after a submit (default true). */
  clearOnSubmit?: boolean;
  autocomplete?: boolean;
}

/** Text box with a live character counter and a submit button. Create once; call setDisabled / clear as needed. */
export class TextEntry {
  readonly el: HTMLElement;
  readonly input: HTMLInputElement | HTMLTextAreaElement;
  private counter: HTMLElement;
  private btn: HTMLButtonElement;

  constructor(private opts: TextEntryOpts) {
    const attrs: Record<string, string> = {
      maxlength: String(opts.max),
      placeholder: opts.placeholder ?? '',
      autocomplete: 'off',
      spellcheck: opts.autocomplete ? 'true' : 'false',
      autocapitalize: 'sentences',
      enterkeyhint: 'send',
      'aria-label': opts.placeholder ?? 'Your answer',
    };
    this.input = opts.multiline ? h('textarea', { class: 'pk-input', attrs: { ...attrs, rows: '3' } }) : h('input', { class: 'pk-input', attrs: { ...attrs, type: 'text' } });
    this.counter = h('span', { class: 'pk-count' });
    this.btn = h('button', { class: 'btn primary pk-send', text: opts.submitText ?? 'Send', attrs: { type: 'submit' } });
    const form = h('form', { class: 'pk-entry', on: { submit: (e) => (e.preventDefault(), this.submit()) } }, h('div', { class: 'pk-entry-box' }, this.input, this.counter), this.btn);
    this.input.addEventListener('input', () => this.sync());
    if (opts.multiline) {
      this.input.addEventListener('keydown', (e) => {
        const k = e as KeyboardEvent;
        if (k.key === 'Enter' && (k.ctrlKey || k.metaKey)) {
          k.preventDefault();
          this.submit();
        }
      });
    }
    this.el = form;
    this.sync();
  }

  get value(): string {
    return this.input.value.trim();
  }

  private sync(): void {
    const n = Array.from(this.input.value).length;
    this.counter.textContent = `${n}/${this.opts.max}`;
    this.counter.classList.toggle('full', n >= this.opts.max);
    this.btn.disabled = this.input.disabled || this.value.length === 0;
  }

  submit(): void {
    const v = this.value;
    if (!v || this.input.disabled) return;
    this.opts.onSubmit(v);
    if (this.opts.clearOnSubmit !== false) this.clear();
  }

  clear(): void {
    this.input.value = '';
    this.sync();
  }

  setDisabled(d: boolean): void {
    this.input.disabled = d;
    this.sync();
  }

  focus(): void {
    this.input.focus();
  }
}

// ---- voting -----------------------------------------------------------------------------------

export interface VoteOption {
  /** Stable id sent in your action (a seat, an answer index...). */
  id: number;
  label: string;
  sub?: string;
  /** Show this player's avatar on the option. */
  seat?: Seat;
  color?: string;
  disabled?: boolean;
}

export interface VoteGridState {
  options: VoteOption[];
  /** Currently selected ids (from the view, or local while choosing). */
  selected: number[];
  /** Locked (already voted, not your turn...). */
  disabled?: boolean;
  /** After the reveal: option id -> voter seats. Shows voter avatars and counts on each option. */
  reveal?: Record<number, Seat[]>;
  /** Highlight these ids after the reveal (correct answer, the spy...). */
  highlight?: number[];
}

/**
 * Grid of big option buttons. `max` = how many may be picked (1 = radio). onPick(ids) fires on every tap with the
 * new selection; the game decides whether a tap submits right away or a separate "Lock in" button does.
 */
export class VoteGrid {
  readonly el: HTMLElement;
  private state: VoteGridState = { options: [], selected: [] };

  constructor(
    private players: PlayerInfo[],
    private opts: { max?: number; onPick: (ids: number[]) => void; columns?: number },
  ) {
    this.el = h('div', { class: 'pk-votes', attrs: { role: 'group' } });
    if (opts.columns) this.el.style.setProperty('--cols', String(opts.columns));
  }

  update(st: VoteGridState): void {
    this.state = st;
    const max = this.opts.max ?? 1;
    const revealed = !!st.reveal;
    this.el.replaceChildren(
      ...st.options.map((o) => {
        const on = st.selected.includes(o.id);
        const voters = st.reveal?.[o.id] ?? [];
        const b = h(
          'button',
          {
            class: `pk-vote${on ? ' on' : ''}${revealed ? ' revealed' : ''}${st.highlight?.includes(o.id) ? ' hl' : ''}`,
            attrs: { type: 'button', 'aria-pressed': String(on) },
            on: { click: () => this.tap(o.id, max) },
          },
          o.seat !== undefined ? avatar(this.players[o.seat]?.name ?? o.label, o.seat, 'md') : null,
          h('span', { class: 'pk-vote-text' }, h('span', { class: 'pk-vote-label', text: o.label }), o.sub ? h('span', { class: 'pk-vote-sub', text: o.sub }) : null),
          revealed ? h('span', { class: 'pk-vote-count', text: String(voters.length) }) : null,
          revealed && voters.length ? h('span', { class: 'pk-voters' }, ...voters.slice(0, 12).map((s) => avatar(this.players[s]?.name ?? '?', s, 'sm'))) : null,
        );
        const ink = o.color ?? (o.seat !== undefined ? seatColor(o.seat) : undefined);
        if (ink) b.style.setProperty('--ink', ink);
        b.disabled = !!st.disabled || !!o.disabled;
        return b;
      }),
    );
  }

  private tap(id: number, max: number): void {
    const cur = this.state.selected;
    let next: number[];
    if (max === 1) next = [id];
    else if (cur.includes(id)) next = cur.filter((x) => x !== id);
    else if (cur.length < max) next = [...cur, id];
    else return;
    this.update({ ...this.state, selected: next });
    this.opts.onPick(next);
  }
}

/** Options for "pick a player" grids (accuse, who is voting on the shared phone...). */
export function playerOptions(players: PlayerInfo[], filter: (p: PlayerInfo) => boolean = () => true, sub?: (p: PlayerInfo) => string | undefined): VoteOption[] {
  return players.filter(filter).map((p) => ({ id: p.seat, label: p.name, seat: p.seat, sub: sub?.(p) }));
}

// ---- teams ------------------------------------------------------------------------------------

/** Coloured pill "Pink team" (or a custom label). Up to 6 teams. */
export function teamBadge(team: number, label?: string): HTMLElement {
  const el = h('span', { class: 'pk-team', text: label ?? `${teamName(team)} team` });
  el.style.setProperty('--team', teamColor(team));
  return el;
}

// ---- secrets ----------------------------------------------------------------------------------

/**
 * A card that hides its content until tapped (tap again to hide): for showing a role / secret word on your own phone
 * without the person next to you reading it. Starts hidden. Call `set()` to change the content.
 */
export class SecretCard {
  readonly el: HTMLButtonElement;
  private shown = false;
  private front: HTMLElement;
  private back: HTMLElement;

  constructor(private hint = 'Tap to reveal') {
    this.front = h('div', { class: 'pk-secret-front' });
    this.back = h('div', { class: 'pk-secret-back' }, h('span', { class: 'pk-secret-eye', text: '👀' }), h('span', { text: this.hint }));
    this.el = h('button', { class: 'pk-secret', attrs: { type: 'button', 'aria-pressed': 'false' }, on: { click: () => this.toggle() } }, this.back, this.front);
    this.sync();
  }

  set(...nodes: Child[]): void {
    this.front.replaceChildren();
    for (const n of nodes) if (n) this.front.append(n);
  }

  toggle(force?: boolean): void {
    this.shown = force ?? !this.shown;
    this.sync();
  }

  private sync(): void {
    this.el.classList.toggle('shown', this.shown);
    this.el.setAttribute('aria-pressed', String(this.shown));
    this.front.hidden = !this.shown;
    this.back.hidden = this.shown;
  }
}

// ---- reveal / scoreboard ----------------------------------------------------------------------

export interface RevealRow {
  label: string;
  value?: string;
  seat?: Seat;
  color?: string;
  highlight?: boolean;
}

/** Rows that slide in one after another (CSS animation only). Re-create to replay. */
export function revealList(players: PlayerInfo[], rows: RevealRow[], opts: { stepMs?: number } = {}): HTMLElement {
  const step = opts.stepMs ?? 140;
  return h(
    'ol',
    { class: 'pk-reveal' },
    ...rows.map((r, i) => {
      const li = h(
        'li',
        { class: `pk-reveal-row${r.highlight ? ' hl' : ''}` },
        r.seat !== undefined ? avatar(players[r.seat]?.name ?? r.label, r.seat, 'sm', r.color) : null,
        h('span', { class: 'pk-reveal-label', text: r.label }),
        r.value !== undefined ? h('span', { class: 'pk-reveal-value', text: r.value }) : null,
      );
      li.style.setProperty('--d', `${i * step}ms`);
      if (r.color) li.style.setProperty('--ink', r.color);
      return li;
    }),
  );
}

/**
 * Scoreboard with bars that grow in (CSS). `delta` shows "+3" bubbles for points gained this round.
 * Sorted high to low; ties keep seat order.
 */
export function scoreboard(players: PlayerInfo[], scores: number[], opts: { delta?: number[]; teams?: number[]; limit?: number; me?: Seat | null } = {}): HTMLElement {
  const order = players.map((p) => p.seat).sort((a, b) => (scores[b] ?? 0) - (scores[a] ?? 0) || a - b);
  const top = Math.max(1, ...scores.map((s) => s ?? 0));
  const shown = order.slice(0, opts.limit ?? 50);
  return h(
    'ol',
    { class: 'pk-scores' },
    ...shown.map((seat, i) => {
      const p = players[seat]!;
      const sc = scores[seat] ?? 0;
      const d = opts.delta?.[seat] ?? 0;
      const color = opts.teams ? teamColor(opts.teams[seat] ?? 0) : seatColor(seat);
      const li = h(
        'li',
        { class: `pk-score-row${opts.me === seat ? ' me' : ''}` },
        h('span', { class: 'pk-score-rank', text: String(i + 1) }),
        avatar(p.name, seat, 'sm', opts.teams ? color : undefined),
        h('span', { class: 'pk-score-name', text: p.name }),
        h('span', { class: 'pk-score-bar' }, h('i')),
        h('span', { class: 'pk-score-val', text: String(sc) }),
        d ? h('span', { class: `pk-score-delta${d < 0 ? ' neg' : ''}`, text: d > 0 ? `+${d}` : String(d) }) : null,
      );
      li.style.setProperty('--ink', color);
      li.style.setProperty('--w', `${Math.max(0, Math.round((sc / top) * 100))}%`);
      li.style.setProperty('--d', `${Math.min(i, 15) * 70}ms`);
      return li;
    }),
  );
}

/** Inject a game's CSS once (call from createUI). Remove it in destroy() if you like; it is harmless to keep. */
export function injectStyle(id: string, css: string): void {
  if (document.getElementById(`style-${id}`)) return;
  const el = document.createElement('style');
  el.id = `style-${id}`;
  el.textContent = css;
  document.head.append(el);
}
