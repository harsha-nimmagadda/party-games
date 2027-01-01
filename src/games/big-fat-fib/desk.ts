/**
 * The writing desk: one blank label for your fib, and the way out for the stuck ("Borrow a fib"). When a phone's keyboard
 * takes half the screen, the desk becomes a sheet that fits exactly in what is left (clock, fact, label, buttons).
 * What is typed survives a reload (this tab only) and is sent when the time is up.
 */
import { h } from '../../ui/dom';
import { LIE_MAX } from './engine';

const KEYBOARD_PX = 130;
const KEY = 'pg.big-fat-fib.draft';

const draft = {
  get(k: string): string {
    try {
      const d: unknown = JSON.parse(sessionStorage.getItem(KEY) ?? 'null');
      return Array.isArray(d) && d[0] === k && typeof d[1] === 'string' ? d[1] : '';
    } catch {
      return '';
    }
  },
  set(k: string, text: string): void {
    try {
      sessionStorage.setItem(KEY, JSON.stringify([k, text]));
    } catch {
      /* blocked storage: then only the text box remembers */
    }
  },
};

export class Desk {
  readonly el: HTMLElement;
  private input = h('textarea', { class: 'bf-input', attrs: { rows: '1', maxlength: String(LIE_MAX), placeholder: 'Your believable fib', autocomplete: 'off', spellcheck: 'true', autocapitalize: 'sentences', enterkeyhint: 'send', 'aria-label': 'Your fib' } });
  private count = h('span', { class: 'bf-count', attrs: { 'aria-hidden': 'true' } });
  private send = h('button', { class: 'btn primary bf-send', text: 'Hand it in', attrs: { type: 'submit' } });
  private loan: HTMLButtonElement;
  private loanSub = h('small');
  private refusal = h('p', { class: 'bf-refused', text: 'The curator can\'t hang that one. Try a different fib.', attrs: { role: 'alert' } });
  private key = '';
  private warn = 0;
  private vv = typeof window !== 'undefined' ? window.visualViewport : null;
  private place = () => this.onView();

  constructor(
    private sheet: HTMLElement,
    private on: { send(text: string): void; borrow(): void; type(text: string): void; refuse(): void },
  ) {
    this.loan = h('button', { class: 'btn ghost bf-loan', attrs: { type: 'button' }, on: { click: () => this.key && this.on.borrow() } }, h('span', { text: 'Borrow a fib' }), this.loanSub);
    this.el = h('form', { class: 'bf-desk', on: { submit: (e) => (e.preventDefault(), this.submit()) } }, this.refusal, h('div', { class: 'bf-input-box' }, this.input, this.count), h('div', { class: 'bf-desk-row' }, this.loan, this.send));
    this.input.addEventListener('input', () => {
      if (/\n/.test(this.input.value)) this.input.value = this.input.value.replace(/\s*\n\s*/g, ' ');
      draft.set(this.key, this.input.value);
      this.refusal.hidden = true;
      this.sync();
    });
    this.input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      this.submit();
    });
    this.input.addEventListener('focus', this.place);
    this.input.addEventListener('blur', this.place);
    this.vv?.addEventListener('resize', this.place);
    this.vv?.addEventListener('scroll', this.place);
    this.refusal.hidden = true;
  }

  /** A new round brings an empty label; the same one again changes nothing (typing goes on). */
  open(key: string, warn: number, loan: string): void {
    this.loanSub.textContent = loan;
    if (key !== this.key) {
      this.key = key;
      this.warn = warn;
      this.input.value = draft.get(key);
      this.refusal.hidden = true;
      this.sync();
      setTimeout(() => this.key === key && this.el.isConnected && !document.querySelector('.backdrop') && this.input.focus({ preventScroll: true }), 60);
    } else if (warn > this.warn) {
      this.warn = warn;
      this.refusal.hidden = true;
      void this.refusal.offsetWidth;
      this.refusal.hidden = false;
      this.on.refuse();
      this.input.select();
    }
  }

  close(): void {
    if (this.key) draft.set('', '');
    this.key = '';
    this.sheet.classList.remove('bf-sheet');
  }

  /** The clock has run out: what is typed is better than a borrowed one. */
  timeUp(): void {
    if (this.key) this.submit();
  }

  private submit(): void {
    const text = this.input.value.trim();
    if (text && this.key) this.on.send(text);
  }

  private sync(): void {
    const left = LIE_MAX - Array.from(this.input.value).length;
    this.count.textContent = String(left);
    this.count.classList.toggle('low', left <= 8);
    this.send.disabled = !this.input.value.trim();
    this.input.classList.toggle('long', this.input.value.length > 24);
    this.on.type(this.input.value.trim());
  }

  private onView(): void {
    const vv = this.vv;
    const up = !!vv && document.activeElement === this.input && this.el.isConnected && window.innerHeight - vv.height > KEYBOARD_PX;
    this.sheet.classList.toggle('bf-sheet', up);
    if (!up) return;
    this.sheet.style.setProperty('--bf-top', `${Math.round(vv.offsetTop)}px`);
    this.sheet.style.setProperty('--bf-h', `${Math.round(vv.height)}px`);
  }

  destroy(): void {
    this.close();
    this.vv?.removeEventListener('resize', this.place);
    this.vv?.removeEventListener('scroll', this.place);
  }
}
