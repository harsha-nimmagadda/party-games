# Party Games: plan and architecture

Party games where **every player uses their own phone** (no central display). Each game offers an **Online room**
(PeerJS star, 2-16 players, chat + voice), and where it makes sense a **Big room** (gossip mesh, up to 100 players)
and **Pass & play** (one shared phone). "vs computer" only appears for games that ship bots (most do not).

Vite + TypeScript, DOM UI (party games are text and button heavy), no framework. Shell, net layer, chat/voice,
dialogs, synth and service worker come from `../card games`; the big-room mesh comes from `../Peak Bingo`
(renamed: `APP_SALT = 'partygames'`, channel `partygames-mesh`, PeerJS prefix `partygames-`, storage `pg.*`).

## Polish pass: status

Goal: every game feels like its own app (own art direction, fonts, sounds, start and results screens), like the finished
games in `../notebook games`. Work through it in this order: shared shell first, then one game at a time.

- 2026-12-25: review done and **approved by the user, all suggestions included** (`docs/art-direction.html`: findings, one
  direction per game, families, shell fixes).
- Decisions: "Next" on a reveal needs more than half of the table; Fill the Blank's written card works once per match;
  Mind Dial on one phone becomes co-op with a team rating; One Clue with 3 players: two clues each; fix the bots of
  Clue Grid and Big Fat Fib, add no new ones; each game names its own teams.
- 2026-12-25: the user asked for three games in parallel: Clue Grid, Mind Dial, One Clue (worktrees `../pg-worktrees/polish-<id>`).
- 2026-12-25: second parallel round, asked for by the user: Sketch Rush (builds `_ink`), Forbidden Words, Act It Out. Doodle
  Telephone waits for `_ink`, so it comes in the round after.
- 2027-01-01: third parallel round, asked for by the user: Doodle Telephone (reuses `_ink`), On Your Head, Punchline Duel
  (builds `_reveal`). Big Fat Fib waits for `_reveal`.
- 2027-01-01: fourth parallel round, asked for by the user: Big Fat Fib (reuses `_reveal`), Fill the Blank, Undercover (builds
  `_secret`). Blend In and Werewolf wait for `_secret`.
- 2027-01-02: fifth and last parallel round, asked for by the user: Blend In and Werewolf (both reuse `_secret`).
- Undercover (Night Departures) rules changed with its polish: 3 rounds by default and a clock that fits the table; an
  accusation needs more than two thirds yes; non-voters are left out if half voted; a secret last vote when the clock runs out;
  whoever is asked asks next; under 3 players the match ends. Players who left have no place in the tables.
- Fill the Blank (The Daily Blank) rules changed with its polish: first to 5 by default; a lone headline wins at once; if the
  judge is idle or gone the others vote (not for their own); after two missed rounds a player is not waited for, after four they
  are out; strong words are blocked while 18+ is off, slurs always; the written cutting works once per match.
- Big Fat Fib (Museum of Doubtful Facts) rules changed with its polish: 1000 for the truth, 500 per player fooled, double in the
  last round; "Borrow a fib" earns half; near copies of the truth are refused; bots see only their own seat's view; one
  player left ends the match. 313 facts, checked from memory only: a human look is worthwhile.
- Blend In (Swatch) rules changed with its polish: nobody is accused without a vote; a clue is one word and may not be or contain any of
  the 16 chart words (refusing only the secret one would tell the Blender), nor repeat a clue; the vote starts when more than half are
  ready; everyone sees the count before the last guess; if the only Blender leaves the round is replayed; under 3 players it ends.
- Werewolf (Paper Village) rules changed with its polish: same night screen, taps and sounds for every role, with the differences only
  inside the held card; the host never refuses a night choice visibly (a repeated guard protects nobody); a split pack is settled by
  most votes, then chance; the night ends when all are asleep; the hunter sees no roles before the shot; talk time fits the table by
  default. The story log is public only after the end.
- Online rooms (all games): PeerJS can report one connection as open twice, which gave a guest two seats that copied each
  other. `net/peer.ts` now keeps one link per guest (`tests/peer.test.ts`).
