// Small deterministic helpers for the regional severe-weather model.
// Kept independent of Three.js so storm probabilities and wind fields can be tested.
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Number(v) || 0));
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// The island chain, Solaria and Fellia's coastal waters form the warm
// tropical-ocean belt. Systems only form over actual ocean cells.
export function isTropicalOcean(x, z, groundHeight) {
  const tropicalLongitude = (x > 110000 && x < 530000) || (x >= 530000 && x < 760000);
  return Number.isFinite(groundHeight) &&
    groundHeight < -4 &&
    tropicalLongitude &&
    Math.abs(z) < 106000;
}

// A spiral rain-band envelope with a comparatively calm eye and a narrow eyewall.
export function hurricaneBandField(dx, dz, radius, phase = 0) {
  const safeRadius = Math.max(1, radius);
  const distance = Math.hypot(dx, dz);
  const r = distance / safeRadius;
  if (r > 1.28) return { radius: r, coverage: 0, bands: 0, eyewall: 0, eye: 0 };
  const angle = Math.atan2(dz, dx);
  const spiral = 0.5 + 0.5 * Math.sin(angle * 4 - r * 13 + phase);
  const envelope = smoothstep(1.28, 0.92, r) * smoothstep(0.08, 0.30, r);
  const eyewall = Math.exp(-Math.pow((r - 0.23) / 0.085, 2));
  const eye = 1 - smoothstep(0.12, 0.29, r);
  const bands = clamp(envelope * (0.28 + spiral * 0.72), 0, 1);
  return { radius: r, coverage: clamp(Math.max(bands, eyewall * 0.72), 0, 1), bands, eyewall, eye };
}

// Tangential cyclone flow with modest inward inflow. peakRadius is the radius
// of maximum sustained wind; outerRadius is the edge of meaningful circulation.
export function rotationalWind(dx, dz, peakRadius, outerRadius, intensity = 1, maxWind = 80, rotation = 1) {
  const distance = Math.hypot(dx, dz);
  if (distance < 1 || distance >= outerRadius) return { x: 0, z: 0, speed: 0 };
  const peak = Math.max(1, peakRadius);
  const outer = Math.max(peak + 1, outerRadius);
  const rise = smoothstep(0, peak * 0.72, distance);
  const fall = 1 - smoothstep(peak, outer, distance);
  const speed = maxWind * clamp(intensity, 0, 1.25) * rise * fall;
  const nx = dx / distance, nz = dz / distance;
  const sign = rotation < 0 ? -1 : 1;
  const inflow = speed * 0.13;
  return {
    x: -nz * speed * sign - nx * inflow,
    z: nx * speed * sign - nz * inflow,
    speed,
  };
}

// A storm must have measurable low-level shear before a tornado can develop.
// The event rate is intentionally low: around a percent chance over a long-lived
// mature supercell, with only a small fraction reaching the strongest intensity.
export function tornadoBirthRate(shear) {
  return shear > 2.6 ? 0.000013 * clamp((shear - 2.6) / 6, 0.12, 1) : 0;
}
export const STRONG_TORNADO_CHANCE = 0.025;
