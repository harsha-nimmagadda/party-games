/**
 * Writing your own cutting: a sheet over the stage that stays above the phone's keyboard, with the whole headline on it
 * while you type. What is in the box survives closing it.
 */
import { Countdown } from '../../party/kit';
import { h } from '../../ui/dom';
import { TEXT_MAX } from './engine';
import { tooStrong } from './language';
import { frontPage, refit } from './page';

export interface EditorOpts {
  adult: boolean;
  /** The headline as it would read with this text. */
  preview: (text: string) => { prompt: number; fills: (string | null)[] };
  paste: (text: string) => void;
  takeOut: () => void;
}

export class Editor {
  readonly el: HTMLElement;
  readonly countdown = new Countdown();
  private page = h('div', { class: 'fb-edit-page' });
  private input: HTMLInputElement;
  private count = h('span', { class: 'fb-edit-count' });
  private note = h('p', { class: 'fb-edit-note', attrs: { 'aria-live': 'polite' } });
  private ok = h('button', { class: 'btn primary', text: 'Paste it in', attrs: { type: 'submit' } });
  private out = h('button', { class: 'btn ghost', attrs: { type: 'button' }, on: { click: () => (this.pasted && this.opts?.takeOut(), this.close()) } });
  private pasted = false;
  private opts: EditorOpts | null = null;
  private back: HTMLElement | null = null;
  private fit = () => {
    const v = window.visualViewport;
    this.el.style.top = `${v?.offsetTop ?? 0}px`;
    this.el.style.height = `${v?.height ?? window.innerHeight}px`;
  };

  constructor(private changed: (text: string) => void) {
    this.input = h('input', { class: 'fb-edit-input', attrs: { type: 'text', maxlength: String(TEXT_MAX), placeholder: 'e.g. a slightly haunted sofa', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'true', enterkeyhint: 'done', 'aria-label': 'Your own words' } });
    this.input.addEventListener('input', () => this.sync());
    const form = h('form', { class: 'fb-edit-form', on: { submit: (e) => (e.preventDefault(), this.commit()) } }, h('div', { class: 'fb-edit-box' }, this.input, this.count), this.note, h('div', { class: 'fb-edit-btns' }, this.out, this.ok));
    this.el = h('div', { class: 'fb-edit', attrs: { role: 'dialog', 'aria-label': 'Write your own words', hidden: '' }, on: { keydown: (e) => (e as KeyboardEvent).key === 'Escape' && (e.stopPropagation(), this.close()) } }, this.countdown.el, this.page, form);
  }

  get open(): boolean {
    return !this.el.hidden;
  }

  show(text: string, pasted: boolean, opts: EditorOpts): void {
    this.opts = opts;
    this.pasted = pasted;
    this.back = document.activeElement as HTMLElement | null;
    this.input.value = text;
    this.out.textContent = pasted ? 'Take it out' : 'Cancel';
    this.el.hidden = false;
    this.page.replaceChildren();
    this.fit();
    window.visualViewport?.addEventListener('resize', this.fit);
    window.visualViewport?.addEventListener('scroll', this.fit);
    this.sync();
    this.input.focus();
  }

  private get text(): string {
    return this.input.value.replace(/\s+/g, ' ').trim();
  }

  private sync(): void {
    if (!this.opts) return;
    const text = this.text;
    const n = Array.from(this.input.value).length;
    const bad = tooStrong(text, this.opts.adult);
    this.count.textContent = String(TEXT_MAX - n);
    this.count.classList.toggle('low', n > TEXT_MAX - 10);
    this.note.textContent = bad
      ? this.opts.adult || tooStrong(text, true)
        ? 'That word is hurtful, so we do not print it. Please try another one.'
        : 'That word is too strong for this paper. Please try a milder one.'
      : 'Works best as a thing: \u201ca...\u201d, \u201cthe...\u201d or \u201cmy...\u201d';
    this.note.classList.toggle('bad', bad);
    this.ok.disabled = !text || bad;
    const { prompt, fills } = this.opts.preview(text);
    const page = frontPage(prompt, fills, { max: 30 });
    this.page.replaceChildren(page);
    refit(page.querySelector('.fb-lead')!);
    this.changed(text);
  }

  /** Use what is written, if it can be used. */
  commit(): boolean {
    if (!this.open || this.ok.disabled) return false;
    const text = this.text;
    this.close();
    this.opts!.paste(text);
    return true;
  }

  close(): void {
    if (this.el.hidden) return;
    this.el.hidden = true;
    window.visualViewport?.removeEventListener('resize', this.fit);
    window.visualViewport?.removeEventListener('scroll', this.fit);
    this.input.blur();
    if (this.back?.isConnected) this.back.focus({ preventScroll: true });
  }

  destroy(): void {
    this.close();
    this.countdown.destroy();
  }
}
