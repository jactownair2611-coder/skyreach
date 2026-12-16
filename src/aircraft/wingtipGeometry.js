// Parametric, airfoil-section wingtip devices.
// Each station is a full cambered airfoil section; the spanwise spine is a
// cubic Bezier curve so cant, sweep, taper and the root transition are smooth.
import { DEG, lerp } from '../core/math.js';
import { A321NEO_SHARKLET } from './referenceGeometry.js';

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const smooth01 = (v) => {
  const u = clamp01(v);
  return u * u * (3 - 2 * u);
};

function bezier(u, p0, p1, p2, p3) {
  const v = 1 - u;
  return {
    y: v * v * v * p0.y + 3 * v * v * u * p1.y + 3 * v * u * u * p2.y + u * u * u * p3.y,
    z: v * v * v * p0.z + 3 * v * v * u * p1.z + 3 * v * u * u * p2.z + u * u * u * p3.z,
  };
}

function bezierTangent(u, p0, p1, p2, p3) {
  const v = 1 - u;
  return {
    y: 3 * v * v * (p1.y - p0.y) + 6 * v * u * (p2.y - p1.y) + 3 * u * u * (p3.y - p2.y),
    z: 3 * v * v * (p1.z - p0.z) + 6 * v * u * (p2.z - p1.z) + 3 * u * u * (p3.z - p2.z),
  };
}

// Dedicated A321neo sharklet path. The 0.85 m radius is enforced at the
// wing/root tangent; the smooth cubic then reaches the specified 1.10 m spanwise
// and 2.40 m vertical endpoint while rotating the section to 75 degrees.
export function a321NeoSharkletPath() {
  const alpha = 5.1 * DEG;
  const beta = A321NEO_SHARKLET.cantDeg * DEG;
  const endZ = A321NEO_SHARKLET.rootTransitionSpan;
  const endY = A321NEO_SHARKLET.verticalRise;
  const endHandle = A321NEO_SHARKLET.verticalRise;
  const rootCross = Math.cos(alpha) * (endY - endHandle * Math.sin(beta))
    - Math.sin(alpha) * (endZ - endHandle * Math.cos(beta));
  const startHandle = Math.sqrt(A321NEO_SHARKLET.rootBlendRadius * rootCross / 1.5);
  const p0 = { y: 0, z: 0 };
  const p1 = { y: startHandle * Math.sin(alpha), z: startHandle * Math.cos(alpha) };
  const p3 = { y: endY, z: endZ };
  const p2 = { y: endY - endHandle * Math.sin(beta), z: endZ - endHandle * Math.cos(beta) };
  return { p0, p1, p2, p3 };
}

export function a321NeoSharkletStations(t, tip, side) {
  const { p0, p1, p2, p3 } = a321NeoSharkletPath();
  // Match the parent's leading-edge tangent at the root, then blend to 38
  // degrees of aft sweep measured from the winglet's vertical span axis.
  const zRoot = t.highWing ? 0 : (t.D || 0) * 0.375;
  const rootSemiSpan = Math.max(0.1, A321NEO_SHARKLET.mainWingTipSpan - zRoot);
  const rootSweep = Math.atan(
    Math.tan((t.sweep || 25) * DEG) +
    0.25 * (A321NEO_SHARKLET.mainWingRootChord - A321NEO_SHARKLET.mainWingTipChord) / rootSemiSpan
  );
  const rootSweepSlope = Math.tan(rootSweep);
  const sweep38 = Math.tan(A321NEO_SHARKLET.aftSweepDeg * DEG);

  const stations = [];
  // Keep six deliberate design stations, but subdivide each interval six times.
  // The loft therefore has 36 smoothly sampled airfoil rings instead of six
  // broad polygon strips. The six original stations remain exact anchors.
  const segments = A321NEO_SHARKLET.transitionStations * 6;
  for (let i = 1; i <= segments; i++) {
    const u = i / segments;
    // Keep the lower half of the fin broad and blended. The stronger aft
    // sweep and chord contraction build progressively toward the upper tip.
    const sweepBlend = smooth01(Math.pow(u, 1.35));
    const taper = Math.pow(u, 1.8);
    const point = bezier(u, p0, p1, p2, p3);
    const tangent = bezierTangent(u, p0, p1, p2, p3);
    const angle = Math.atan2(tangent.y, tangent.z);
    const xSweep = rootSweepSlope * point.z * (1 - sweepBlend) + sweep38 * point.y * sweepBlend;
    const chord = lerp(A321NEO_SHARKLET.mainWingTipChord, A321NEO_SHARKLET.tipChord, taper);
    stations.push({
      le: tip.le.clone().add({
        x: -xSweep,
        y: point.y,
        z: point.z * side,
      }),
      chord,
      tc: A321NEO_SHARKLET.airfoilThicknessRatio,
      roll: side * angle,
      twist: (tip.twist || 0) - 1.2 * DEG * sweepBlend,
      camber: 0.026,
      // Continue the main-wing span texture coordinate smoothly beyond eta=1.
      v: 1 + 0.15 * u,
      transition: true,
    });
  }
  return stations;
}

