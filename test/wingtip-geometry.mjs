import assert from 'node:assert/strict';
import * as THREE from '../src/vendor/three.module.min.js';
import { TYPES } from '../src/aircraft/types.js';
import { applyReferenceGeometry } from '../src/aircraft/referenceGeometry.js';
import { loftBand } from '../src/aircraft/geom.js';
import { wingtipStations, wingtipLowerStations } from '../src/aircraft/wingtipGeometry.js';

const finiteStation = (station, id) => {
  assert.ok(station.le && Number.isFinite(station.le.x) && Number.isFinite(station.le.y) && Number.isFinite(station.le.z), id + ': invalid leading-edge station');
  assert.ok(Number.isFinite(station.chord) && station.chord > 0.05, id + ': invalid chord');
  assert.ok(Number.isFinite(station.tc) && station.tc > 0, id + ': invalid thickness');
  assert.ok(Number.isFinite(station.roll) && Number.isFinite(station.twist), id + ': invalid section orientation');
};

let checked = 0;
for (const [id, rawType] of Object.entries(TYPES)) {
  const type = applyReferenceGeometry(rawType);
  const variant = type.wingtip || 'none';
  const rightTip = {
    le: new THREE.Vector3(-12, 1.2, 20),
    chord: Math.max(0.45, type.tipChord || 1.1),
    tc: type.tc?.[1] || 0.1,
    roll: (type.dihedral || 5) * Math.PI / 180,
    twist: 0,
    v: 1,
  };
  const leftTip = { ...rightTip, le: new THREE.Vector3(-12, 1.2, -20), roll: -rightTip.roll };
  const right = wingtipStations({ ...type, wingtip: variant }, rightTip, 1);
  const left = wingtipStations({ ...type, wingtip: variant }, leftTip, -1);
  assert.equal(right.length, left.length, id + ': mirrored station count differs');
  right.forEach((station, i) => {
    finiteStation(station, id + ' right');
    finiteStation(left[i], id + ' left');
    assert.ok(station.le.y >= rightTip.le.y - 1e-5, id + ': upper tip falls below the wing');
    assert.ok(Math.abs(station.le.x - left[i].le.x) < 1e-4, id + ': mirrored x differs');
    assert.ok(Math.abs(station.le.y - left[i].le.y) < 1e-4, id + ': mirrored y differs');
    assert.ok(Math.abs(station.le.z + left[i].le.z) < 1e-4, id + ': mirrored z differs');
  });

  const lowerRight = wingtipLowerStations({ ...type, wingtip: variant }, rightTip, 1);
  const lowerLeft = wingtipLowerStations({ ...type, wingtip: variant }, leftTip, -1);
  assert.equal(lowerRight.length, lowerLeft.length, id + ': mirrored lower station count differs');
  lowerRight.forEach((station, i) => {
    finiteStation(station, id + ' lower');
    finiteStation(lowerLeft[i], id + ' lower-left');
    assert.ok(station.le.y <= rightTip.le.y + 1e-5, id + ': lower device rises above the wing');
    assert.ok(station.le.z >= rightTip.le.z - 1e-5, id + ': lower device does not extend outboard');
    assert.ok(Math.abs(station.le.x - lowerLeft[i].le.x) < 1e-4, id + ': lower mirrored x differs');
    assert.ok(Math.abs(station.le.y - lowerLeft[i].le.y) < 1e-4, id + ': lower mirrored y differs');
    assert.ok(Math.abs(station.le.z + lowerLeft[i].le.z) < 1e-4, id + ': lower mirrored z differs');
  });

  if (right.length) {
    const geometry = loftBand([rightTip, ...right], 0, 1, { N: 8, capStart: false });
    assert.ok(geometry.attributes.position.count > 0, id + ': upper winglet loft is empty');
    for (const value of geometry.attributes.position.array) assert.ok(Number.isFinite(value), id + ': upper winglet loft contains non-finite geometry');
    geometry.dispose();
  }
  if (lowerRight.length) {
    const lowerBase = {
      ...rightTip,
      le: rightTip.le.clone().add(new THREE.Vector3(-rightTip.chord * 0.12, 0, 0)),
      chord: rightTip.chord * (variant === 'a320fence' ? 0.42 : 0.62),
    };
    const geometry = loftBand([lowerBase, ...lowerRight], 0, 1, { N: 8, capStart: true });
    assert.ok(geometry.attributes.position.count > 0, id + ': lower winglet loft is empty');
    for (const value of geometry.attributes.position.array) assert.ok(Number.isFinite(value), id + ': lower winglet loft contains non-finite geometry');
    geometry.dispose();
  }
  checked++;
}

const maxTip = { le: new THREE.Vector3(0, 0, 12), chord: 1.2, tc: 0.1, roll: 0.08, twist: 0, v: 1 };
for (const [variant, expected] of [['scimitar', 22], ['maxAT', 22], ['a320fence', 18], ['a380fence', 20]]) {
  const lower = wingtipLowerStations({ id: 'test', cat: 'wide', wingtipH: 1.8, wingtip: variant, dihedral: 5 }, maxTip, 1);
  assert.equal(lower.length, expected, variant + ': expected high-resolution lower airfoil stations');
  assert.ok(lower[lower.length - 1].le.y < maxTip.le.y, variant + ': lower blade does not descend');
  assert.ok(lower[lower.length - 1].le.z > maxTip.le.z, variant + ': lower blade must also extend outward');
  assert.ok(lower[lower.length - 1].chord < lower[0].chord, variant + ': lower blade must taper');
}

const a320Tip = { le: new THREE.Vector3(0, 0, 15), chord: 1.3, tc: 0.1, roll: 0.09, twist: 0, v: 1 };
const fence = wingtipStations({ id: 'A320', cat: 'narrow', wingtip: 'a320fence', wingtipH: 1.2, dihedral: 5 }, a320Tip, 1);
const sharklet = wingtipStations({ id: 'A20N', cat: 'narrow', wingtip: 'sharklet', wingtipH: 2.43, dihedral: 5 }, a320Tip, 1);
assert.ok(sharklet[sharklet.length - 1].le.y - a320Tip.le.y > fence[fence.length - 1].le.y - a320Tip.le.y,
  'A320neo sharklet must be significantly taller than the legacy fence');
assert.ok(sharklet[sharklet.length - 1].chord < sharklet[0].chord, 'sharklet must taper to an aerodynamic tip');
const maxUpper = wingtipStations({ id: 'B38M', cat: 'narrow', wingtip: 'scimitar', wingtipH: 2.45, dihedral: 6 }, a320Tip, 1);
assert.ok(maxUpper.length > 24, 'MAX upper split-scimitar needs a curved high-resolution loft');
assert.ok(maxUpper[maxUpper.length - 1].le.x < maxUpper[0].le.x, 'winglet leading edge must sweep aft');
console.log('Family-specific airfoil wingtip checks passed.');
console.log('Wingtip geometry checks passed for ' + checked + ' aircraft types.');
