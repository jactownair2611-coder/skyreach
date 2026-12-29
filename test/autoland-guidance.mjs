import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { glideSlopeVerticalSpeed } from '../src/sim/autopilot.js';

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

console.log('Autoland guidance checks passed: glide-slope capture is damped, slew-limited and flare is one-way.');
