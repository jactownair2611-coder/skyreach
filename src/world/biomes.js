// Biome helpers shared by terrain coloring and vegetation placement.
import { noiseA as N, noiseB as N2, cityInfluence, inAirportBounds, coastDist, ISLANDS } from './geography.js?airport-gate-frame-01';
import { smoothstep } from '../core/math.js';

export function moisture(x, z) {
  // wetter north/east, arid south-west (Redmesa)
  const base = N.fbm(x / 30000 + 11, z / 30000 - 4, 3) * 0.5 + 0.5;
  const arid = smoothstep(-20000, -80000, x) * smoothstep(20000, 70000, z);
  const lush = x > 250000 ? 0.25 : 0; // Solaria rainforest
  return Math.min(1, Math.max(0, base - arid * 0.7) + lush);
}
export function aridity(x, z) {
  return smoothstep(-30000, -80000, x) * smoothstep(25000, 70000, z);
}
export function forestDensity(x, z, h, coast) {
  if (h < 3 || h > 2350) return 0;
  const m = moisture(x, z);
  let f = N2.fbm(x / 5200, z / 5200, 4) * 0.6 + m * 0.6 - 0.25;
  f += N2.noise2(x / 900, z / 900) * 0.25;
  f *= 1 - smoothstep(1800, 2350, h);
  f *= 1 - cityInfluence(x, z) * 0.85;
  if (coast !== undefined && coast < 250) f *= 0.2;
  return Math.max(0, Math.min(1, f * 1.6));
}
// species weights: pine, spruce, oak, birch, palm, maple, cypress
export function speciesAt(x, z, h, coast) {
  let tropical = smoothstep(15000, 60000, z) * smoothstep(-10000, 40000, x) + (coast < 1500 ? smoothstep(10000, 40000, z) : 0);
  if (x > 110000) tropical = 1.2; // the open-ocean islands and Solaria are fully tropical
  else for (const I of ISLANDS) if (Math.hypot(x - I.x, z - I.z) < I.r + 3000) tropical = 1.2; // islands are fully tropical
  const alpine = smoothstep(500, 1300, h);
  const r = N.noise2(x / 1300, z / 1300) * 0.5 + 0.5;
  return { tropical, alpine, r };
}
export { cityInfluence, inAirportBounds, coastDist };
