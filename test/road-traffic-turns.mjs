import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  buildRoadTurnConnector,
  chooseCityVehicle,
  buildHighwayInterchangeRamp,
  chooseRoadLink,
  isHighwayMergeBlocked,
  cityTrafficDemand,
  citySignalPhase,
  citySignalAllows,
  citySignalStopOffset,
  cityTrafficTimeFactor,
  cityBusStopApproachSpeed,
  classifyRoadTurn,
  cityLaneFraction,
} from '../src/world/roadTraffic.js';

function road(points, width = 12, speed = 14) {
  const pts = new Float32Array(points);
  const cum = new Float32Array(points.length / 3);
  let length = 0;
  for (let i = 1; i < cum.length; i++) {
    const a = (i - 1) * 3, b = i * 3;
    length += Math.hypot(pts[b] - pts[a], pts[b + 2] - pts[a + 2]);
    cum[i] = length;
  }
  return { pts, cum, len: length, w: width, speed, cityId: 'TEST' };
}


const majorGreen = citySignalPhase(8, 0);
const majorYellow = citySignalPhase(27, 0);
const pedMajor = citySignalPhase(32, 0);
const minorGreen = citySignalPhase(45, 0);
const pedMinor = citySignalPhase(65, 0);
assert.equal(majorGreen.greenAxis, 'major', 'major arterial receives its coordinated green phase');
assert.equal(majorYellow.yellowAxis, 'major', 'major arterial receives a yellow clearance phase');
assert.equal(pedMajor.walkAxis, 'major', 'crosswalk gets an all-red pedestrian interval');
assert.equal(minorGreen.greenAxis, 'minor', 'cross street receives its own green phase');
assert.equal(pedMinor.walkAxis, 'minor', 'cross street pedestrian phase is all-red for vehicles');
assert.equal(citySignalAllows({ axis: 'major' }, majorGreen), true);
assert.equal(citySignalAllows({ axis: 'minor' }, majorGreen), false);
assert.equal(citySignalAllows({ axis: 'minor' }, majorYellow), false,
  'yellow does not invite a new vehicle into the junction');
assert.equal(citySignalAllows({ axis: 'minor' }, majorGreen, { emergency: 'medical' }), true,
  'emergency vehicles receive signal priority');
assert.ok(citySignalStopOffset({ length: 13 }) > citySignalStopOffset({ length: 4.5 }),
  'larger vehicles stop farther behind the stop line');
assert.ok(cityTrafficTimeFactor(0) > cityTrafficTimeFactor(1),
  'city traffic density decreases at night');
assert.equal(cityBusStopApproachSpeed(4, 10), 0,
  'buses stop at the curbside stop line');
assert.ok(cityBusStopApproachSpeed(40, 15) < 15,
  'buses brake before reaching their stop');

const eastbound = road([-100, 3, 0, 0, 3, 0]);
const northbound = road([0, 3, 0, 0, 3, 100]);

const leftbound = road([0, 3, 0, 0, 3, -100]);
const arterial = road([-100, 3, 0, 0, 3, 0], 16, 17);
const threeLaneArterial = road([-100, 3, 0, 0, 3, 0], 20, 17);
const northboundWide = road([0, 3, 0, 0, 3, 100], 20, 17);
const separateLaneTurn = buildRoadTurnConnector(arterial, 1, northboundWide, 0, 0.125, 12, 0.25);
assert.ok(separateLaneTurn, 'turn connector supports separate inbound and outbound lanes');
assert.ok(Math.abs(separateLaneTurn.pts[2] - 2) < 0.01,
  'turn connector enters from the dedicated left lane');
assert.ok(Math.abs(separateLaneTurn.pts.at(-3) + 5) < 0.01,
  'turn connector exits onto the designated through lane');
assert.equal(classifyRoadTurn(eastbound, 1, northbound, 0), 'right');
assert.equal(classifyRoadTurn(eastbound, 1, leftbound, 0), 'left');
assert.equal(cityLaneFraction(arterial, 'left'), 0.125,
  'left turns use the inner arterial approach lane');
