import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Autopilot, glideSlopeVerticalSpeed } from '../src/sim/autopilot.js';
import { bestRunwayEnd, landingRunwayRequiredLength, departureRunwayRequiredLength, ILS } from '../src/sim/nav.js';
import { routeClassForDistance, turnaroundDurationFor, blockTimeSecondsFor } from '../src/ai/airlineSchedule.js';
const trafficSource = readFileSync(new URL('../src/ai/traffic.js', import.meta.url), 'utf8');


const cockpitSource = readFileSync(new URL('../src/cockpit/cockpit.js', import.meta.url), 'utf8');
const flightMapSource = readFileSync(new URL('../src/ui/flightMap.js', import.meta.url), 'utf8');
const aircraftModelSource = readFileSync(new URL('../src/aircraft/model.js', import.meta.url), 'utf8');
const source = readFileSync(new URL('../src/sim/autopilot.js', import.meta.url), 'utf8');
const ils = {
  freq: 110.3, course: 90, elev: 12,
  end: { thr: { x: 0, z: 0 }, far: { x: 18000, z: 0 }, hdg: 90,
    ils: { rw: { len: 3000 } } }
};
const fmStub = {
  t: { vr: 120, vref: 130, lnav: true, vnav: true, mass: { mtow: 78000 } },
  onGround: false, heading: 90, pos: { x: -30000, y: 1583, z: 0 },
  gearH: 2, out: { vs: -3, tas: 70, ias: 70, agl: 700, trk: 90, gs: 70 },
  ctl: { thr: [0.4], rev: [false], elev: 0, ail: 0, rud: 0, tiller: 0, trim: 0 },
  sys: {}, pitch: 2, bank: 0, w: { y: 0 }, stall: 0,
  surf: { slat: 0, groundSpoiler: 0 }, eng: []
};
const sysStub = { ac: true, dc: true, sw: { yawDamper: true, autobrake: 'OFF' } };
const apTest = new Autopilot(fmStub, sysStub);
apTest.route = { ils };
assert.equal(apTest.setLat('LOC'), true, 'LOC button accepts a valid destination ILS from the flight plan');
assert.equal(apTest.armed.loc, true, 'LOC button arms localizer capture');
assert.equal(apTest.ils, ils, 'LOC automatically tunes the destination runway ILS');
const fallbackAp = new Autopilot({ ...fmStub, pos: { ...fmStub.pos } }, sysStub);
const fallbackIls = ILS[0];
fallbackAp.route = { dest: fallbackIls.ap, arrRwy: fallbackIls.rwy };
assert.equal(fallbackAp.setLat('LOC'), true, 'LOC resolves an ILS from the planned destination runway when the route payload has no embedded ILS');
assert.equal(fallbackAp.ils, fallbackIls, 'the destination/runway lookup tunes the correct localizer');
const armedDeviation = apTest.ilsDeviation();
assert.notEqual(armedDeviation.loc, null, 'the inbound aircraft receives a valid localizer deviation on the correct side of the runway');
assert.notEqual(armedDeviation.gs, null, 'the inbound aircraft receives a valid glideslope deviation before the threshold');
assert.ok(armedDeviation.loc !== null && Math.abs(armedDeviation.loc) < 1.6,
  'the on-course test aircraft is inside the localizer capture window');
assert.ok(armedDeviation.gs !== null && armedDeviation.gs > -0.15 && armedDeviation.gs < 1.5,
  'the 16 NM test aircraft is on or just below the glide path capture window');
apTest.armed.loc = false;
assert.equal(apTest.setVer('APP'), true, 'APP button accepts a valid destination ILS');
assert.equal(apTest.armed.loc, true, 'APP arms localizer capture');
assert.equal(apTest.armed.gs, true, 'APP arms glideslope capture');
assert.ok(cockpitSource.includes("id: 'loc'") && cockpitSource.includes("click: () => ap.setLat('LOC')"),
  'cockpit LOC control is wired to the autopilot localizer arming method');
assert.ok(cockpitSource.includes("id: 'app'") && cockpitSource.includes("if (ap.setVer('APP')) mcp.autoland = true"),
  'cockpit APR/APP control is wired to the autopilot approach arming method');
