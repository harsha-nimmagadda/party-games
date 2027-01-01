/** Answers of any length in boxes of a given size: sizes that belong together, whole words. */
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
    /** `spread`: how much bigger than the smallest text of the group a shorter one may get (1 = all the same). */
    private opts: { min: number; max: number; spread?: number },
  ) {
    // A transition on the font size (some reduced-motion styles leave one on everything) would spoil the measuring.
    for (const i of items) i.text.style.transition = 'none';
    if (typeof ResizeObserver !== 'undefined') {
      this.ro = new ResizeObserver(() => this.fit());
      for (const i of items) this.ro.observe(i.box);
    }
    void document.fonts?.ready.then(() => this.fit());
  }

  /** Finds each text's own best size in half-pixel steps, then evens them out. */
  fit(): void {
    if (this.dead) return;
    const shown = this.items.filter((i) => i.box.clientHeight > 0);
    if (!shown.length) return;
    const own = shown.map((i) => this.best(i));
    const cap = Math.min(...own) * (this.opts.spread ?? 1);
    shown.forEach((i, k) => (i.text.style.fontSize = `${Math.min(own[k]!, cap)}px`));
  }

  private best(i: FitItem): number {
    const { min, max } = this.opts;
    i.text.style.overflowWrap = 'normal';
    let lo = min * 2;
    let hi = max * 2;
    if (!this.fits(i, min)) {
      // One endless word: only now may it be split.
      i.text.style.overflowWrap = 'anywhere';
      if (!this.fits(i, min)) return min;
    }
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (this.fits(i, mid / 2)) lo = mid;
      else hi = mid - 1;
    }
    return lo / 2;
  }

  private fits({ box, text }: FitItem, px: number): boolean {
    text.style.fontSize = `${px}px`;
    const cs = getComputedStyle(box);
    const room = box.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    return text.offsetHeight <= room + 0.5 && text.scrollWidth <= text.clientWidth + 1;
  }

  destroy(): void {
    this.dead = true;
    this.ro?.disconnect();
  }
}
