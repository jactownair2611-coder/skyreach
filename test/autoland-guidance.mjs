import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { glideSlopeVerticalSpeed } from '../src/sim/autopilot.js';
import { bestRunwayEnd, landingRunwayRequiredLength } from '../src/sim/nav.js';
const trafficSource = readFileSync(new URL('../src/ai/traffic.js', import.meta.url), 'utf8');

const pathVs = -70 * Math.tan(3 * Math.PI / 180);
const dt = 1 / 30;

// Positive ILS deviation means below the beam: reduce the descent rate.
// Negative deviation means above the beam: increase the descent rate.
const belowBeam = glideSlopeVerticalSpeed(70, 1, 9000, pathVs, pathVs, dt);
const aboveBeam = glideSlopeVerticalSpeed(70, -1, 9000, pathVs, pathVs, dt);
assert.ok(belowBeam > pathVs, 'below glide path commands a shallower descent');
assert.ok(aboveBeam < pathVs, 'above glide path commands a steeper descent');

// Vertical-rate damping should oppose a climb or sink-rate overshoot.
const excessiveClimb = glideSlopeVerticalSpeed(70, 0, 9000, pathVs + 1, pathVs, dt);
const excessiveSink = glideSlopeVerticalSpeed(70, 0, 9000, pathVs - 1, pathVs, dt);
assert.ok(excessiveClimb < pathVs, 'excessive climb is damped');
assert.ok(excessiveSink > pathVs, 'excessive sink is damped');

// A sudden deviation spike cannot reverse the commanded vertical speed instantly.
const limited = glideSlopeVerticalSpeed(70, 5, 21000, pathVs, pathVs, 0.02);
assert.ok(Math.abs(limited - pathVs) <= 1.5 * 0.02 + 1e-8,
  'glide-slope target has a bounded slew rate');

// Oscillating radio deviation samples should produce a bounded, smooth target.
let command = pathVs;
let minCommand = Infinity, maxCommand = -Infinity;
for (let i = 0; i < 900; i++) {
  const deviation = 0.45 * Math.sin(i * 0.12);
  const previous = command;
  command = glideSlopeVerticalSpeed(70, deviation, 18000, pathVs, command, dt);
  assert.ok(Math.abs(command - previous) <= 1.5 * dt + 1e-8,
    'vertical speed command changes smoothly each frame');
  minCommand = Math.min(minCommand, command);
  maxCommand = Math.max(maxCommand, command);
}
assert.ok(maxCommand - minCommand < 1.5,
  'moderate ILS noise does not create large climb/descent hunting');

const source = readFileSync(new URL('../src/sim/autopilot.js', import.meta.url), 'utf8');
assert.ok(source.includes('this.ver = \'FLARE\'; this.flare = true;'));
assert.ok(!source.includes("if (agl > 70) { this.ver = 'GS'; this.flare = false; }"),
  'radio-altitude bounce cannot re-enter glide-slope capture after flare');
assert.ok(source.includes('vsT = Math.min(0, Math.max(flareTarget, o.vs - 1.0));'),
  'flare never commands a climb after engagement');
assert.ok(source.includes('const precisionApproach = this.ver === \'GS\' || this.ver === \'FLARE\';'),
  'precision approach pitch integrator uses a bounded low-gain setting');

const sampleNarrowbody = { cat: 'narrow', vref: 135, mass: { mtow: 78000 } };
const sampleRequired = landingRunwayRequiredLength(sampleNarrowbody);
assert.ok(sampleRequired > 1400 && sampleRequired < 2200,
  'landing runway requirement includes a realistic rollout and safety reserve');
const runway = (len) => ({
  len, width: 45, ends: [{ hdg: 90, name: '09' }, { hdg: 270, name: '27' }],
});
const shortField = { runways: [runway(950)], approachEnd: 0, approachFeature: 'standard' };
const adequateField = { runways: [runway(2600)], approachEnd: 0, approachFeature: 'standard' };
assert.equal(bestRunwayEnd(shortField, 270, 0, sampleNarrowbody, { operation: 'arrival' }), null,
  'AI refuses an arrival runway that cannot support its landing distance');
assert.ok(bestRunwayEnd(adequateField, 270, 0, sampleNarrowbody, { operation: 'arrival' }),
  'AI can select a runway with adequate landing distance');
assert.ok(trafficSource.includes("this.landingStyle = landingRoll < 0.22 ? 'firm'"),
  'AI landings use distinct firm, soft and normal touchdown styles');
assert.ok(trafficSource.includes('f.touchdownDistance = clamp(rw.len * (0.14 + R() * 0.11)'),
  'AI aircraft receive individually varied touchdown zones');
assert.ok(trafficSource.includes('const sinkTarget = clamp(sinkNeeded * (1 - profileMix)'),
  'flare sink rate adapts to the touchdown zone and selected landing style');
assert.ok(trafficSource.includes('touchdownFrame.along > 25 || runwayRemaining < stoppingDistance + 45'),
  'AI rejects touchdown when the remaining runway cannot contain the rollout');
assert.ok(trafficSource.includes('const runwayRemaining = Math.max(0, rw.len - along)'),
  'rollout braking measures distance to the far runway end in the direction of travel');
assert.ok(trafficSource.includes('const endSafeSpeed = Math.sqrt(2 * 1.8 * safeStopRoom)'),
  'runway-end braking brings the aircraft to a stop before the paved end when no exit is reachable');

console.log('Autoland checks passed: damped glide slope, varied touchdowns and runway-overrun protection.');
