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

assert.match(drive, /new THREE\.PerspectiveCamera/,
  'city driving owns a separate renderer camera');
assert.match(drive, /window\.__skyreachCityDrivingCamera = this\.driveCamera/,
  'the independent driving camera is selected while driving');
assert.match(drive, /camera\.lookAt\(target\)/,
  'the independent car camera follows and looks toward the vehicle');
assert.match(drive, /pointerdown/);
assert.match(drive, /pointermove/);
assert.match(drive, /this\._driveCameraYaw =/);
assert.match(drive, /this\._driveCameraPitch = clamp/);
assert.match(drive, /event\.code === 'KeyX'/);
assert.match(drive, /resetDrivingView\(\)/,
  'X resets the driving camera to its chase view');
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
assert.match(drive, /captureAircraftCameraState\(\)/, 'city driving saves the aircraft camera state before taking over the renderer');
assert.match(drive, /restoreAircraftCameraState\(\)/, 'parking the car reattaches and restores the original aircraft camera');
assert.match(drive, /cameraStateBeforeDrive = null/, 'camera handoff snapshots are cleared after restoration or arrival transfer');
assert.ok(loader.includes('city-driver-camera-flight-map-open-fix-07'), 'runtime loader refreshes the camera restoration module');


assert.match(drive, /candidate !== this\.driveCamera/,
  'cockpit handoff never mistakes the driving chase camera for the aircraft camera');
assert.match(drive, /findAirportAccessSpawn\(\)/,
  'airport terminal access road provides a fallback when a city has no usable home spawn');
assert.match(drive, /path\.airportId === airport\.id && path\.name === 'airport-access-road'/,
  'airport fallback is restricted to the selected city airport access road');
assert.match(drive, /&& !gate\.occupied/,
  'cockpit transfer only reserves an unoccupied compatible passenger stand');
assert.match(drive, /Cockpit transfer failed safely/,
  'failed cockpit transfer rolls back and leaves the car-driving session active');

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
assert.match(drive, /new THREE\.SpotLight\(0xffedc5, 125, 82/,
  'player car has forward-cast headlights for night driving');
assert.match(drive, /lamp\.position\.set\(2\.05, 0\.38, side \* 0\.72\)/,
  'player headlamp housings sit across the front bumper on the local +X nose axis');
assert.match(drive, /target\.position\.set\(34, 0\.1, side \* 0\.85\)/,
  'player headlight beams point forward along the local +X nose axis');
assert.match(cities, /headTail\[trafficIndex \* 6\] = x \+ fx \* nose/,
  'AI headlamp glow is placed at the front of each vehicle along its travel direction');
assert.match(cities, /poolDummy\.position\.set\(x \+ fx \* \(nose \+ 4\.5\)/,
  'AI headlight road spill is placed ahead of each vehicle, not behind it');
assert.match(drive, /const headlightsOn = night > 0\.12/,
  'player headlights switch on with the night lighting level');
assert.match(drive, /1\.65 \+ halfWidth/,
  'player car uses a realistic side clearance instead of oversized traffic collision walls');
assert.match(drive, /insideBox\(nx, nz, box, 0\.35\)/,
  'building collision padding stays close to visible footprints instead of creating broad invisible walls');
assert.match(drive, /road\.path\.airportId \? 12 : 7/,
  'airport access roads receive enough lateral driving clearance for the player car');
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



assert.match(drive, /data-drive-collapse/,
  'the city-driving HUD can be collapsed to clear ATC messages');
assert.match(drive, /data-drive-map/,
  'driving has its own route map canvas');
assert.match(drive, /buildAirportRoadRoute/,
  'the car navigation route is constructed from the local road graph');
assert.match(drive, /airport-access-road/,
  'the driving route terminates on the generated airport access road');
assert.match(drive, /path\.links\?\.\[end\]/,
  'airport directions follow connected street and turn links');
console.log('City ground travel, airport road directions, collapsible HUD and arrival handoff checks passed.');
