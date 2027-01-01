import { afterEach, describe, expect, it } from 'vitest';
import undercover from '../src/games/undercover';
import type { UCPriv, UCPub, UCState } from '../src/games/undercover/engine';
import { createMemoryMesh } from '../src/mesh';
import type { MeshNode } from '../src/mesh/node';
import { BigGuestLink, BigHostLink, type BigSeat } from '../src/shell/big/link';
import { makeInvite, parseBigState, parseInvite, parseJoin, parseMatch, uniqueNames, type BigMatch } from '../src/shell/big/proto';
import { createSealKeys, deriveSeatKey, openText, PrivPublisher, sealText, type SealKeys } from '../src/shell/big/seal';

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
async function waitFor(pred: () => boolean, ms = 10000, step = 25): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (pred()) return true;
    await sleep(step);
  }
  return pred();
}

const live: MeshNode[] = [];
afterEach(() => {
  while (live.length) live.pop()?.close();
});

interface Room {
  host: MeshNode;
  hostKeys: SealKeys;
  players: { node: MeshNode; keys: SealKeys; states: unknown[] }[];
  joins: Map<string, { name: string; ek: string }>;
  acts: { from: string; raw: unknown }[];
}

/** Host + n players on the in-memory mesh; every player announces itself with its ECDH key. */
async function room(n: number): Promise<Room> {
  const hub = createMemoryMesh();
  const host = await hub.host('Host');
  live.push(host);
  const hostKeys = await createSealKeys();
  const joins = new Map<string, { name: string; ek: string }>();
  const acts: Room['acts'] = [];
  host.onAction = (from, raw) => {
    const j = parseJoin(raw);
    if (j) joins.set(from, j);
    else acts.push({ from, raw });
  };
  const players: Room['players'] = [];
  for (let i = 0; i < n; i++) {
    const node = await hub.join(host.roomId, `p${i}`);
    live.push(node);
    const keys = await createSealKeys();
    const rec = { node, keys, states: [] as unknown[] };
    node.onState = (s) => rec.states.push(s);
    players.push(rec);
  }
  // Presence: the mesh rate-limits sends, so announce in a loop until the host has everyone.
  for (let tries = 0; tries < 20 && joins.size < n; tries++) {
    for (const p of players) if (!joins.has(p.node.authorId)) p.node.send({ a: 'join', name: p.node.authorId.slice(0, 5), ek: p.keys.publicB64 });
    await waitFor(() => joins.size >= n, 1500);
  }
  expect(joins.size).toBe(n);
  return { host, hostKeys, players, joins, acts };
}

describe('sealing primitives', () => {
  it('host and player derive the same key; others cannot open; aad binds round and seat', async () => {
    const host = await createSealKeys();
    const a = await createSealKeys();
    const b = await createSealKeys();
    const kHostA = await deriveSeatKey(host.privateKey, a.publicB64, 'ROOM', 'authorA');
    const kAHost = await deriveSeatKey(a.privateKey, host.publicB64, 'ROOM', 'authorA');
    const kBHost = await deriveSeatKey(b.privateKey, host.publicB64, 'ROOM', 'authorB');
    const sealed = await sealText(kHostA, 3, 7, '{"secret":"lighthouse"}');
    expect(sealed).not.toContain('lighthouse');
    expect(await openText(kAHost, 3, 7, sealed)).toBe('{"secret":"lighthouse"}');
    await expect(openText(kBHost, 3, 7, sealed)).rejects.toThrow();
    await expect(openText(kAHost, 4, 7, sealed)).rejects.toThrow(); // replayed from another round
    await expect(openText(kAHost, 3, 8, sealed)).rejects.toThrow(); // moved to another seat
    await expect(deriveSeatKey(host.privateKey, 'A'.repeat(87), 'ROOM', 'x')).rejects.toThrow();
  });

  it('PrivPublisher: everything fits when small; big private views cycle within the budget', async () => {
    const host = await createSealKeys();
    const seats = 100;
    const pub = new PrivPublisher(1, seats);
    for (let s = 0; s < seats; s++) expect(await pub.addSeat(s, host.privateKey, (await createSealKeys()).publicB64, 'R', `id${s}`)).toBe(true);
    await pub.update((s) => ({ r: s }), 0);
    const small = pub.pick(40_000, 0);
    expect(Object.keys(small.priv)).toHaveLength(seats);
    expect(small.full).toBe(true);
    // 300-byte private views: ~450 chars sealed each, 100 seats ~ 45 KB: does not fit 23 KB at once.
    await pub.update((s) => ({ pad: 'x'.repeat(280), s }), 10_000);
    const seen = new Set<string>();
    let picks = 0;
    while (seen.size < seats && picks < 10) {
      const p = pub.pick(23_000, 10_000 + PrivPublisher.HOT_MS + 1 + picks); // past the hot window
      expect(JSON.stringify(p.priv).length).toBeLessThanOrEqual(23_000);
      expect(p.full).toBe(false);
      Object.keys(p.priv).forEach((k) => seen.add(k));
      picks++;
    }
    expect(seen.size).toBe(seats);
    expect(picks).toBeLessThanOrEqual(3);
    expect(pub.pending).toBe(false);
    // A changed seat is hot: it goes first in the next state.
    await pub.update((s) => (s === 77 ? { pad: 'x'.repeat(280), s, changed: true } : { pad: 'x'.repeat(280), s }), 20_000);
    expect(pub.pick(1000, 20_001).priv['77']).toBeDefined();
  });
});

