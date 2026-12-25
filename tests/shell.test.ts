/** Shell rules shared by every game: majority "Next", timers for people who rejoin, and seats held for lost guests. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GAMES, getGame } from '../src/games/registry';
import type { PlayerInfo } from '../src/games/types';
import { createMemoryHub, type HostSession, type MatchStart } from '../src/net';
import { goneFrom } from '../src/shell/matchScreen';
import { MatchRunner } from '../src/shell/runner';

const people = (n: number): PlayerInfo[] => Array.from({ length: n }, (_, i) => ({ seat: i, name: `P${i}`, kind: 'human' }));

/** A Sketch Rush match standing at its first reveal. */
function atReveal(n: number, majorityNext = true) {
  let now = 1_000_000;
  const r = new MatchRunner(getGame('sketch-rush')!, people(n), {}, { manual: true, seed: 5, now: () => now, majorityNext });
  const phase = () => (r.pub() as { phase: string }).phase;
  for (let i = 0; i < 400 && phase() !== 'reveal'; i++) {
    now += 5000;
    r.tick();
  }
  expect(phase()).toBe('reveal');
  now += 3000;
  return { r, phase, skip: (ms: number) => ((now += ms), r.tick()) };
}
const sig = (r: MatchRunner) => JSON.stringify(r.pub());

describe('majority "Next"', () => {
  it('needs more than half of the table, and pressing twice counts once', () => {
    const { r } = atReveal(5);
    const before = sig(r);
    expect(r.submit(0, { t: 'next' })).toBe(true);
    expect(r.submit(0, { t: 'next' })).toBe(true);
    expect(r.nextVotes()).toEqual({ seats: [0], need: 3 });
    r.submit(3, { t: 'next' });
    expect(sig(r)).toBe(before);
    r.submit(4, { t: 'next' });
    expect(sig(r)).not.toBe(before);
    expect(r.nextVotes()).toBeNull();
  });

  it('counts again when someone leaves', () => {
    const { r } = atReveal(4);
    const before = (r.pub() as { phase: string }).phase;
    r.submit(0, { t: 'next' });
    r.submit(1, { t: 'next' });
    expect(r.nextVotes()!.need).toBe(3);
    r.leave(3); // three people left: two are enough
    expect(r.nextVotes()).toBeNull();
    expect((r.pub() as { phase: string }).phase).not.toBe(before);
  });

  it('drops old presses when the timer moves the game on', () => {
    const { r, skip } = atReveal(5);
    r.submit(0, { t: 'next' });
    const before = sig(r);
    for (let i = 0; i < 40 && sig(r) === before; i++) skip(5000);
    expect(sig(r)).not.toBe(before);
    expect(r.nextVotes()).toBeNull();
  });

  it('is off on one shared phone', () => {
    const { r } = atReveal(5, false);
    const before = sig(r);
    r.submit(2, { t: 'next' });
    expect(sig(r)).not.toBe(before);
  });
});

describe('a guest that loses its connection', () => {
  afterEach(() => vi.useRealTimers());
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const start = (slot: number): MatchStart => ({ game: 'x', settings: {}, seat: slot, players: [0, 1, 2].map((seat) => ({ seat, name: `P${seat}`, kind: 'human' as const })), view: { secretOf: slot }, match: 0, elapsedMs: 1234 });
  /** Cuts the wire without a goodbye, like a reload or a dead spot. */
  const cut = (g: unknown) => (g as { t: { close(): void } }).t.close();

  async function room(holdMs: number) {
    const hub = createMemoryHub({ holdMs });
    const host: HostSession = await hub.host('Host', 'x', {});
    const a = await hub.join(host.code, 'Ann');
    const b = await hub.join(host.code, 'Bob');
    const log: string[] = [];
    host.onGuestAway = (s) => log.push(`away ${s}`);
    host.onGuestBack = (s) => log.push(`back ${s}`);
    host.onGuestLeft = (s) => log.push(`left ${s}`);
    host.startMatch(start);
    await wait(10);
    return { hub, host, a, b, log };
  }

  it('gets its own seat and only its own view back', async () => {
    const { hub, host, a, log } = await room(5000);
    const token = a.token!;
    cut(a);
    await wait(10);
    expect(log).toEqual(['away 1']);
    const again = await hub.join(host.code, 'Ann', token);
    const got: MatchStart[] = [];
    again.onMatchStart = (s) => got.push(s);
    await wait(10);
    expect(again.myId).toBe(1);
    expect(got).toHaveLength(1);
    expect(got[0]!.view).toEqual({ secretOf: 1 });
    expect(got[0]!.elapsedMs).toBe(1234);
    expect(log).toEqual(['away 1', 'back 1']);
    host.close();
  });

  it('keeps strangers and wrong tokens out of a held seat', async () => {
    const { hub, host, a } = await room(5000);
    cut(a);
    await wait(10);
    await expect(hub.join(host.code, 'Eve')).rejects.toThrow(/already in progress/);
    await expect(hub.join(host.code, 'Eve', 'f'.repeat(32))).rejects.toThrow(/already in progress/);
    host.close();
  });

  it('is given up after the hold time, and at once when it says goodbye', async () => {
    const { hub, host, a, b, log } = await room(60);
    const token = a.token!;
    cut(a);
    await wait(120);
    expect(log).toEqual(['away 1', 'left 1']);
    await expect(hub.join(host.code, 'Ann', token)).rejects.toThrow(/already in progress/);
    b.leave();
    await wait(10);
    expect(log).toEqual(['away 1', 'left 1', 'left 2']);
    host.close();
  });

  it('never shows one guest another guest\'s token', async () => {
    const { host, a, b } = await room(1000);
    expect(a.token).not.toBe(b.token);
    expect(JSON.stringify(b.lobby)).not.toContain(a.token!);
    host.close();
  });
});

describe('players who left', () => {
  it('guests read them from the public view of every game', () => {
    for (const g of GAMES) {
      const n = Math.max(g.minPlayers, 6);
      const players = Array.from({ length: n }, (_, i) => ({ seat: i, name: `P${i}`, kind: 'human' as const }));
      const s = g.engine.init(players, g.settings.defaults, 5, 0, 'online');
      expect([...goneFrom(g.engine.publicView(s))], g.id).toEqual([]);
      const t = g.engine.leave?.(s, 1, 10);
      if (t) expect([...goneFrom(g.engine.publicView(t))], g.id).toEqual([1]);
    }
  });
});
