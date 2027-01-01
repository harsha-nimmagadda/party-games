/** Answers of any length in boxes of a given size: one shared font size, whole words. */
export const longestWord = (text: string): number => Math.max(1, ...text.split(/[\s-]+/).map((w) => Array.from(w).length));

export interface FitItem {
  /** Has its size from the layout (not from its text) and hides what sticks out. */
  box: HTMLElement;
  /** A block inside it with the text. The font size is set here. */
  text: HTMLElement;
}

export class FitGroup {
  private ro: ResizeObserver | null = null;
  private dead = false;

  constructor(
    private items: FitItem[],
    private opts: { min: number; max: number },
  ) {
    if (typeof ResizeObserver !== 'undefined') {
      this.ro = new ResizeObserver(() => this.fit());
      for (const i of items) this.ro.observe(i.box);
    }
    void document.fonts?.ready.then(() => this.fit());
  }

  /** Half-pixel steps, by bisection: about seven measurements. */
  fit(): void {
    if (this.dead || !this.items.some((i) => i.box.clientHeight > 0)) return;
    const { min, max } = this.opts;
    this.wrap('normal');
    let lo = min * 2;
    let hi = max * 2;
    if (!this.fits(lo / 2)) {
      // One endless word: only now may it be split.
      this.wrap('anywhere');
      if (!this.fits(lo / 2)) hi = lo;
    }
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (this.fits(mid / 2)) lo = mid;
      else hi = mid - 1;
    }
    this.size(lo / 2);
  }

  private wrap(v: string): void {
    for (const i of this.items) i.text.style.overflowWrap = v;
  }

  private size(px: number): void {
    for (const i of this.items) i.text.style.fontSize = `${px}px`;
  }

  private fits(px: number): boolean {
    this.size(px);
    return this.items.every(({ box, text }) => {
      if (!box.clientHeight) return true;
      const cs = getComputedStyle(box);
      const room = box.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      return text.offsetHeight <= room + 0.5 && text.scrollWidth <= text.clientWidth + 1;
    });
  }

  destroy(): void {
    this.dead = true;
    this.ro?.disconnect();
  }
}
