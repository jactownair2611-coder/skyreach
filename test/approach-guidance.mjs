import assert from 'node:assert/strict';
import { choosePatternSide, localizerInterceptHeading, turnLeadDistance } from '../src/ai/approachGuidance.js';

const signedDelta = (from, to) => ((to - from + 540) % 360) - 180;

for (const runwayHeading of [0, 90, 180, 270]) {
  const rightOfCentreline = localizerInterceptHeading(runwayHeading, 2500, 12000, 1.35, 2500);
  const leftOfCentreline = localizerInterceptHeading(runwayHeading, -2500, 12000, 1.35, 2500);
  assert.ok(signedDelta(runwayHeading, rightOfCentreline) < 0, 'right-side aircraft must turn left for runway ' + runwayHeading);
  assert.ok(signedDelta(runwayHeading, leftOfCentreline) > 0, 'left-side aircraft must turn right for runway ' + runwayHeading);
  assert.ok(Math.abs(signedDelta(runwayHeading, localizerInterceptHeading(runwayHeading, 0, 12000))) < 1e-8, 'centreline heading must remain unchanged');
}

assert.equal(choosePatternSide(0, 400, 0, 'AI-10'), -1, 'terrain preference should select the left corridor');
assert.equal(choosePatternSide(400, 0, 0, 'AI-11'), 1, 'terrain preference should select the right corridor');
assert.equal(choosePatternSide(10, 12, 2200, 'AI-10'), 1, 'an established right-side aircraft should stay on its side');
assert.equal(choosePatternSide(10, 12, -2200, 'AI-11'), -1, 'an established left-side aircraft should stay on its side');
assert.equal(choosePatternSide(10, 12, 0, 'AI-10'), -1, 'even flight sequence should choose left on a tie');
assert.equal(choosePatternSide(10, 12, 0, 'AI-11'), 1, 'odd flight sequence should choose right on a tie');

const speed = 125;
const bank = 22;
const delta = 70;
for (const name of ['FAF', 'IF', 'INTERCEPT', 'LATE-INTERCEPT']) {
  const lead = turnLeadDistance(speed, bank, delta, 9000, name);
  const cap = name === 'FAF' ? 450 : name === 'IF' ? 650 : 950;
  assert.ok(lead >= 0 && lead <= cap, name + ': turn anticipation exceeded its final-fix limit');
}
assert.ok(turnLeadDistance(speed, bank, delta, 3000, 'BASE') <= 1260, 'ordinary waypoint lead must respect the next-leg length');
assert.equal(turnLeadDistance(speed, bank, 0, 5000, 'FAF'), 0, 'straight-through waypoint must not create a turn lead');
console.log('AI approach guidance checks passed.');
