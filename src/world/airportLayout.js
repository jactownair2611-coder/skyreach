import { P0 } from './layout.part0.js';
import { P1 } from './layout.part1.js';
const code = P0 + P1;
const base = new URL('./', import.meta.url).href;
const fixed = code.replace(/(from\s+|import\s+)(['"])(\.\/?[^'"]+)\2/g, (m, pref, q, path) => {
  try { return pref + q + new URL(path, base).href + q; } catch (e) { return m; }
});
const mod = await import(URL.createObjectURL(new Blob([fixed], { type: 'text/javascript' })));
export const rwyNumber = mod.rwyNumber;
export const buildLayout = mod.buildLayout;
export const taxiPath = mod.taxiPath;
export const holdNodeForEnd = mod.holdNodeForEnd;
