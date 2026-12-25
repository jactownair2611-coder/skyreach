import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  AIRPORTS, CITIES, CONTINENTS, WORLD, EARTH_RADIUS,
  worldPoint, worldToLatLon, greatCircleDistance, greatCircleInterpolate,
  greatCircleInitialBearing, greatCircleDestinationPoint, greatCircleWaypoints,
  navigationDistance, navigationBearing, mapEastScaleAt, wrapWorldX,
  coastDist, heightAt, tileIntersectsAirportTerrain,
} from '../src/world/geography.js';
import { sampleContinentCoastline, projectFlatPoint } from '../src/world/flatMap.js';
import { TYPES, AIRLINES, fleetForAirline, liveriesFor } from '../src/aircraft/types.js';

const mainSource = await readFile(new URL('../src/main.js', import.meta.url), 'utf8');
const indexSource = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const flatMapSource = await readFile(new URL('../src/world/flatMap.js', import.meta.url), 'utf8');
const terrainSource = await readFile(new URL('../src/world/terrain.js', import.meta.url), 'utf8');

assert.ok(mainSource.includes("import { FlatMap } from './world/flatMap.js'"),
  'the active flight menu must use the flat world-map picker');
assert.ok(mainSource.includes('renderer.render(scene, camera)'),
  'the active simulator renderer must draw the flat scene directly');
assert.doesNotMatch(mainSource, /SphericalWorld|GlobeMap|sphericalWorld|globeMap/,
  'the active simulator must not apply globe rendering or a globe picker');
assert.ok(indexSource.includes('id="mWorldMap"'), 'the menu must contain the flat world map');
assert.ok(indexSource.includes('id="mWorldMapTarget"'), 'the flat map must retain departure/destination selection');
assert.doesNotMatch(indexSource, /mGlobeMap|mGlobeTarget|GLOBAL GLOBE|globePicker/,
  'the menu must not present a globe');
assert.doesNotMatch(flatMapSource, /SphericalWorld|SphereGeometry|flatToEcef|GlobeMap/,
  'the map picker must use flat screen projection only');

assert.equal(CONTINENTS.length, 5, 'Aerisia, Solaria, Vespera, Nordheim and Aurelia must exist');
for (const continent of CONTINENTS) {
  const outline = sampleContinentCoastline(continent, 64);
  assert.equal(outline.length, 64, continent.name + ': coastline must contain a complete flat-map outline');
  for (const point of outline) {
    assert.ok(Math.abs(coastDist(point.x, point.z)) < 18000,
      continent.name + ': flat-map coastline must follow the playable terrain coast mask');
  }
}
assert.ok(CITIES.length >= 55, 'city database must include all added continental cities');
assert.ok(AIRPORTS.length >= 60, 'airport database must include the continental airport expansion');
assert.ok(Object.keys(TYPES).length >= 85, 'aircraft database must include the expanded passenger and cargo fleet');
assert.ok(AIRLINES.length >= 65, 'airline database must include the added regional and long-haul carriers');

const north = worldPoint(0, 1);
const south = worldPoint(0, -1);
assert.ok(north.z < 0 && south.z > 0, 'north must remain toward negative world Z');
assert.ok(Math.abs(worldToLatLon(north.x, north.z).lat - Math.PI / 180) < 1e-10);
const northScreen = projectFlatPoint(north.x, north.z, 1000, 480);
const southScreen = projectFlatPoint(south.x, south.z, 1000, 480);
assert.ok(northScreen.y < southScreen.y, 'north must appear above south on the flat map');
assert.ok(northScreen.x > 0 && northScreen.x < 1000 && southScreen.x > 0 && southScreen.x < 1000);
const westScreen = projectFlatPoint(WORLD.x0, 0, 1000, 480);
const eastScreen = projectFlatPoint(WORLD.x1, 0, 1000, 480);
assert.ok(westScreen.x < eastScreen.x, 'east must appear to the right of west on the flat map');

