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

  const rootBlend = 0.42, finRise = 1.48, crownRadius = 0.32;
  const crownAngle = 112 * DEG;
  const points = [[0, 0, 0]];
  const twists = [rootTwist];

  for (let i = 1; i <= 16; i++) {
    const u = i / 16, a = Math.PI * 0.5 * u;
    points.push([ -0.07 * smoothstep(0, 1, u),
      rootBlend * (1 - Math.cos(a)), side * rootBlend * Math.sin(a) ]);
    twists.push(lerp(rootTwist, -0.12 * DEG, smoothstep(0, 1, u)));
  }

  const finRoot = points[points.length - 1];
  for (let i = 1; i <= 24; i++) {
    const u = i / 24, q = smoothstep(0, 1, u);
    points.push([
      finRoot[0] - 0.92 * (0.72 * u + 0.28 * q),
      finRoot[1] + 1.48 * u,
      finRoot[2] + side * 0.24 * q
    ]);
    twists.push(lerp(-0.12 * DEG, -0.08 * DEG, q));
  }

  const crownRoot = points[points.length - 1];
  for (let i = 1; i <= 16; i++) {
    const u = i / 16, a = crownAngle * u, q = smoothstep(0, 1, u);
    points.push([
      crownRoot[0] - 0.18 * q,
      crownRoot[1] + crownRadius * Math.sin(a),
      crownRoot[2] + side * crownRadius * (1 - Math.cos(a))
    ]);
    twists.push(lerp(-0.08 * DEG, -0.04 * DEG, q));
  }
  return { points, twists, frames: buildA321neoSharkletFrames(points, side, baseFrame, twists) };
}

const right = sampleSide(1);
const left = sampleSide(-1);
assert.equal(right.frames.length, 57, 'right Sharklet must have one frame per section');
assert.equal(left.frames.length, 57, 'left Sharklet must have one frame per section');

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
assert.ok(model.includes('./geom.js?v=a321neo-sharklet-rebuild-03'), 'changed geometry helpers must use a fresh module URL');
assert.ok(model.includes('./sharkletFrames.js?v=a321neo-sharklet-rebuild-03'), 'Sharklet frame helper must have a versioned module URL');
assert.ok(loader.includes('a321neo-sharklet-rebuild-03'), 'runtime loader must rewrite the generated model import to the fresh URL');
assert.ok(index.includes('src/main.js?v=a321neo-sharklet-rebuild-03'), 'HTML must request the updated runtime loader');
assert.match(model, /t\.icao === 'A21N' && type === 'sharklet'/);
assert.match(model, /return a321neoSharkletStations\(tip, side\)/);
assert.match(model, /function wingtipLowerStations\(\)\s*\{[^}]*return \[\]/s);

console.log('A321neo Sharklet frame tests passed: orthogonality, chord alignment, mirroring, and scope.');
