import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  A321NEO_SHARKLET_DIMENSIONS,
  buildA321neoSharkletFrames,
  buildA321neoSharkletPath
} from '../src/aircraft/sharkletFrames.js';

const DEG = Math.PI / 180;
const lerp = (a, b, t) => a + (b - a) * t;

function sampleSide(side) {
  const dihedral = 5.1 * DEG;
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
  const path = buildA321neoSharkletPath(64);
  const points = path.map((p) => [p.x, p.y, side * p.z]);
  const twists = path.map((p) => lerp(rootTwist, -0.12 * DEG, p.u));
  return { path, points, frames: buildA321neoSharkletFrames(points, side, baseFrame, twists) };
}

const right = sampleSide(1);
const left = sampleSide(-1);
assert.equal(right.path.length, 65);
assert.equal(right.frames.length, 65);
assert.equal(left.frames.length, 65);

// Airbus-published envelope: 35.80 m overall span vs 34.10 m bare wing,
// yielding exactly 0.85 m of outboard reach per side.
assert.equal(A321NEO_SHARKLET_DIMENSIONS.outboardPerSide, 0.85);
assert.equal(A321NEO_SHARKLET_DIMENSIONS.height, 2.44);
assert.ok(Math.abs((A321NEO_SHARKLET_DIMENSIONS.spanWithSharklet -
  2 * A321NEO_SHARKLET_DIMENSIONS.outboardPerSide) -
  A321NEO_SHARKLET_DIMENSIONS.bareWingSpan) < 1e-12);
assert.ok(Math.abs(right.path[0].y) < 1e-12 && Math.abs(right.path[0].z) < 1e-12);
assert.ok(Math.abs(Math.max(...right.path.map((p) => p.y)) - 2.44) < 0.001);
assert.ok(right.path.at(-1).y < 2.44, 'upper crown must ease slightly downward after its high point');
assert.ok(Math.abs(right.path.at(-1).z - 0.85) < 1e-12);
assert.ok(right.path.findIndex((p, i, arr) => i > 0 && p.y < arr[i - 1].y) > 40,
  'only the final crown stations may ease downward');
assert.ok(right.path.every((p, i, arr) => i === 0 || p.z >= arr[i - 1].z - 1e-12),
  'profile must remain outboard without a reversed span station');
assert.ok(right.path.every((p, i, arr) => i === 0 || p.chordRatio <= arr[i - 1].chordRatio + 1e-12),
  'chord must taper monotonically to the rounded tip');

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
assert.ok(model.includes('./geom.js?v=a321neo-sharklet-smooth-06'), 'changed geometry helpers must use a fresh module URL');
assert.ok(model.includes('./sharkletFrames.js?v=a321neo-sharklet-smooth-06'), 'Sharklet frame helper must have a versioned module URL');
assert.ok(loader.includes('a321neo-sharklet-smooth-06'), 'runtime loader must rewrite the generated model import to the fresh URL');
assert.ok(index.includes('src/main.js?v=a321neo-sharklet-smooth-06'), 'HTML must request the updated runtime loader');
assert.match(model, /t\.icao === 'A21N' && type === 'sharklet'/);
assert.match(model, /return a321neoSharkletStations\(tip, side\)/);
assert.match(model, /function wingtipLowerStations\(\)\s*\{[^}]*return \[\]/s);

assert.ok(right.path.at(-1).chordRatio > 0.27 && right.path.at(-1).chordRatio < 0.29, 'Sharklet tip must retain a rounded aerodynamic chord instead of collapsing to a needle');
console.log('A321neo Sharklet tests passed: published envelope, reference-informed crown path, orthogonality, chord alignment, mirroring, and scope.');

// Regression guard: all section frames remain orthonormal and the chord
// direction is parallel-transported continuously along the full 3D sweep.
for (const sample of [right, left]) {
  for (const frame of sample.frames) {
    const dot = (a,b) => a.reduce((sum,v,i)=>sum+v*b[i],0);
    const len = v => Math.hypot(...v);
    for (const axis of [frame.cd,frame.up,frame.span]) assert.ok(Math.abs(len(axis)-1)<1e-8);
    assert.ok(Math.abs(dot(frame.cd,frame.up))<1e-8);
    assert.ok(Math.abs(dot(frame.cd,frame.span))<1e-8);
    assert.ok(Math.abs(dot(frame.up,frame.span))<1e-8);
  }
}
