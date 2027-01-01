/**
 * One exhibit: a paper label on a wooden plinth under a glass dome. The dome can lift, faces can pop up from behind the
 * label, and the curator's stamp can hover over it and land. Everything is always in the page at its final size, so
 * nothing jumps; classes do the showing.
 */
import { h } from '../../ui/dom';
import { FitGroup } from '../_reveal/reveal';
import { print, stampTool } from './art';

export class Exhibit {
  readonly el: HTMLElement;
  private text = h('span', { class: 'bf-label-t' });
  private box = h('span', { class: 'bf-label-box' }, this.text);
  private label = h('div', { class: 'bf-label' }, this.box);
  private faces = h('div', { class: 'bf-faces', attrs: { 'aria-hidden': 'true' } });
  private plinth = h('span', { class: 'bf-plinth-t' });
  private print: HTMLElement | null = null;
  private fit: FitGroup;

  constructor(max = 34) {
    this.el = h('div', { class: 'bf-ex' }, this.faces, this.label, h('i', { class: 'bf-glass', attrs: { 'aria-hidden': 'true' } }), stampTool(), h('div', { class: 'bf-plinth' }, this.plinth));
    this.fit = new FitGroup([{ box: this.box, text: this.text }], { min: 12, max });
  }

  /** A new label, covered again. */
  set(text: string, plinth: string, look: 'paper' | 'empty' = 'paper'): void {
    this.el.classList.remove('lifted', 'hover', 'stamped', 'popped', 'down');
    this.print?.remove();
    this.print = null;
    this.faces.replaceChildren();
    this.write(text, look);
    this.plinth.textContent = plinth;
  }

  write(text: string, look: 'paper' | 'empty' = 'paper'): void {
    this.text.textContent = text;
    this.label.classList.toggle('empty', look === 'empty');
    this.fit.fit();
  }

  lift(): void {
    this.el.classList.add('lifted');
  }

  /** They look over the top of the label they believed. */
  pop(faces: HTMLElement[]): void {
    faces.forEach((f, i) => f.style.setProperty('--i', String(i)));
    this.faces.replaceChildren(...faces);
    this.faces.style.setProperty('--n', String(faces.length));
    void this.faces.offsetWidth;
    this.el.classList.add('popped');
  }

  hover(): void {
    this.el.classList.add('hover');
  }

  stamp(truth: boolean): void {
    this.el.classList.remove('hover');
    this.el.classList.add('down', 'stamped');
    this.print ??= this.label.appendChild(print(truth));
  }

  destroy(): void {
    this.fit.destroy();
  }
}
