import '@fontsource/overpass/500.css';
import '@fontsource/overpass/700.css';
import '@fontsource/overpass/800.css';
import '@fontsource/staatliches/400.css';
import './theme.css';
import { h } from '../../ui/dom';
import { segmented } from '../../ui/widgets';
import type { GameDef } from '../types';
import { DEFAULT_SETTINGS, engine, matchMinutes, parseSettings, type UCAction, type UCPriv, type UCPub, type UCSettings, type UCState } from './engine';
import { guide } from './guide';
import { renderHero } from './hero';
import { renderResults } from './results';
import { createUI } from './ui';

/** Home-card icon: a ticket with a question mark, under the station clock at midnight. viewBox 0 0 100 100. */
const icon = `
  <circle cx="50" cy="31" r="25" fill="#f4e8cf" stroke="#1b1035" stroke-width="5"/>
  <path d="M50 31V13" stroke="#1b1035" stroke-width="5" stroke-linecap="round"/><path d="M50 10v3M71 31h-3M29 31h3" stroke="#1b1035" stroke-width="4"/><circle cx="50" cy="31" r="3.500" fill="#b23a48"/>
  <g transform="rotate(-8 50 70)"><path d="M9 48h82v15a7 7 0 0 0 0 14v15H9V77a7 7 0 0 0 0-14z" fill="#ffd166" stroke="#1b1035" stroke-width="5" stroke-linejoin="round"/><path d="M11.500 50.500h77v8h-77z" fill="#b23a48"/><path d="M43 70c0-9 14-9 14 0 0 5-7 5-7 9M50 84.500v.5" stroke="#1b1035" stroke-width="5" stroke-linecap="round" fill="none"/></g>`;

/** The form does not know how many people will play, so it shows three table sizes. */
const SIZES = [4, 8, 12];
const lengthLine = (s: UCSettings): string => `Whole match, at most: ${SIZES.map((n) => `${matchMinutes(n, s)}\u00a0min with ${n}`).join(', ')} players.`;
const span = (s: UCSettings): string => {
  const [a, b] = [matchMinutes(SIZES[0]!, s), matchMinutes(SIZES[2]!, s)];
  return a === b ? `up to ${a}\u00a0min` : `${a} to ${b}\u00a0min`;
};

const game: GameDef<UCState, UCAction, UCPub, UCPriv, UCSettings> = {
  id: 'undercover',
  name: 'Undercover',
  blurb: 'Everyone holds a ticket to the same place. Only the spy\'s ticket is blank.',
  rules: [
    'Hold your ticket to read it: it names a place and who you are there. The spy\'s ticket is blank.',
    'The player shown asks somebody a question about the place, out loud. Whoever was asked answers, then asks somebody else.',
    'Good answers show that you know the place without telling the spy where it is.',
    'If you are the spy: listen, answer as if you knew, and cross off places until you can work it out.',
    'Accuse: once per round you can accuse somebody. The clock stops and all but the accused vote. More than two thirds must say yes. Anyone who does not vote in time is left out, as long as half of the voters have voted.',
    'If the vote fails, the clock goes on. If it passes, the ticket is turned over and the round ends.',
    'Name the place: the spy can do this at any time while the clock runs, but not during a vote. Right or wrong, the round ends.',
    'When the clock runs out, everyone votes in secret. The one with the most votes is turned over. A tie lets the spy get away.',
    'Points when the spy is caught or guesses wrong: 1 for everybody else, 2 for the player whose accusation did it.',
    'Points when the spy gets away: 2. For naming the right place: 4.',
    'With 11 players or more there is a second spy, with 21 or more a third. The spies know each other, and one caught spy ends the round.',
  ],
  minPlayers: 3,
  maxPlayers: 12,
  bigRoomMax: 30,
  passAndPlay: true,
  hiddenInfo: true,
  curtainNote: 'Everyone else: eyes on the departures board!',
  order: 120,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary: (s) => `${s.rounds} rounds · ${s.minutes === 'auto' ? 'clock fits the table' : `${s.minutes}\u00a0min each`} · ${s.spies === 'auto' ? '' : `${s.spies === 1 ? '1 spy' : `${s.spies} spies`} · `}${span(s)}`,
    form(get, set, disabled) {
      const total = h('p', { class: 'uc-length', text: lengthLine(get()), attrs: { 'aria-live': 'polite' } });
      const put = (part: Partial<UCSettings>): void => {
        const s = { ...get(), ...part };
        set(s);
        total.textContent = lengthLine(s);
      };
      return h(
        'div',
        { class: 'settings-form' },
        segmented<number>('Rounds', [2, 3, 5].map((r) => ({ value: r, text: String(r) })), () => get().rounds, (v) => put({ rounds: v as UCSettings['rounds'] }), { disabled }),
        segmented<string>(
          'Clock per round',
          [{ value: 'auto', text: 'Fits the table', sub: '3 to 9 min' }, ...['3', '5', '8'].map((m) => ({ value: m, text: `${m} min` }))],
          () => String(get().minutes),
          (v) => put({ minutes: v === 'auto' ? 'auto' : (Number(v) as 3 | 5 | 8) }),
          { disabled },
        ),
        segmented<string>(
          'Spies',
          [
            { value: 'auto', text: 'Auto', sub: 'by table size' },
            { value: '1', text: '1' },
            { value: '2', text: '2', sub: '6+ players' },
            { value: '3', text: '3', sub: '9+ players' },
          ],
          () => String(get().spies),
          (v) => put({ spies: v === 'auto' ? 'auto' : (Number(v) as 1 | 2 | 3) }),
          { disabled },
        ),
        total,
      );
    },
  },
  engine,
  createUI,
  renderHero,
  renderHelp: () => guide(() => undefined),
  renderResults,
};

export default game;
