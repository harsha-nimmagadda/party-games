import '@fontsource/im-fell-english-sc/latin-400.css';
import '@fontsource/cabin-condensed/latin-500.css';
import '@fontsource/cabin-condensed/latin-600.css';
import '@fontsource/cabin-condensed/latin-700.css';
import '@fontsource/cabin-condensed/latin-ext-600.css';
import '@fontsource/cabin-condensed/latin-ext-700.css';
import { h } from '../../ui/dom';
import { adultToggle, segmented } from '../../ui/widgets';
import type { GameDef } from '../types';
import { heroMarkup } from './art';
import { AUTO_TIMER_S, CREWS, DEFAULT_SETTINGS, engine, parseSettings, type CGAction, type CGPriv, type CGPub, type CGSettings, type CGState } from './engine';
import { guideCard, openGuide } from './guide';
import { renderResults } from './results';
import './theme.css';
import { createUI } from './ui';

const timerText = (t: CGSettings['timer']) => (t === 'auto' ? `${AUTO_TIMER_S / 60} min turns online` : t === 0 ? 'no timer' : `${t} s turns`);

/** Home-card icon: a corner of the chart with a coral gem, a tide shell, the whirlpool and a shovel. */
const icon = `
  <path d="M9 13Q50 6 91 11Q96 50 90 90Q50 95 10 89Q5 50 9 13Z" fill="#f3e3bd" stroke="#1b1035" stroke-width="4" stroke-linejoin="round"/>
  <rect x="18" y="19" width="29" height="28" rx="6" fill="#c5402e" stroke="#1b1035" stroke-width="3"/>
  <path d="M26 26h13l5 6-11.5 12L21 32z M21 32h23" fill="#ffd9c0" stroke="#1b1035" stroke-width="2" stroke-linejoin="round"/>
  <rect x="53" y="18" width="29" height="28" rx="6" fill="#1f8a98" stroke="#1b1035" stroke-width="3"/>
  <path d="M67.5 42c-2 0-2.5-1-3-2-5-2-8-5-8-9 0-5 5-8 11-8s11 3 11 8c0 4-3 7-8 9-.5 1-1 2-3 2zM67.5 23v16M61 25l3.5 14M74 25l-3.5 14" fill="#d6f2ee" stroke="#1b1035" stroke-width="2" stroke-linejoin="round"/>
  <rect x="18" y="53" width="29" height="28" rx="6" fill="#4b2e83" stroke="#1b1035" stroke-width="3"/>
  <path d="M33 67c1.5-1.5 4 0 3 2-1 3-6 3-7-1-1-5 4-8 8-6 6 3 5 11 0 13-7 3-14-2-13-9" fill="none" stroke="#e7d3ff" stroke-width="2.6" stroke-linecap="round"/>
  <rect x="53" y="52" width="29" height="28" rx="6" fill="#fff6dd" stroke="#1b1035" stroke-width="3"/>
  <path d="M58 78c-1-6 1-11 5-14l8 8c-3 4-7 6-13 6z" fill="#f0b93a" stroke="#1b1035" stroke-width="2.5" stroke-linejoin="round"/>
  <path d="m67 68 14-14m-4-4 8 8" stroke="#1b1035" stroke-width="4" stroke-linecap="round"/>`;

const game: GameDef<CGState, CGAction, CGPub, CGPriv, CGSettings> = {
  id: 'clue-grid',
  name: 'Clue Grid',
  blurb: 'Two crews, one chart of words. Give one-word clues and dig up your treasure first.',
  rules: [
    'Two crews, Coral (gems) and Tide (shells), share a chart of 25 words. Each round one player per crew is the Navigator.',
    'Only the Navigators see the key: which tiles hide which crew’s treasure, which are empty sand, and where the whirlpool is.',
    'On your turn your Navigator gives ONE word and a number: how many tiles it fits. The word may not be on the chart, or be part of a word on it.',
    'The crew plants flags on tiles and digs them up one by one: up to the number plus one digs (0 or ∞ means no limit). You may stop after one dig.',
    'Your own treasure: dig on. Empty sand or the other crew’s treasure: your turn is over. The whirlpool: your crew loses the round!',
    'The crew that has all its treasure first wins the round (the crew that starts has 9 tiles, the other 8). Win the most rounds to win the match.',
    'If people leave and only one player is left in a crew, a digger from the other crew changes sides. If nobody can be spared, the match ends.',
  ],
  minPlayers: 4,
  maxPlayers: 16,
  bigRoomMax: 60,
  passAndPlay: false,
  hiddenInfo: true,
  order: 10,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary: (s) =>
      [s.rounds === 1 ? '1 round' : `best of ${s.rounds}`, timerText(s.timer), s.giver === 'rotate' ? 'Navigators rotate' : 'same Navigators', s.teams === 'shuffle' ? 'shuffled crews' : 'crews by seat', s.adult ? '18+' : ''].filter(Boolean).join(' · '),
    form(get, set, disabled) {
      return h(
        'div',
        { class: 'settings-form' },
        segmented<number>('Match', [1, 3, 5].map((r) => ({ value: r, text: r === 1 ? '1 round' : `Best of ${r}` })), () => get().rounds, (v) => set({ ...get(), rounds: v as CGSettings['rounds'] }), { disabled }),
        segmented<string>(
          'Turn timer',
          (['auto', 60, 90, 120, 180, 0] as const).map((t) => ({ value: String(t), text: t === 'auto' ? 'Auto' : t ? `${t} s` : 'Off', sub: t === 'auto' ? '3 min online' : t ? undefined : 'waits for everyone' })),
          () => String(get().timer),
          (v) => set({ ...get(), timer: (v === 'auto' ? v : Number(v)) as CGSettings['timer'] }),
          { disabled },
        ),
        segmented<string>(
          'Navigator',
          [
            { value: 'rotate', text: 'Rotate', sub: 'new one each round' },
            { value: 'fixed', text: 'Fixed', sub: 'same player' },
          ],
          () => get().giver,
          (v) => set({ ...get(), giver: v as CGSettings['giver'] }),
          { disabled },
        ),
        segmented<string>(
          'Crews',
          [
            { value: 'shuffle', text: 'Shuffle', sub: 'random, balanced' },
            { value: 'alternate', text: 'By seat', sub: '1st Coral, 2nd Tide' },
          ],
          () => get().teams,
          (v) => set({ ...get(), teams: v as CGSettings['teams'] }),
          { disabled },
        ),
        adultToggle(() => get().adult, (v) => set({ ...get(), adult: v }), disabled),
      );
    },
  },
  engine,
  createUI,
  teamStyle: CREWS.map(({ name, color }) => ({ name, color })),
  curtainNote: 'The key is only for the Navigator. Everyone else: look away!',
  renderHelp() {
    const host = h('div');
    host.append(guideCard(() => host.remove()));
    return host;
  },
  renderHero() {
    const el = h('div', { class: 'cg-hero' });
    el.innerHTML = heroMarkup;
    el.append(h('button', { class: 'btn small', text: 'How it works in 3 steps', attrs: { type: 'button' }, on: { click: openGuide } }));
    return el;
  },
  renderResults,
};

export default game;
