// Pure wet-pavement and tire physics helpers. Kept separate from Three.js materials
// so the surface model can be unit-tested in Node without the browser import map.
import { clamp, smoothstep, lerp } from '../core/math.js';

export function advanceSurfaceWetness(previous, precipitation, windSpeed, dt, sunFactor = 0.55) {
  const wet = clamp(previous || 0, 0, 1);
  const rain = clamp(precipitation || 0, 0, 1);
  const wind = clamp(windSpeed || 0, 0, 30);
  const seconds = clamp(dt || 0, 0, 120);
  const gain = rain * (0.00072 + rain * 0.00155);
  const evaporation = 0.000012 + wind * 0.00000105 + clamp(sunFactor, 0, 1) * 0.000035;
  return clamp(wet + (gain - evaporation) * seconds, 0, 1);
}

export function advanceSurfaceWaterMm(previous, precipitation, windSpeed, dt, sunFactor = 0.55) {
  const depth = clamp(previous || 0, 0, 6.5);
  const rain = clamp(precipitation || 0, 0, 1);
  const wind = clamp(windSpeed || 0, 0, 30);
  const seconds = clamp(dt || 0, 0, 120);
  const inflow = rain * 0.018;
  const drainage = 0.00030 + wind * 0.000025 + clamp(sunFactor, 0, 1) * 0.00008;
  return clamp(depth + (inflow - drainage) * seconds, 0, 6.5);
}

export function surfaceWaterDepthMm(wetness, precipitation = 0, standingWaterMm = null) {
  if (Number.isFinite(standingWaterMm)) return clamp(standingWaterMm, 0, 6.5);
  const wet = clamp(wetness || 0, 0, 1);
  const rain = clamp(precipitation || 0, 0, 1);
  const pooled = smoothstep(0.70, 0.98, wet);
  return clamp(pooled * (0.7 + rain * 5.4), 0, 6.5);
}

// Approximate tire friction, including a speed-and-water-depth aquaplaning penalty.
// The model intentionally keeps ordinary rain less severe than standing water.
export function calculateSurfaceGrip(surface, wetness, waterDepthMm, speedMps, legacyWet = false) {
  const wet = clamp(Math.max(wetness || 0, legacyWet ? 0.88 : 0), 0, 1);
  const depth = clamp(waterDepthMm || 0, 0, 10);
  const speedKt = Math.max(0, speedMps || 0) * 1.943844;
  const grass = surface === 'grass' || surface === 'dirt' || surface === 'soil';
  const dryMu = grass ? 0.46 : 0.80;
  const wetMu = grass ? 0.32 : 0.53;
  let mu = lerp(dryMu, wetMu, Math.pow(wet, 0.88));
  const aquaplaning = smoothstep(55, 98, speedKt) * smoothstep(2.2, 6.2, depth);
  mu *= 1 - aquaplaning * 0.57;
  return { mu: clamp(mu, grass ? 0.22 : 0.27, dryMu), aquaplaning };
}
