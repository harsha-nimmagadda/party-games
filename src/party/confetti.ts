/**
 * Confetti burst: ~48 absolutely positioned bits animated with one CSS keyframe (transform + opacity only, no
 * canvas, no rAF loop), removed after 1.8 s. Cheap enough for low-end phones. Respects prefers-reduced-motion.
 */
import { h } from '../ui/dom';
import { SEAT_PALETTE } from './colors';

export function burstConfetti(host: HTMLElement = document.body, opts: { count?: number; colors?: readonly string[] } = {}): void {
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  const colors = opts.colors ?? SEAT_PALETTE.slice(0, 8);
  const layer = h('div', { class: 'confetti', attrs: { 'aria-hidden': 'true' } });
  const n = opts.count ?? 48;
  for (let i = 0; i < n; i++) {
    const bit = h('i');
    const angle = (Math.random() - 0.5) * Math.PI * 0.9;
    const dist = 30 + Math.random() * 45;
    bit.style.cssText =
      `--x:${(Math.sin(angle) * dist).toFixed(1)}vw;--y:${(-Math.cos(angle) * dist * 0.9).toFixed(1)}vh;` +
      `--r:${Math.round(Math.random() * 720 - 360)}deg;--d:${Math.round(Math.random() * 200)}ms;` +
      `background:${colors[i % colors.length]};${i % 3 === 0 ? 'border-radius:50%;' : ''}`;
    layer.append(bit);
  }
  host.append(layer);
  setTimeout(() => layer.remove(), 1800);
}

/** Sweep up at once (the screen it belonged to is gone). */
export function clearConfetti(): void {
  for (const l of document.querySelectorAll('.confetti')) l.remove();
}
