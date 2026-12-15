import { C0 } from './layout.b64.0.js';
import { C1 } from './layout.b64.1.js';
const b64 = (C0 + C1).replace(/\s+/g, '');
function decode() {
  const bin = atob(b64);
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
}
async function load() {
  const bytes = decode();
  if (typeof DecompressionStream === 'undefined') throw new Error('No DecompressionStream');
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  let code = await new Response(stream).text();
  const base = new URL('./', import.meta.url).href;
  code = code.replace(/(from\s+|import\s+)(['"])(\.\/?[^'"]+)\2/g, (m, pref, q, path) => {
    try { return pref + q + new URL(path, base).href + q; } catch (e) { return m; }
  });
  return import(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
}
const mod = await load();
export const rwyNumber = mod.rwyNumber;
export const taxiPath = mod.taxiPath;
export const holdNodeForEnd = mod.holdNodeForEnd;
export function buildLayout(spec) {
  const lay = mod.buildLayout(spec);
  for (const g of lay.gates || []) {
    if (!g.nose && Number.isFinite(g.x) && Number.isFinite(g.z)) {
      g.nose = { x: g.x, z: g.z };
    }
  }
  return lay;
}
