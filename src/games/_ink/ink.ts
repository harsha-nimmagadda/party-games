/**
 * INK: the drawing kit shared by the drawing games. It knows strokes, not games: words, turns and styling stay outside.
 * (There is no index.ts here on purpose: the registry loads every src/games/<folder>/index.ts as a game.)
 *
 *   const look: InkLook = {                         // the material; charcoal, paint or crayon per colour
 *     colors: [{ name: 'Black', ink: '#23252b', material: 'crayon' }, ..., { name: 'Eraser', ink: '#fff', material: 'crayon' }],
 *     eraser: 7, widths: [7, 18, 44], height: 768,  // height 768 = a 4:3 sheet; leave out for a square
 *   };
 *   const pad = new InkPad(look, { limits, onChange: () => link.poke() });  // pad.el = sheet, pad.tools = its buttons
 *   const view = new InkView(look);                                         // the same picture for everyone else
 *
 *  - The canvas is see-through: put the paper behind `.ink-canvas` with CSS. It fits itself into its element.
 *  - Live drawing: InkLink sends what changed at a rate the room can carry (wire.ts); the engine uses parseInk() and
 *    applyInk(), and viewers call view.set(readInk(pub.strokes), readInk([pub.live])[0]).
 *  - Whole drawings (send once when done): pad.snapshot().strokes joined by your own action, or encodeStrokes().
 *  - Step by step: view.replay(ms, onEnd) draws the picture again; view.set(strokes, null, true) shows it at once.
 *  - Small copies for galleries and books: packSmall() / packShare() in the engine, unpackSmall() in the UI.
 *  - Undo also brings back a cleared sheet. pad.load(codes) restores a drawing after a reload.
 */
export * from './wire';
export { paintLine, lineOf, SHEET, type InkColor, type InkLook, type Material } from './paint';
export { InkView } from './view';
export { InkPad, type InkPadOpts } from './pad';
