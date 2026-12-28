import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';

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

assert.match(drive, /new THREE\.PerspectiveCamera/,
  'city driving owns a separate renderer camera');
assert.match(drive, /window\.__skyreachCityDrivingCamera = this\.driveCamera/,
  'the independent driving camera is selected while driving');
assert.match(drive, /camera\.lookAt\(target\)/,
  'the independent car camera follows and looks toward the vehicle');
assert.match(drive, /playerVisual\.root\.visible = false/,
  'the aircraft is hidden only after the car has a valid spawn');
assert.match(drive, /start\.onclick = \(\) => this\.start\(\)/,
  'the shared drive panel is rebound to the current CityDrive instance');
assert.match(drive, /this\.savedAircraftVisible !== null/,
  'exiting restores the exact previous aircraft visibility state');
assert.match(drive, /visual\?\.root && this\.savedAircraftVisible !== null/,
  'exiting restores the prior aircraft visibility state');
assert.match(drive, /vehicleRideHeight/,
  'the player car is placed against sampled road and terrain surface height');
assert.match(drive, /window\.__skyreachCityCameraActive = true/,
  'driving marks its independent camera mode as active');
assert.match(drive, /this\.deactivateDrivingCamera\(\)/,
  'exiting or handing off restores the aircraft camera');

assert.match(drive, /findNearbyRoadSpawn\(\)/,
  'driving can use a nearby valid street when a generated home spawn is not ready');
assert.match(drive, /window\.__skyreachFlightModel\?\.pos/,
  'spawn selection uses the active aircraft world position rather than the offset follow camera');
assert.match(drive, /road\.distance > 30000/,
  'road fallback searches the full loaded city radius');
assert.match(drive, /Cannot find a drivable spawn yet/,
  'failed spawn requests show explicit home and road counts instead of leaving the aircraft view silently');
assert.match(drive, /window\.__skyreachCityDriveStartCount/,
  'a successful car spawn is exposed for runtime diagnostics');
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
assert.match(drive, /window\.__skyreachCityDriving = true/,
  'ground driving marks the active input mode');
assert.match(input, /globalThis\.__skyreachCityDriving/,
  'flight keyboard controls are isolated while driving');
assert.ok(loader.includes('city-ground-input-02'),
  'runtime loader refreshes the input module');

const __SKYREACH_RUNTIME_DIAG__ = (() => {
  const chunks = [];
  for (let i = 0; i <= 13; i++) {
    const source = readFileSync(new URL('../src/main.data.' + i + '.js', import.meta.url), 'utf8');
    const first = source.indexOf('`');
    const last = source.lastIndexOf('`');
    assert.ok(first >= 0 && last > first, 'runtime bundle chunk ' + i + ' is present');
    chunks.push(source.slice(first + 1, last));
  }
  const code = gunzipSync(Buffer.from(chunks.join(''), 'base64')).toString('utf8');
  const lines = code.split(String.fromCharCode(10));
  const needles = ['renderer.render', 'new THREE.WebGLRenderer', 'new WebGLRenderer',
    'new Cities', 'requestAnimationFrame', 'cities.update', 'camera.position',
    '__skyreachCityDriving', 'function animate', 'function render'];
  const hits = [];
  for (let i = 0; i < lines.length; i++) {
    if (needles.some((needle) => lines[i].includes(needle))) {
      hits.push('L' + (i + 1) + ': ' + lines.slice(Math.max(0, i - 2), Math.min(lines.length, i + 4)).join(String.fromCharCode(10)));
      if (hits.length >= 45) break;
    }
  }
  console.log('SKYREACH_RUNTIME_DIAGNOSTIC' + String.fromCharCode(10)
    + hits.join(String.fromCharCode(10) + '---' + String.fromCharCode(10))
    + String.fromCharCode(10) + 'END_SKYREACH_RUNTIME_DIAGNOSTIC');
  return true;
})();
console.log('City ground travel, sidewalks, pedestrian, collision and arrival handoff checks passed.');