const airportIds = AIRPORTS.map((airport) => airport.id);
assert.equal(new Set(airportIds).size, airportIds.length, 'airport identifiers must be unique');
const airlineIds = AIRLINES.map((airline) => airline.id);
assert.equal(new Set(airlineIds).size, airlineIds.length, 'airline identifiers must be unique');
for (const airport of AIRPORTS) {
  assert.ok(Number.isFinite(airport.C.x) && Number.isFinite(airport.C.z), airport.id + ': airport coordinates must be finite');
  assert.ok(CITIES.some((city) => city.name === airport.city), airport.id + ': airport must reference a city');
}
for (const airline of AIRLINES) {
  assert.ok(Array.isArray(airline.fleet) && airline.fleet.length > 0, airline.id + ': airline must have a fleet');
  assert.ok(airline.fleet.length < Object.keys(TYPES).length, airline.id + ': airline must not operate every aircraft');
  for (const typeId of airline.fleet) assert.ok(TYPES[typeId], airline.id + ': unknown fleet type ' + typeId);
}
for (const [id, type] of Object.entries(TYPES)) {
  assert.equal(type.id, id, id + ': internal type ID must match its catalog key');
  if (type.baseId) assert.ok(TYPES[type.baseId], id + ': inherited geometry family must exist');
  assert.ok(AIRLINES.some((airline) => airline.fleet.includes(id)), id + ': aircraft must have at least one operator');
  const operators = liveriesFor(type);
  assert.ok(operators.length > 0, id + ': aircraft must have at least one selectable operator/livery');
  assert.ok(operators.every((airline) => airline.fleet.includes(id)), id + ': livery selector must respect assigned fleets');
  assert.equal(fleetForAirline(operators[0].id).includes(id), true);
}
const cargoTypes = Object.entries(TYPES).filter(([, type]) => type.cargo);
assert.ok(cargoTypes.length >= 12, 'cargo and passenger expansion must include a substantial freighter fleet');
for (const cargoId of ['A21F', 'A30F', 'A332F', 'B738F', 'B752F', 'B744F', 'M11F']) {
  assert.ok(TYPES[cargoId]?.cargo, cargoId + ': dedicated cargo conversion must be selectable');
}

// Flat geography still uses great-circle FMC routing for long intercontinental sectors.
const northOneDegree = worldPoint(0, 1);
const southOneDegree = worldPoint(0, -1);
assert.ok(Math.abs(navigationBearing(worldPoint(0, 0), northOneDegree)) < 1e-7);
assert.ok(Math.abs(navigationBearing(worldPoint(0, 0), southOneDegree) - 180) < 1e-7);
const quarterEarth = greatCircleDistance(worldPoint(0, 0), worldPoint(90, 0));
assert.ok(Math.abs(quarterEarth - Math.PI * EARTH_RADIUS / 2) < 1);
const dateline = greatCircleDistance(worldPoint(179, 0), worldPoint(-179, 0));
assert.ok(dateline > 220000 && dateline < 225000, 'date-line distance must take the short route');
const midpoint = greatCircleInterpolate(worldPoint(0, 0), worldPoint(90, 0), 0.5);
assert.ok(Math.abs(worldToLatLon(midpoint.x, midpoint.z).lon - Math.PI / 4) < 1e-6);
const destination = greatCircleDestinationPoint(worldPoint(10, 40), 90, 100000);
assert.ok(Math.abs(greatCircleDistance(worldPoint(10, 40), destination) - 100000) < 0.1);
assert.ok(Math.abs(greatCircleInitialBearing(worldPoint(10, 40), destination) - 90) < 1e-5);
const longRoute = greatCircleWaypoints(worldPoint(-45, 22), worldPoint(128, -18), 500000);
assert.ok(longRoute.length > 10, 'ultra-long routes should receive intermediate route fixes');
const routeLength = longRoute.reduce((sum, point, i) =>
  sum + greatCircleDistance(i ? longRoute[i - 1] : worldPoint(-45, 22), point), 0)
  + greatCircleDistance(longRoute[longRoute.length - 1], worldPoint(128, -18));
const directLength = greatCircleDistance(worldPoint(-45, 22), worldPoint(128, -18));
assert.ok(Math.abs(routeLength - directLength) < 2, 'great-circle waypoints must stay on the direct route');

const localAirportA = { ...worldPoint(55, 50), local: true };
const localAirportB = { x: localAirportA.x + 50000, z: localAirportA.z + 20000, local: true };
assert.ok(Math.abs(navigationDistance(localAirportA, localAirportB) - Math.hypot(50000, 20000)) < 1e-6,
  'short airport-region legs must retain local planar geometry');
assert.ok(Math.abs(navigationBearing(localAirportA, localAirportB)
  - ((Math.atan2(50000, -20000) * 180 / Math.PI + 360) % 360)) < 1e-8);
const highLatitudeEnrouteA = worldPoint(55, 65), highLatitudeEnrouteB = worldPoint(57, 65);
assert.equal(navigationDistance(highLatitudeEnrouteA, highLatitudeEnrouteB),
  greatCircleDistance(highLatitudeEnrouteA, highLatitudeEnrouteB));
