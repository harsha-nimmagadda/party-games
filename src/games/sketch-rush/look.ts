/** The studio's materials: a charcoal stick, a tray of poster paint and a rag, on newsprint. */
import type { InkLook } from '../_ink/ink';

export const LOOK: InkLook = {
  colors: [
    { name: 'Charcoal', ink: '#23252b', material: 'charcoal' },
    { name: 'Red', ink: '#d9442a', material: 'paint' },
    { name: 'Yellow', ink: '#f2b21b', material: 'paint' },
    { name: 'Green', ink: '#458a47', material: 'paint' },
    { name: 'Blue', ink: '#2b6593', material: 'paint' },
    { name: 'Brown', ink: '#8a4f2a', material: 'paint' },
    { name: 'Violet', ink: '#99508f', material: 'paint' },
    { name: 'Eraser', ink: '#efe8d8', material: 'paint' },
  ],
  eraser: 7,
  widths: [9, 22, 58],
};
