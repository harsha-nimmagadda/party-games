/** Auto-discovers every src/games/<id>/index.ts (default export = GameDef). */
import type { GameDef } from './types';

const mods = import.meta.glob<{ default: GameDef }>('./*/index.ts', { eager: true });

export const GAMES: GameDef[] = Object.values(mods)
  .map((m) => m.default)
  .filter((g): g is GameDef => !!g && typeof g.id === 'string')
  .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));

export function getGame(id: string): GameDef | undefined {
  return GAMES.find((g) => g.id === id);
}
