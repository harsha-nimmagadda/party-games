/**
 * NET CONTRACT. Implemented by src/net/*, used by src/shell.
 * Star topology: the host holds one PeerJS data connection per guest (up to 15 guests, 16 players).
 * The net layer is game-agnostic: game settings, actions and views travel as opaque JSON and are
 * validated by the game module on the receiving side (see src/games/types.ts).
 */

/** Lobby slot index, 0..MAX_SLOTS-1. Slot 0 is always the host. */
export type SlotId = number;
export const MAX_SLOTS = 16;

export type SlotKind = 'host' | 'guest' | 'bot' | 'empty';
export type BotLevel = 'easy' | 'normal' | 'hard';
export const BOT_LEVELS: BotLevel[] = ['easy', 'normal', 'hard'];

export interface LobbySlot {
  id: SlotId;
  kind: SlotKind;
  name: string;
  botLevel?: BotLevel;
  ready: boolean;
  /** Round-trip time in ms for guests (undefined for others). */
  rtt?: number;
  /** PeerJS id of this human's voice endpoint; present only while they are in the voice chat. */
  voiceId?: string;
}

export interface Lobby {
  code: string;
  /** Game id from the registry (src/games). */
  game: string;
  slots: LobbySlot[]; // always length MAX_SLOTS
  /** Game-specific settings, validated by that game's settings.parse(). */
  settings: Record<string, unknown>;
}

export interface ChatLine {
  from: SlotId | null; // null = system message
  name: string;
  text: string;
}

/** Sent to each guest when a match starts. */
export interface MatchStart {
  game: string;
  settings: Record<string, unknown>;
  /** The guest's seat in this match (seats are 0..players-1, in slot order). */
  seat: number;
  players: { seat: number; name: string; kind: 'human' | 'bot' }[];
  /** First view for this guest (opaque; validated by the game's parseView). */
  view: unknown;
  /** Match counter so stale views from a previous match are ignored. */
  match: number;
  /** Rejoining mid-phase: how long the current timer has already been running. */
  elapsedMs?: number;
}

export interface HostSession {
  readonly code: string;
  readonly lobby: Lobby;
  /** Fired whenever slots/settings/game change (join, leave, ready, bot added...). */
  onLobby: ((lobby: Lobby) => void) | null;
  /** A guest sent a game action (opaque; validate with the game's parseAction). */
  onAction: ((slot: SlotId, action: unknown) => void) | null;
  onChat: ((line: ChatLine) => void) | null;
  /** A guest's link dropped mid-match; its seat is held for a while (`onGuestLeft` fires if it does not come back). */
  onGuestAway: ((slot: SlotId) => void) | null;
  /** That guest is back in its seat. */
  onGuestBack: ((slot: SlotId) => void) | null;
  /** A guest left the running match for good. */
  onGuestLeft: ((slot: SlotId) => void) | null;

  setGame(game: string, settings: Record<string, unknown>): void;
  setSettings(settings: Record<string, unknown>): void;
  setSlot(id: SlotId, kind: 'bot' | 'empty', botLevel?: BotLevel): void;
  kick(id: SlotId): void;
  /** Tell each guest the match is starting. `forSlot` builds that guest's MatchStart. */
  startMatch(forSlot: (slot: SlotId) => MatchStart | null): void;
  /** Send each guest its current view (call after every state change). */
  sendViews(viewFor: (slot: SlotId) => unknown): void;
  /** Give up on seats held for guests that lost their connection (call before planning a rematch). */
  releaseAway(): void;
  /** Back to lobby (after results). */
  returnToLobby(): void;
  sendChat(text: string): void;
  close(): void;
}

export interface GuestSession {
  readonly code: string;
  /** Secret of this guest's seat: pass it to joinGame() to take the seat back after a lost connection. */
  readonly token: string | null;
  readonly myId: SlotId;
  readonly lobby: Lobby;
  onLobby: ((lobby: Lobby) => void) | null;
  onMatchStart: ((start: MatchStart) => void) | null;
  /** A new view of the running match (opaque; validate with the game's parseView). */
  onView: ((view: unknown) => void) | null;
  onReturnToLobby: (() => void) | null;
  onChat: ((line: ChatLine) => void) | null;
  /** Host left or connection lost. */
  onClosed: ((reason: string) => void) | null;

  sendAction(action: unknown): void;
  setReady(ready: boolean): void;
  sendChat(text: string): void;
  leave(): void;
}
