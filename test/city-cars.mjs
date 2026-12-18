import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CityCars } from '../src/world/cities.js';

const group = new THREE.Group();
const emptyRoadTraffic = new CityCars(group, []);
emptyRoadTraffic.cars.push({ p: { stale: true } });
emptyRoadTraffic.mesh.count = 1;
emptyRoadTraffic.lights.geometry.setDrawRange(0, 2);
assert.equal(emptyRoadTraffic.spawn({}), false,
  'spawn should safely decline when there are no nearby roads');
emptyRoadTraffic.update({ x: 0, y: 100, z: 0 }, 0.1, 0);
assert.equal(emptyRoadTraffic.cars.length, 0,
  'stale traffic should be cleared after camera moves to a roadless area');
assert.equal(emptyRoadTraffic.mesh.count, 0);
assert.equal(emptyRoadTraffic.lights.geometry.drawRange.count, 0);

const roadGroup = new THREE.Group();
const roadPath = { pts: new Float32Array([0, 0, 0, 500, 0, 0, 500, 0, 500]), w: 16 };
const roadTraffic = new CityCars(roadGroup, [roadPath]);
roadTraffic.update({ x: 100, y: 100, z: 100 }, 0.1, 0);
assert.ok(roadTraffic.near.length > 0, 'nearby roads should be found');
assert.ok(roadTraffic.cars.length > 0, 'valid nearby paths should still spawn traffic');
assert.ok(roadTraffic.cars.every((car) => Number.isFinite(car.s) && car.p === roadPath));

console.log('City traffic tests passed: empty roads are safe and valid road paths still spawn traffic.');
