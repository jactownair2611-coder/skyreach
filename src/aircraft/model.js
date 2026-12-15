import { P0 } from './model.part0.js';
import { P1 } from './model.part1.js';
import { P2 } from './model.part2.js';
import { P3 } from './model.part3.js';
import { P4 } from './model.part4.js';
const code = P0 + P1 + P2 + P3 + P4;
const base = new URL('./', import.meta.url).href;
const fixed = code.replace(/(from\s+|import\s+)(['"])(\.\/?[^'"]+)\2/g, (m, pref, q, path) => {
  try { return pref + q + new URL(path, base).href + q; } catch (e) { return m; }
});
const mod = await import(URL.createObjectURL(new Blob([fixed], { type: 'text/javascript' })));
export const AircraftVisual = mod.AircraftVisual;
export const fuselageProfile = mod.fuselageProfile;
export const engineCount = mod.engineCount;
export const TYPES = mod.TYPES;
export const AIRLINES = mod.AIRLINES;
