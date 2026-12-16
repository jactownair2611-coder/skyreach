import assert from 'node:assert/strict';
import * as THREE from '../src/vendor/three.module.min.js';
import { TYPES } from '../src/aircraft/types.js';
import { loftBand } from '../src/aircraft/geom.js';
import { wingtipStations, wingtipLowerStations } from '../src/aircraft/wingtipGeometry.js';

const finiteStation = (station, id) => {
  assert.ok(station.le && Number.isFinite(station.le.x) && Number.isFinite(station.le.y) && Number.isFinite(station.le.z), id + ': invalid leading-edge station');
  assert.ok(Number.isFinite(station.chord) && station.chord > 0.05, id + ': invalid chord');
  assert.ok(Number.isFinite(station.tc) && station.tc > 0, id + ': invalid thickness');
  assert.ok(Number.isFinite(station.roll) && Number.isFinite(station.twist), id + ': invalid section orientation');
};

let checked = 0;
for (const [id, type] of Object.entries(TYPES)) {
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
for (const variant of ['scimitar', 'maxAT', 'a320fence']) {
  const lower = wingtipLowerStations({ wingtip: variant }, maxTip, 1);
  assert.equal(lower.length, 5, variant + ': expected five lower-fence stations');
  assert.ok(lower[lower.length - 1].le.y < maxTip.le.y, variant + ': lower blade does not descend');
}
console.log('Wingtip geometry checks passed for ' + checked + ' aircraft types.');
