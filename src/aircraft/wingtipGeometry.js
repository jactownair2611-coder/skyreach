// Family-specific wingtip station builders.
// The returned station data is consumed by the existing loftBand() builder;
// it deliberately keeps the current wingFixed mesh and AircraftVisual hooks.
import { DEG, lerp } from '../core/math.js';

const smooth01 = (u) => {
  const x = Math.max(0, Math.min(1, u));
  return x * x * (3 - 2 * x);
};

function sweptBladeStations(t, tip, side, shape) {
  const stations = [];
  const h = Math.max(0.2, Number(t.wingtipH) || shape.height || 1);
  const c0 = tip.chord;
  const n = shape.samples || 18;
  const cant = shape.cant;
  const baseDihedral = (tip.roll || 0) * side;
  for (let i = 1; i <= n; i++) {
    const u = i / n;
    const curve = smooth01(u);
    const rise = h * (0.16 * u + 0.84 * curve);
    const outward = h * Math.tan(cant * DEG) * (0.38 * u + 0.62 * u * u);
    const sweep = h * Math.tan(shape.sweep * DEG) * (0.18 * u + 0.82 * curve);
    const chord = lerp(c0, Math.max(0.12, c0 * shape.tipChord), Math.pow(u, shape.taper || 0.82));
    const le = tip.le.clone();
    le.x -= sweep + (c0 - chord) * (shape.leadingShift || 0.12) * u;
    le.y += rise;
    le.z += side * outward;
    stations.push({
      le,
      chord,
      tc: lerp(tip.tc || 0.1, shape.tipThickness || 0.055, u),
      roll: side * (baseDihedral + (90 - cant) * DEG * curve),
      twist: (tip.twist || 0) * (1 - u),
      v: 1,
    });
  }
  return stations;
}