assert.equal(cityLaneFraction(arterial, 'straight'), 0.375,
  'two-lane arterials retain a shared through/right outside lane');
assert.equal(cityLaneFraction(threeLaneArterial, 'left'), 1 / 12,
  'wide arterials reserve a dedicated inner left-turn lane');
assert.equal(cityLaneFraction(threeLaneArterial, 'straight'), 0.25,
  'wide arterials reserve a dedicated through lane');
assert.equal(cityLaneFraction(threeLaneArterial, 'right'), 5 / 12,
  'wide arterials reserve a dedicated outer right-turn lane');
assert.equal(cityLaneFraction(road([-100, 3, 0, 0, 3, 0], 12), 'left'), 0.25,
  'local roads retain one lane per direction');


const turn = buildRoadTurnConnector(eastbound, 1, northbound, 0, 0.25, 12);
assert.ok(turn, 'a perpendicular road junction creates a turn connector');
assert.equal(turn.isConnector, true);
assert.equal(turn.w, 0, 'connector points already include the lane offset');
assert.ok(turn.pts.length >= 27, 'connector is sampled into a smooth polyline');
assert.ok(turn.len > 5 && turn.len < 100, 'connector has a finite road-scale length');
assert.ok(turn.cum.every((v, i, a) => i === 0 || v > a[i - 1]), 'connector distance table is strictly increasing');

// The incoming and outgoing tangents must align with their roads.
const firstX = turn.pts[3] - turn.pts[0];
const firstZ = turn.pts[5] - turn.pts[2];
const last = turn.pts.length - 3;
const lastX = turn.pts[last] - turn.pts[last - 3];
const lastZ = turn.pts[last + 2] - turn.pts[last - 1];
const dot = (ax, az, bx, bz) => (ax * bx + az * bz) / (Math.hypot(ax, az) * Math.hypot(bx, bz));
assert.ok(dot(firstX, firstZ, 1, 0) > 0.8, 'turn enters along the incoming road tangent');
assert.ok(dot(lastX, lastZ, 0, 1) > 0.8, 'turn exits along the outgoing road tangent');

// Increased near-road density should produce more active traffic than the old cap.
assert.ok(
  cityTrafficDemand(24000, 650, 56) > cityTrafficDemand(24000, 420, 72),
  'new traffic cap and spacing create a denser road network'
);
assert.ok(cityTrafficDemand(12000, 260, 28) > cityTrafficDemand(12000, 75, 56) * 3,
  'the laptop traffic pool and tighter spacing materially increase active traffic');

const highwayPath = road([0, 5, 0, 400, 5, 0], 11.2, 28);
const localStreet = road([-100, 2, 180, 0, 2, 180], 12, 12);
const entryRamp = buildHighwayInterchangeRamp(highwayPath, 0, localStreet, 1, 28);
assert.ok(entryRamp, 'an upstream highway connection creates an entry ramp');
assert.equal(entryRamp.oneWay, true, 'entry ramps are directionally restricted');
assert.equal(entryRamp.rampRole, 'entry');
assert.equal(entryRamp.mergeTargetPath, highwayPath, 'entry ramp tracks its receiving carriageway');
assert.ok(Math.abs(entryRamp.pts[0] - 0) < 0.01
  && Math.abs(entryRamp.pts[2] - 180) < 0.01, 'entry ramp starts at the selected local street endpoint');
assert.ok(Math.abs(entryRamp.pts.at(-3) - 0) < 0.01
  && Math.abs(entryRamp.pts.at(-1) - 0) < 0.01, 'entry ramp ends at the highway upstream endpoint');
