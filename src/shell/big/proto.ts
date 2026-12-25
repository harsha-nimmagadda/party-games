/**
 * Big-room protocol over the mesh (src/mesh), GAME-AGNOSTIC. Pure TypeScript (no DOM), unit-testable.
 *
 * Player -> host (mesh.send, signed by the player's author key, routed to the host):
 *   { a:'join', name, ek }       presence, re-sent every PRESENCE_MS (lobby, playing, spectating, results).
 *                                `ek` = the player's ECDH P-256 public key (raw, base64url) for private views.
 *   { a:'act', r, x }            a game action `x` for match round `r` (validated by the game's parseAction).
 *
 * Host -> everyone (mesh.publish, signed by the host key, flooded):
 *   BigLobby  { t:'lobby', ... }  roster, chosen game and its settings.
 *   BigMatch  { t:'match', ... }  a running (or just finished) match: public view + sealed private views.
 *
 * Private views: see ./seal.ts. Every received message is validated here; nothing is trusted.
 */

export const NAME_MAX = 20;
/** Presence (join) interval and how long the host waits before treating a silent player as gone. */
export const PRESENCE_MS = 10_000;
export const PRESENCE_TTL_MS = 32_000;
/** Mesh state cap (src/mesh/node.ts MAX_STATE_BYTES) and the slack we keep under it. */
export const MESH_STATE_MAX = 48 * 1024;
export const STATE_SLACK = 1024;
const ID_RE = /^[A-Za-z0-9_-]{12}$/;
const B64URL = /^[A-Za-z0-9_-]*$/;

export interface LobbyPlayer {
  /** Mesh authorId. */
  id: string;
  name: string;
}

export interface BigLobby {
  t: 'lobby';
  /** Number of the last match started (0 = none yet). */
  round: number;
  /** authorId of the host (also in `players`). */
  host: string;
  game: string;
  settings: Record<string, unknown>;
  players: LobbyPlayer[];
}

export interface BigMatch {
  t: 'match';
  round: number;
  game: string;
  settings: Record<string, unknown>;
  /** Host ECDH public key (raw, base64url) for deriving the per-player keys. */
  hk: string;
  /** authorId per seat. */
  ids: string[];
  /** Player name per seat. */
  names: string[];
  /** The game's public view (validated by the game's parseView). */
  pub: unknown;
  /** seat -> base64url(iv || AES-GCM(JSON(privateView))). Only some seats may be present in one state (budget). */
  priv: Record<string, string>;
  /** Presses of "Next" on this reveal: [so far, needed]. */
  nx?: [number, number];
}

export type BigState = BigLobby | BigMatch;

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const int = (x: unknown, lo: number, hi: number, d: number): number => (typeof x === 'number' && Number.isFinite(x) ? Math.min(hi, Math.max(lo, Math.round(x))) : d);

const CTRL = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g;

export function cleanName(x: unknown, fallback = 'Player'): string {
  if (typeof x !== 'string') return fallback;
  const s = x.replace(CTRL, '').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX).trim();
  return s || fallback;
}

export interface JoinMsg {
  name: string;
  /** ECDH public key, base64url of the 65-byte raw point (87 chars). Empty if missing/invalid. */
  ek: string;
}

/** { a:'join', name, ek } -> cleaned, else null. */
export function parseJoin(raw: unknown): JoinMsg | null {
  if (!isObj(raw) || raw.a !== 'join') return null;
  const ek = typeof raw.ek === 'string' && raw.ek.length === 87 && B64URL.test(raw.ek) ? raw.ek : '';
  return { name: cleanName(raw.name), ek };
}

/** { a:'act', r, x } -> round + raw action, else null. */
export function parseAct(raw: unknown): { r: number; x: unknown } | null {
  if (!isObj(raw) || raw.a !== 'act' || !Number.isInteger(raw.r) || raw.x === undefined) return null;
  return { r: raw.r as number, x: raw.x };
}

function parseSettings(x: unknown): Record<string, unknown> | null {
  if (!isObj(x)) return null;
  try {
    return JSON.stringify(x).length <= 4096 ? x : null;
  } catch {
    return null;
  }
}

