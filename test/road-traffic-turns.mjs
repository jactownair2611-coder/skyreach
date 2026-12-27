import assert from 'node:assert/strict';
import {
  buildRoadTurnConnector,
  cityTrafficDemand,
} from '../src/world/roadTraffic.js';

function road(points, width = 12, speed = 14) {
  const pts = new Float32Array(points);
  const cum = new Float32Array(points.length / 3);
  let length = 0;
  for (let i = 1; i < cum.length; i++) {
    const a = (i - 1) * 3, b = i * 3;
    length += Math.hypot(pts[b] - pts[a], pts[b + 2] - pts[a + 2]);
    cum[i] = length;
  }
  return { pts, cum, len: length, w: width, speed, cityId: 'TEST' };
}

const eastbound = road([-100, 3, 0, 0, 3, 0]);
const northbound = road([0, 3, 0, 0, 3, 100]);
const turn = buildRoadTurnConnector(eastbound, 1, northbound, 0, 0.25, 12);
assert.ok(turn, 'a perpendicular road junction creates a turn connector');
assert.equal(turn.isConnector, true);
assert.equal(turn.w, 0, 'connector points already include the lane offset');
assert.ok(turn.pts.length >= 27, 'connector is sampled into a smooth polyline');
assert.ok(turn.len > 5 && turn.len < 100, 'connector has a finite road-scale length');
assert.ok(turn.cum.every((v, i, a) => i === 0 || v > a[i - 1]), 'connector distance table is strictly increasing');

// The incoming and outgoing tangents must align with their roads.
const firstX = turn.pts[3] - turn.pts[0];
const firstZ = turn.pts[5] - turn.pts[2];
const last = turn.pts.length - 3;
const lastX = turn.pts[last] - turn.pts[last - 3];
const lastZ = turn.pts[last + 2] - turn.pts[last - 1];
const dot = (ax, az, bx, bz) => (ax * bx + az * bz) / (Math.hypot(ax, az) * Math.hypot(bx, bz));
assert.ok(dot(firstX, firstZ, 1, 0) > 0.8, 'turn enters along the incoming road tangent');
assert.ok(dot(lastX, lastZ, 0, 1) > 0.8, 'turn exits along the outgoing road tangent');

// Increased near-road density should produce more active traffic than the old cap.
assert.ok(
  cityTrafficDemand(24000, 650, 56) > cityTrafficDemand(24000, 420, 72),
  'new traffic cap and spacing create a denser road network'
);
console.log('Road traffic turn-connector and density checks passed.');
