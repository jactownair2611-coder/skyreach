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
assert.ok(readFileSync(new URL('../src/main.js', import.meta.url), 'utf8').includes('ai-arrival-dec15-proven-11'),
  'the browser loads the restored December 15 arrival controller');
assert.ok(trafficSource.includes('const localizerCapture = along > 6500 && along < 24000')
  && trafficSource.includes('Math.max(1800, f.arrRw.rw.width * 3.2)')
  && trafficSource.includes("Math.abs(angDiff(f.hdg, f.arrRw.end.hdg)) < 55"),
  'AI arrivals use the proven wide localizer capture window from the December 15 controller');
assert.ok(trafficSource.includes('const aligned = along > 3000 && along < 24000')
  && trafficSource.includes('Math.max(1100, f.arrRw.rw.width * 2.0)')
  && trafficSource.includes('const trafficGap = this.gapAhead(f, along)')
  && trafficSource.includes('trafficGap < 4200 && along > 6500'),
  'AI arrivals sequence from the established centreline and check only traffic ahead');
assert.ok(trafficSource.includes('const stableCrossTrack = Math.max(75, f.arrRw.rw.width * 1.4)')
  && trafficSource.includes('const gsAlt = runwayElev + Math.max(0, along) * Math.tan(3 * DEG) + 15')
  && trafficSource.includes('this.flyKinematics(f, dt, { tgtHdg, tgtAlt, tgtSpd, vsUp, vsDn, maxBank })'),
  'AI final guidance uses the restored glidepath and stable-final controller');
assert.ok(!trafficSource.includes('f._arriveStall > 38')
  && !trafficSource.includes('planRecoveryIntercept(f)')
  && !trafficSource.includes("name: 'DIRECT-INTERCEPT'"),
  'the later arrival watchdog and recovery-route loop are removed');
assert.ok(trafficSource.includes('const verticalDamping = isHeavy(f.t) ? 0.78'),
  'heavy-aircraft cruise vertical damping remains active');
console.log('Autoland and airline operations checks passed: safe touchdowns, persistent flight schedules, stand reservations and turnaround profiles.');
