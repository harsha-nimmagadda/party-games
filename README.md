# Party Games

Party games with no TV or shared screen: every player uses their own phone. Word games, drawing games, bluffing and
spy games, all original names and content.

- **Online room**: up to 16 phones in a peer-to-peer room (room code or invite link), with text chat and voice.
- **Big room**: up to 100 players over a peer-to-peer gossip mesh (no server: phones find each other through public
  WebTorrent trackers and Nostr relays), for the games that scale.
- **Pass & play**: one phone passed around, for the games that support it.

## Games

- **Word & guessing:** Clue Grid (two crews, one word map; with bots), Mind Dial (place a clue on a spectrum),
  Sketch Rush (live draw-and-guess), Forbidden Words (describe it without the banned words), Act It Out (charades),
  On Your Head (phone on your forehead, tilt to answer), One Clue (co-op one-word clues).
- **Creative & comedy:** Punchline Duel (funny answers head to head), Big Fat Fib (bluffing trivia),
  Doodle Telephone (draw/guess chains), Fill the Blank (the judge picks the funniest card).
- **Bluffing & deduction:** Undercover (find the spy), Blend In (find who doesn't know the word), Werewolf.

Family-friendly by default; comedy and word games have an 18+ toggle for the host.

Installable as an app (PWA) and works offline after the first visit (pass & play).

Built with Vite + TypeScript, no framework, Web Audio, PeerJS (star rooms) and WebRTC data channels (big rooms).
See [PLAN.md](PLAN.md) for the architecture, the game contract and the checklist for adding a game.

## Run locally

```bash
npm install
npm run dev      # dev server (also on your LAN, for phones)
npm test         # unit tests (Vitest)
npm run build    # type-check + static build into dist/
```

Deploys to GitHub Pages from `main` via `.github/workflows/deploy.yml`.
