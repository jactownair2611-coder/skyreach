import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AIRPORTS, AIRPORT_SPECS, CITIES } from '../src/world/geography.js';
import { TYPES, AIRLINES, fleetForAirline } from '../src/aircraft/types.js';
import { moisture, aridity, speciesAt } from '../src/world/biomes.js';

const cityNames = ['Coralhaven', 'Palmereef', 'Beachport', 'Azure Range', 'Saba Point'];
for (const name of cityNames) {
  assert.ok(CITIES.some((city) => city.name === name && city.fellia), `Fellia coastal city ${name} exists`);
}
const spec = (id) => AIRPORT_SPECS.find((airport) => airport.id === id);
const airport = (id) => AIRPORTS.find((entry) => entry.id === id);
const felliaInternational = ['FLCH', 'FLSU', 'FLBP', 'FLAZ'].map(airport);
assert.equal(felliaInternational.length, 4);
assert.deepEqual(felliaInternational.map((a) => a.runways.length), [3, 2, 1, 4],
  'the four international airports have distinct runway layouts');
assert.equal(airport('FLCH').runways.length, 3, 'Coralhaven has triple parallel runways');
assert.equal(airport('FLSU').runways.length, 2, 'Palmereef has intersecting runways');
assert.equal(airport('FLBP').runways.length, 1, 'Beachport is a single-runway coastal field');
assert.equal(airport('FLAZ').runways.length, 4, 'Azure Range has four intersecting runways');
assert.equal(spec('FLBP').approachFeature, 'beach');
assert.equal(spec('FLBP').approachEnd, 1);
assert.ok(spec('FLBP').len < spec('FLCH').len, 'Beachport is smaller than the primary hub');
assert.equal(spec('FLSB').len, 620, 'Saba-style strip remains short');
assert.equal(spec('FLSB').city, 'Saba Point');
assert.equal(spec('FLSB').approachFeature, 'cliff');
assert.equal(spec('FLSB').approachEnd, 1);
assert.deepEqual(spec('FLSB').allowedAircraftIds, ['DHC6']);
assert.deepEqual(spec('FLSB').allowedAircraftCategories, ['ga']);
assert.equal(TYPES.DHC6.cat, 'turboprop');
assert.equal(TYPES.C172.cat, 'ga');
const trafficSource = readFileSync(new URL('../src/ai/traffic.js', import.meta.url), 'utf8');
assert.ok(trafficSource.includes('const idAllowed = ap.allowedAircraftIds?.includes(typeId) || false;')
  && trafficSource.includes('const categoryAllowed = ap.allowedAircraftCategories?.includes(t.cat) || false;')
  && trafficSource.includes('if (!idAllowed && !categoryAllowed) return false;'),
  'Saba strip accepts the Twin Otter or GA aircraft rather than requiring both restrictions at once');
assert.match(trafficSource, /BEACH-FAF/, 'Beachport has a dedicated coastal final approach');

const sarlo = spec('SARL');
assert.equal(sarlo.maxAircraftSpan, 51.92);
assert.equal(sarlo.maxAircraftLength, 61.37);
assert.equal(sarlo.standSpacing, undefined, 'Sarlo uses the original regional stand layout');
assert.equal(TYPES.B764.span, 51.92);
assert.equal(TYPES.B764.L, 61.37);
assert.ok(airport('SARL').gates.some((gate) => gate.maxSpan >= TYPES.B764.span + 4), 'Sarlo has a gate with proper 767-400ER clearance');
assert.equal(airport('SARL').gates.filter((gate) => gate.maxSpan >= TYPES.B764.span + 4).length, 1, 'only one original regional gate is upgraded for 767-400ER clearance');
assert.ok(TYPES.B77W.span > sarlo.maxAircraftSpan, '777-300ER is too large for Sarlo');
assert.ok(TYPES.A333.span > sarlo.maxAircraftSpan, 'A330-300 is too large for Sarlo');

const quickExitAirports = ['SPMI', 'SHBY', 'SNGT', 'SOLM', 'FLCH'];
for (const id of quickExitAirports) {
  assert.ok(airport(id).runways.some((rw) => rw.rapidExitNodes.length > 0), `${id} retains major-hub rapid exits`);
}
for (const id of ['SCDF', 'SLKS', 'SBWT', 'FLSU', 'FLAZ', 'FLBP', 'FLDN', 'FLWS', 'FLSB']) {
  assert.ok(airport(id).runways.every((rw) => rw.rapidExitNodes.length === 0), `${id} has no rapid exits`);
  assert.ok(airport(id).runways.every((rw) => rw.exitNodes.some((exit) => !exit.rapid)), `${id} retains conventional turnoffs`);
}

for (const id of ['FCA', 'OAS']) {
  assert.ok(AIRLINES.some((airline) => airline.id === id), `new Fellia airline ${id} is registered`);
  assert.ok(fleetForAirline(id).length >= 5, `${id} has a populated fleet`);
}
assert.ok(fleetForAirline('FCA').includes('E195E2'));
assert.ok(fleetForAirline('OAS').includes('DHC6'));
assert.ok(trafficSource.includes("FCA:['FLBP','FLCH','FLAZ']"));
assert.ok(trafficSource.includes("OAS:['FLSU','FLDN','FLWS','FLSB']"));
for (const id of ['RJ70', 'RJ85', 'RJ100']) {
  assert.equal(TYPES[id].wingtip, 'none', `${id} has no winglet`);
}
const cockpit = readFileSync(new URL('../src/cockpit/cockpit.js', import.meta.url), 'utf8');
assert.ok(cockpit.includes('const top = gs - 0.035'), 'the original glareshield/dashboard position is restored');
assert.ok(!cockpit.includes('const top = gs - 0.10'), 'the temporary lowered dashboard geometry is absent');

const centre = speciesAt(650000, 0, 40, 1000);
const coast = speciesAt(650000, 90000, 40, 1000);
assert.ok(centre.tropical < coast.tropical, 'Fellia interior is less tropical than its coast');
assert.ok(aridity(650000, 0) > aridity(650000, 90000), 'Fellia interior is more arid than its coast');
assert.ok(moisture(650000, 90000) > moisture(650000, 0), 'Fellia coast is wetter than its desert basin');
console.log('Fellia continent, airport, airline, aircraft-limit and climate checks passed.');