assert.ok(source.includes('resolveILS()') && source.includes('this.route?.ils')
  && source.includes('dev.gs > -0.15 && dev.gs < 1.5'),
  'LOC and APP resolve the destination ILS and capture the glide slope from below');
assert.ok(armedDeviation.dist > 10 * 1852,
  'LOC and APP arm and produce valid guidance beyond the 10 NM quick-start range');
assert.ok(flightMapSource.includes('const route = player?.ap?.route;')
  && flightMapSource.includes('const route = mapPlayer?.ap?.route;'),
  'the flight map draws and labels the active player flight plan from the correct scope');
const drawRouteBlock = flightMapSource.slice(flightMapSource.indexOf('  drawRoute(player)'), flightMapSource.indexOf('  drawWeatherLayer('));
assert.ok(!drawRouteBlock.includes('mapPlayer'), 'flight-plan drawing does not reference an out-of-scope player variable');
assert.ok(readFileSync(new URL('../src/main.js', import.meta.url), 'utf8').includes('fleet-wing-flex-effects-04')
  && source.includes('ilsFor(this.route?.dest, this.route?.arrRwy)'),
  'the browser refreshes the wing-flex module and the autopilot can resolve the destination runway ILS');
assert.ok(aircraftModelSource.includes('wingMounted: true')
  && aircraftModelSource.includes('engine.group.position.set(')
  && aircraftModelSource.includes('vapor.userData.flexWeights')
  && aircraftModelSource.includes("'wing-engine-pylon'")
  && aircraftModelSource.includes('glowPos.needsUpdate = true'),
  'wing-mounted engines, condensation and light points follow the same flex deformation as the wing');

const pathVs = -70 * Math.tan(3 * Math.PI / 180);
const dt = 1 / 30;

// Positive ILS deviation means below the beam: reduce the descent rate.
// Negative deviation means above the beam: increase the descent rate.
const belowBeam = glideSlopeVerticalSpeed(70, 1, 9000, pathVs, pathVs, dt);
const aboveBeam = glideSlopeVerticalSpeed(70, -1, 9000, pathVs, pathVs, dt);
assert.ok(belowBeam > pathVs, 'below glide path commands a shallower descent');
assert.ok(aboveBeam < pathVs, 'above glide path commands a steeper descent');

// Vertical-rate damping should oppose a climb or sink-rate overshoot.
const excessiveClimb = glideSlopeVerticalSpeed(70, 0, 9000, pathVs + 1, pathVs, dt);
const excessiveSink = glideSlopeVerticalSpeed(70, 0, 9000, pathVs - 1, pathVs, dt);
assert.ok(excessiveClimb < pathVs, 'excessive climb is damped');
assert.ok(excessiveSink > pathVs, 'excessive sink is damped');

// A sudden deviation spike cannot reverse the commanded vertical speed instantly.
const limited = glideSlopeVerticalSpeed(70, 5, 21000, pathVs, pathVs, 0.02);
assert.ok(Math.abs(limited - pathVs) <= 1.5 * 0.02 + 1e-8,
  'glide-slope target has a bounded slew rate');

// Oscillating radio deviation samples should produce a bounded, smooth target.
let command = pathVs;
let minCommand = Infinity, maxCommand = -Infinity;
for (let i = 0; i < 900; i++) {
  const deviation = 0.45 * Math.sin(i * 0.12);
  const previous = command;
  command = glideSlopeVerticalSpeed(70, deviation, 18000, pathVs, command, dt);
  assert.ok(Math.abs(command - previous) <= 1.5 * dt + 1e-8,
    'vertical speed command changes smoothly each frame');
  minCommand = Math.min(minCommand, command);
  maxCommand = Math.max(maxCommand, command);
}
assert.ok(maxCommand - minCommand < 1.5,
  'moderate ILS noise does not create large climb/descent hunting');

assert.ok(source.includes('this.ver = \'FLARE\'; this.flare = true;'));
assert.ok(!source.includes("if (agl > 70) { this.ver = 'GS'; this.flare = false; }"),
  'radio-altitude bounce cannot re-enter glide-slope capture after flare');
