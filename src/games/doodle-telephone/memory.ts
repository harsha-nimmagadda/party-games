/**
 * What this device keeps for itself: the page I am working on (so a reload does not cost it), and the full drawings of the
 * books I have already seen (the host only sends lighter copies of them later).
 */
import { readStore, writeStore } from '../../ui/storage';
import type { Seat } from '../types';
import type { RevEntry } from './engine';

export interface Draft {
  /** Match, step (-1 = my first phrase) and the words, or the stroke codes joined with dots. */
  id: number;
  step: number;
  v: string;
}

const draftKey = (seat: Seat) => `pg.doodle-telephone.draft.${seat}`;

export function saveDraft(seat: Seat, d: Draft): void {
  writeStore(draftKey(seat), JSON.stringify(d));
}

export function readDraft(seat: Seat, id: number, step: number): string | null {
  try {
    const d = JSON.parse(readStore(draftKey(seat)) ?? 'null') as Partial<Draft> | null;
    return d && d.id === id && d.step === step && typeof d.v === 'string' && d.v ? d.v : null;
  } catch {
    return null;
  }
}

const KEY = 'pg.doodle-telephone.pages';
let match = -1;
let pages: Record<string, string> = {};

function use(id: number): void {
  if (id === match) return;
  match = id;
  pages = {};
  try {
    const x = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as { id?: unknown; p?: unknown } | null;
    if (x && x.id === id && typeof x.p === 'object' && x.p) pages = Object.fromEntries(Object.entries(x.p).filter(([, v]) => typeof v === 'string')) as Record<string, string>;
  } catch {
    /* nothing kept */
  }
}

/** The best copy of a drawing this device has: the full one if it was ever shown here. */
export function bestCopy(id: number, book: number, entry: number, e: RevEntry): RevEntry {
  if (e.k !== 'd' || !e.v) return e;
  use(id);
  const key = `${book}:${entry}`;
  if (!e.s) {
    if (pages[key] !== e.v) {
      pages[key] = e.v;
      try {
        sessionStorage.setItem(KEY, JSON.stringify({ id, p: pages }));
      } catch {
        /* full or blocked: memory still has it */
      }
    }
    return e;
  }
  const full = pages[key];
  return full ? { k: e.k, by: e.by, v: full } : e;
}