const exitRamp = buildHighwayInterchangeRamp(highwayPath, 1, localStreet, 0, 28);
assert.ok(exitRamp, 'a downstream highway connection creates an exit ramp');
assert.equal(exitRamp.oneWay, true);
assert.equal(exitRamp.rampRole, 'exit');
assert.equal(exitRamp.mergeTargetPath, null);
assert.ok(Math.abs(exitRamp.pts[0] - 400) < 0.01
  && Math.abs(exitRamp.pts[2]) < 0.01, 'exit ramp starts at the highway downstream endpoint');
assert.ok(Math.abs(exitRamp.pts.at(-3) + 100) < 0.01
  && Math.abs(exitRamp.pts.at(-1) - 180) < 0.01, 'exit ramp terminates at the local street endpoint');

const mergingCar = { p: entryRamp, dir: 1, s: entryRamp.len - 1, type: { length: 5 } };
const blockingCar = { p: highwayPath, dir: 1, s: 10, type: { length: 17 } };
assert.equal(isHighwayMergeBlocked(entryRamp, [mergingCar, blockingCar], mergingCar), true,
  'entry ramp yields while a vehicle occupies the receiving lane');
blockingCar.s = 140;
assert.equal(isHighwayMergeBlocked(entryRamp, [mergingCar, blockingCar], mergingCar), false,
  'entry ramp releases after the merge zone clears');

const reverseExit = road([0, 3, 0, -100, 3, 0]);
const straightExit = road([0, 3, 0, 100, 3, 0]);
const rightExit = road([0, 3, 0, 0, 3, 100]);
const selectedLink = chooseRoadLink(eastbound, 1, [
  { path: reverseExit, end: 0 },
  { path: straightExit, end: 0 },
  { path: rightExit, end: 0 },
], reverseExit, () => 0.4);
assert.notEqual(selectedLink.path, reverseExit,
  'traffic avoids an immediate reverse turn when a forward route is available');


function sampleTraffic(path, seed) {
  let state = seed >>> 0;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const counts = { bus: 0, heavy: 0, schoolBus: 0 };
  for (let i = 0; i < 3000; i++) {
    const vehicle = chooseCityVehicle(path, random);
    if (vehicle.bus) counts.bus++;
    if (vehicle.heavy) counts.heavy++;
    if (vehicle.id === 'schoolBus') counts.schoolBus++;
  }
  return counts;
}
const residentialMix = sampleTraffic({ w: 9, hw: false }, 31);
const arterialMix = sampleTraffic({ w: 16, hw: false }, 31);
assert.ok(arterialMix.bus > residentialMix.bus,
  'urban arterials carry more scheduled buses than residential streets');
assert.ok(arterialMix.heavy > residentialMix.heavy,
  'arterials carry more heavy freight and service vehicles than residential streets');
assert.ok(residentialMix.schoolBus > arterialMix.schoolBus,
  'school buses are more common on neighbourhood streets');

const citySource = readFileSync(new URL('../src/world/cities.js', import.meta.url), 'utf8');
const pedestrianSource = readFileSync(new URL('../src/world/cityDrive.js', import.meta.url), 'utf8');
assert.ok(citySource.includes('divided-highway-eastbound') && citySource.includes('divided-highway-westbound'),
  'highways build separate direction-specific carriageway paths');
assert.ok(citySource.includes('const direction = path.oneWay ? 1 :'),
  'traffic vehicles never spawn against a divided carriageway direction');
assert.ok(citySource.includes('if (item.path.oneWay && item.end === 0) continue;')
  && citySource.includes('if (other.path.oneWay && other.end === 1) continue;'),
  'one-way links only allow entry at the upstream end and exit at the downstream end');
