/** Words as big as their box allows. Each word is one unbreakable piece, so a line only ever breaks between two words. */
import { h } from '../../ui/dom';

export class FitText {
  readonly el: HTMLElement;
  private inner = h('span', { class: 'oyh-fit-in' });
  private text = '';
  private watch: ResizeObserver | null = null;

  constructor(className = '', private max = 460) {
    this.el = h('div', { class: `oyh-fit ${className}`.trim() }, this.inner);
    if (typeof ResizeObserver !== 'undefined') {
      this.watch = new ResizeObserver(() => this.fit());
      this.watch.observe(this.el);
    }
    void document.fonts?.ready.then(() => this.fit());
  }

  set(text: string): void {
    if (text === this.text) return;
    this.text = text;
    this.inner.replaceChildren(...text.split(' ').flatMap((w, i) => [i ? ' ' : null, h('span', { text: w })]).filter((x) => x !== null));
    this.fit();
  }

  /** Largest whole pixel size at which nothing sticks out. */
  fit(): void {
    const w = this.el.clientWidth;
    const hh = this.el.clientHeight;
    if (!this.text || !w || !hh) return;
    let lo = 10;
    let hi = Math.min(this.max, hh);
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      this.inner.style.fontSize = `${mid}px`;
      if (this.inner.scrollWidth <= w && this.inner.offsetHeight <= hh) lo = mid;
      else hi = mid - 1;
    }
    this.inner.style.fontSize = `${lo}px`;
  }

  destroy(): void {
    this.watch?.disconnect();
    this.watch = null;
  }
}