// Build the upper wingtip device. +Z is outboard on the right wing.
export function wingtipStations(t, tip, side) {
  const stations = [];
  const type = t.wingtip === 'maxAT' ? 'scimitar' : t.wingtip;
  const c0 = tip.chord;

  // Swept/raked tips remain a continuation of the wing planform, not a blade.
  if (type === 'raked' || type === 'raked787') {
    const rake = t.cat === 'regional' ? 1.6 : 3.4;
    const n = 10;
    for (let i = 1; i <= n; i++) {
      const u = i / n;
      const dz = rake * u;
      const le = tip.le.clone();
      le.x -= dz * Math.tan((t.sweep + 8 + 22 * u * u) * DEG);
      le.z += dz * side;
      le.y += dz * Math.tan((tip.roll || 0) * side) + (type === 'raked787' ? 0.6 * u * u : 0.05 * u);
      const chord = lerp(c0, c0 * 0.22, Math.pow(u, 0.8));
      le.x -= (c0 - chord) * 0.25 * u;
      stations.push({ le, chord, tc: (tip.tc || 0.1) * (1 - 0.2 * u), roll: tip.roll, twist: tip.twist, v: 1 });
    }
    return stations;
  }

  if (type === 'none' || !type) return stations;

  // A320-family sharklet: a blended root, swept aft leading edge and a
  // continuously narrowing, near-vertical blade. Kept separate from fences.
  if (type === 'sharklet') {
    return sweptBladeStations(t, tip, side, {
      height: 2.43, cant: 11, sweep: 39, tipChord: 0.30, taper: 0.78,
      leadingShift: 0.10, tipThickness: 0.052, samples: 20,
    });
  }

  // Older A320 wingtip fence: shorter upper fence paired with a small lower fence.
  if (type === 'a320fence') {
    return sweptBladeStations(t, tip, side, {
      height: 1.82, cant: 24, sweep: 34, tipChord: 0.23, taper: 0.72,
      leadingShift: 0.08, tipThickness: 0.06, samples: 14,
    });
  }

  // Canted tips on 747s, E-Jets and business aircraft are deliberately lower
  // and lean farther outboard than the Airbus sharklet.
  if (type === 'canted') {
    return sweptBladeStations(t, tip, side, {
      height: Number(t.wingtipH) || 1.5, cant: 27, sweep: 43, tipChord: 0.34,
      taper: 0.86, leadingShift: 0.10, tipThickness: 0.06, samples: 14,
    });
  }

  // CRJ tips are compact and narrower, with a tighter root transition.
  if (type === 'crj') {
    return sweptBladeStations(t, tip, side, {
      height: Number(t.wingtipH) || 1.1, cant: 20, sweep: 37, tipChord: 0.30,
      taper: 0.92, leadingShift: 0.07, tipThickness: 0.06, samples: 12,
    });
  }

  // Preserve the established shapes for the MAX split-scimitar, 737NG blended
  // winglet, A330/A340 tip and tall A350 device.
  const profile = {
    blended: { radius: 1.0, cant: 18, height: t.wingtipH, sweep: 42, tipChord: 0.3 },
    scimitar: { radius: 0.22, cant: 14, height: t.wingtipH, sweep: 50, tipChord: 0.2 },
    a350: { radius: 2.4, cant: 22, height: t.wingtipH, sweep: 45, tipChord: 0.3 },
    a330: { radius: 0.45, cant: 10, height: t.wingtipH, sweep: 40, tipChord: 0.4 },
  }[type];

  if (!profile) return stations;
  const psiMax = (90 - profile.cant) * DEG;
  const nArc = 12;
  const base = tip.le.clone();
  const radius = profile.radius;
  let lastLE = null;
  let lastPsi = 0;
  for (let i = 1; i <= nArc; i++) {
    const psi = psiMax * (i / nArc);
    const lat = radius * Math.sin(psi);
    const up = radius * (1 - Math.cos(psi));
    const le = base.clone();
    le.z += lat * side;
    le.y += up;
    const chord = lerp(c0, c0 * 0.85, i / nArc);
    le.x -= (c0 - chord) * 0.7 + (radius * psi) * Math.tan(profile.sweep * DEG) * 0.5;
    stations.push({ le, chord, tc: 0.1, roll: side * ((tip.roll || 0) * side + psi), twist: 0, v: 1 });
    lastLE = le;
    lastPsi = psi;
  }
  const hStraight = Math.max(0.1, profile.height - radius * (1 - Math.cos(psiMax)));
  const nStraight = 4;
  const cA = c0 * 0.85;
  const cB = c0 * profile.tipChord;
  for (let i = 1; i <= nStraight; i++) {
    const u = i / nStraight;
    const dist = hStraight / Math.sin(psiMax) * u;
    const le = lastLE.clone();
    le.z += dist * Math.cos(psiMax) * side;
    le.y += dist * Math.sin(psiMax);
    le.x -= dist * Math.tan(profile.sweep * DEG);
    const chord = lerp(cA, cB, u);
    le.x -= (cA - chord) * 0.3;
    stations.push({ le, chord, tc: 0.09, roll: side * lastPsi, twist: 0, v: 1 });
  }
  return stations;
}

// Build a lower blade for split-scimitar and legacy A320 fences.
export function wingtipLowerStations(t, tip, side) {
  const type = t.wingtip;
  if (!['scimitar', 'maxAT', 'a320fence'].includes(type)) return [];

  const out = [];
  const isFence = type === 'a320fence';
  const length = isFence ? 0.62 : 1.37;
  const downAngle = (isFence ? 58 : 60) * DEG;
  const down = Math.sin(downAngle);
  const outward = Math.cos(downAngle);
  const c0 = tip.chord * (isFence ? 0.42 : 0.62);
  const n = isFence ? 5 : 5;
  for (let i = 1; i <= n; i++) {
    const u = i / n;
    const le = tip.le.clone();
    le.x -= tip.chord * (isFence ? 0.06 : 0.12) + u * length * Math.tan((isFence ? 42 : 48) * DEG) * (isFence ? 0.72 : 0.75);
    le.y -= u * length * down;
    le.z += u * length * outward * side;
    const chord = lerp(c0, c0 * (isFence ? 0.36 : 0.28), Math.pow(u, 0.9));
    out.push({ le, chord, tc: 0.07, roll: side * (-downAngle), twist: 0, v: 1 });
  }
  return out;
}
