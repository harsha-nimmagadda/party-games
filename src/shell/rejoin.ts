/** Remembers the online room this device was last in, so a reload or a dropped connection has a way back. */
export interface RejoinInfo {
  code: string;
  token: string;
  /** Game name, for the button. */
  game: string;
  at: number;
}

const KEY = 'pg.rejoin';
const MAX_AGE_MS = 3 * 3600_000;

/** Per tab first (two tabs may sit in one room), then per device (the tab was closed). */
export function readRejoin(): RejoinInfo | null {
  for (const store of ['sessionStorage', 'localStorage'] as const) {
    try {
      const raw = window[store].getItem(KEY);
      if (!raw) continue;
      const x = JSON.parse(raw) as Partial<RejoinInfo>;
      if (typeof x.code === 'string' && typeof x.token === 'string' && typeof x.game === 'string' && typeof x.at === 'number' && Date.now() - x.at < MAX_AGE_MS) return x as RejoinInfo;
    } catch {
      /* blocked storage or junk: no way back offered */
    }
  }
  return null;
}

export function saveRejoin(info: Omit<RejoinInfo, 'at'>): void {
  const raw = JSON.stringify({ ...info, at: Date.now() });
  for (const store of ['sessionStorage', 'localStorage'] as const) {
    try {
      window[store].setItem(KEY, raw);
    } catch {
      /* ignore */
    }
  }
}

export function clearRejoin(): void {
  for (const store of ['sessionStorage', 'localStorage'] as const) {
    try {
      window[store].removeItem(KEY);
    } catch {
      /* ignore */
    }
  }
}
