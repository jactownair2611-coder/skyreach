import { P0 } from './airports.part0.js';
import { P1 } from './airports.part1.js';
import { P2 } from './airports.part2.js';
import { P3 } from './airports.part3.js';
const code = P0 + P1 + P2 + P3;
const base = new URL('./', import.meta.url).href;
const fixed = code.replace(/(from\s+|import\s+)(['"])(\.\/?[^'"]+)\2/g, (m, pref, q, path) => {
  try { return pref + q + new URL(path, base).href + q; } catch (e) { return m; }
});
const mod = await import(URL.createObjectURL(new Blob([fixed], { type: 'text/javascript' })));
export const Airports = mod.Airports;
