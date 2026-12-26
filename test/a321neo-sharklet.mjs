import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildA321neoSharkletFrames } from '../src/aircraft/sharkletFrames.js';

const DEG = Math.PI / 180;
const smoothstep = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const lerp = (a, b, t) => a + (b - a) * t;

function sampleSide(side) {
  const dihedral = 5.4 * DEG;
  const rootTwist = 3 * DEG;
  const roll = side * dihedral;
  const unrolledUp = [0, Math.cos(roll), -Math.sin(roll)];
  const baseFrame = {
    cd: [
      -Math.cos(rootTwist),
      unrolledUp[1] * Math.sin(rootTwist),
      unrolledUp[2] * Math.sin(rootTwist)
    ],
    up: [
      Math.sin(rootTwist),
      unrolledUp[1] * Math.cos(rootTwist),
      unrolledUp[2] * Math.cos(rootTwist)
    ]
  };

  const rootRadius = 0.82;
  const cant = 10 * DEG;
  const bendAngle = Math.PI / 2 - cant;
  const points = [[0, 0, 0]];
  const twists = [rootTwist];

  for (let i = 1; i <= 14; i++) {
    const u = i / 14;
    const a = bendAngle * u;
    points.push([
      -0.18 * Math.pow(smoothstep(0, 1, u), 1.35),
      rootRadius * (1 - Math.cos(a)),
      side * rootRadius * Math.sin(a)
    ]);
    twists.push(lerp(rootTwist, -0.35 * DEG, smoothstep(0, 1, u)));
  }

  const bend = points[points.length - 1];
  const bendRise = rootRadius * (1 - Math.cos(bendAngle));
  const finRise = (2.43 - bendRise) / Math.cos(cant);
  for (let i = 1; i <= 20; i++) {
    const u = i / 20;
    const sweep = finRise * Math.tan(27 * DEG) * (0.85 * u + 0.15 * u * u);
    points.push([
      bend[0] - sweep,
      bend[1] + finRise * Math.cos(cant) * u,
      bend[2] + side * finRise * Math.sin(cant) * u
    ]);
    twists.push(lerp(-0.35 * DEG, -0.15 * DEG, smoothstep(0, 1, u)));
  }
  return { points, twists, frames: buildA321neoSharkletFrames(points, side, baseFrame, twists) };
}

const right = sampleSide(1);
const left = sampleSide(-1);
assert.equal(right.frames.length, 35, 'right Sharklet must have one frame per section');
assert.equal(left.frames.length, 35, 'left Sharklet must have one frame per section');

const dot = (a, b) => a.reduce((sum, value, i) => sum + value * b[i], 0);
const norm = (a) => Math.hypot(...a);
for (const sample of [right, left]) {
  for (const [i, frame] of sample.frames.entries()) {
    for (const axis of [frame.cd, frame.up, frame.span]) {
      assert.ok(Math.abs(norm(axis) - 1) < 1e-9, `station ${i} axis must be unit length`);
    }
    assert.ok(Math.abs(dot(frame.cd, frame.up)) < 1e-9, `station ${i} chord/thickness must be orthogonal`);
    assert.ok(Math.abs(dot(frame.cd, frame.span)) < 1e-9, `station ${i} chord/span must be orthogonal`);
    assert.ok(Math.abs(dot(frame.up, frame.span)) < 1e-9, `station ${i} thickness/span must be orthogonal`);
    assert.ok(frame.cd[0] < -0.995, `station ${i} chord must remain aligned with aircraft longitudinal axis`);
  }
}

// Both sides must be exact mirrors through the aircraft center plane.
for (let i = 0; i < right.frames.length; i++) {
  for (const axis of ['cd', 'up', 'span']) {
    const r = right.frames[i][axis], l = left.frames[i][axis];
    assert.ok(Math.abs(r[0] - l[0]) < 1e-9, `${axis} x must mirror at station ${i}`);
    assert.ok(Math.abs(r[1] - l[1]) < 1e-9, `${axis} y must mirror at station ${i}`);
    assert.ok(Math.abs(r[2] + l[2]) < 1e-9, `${axis} z must mirror at station ${i}`);
  }
}

// Guard the scope: only A21N Sharklet receives the custom frame path, and no
// lower winglet is generated.
const model = readFileSync(new URL('../src/aircraft/model.js', import.meta.url), 'utf8');
const loader = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
assert.ok(model.includes('./geom.js?v=a321neo-sharklet-orthogonal-01'), 'changed geometry helpers must use a fresh module URL');
assert.ok(model.includes('./sharkletFrames.js?v=a321neo-sharklet-orthogonal-01'), 'Sharklet frame helper must have a versioned module URL');
assert.ok(loader.includes('a321neo-sharklet-orthogonal-01'), 'runtime loader must rewrite the generated model import to the fresh URL');
assert.ok(index.includes('src/main.js?v=a321neo-sharklet-orthogonal-01'), 'HTML must request the updated runtime loader');
assert.match(model, /t\.icao === 'A21N' && type === 'sharklet'/);
assert.match(model, /return a321neoSharkletStations\(tip, side\)/);
assert.match(model, /function wingtipLowerStations\(\)\s*\{[^}]*return \[\]/s);

console.log('A321neo Sharklet frame tests passed: orthogonality, chord alignment, mirroring, and scope.');
