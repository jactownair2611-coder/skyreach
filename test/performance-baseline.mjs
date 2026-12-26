import { AIRLINES, TYPES, fleetForAirline, aircraftIdFor, liveriesFor } from '../src/aircraft/types.js';
import { AIRPORTS, CITIES, WORLD } from '../src/world/geography.js';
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
assert.ok(html.includes('<option value="1" selected>Light</option>'), 'default airport traffic is light');
assert.match(html, /<select id="mGfx">[\s\S]*?<option value="0" selected>Performance/);
assert.ok(html.includes('<option value="60" selected>60x</option>'), 'day/night cycle starts at an accelerated but controllable rate');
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

// ATR 42-600 must not retain the longer ATR 72's fuselage and undercarriage stations.
const atr42 = TYPES.AT46;
assert.equal(atr42.L, 22.67);
assert.equal(atr42.span, 24.57);
assert.equal(atr42.height, 7.59);
assert.equal(atr42.D, 2.865);
assert.equal(atr42.wingArea, 54.5);
assert.equal(atr42.gear.wb, 8.78);
assert.equal(atr42.gear.track, 4.10);
assert.equal(atr42.engines.propD, 3.93);
assert.equal(atr42.engines.pos[0], 0.33);
assert.equal(atr42.windows.s1, 17.1);
assert.equal(atr42.doors.find((door) => door.name === 'R1')?.s, 18.1);
assert.equal(atr42.doors.find((door) => door.name === 'L1'), undefined);
assert.notEqual(atr42.gear.wb, TYPES.AT76.gear.wb);

for (const airport of AIRPORTS) {
  assert.ok(airport.validation?.connected, airport.id + ' taxi graph connected');
  assert.ok(airport.validation?.standClearanceOK, airport.id + ' gate stand clearance');
  assert.ok(airport.validation?.taxiwaySeparationOK, airport.id + ' taxiway separation');
}
const airportsSource = readFileSync(new URL('../src/world/airports.js', import.meta.url), 'utf8');
const citiesSource = readFileSync(new URL('../src/world/cities.js', import.meta.url), 'utf8');
const modelSource = readFileSync(new URL('../src/aircraft/model.js', import.meta.url), 'utf8');
const visualSource = readFileSync(new URL('../src/sim/visualSync.js', import.meta.url), 'utf8');
const trafficSource = readFileSync(new URL('../src/ai/traffic.js', import.meta.url), 'utf8');
const weatherSource = readFileSync(new URL('../src/world/weather.js', import.meta.url), 'utf8');
const skySource = readFileSync(new URL('../src/world/sky.js', import.meta.url), 'utf8');
const geographySource = readFileSync(new URL('../src/world/geography.js', import.meta.url), 'utf8');
assert.ok(airportsSource.includes('async build(ap)'));
assert.match(citiesSource, /city-school/);
assert.match(citiesSource, /city-hospital/);
assert.match(citiesSource, /cityStreamInterval/);
assert.match(modelSource, /wing-cloud-flythrough/);
assert.match(visualSource, /cloudFlowSpeed/);
assert.match(trafficSource, /eligibleAirlinesFor/);
assert.ok(trafficSource.includes('export function eligibleAirlinesFor'));
assert.ok(trafficSource.includes('airline.fleet?.includes(typeId)'));
assert.ok(trafficSource.includes('this.primeInitialTaxi(f)'));
assert.ok(trafficSource.includes("f.state = 'taxiOut'"));
assert.ok(fleetForAirline('SBR').includes('AT46'));
assert.ok(!fleetForAirline('AER').includes('AT46'));
assert.ok(new Set(AIRLINES.map((airline) => airline.fleet.join(','))).size > 12, 'airlines must have distinct fleet lists');
assert.ok(citiesSource.includes('Suburban walk-up apartments'));
assert.ok(citiesSource.includes('one to three visible storeys'));
assert.ok(citiesSource.includes('const panes = []'));
assert.ok(weatherSource.includes('cloudDrift'));
assert.ok(weatherSource.includes('this.windAt(camPos.x, cloudLevel'));
assert.ok(skySource.includes('moonLight'));
assert.ok(skySource.includes('cloudShadow'));
assert.doesNotMatch(geographySource, /export const CONTINENTS|EARTH_RADIUS/);
console.log('Selective airline, airport, city and aircraft-effect checks passed.');