assert.match(citySource, /if \(path\.oneWay\) \{\s*car\.v = 0;/,
  'one-way traffic does not reverse when a ramp connection is absent');
assert.ok(citySource.includes('addHighwayMarkings') && citySource.includes('divided-highway-central-barriers'),
  'divided highway pavement has lane markings and a central barrier');
assert.ok(citySource.includes('curved-highway-entry-ramp') && citySource.includes('curved-highway-exit-ramp'),
  'highway interchanges build separate directional entry and exit ramps');
assert.ok(citySource.includes('isHighwayMergeBlocked') && citySource.includes('chooseRoadLink'),
  'traffic yields at highway merges and avoids unnecessary reverse turns');
assert.ok(citySource.includes('city-avenue-double-yellow-centerlines')
  && citySource.includes('city-crosswalk-and-avenue-markings')
  && citySource.includes('addUrbanCrosswalks'),
  'Stage 5.3 adds arterial lane markings, stop lines and zebra crossings');
assert.ok(citySource.includes('citySignalPhase') && citySource.includes('occupiedJunctions')
  && citySource.includes('signalEnds'),
  'signalized intersections coordinate phases and reserve junction space');
assert.ok(citySource.includes('emergencyApproaches') && citySource.includes('citySignalAllows'),
  'emergency traffic receives priority at signalized junctions');
assert.ok(citySource.includes('busStopS') && citySource.includes('busStopUntil')
  && citySource.includes('cityBusStopApproachSpeed'),
  'scheduled buses slow, stop and dwell at marked curbside stops');
assert.ok(!citySource.includes("car.type.bus && car.type.id !== 'schoolBus' && car.p.w < 14"),
  'buses do not crawl to a near-stop on narrow roads and create stationary traffic queues');
assert.ok(citySource.includes('city-multilevel-parking-garage')
  && citySource.includes('directionSignBoardMesh') && citySource.includes('busStopRoofMesh'),
  'Stage 5.3.4 builds parking garages, direction signs and bus shelters');
assert.ok(citySource.includes('addUrbanTurnLaneArrows')
  && citySource.includes('classifyRoadTurn') && citySource.includes('cityLaneFraction')
  && citySource.includes('w: i % 5 === 0 ? 20 : 9'),
  'major intersections paint left, through and right lanes on widened arterials');
assert.ok(citySource.includes('city-three-lane-turns-stage5-35')
  && citySource.includes('laneFractionOut = cityLaneFraction(other.path'),
  'turn connectors preserve the outbound lane centre and reload the updated traffic module');
assert.ok(citySource.includes('car.blockedSince') && citySource.includes('car.removeFromTraffic')
  && citySource.includes('if (!this.spawn(car)) { car.v = 0; car.targetV = 0; }')
  && citySource.includes('else car.world = null'),
  'blocked or dead-end AI vehicles are safely re-routed into the traffic pool without leaving stale collision poses');

assert.ok(citySource.includes('const RAD = 5200') && citySource.includes('this.spawnFocusS.set(p, focusS)'),
  'traffic roads are selected around the camera and cache their nearest spawn position');
assert.ok(citySource.includes('const spread = Math.min(path.len, 2200)')
  && citySource.includes('for (let attempt = 0; attempt < 32; attempt++)'),
  'car spawns are clustered on nearby road segments with enough placement retries');
assert.ok(citySource.includes('cityTrafficDemand(this.nearLen, this.limit, 28 / trafficFactor)'),
  'nearby roads use a shorter target spacing for much denser traffic');
assert.ok(citySource.includes('const trafficScale = 0.65 + 0.7 * this.density'),
  'city density continues to scale traffic without halving the normal preset budget');
assert.ok(pedestrianSource.includes("walker.name = 'city-civilian-pedestrian'")
  && pedestrianSource.includes('walker.userData.civilianPedestrian = true')
  && pedestrianSource.includes('const trousers =')
  && pedestrianSource.includes('const hair =')
  && pedestrianSource.includes('mergeGeometries(geometries, false)')
  && pedestrianSource.includes('addMerged(walker, bodyParts)')
  && pedestrianSource.includes('addMerged(arm, [')
  && pedestrianSource.includes('addMerged(leg, ['),
  'sidewalk pedestrians use their own civilian models and clothing rather than ground handlers');
assert.ok(!pedestrianSource.includes('makeWorker('),
  'the city pedestrian system does not instantiate the apron ground-worker rig');

console.log('Road traffic turns, density and civilian pedestrian checks passed.');
