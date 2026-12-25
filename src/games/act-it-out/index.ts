import { h } from '../../ui/dom';
import { adultToggle, segmented, toggle } from '../../ui/widgets';
import type { GameDef } from '../types';
import { guide } from './guide';
import { renderHero } from './hero';
import { renderResults } from './results';
import { plural, STUDIOS } from './studios';
import { DEFAULT_SETTINGS, engine, parseSettings, type AAction, type APriv, type APub, type ASettings, type AState } from './engine';
import '@fontsource/limelight/400.css';
import '@fontsource/josefin-sans/500.css';
import '@fontsource/josefin-sans/700.css';
import './theme.css';
import { createUI } from './ui';

/** Home-card icon: a clapperboard with a film star's face. viewBox 0 0 100 100, dark outlines. */
const icon = `
  <rect x="10" y="38" width="80" height="54" rx="6" fill="#2a2724" stroke="#1b1035" stroke-width="4"/>
  <path d="M10 28h80v13H10z" fill="#f4efe2" stroke="#1b1035" stroke-width="4" stroke-linejoin="round"/>
  <path d="M20 28h12l-9 13H11zM47 28h12l-9 13H38zM74 28h12l-9 13H65z" fill="#1b1035"/>
  <g transform="rotate(-17 12 26)"><path d="M10 13h80v13H10z" fill="#f4efe2" stroke="#1b1035" stroke-width="4" stroke-linejoin="round"/><path d="M20 13h12l9 13H29zM47 13h12l9 13H56z" fill="#1b1035"/></g>
  <circle cx="50" cy="66" r="19" fill="#f4efe2" stroke="#1b1035" stroke-width="3"/>
  <path d="M29 57q21 7 42 0" stroke="#c0392b" stroke-width="5" fill="none" stroke-linecap="round"/><path d="M35 56c0-20 30-20 30 0q-15 4-30 0z" fill="#c0392b" stroke="#1b1035" stroke-width="3"/>
  <circle cx="43" cy="66" r="2.6" fill="#1b1035"/><circle cx="57" cy="66" r="2.6" fill="#1b1035"/>
  <path d="M50 73c-4-3-7 2-11-1M50 73c4-3 7 2 11-1" stroke="#1b1035" stroke-width="3" fill="none" stroke-linecap="round"/>`;

/** One line about the length of a match, for the lobby and the start box. */
function lengthText(s: ASettings): string {
  const each = `${plural(s.turns, 'turn')} each`;
  return s.target > 0 ? `${each}, or until ${s.target} points` : each;
}

const game: GameDef<AState, AAction, APub, APriv, ASettings> = {
  id: 'act-it-out',
  name: 'Act It Out',
  blurb: 'Charades as a silent film: act it out without a word while the others shout their guesses.',
  rules: [
    'One player at a time is on stage and gets a secret card. Hold the curtain to read it, let go to hide it. Everyone else sees the category, the number of words and the reel.',
    'Act it out: no talking, no sounds, no pointing at things. The others shout their guesses.',
    'Everyone for themselves: when somebody has it, tap "Got it" and pick their ticket. The guesser and the actor each score 1 point.',
    'Teams (4 players or more): only the studio of the actor guesses. Every "Got it" scores 1 point and brings a new card, until the reel runs out.',
    'Skip swaps the card, as often as the settings allow. When the reel runs out, the card is shown to all.',
    'Everybody gets the same number of turns. With "Stop early" on, the match also ends after a full round in which one player or studio leads with that many points. If the top is tied, another round is played while there are turns left.',
    'After the last turn, equal points share the win.',
    'Online: an actor who does not look at the card for 30 seconds loses the turn (in teams, a team-mate steps in with a new card).',
  ],
  minPlayers: 3,
  maxPlayers: 16,
  passAndPlay: true,
  hiddenInfo: true,
  order: 50,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary: (s) => `${s.mode === 'teams' ? `${s.teams} teams (no teams with 3 players)` : 'Everyone for themselves'} · ${s.seconds}\u00a0s · ${lengthText(s)}${s.adult ? ' · 18+' : ''}`,
    form(get, set, disabled) {
      const teamNote = h('p', { class: 'aio-form-note' });
      const teamField = segmented<number>('Number of teams', [2, 3, 4].map((t) => ({ value: t, text: String(t), sub: `${t * 2}+ players` })), () => get().teams, (v) => upd({ teams: v as ASettings['teams'] }), { disabled });
      const sync = (s: ASettings) => {
        teamField.hidden = s.mode !== 'teams';
        teamNote.textContent = s.mode === 'teams' ? 'With 3 players there are no teams: everybody plays for themselves. Smaller groups get fewer teams.' : 'Anyone may guess. The guesser and the actor both score.';
      };
      const upd = (p: Partial<ASettings>) => {
        const s = { ...get(), ...p };
        set(s);
        sync(s);
      };
      sync(get());
      return h(
        'div',
        { class: 'settings-form' },
        segmented<string>('Who guesses', [{ value: 'ffa', text: 'Everyone', sub: 'each for themselves' }, { value: 'teams', text: 'Teams', sub: '4 or more players' }], () => get().mode, (v) => upd({ mode: v as ASettings['mode'] }), { disabled }),
        teamNote,
        teamField,
        segmented<number>('Time per turn', [60, 90, 120].map((t) => ({ value: t, text: `${t} s` })), () => get().seconds, (v) => upd({ seconds: v as ASettings['seconds'] }), { disabled }),
        segmented<number>('Skips per turn', [{ value: 0, text: 'None' }, { value: 1, text: '1' }, { value: 3, text: '3' }, { value: 99, text: 'Free' }], () => get().skips, (v) => upd({ skips: v as ASettings['skips'] }), { disabled }),
        segmented<number>('Turns on stage for each player', [1, 2, 3].map((t) => ({ value: t, text: String(t) })), () => get().turns, (v) => upd({ turns: v as ASettings['turns'] }), { disabled }),
        segmented<number>('Stop early at', [{ value: 0, text: 'Off' }, ...[5, 10, 20].map((t) => ({ value: t, text: String(t), sub: 'points' }))], () => get().target, (v) => upd({ target: v as ASettings['target'] }), { disabled }),
        h('p', { class: 'aio-form-note', text: 'The round is always played to the end, so everybody gets the same number of turns.' }),
        segmented<string>('Cards', [{ value: 'easy', text: 'Easy' }, { value: 'mixed', text: 'Mixed' }, { value: 'any', text: 'Tricky' }], () => get().level, (v) => upd({ level: v as ASettings['level'] }), { disabled }),
        toggle('Show category and number of words', () => get().hint, (v) => upd({ hint: v }), { disabled }),
        adultToggle(() => get().adult, (v) => upd({ adult: v }), disabled),
      );
    },
  },
  engine,
  createUI,
  teamStyle: [...STUDIOS],
  curtainNote: 'Only the actor may look now. Everyone else: turn away!',
  renderHero,
  renderHelp: () => guide(() => {}),
  renderResults,
};

export default game;
