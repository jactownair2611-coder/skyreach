// Aircraft model loader — decompresses full procedural model (includes engine pylon flex).
import { C0 } from './model.b64.0.js';
import { C1 } from './model.b64.1.js';
import { C2 } from './model.b64.2.js';
import { C3 } from './model.b64.3.js';

const b64 = (C0 + C1 + C2 + C3).replace(/\s+/g, '');
function decode() {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}
async function load() {
  const bytes = decode();
  if (typeof DecompressionStream === 'undefined') throw new Error('Browser too old (no DecompressionStream)');
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  const code = await new Response(stream).text();
  const blob = new Blob([code], { type: 'text/javascript' });
  return import(URL.createObjectURL(blob));
}
const mod = await load();
export const AircraftVisual = mod.AircraftVisual;
export const fuselageProfile = mod.fuselageProfile;
export const engineCount = mod.engineCount;
export const TYPES = mod.TYPES;
export const AIRLINES = mod.AIRLINES;
