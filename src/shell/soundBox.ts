/** Sound button (match bar, home) and its little box: on/off and volume. */
import { openModal } from '../ui/dialog';
import { h } from '../ui/dom';
import { toggle } from '../ui/widgets';
import { sfx } from './sfx';

function openSoundBox(onChange: () => void): void {
  const vol = h('input', { class: 'vol', attrs: { type: 'range', min: '0', max: '100', step: '5', 'aria-label': 'Volume' } });
  vol.value = String(Math.round(sfx.volume * 100));
  vol.disabled = sfx.muted;
  vol.addEventListener('input', () => sfx.setVolume(Number(vol.value) / 100));
  vol.addEventListener('change', () => sfx.play('claim'));
  const on = toggle(
    'Sound',
    () => !sfx.muted,
    (v) => {
      sfx.setMuted(!v);
      vol.disabled = !v;
      onChange();
      sfx.play('claim');
    },
  );
  openModal({ title: 'Sound', variant: 'small', transient: true, body: [on, h('label', { class: 'field' }, h('span', { class: 'field-label', text: 'Volume' }), vol)] });
}

export function soundButton(cls: string, label = false): HTMLButtonElement {
  const b = h('button', { class: cls, attrs: { type: 'button', 'aria-label': 'Sound', title: 'Sound' } });
  const sync = () => (b.textContent = (sfx.muted ? '🔇' : '🔊') + (label ? ' Sound' : ''));
  sync();
  b.addEventListener('click', () => openSoundBox(sync));
  return b;
}
