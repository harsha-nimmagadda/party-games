/** A box of wax crayons on white paper, on a 4:3 sheet. */
import { SHEET_H } from './engine';
import type { InkLook } from '../_ink/ink';

export const LOOK: InkLook = {
  colors: [
    { name: 'Black', ink: '#2c2622', material: 'crayon' },
    { name: 'Red', ink: '#d9431f', material: 'crayon' },
    { name: 'Gold', ink: '#f0ab10', material: 'crayon' },
    { name: 'Green', ink: '#3f8f45', material: 'crayon' },
    { name: 'Blue', ink: '#2f76a3', material: 'crayon' },
    { name: 'Brown', ink: '#8b5e34', material: 'crayon' },
    { name: 'Plum', ink: '#a1467f', material: 'crayon' },
    { name: 'Eraser', ink: '#ffffff', material: 'crayon' },
  ],
  eraser: 7,
  widths: [10, 24, 60],
  height: SHEET_H,
};

/** Scrap paper: the same crayons on a strip torn off a page. */
export const SCRAP: InkLook = { ...LOOK, height: 512 };
