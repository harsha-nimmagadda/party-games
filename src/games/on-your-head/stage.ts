/**
 * The guesser's full-screen turn: coach's countdown, then the card. Left half = pass, right half = got it, always, with the
 * arrow keys too. "End turn" needs two taps, so a palm on the screen does not end anything.
 * It lives inside the match screen, so whatever takes that away takes this away as well.
 */
import { h } from '../../ui/dom';
import { coach, deckTag, dress, mark } from './art';
import { cardDeck, cardText, deckById, type Deck } from './decks';
import { FitText } from './fit';

const ARM_MS = 2600;
const REACT_MS = 620;

export type Answer = 'hit' | 'skip';

export class TurnStage {
  readonly el: HTMLElement;
  private clock = h('span', { class: 'oyh-clock', attrs: { role: 'timer', 'aria-label': 'Seconds left' } });
  private score = h('span', { class: 'oyh-tally' });
  private stopText = h('span', { text: 'End turn' });
  private stopBtn: HTMLButtonElement;
  private zones: HTMLButtonElement[];
  private tagHost = h('div', { class: 'oyh-tag-host' });
  private word = new FitText('oyh-word');
  private blind = h('div', { class: 'oyh-blind' });
  private blindLast = h('p', { class: 'oyh-blind-last' });
  private count = h('div', { class: 'oyh-count' });
  private digit = h('span', { class: 'oyh-digit' });
  private countHint = h('p', { class: 'oyh-count-hint' });
  private hint = h('p', { class: 'oyh-hint', attrs: { 'aria-live': 'polite' } });
  private reaction: HTMLElement | null = null;
  private reactTimer: ReturnType<typeof setTimeout> | null = null;
  private armTimer: ReturnType<typeof setTimeout> | null = null;
  private armedAt = 0;
  private playing = false;
  private shownCard: number | null = null;
  private onKey = (e: KeyboardEvent) => this.key(e);

  constructor(
    private onAnswer: (a: Answer) => void,
    private onStop: () => void,
  ) {
    const zone = (a: Answer) =>
      h(
        'button',
        { class: `oyh-zone ${a === 'hit' ? 'got' : 'pass'}`, attrs: { type: 'button', 'aria-label': a === 'hit' ? 'Got it' : 'Pass' }, on: { click: () => this.onAnswer(a) } },
        h('span', { class: 'oyh-zone-label' }, mark(a === 'hit' ? 'got' : 'pass'), h('b', { text: a === 'hit' ? 'Got it' : 'Pass' })),
      );
    this.zones = [zone('skip'), zone('hit')];
    this.stopBtn = h('button', { class: 'oyh-stop', attrs: { type: 'button' }, on: { click: () => this.stop() } }, this.stopText);
    this.blind.append(h('b', { class: 'oyh-blind-q', text: '?', attrs: { 'aria-hidden': 'true' } }), h('p', { class: 'oyh-blind-text', text: 'Your friends see the word. You guess it.' }), this.blindLast);
    this.count.append(coach(), h('div', { class: 'oyh-count-say', attrs: { 'aria-live': 'assertive' } }, this.digit, this.countHint));
    this.el = h(
      'div',
      { class: 'oyh-stage', attrs: { tabindex: '-1', role: 'region', 'aria-label': 'Your turn' } },
      h('span', { class: 'oyh-band top' }),
      h('span', { class: 'oyh-band bottom' }),
      ...this.zones,
      h('div', { class: 'oyh-stage-main' }, this.tagHost, this.word.el, this.blind),
      this.count,
      this.hint,
      h('div', { class: 'oyh-stage-top' }, this.stopBtn, this.clock, this.score),
    );
    this.el.hidden = true;
    window.addEventListener('keydown', this.onKey);
  }

  private open(): void {
    if (!this.el.hidden) return;
    this.el.hidden = false;
    this.disarm();
    this.el.focus({ preventScroll: true });
  }

  showCount(setting: string, hint: string): void {
    this.playing = false;
    this.shownCard = null;
    this.word.set('');
    this.blindLast.textContent = '';
    this.dressFor(deckById(setting) ?? null);
    this.el.classList.remove('low');
    this.toggle();
    this.countHint.textContent = hint;
    this.hint.textContent = '';
    this.open();
  }