// Build a genuine 3-D winglet loft. The station frame follows the curve tangent,
// so the airfoil sections turn with the winglet instead of becoming a flat sheet.
function curvedAirfoilStations(t, tip, side, shape, direction = 1) {
  const height = Math.max(0.15, shape.height ?? t.wingtipH ?? 1);
  const outboard = Math.max(0.08, shape.outboard ?? height * 0.28);
  const rootOut = shape.rootOut ?? 0.22;
  const dihedral = Math.abs((t.dihedral || 5) * DEG);
  const p0 = { y: 0, z: 0 };
  const p1 = {
    y: direction * (Math.tan(dihedral) * outboard * rootOut + height * (shape.rootRise ?? 0.002)),
    z: outboard * rootOut,
  };
  const p2 = { y: direction * height * (shape.p2Height ?? 0.74), z: outboard * (shape.p2Out ?? 0.76) };
  const p3 = { y: direction * height, z: outboard };
  const c0 = tip.chord;
  const n = shape.samples || 28;
  const stations = [];

  for (let i = 1; i <= n; i++) {
    const u = i / n;
    const eased = smooth01(u);
    const point = bezier(u, p0, p1, p2, p3);
    const tangent = bezierTangent(u, p0, p1, p2, p3);
    const angle = Math.atan2(tangent.y, tangent.z);
    // Preserve the main wing's leading-edge tangent at the root. The previous
    // zero-slope sweep interpolation made a kink where the winglet joined.
    const rootZ0 = t.highWing ? 0 : (t.D || 0) * 0.375;
    const tipBaseZ = (t.span || 1) / 2 - ((t.wingtip === 'none' || t.wingtip === 'raked' || t.wingtip === 'raked787') ? 0 : 0.3);
    const rootSemiSpan = Math.max(0.1, tipBaseZ - rootZ0);
    const rootSweep = Math.atan(
      Math.tan((t.sweep || 25) * DEG) +
      0.25 * ((t.rootChord || c0) - (t.tipChord || c0)) / rootSemiSpan
    );
    const rootSweepSlope = Math.tan(rootSweep);
    const taperU = Math.pow(eased, shape.taperPower ?? 0.9);
    const targetChord = c0 * (shape.tipChord ?? 0.18);
    const parentChordSlope = (
      ((t.tipChord || c0) - (t.kinkChord || t.tipChord || c0)) /
      Math.max(0.1, 1 - (t.kink ?? 0.5))
    ) / rootSemiSpan;
    const parentChord = Math.max(targetChord, c0 + parentChordSlope * point.z);
    const chord = lerp(parentChord, targetChord, taperU);
    const le = tip.le.clone();

    // The first derivative matches the parent wing; the far tip converges on
    // the measured winglet sweep. Chord contraction also eases in from zero.
    const targetSweep = shape.sweepBack ?? height * 0.78;
    le.x -= rootSweepSlope * point.z + (targetSweep - rootSweepSlope * outboard) * eased;
    le.x -= (c0 - chord) * (shape.leadingShift ?? 0.08) * eased;
    le.y += point.y;
    le.z += point.z * side;

    stations.push({
      le,
      chord: Math.max(0.08, chord),
      tc: lerp(tip.tc || 0.1, shape.tipThickness ?? 0.055, eased),
      roll: side * angle,
      twist: (tip.twist || 0) + (shape.tipTwistDeg || -1.5) * DEG * eased,
      camber: shape.camber ?? 0.022,
      v: 1,
    });
  }
  return stations;
}

