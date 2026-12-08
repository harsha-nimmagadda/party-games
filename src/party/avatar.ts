/** Player avatars: a coloured disc with initials (colour = seatColor). Names are inserted with textContent. */
import { h } from '../ui/dom';
import { seatColor } from './colors';

/** "Mia Wong" -> "MW", "zed" -> "Z", "🎉 Party" -> "🎉P". At most 2 symbols. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  const first = (w: string) => Array.from(w)[0] ?? '';
  const s = words.length === 1 ? first(words[0]!) : first(words[0]!) + first(words[words.length - 1]!);
  return s.toUpperCase();
}

export type AvatarSize = 'sm' | 'md' | 'lg' | 'xl';

/** `<span class="avatar">` for a player. Pass `color` to override (e.g. a team colour). */
export function avatar(name: string, seat: number, size: AvatarSize = 'md', color?: string): HTMLElement {
  const el = h('span', { class: `avatar av-${size}`, text: initials(name), attrs: { 'aria-hidden': 'true' } });
  el.style.setProperty('--av', color ?? seatColor(seat));
  return el;
}

/** Avatar + name in one row (for lists, vote tallies...). */
export function playerTag(name: string, seat: number, opts: { size?: AvatarSize; color?: string; suffix?: string } = {}): HTMLElement {
  return h('span', { class: 'ptag' }, avatar(name, seat, opts.size ?? 'sm', opts.color), h('span', { class: 'ptag-name', text: name + (opts.suffix ?? '') }));
}
