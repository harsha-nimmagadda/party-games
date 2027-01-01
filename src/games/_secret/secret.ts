/**
 * SECRET: the kit shared by the hidden-role games (a secret to look at, a suspect to choose, votes to count). It knows seats
 * and names, not games: rules, words, sounds and looks stay outside, and so does all styling (elements only carry sx-*
 * classes; each game styles them under its own html[data-game="..."] scope).
 * (There is no index.ts here on purpose: the registry loads every src/games/<folder>/index.ts as a game.)
 *
 *   const card = new PeekCard({ label: 'Your card. Hold to look.', cover, face, onLook: () => refresh() });
 *     Open only while it is held (finger, mouse, Space or Enter); closes on letting go, on leaving the page and after 4 s
 *     when a screen reader "clicks" it. face() is called on opening and its result removed on closing, so the secret is not
 *     in the page in between. card.looked says whether this person has looked: keep "I'm ready" off until then.
 *     card.reset(`${round}:${viewer}`) on every update: a new key closes the card, so on one shared phone the next person
 *     never finds it open. Call card.destroy() in destroy(). In the game's CSS give .sx-peek `touch-action: none`.
 *     Lay out both sides the same way for every role: what differs must be the words only, not colours or shapes.
 *   const ballot = new Ballot(players);
 *     ballot.update(key, 'Who is it?', { options, sub, idle: 'Choose a player', confirm: (s) => `Vote for ${name(s)}`, onConfirm });
 *     Choose, then confirm. Keep the instance: the choice survives updates; a new key starts afresh (new round, next person at
 *     the phone). Use it for accusing, nominating, voting and "who are you?" on a shared phone.
 *   voterChips(players, voters, (s) => pub.voted[s])      // who has voted, never what
 *   shortList(['Kim', 'Sam', 'Lee', 'Zoe'])               // "Kim, Sam and 2 more", e.g. after "Waiting for "
 *   needed(voters, 2 / 3), tally(n, picks, voters)        // for engines: import them from './count' (no DOM)
 *
 * Secrets: this kit hides things from the people around a phone, not from the phone. Only hand it what the host has sent to
 * this seat, and give the spectator and the shared pass & play screen nothing to open.
 */
export { PeekCard, type PeekOpts } from './peek';
export { Ballot, voterChips, type BallotState } from './ballot';
export { needed, shortList, tally, type Tally } from './count';
