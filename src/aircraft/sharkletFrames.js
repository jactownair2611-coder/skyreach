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
