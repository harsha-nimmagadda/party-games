import { h } from '../../ui/dom';
import { adultToggle, segmented } from '../../ui/widgets';
import type { GameDef } from '../types';
import { DEFAULT_SETTINGS, engine, parseSettings, type BFAction, type BFPriv, type BFPub, type BFSettings, type BFState } from './engine';
import { guide } from './guide';
import { renderHero } from './hero';
import { renderResults } from './results';
import '@fontsource/abril-fatface/400.css';
import '@fontsource/lora/500.css';
import '@fontsource/lora/700.css';
import './theme.css';
import { createUI } from './ui';

/** Home-card icon: a label with a big stamp under a glass dome. */
const icon = `
  <rect x="6" y="6" width="88" height="88" rx="14" fill="#1a524f" stroke="#1b1035" stroke-width="4"/>
  <path d="M24 8v84M42 8v84M60 8v84M78 8v84" stroke="#123c3a" stroke-width="3"/>
  <path d="M22 78V44a28 28 0 0 1 56 0v34z" fill="#e8f6f1" opacity=".35"/>
  <path d="M22 78V44a28 28 0 0 1 56 0v34z" fill="none" stroke="#e8f6f1" stroke-width="3.5"/>
  <circle cx="50" cy="14" r="5" fill="#e6bf66" stroke="#1b1035" stroke-width="3"/>
  <path d="M31 44c1-8 6-14 12-16" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round"/>
  <rect x="14" y="76" width="72" height="12" rx="3" fill="#a0602e" stroke="#1b1035" stroke-width="3.5"/>
  <g transform="rotate(-9 50 58)"><rect x="25" y="43" width="50" height="29" rx="4" fill="#f6ecd2" stroke="#1b1035" stroke-width="3.5"/><rect x="29" y="47" width="42" height="21" rx="3" fill="none" stroke="#b3261e" stroke-width="3"/><path d="M36 64V51h8M36 57h6M49 51v13M55 51v13M55 51h4c5 0 5 6 0 6h-4 5c6 0 6 7 0 7h-5" fill="none" stroke="#b3261e" stroke-width="3.4"/></g>`;

const game: GameDef<BFState, BFAction, BFPub, BFPriv, BFSettings> = {
  id: 'big-fat-fib',
  name: 'Big Fat Fib',
  blurb: 'Strange true facts with a blank. Fill it with a fib good enough to fool your friends.',
  rules: [
    'Every round shows a strange but true fact with a blank. Secretly write a fib that fits (up to 40 characters). What you have typed when the time is up is handed in for you.',
    'Then all labels go on show: every fib and the true answer, in no special order and all in capitals. Pick the one you believe. You can never pick your own.',
    'The curator stamps the labels TRUE or FIB. Only then you see who wrote what.',
    'Finding the truth: 1000 points. Your fib: 500 points for every player who believes it.',
    'Stuck? "Borrow a fib" hands in a ready-made one. It earns half: 250 points per player. The same happens if you send nothing.',
    'Two players with the same fib share one label, and both get the points for it.',
    'The last round counts double, for the truth and for fibs.',
    'The best fib of the night is the home-made one that fooled the most players. Likes settle a tie.',
    'If only one player is left, the museum closes early.',
  ],
  minPlayers: 3,
  maxPlayers: 12,
  passAndPlay: false,
  hiddenInfo: true,
  order: 90,
  icon,
  renderHero,
  renderHelp: () => guide(() => {}),
  renderResults,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary: (s) => `${s.rounds} rounds · ${s.write}\u00a0s to write · ${s.pick}\u00a0s to pick${s.adult ? ' · 18+' : ''}`,
    form(get, set, disabled) {
      return h(
        'div',
        { class: 'settings-form' },
        segmented<number>('Rounds', [5, 7, 10].map((r) => ({ value: r, text: String(r) })), () => get().rounds, (v) => set({ ...get(), rounds: v as BFSettings['rounds'] }), { disabled }),
        segmented<number>('Time to write', [45, 60, 90].map((r) => ({ value: r, text: `${r} s` })), () => get().write, (v) => set({ ...get(), write: v as BFSettings['write'] }), { disabled }),
        segmented<number>('Time to pick', [20, 30].map((r) => ({ value: r, text: `${r} s` })), () => get().pick, (v) => set({ ...get(), pick: v as BFSettings['pick'] }), { disabled }),
        adultToggle(() => get().adult, (v) => set({ ...get(), adult: v }), disabled),
      );
    },
  },
  engine,
  createUI,
};

export default game;