- One Clue gained pass & play and 16 players with its polish.
- Forbidden Words (Red Tape) rules changed with its polish: one buzz per card, a dead buzzer for 1.5 s on a new card, a buzz only
  takes back a point made this turn, the describer starts the clock, absent describers are replaced, tie-break rounds.
- Act It Out (Silent Picture): equal turns for all, the target score only ends a match at the end of a round, absent actors
  are replaced (teams) or skipped, a card is never handed to someone who takes over.
- Sketch Rush (Studio Rush): lines stream while drawn, a turn with nothing drawn ends after 25 s, vote to skip after 20 s,
  give up button. Known gap: the room chat stays open to the artist, who could type the word there.
- On Your Head (Sweatband): online the word goes only to the other players' private views, never to the guesser; online starts on
  "Tap only", pass & play on "Nod or tap" (own detector in `nod.ts`); equal turns after someone leaves; "End turn" needs two taps;
  the guesser corrects words in the recap.
- Doodle Telephone (Tin Can Line): books always have an even number of pages (4 with 4 to 6 players); a page can be taken back
  while others are busy; lost pages are skipped and named in the reveal; stars are a step of their own. `_ink` has its own
  `simplify` now (the one in `src/party/draw.ts` can lose closed loops).
- Punchline Duel (Open Mic, builds `_reveal`): under 3 votes the house adds one to each side, no votes splits the points, a missing
  answer gives the rival three quarters, the audience counts as 3 votes at most, and "Next" waits until the reveal has played.
- Clue Grid: turn timer defaults to 3 minutes online; a crew left with only its Navigator gets a digger from the other crew,
  or gives up the round if that crew cannot spare one. Its pass & play flow exists but stays switched off.
- Order: ~~shared shell~~, ~~Clue Grid~~ (Low Tide, done), ~~Mind Dial~~ (Frequency, done), ~~One Clue~~ (Firefly Jar, done),
  ~~Sketch Rush~~ (Studio Rush, done),
  ~~Doodle Telephone~~ (Tin Can Line, done), ~~Forbidden Words~~ (Red Tape, done), ~~Act It Out~~ (Silent Picture, done), ~~On Your Head~~ (Sweatband, done),
  ~~Punchline Duel~~ (Open Mic, done), ~~Big Fat Fib~~ (Museum of Doubtful Facts, done), ~~Fill the Blank~~ (The Daily Blank, done), ~~Undercover~~ (Night Departures, done),
  ~~Blend In~~ (Swatch, done), ~~Werewolf~~ (Paper Village, done). **All 14 games are polished.**
- Family kits, created with the first game of each family: `src/games/_ink/` (Sketch Rush, Doodle Telephone),
  `src/games/_reveal/` (Punchline Duel, Big Fat Fib), `src/games/_secret/` (Undercover, Blend In, Werewolf). The other
  seven games import nothing from other game folders.
- Agreed ground rules: ask before starting each next game; parallel work only when asked (own worktree each); Claude only;
  host decides everything online and never sends hidden information to other players; check every game in the browser at
  360x640, 740x360 and desktop.

### Hooks for a game's own look (all optional, see `src/games/types.ts`)

- **Theme scope**: `<html data-game="<id>">` is set on the game page, in lobbies and in matches (`src/shell/theme.ts`).
  Import the game's stylesheet from its `index.ts` and scope every rule under `html[data-game="<id>"]`; it may restyle the
  shell (`.mbar`, `.strip .chip`, `.modal`, `.btn`, `.curtain`, `.turn-banner`, `.vote-note`, `.lobby`).
- **`renderHero()`** (title art), **`renderHelp()`** (the first-time guide, above the rules in "?"), **`teamStyle`** (own team names), **`renderResults(ctx)`** (own results panel), **`curtainNote`**, and on the summary
  `quiet`, `turnText`, `lingerMs`, `endMs`; on the outcome `title` and `noRanking`.
- **Sounds**: `SampleBank` in `src/audio/samples.ts` (mp3 from `assets/`, follows mute and volume).
- **Fonts**: `@fontsource/*` imported by the game. **Assets**: CC0 or equivalent only, listed in the game's `CREDITS.md`,
  under about 2 MB per game.

