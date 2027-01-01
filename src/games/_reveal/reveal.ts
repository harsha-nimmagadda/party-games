/**
 * REVEAL: the kit shared by the writers' games (anonymous answers, staged reveal, votes, credit). It knows texts, numbers
 * and time, not games: rules, words, sounds and looks stay outside, and so does all styling (elements only carry rv-*
 * classes and custom properties; each game styles them under its own html[data-game="..."] scope).
 * (There is no index.ts here on purpose: the registry loads every src/games/<folder>/index.ts as a game.)
 *
 *   const show = new Staging();                       // steps on a clock; every phone runs its own
 *   show.play(`duel:${n}`, [{ at: 600, run: tallyLeft }, { at: 2000, run: tallyRight }, { at: 3400, run: names }], onEnd);
 *     Call it on every update: the same key never restarts. show.skip() jumps to the end (a tap on the stage), and every step
 *     still runs, in order, with run(true) = "no sound, no show". A game whose HOST reveals step by step (one lie at a time)
 *     uses one key per step instead. Somebody who joins late, or a card that is already known, starts with { instant: true }.
 *     Call show.stop() in destroy().
 *   const fit = new FitGroup([{ box, text }, ...], { min: 12, max: 34, spread: 1.4 });
 *     For each text the biggest font at which it fits its box without splitting a word, and none more than `spread` times
 *     bigger than the smallest in the group, so that no answer shouts louder than another. Refits by itself when a box
 *     changes size; call fit.fit() after changing a text.
 *   const bar = new VoteBar();  bar.set(62);           // .rv-bar > i, scaled with --share (0..1)
 *   const by = new Credit();    by.hide(); by.show([{ name, tag }]);  // keeps its place; no name is in the page while hidden
 *   voterRow(tags, 6)                                  // the faces of who voted, then "+12"
 *   percents([3, 1]) -> [75, 25] (always sums to 100), nameList(['A', 'B', 'C']) -> 'A, B and C', plural(1, 'vote')
 *
 * Secrets: what this kit is given is in the page. Pass authors and votes only once the host has made them public.
 * Reduced motion: steps keep their time, because the order is the story; the game's stylesheet drops the movement, and
 * reducedMotion() is there for anything done in code.
 */
export { reducedMotion, Staging, type Step } from './staging';
export { FitGroup, longestWord, type FitItem } from './fit';
export { Credit, nameList, percents, plural, VoteBar, voterRow } from './votes';
