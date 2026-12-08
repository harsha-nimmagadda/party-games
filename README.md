# Party Games

Party games with no TV or shared screen: every player uses their own phone. Word games, drawing games, bluffing and
spy games, all original names and content.

- **Online room**: up to 16 phones in a peer-to-peer room (room code or invite link), with text chat and voice.
- **Big room**: up to 100 players over a peer-to-peer gossip mesh (no server: phones find each other through public
  WebTorrent trackers and Nostr relays), for the games that scale.
- **Pass & play**: one phone passed around, for the games that support it.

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
