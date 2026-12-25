/**
 * Per-game theming. While a game's page, lobby or match is on screen, <html data-game="<id>"> is set, so a game's
 * own stylesheet can restyle everything for its world, including the shell's top bar, player strip, dialogs and
 * results (which live outside the game's mount). Scope every rule: html[data-game="clue-grid"] .modal { ... }
 */
export function setActiveGame(id: string | null): void {
  if (typeof document === 'undefined') return;
  if (id) document.documentElement.dataset.game = id;
  else delete document.documentElement.dataset.game;
}
