import assert from 'node:assert/strict';
import * as THREE from 'three';
import { TYPES } from '../src/aircraft/types.js';
import { wingPlanform, wingletStations } from '../src/aircraft/wingtipGeometry.js';

assert.equal(TYPES.B772.wingtip, 'none', '777-200 stays on its original clean wingtip');
assert.equal(TYPES.DH8D.wingtip, 'none');
assert.equal(TYPES.SF34.wingtip, 'none');
assert.equal(TYPES.S2000.wingtip, 'none');
assert.equal(TYPES.A388.wingtip, 'a330', 'A380 returns to the baseline profile');
assert.equal(TYPES.B738.wingtip, 'blended');
assert.equal(TYPES.B38M.wingtip, 'scimitar');
assert.equal(TYPES.A333.wingtip, 'a330');
assert.equal(TYPES.A359.wingtip, 'a350');
assert.equal(TYPES.E290.wingtip, 'raked');
assert.equal(TYPES.E175E2.wingtip, 'raked');
assert.equal(TYPES.E195E2.wingtip, 'raked');

const tip = {
  le: new THREE.Vector3(0, 0, 0),
  chord: 1.8,
  tc: 0.11,
  roll: 0.08,
  twist: 0,
};
assert.equal(wingletStations(TYPES.B738, tip, 1).length, 12,
  '737-800 uses the original 8+4 station blended winglet');
assert.equal(wingletStations(TYPES.B38M, tip, 1).length, 16,
  '737 MAX 8 keeps its approved scimitar');
assert.equal(wingletStations(TYPES.A359, tip, 1).length, 19,
  'A350 family keeps its approved winglet');
assert.equal(wingletStations(TYPES.A388, tip, 1).length, 12, 'A380 uses the baseline A330-style 8+4 stations');
assert.equal(wingletStations(TYPES.B772, tip, 1).length, 0,
  '777-200 must not gain a vertical winglet');

for (const id of ['E290', 'E175E2', 'E195E2']) {
  const stations = wingletStations(TYPES[id], tip, 1);
  assert.equal(stations.length, 6, id + ' uses a raked tip, not an upturned winglet');
  assert.ok(stations.at(-1).le.y < 0.25, id + ' raked tip remains nearly level');
}
const pf = wingPlanform(TYPES.B772, 1, 0);
assert.equal(pf.rake, 0);
assert.equal(pf.b0, TYPES.B772.span / 2);
console.log('Wingtip restore regression checks passed.');
