/** Pieces shared by the online lobby and the big-room lobby. */
import type { GameDef } from '../games/types';
import { h } from '../ui/dom';

/** Settings folded into one line ("Settings · 5 rounds · 60 s"); tap to change. Stays open or shut across updates. */
export class SettingsFold {
  readonly el: HTMLDetailsElement;
  private line = h('span', { class: 'fold-line' });
  private box = h('div', { class: 'fold-body' });
  private key = '';

  constructor(open = false) {
    this.el = h('details', { class: 'fold' }, h('summary', null, h('span', { class: 'fold-title', text: 'Settings' }), this.line), this.box);
    this.el.open = open;
  }

  /** Rebuilds the form only when the game, its settings or the right to change them really changed. */
  render(game: GameDef | undefined, settings: unknown, form: (g: GameDef) => HTMLElement): void {
    const key = `${game?.id}|${JSON.stringify(settings)}`;
    if (key === this.key) return;
    this.key = key;
    this.line.textContent = game ? game.settings.summary(game.settings.parse(settings)) : '';
    this.box.replaceChildren();
    if (game) this.box.append(form(game));
  }
}

export function copyButton(text: string): HTMLButtonElement {
  const label = '📋 Copy invite link';
  const b = h('button', { class: 'btn small', text: label, attrs: { type: 'button' } });
  b.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(text);
      b.textContent = '✓ Copied';
    } catch {
      window.prompt('Copy this invite link:', text);
    }
    setTimeout(() => (b.textContent = label), 1800);
  });
  return b;
}

/** Replaces `el`'s children only when `key` changed since the last call (keeps focus, scroll and open menus). */
export function patch(el: HTMLElement, key: string, make: () => (Node | null)[]): void {
  if (el.dataset.key === key) return;
  el.dataset.key = key;
  el.replaceChildren(...make().filter((n): n is Node => n !== null));
}