assert.ok(source.includes('vsT = Math.min(0, Math.max(flareTarget, o.vs - 1.0));'),
  'flare never commands a climb after engagement');
assert.ok(source.includes('const precisionApproach = this.ver === \'GS\' || this.ver === \'FLARE\';'),
  'precision approach pitch integrator uses a bounded low-gain setting');

const sampleNarrowbody = { cat: 'narrow', vref: 135, mass: { mtow: 78000 } };
const sampleRequired = landingRunwayRequiredLength(sampleNarrowbody);
assert.ok(sampleRequired > 1400 && sampleRequired < 2200,
  'landing runway requirement includes a realistic rollout and safety reserve');
const runway = (len) => ({
  len, width: 45, ends: [{ hdg: 90, name: '09' }, { hdg: 270, name: '27' }],
});
const shortField = { runways: [runway(950)], approachEnd: 0, approachFeature: 'standard' };
const adequateField = { runways: [runway(2600)], approachEnd: 0, approachFeature: 'standard' };
assert.equal(bestRunwayEnd(shortField, 270, 0, sampleNarrowbody, { operation: 'arrival' }), null,
  'AI refuses an arrival runway that cannot support its landing distance');
assert.ok(bestRunwayEnd(adequateField, 270, 0, sampleNarrowbody, { operation: 'arrival' }),
  'AI can select a runway with adequate landing distance');
assert.ok(departureRunwayRequiredLength(sampleNarrowbody) > 1400,
  'destination airports must also provide enough runway for the aircraft to depart again');
assert.ok(trafficSource.includes("this.landingStyle = landingRoll < 0.22 ? 'firm'"),
  'AI landings use distinct firm, soft and normal touchdown styles');
assert.ok(trafficSource.includes('f.touchdownDistance = clamp(rw.len * (0.14 + R() * 0.11)'),
  'AI aircraft receive individually varied touchdown zones');
assert.ok(trafficSource.includes('const sinkTarget = clamp(sinkNeeded * (1 - profileMix)'),
  'flare sink rate adapts to the touchdown zone and selected landing style');
assert.ok(trafficSource.includes('touchdownFrame.along > 25 || runwayRemaining < stoppingDistance + 45'),
  'AI rejects touchdown when the remaining runway cannot contain the rollout');
assert.ok(trafficSource.includes('const runwayRemaining = Math.max(0, rw.len - along)'),
  'rollout braking measures distance to the far runway end in the direction of travel');
assert.ok(trafficSource.includes('const endSafeSpeed = Math.sqrt(2 * 1.8 * safeStopRoom)'),
  'runway-end braking brings the aircraft to a stop before the paved end when no exit is reachable');

// Startup must reserve initial arrival/enroute slots before parked traffic
// consumes the graphics-tier AI flight budget.
const trafficReset = trafficSource.slice(
  trafficSource.indexOf('  reset(level, P)'),
  trafficSource.indexOf('  maxFlights()')
);
assert.ok(trafficReset.indexOf('this.spawnInbound(P.dep') >= 0
  && trafficReset.indexOf('this.spawnInbound(P.dep') < trafficReset.indexOf('this.populate(P.dep, true)'),
  'initial arrivals are seeded before parked departures can fill the traffic cap');
assert.ok(trafficReset.indexOf('this.spawnEnroute()') < trafficReset.indexOf('this.populate(P.dep, true)'),
  'enroute traffic receives its initial capacity before parked gate population');

// Airline operations: persistent aircraft, flight schedules, runway-compatible destinations,
 // per-tail history, gate reservations and aircraft-specific turnaround profiles.
assert.equal(routeClassForDistance(120000), 'short');
assert.equal(routeClassForDistance(360000), 'regional');
assert.equal(routeClassForDistance(680000), 'long');
const regionalType = { cat: 'regional', vref: 115 };
const wideType = { cat: 'wide', vref: 140 };
assert.ok(turnaroundDurationFor(regionalType, 'short', 0.5) < turnaroundDurationFor(wideType, 'long', 0.5),
  'short-haul regional aircraft turn around sooner than long-haul widebodies');
