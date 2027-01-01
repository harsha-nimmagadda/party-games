/**
 * All labels of a round side by side, each on its own numbered stand: for picking, and once more while the curator is on
 * the way. Built once per round and then updated, so a tap never rebuilds what is under the finger.
 */
import { h } from '../../ui/dom';
import { FitGroup } from '../_reveal/reveal';

export const letter = (i: number): string => String.fromCharCode(65 + i);

/** Small labels only: a very long word may break in the middle, with a hyphen. */
export const soft = (text: string): string => text.replace(/\p{L}{15,}/gu, (w) => `${w.slice(0, Math.ceil(w.length / 2))}\u00ad${w.slice(Math.ceil(w.length / 2))}`);

export class Gallery {
  readonly el = h('div', { class: 'bf-gallery', attrs: { role: 'group', 'aria-label': 'The labels' } });
  private cases: { el: HTMLButtonElement; note: HTMLElement }[] = [];
  private fit: FitGroup | null = null;
  private key = '';

  constructor(private onPick: (i: number) => void) {}

  update(key: string, answers: string[], st: { mine: number; picked: number; open: boolean }): void {
    if (key !== this.key) {
      this.key = key;
      this.fit?.destroy();
      const items: { box: HTMLElement; text: HTMLElement }[] = [];
      this.cases = answers.map((a, i) => {
        const text = h('span', { class: 'bf-case-t', text: soft(a) });
        const box = h('span', { class: 'bf-case-box' }, text);
        const note = h('span', { class: 'bf-case-note' });
        items.push({ box, text });
        const el = h('button', { class: 'bf-case', attrs: { type: 'button' }, on: { click: () => this.onPick(i) } }, h('b', { class: 'bf-letter', text: letter(i) }), box, note);
        return { el, note };
      });
      this.el.replaceChildren(...this.cases.map((c) => c.el));
      for (const c of [2, 3, 4]) this.el.style.setProperty(`--r${c}`, String(Math.ceil(answers.length / c))); // rows when there are c columns
      this.el.classList.toggle('many', answers.length > 6);
      this.el.classList.toggle('odd', answers.length % 2 === 1);
      this.fit = new FitGroup(items, { min: 11, max: 26, spread: 1.35 });
    }
    this.cases.forEach(({ el, note }, i) => {
      const own = i === st.mine;
      const on = i === st.picked;
      el.disabled = !st.open || own;
      el.classList.toggle('own', own);
      el.classList.toggle('on', on);
      el.setAttribute('aria-pressed', String(on));
      note.textContent = own ? 'Yours' : on ? (st.open ? '✓' : 'Your pick') : '';
      note.hidden = !note.textContent;
    });
  }

  refit(): void {
    this.fit?.fit();
  }

  destroy(): void {
    this.fit?.destroy();
  }
}
