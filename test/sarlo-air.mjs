import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AIRLINES, TYPES, fleetForAirline, eligibleAirlinesFor } from '../src/aircraft/types.js';

const sarlo = AIRLINES.find((airline) => airline.id === 'SRL');
assert.ok(sarlo, 'Sarlo Air is registered');
assert.equal(sarlo.name, 'Sarlo Air');
assert.equal(sarlo.call, 'SARLO');
assert.equal(sarlo.style, 'swoosh');
assert.equal(sarlo.tail, '#351078');
assert.equal(sarlo.tail2, '#8b35df');

const expectedFleet = ['DH8D', 'B737', 'B738', 'E195E2'];
assert.deepEqual(fleetForAirline('SRL'), expectedFleet);
for (const typeId of expectedFleet) {
  assert.ok(TYPES[typeId], `aircraft type ${typeId} exists`);
  assert.ok(eligibleAirlinesFor(TYPES[typeId]).some((airline) => airline.id === 'SRL'),
    `Sarlo Air is eligible to operate ${typeId}`);
}

const traffic = readFileSync(new URL('../src/ai/traffic.js', import.meta.url), 'utf8');
assert.match(traffic, /SRL:\s*\['SARL'\]/, 'Sarlo International is Sarlo Air’s home hub');
console.log('Sarlo Air registration, fleet and home-hub checks passed.');
