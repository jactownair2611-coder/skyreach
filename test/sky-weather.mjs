import assert from 'node:assert/strict';
import { lunarPhase, sunPosition } from '../src/world/sky.js';
import { WX_TYPES } from '../src/world/weather.js';

const cycle = 29.530588;
const quarterDay = cycle * 0.25;
const halfDay = cycle * 0.5;
const threeQuarterDay = cycle * 0.75;
assert.ok(Math.abs(lunarPhase(0)) < 1e-10, 'day zero should be the new-moon reference');
assert.ok(Math.abs(lunarPhase(quarterDay) - 0.25) < 1e-10, 'first quarter should be one-quarter through the cycle');
assert.ok(Math.abs(lunarPhase(halfDay) - 0.5) < 1e-10, 'full moon should be halfway through the cycle');
assert.ok(Math.abs(lunarPhase(threeQuarterDay) - 0.75) < 1e-10, 'last quarter should be three-quarters through the cycle');
for (const day of [-40, 0, 1, 80, 172, 365, 420]) {
  const phase = lunarPhase(day);
  assert.ok(Number.isFinite(phase) && phase >= 0 && phase < 1, 'lunar phase must wrap for day ' + day);
}

const midnight = sunPosition(0, 172).alt;
const sunrise = sunPosition(6, 172).alt;
const noon = sunPosition(12, 172).alt;
const sunset = sunPosition(18, 172).alt;
assert.ok(noon > sunrise && noon > sunset, 'solar altitude should peak around local noon');
assert.ok(midnight < noon, 'solar altitude should be lower at midnight than at noon');

assert.ok(WX_TYPES.CLEAR.vis > WX_TYPES.FOG.vis, 'fog must have lower visibility than clear weather');
assert.ok(WX_TYPES.STORM.precip > WX_TYPES.RAIN.precip, 'storm precipitation must exceed rain');
assert.ok(WX_TYPES.STORM.turb > WX_TYPES.OVERCAST.turb, 'storm turbulence must exceed overcast');

console.log('Sky and weather cycle tests passed: lunar phase wraps correctly, solar altitude varies through the day, and weather severity remains ordered.');
