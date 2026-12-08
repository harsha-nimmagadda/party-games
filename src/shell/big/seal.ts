/**
 * PRIVATE VIEWS OVER THE MESH.
 *
 * The mesh floods one host-signed state to everybody, so per-player secrets (roles, secret words) are encrypted
 * per player inside it:
 *  - every player makes an ECDH P-256 key pair and sends the public half in its signed `join` presence message
 *    (signed by its mesh author key, so relays cannot swap it);
 *  - the host makes its own ECDH pair per room and ships the public half (`hk`) in every match state (host-signed);
 *  - both sides derive the same AES-GCM-256 key: HKDF-SHA256(ECDH(host, player), salt = APP:roomId, info = authorId);
 *  - the host publishes `priv: { [seat]: base64url(iv || AES-GCM(JSON(privateView), aad = round:seat)) }`;
 *    each player decrypts only its own seat (it cannot derive anyone else's key).
 *
 * Limits (documented in PLAN.md): the host device runs the engine and can see every secret (same as the other
 * collections). Neighbours relaying the state learn nothing but ciphertext sizes. Spectators get no private view.
 *
 * Budget: a sealed private view is ~1.37 x (JSON + 28) chars. At the 300-byte cap that is ~450 chars per seat, so 100
 * seats would need ~45 KB: too much next to a 24 KB public view under the 48 KB mesh cap. PrivPublisher therefore
 * includes recently changed seats first, then the rest round-robin until the budget is used; the room republishes
 * until every seat has been sent (most games' private views are far smaller and fit in every state).
 */
import { fromBase64Url, textDecoder, textEncoder, toBase64Url } from '../../mesh/util';

const ECDH = { name: 'ECDH', namedCurve: 'P-256' } as const;
const SALT = 'partygames-priv:1';

export interface SealKeys {
  privateKey: CryptoKey;
  /** base64url of the 65-byte raw public point (87 chars). */
  publicB64: string;
}

export async function createSealKeys(): Promise<SealKeys> {
  const pair = (await crypto.subtle.generateKey(ECDH, false, ['deriveBits'])) as CryptoKeyPair;
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  return { privateKey: pair.privateKey, publicB64: toBase64Url(raw) };
}

/** AES-GCM key shared by the host and one player. Throws if `theirPublicB64` is not a valid P-256 point. */
export async function deriveSeatKey(mine: CryptoKey, theirPublicB64: string, roomId: string, playerId: string): Promise<CryptoKey> {
  const raw = fromBase64Url(theirPublicB64);
  if (raw.length !== 65 || raw[0] !== 4) throw new Error('seal: bad public key');
  const pub = await crypto.subtle.importKey('raw', raw as BufferSource, ECDH, false, []);
  const bits = await crypto.subtle.deriveBits({ name: 'ECDH', public: pub }, mine, 256);
  const ikm = await crypto.subtle.importKey('raw', bits, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: textEncoder.encode(`${SALT}:${roomId}`) as BufferSource, info: textEncoder.encode(playerId) as BufferSource },
    ikm,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

const aad = (round: number, seat: number) => textEncoder.encode(`${round}:${seat}`) as BufferSource;

export async function sealText(key: CryptoKey, round: number, seat: number, text: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad(round, seat) }, key, textEncoder.encode(text) as BufferSource));
  const out = new Uint8Array(12 + ct.length);
  out.set(iv);
  out.set(ct, 12);
  return toBase64Url(out);
}

/** Throws if the key is wrong (someone else's seat), the round/seat do not match, or the data was tampered with. */
export async function openText(key: CryptoKey, round: number, seat: number, sealed: string): Promise<string> {
  const bytes = fromBase64Url(sealed);
  if (bytes.length < 12 + 16) throw new Error('seal: too short');
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12), additionalData: aad(round, seat) }, key, bytes.slice(12) as BufferSource);
  return textDecoder.decode(pt);
}

interface Entry {
  json: string;
  sealed: string;
  changedAt: number;
}

/** Host side: keeps every seat's sealed private view and picks which ones go into the next mesh state. */
export class PrivPublisher {
  /** Recently changed seats are always preferred for this long (covers states coalesced away by the mesh). */
  static HOT_MS = 4000;
  private keys = new Map<number, CryptoKey>();
  private entries = new Map<number, Entry>();
  private cursor = 0;
  /** Seats not sent since their last change. */
  private unsent = new Set<number>();

  constructor(
    private readonly round: number,
    private readonly seats: number,
  ) {}

  /** Derive the key for one seat. Returns false if the player's public key is invalid (that seat gets no secrets). */
  async addSeat(seat: number, hostKey: CryptoKey, playerEk: string, roomId: string, playerId: string): Promise<boolean> {
    try {
      this.keys.set(seat, await deriveSeatKey(hostKey, playerEk, roomId, playerId));
      return true;
    } catch {
      return false;
    }
  }

  hasKey(seat: number): boolean {
    return this.keys.has(seat);
  }

  /** Re-seal the seats whose private view changed. `privOf(seat)` returns the view (null allowed). */
  async update(privOf: (seat: number) => unknown, now: number): Promise<void> {
    const jobs: Promise<void>[] = [];
    for (const [seat, key] of this.keys) {
      const json = JSON.stringify(privOf(seat) ?? null);
      const cur = this.entries.get(seat);
      if (cur && cur.json === json) continue;
      jobs.push(
        sealText(key, this.round, seat, json).then((sealed) => {
          this.entries.set(seat, { json, sealed, changedAt: now });
          this.unsent.add(seat);
        }),
      );
    }
    await Promise.all(jobs);
  }

  /** True while some seat's newest private view has not been included in any state yet. */
  get pending(): boolean {
    return this.unsent.size > 0;
  }

  /**
   * Choose sealed entries for one state within `budget` characters of JSON: hot (recently changed) seats first,
   * then round-robin. `full` = every seat is included.
   */
  pick(budget: number, now: number): { priv: Record<string, string>; full: boolean } {
    const priv: Record<string, string> = {};
    let used = 2;
    let count = 0;
    const add = (seat: number): boolean => {
      const e = this.entries.get(seat);
      if (!e || priv[seat] !== undefined) return true;
      const cost = e.sealed.length + String(seat).length + 6;
      if (used + cost > budget) return false;
      priv[seat] = e.sealed;
      used += cost;
      count++;
      this.unsent.delete(seat);
      return true;
    };
    const hot = [...this.entries].filter(([, e]) => now - e.changedAt < PrivPublisher.HOT_MS).sort((a, b) => b[1].changedAt - a[1].changedAt);
    for (const [seat] of hot) if (!add(seat)) break;
    // Unsent first, then everybody round-robin.
    for (const seat of [...this.unsent]) if (!add(seat)) break;
    for (let k = 0; k < this.seats; k++) {
      const seat = (this.cursor + k) % this.seats;
      if (!add(seat)) {
        this.cursor = seat;
        break;
      }
    }
    return { priv, full: count >= this.entries.size };
  }
}
