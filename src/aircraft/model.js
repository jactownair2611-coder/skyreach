import { P0 } from './model.s0.js';
import { P1 } from './model.s1.js';
import { P2 } from './model.s2.js';
import { P3 } from './model.s3.js';
import { P4 } from './model.s4.js';
import { P5 } from './model.s5.js';
import { P6 } from './model.s6.js';
import { P7 } from './model.s7.js';
import { P8 } from './model.s8.js';
import { P9 } from './model.s9.js';
import { P10 } from './model.s10.js';
import { P11 } from './model.s11.js';
import { P12 } from './model.s12.js';
import { P13 } from './model.s13.js';
import { P14 } from './model.s14.js';
import { P15 } from './model.s15.js';
import { P16 } from './model.s16.js';
const code = P0 + P1 + P2 + P3 + P4 + P5 + P6 + P7 + P8 + P9 + P10 + P11 + P12 + P13 + P14 + P15 + P16;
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