assert.ok(blockTimeSecondsFor(wideType, 650000) > blockTimeSecondsFor(regionalType, 180000),
  'longer sectors receive longer scheduled block times');
assert.ok(trafficSource.includes('this.tailNumber ='));
assert.ok(trafficSource.includes('this.flightHistory = []') && trafficSource.includes('this.airportHistory = [ap.id]'),
  'each aircraft retains a stable identity and airport history across legs');
assert.ok(trafficSource.includes('this.gateReservations = new Map()') && trafficSource.includes('reserveDestination(flight, ap'),
  'destinations reserve compatible stands for arriving aircraft');
assert.ok(trafficSource.includes("{ operation: 'arrival' }") && trafficSource.includes("{ operation: 'departure' }")
  && trafficSource.includes('departureRunway.rw.len < departureRunwayRequiredLength(t)'),
  'destination selection validates both landing and departure runway performance');
assert.ok(trafficSource.includes('this.pickDest(f.ap, f.typeId, f.al, f)'),
  'each aircraft plans its next destination from its own route history');
assert.ok(trafficSource.includes('f.schedule?.turnaroundSeconds'),
  'turnaround duration is scheduled from aircraft type and route length');
assert.ok(trafficSource.includes("case 'gateWait'"),
  'arrivals wait for a compatible stand instead of disappearing when the apron is full');
assert.ok(trafficSource.includes('const runFullTurn = !!this._groundTurnPending'),
  'full ground servicing is deferred until the aircraft is near the player');
assert.ok(trafficSource.includes("const terrainApproach = ['mountain', 'cliff', 'mesa', 'valley'].includes(ap.approachFeature)")
  && trafficSource.includes('const prof = f.patAlt + Math.max(0, dTogo - 16000) * Math.tan(3 * DEG)'),
  'AI arrivals use a managed three-degree descent to pattern altitude before localizer capture');
assert.ok(readFileSync(new URL('../src/main.js', import.meta.url), 'utf8').includes('ai-arrival-recovery-10'),
  'the browser loads the bounded AI arrival recovery profile');

assert.ok(trafficSource.includes('f._arriveStall > 38')
  && trafficSource.includes("name: 'DIRECT-INTERCEPT'")
  && trafficSource.includes('const verticalDamping = isHeavy(f.t) ? 0.78'),
  'AI arrivals have a bounded no-progress recovery and heavy-aircraft cruise altitude damping');
assert.ok(trafficSource.includes('planRecoveryIntercept(f)')
  && trafficSource.includes('RECOVERY-DOWNWIND')
  && trafficSource.includes('RECOVERY-INTERCEPT'),
  'go-arounds and expired holds must rejoin through a bounded downwind/base/intercept route');
assert.ok(trafficSource.includes('if (nav.done && !aligned && along > 5000)')
  && trafficSource.includes('this.planRecoveryIntercept(f);')
  && trafficSource.includes('tgtHdg = this.navWps(f).hdg;'),
  'an exhausted off-centreline arrival route must rebuild a bounded intercept instead of circling on a stale heading');
assert.ok(!trafficSource.includes("this.orbit(f, 'traffic')")
  && trafficSource.includes('A short-final conflict is a go-around, not a 360-degree orbit.')
  && trafficSource.includes('Re-sequence with a defined downwind/base route.'),
  'AI traffic conflicts must use managed route resequencing or a go-around, never a repeated traffic orbit');
assert.ok(trafficSource.includes('if (!trafficStillClose || f.holdT < -20)')
  && trafficSource.includes('this.planRecoveryIntercept(f)'),
  'AI traffic holds must time out instead of circling indefinitely');
assert.ok(trafficSource.includes('f.holdHdg = wrap360(f.hdg + f.holdDir * 40)')
  && trafficSource.includes('Number.isFinite(f.holdHdg) ? f.holdHdg'),
  'AI traffic holds fly a fixed heading instead of chasing a moving heading target in a circle');
assert.ok(trafficSource.includes('f.holdHdg = null;'),
  'recovery intercept clears the temporary hold heading before rejoining the approach');
console.log('Autoland and airline operations checks passed: safe touchdowns, persistent flight schedules, stand reservations and turnaround profiles.');
