import { P0 } from './traffic.s0.js';
import { P1 } from './traffic.s1.js';
import { P2 } from './traffic.s2.js';
import { P3 } from './traffic.s3.js';
import { P4 } from './traffic.s4.js';
import { P5 } from './traffic.s5.js';
import { P6 } from './traffic.s6.js';
import { P7 } from './traffic.s7.js';
import { P8 } from './traffic.s8.js';
import { P9 } from './traffic.s9.js';
import { P10 } from './traffic.s10.js';
import { P11 } from './traffic.s11.js';
const code = P0 + P1 + P2 + P3 + P4 + P5 + P6 + P7 + P8 + P9 + P10 + P11;
const base = new URL('./', import.meta.url).href;
const fixed = code.replace(/(from\s+|import\s+)(['"])(\.\/?[^'"]+)\2/g, (m, pref, q, path) => {
  try { return pref + q + new URL(path, base).href + q; } catch (e) { return m; }
});
const mod = await import(URL.createObjectURL(new Blob([fixed], { type: 'text/javascript' })));
export const Traffic = mod.Traffic;
