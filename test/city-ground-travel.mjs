import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const cities = read('../src/world/cities.js');
const drive = read('../src/world/cityDrive.js');
const input = read('../src/core/input.js');
const loader = read('../src/main.js');

assert.match(cities, /import \{ CityDrive, CityPedestrians \}/,
  'streamed city manager imports the ground-travel and pedestrian systems');
assert.match(cities, /this\.cars\.obstaclesByCity = this\.cityObstacles/,
  'AI road traffic receives the generated building collision map');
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
assert.match(cities, /Math\.atan2\(-item\.fz, item\.fx\)/,
  'AI road vehicles use their local +X forward axis when following sloped roads');
assert.match(cities, /this\.drive\?\.update/,
  'city drive updates with the streamed city world');

assert.match(drive, /function nearestRoad/,
  'player vehicle is constrained to the existing road graph');
assert.match(drive, /this\.collisions\(nx, nz\)/,
  'player vehicle checks building, traffic and pedestrian collisions');
assert.match(drive, /surfaceAt\(nx, nz\)/,
  'player vehicle samples world terrain height');
assert.match(drive, /skyreach:airport-arrival/,
  'airport forecourt exposes a documented arrival handoff event');
assert.match(drive, /event\.code === 'KeyE'/,
  'E triggers the airport arrival request when driving');
assert.match(drive, /window\.__skyreachCityDriving = true/,
  'ground driving marks the active input mode');
assert.match(input, /globalThis\.__skyreachCityDriving/,
  'flight keyboard controls are isolated while driving');
assert.ok(loader.includes('city-ground-input-01'),
  'runtime loader refreshes the input module');
console.log('City ground travel, sidewalks, pedestrian, collision and arrival handoff checks passed.');