### What the shared shell does for every game

- **Your turn**: banner, sound and vibration once, only when exactly one player is on turn (or `turnText` is set).
- **Majority Next**: `MatchRunner` with `majorityNext` collects `{t:'next'}` presses; engines still accept a single one.
  Only counts travel beside the view (`nx`), never who pressed.
- **Lost connection**: the host keeps the seat for 45 s (`HOLD_SEAT_MS`); the guest's secret token takes it back, with its
  own view and the right time left on the clock (`elapsedMs`). Star rooms only; a big-room reload comes back as a new player.
- **Lobby**: built once, then patched (typing, menus and scroll survive updates).
- **Landscape phones**: one top bar; `PartyScreen` puts header, prompt and actions left and the body right.

## Games

All names and content are original (never use the branded games' names, art or text).

| id | Game | Like | Players | Big room | One phone | Bots |
|---|---|---|---|---|---|---|
| `clue-grid` | Clue Grid | Codenames | 4-16 (2 crews) | 60 | | yes |
| `mind-dial` | Mind Dial | Wavelength | 2-16 | 100 | yes | |
| `sketch-rush` | Sketch Rush | Pictionary | 2-16 | 50 | | |
| `forbidden-words` | Forbidden Words | Taboo | 4-16 (2 teams) | 40 | yes | |
| `act-it-out` | Act It Out | Charades | 3-16 | | yes | |
| `on-your-head` | On Your Head | Heads Up | 2-16 | | yes | |
| `one-clue` | One Clue | Just One | 3-16 | | yes | |
| `punchline-duel` | Punchline Duel | Quiplash | 3-16 (audience past 10) | 100 | | |
| `big-fat-fib` | Big Fat Fib | Fibbage | 3-12 | | | simple |
| `doodle-telephone` | Doodle Telephone | Telestrations | 4-12 | | | |
| `fill-the-blank` | Fill the Blank | Cards Against | 3-16 | 24 | | |
| `undercover` | Undercover (REFERENCE) | Spyfall | 3-12 | 30 | yes | |
| `blend-in` | Blend In | Chameleon | 3-12 | 24 | yes | |
| `werewolf` | Werewolf | Werewolf / Mafia | 5-16 | 50 | yes | |

Shelf order (`order`): word & guessing 10-70, creative & comedy 80-110, bluffing & deduction 120-140.

(Each game's builder decides its own player range, `bigRoomMax` and `passAndPlay`; update this table.)

Games that need a shared TV / central display are out of scope here and will be a separate collection.

## Architecture

```
src/games/types.ts        THE GAME CONTRACT (read first). GameDef = engine + split views + settings + UI.
src/games/registry.ts     auto-discovers src/games/<id>/index.ts (never edit it to add a game).
src/games/rng.ts          seeded RNG + shuffle (keep rng state in your game state).
src/games/util.ts         validation helpers + cleanText / normalizeWord / sameWord for free text.
src/games/<id>/           one folder per game: index.ts (GameDef), engine.ts, ui.ts, content, optional bot.ts.
src/games/undercover/     REFERENCE GAME: copy it.
src/party/                PARTY KIT for game UIs (see below).
src/content/words.ts      shared word bank (600+ family entries, 12 categories, easy/medium/hard + ~100 adult) + pickDistinct.
src/shell/runner.ts       MatchRunner: runs an engine authoritatively (host / local). Ticks from a Web Worker
                          (shell/ticker.ts) so a hidden host tab keeps running timers.
src/shell/matchScreen.ts  match screen: top bar, player strip (scrolls past 8), curtain, results + scoreboard, wake lock.
src/shell/online.ts       online star room: lobby (16 slots), chat + voice, match, rematch.
src/shell/big/            big rooms: proto.ts (messages, invites), seal.ts (private-view encryption), link.ts
                          (host/guest match links, no DOM), room.ts (create/join screen, lobby, spectating).
src/mesh/                 gossip mesh (ported as-is from Peak Bingo; see src/mesh/api.ts).
src/net/                  PeerJS star rooms (MAX_SLOTS = 16), voice.
src/ui/                   dom helper h(), dialogs, toasts, chat panel, widgets (segmented, toggle, adultToggle).
tests/                    Vitest. tests/undercover.test.ts is the pattern for a game's tests.
```

### Online model (star room)
Host-authoritative. The host runs the engine in a `MatchRunner`. Guests send actions; the host validates them with
`parseAction` + `apply`, then sends each guest `{ pub, priv }` = the shared public view plus **only that guest's**
private view. Secrets never leave the host except to their owner.

Guest disconnects mid-match: `MatchRunner.leave(seat)` calls the engine's optional `leave(s, seat, now)` hook (skip
the seat: drop it from votes, pass its turn...). Without the hook a bot takes over if the game has bots; otherwise
the seat simply stays (and timers keep the game moving). Party games should implement `leave`.

### Big rooms (mesh)
`src/mesh` floods one host-signed state (<= 48 KB) to everybody and routes signed player actions to the host.
`src/shell/big` puts a game-agnostic lobby on top: roster (presence every 10 s, gone after 32 s), host picks any game
with `bigRoomMax`, settings form, start, play again, people joining mid-match spectate until the next match
(viewer null, no private view), invite link `#big=<roomId>` (+ `&k=<password>` if the host chooses), text chat
(no voice).

Messages: player -> host `{a:'join', name, ek}` (presence + ECDH key), `{a:'act', r: round, x: action}`;
host -> all `{t:'lobby', ...}` and `{t:'match', round, game, settings, hk, ids, names, pub, priv}`.

**Private views over the mesh** (`src/shell/big/seal.ts`): each player makes an ECDH P-256 key pair and sends the
public key in its signed join message (relays cannot swap it: actions are author-signed). The host makes one ECDH
pair per room and ships its public key `hk` in every (host-signed) match state. Both sides derive the same AES-GCM key
with HKDF-SHA256(ECDH, salt = `partygames-priv:1:<roomId>`, info = player authorId). The host publishes
`priv: { [seat]: base64url(iv || AES-GCM(JSON(privateView), aad = "round:seat")) }`; `ids[seat]` maps seats to
authorIds. A player decrypts only its own seat; the AAD stops replaying an old round's or another seat's ciphertext.

**Budget**: state <= 48 KB = public view (<= 24 KB) + ids/names (~3 KB at 100) + sealed privs. A sealed private
view is ~1.37 x (JSON + 28) chars, so 300-byte privs cost ~450 chars each: 100 of them (~45 KB) do not fit next to a
full public view. `PrivPublisher` therefore includes recently changed seats first (4 s "hot" window, which also covers
states the mesh coalesces away), then unsent seats, then the rest round-robin until the budget is used; the host
republishes every 1.5 s while some seat's newest private view has not been sent. Small privs (most games, e.g.
Undercover's ~40 bytes) fit in every state. A private view may lag its public view by one state: big-room UIs must
tolerate `priv` being from the previous state (BigGuestLink falls back to `priv: null` if they do not parse together).
Publishing follows mesh semantics: a state whose summary (status / toAct / outcome) changed goes out `urgent`,
others are coalesced to one per 500 ms (newest wins).

**Limits of the privacy model**: the host device runs the engine and can technically see every secret (same as the
other collections; acceptable for party games). Relays see only ciphertext (and its size). Spectators get no
private view. Actions are best-effort over the mesh (sent once; the mesh rate-limits a player to ~8 actions/s and
`send` returns false when it does: big-room UIs should not spam, e.g. stream drawing strokes, not points).

### Pass & play
All seats are local. `summary(pub).passTo` drives it: when it names a seat (and the game has `hiddenInfo`) the shell
shows "Pass the phone to X", then gives the UI that seat's full view; when it is null the UI shows the **shared
screen** (`viewer` null, `priv` null) and must name the acting seat: `ctx.act(action, seat)`. `init()` gets
`mode` (`'online' | 'big' | 'pass' | 'bots'`) so engines can e.g. drop "everyone ready" timeouts in pass mode.

## The contract (src/games/types.ts, summary)

- `engine.init(players, settings, seed, now, mode)`, `parseAction(x)`, `apply(s, seat, a, now)` (null = illegal),
  optional `tick(s, now)` (~5/s, return null when nothing changed), optional `leave(s, seat, now)`, optional `bot`.
- `publicView(s): P` (everyone), `privateView(s, seat): Q | null` (small secrets), `parseView({pub, priv}) -> PartyView | null`,
  `summary(pub)` -> `{ toAct, scores?, teams?, status?, outcome, passTo? }`. After the match publicView reveals all.
- `createUI(ctx)` -> `{ update({pub, priv}, viewer, canAct), destroy() }`. `ctx.mode`, `ctx.localSeats`, `ctx.act(a, seat?)`, `ctx.sound(name)`.
- GameDef flags: `minPlayers`, `maxPlayers` (<= 16), `bigRoomMax?` (<= 100), `passAndPlay`, `hiddenInfo`, `order`, `icon`.
- Views carry **no clock**: timed phases put `{ limitMs, counter }` in the public view and bump the counter when the
  timer restarts; the UI uses `Countdown.sync(counter, limitMs)`.

### Size budgets
| what | budget | why |
|---|---|---|
| public view | <= 24 KB JSON at `bigRoomMax` (or `maxPlayers`) | flooded in a 48 KB mesh state |
| private view | <= 300 bytes JSON in big rooms, <= 4 KB in star rooms | sealed per player inside the same state |
| action | <= 4 KB JSON | mesh actions are capped at 8 KB; a sketch is 2-6 KB |

## The party kit (src/party)

| module | what |
|---|---|
| `kit.ts` | `PartyScreen` (header: round / phase / countdown; prompt card; scrolling body; sticky footer), `promptCard`, `note`, `bigButton`, `buttonRow`, `TextEntry` (char counter + submit), `VoteGrid` (pick one/several; reveal shows voters' avatars + counts; highlight), `playerOptions`, `teamBadge`, `SecretCard` (tap to reveal), `revealList`, `scoreboard` (bars + "+3" deltas), `injectStyle` |
| `countdown.ts` | `Countdown`: bar + seconds from `sync(counter, limitMs)`, 250 ms interval only while running, `onLow` |
| `avatar.ts` | `avatar(name, seat, size)` (colour disc + initials), `playerTag`, `initials` |
| `colors.ts` | `seatColor(seat)` (any seat up to 100), `teamColor` / `teamName` / `TEAM_COLORS` (6 teams) |
| `confetti.ts` | `burstConfetti()` (CSS only, 1.5 s) |
| `draw.ts` | `DrawPad` (colours, 3 brushes, undo, clear, `onStroke` for live streaming), `SketchView` (incremental replay), `encodeStrokes` / `decodeStrokes` (varint deltas, base64url; typical sketch 1.5-4 KB), `simplify` |
| `tilt.ts` | `Tilt` (DeviceOrientation, iOS permission, nod down = correct / up = pass, debounced), `classifyTilt` (pure), `tiltFallback` buttons |
| `wakelock.ts` | `WakeLock` (the match screen already holds one) |

Content: `src/content/words.ts` (`WORDS`, `ADULT_WORDS`, `wordPool({categories, difficulty, adult})`, `pickWords`),
`src/content/pick.ts` (`pickDistinct(rng, list, n, avoid)`, `pickOne`). Settings convention for 18+ content:
`adult: boolean` (default false) with `adultToggle()` from `src/ui/widgets.ts` as the last control of the form.

## Writing a game (checklist for each game session)

1. **Copy `src/games/undercover/`** to `src/games/<id>/` (id from the table above). `index.ts` default-exports the
   `GameDef`. Everything you add lives in that folder: no registry edits, no shared-file edits.
2. **Engine** (`engine.ts`): pure and deterministic. No DOM, no `Math.random` (use `makeRng(state.rng)` and store
   `rng.state()`), no `Date.now()` (use `now`). `apply` returns `null` for anything illegal (wrong phase, already
   voted, not your turn). Never mutate the input state. Keep timers as host times in the state (`endsAt`) and end
   phases in `tick`. Implement `leave` so a vanished player never stalls a round.
3. **Views**: `publicView` must never contain secrets during play (answers before the reveal, roles, the secret word,
   who wrote what in anonymous games). Put each seat's secrets in `privateView` (small: ids/indices, not long text where
   avoidable). After the match `publicView` reveals everything relevant. `parseView` must fully validate untrusted
   JSON (shapes, ranges, array lengths) and return null otherwise. Views carry no clock (see Countdown).
4. **summary(pub)**: `toAct` (public-safe!), `scores`, `teams?`, `status`, `outcome` when over, `passTo` for pass & play.
   Multi-round games keep a result phase that waits for `{t:'next'}` from anyone or a tick timeout.
5. **Free text**: clean every string in `parseAction` with `cleanText(x, maxLen)`; compare guesses with
   `sameWord` / `normalizeWord`; render player text with `textContent` only (the kit does). Never `innerHTML` it.
6. **UI** (`ui.ts`): build with the party kit (`PartyScreen`, `promptCard`, `VoteGrid`, `TextEntry`, `Countdown`,
   `DrawPad`...). Create persistent widgets (text boxes, draw pads) once and update them, so typing survives
   updates. Handle `viewer === null` (spectator / shared pass-and-play screen: act with an explicit seat). Big touch
   targets, works from 360 px wide, portrait first. Game CSS goes in the game folder, injected from `createUI`
   with `injectStyle('<id>', css)`, scoped under a class on your screen; use the theme tokens (`var(--panel)`,
   `var(--accent)`...). Clean up timers/listeners/sensors in `destroy()`. Sounds via `ctx.sound(...)`.
7. **Content**: original and family-safe by default. Game-specific lists live in the game folder; shared word lists
   in `src/content`. Offer 18+ content only behind `settings.adult` (default false, `adultToggle`), mild and never
   hateful. Pick with the seeded rng (`pickDistinct`).
8. **Settings**: `defaults`, `parse` (clamp everything, never throw), `form` (use `segmented` / `toggle` /
   `adultToggle` from `src/ui/widgets.ts`; honour `disabled` for guests), `summary`.
9. **Flags**: `minPlayers`, `maxPlayers` (<= 16), `bigRoomMax` only if the game truly works with a crowd and fits the
   budgets, `passAndPlay` only if it plays well on one phone, `hiddenInfo` if seats have secrets. **Icon**: inline
   SVG (viewBox 0 0 100 100), bright fills with dark `#1b1035` outlines. **order**: shelf position.
10. **Tests** (`tests/<id>.test.ts`, copy `tests/undercover.test.ts`): rules and scoring, illegal actions,
    redaction (a seat's `{pub, priv}` JSON never contains another seat's secret; the public view never contains
    secrets during play), `parseView` round-trip and rejection, `parseAction` rejection, full simulated matches via
    `MatchRunner` in `manual` mode (pass `now`) for small / typical / max player counts, and size budgets
    (`jsonSize`) at `bigRoomMax` if set.
11. **Do not edit shared files** (`src/shell`, `src/net`, `src/mesh`, `src/party`, `src/content`, `src/games/types.ts`,
    `src/style.css`) unless the game truly cannot be built otherwise. If you must, keep the change small and generic
    and say so in your report.
12. `npm test` and `npm run build` must pass.

## Performance rules (keep these)

Budget: a mid-range phone must stay smooth.
- **Only animate when needed**: no permanent `requestAnimationFrame` loops. Countdowns use a 250 ms interval and a
  CSS transition; reveals, scoreboards and confetti are short CSS animations (transform / opacity only).
- **No per-frame `shadowBlur`, `filter`, `backdrop-filter` or big gradients**; the page background is static CSS.
- **Canvas** (drawing): DPR capped at 2, size from a ResizeObserver (no layout reads per frame), redraw only on change
  (SketchView paints only the new strokes).
- **DOM**: re-rendering a screen on every update is fine for party-sized UIs, but keep inputs and canvases persistent.
- **Network**: views are sent after every change; keep them small (see budgets). The host ticks from a Worker so a
  hidden host tab keeps running; avoid heavy work in `tick`.
