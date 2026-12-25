import assert from 'node:assert/strict';
import * as THREE from '../src/vendor/three.module.min.js';
import { TYPES } from '../src/aircraft/types.js';
import { bandSection, loftBand } from '../src/aircraft/geom.js';
import {
  REFERENCE_GEOMETRY,
  REFERENCE_GEOMETRY_COUNT,
  applyReferenceGeometry,
  referencePointToLocal,
} from '../src/aircraft/referenceGeometry.js';

assert.equal(REFERENCE_GEOMETRY_COUNT, 63, 'the supplied reference dataset must contain 63 types');

// Variant-family checks prevent freighters from inheriting an unrelated fuselage
// and wing profile simply because they share a generic engine configuration.
assert.equal(TYPES.A30F.baseId, 'A332', 'A300 freighter must inherit Airbus widebody geometry');
assert.equal(TYPES.A31F.baseId, 'A332', 'A310 freighter must inherit Airbus widebody geometry');
assert.equal(TYPES.A21F.baseId, 'A321', 'A321P2F must inherit A321ceo family geometry');
assert.equal(TYPES.B744F.baseId, 'B744', '747-400F must inherit classic 747-400 geometry');
assert.equal(TYPES.M11F.baseId, 'MD82', 'MD-11F must use McDonnell Douglas fuselage and tail geometry');
assert.equal(TYPES.M11F.engines.type, 'turbofan', 'MD-11F engines must remain turbofans');
assert.equal(TYPES.M11F.wingSurfaceFamily, 'B763F', 'MD-11F must use a widebody wing-control profile');
assert.equal(TYPES.M11F.gear.centerBogie, true, 'MD-11F must include its centerline body gear');
for (const [id, spec] of Object.entries(REFERENCE_GEOMETRY)) {
  assert.ok(TYPES[id], id + ': reference row has no simulator aircraft type');
  for (const [key, value] of Object.entries(spec)) {
    if (Array.isArray(value)) assert.ok(value.every(Number.isFinite), id + ': non-finite array value in ' + key);
    else if (typeof value === 'number') assert.ok(Number.isFinite(value), id + ': non-finite value in ' + key);
  }
  const factoryWingtip = TYPES[id].wingtip;
  const factoryWingtipHeight = TYPES[id].wingtipH;
  const visual = applyReferenceGeometry(TYPES[id]);
  assert.equal(visual.id, id);
  assert.equal(visual.wingtip, factoryWingtip, id + ': reference data must preserve the factory wingtip type');
  assert.equal(visual.wingtipH, factoryWingtipHeight, id + ': reference data must preserve the factory wingtip height');
  assert.equal(TYPES[id].wingtip, factoryWingtip, id + ': reference application must not mutate the source wingtip');
  if (Number.isFinite(spec.span)) assert.equal(visual.span, spec.span, id + ': span reference not applied');
  if (Number.isFinite(spec.L)) assert.equal(visual.L, spec.L, id + ': length reference not applied');
  assert.notEqual(visual.gear, TYPES[id].gear, id + ': visual gear clone must not mutate the source type');
  assert.notEqual(visual.engines, TYPES[id].engines, id + ': visual engine clone must not mutate the source type');
}

const converted = referencePointToLocal({ x: 12, y: 4, z: -1 }, 20);
assert.deepEqual(converted, { x: 8, y: -1, z: 4 }, 'source aft/right/up coordinates must convert into Skyreach nose/up/right');

const a20n = applyReferenceGeometry(TYPES.A20N);
assert.equal(a20n.wingtipH, TYPES.A20N.wingtipH, 'reference geometry must not change the original wingtip height');
assert.equal(a20n.referenceGeometry.cantDeg, 75);
const a320 = applyReferenceGeometry(TYPES.A320);
assert.equal(TYPES.A320.wingtip, 'a320fence', 'classic A320 must use upper/lower wingtip fences, not neo sharklets');
assert.equal(a320.wingtip, 'a320fence');
assert.equal(a320.wingtipH, 0.75);
assert.equal(a320.referenceGeometry.upperH, 0.75);
assert.equal(a320.wingtipH, TYPES.A320.wingtipH, 'reference geometry must preserve the original A320 wingtip height');
assert.equal(a320.referenceGeometry.lowerH, 0.55);
assert.equal(TYPES.A318.wingtip, 'a320fence', 'classic A318 must use classic Airbus wingtip fences');
assert.equal(TYPES.B772.wingtip, 'none', '777-200 stays on its restored clean wingtip configuration');

const max8 = applyReferenceGeometry(TYPES.B38M);
assert.equal(max8.referenceGeometry.upperH, 2.4);
assert.equal(max8.wingtipH, TYPES.B38M.wingtipH, 'reference geometry must preserve the original MAX wingtip height');
assert.equal(max8.referenceGeometry.lowerH, 1.25);
const a380 = applyReferenceGeometry(TYPES.A388);
assert.equal(a380.wingtipH, TYPES.A388.wingtipH, 'reference geometry must preserve the original A380 wingtip height');
assert.equal(a380.referenceGeometry.lowerH, 0.95);
const a343 = applyReferenceGeometry(TYPES.A343);
assert.deepEqual(a343.engines.referenceStationsM, [9.3, 18.5]);
const e145 = applyReferenceGeometry(TYPES.E145);
assert.deepEqual(e145.engines.referenceMount, { x: 22.8, z: 0.45, y: 1.85 });
assert.equal(e145.gear.wb, 17.55 - 3.1, 'main-to-nose gear wheelbase should derive from supplied stations');
assert.equal(TYPES.A20N.wingtipH, 2.43, 'applying visual specs must not mutate physics/source definitions');

const upperNaca = bandSection(0, 1, 0.12, 0.02, 30, null, 'naca');
const upperSupercritical = bandSection(0, 1, 0.12, 0.02, 30, null, 'supercritical');
assert.equal(upperNaca.length, upperSupercritical.length);
assert.ok(upperNaca.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)));
assert.ok(upperSupercritical.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)));
assert.notDeepEqual(upperNaca.map((p) => p.y), upperSupercritical.map((p) => p.y),
  'supercritical section should have a distinct upper-surface pressure-recovery shape');

const stations = [
  { le: new THREE.Vector3(0, 0, 0), chord: 4, tc: 0.14, roll: 0, twist: 0, v: 0 },
  { le: new THREE.Vector3(-1, 0.4, 3), chord: 2, tc: 0.09, roll: 0.08, twist: -0.02, v: 1 },
];
const geometry = loftBand(stations, 0, 1, { N: 24, profile: 'supercritical' });
assert.ok(geometry.attributes.position.count > 0);
for (const value of geometry.attributes.position.array) assert.ok(Number.isFinite(value));
geometry.dispose();

console.log('Reference geometry data, coordinate conversion, and supercritical airfoil tests passed.');
console.log('Reference geometry rows checked: ' + REFERENCE_GEOMETRY_COUNT + '; simulator types: ' + Object.keys(TYPES).length + '.');