  /** `card` null: this phone must not show it (online), so its player sees a question mark. */
  showPlay(setting: string, card: number | null, got: number): void {
    this.playing = true;
    this.toggle(card === null);
    this.score.replaceChildren(mark('got'), String(got));
    this.score.setAttribute('aria-label', `${got} right so far`);
    if (card === null) this.dressFor(deckById(setting) ?? null);
    else if (card !== this.shownCard) {
      this.dressFor(cardDeck(card));
      this.word.set(cardText(card));
    }
    this.shownCard = card;
    this.open();
    this.word.fit();
  }

  private toggle(blind = false): void {
    this.count.hidden = this.playing;
    this.tagHost.hidden = !this.playing;
    this.word.el.hidden = !this.playing || blind;
    this.blind.hidden = !this.playing || !blind;
    this.clock.hidden = this.score.hidden = !this.playing;
    for (const z of this.zones) z.hidden = !this.playing;
  }

  private dressFor(deck: Deck | null): void {
    dress(this.el, deck);
    this.tagHost.replaceChildren(deckTag(deck));
  }

  say(digit: string, big: boolean): void {
    if (this.digit.textContent === digit) return;
    this.digit.textContent = digit;
    this.digit.classList.toggle('big', big);
    this.digit.style.animation = 'none';
    void this.digit.offsetWidth;
    this.digit.style.animation = '';
  }

  time(text: string, low: boolean): void {
    if (this.clock.textContent !== text) this.clock.textContent = text;
    this.el.classList.toggle('low', low);
  }

  note(text: string): void {
    if (this.hint.textContent !== text) this.hint.textContent = text;
  }

  /** The finished card flies off to its side. `code` names it, which is fine: it is done. */
  react(got: boolean, code: number): void {
    this.clearReaction();
    this.blindLast.textContent = `The last word was: ${cardText(code)}`;
    const el = h('div', { class: `oyh-react ${got ? 'got' : 'pass'}`, attrs: { 'aria-hidden': 'true' } }, mark(got ? 'got' : 'pass'), h('b', { text: got ? 'Got it!' : 'Pass' }));
    this.reaction = el;
    this.el.append(el);
    this.reactTimer = setTimeout(() => this.clearReaction(), REACT_MS);
  }

  private clearReaction(): void {
    if (this.reactTimer) clearTimeout(this.reactTimer);
    this.reactTimer = null;
    this.reaction?.remove();
    this.reaction = null;
  }

  private stop(): void {
    const now = performance.now();
    if (!this.armTimer) {
      this.armedAt = now;
      this.stopText.textContent = 'Tap again to end';
      this.stopBtn.classList.add('armed');
      this.armTimer = setTimeout(() => this.disarm(), ARM_MS);
      return;
    }
    if (now - this.armedAt < 300) return;
    this.disarm();
    this.onStop();
  }

  private disarm(): void {
    if (this.armTimer) clearTimeout(this.armTimer);
    this.armTimer = null;
    this.stopBtn.classList.remove('armed');
    this.stopText.textContent = 'End turn';
  }

  private key(e: KeyboardEvent): void {
    if (this.el.hidden || !this.el.offsetWidth || e.ctrlKey || e.metaKey || e.altKey) return;
    const a: Answer | null = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 'hit' : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? 'skip' : null;
    if (!a && e.key !== 'Escape') return;
    e.preventDefault();
    if (e.repeat) return;
    if (!a) this.stop();
    else if (this.playing) this.onAnswer(a);
  }

  hide(): void {
    if (this.el.hidden) return;
    this.el.hidden = true;
    this.playing = false;
    this.shownCard = null;
    this.word.set('');
    this.hint.textContent = '';
    this.digit.textContent = '';
    this.el.classList.remove('low');
    this.disarm();
    this.clearReaction();
  }

  destroy(): void {
    this.hide();
    this.word.destroy();
    window.removeEventListener('keydown', this.onKey);
    this.el.remove();
  }
}