assert.equal(navigationDistance(worldPoint(-45, 22), worldPoint(128, -18)),
  greatCircleDistance(worldPoint(-45, 22), worldPoint(128, -18)));
assert.equal(mapEastScaleAt(0, 0), 1);
assert.ok(mapEastScaleAt(worldPoint(80, 65).x, worldPoint(80, 65).z) > 2.2);
assert.ok(Math.abs(wrapWorldX(Math.PI * 2 * EARTH_RADIUS + 1234) - 1234) < 1e-6);

for (const [id, feature] of [['SIRR', 'mountain'], ['SSPN', 'forest'], ['SNOR', 'fjord']]) {
  assert.equal(AIRPORTS.find((airport) => airport.id === id)?.approachFeature, feature);
}
for (const airport of AIRPORTS) {
  assert.ok(tileIntersectsAirportTerrain(airport.C.x - 250, airport.C.z - 250, 500),
    airport.id + ': terrain tile at airport centre must be refined');
  // A 50 km offset can overlap a different nearby airport's footprint.
  // Use a tile beyond the global terrain bounds to assert a true world-distant
  // tile does not trigger detail for any airport.
  assert.ok(!tileIntersectsAirportTerrain(WORLD.x1 + 50000, WORLD.z1 + 50000, 500),
    airport.id + ': off-world terrain tiles must not be forced to airport detail');
}
assert.ok(terrainSource.includes('tileIntersectsAirportTerrain(x0, z0, size)'),
  'terrain LOD must refine tiles intersecting airport footprints');

for (const airport of AIRPORTS) {
  const samples = [airport.C];
  for (const runway of airport.runways) {
    const along = runway.len / 2 + 20, across = runway.width / 2 + 10;
    const u = { x: Math.sin(runway.hdg * Math.PI / 180), z: -Math.cos(runway.hdg * Math.PI / 180) };
    const v = { x: Math.sin((runway.hdg + 90) * Math.PI / 180), z: -Math.cos((runway.hdg + 90) * Math.PI / 180) };
    for (const a of [-along, along]) for (const side of [-across, across]) {
      samples.push({ x: runway.center.x + u.x * a + v.x * side, z: runway.center.z + u.z * a + v.z * side });
    }
  }
  for (const point of samples) {
    assert.ok(Math.abs(heightAt(point.x, point.z) - airport.elev) < 0.05,
      airport.id + ': runway/field terrain must match the airport reference elevation');
  }
}

assert.ok(terrainSource.includes('const ROOT = 16000'), 'global terrain must retain streamed tile LOD');
assert.ok(terrainSource.includes('CONTINENTS.slice(2)'), 'far terrain backdrops must include the three added continents');
const specialLiveryIds = ['AERX', 'CSTW', 'ISAA', 'SOLS', 'SBRH', 'VSAU', 'VFCX'];
for (const airport of AIRPORTS) {
  const area = airport.spottingArea;
  assert.ok(area && area.position && area.target, airport.id + ': generated airport must have a plane-spotting area');
  assert.ok([area.position.x, area.position.z, area.target.x, area.target.z].every(Number.isFinite),
    airport.id + ': spotting-area coordinates must be finite');
  assert.ok(area.v < 0, airport.id + ': spotting platform must sit opposite the terminal apron');
  const runway = airport.runways[0];
  const dx = area.position.x - runway.center.x, dz = area.position.z - runway.center.z;
  assert.ok(Math.hypot(dx, dz) > runway.width / 2 + 80,
    airport.id + ': spotting deck must be set back from the runway');
}
for (const id of specialLiveryIds) {
  const edition = AIRLINES.find((airline) => airline.id === id);
  assert.ok(edition?.specialLivery, id + ': special edition livery must exist');
  assert.ok(edition.fleet.length > 0, id + ': special livery must inherit an assigned fleet');
}
for (const [typeId, editionId] of [
  ['A20N','AERX'], ['A20N','CSTW'], ['A20N','ISAA'], ['A333','SOLS'],
  ['E175','SBRH'], ['B789','VSAU'], ['B763F','VFCX'],
]) {
  assert.ok(liveriesFor(TYPES[typeId]).some((airline) => airline.id === editionId),
    editionId + ': special livery must be selectable for ' + typeId);
}

console.log('Flat global world and fleet regression passed.');
console.log('Continents: ' + CONTINENTS.length + '; cities: ' + CITIES.length + '; airports: ' + AIRPORTS.length
  + '; aircraft: ' + Object.keys(TYPES).length + '; airlines/liveries: ' + AIRLINES.length
  + '; cargo aircraft: ' + cargoTypes.length + '.');
