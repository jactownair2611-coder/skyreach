// A321neo Sharklet station frames. Kept dependency-free so the frame math can
// be unit-tested directly in Node without loading the rendering engine.
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0]
];
const scale = (v, s) => [v[0] * s, v[1] * s, v[2] * s];
const subtract = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const length = (v) => Math.hypot(v[0], v[1], v[2]);

function normalize(v, label) {
  const n = length(v);
  if (!Number.isFinite(n) || n < 1e-9) throw new Error(`Degenerate A321neo Sharklet ${label}`);
  return scale(v, 1 / n);
}

function rotateAroundAxis(vector, axis, angle) {
  const c = Math.cos(angle), s = Math.sin(angle);
  const axv = cross(axis, vector);
  const along = dot(axis, vector) * (1 - c);
  return [
    vector[0] * c + axv[0] * s + axis[0] * along,
    vector[1] * c + axv[1] * s + axis[1] * along,
    vector[2] * c + axv[2] * s + axis[2] * along
  ];
}

/**
 * Build an orthonormal frame for each Sharklet section.
 * points are leading-edge station positions; side is +1 (right) or -1 (left).
 * chordReference/upReference are the existing wing-tip station axes.
 */

// Published A321-family dimensional anchors. Airbus gives 35.80 m span with
// Sharklets and 34.10 m without; the published Sharklet height is 2.44 m.
export const A321NEO_SHARKLET_DIMENSIONS = Object.freeze({
  spanWithSharklet: 35.80,
  bareWingSpan: 34.10,
  height: 2.44,
  outboardPerSide: (35.80 - 34.10) / 2
});

// Photo-traced normalized leading-edge path constrained to the published
// envelope above. The public airport-planning data does not publish OEM CAD
// airfoil stations, so the envelope is exact and intermediate contour stations are a visual fit.
export function buildA321neoSharkletPath(count = 48) {
  const p0 = [0, 0, 0];
  const p1 = [-0.04, 0.05, 0.28];
  const p2 = [-1.05, 2.92, 0.70];
  const p3 = [-0.98, A321NEO_SHARKLET_DIMENSIONS.height - 0.07, A321NEO_SHARKLET_DIMENSIONS.outboardPerSide];
  const chordTable = [
    [0.00, 1.00],
    [0.10, 0.96],
    [0.25, 0.86],
    [0.50, 0.66],
    [0.72, 0.43],
    [0.88, 0.22],
    [1.00, 0.075]
  ];
  const smooth = (t) => t * t * (3 - 2 * t);
  const chordAt = (u) => {
    for (let i = 0; i < chordTable.length - 1; i++) {
      const [a, va] = chordTable[i], [b, vb] = chordTable[i + 1];
      if (u <= b) return va + (vb - va) * smooth((u - a) / (b - a));
    }
    return chordTable[chordTable.length - 1][1];
  };
  return Array.from({ length: count + 1 }, (_, i) => {
    const u = i / count, v = 1 - u;
    const b0 = v * v * v, b1 = 3 * v * v * u, b2 = 3 * v * u * u, b3 = u * u * u;
    return {
      u,
      x: b0 * p0[0] + b1 * p1[0] + b2 * p2[0] + b3 * p3[0],
      y: b0 * p0[1] + b1 * p1[1] + b2 * p2[1] + b3 * p3[1],
      z: b0 * p0[2] + b1 * p1[2] + b2 * p2[2] + b3 * p3[2],
      chordRatio: chordAt(u)
    };
  });
}

export function buildA321neoSharkletFrames(points, side, baseFrame, twists) {
  if (!Array.isArray(points) || points.length < 2 || points.length !== twists?.length) {
    throw new TypeError('A321neo Sharklet points and twists must have matching station counts');
  }
  if (side !== 1 && side !== -1) throw new RangeError('A321neo Sharklet side must be +1 or -1');

  const baseChord = normalize(baseFrame.cd, 'root chord');
  const baseUp = normalize(baseFrame.up, 'root thickness axis');
  // The existing wing frame determines the starting span direction. Multiplying
  // by side makes it point outboard on both the left and right wing.
  const rootSpan = normalize(scale(cross(baseUp, baseChord), side), 'root span axis');

  return points.map((point, i) => {
    let span;
    if (i === 0) {
      span = rootSpan;
    } else {
      const before = points[i - 1];
      const after = i === points.length - 1 ? point : points[i + 1];
      // Ignore X sweep here: the airfoil chord stays longitudinal while its
      // thickness axis follows the curved Y/Z span direction.
      span = normalize([0, after[1] - before[1], after[2] - before[2]], 'local span axis');
    }

    if (i === 0) {
      return { cd: baseChord, up: baseUp, span };
    }

    // Project the chord reference into the section plane, then apply only the
    // station's twist change about the local span axis. This prevents fin cant
    // from rotating the chord upward with the thickness axis.
    const chordProjection = subtract(baseChord, scale(span, dot(baseChord, span)));
    let cd = normalize(chordProjection, 'projected chord axis');
    cd = normalize(rotateAroundAxis(cd, span, -side * (twists[i] - twists[0])), 'twisted chord axis');
    const up = normalize(scale(cross(cd, span), side), 'thickness axis');
    return { cd, up, span };
  });
}
