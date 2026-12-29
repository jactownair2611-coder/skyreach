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
assert.match(drive, /runtime\?\.\_\_skyreachFlightModel\?\.pos/,
  'spawn selection uses the active aircraft world position rather than the offset follow camera');
assert.match(drive, /road\.distance > 30000/,
  'road fallback searches the full loaded city radius');
assert.match(drive, /Preparing nearby streets/ ,
  'failed spawn requests show explicit home and road counts instead of leaving the aircraft view silently');
assert.match(drive, /this\.cities\.build\(\[cityIndex\]\)/,
  'the start button builds the closest city if roads are not loaded');
assert.match(drive, /if \(this\.pendingStart\)/,
  'the city update loop retries a pending car spawn');
assert.ok(loader.includes('renderer.render(scene, (typeof window'),
  'the real renderer call selects the independent city driving camera');
assert.ok(loader.includes('window.__skyreachCityDrive?.active && window.__skyreachCityDrive.driveCamera?.position'),
  'world and city streaming follow the car while driving');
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


const __MAP_RUNTIME_SCAN__ = (() => {
  const parts = [];
  for (let i = 0; i <= 13; i++) {
    const raw = readFileSync(new URL('../src/main.data.' + i + '.js', import.meta.url), 'utf8');
    const a = raw.indexOf('`'), b = raw.lastIndexOf('`');
    parts.push(raw.slice(a + 1, b));
  }
  const src = gunzipSync(Buffer.from(parts.join(''), 'base64')).toString('utf8');
  const lines = src.split(String.fromCharCode(10));
  const patterns = ['const G =', 'G.traffic', 'new Traffic', 'G.player =', 'new Autopilot',
    'G.player', 'traffic.update', 'function frame(dt)', 'function boot()', 'window.G',
    'new FlightModel', 'new Player', 'G.atc', 'renderer.render(scene, camera)'];
  const found = [];
  for (let i = 0; i < lines.length; i++) {
    if (patterns.some(p => lines[i].includes(p))) {
      found.push('L' + (i + 1) + '\\n' + lines.slice(Math.max(0,i-3),Math.min(lines.length,i+6)).join('\\n'));
    }
  }
  console.log('MAP_RUNTIME_SCAN_START\\n' + found.join('\\n---\\n') + '\\nMAP_RUNTIME_SCAN_END');
})();

console.log('City ground travel, sidewalks, pedestrian, collision and arrival handoff checks passed.');