describe('big room over the in-memory mesh', () => {
  it('40 players: each decrypts its own private view and cannot decrypt anyone else\'s', async () => {
    const r = await room(40);
    const ids = r.players.map((p) => p.node.authorId);
    // Host seals a distinct secret per seat and publishes it.
    const pubr = new PrivPublisher(1, 40);
    await Promise.all(ids.map((id, seat) => pubr.addSeat(seat, r.hostKeys.privateKey, r.joins.get(id)!.ek, r.host.roomId, id)));
    await pubr.update((seat) => ({ secret: `word-${seat}` }), Date.now());
    const { priv, full } = pubr.pick(40_000, Date.now());
    expect(full).toBe(true);
    const state: BigMatch = { t: 'match', round: 1, game: 'test', settings: {}, hk: r.hostKeys.publicB64, ids, names: ids.map((_, i) => `p${i}`), pub: { hello: 1 }, priv };
    r.host.publish(state, true);
    expect(await waitFor(() => r.players.every((p) => p.states.length > 0))).toBe(true);
    let opened = 0;
    for (let seat = 0; seat < 40; seat++) {
      const p = r.players[seat]!;
      const st = parseMatch(p.states[p.states.length - 1])!;
      expect(st).not.toBeNull();
      const key = await deriveSeatKey(p.keys.privateKey, st.hk, r.host.roomId, p.node.authorId);
      expect(JSON.parse(await openText(key, 1, seat, st.priv[String(seat)]!))).toEqual({ secret: `word-${seat}` });
      opened++;
      // Try a few other seats: always fails.
      for (const other of [(seat + 1) % 40, (seat + 17) % 40]) await expect(openText(key, 1, other, st.priv[String(other)]!)).rejects.toThrow();
      // Nothing readable in the flooded state.
      expect(JSON.stringify(p.states[p.states.length - 1])).not.toContain('word-');
    }
    expect(opened).toBe(40);
  }, 60000);

  it('Undercover with 30 players: BigHostLink/BigGuestLink, secrets per player, actions routed by author', async () => {
    const r = await room(29);
    const seats: BigSeat[] = [{ id: r.host.authorId, name: 'Host', ek: r.hostKeys.publicB64 }, ...r.players.map((p, i) => ({ id: p.node.authorId, name: `P${i + 1}`, ek: r.joins.get(p.node.authorId)!.ek }))];
    const link = await BigHostLink.create({ mesh: r.host, roomId: r.host.roomId, game: undercover, settings: { minutes: 5, rounds: 3, spies: 'auto' }, round: 1, seats, hostKeys: r.hostKeys, runnerOpts: { manual: true }, keepaliveMs: 200 });
    r.host.onAction = (from, raw) => void link.handleAction(from, raw);
    await link.flushed();
    const st = () => link.runner.state as UCState;
    expect(st().spies.length).toBe(3);
    const guests = r.players.map((p) => ({ p, link: null as BigGuestLink | null, view: null as { pub: UCPub; priv: UCPriv | null } | null }));
    const pump = async () => {
      for (const g of guests) {
        const m = parseBigState(g.p.states[g.p.states.length - 1]);
        if (!m || m.t !== 'match') continue;
        g.link ??= new BigGuestLink(undercover, g.p.keys, r.host.roomId, g.p.node.authorId, m.round, m.ids);
        const v = await g.link.ingest(m);
        if (v) g.view = v as { pub: UCPub; priv: UCPriv | null };
      }
    };
    expect(await waitFor(() => r.players.every((p) => p.states.length > 0))).toBe(true);
    for (let i = 0; i < 50 && !guests.every((g) => g.view?.priv); i++) {
      await waitFor(() => false, 200);
      await pump();
    }
    // Every guest has its own secret, matching the host's state; spies see no location.
    for (let i = 0; i < guests.length; i++) {
      const seat = i + 1;
      const g = guests[i]!;
      expect(g.link!.seat).toBe(seat);
      expect(g.view!.priv).toEqual(undercover.engine.privateView(st(), seat));
      if (st().spies.includes(seat)) expect(g.view!.priv).toMatchObject({ spy: true });
    }
    // Everybody confirms their role through the mesh.
    for (const g of guests) expect(g.link!.send(g.p.node, { t: 'seen' })).toBe(true);
    link.runner.submit(0, { t: 'seen' });
    expect(await waitFor(() => st().phase === 'talk', 10000)).toBe(true);
    // A spectator (not seated) cannot act; wrong round is ignored.
    expect(link.handleAction('xxxxxxxxxxxx', { a: 'act', r: 1, x: { t: 'seen' } })).toBe(false);
    expect(link.handleAction(seats[1]!.id, { a: 'act', r: 2, x: { t: 'accuse', target: 2 } })).toBe(false);
    // The first spy guesses right through the mesh: round over, location revealed to all.
    const spySeat = st().spies.find((s) => s !== 0)!;
    const spy = guests[spySeat - 1]!;
    expect(spy.link!.send(spy.p.node, { t: 'guess', loc: st().loc })).toBe(true);
    expect(await waitFor(() => st().phase === 'result', 10000)).toBe(true);
    await link.flushed();
    // The state needs a while to reach everybody on a busy machine.
    for (let i = 0; i < 50 && !guests.every((g) => g.view!.pub.phase === 'result'); i++) {
      await waitFor(() => false, 200);
      await pump();
    }
    expect(guests.every((g) => g.view!.pub.phase === 'result' && g.view!.pub.result!.loc === st().loc)).toBe(true);
    // leave(): a silent player is skipped.
    link.leave(seats[5]!.id);
    expect(link.runner.gone.has(5)).toBe(true);
    link.close();
  }, 60000);
});

