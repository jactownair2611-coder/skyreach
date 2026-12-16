import assert from 'node:assert/strict';
import * as THREE from '../src/vendor/three.module.min.js';
import { TYPES } from '../src/aircraft/types.js';
import {
  applyReferenceGeometry,
  A321NEO_SHARKLET,
  a321NeoMainWingChordAt,
} from '../src/aircraft/referenceGeometry.js';
import { loftBand } from '../src/aircraft/geom.js';
import {
  wingtipStations,
  wingtipLowerStations,
  a321NeoSharkletPath,
  a321NeoSharkletStations,
} from '../src/aircraft/wingtipGeometry.js';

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

// A321neo has a dedicated airfoil-lofted Sharklet with exact dimensional checks.
const a321neo = applyReferenceGeometry(TYPES.A21N);
assert.equal(a321neo.span, 35.8);
assert.equal(a321neo.rootChord, 6.3);
assert.equal(a321neo.tipChord, 1.45);
assert.equal(A321NEO_SHARKLET.mainWingTipSpan, 16.8);
assert.equal(A321NEO_SHARKLET.halfSpanAtWingletRoot, 17.9);
assert.equal(A321NEO_SHARKLET.transitionStations, 6);
assert.ok(Math.abs(A321NEO_SHARKLET.mainWingTipSpan + A321NEO_SHARKLET.rootTransitionSpan
  - A321NEO_SHARKLET.halfSpanAtWingletRoot) < 1e-10,
  'main wing and curved transition must meet the 17.9 m half-span datum');
assert.ok(Math.abs(a321NeoMainWingChordAt(0) - 6.3) < 1e-10);
assert.ok(Math.abs(a321NeoMainWingChordAt(1) - 1.45) < 1e-10);
assert.ok(Math.abs(a321NeoMainWingChordAt(0.5) - 3.875) < 1e-10,
  'A321neo main-wing chord must taper linearly');

const path = a321NeoSharkletPath();
const alpha = 5.1 * Math.PI / 180;
const rootFirst = { z: 3 * path.p1.z, y: 3 * path.p1.y };
const rootSecond = {
  z: 6 * (path.p0.z - 2 * path.p1.z + path.p2.z),
  y: 6 * (path.p0.y - 2 * path.p1.y + path.p2.y),
};
const rootCross = Math.abs(rootFirst.z * rootSecond.y - rootFirst.y * rootSecond.z);
const rootSpeed = Math.hypot(rootFirst.z, rootFirst.y);
const rootRadius = Math.pow(rootSpeed, 3) / rootCross;
assert.ok(Math.abs(rootRadius - 0.85) < 1e-8,
  'A321neo Sharklet root transition must have 0.85 m initial curvature radius');
assert.ok(Math.abs(Math.atan2(rootFirst.y, rootFirst.z) - alpha) < 1e-10,
  'A321neo transition must leave the wing at 5.1 degrees');
const endTangent = { z: path.p3.z - path.p2.z, y: path.p3.y - path.p2.y };
assert.ok(Math.abs(Math.atan2(endTangent.y, endTangent.z) - 75 * Math.PI / 180) < 1e-10,
  'A321neo transition must arrive at 75 degrees');
// The new curve must stay low and outboard through its lower half, rather
// than becoming an almost-vertical fin halfway through the transition.
const midPath = (() => {
  const u = 0.5, v = 1 - u;
  return {
    y: v ** 3 * path.p0.y + 3 * v ** 2 * u * path.p1.y + 3 * v * u ** 2 * path.p2.y + u ** 3 * path.p3.y,
    z: v ** 3 * path.p0.z + 3 * v ** 2 * u * path.p1.z + 3 * v * u ** 2 * path.p2.z + u ** 3 * path.p3.z,
  };
})();
assert.ok(midPath.y > 0.30 && midPath.y < 0.38, 'A321neo root blend must remain gradual through mid-transition');
assert.ok(midPath.z > 0.35 && midPath.z < 0.40, 'A321neo root blend must retain the lower outboard sweep');

const a321Tip = {
  le: new THREE.Vector3(-18, 1.5, 16.8),
  chord: 1.45,
  tc: 0.08,
  roll: 5.1 * Math.PI / 180,
  twist: 0,
  v: 1,
};
const a321Right = a321NeoSharkletStations(a321neo, a321Tip, 1);
const a321Left = a321NeoSharkletStations(a321neo, { ...a321Tip, le: new THREE.Vector3(-18, 1.5, -16.8), roll: -a321Tip.roll }, -1);
const a321Dispatched = wingtipStations({ ...a321neo, wingtip: 'sharklet' }, a321Tip, 1);
assert.equal(a321Dispatched.length, 36, 'A321neo Sharklet must use a smoothly sampled loft');
assert.equal(a321Right.length, 36, 'A321neo must subdivide its six design intervals into 36 airfoil rings');
assert.equal(a321Left.length, 36, 'A321neo left Sharklet must use the same 36 rings');
assert.equal(a321Right.filter((_, i) => (i + 1) % 6 === 0).length, 6,
  'the six specified design stations must remain exact loft anchors');
for (let i = 0; i < a321Right.length; i++) {
  const right = a321Right[i], left = a321Left[i];
  assert.equal(right.tc, 0.08, 'all A321neo Sharklet sections must be 8% thick');
  assert.ok(right.chord < (i === 0 ? 1.45 : a321Right[i - 1].chord),
    'A321neo Sharklet chord must taper monotonically');
  assert.ok(right.v > (i === 0 ? 1 : a321Right[i - 1].v),
    'A321neo Sharklet texture span must continue smoothly beyond the wingtip');
  if (i === 17) assert.ok(right.chord > 1.05,
    'A321neo Sharklet must retain a broad mid-body before tapering near its upper tip');
  assert.ok(Math.abs(right.le.x - left.le.x) < 1e-8, 'A321neo Sharklets must mirror in x');
  assert.ok(Math.abs(right.le.y - left.le.y) < 1e-8, 'A321neo Sharklets must mirror in y');
  assert.ok(Math.abs(right.le.z + left.le.z) < 1e-8, 'A321neo Sharklets must mirror in span');
}
const a321End = a321Right[a321Right.length - 1];
assert.ok(Math.abs(a321End.le.z - 17.9) < 1e-8, 'A321neo Sharklet root-to-tip span must reach 17.9 m');
assert.ok(Math.abs(a321End.le.y - (a321Tip.le.y + 2.4)) < 1e-8,
  'A321neo Sharklet vertical rise must be exactly 2.40 m');
assert.ok(Math.abs(a321End.chord - 0.28) < 1e-8, 'A321neo Sharklet tip chord must be 0.28 m');
assert.ok(Math.abs(a321End.roll - 75 * Math.PI / 180) < 1e-8,
  'A321neo Sharklet top cant must be 75 degrees');
assert.ok(Math.abs((a321Tip.le.x - a321End.le.x) / 2.4 - Math.tan(38 * Math.PI / 180)) < 1e-8,
  'A321neo Sharklet aft sweep must be 38 degrees from vertical');

const a321Loft = loftBand([a321Tip, ...a321Right], 0, 1, {
  N: 48, capStart: false, profile: 'supercritical', m: (station) => station.camber ?? 0.022,
});
assert.ok(a321Loft.attributes.position.count > 0, 'A321neo Sharklet loft must create a full surface');
for (const value of a321Loft.attributes.position.array) assert.ok(Number.isFinite(value));
a321Loft.dispose();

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
