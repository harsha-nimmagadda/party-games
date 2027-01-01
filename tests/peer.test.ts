import { describe, expect, it, vi } from 'vitest';

type Fn = (...a: unknown[]) => void;
class Emitter {
  private fns = new Map<string, Fn[]>();
  on(ev: string, fn: Fn): this {
    this.fns.set(ev, [...(this.fns.get(ev) ?? []), fn]);
    return this;
  }
  off(): this {
    return this;
  }
  emit(ev: string, ...a: unknown[]): void {
    for (const fn of this.fns.get(ev) ?? []) fn(...a);
  }
}
class FakePeer extends Emitter {
  static last: FakePeer;
  destroyed = false;
  disconnected = false;
  constructor(readonly id: string) {
    super();
    FakePeer.last = this;
    queueMicrotask(() => this.emit('open', id));
  }
  destroy(): void {
    this.destroyed = true;
  }
}
class FakeConn extends Emitter {
  closed = false;
  sent: { t: string }[] = [];
  constructor(readonly peer: string) {
    super();
  }
  send(m: { t: string }): void {
    this.sent.push(m);
  }
  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.emit('close');
  }
}
vi.mock('peerjs', () => ({ default: FakePeer }));

const { hostGame, PROTOCOL_VERSION } = await import('../src/net');

const hello = (c: FakeConn, name: string): void => c.emit('data', { t: 'hello', v: PROTOCOL_VERSION, name, pid: c.peer });
const guests = (host: { lobby: { slots: { kind: string; name?: string }[] } }): (string | undefined)[] => host.lobby.slots.filter((s) => s.kind === 'guest').map((s) => s.name);

describe('net: one seat per guest', () => {
  it('a connection that reports open twice gets one seat', async () => {
    const host = await hostGame('Ana', 'undercover', {});
    const c = new FakeConn('guest-1');
    FakePeer.last.emit('connection', c);
    c.emit('open');
    c.emit('open');
    hello(c, 'Cy');
    expect(guests(host)).toEqual(['Cy']);
    expect(c.sent.filter((m) => m.t === 'welcome')).toHaveLength(1);
    host.close();
  });

  it('a second connection of the same guest replaces the first; other guests are not touched', async () => {
    const host = await hostGame('Ana', 'undercover', {});
    const [a, b, other] = [new FakeConn('guest-1'), new FakeConn('guest-1'), new FakeConn('guest-2')];
    for (const c of [a, other, b]) {
      FakePeer.last.emit('connection', c);
      c.emit('open');
      hello(c, c === other ? 'Bea' : 'Cy');
    }
    expect(guests(host).sort()).toEqual(['Bea', 'Cy']);
    expect([a.closed, b.closed, other.closed]).toEqual([true, false, false]);
    host.close();
  });
});
