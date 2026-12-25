import { AIRLINES, TYPES, fleetForAirline, aircraftIdFor, liveriesFor } from '../src/aircraft/types.js';
import { AIRPORTS, CITIES, WORLD } from '../src/world/geography.js';
import { buildLayout } from '../src/world/airportLayout.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { QUALITY, detectTier } from '../src/core/quality.js';

assert.equal(QUALITY.length, 4, 'all four graphics presets should be present');
assert.equal(QUALITY[0].name, 'Performance');
assert.equal(QUALITY[0].pr, 0.55);
assert.equal(QUALITY[0].prMin, 0.35);
assert.equal(QUALITY[0].shadows, false);
assert.equal(QUALITY[0].aiMaxFlights?.[0], 0);

function withDevice(gpu, userAgent = 'Windows', deviceMemory = 16, hardwareConcurrency = 8) {
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { userAgent, deviceMemory, hardwareConcurrency }
  });
  return detectTier(gpu);
}

assert.equal(withDevice('Intel UHD Graphics'), 0);
assert.equal(withDevice('SwiftShader'), 0);
assert.equal(withDevice('unknown GPU', 'CrOS x86_64'), 0);
assert.equal(withDevice('unknown GPU', 'Windows', 4, 4), 0);
assert.equal(withDevice('NVIDIA GeForce GTX 1650'), 2);
assert.equal(withDevice('NVIDIA GeForce RTX 4070'), 3);

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
assert.match(html, /<select id="mTraffic"><option value="0" selected>Off/);
assert.match(html, /<select id="mGfx">[\s\S]*?<option value="0" selected>Performance/);
assert.doesNotMatch(html, /globe/i, 'globe picker should not return to the menu');
assert.doesNotMatch(main, /GlobeMap|globe/i, 'main runtime should not load the globe picker');

console.log('Pre-globe laptop performance baseline checks passed.');
assert.equal(AIRLINES.length, 50, 'keep the existing two-continent airline set');
assert.equal(new Set(AIRLINES.map((a) => a.id)).size, AIRLINES.length, 'airline IDs must be unique');
assert.equal(AIRPORTS.length, 40, 'preserve the original 40-airport Aerisia/Solaria network');
assert.equal(CITIES.length, 34, 'preserve the original 34 Aerisia/Solaria city footprints');
assert.ok(WORLD.x1 < 500000, 'keep the existing Aerisia/Solaria world bounds');
for (const id of ['A318','A19N','A321','A338','A345','A35U','B778','B735','BCS1','E75E','E90E','E95E','AT46','CRJ5','A30F','A31F','A21F','A332F','B738F','B752F','B744F','B762F','M11F','AT76F']) {
  assert.ok(TYPES[id], 'missing aircraft variant ' + id);
}
for (const airline of AIRLINES) {
  const fleet = fleetForAirline(airline.id);
  assert.ok(fleet.length > 0, airline.id + ' must have a non-empty fleet');
  for (const id of fleet) assert.ok(TYPES[id], airline.id + ' references unknown aircraft ' + id);
}
assert.ok(fleetForAirline('AER').includes('A343'));
assert.ok(fleetForAirline('AFR').every((id) => TYPES[id].cargo));
assert.ok(liveriesFor(TYPES.A332F).every((a) => a.cargo));
assert.ok(liveriesFor(TYPES.A21N).every((a) => !a.cargo && !a.private));
assert.equal(aircraftIdFor(TYPES.B752F), 'B752F');
for (const airport of AIRPORTS) {
  const layout = buildLayout(airport);
  assert.ok(layout.validation.connected, airport.id + ' taxi graph connected');
  assert.ok(layout.validation.standClearanceOK, airport.id + ' gate stand clearance');
  assert.ok(layout.validation.taxiwaySeparationOK, airport.id + ' taxiway separation');
}
const airportsSource = readFileSync(new URL('../src/world/airports.js', import.meta.url), 'utf8');
const citiesSource = readFileSync(new URL('../src/world/cities.js', import.meta.url), 'utf8');
const modelSource = readFileSync(new URL('../src/aircraft/model.js', import.meta.url), 'utf8');
const visualSource = readFileSync(new URL('../src/sim/visualSync.js', import.meta.url), 'utf8');
const trafficSource = readFileSync(new URL('../src/ai/traffic.js', import.meta.url), 'utf8');
const geographySource = readFileSync(new URL('../src/world/geography.js', import.meta.url), 'utf8');
assert.match(airportsSource, /async build\\(ap\\)/);
assert.match(citiesSource, /city-school/);
assert.match(citiesSource, /city-hospital/);
assert.match(citiesSource, /cityStreamInterval/);
assert.match(modelSource, /wing-cloud-flythrough/);
assert.match(visualSource, /cloudFlowSpeed/);
assert.match(trafficSource, /eligibleAirlinesFor/);
assert.doesNotMatch(geographySource, /export const CONTINENTS|EARTH_RADIUS/);
console.log('Selective airline, airport, city and aircraft-effect checks passed.');