function shapeFor(t, type) {
  const height = Number(t.wingtipH) || 1.5;
  if (type === 'sharklet') {
    // A330neo uses a broad, low shark-type tip; A320 family uses a taller fin.
    if (t.id === 'A339') return {
      height, outboard: 2.4, sweepBack: 1.55, p2Height: 0.72, p2Out: 0.76,
      tipChord: 0.22, tipThickness: 0.058, tipTwistDeg: -1.2, taperPower: 0.92,
      leadingShift: 0.07, camber: 0.024, samples: 32,
    };
    return {
      height, outboard: 0.78, sweepBack: 2.0, p2Height: 0.77, p2Out: 0.68,
      tipChord: 0.18, tipThickness: 0.052, tipTwistDeg: -1.8, taperPower: 0.86,
      leadingShift: 0.11, camber: 0.026, samples: 32,
    };
  }
  if (type === 'blended') return {
    height, outboard: t.span > 40 ? 0.92 : 0.76, sweepBack: height * 0.86,
    p2Height: 0.73, p2Out: 0.77, rootOut: 0.25, rootRise: 0.001,
    tipChord: 0.16, tipThickness: 0.052, tipTwistDeg: -1.4, taperPower: 0.88,
    leadingShift: 0.10, camber: 0.027, samples: 34,
  };
  if (type === 'scimitar' || type === 'maxAT') return {
    height, outboard: 0.82, sweepBack: height * 0.92, p2Height: 0.76, p2Out: 0.72,
    tipChord: 0.13, tipThickness: 0.05, tipTwistDeg: -1.8, taperPower: 0.88,
    leadingShift: 0.12, camber: 0.024, samples: 32,
  };
  if (type === 'a320fence') return {
    height, outboard: 0.28, sweepBack: height * 0.40, p2Height: 0.80, p2Out: 0.76,
    rootOut: 0.18, tipChord: 0.20, tipThickness: 0.058, tipTwistDeg: -0.5,
    taperPower: 0.78, leadingShift: 0.05, camber: 0.018, samples: 24,
  };
  if (type === 'a330') return {
    // Classic A330/A340 60-degree canted style, not an A320-sized sharklet.
    height, outboard: 0.72, sweepBack: 0.88, p2Height: 0.70, p2Out: 0.70,
    rootOut: 0.22, tipChord: 0.22, tipThickness: 0.06, tipTwistDeg: -0.8,
    taperPower: 0.88, leadingShift: 0.06, camber: 0.021, samples: 22,
  };
  if (type === 'a380fence') return {
    height, outboard: 0.32, sweepBack: 0.95, p2Height: 0.82, p2Out: 0.78,
    rootOut: 0.18, tipChord: 0.22, tipThickness: 0.06, tipTwistDeg: -0.6,
    taperPower: 0.84, leadingShift: 0.06, camber: 0.02, samples: 26,
  };
  if (type === 'a350') return {
    height, outboard: 1.12, sweepBack: 3.5, p2Height: 0.78, p2Out: 0.68,
    rootOut: 0.21, tipChord: 0.15, tipThickness: 0.05, tipTwistDeg: -2.0,
    taperPower: 0.9, leadingShift: 0.12, camber: 0.026, samples: 38,
  };
  if (type === 'crj') return {
    height, outboard: 0.46, sweepBack: height * 0.74, p2Height: 0.69, p2Out: 0.77,
    rootOut: 0.20, tipChord: 0.24, tipThickness: 0.058, tipTwistDeg: -1.0,
    taperPower: 0.88, leadingShift: 0.07, camber: 0.022, samples: 22,
  };
  if (type === 'canted') {
    const regional = t.cat === 'regional';
    const jumbo = t.cat === 'jumbo';
    const biz = t.cat === 'bizjet';
    return {
      height, outboard: jumbo ? 0.90 : regional ? 0.68 : biz ? 0.48 : 0.72,
      sweepBack: height * (jumbo ? 0.62 : regional ? 0.76 : 0.68),
      p2Height: jumbo ? 0.70 : 0.70, p2Out: 0.72,
      rootOut: 0.22, tipChord: 0.24, tipThickness: 0.06, tipTwistDeg: -0.9,
      taperPower: 0.9, leadingShift: 0.07, camber: 0.021, samples: 24,
    };
  }
  return null;
}

