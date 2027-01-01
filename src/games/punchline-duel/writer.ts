/**
 * The writing desk: one prompt at a time, a box for two lines, the draft kept until it is sent. When a phone's keyboard
 * takes half the screen, the desk becomes a sheet that fits exactly in what is left (clock, prompt, box, Send).
 */
import { h } from '../../ui/dom';
import { draft } from './draft';
import { ANSWER_MAX } from './engine';
import { STARTERS } from './prompts';

const KEYBOARD_PX = 130;

export class Writer {
  readonly el: HTMLElement;
  private input = h('textarea', { class: 'pd-input', attrs: { rows: '2', maxlength: String(ANSWER_MAX), placeholder: 'Your funniest answer', autocomplete: 'off', spellcheck: 'true', autocapitalize: 'sentences', enterkeyhint: 'send', 'aria-label': 'Your answer' } });
  private count = h('span', { class: 'pd-count-left', attrs: { 'aria-hidden': 'true' } });
  private send = h('button', { class: 'btn primary pd-send', text: 'Send', attrs: { type: 'submit' } });
  private help = h('button', { class: 'btn small ghost', text: 'Help me start', attrs: { type: 'button' }, on: { click: () => this.inspire() } });
  private prompt = -1;
  private starter = '';
  private at = Math.floor(Math.random() * STARTERS.length);
  private vv = typeof window !== 'undefined' ? window.visualViewport : null;
  private onView = () => this.place();

  constructor(
    private sheet: HTMLElement,
    private onSend: (prompt: number, text: string) => void,
  ) {
    this.el = h('form', { class: 'pd-entry', on: { submit: (e) => (e.preventDefault(), this.submit()) } }, h('div', { class: 'pd-entry-box' }, this.input, this.count), h('div', { class: 'pd-entry-row' }, this.help, this.send));
    this.input.addEventListener('input', () => {
      draft.set(this.prompt, this.bare ? '' : this.input.value);
      this.sync();
    });
    this.input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      this.submit();
    });
    this.input.addEventListener('focus', this.onView);
    this.input.addEventListener('blur', this.onView);
    this.vv?.addEventListener('resize', this.onView);
    this.vv?.addEventListener('scroll', this.onView);
  }

  /** A new prompt brings back its draft; the same one again changes nothing (typing goes on). */
  open(prompt: number): void {
    if (prompt === this.prompt) return;
    this.prompt = prompt;
    this.starter = '';
    this.input.value = draft.get(prompt);
    this.sync();
    setTimeout(() => this.prompt === prompt && this.el.isConnected && this.input.focus({ preventScroll: true }), 60);
  }

  close(): void {
    this.prompt = -1;
    this.sheet.classList.remove('pd-sheet');
  }

  /** The clock has run out: what is typed is better than nothing, unless it is only a given opening. */
  timeUp(): boolean {
    if (this.prompt < 0 || this.bare || !this.input.value.trim()) return false;
    this.submit();
    return true;
  }

  private get bare(): boolean {
    return this.starter !== '' && this.input.value.trim() === this.starter.trim();
  }

  private submit(): void {
    const text = this.input.value.trim();
    if (!text || this.prompt < 0) return;
    this.onSend(this.prompt, text);
  }

  /** Puts an opening in the box. Never over something the player typed. */
  private inspire(): void {
    if (this.input.value.trim() && !this.bare) return;
    this.at = (this.at + 1 + Math.floor(Math.random() * 5)) % STARTERS.length;
    this.starter = this.input.value = STARTERS[this.at]!;
    this.sync();
    this.input.focus();
  }

  private sync(): void {
    const n = Array.from(this.input.value).length;
    this.count.textContent = String(ANSWER_MAX - n);
    this.count.classList.toggle('low', ANSWER_MAX - n <= 10);
    this.send.disabled = !this.input.value.trim();
    this.help.disabled = !!this.input.value.trim() && !this.bare;
  }

  private place(): void {
    const vv = this.vv;
    const up = !!vv && document.activeElement === this.input && this.el.isConnected && window.innerHeight - vv.height > KEYBOARD_PX;
    this.sheet.classList.toggle('pd-sheet', up);
    if (!up) return;
    this.sheet.style.setProperty('--pd-top', `${Math.round(vv.offsetTop)}px`);
    this.sheet.style.setProperty('--pd-h', `${Math.round(vv.height)}px`);
  }

  destroy(): void {
    this.close();
    this.vv?.removeEventListener('resize', this.onView);
    this.vv?.removeEventListener('scroll', this.onView);
  }
}