describe('big room protocol', () => {
  it('invites round-trip (with password)', () => {
    const link = makeInvite('AbCdEfGhIjKlMnOp', 'p w&d', { origin: 'https://x.io', pathname: '/party/' });
    expect(link).toBe('https://x.io/party/#big=AbCdEfGhIjKlMnOp&k=p%20w%26d');
    expect(parseInvite(link)).toEqual({ room: 'AbCdEfGhIjKlMnOp', pw: 'p w&d' });
    expect(parseInvite('AbCdEfGhIjKlMnOp')).toEqual({ room: 'AbCdEfGhIjKlMnOp' });
    expect(parseInvite('#join=ABC123')).toBeNull();
  });

  it('parses and rejects messages', () => {
    expect(parseJoin({ a: 'join', name: ' Mia\u0000 ', ek: 'x' })).toEqual({ name: 'Mia', ek: '' });
    expect(parseJoin({ a: 'act' })).toBeNull();
    const good = { t: 'match', round: 1, game: 'undercover', settings: {}, hk: 'A'.repeat(87), ids: ['abcdefghijkl'], names: ['A'], pub: {}, priv: { 0: 'abc' } };
    expect(parseMatch(good)).not.toBeNull();
    expect(parseMatch({ ...good, priv: { 5: 'abc' } })).toBeNull();
    expect(parseMatch({ ...good, ids: ['bad id'] })).toBeNull();
    expect(parseMatch({ ...good, hk: 'short' })).toBeNull();
    expect(parseBigState({ t: 'lobby', round: 0, host: 'abcdefghijkl', game: 'undercover', settings: {}, players: [{ id: 'abcdefghijkl', name: 'H' }, { id: 'nope', name: 'x' }] })).toMatchObject({ players: [{ name: 'H' }] });
    expect(uniqueNames(['Sam', 'Sam', 'Al', 'Sam'])).toEqual(['Sam', 'Sam 2', 'Al', 'Sam 3']);
  });
});