function applyReferenceShape(t, shape, type) {
  const spec = t.referenceGeometry;
  if (!spec) return shape;
  const out = { ...shape };
  const height = Number.isFinite(spec.upperH) ? spec.upperH : spec.wingtipH;
  const fence = type === 'a320fence' || type === 'a380fence';
  if (Number.isFinite(height)) out.height = height;
  if (!fence && Number.isFinite(spec.cantDeg) && out.height > 0) {
    // Cant is measured from the wing plane. This gives the actual sideways
    // projection instead of an arbitrary generic winglet width.
    out.outboard = Math.max(0.08, out.height / Math.tan(spec.cantDeg * DEG));
  }
  if (!fence && Number.isFinite(spec.tipSweepDeg) && out.height > 0) {
    out.sweepBack = Math.max(0, out.height * Math.tan(spec.tipSweepDeg * DEG));
    // The supplied angle already describes the full leading-edge sweep.
    out.leadingShift = 0;
  }
  return out;
}

// A raked wingtip is a continuation of the wing, swept in planform rather than a fin.
function rakedStations(t, tip, side) {
  const stations = [];
  const spec = t.referenceGeometry || {};
  const rake = spec.rakedSpan ?? (t.cat === 'regional' ? 1.6 : 3.4);
  const startSweep = t.sweep || 25;
  const endSweep = spec.tipSweepDeg ?? (startSweep + 22);
  const n = 26;
  for (let i = 1; i <= n; i++) {
    const u = i / n;
    const eased = smooth01(u);
    const dz = rake * u;
    const le = tip.le.clone();
    const sweep = lerp(startSweep, endSweep, eased);
    le.x -= dz * Math.tan(sweep * DEG);
    le.z += dz * side;
    // Vertical rise comes only from the wing's actual dihedral; no artificial fin-like kick.
    le.y += dz * Math.tan((tip.roll || 0) * side) + 0.025 * u;
    const chord = lerp(tip.chord, tip.chord * 0.20, Math.pow(u, 0.92));
    le.x -= (tip.chord - chord) * 0.16 * eased;
    stations.push({
      le, chord, tc: lerp(tip.tc || 0.1, 0.065, eased),
      roll: tip.roll, twist: (tip.twist || 0) - 0.3 * DEG * eased, camber: 0.018, v: 1,
    });
  }
  return stations;
}

export function wingtipStations(t, tip, side) {
  const type = t.wingtip === 'maxAT' ? 'scimitar' : t.wingtip;
  if (!type || type === 'none') return [];
  if (t.id === 'A21N' && type === 'sharklet') return a321NeoSharkletStations(t, tip, side);
  if (type === 'raked' || type === 'raked787') return rakedStations(t, tip, side);
  const shape = shapeFor(t, type);
  return shape ? curvedAirfoilStations(t, tip, side, applyReferenceShape(t, shape, type), 1) : [];
}

// Downturned devices are their own cambered airfoil lofts, with separate
// curvature, sweep and taper. They are not thin triangles attached to the tip.
export function wingtipLowerStations(t, tip, side) {
  const type = t.wingtip;
  let shape = null;
  if (type === 'scimitar' || type === 'maxAT') {
    shape = {
      height: 1.37, outboard: 0.96, sweepBack: 1.15, p2Height: 0.76, p2Out: 0.76,
      rootOut: 0.20, rootRise: 0.001, tipChord: 0.18, tipThickness: 0.052,
      tipTwistDeg: -0.8, taperPower: 0.86, leadingShift: 0.08, camber: 0.022, samples: 22,
    };
  } else if (type === 'a320fence') {
    shape = {
      height: 0.76, outboard: 0.36, sweepBack: 0.55, p2Height: 0.82, p2Out: 0.78,
      rootOut: 0.18, rootRise: 0.001, tipChord: 0.26, tipThickness: 0.058,
      tipTwistDeg: -0.2, taperPower: 0.82, leadingShift: 0.05, camber: 0.018, samples: 18,
    };
  } else if (type === 'a380fence') {
    shape = {
      height: 0.82, outboard: 0.50, sweepBack: 0.72, p2Height: 0.82, p2Out: 0.78,
      rootOut: 0.18, rootRise: 0.001, tipChord: 0.24, tipThickness: 0.058,
      tipTwistDeg: -0.2, taperPower: 0.84, leadingShift: 0.06, camber: 0.018, samples: 20,
    };
  }
  const spec = t.referenceGeometry || {};
  if (shape && Number.isFinite(spec.lowerH)) {
    shape = { ...shape, height: spec.lowerH };
    if (t.id === 'B38M' || t.id === 'B39M') {
      shape.outboard = Math.max(0.08, spec.lowerH / Math.tan(50 * DEG));
      shape.sweepBack = spec.lowerH * Math.tan(42 * DEG);
    }
  }
  return shape ? curvedAirfoilStations(t, tip, side, shape, -1) : [];
}