export function parseLobby(x: unknown, maxPlayers = 100): BigLobby | null {
  if (!isObj(x) || x.t !== 'lobby') return null;
  if (typeof x.host !== 'string' || !ID_RE.test(x.host) || typeof x.game !== 'string' || x.game.length > 40 || !Array.isArray(x.players)) return null;
  const settings = parseSettings(x.settings);
  if (!settings) return null;
  const players: LobbyPlayer[] = [];
  const seen = new Set<string>();
  for (const p of x.players.slice(0, maxPlayers)) {
    if (!isObj(p) || typeof p.id !== 'string' || !ID_RE.test(p.id) || seen.has(p.id)) continue;
    seen.add(p.id);
    players.push({ id: p.id, name: cleanName(p.name) });
  }
  return { t: 'lobby', round: int(x.round, 0, 1e6, 0), host: x.host, game: x.game, settings, players };
}

export function parseMatch(x: unknown, maxPlayers = 100): BigMatch | null {
  if (!isObj(x) || x.t !== 'match' || !Number.isInteger(x.round) || typeof x.game !== 'string' || x.game.length > 40) return null;
  const settings = parseSettings(x.settings);
  if (!settings || typeof x.hk !== 'string' || x.hk.length !== 87 || !B64URL.test(x.hk)) return null;
  if (!Array.isArray(x.ids) || !Array.isArray(x.names) || x.ids.length !== x.names.length || x.ids.length < 1 || x.ids.length > maxPlayers) return null;
  if (!x.ids.every((id) => typeof id === 'string' && ID_RE.test(id))) return null;
  if (!isObj(x.priv) || x.pub === undefined) return null;
  const priv: Record<string, string> = {};
  for (const [k, v] of Object.entries(x.priv)) {
    const seat = Number(k);
    if (!Number.isInteger(seat) || seat < 0 || seat >= x.ids.length || typeof v !== 'string' || v.length > 8192 || !B64URL.test(v)) return null;
    priv[String(seat)] = v;
  }
  return {
    t: 'match',
    round: x.round as number,
    game: x.game,
    settings,
    hk: x.hk,
    ids: x.ids as string[],
    names: x.names.map((n) => cleanName(n)),
    pub: x.pub,
    priv,
    ...(Array.isArray(x.nx) && x.nx.length === 2 && x.nx.every((n) => Number.isInteger(n) && n >= 0 && n <= 200) ? { nx: x.nx as [number, number] } : {}),
  };
}

export function parseBigState(x: unknown): BigState | null {
  return parseLobby(x) ?? parseMatch(x);
}

/** Unique display names (a second "Sam" becomes "Sam 2"). */
export function uniqueNames(names: readonly string[]): string[] {
  const used = new Set<string>();
  return names.map((n) => {
    let out = n;
    for (let k = 2; used.has(out); k++) out = `${n.slice(0, NAME_MAX - 3)} ${k}`;
    used.add(out);
    return out;
  });
}

// ---- invites ---------------------------------------------------------------------------------------

const ROOM_ID = /^[A-Za-z0-9_-]{16}$/;

export interface Invite {
  room: string;
  pw?: string;
}

/** Accepts a full link, a hash (#big=ID&k=PW), or a bare room id. */
export function parseInvite(text: string): Invite | null {
  const t = text.trim();
  if (!t) return null;
  const m = /(?:^|[#&?\s])big=([A-Za-z0-9_-]{16})(?=$|[&\s#])/.exec(t);
  if (m) {
    const k = /[#&?]k=([^&\s#]*)/.exec(t);
    let pw: string | undefined;
    if (k && k[1]) {
      try {
        pw = decodeURIComponent(k[1]);
      } catch {
        pw = k[1];
      }
    }
    return { room: m[1]!, ...(pw ? { pw } : {}) };
  }
  return ROOM_ID.test(t) ? { room: t } : null;
}

export function makeInvite(roomId: string, password: string | null, loc: { origin: string; pathname: string; search?: string }): string {
  return `${loc.origin}${loc.pathname}${loc.search ?? ''}#big=${roomId}${password ? `&k=${encodeURIComponent(password)}` : ''}`;
}
