/** The ticket. Real and blank tickets have the same parts in the same places and colours: only the words differ. */
import { shortList } from '../_secret/count';
import { h } from '../../ui/dom';
import { ticketArt } from './art';
import type { UCPriv } from './engine';
import { roleText } from './locations';
import { placeName } from './words';

const row = (label: string, value: string, cls: string): HTMLElement => h('span', { class: `uc-tk-row ${cls}` }, h('small', { text: label }), h('b', { text: value }));

export function ticketFace(priv: UCPriv | null, name: (s: number) => string): HTMLElement {
  const face = (place: string, role: string, tip: string): HTMLElement => h('span', { class: 'uc-tk' }, row('Going to', place, 'place'), row('You are', role, 'role'), h('span', { class: 'uc-tk-tip', text: tip }));
  if (!priv) return face('No ticket', 'watching', 'You get a ticket in the next match.');
  if (!priv.spy) return face(placeName(priv.loc), roleText(priv.loc, priv.role), 'Show that you know it, but stay vague.');
  return face('Blank ticket', priv.fellow.length ? `a spy, with ${shortList(priv.fellow.map(name))}` : 'the spy', 'Listen, bluff, and work out the place.');
}

export const ticketCover = (): HTMLElement =>
  h('span', { class: 'uc-tk-cover' }, ticketArt('press'), h('span', {}, h('b', { text: 'Hold to see your ticket' }), h('small', { text: 'Let go and it closes' })));
