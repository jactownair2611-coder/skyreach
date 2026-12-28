import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const cities = read('../src/world/cities.js');
const drive = read('../src/world/cityDrive.js');
const input = read('../src/core/input.js');
const loader = read('../src/main.js');
const flight = read('../src/sim/flight.js');
const visual = read('../src/aircraft/model.js');
const cockpit = read('../src/cockpit/cockpit.js');

assert.match(cities, /import \{ CityDrive, CityPedestrians \}/,
  'streamed city manager imports the ground-travel and pedestrian systems');
assert.match(cities, /this\.cars\.obstaclesByCity = this\.cityObstacleGrid/,
  'AI road traffic uses the generated building collision grid');
assert.match(cities, /city-sidewalks/,
  'city streets generate walkable sidewalk geometry');
assert.match(cities, /new CityPedestrians\(/,
  'city tiles populate sidewalks with pedestrian actors');
assert.match(cities, /homeSpawns\.set\(ci, homeSpawns\)/,
  'city tiles publish curbside home spawn positions');
assert.match(cities, /path\.name === 'airport-access-road'/,
  'home spawns only advertise a destination with a generated airport approach');
assert.match(cities, /blockedByBuilding/,
  'AI road traffic checks building and campus collision volumes');
assert.match(cities, /cityObstacleGrid\.set\(ci, obstacleGrid\)/,
  'each streamed city creates a spatial index for building footprints');
assert.match(cities, /obstacleGrid\.set\(key, cell = \[\]\)/,
  'building collision footprints are grouped into nearby spatial cells');
assert.match(cities, /Math\.atan2\(-item\.fz, item\.fx\)/,
  'AI road vehicles use their local +X forward axis when following sloped roads');
assert.match(cities, /this\.drive\?\.update/,
  'city drive updates with the streamed city world');

assert.match(drive, /const active = typeof window !== 'undefined' \? window\.__skyreachCamera : null/,
  'driving prefers the actual renderer camera over arbitrary scene cameras');
assert.match(drive, /parent\.worldToLocal\(worldPosition\)/,
  'driving camera transforms are converted into the existing camera parent space');
assert.doesNotMatch(drive, /cameraRig\.add\(camera\)/,
  'driving never reparents the active renderer camera');
assert.match(drive, /vehicleRideHeight/,
  'the player car is placed against sampled road and terrain surface height');
assert.match(drive, /camera\.lookAt/,
  'the car camera has its own follow/look controller');
assert.match(drive, /this\.cameraMode === 'chase' \? 'hood' : 'chase'/,
  'the car can switch between independent chase and hood camera modes');
assert.match(drive, /window\.__skyreachCityCameraActive = true/,
  'driving marks its independent camera mode as active');

assert.match(drive, /function nearestRoad/,
  'player vehicle is constrained to the existing road graph');
assert.match(drive, /this\.collisions\(nx, nz\)/,
  'player vehicle checks building, traffic and pedestrian collisions');
assert.match(drive, /surfaceAt\(nx, nz\)/,
  'player vehicle samples world terrain height');
assert.match(drive, /cityObstacleGrid\?\.get\(this\.cityId\)/,
  'player vehicle checks only its nearby city collision cells');
assert.match(drive, /gravityAlongRoad = -9\.81 \* gradeAlongDrive/,
  'player car responds to uphill and downhill road grades');
assert.match(drive, /Math\.abs\(slope\) > 0\.44/,
  'player car tolerates normal mountain-road gradients');
assert.match(drive, /skyreach:airport-arrival/,
  'airport forecourt exposes a documented arrival handoff event');
assert.match(drive, /fm\.placeOnGround\(gate\.nose\.x/,
  'arrival places the aircraft at a compatible real airport gate');
assert.match(flight, /window\.__skyreachFlightModel = this/,
  'active flight model is exposed for arrival handoff');
assert.match(visual, /window\.__skyreachAircraftVisual = this/,
  'active player aircraft visual is exposed for arrival handoff');
assert.match(cockpit, /window\.__skyreachCockpit = this/,
  'active player cockpit is exposed for arrival handoff');
assert.match(drive, /visual\.root\.add\(camera\)/,
  'arrival moves the live camera into the cockpit');
assert.match(drive, /event\.code === 'KeyE'/,
  'E triggers the airport arrival request when driving');
assert.match(drive, /runtime\.__skyreachCityCameraActive = false/,
  'airport handoff releases the standalone driving camera mode');
assert.match(drive, /window\.__skyreachCityDriving = true/,
  'ground driving marks the active input mode');
assert.match(input, /globalThis\.__skyreachCityDriving/,
  'flight keyboard controls are isolated while driving');
assert.ok(loader.includes('city-ground-input-02'),
  'runtime loader refreshes the input module');
console.log('City ground travel, sidewalks, pedestrian, collision and arrival handoff checks passed.');
