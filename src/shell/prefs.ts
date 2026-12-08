/** Saved user preferences. */
import type { BotLevel } from '../net/api';
import { readStore, writeStore } from '../ui/storage';

export interface LocalSeatPref {
  name: string;
  /** 'human' or a bot level. */
  kind: 'human' | BotLevel;
}

export interface Prefs {
  name: string;
  /** Last settings per game id (raw; always re-parsed by the game). */
  settings: Record<string, unknown>;
  /** Last local seat setup per game id. */
  seats: Record<string, LocalSeatPref[]>;
}

const KEY = 'pg.prefs.v1';

export function loadPrefs(): Prefs {
  const d: Prefs = { name: '', settings: {}, seats: {} };
  try {
    const raw = readStore(KEY);
    if (!raw) return d;
    const p = JSON.parse(raw) as Partial<Prefs>;
    return {
      name: typeof p.name === 'string' ? p.name.slice(0, 20) : '',
      settings: p.settings && typeof p.settings === 'object' ? p.settings : {},
      seats: p.seats && typeof p.seats === 'object' ? p.seats : {},
    };
  } catch {
    return d;
  }
}

export function savePrefs(p: Prefs): void {
  writeStore(KEY, JSON.stringify(p));
}

export function displayName(p: Prefs): string {
  return p.name.trim() || 'Player';
}
