import { AIRLINES, TYPES, fleetForAirline, aircraftIdFor, liveriesFor } from '../src/aircraft/types.js';
import { AIRPORTS, CITIES, WORLD, FELLIA, coastDist } from '../src/world/geography.js';
import { headingVec } from '../src/core/math.js';
import { CITY_TRAFFIC_FLEET, chooseCityVehicle, cityTrafficDemand, cityTrafficSpeed } from '../src/world/roadTraffic.js';
import { taxiPath, holdNodeForEnd, runwayEntryPath } from '../src/world/airportLayout.js';
import { runwayFrame, runwayPoint, inboundApproachPoint } from '../src/ai/arrivalGeometry.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { QUALITY, detectTier } from '../src/core/quality.js';

const trafficSource = readFileSync(new URL('../src/ai/traffic.js', import.meta.url), 'utf8');


assert.equal(QUALITY.length, 4, 'all four graphics presets should be present');
assert.equal(QUALITY[0].name, 'Performance');
assert.equal(QUALITY[0].pr, 0.55);
assert.equal(QUALITY[0].prMin, 0.35);
assert.equal(QUALITY[0].shadows, false);
assert.equal(QUALITY[0].aiMaxFlights?.[0], 0);
assert.deepEqual(QUALITY.map((preset) => preset.cars), [220, 480, 900, 1200],
  'city traffic budgets increase across presets while keeping a laptop-safe first tier');

function withDevice(gpu, userAgent = 'Windows', deviceMemory = 16, hardwareConcurrency = 8) {
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { userAgent, deviceMemory, hardwareConcurrency }
  });
  return detectTier(gpu);
}

assert.equal(withDevice('Intel UHD Graphics'), 0);
assert.equal(withDevice('SwiftShader'), 0);
assert.equal(withDevice('unknown GPU', 'CrOS x86_64'), 0);
assert.equal(withDevice('unknown GPU', 'Windows', 4, 4), 0);
assert.equal(withDevice('NVIDIA GeForce GTX 1650'), 2);
assert.equal(withDevice('NVIDIA GeForce RTX 4070'), 3);

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
assert.ok(html.includes('<option value="1" selected>Light</option>'), 'default airport traffic is light');
assert.match(html, /<select id="mGfx">[\s\S]*?<option value="0" selected>Performance/);
assert.ok(html.includes('<option value="60" selected>60x</option>'), 'day/night cycle starts at an accelerated but controllable rate');
assert.doesNotMatch(html, /globe/i, 'globe picker should not return to the menu');
assert.doesNotMatch(main, /GlobeMap|globe/i, 'main runtime should not load the globe picker');
assert.ok(main.includes("import\\s*\\(\\s*"), 'loader rewrites dynamic imports before loading the blob module');
assert.ok(main.includes("\\.{1,2}\\/"), 'loader rewrites both ./ and ../ relative module paths');

console.log('Pre-globe laptop performance baseline checks passed.');
assert.equal(AIRLINES.length, 63, 'include five Fellia-based passenger and cargo carriers');
assert.equal(new Set(AIRLINES.map((a) => a.id)).size, AIRLINES.length, 'airline IDs must be unique');
assert.equal(AIRPORTS.length, 47, 'include Sarlo and seven Fellia airports; Halcyon Bay Intl was intentionally removed');
assert.equal(CITIES.length, 43, 'include Sarlo and seven Fellia cities and towns');
assert.ok(WORLD.x1 > 740000, 'extend the existing world bounds to include Fellia');
for (const id of ['A318','A19N','A321','A338','A345','A35U','B778','B735','BCS1','E75E','E90E','E95E','AT46','CRJ5','RJ70','RJ85','RJ100','A30F','A31F','A21F','A332F','B738F','B752F','B744F','B762F','M11F','AT76F']) {
  assert.ok(TYPES[id], 'missing aircraft variant ' + id);
}
for (const airline of AIRLINES) {
  const fleet = fleetForAirline(airline.id);
  assert.ok(fleet.length > 0, airline.id + ' must have a non-empty fleet');
  for (const id of fleet) assert.ok(TYPES[id], airline.id + ' references unknown aircraft ' + id);
}
assert.ok(fleetForAirline('AER').includes('A343'));
for (const id of ['RJ70','RJ85','RJ100']) {
  assert.equal(TYPES[id].maker, 'Avro', id + ' manufacturer');
  assert.equal(TYPES[id].engines.n, 4, id + ' four-engine configuration');
  assert.equal(TYPES[id].engines.type, 'turbofan', id + ' turbofan configuration');
  assert.equal(TYPES[id].wingtip, 'none', id + ' should have clean, unwingleted tips');
  assert.equal(TYPES[id].htail.ttail, true, id + ' T-tail');
}
assert.equal(TYPES.M11F.engines.type, 'trijet', 'MD-11F should use a dedicated three-engine layout');
assert.equal(TYPES.M11F.engines.pos.length, 1, 'MD-11F should have one under-wing engine station per side');
assert.ok(TYPES.M11F.engines.tailS > 0.7, 'MD-11F third engine should sit in the tail root');
assert.ok(TYPES.RJ70.L < TYPES.RJ85.L && TYPES.RJ85.L < TYPES.RJ100.L, 'RJ family lengths should increase');
for (const id of ['RJ70', 'RJ85', 'RJ100']) {
  assert.equal(TYPES[id].highWing, true, id + ' must use the real Avro high-wing layout');
  assert.equal(TYPES[id].wingZ, 0.92, id + ' wing root should meet the upper fuselage');
  assert.equal(TYPES[id].gear.type, 'fuselage', id + ' main gear should use fuselage-side mountings');
  assert.equal(TYPES[id].gear.track, 4.72, id + ' main-gear track');
  assert.equal(TYPES[id].gear.wb, 11.2, id + ' main-gear wheelbase');
}
assert.ok(fleetForAirline('SBR').includes('RJ85'), 'SkyBridge Regional should operate the Avro RJ family');
for (const id of ['AER50','MRDRET','CSTSEA','SOLSOL','SBR75']) {
  const special = AIRLINES.find((airline) => airline.id === id);
  assert.ok(special?.special && special.fleet.length, id + ' should be selectable as a special livery');
}
assert.ok(fleetForAirline('AER').includes('A388'), 'Aerisia Airways must operate the A380');
assert.ok(fleetForAirline('SOL').includes('A388'), 'Solaria Airlines must operate the A380');
assert.equal(TYPES.A388.span, 79.75);
assert.equal(TYPES.A388.wingtip, 'a330', 'A380 should use its original pre-experiment wingtip profile');
const hubAirports = AIRPORTS.filter((airport) => airport.size === 'hub');
assert.ok(hubAirports.length >= 2, 'the airport network must retain multiple hubs');
for (const airport of hubAirports) {
  const superStands = airport.gates.filter((gate) => gate.superHeavy && gate.jetbridge);
  assert.ok(superStands.length >= 2, airport.id + ' needs multiple bridged A380 stands');
  assert.ok(superStands.every((gate) => gate.maxSpan >= TYPES.A388.span + 7),
    airport.id + ' A380 stands need sufficient wingspan clearance');
  assert.ok(airport.validation?.standClearanceOK, airport.id + ' super-heavy stands must remain separated');
}
assert.ok(fleetForAirline('AFR').every((id) => TYPES[id].cargo));
assert.ok(liveriesFor(TYPES.A332F).every((a) => a.cargo));
assert.ok(liveriesFor(TYPES.A21N).every((a) => !a.cargo && !a.private));
assert.equal(aircraftIdFor(TYPES.B752F), 'B752F');


const fellia = AIRPORTS.filter((airport) => airport.fellia);
assert.equal(fellia.length, 7, 'Fellia contains four international and three smaller airports');
assert.equal(CITIES.filter((city) => city.fellia).length, 8, 'Fellia includes four coastal cities, three desert towns and Saba Point');
assert.ok(coastDist(FELLIA.x, FELLIA.z) > 0, 'Fellia central basin is land');
for (const id of ['FLCH','FLSU','FLBP','FLAZ','FLDN','FLWS','FLSB']) {
  const airport = AIRPORTS.find((item) => item.id === id);
  assert.ok(airport && airport.validation?.connected, id + ' must have a connected taxiway network');
}
assert.equal(AIRPORTS.find((item) => item.id === 'FLCH').runways.length, 3);
assert.equal(AIRPORTS.find((item) => item.id === 'FLSU').runways.length, 2);
assert.equal(AIRPORTS.find((item) => item.id === 'FLBP').approachFeature, 'beach');
assert.equal(AIRPORTS.find((item) => item.id === 'FLBP').approachEnd, 1);
assert.equal(AIRPORTS.find((item) => item.id === 'FLAZ').runways.length, 4);
const saba = AIRPORTS.find((item) => item.id === 'FLSB');
assert.deepEqual(saba.allowedAircraftIds, ['DHC6']);
assert.deepEqual(saba.allowedAircraftCategories, ['ga']);
assert.equal(saba.runways[0].len, 620);
assert.equal(AIRPORTS.find((item) => item.id === 'FLDN').size, 'small');
assert.equal(AIRPORTS.find((item) => item.id === 'FLWS').size, 'small');
assert.ok(AIRLINES.some((airline) => airline.id === 'FEL'));
assert.ok(AIRLINES.some((airline) => airline.id === 'FLC' && airline.cargo));
for (const id of ['FEL','PCO','DUN','AZB','FLC']) assert.ok(AIRLINES.find((airline) => airline.id === id)?.fleet?.length);
assert.ok(trafficSource.includes("FEL:['FLCH','FLSU','FLBP']"));

// Arrival coordinate transforms must preserve positive along and centreline cross-track.
const testAxisHeading = 175 * Math.PI / 180;
const testThr = { x: 1234, z: -5678 };
const testDir = headingVec(175);
const testEnd = { thr: testThr, far: { x: testThr.x + testDir.x * 3200, z: testThr.z + testDir.z * 3200 }, hdg: 175 };
const inboundPoint = inboundApproachPoint(testEnd, 36000);
const inboundFrame = runwayFrame(testEnd, inboundPoint.x, inboundPoint.z);
assert.ok(Math.abs(inboundFrame.along - 36000) < 1e-6);
assert.ok(Math.abs(inboundFrame.cross) < 1e-6);
const rightOffset = runwayPoint(testEnd, 12000, 850);
const rightFrame = runwayFrame(testEnd, rightOffset.x, rightOffset.z);
assert.ok(Math.abs(rightFrame.along - 12000) < 1e-6);
assert.ok(Math.abs(rightFrame.cross - 850) < 1e-6);

// ATR 42-600 must not retain the longer ATR 72's fuselage and undercarriage stations.
const atr42 = TYPES.AT46;
assert.equal(atr42.L, 22.67);
assert.equal(atr42.span, 24.57);
assert.equal(atr42.height, 7.59);
assert.equal(atr42.D, 2.865);
assert.equal(atr42.wingArea, 54.5);
assert.equal(atr42.gear.wb, 8.78);
assert.equal(atr42.gear.track, 4.10);
assert.equal(atr42.engines.propD, 3.93);
assert.equal(atr42.engines.pos[0], 0.33);
assert.equal(atr42.windows.s1, 17.1);
assert.equal(atr42.doors.find((door) => door.name === 'R1')?.s, 18.1);
assert.equal(atr42.doors.find((door) => door.name === 'L1'), undefined);
assert.notEqual(atr42.gear.wb, TYPES.AT76.gear.wb);

const sarlo = AIRPORTS.find((airport) => airport.id === 'SARL');
assert.ok(sarlo, 'Sarlo International must exist');
assert.equal(sarlo.size, 'regional', 'Sarlo is a regional-size airport, not a super-heavy hub');
assert.equal(sarlo.runways.length, 2, 'Sarlo should have two close parallel runways');
assert.deepEqual(sarlo.runways.map((runway) => runway.len), [1964, 1680], 'Sarlo restores its two shorter parallel runways');
assert.ok(sarlo.runways.every((runway) => runway.rapidExitNodes.length > 0), 'both Sarlo runways retain quick exits');
assert.equal(sarlo.maxAircraftSpan, 51.92);
assert.equal(sarlo.maxAircraftLength, 61.37);
assert.ok(sarlo.gates.every((gate) => !gate.superHeavy), 'Sarlo has no A380 / Code-F stands');
assert.ok(sarlo.validation?.connected, 'Sarlo taxi graph must be connected');
assert.ok(!sarlo.gates.some((gate) => gate.maxSpan >= 60), 'Sarlo gates must not be oversized');
assert.ok(sarlo.validation?.connected, 'Sarlo taxi graph must be connected');
const brightwater = AIRPORTS.find((airport) => airport.id === 'SBWT');
assert.ok(brightwater, 'Brightwater airport must exist');
assert.equal(brightwater.runways.length, 2);
const bwU = headingVec(brightwater.H), bwV = headingVec(brightwater.H + 90);
const toBrightwaterFrame = (point) => {
  const dx = point.x - brightwater.C.x, dz = point.z - brightwater.C.z;
  return { u: dx * bwU.x + dz * bwU.z, v: dx * bwV.x + dz * bwV.z };
};
const terminalBounds = brightwater.terminal;
const overlapsBrightwaterTerminal = (point, margin = 32) => {
  const p = toBrightwaterFrame(point);
  return p.u >= terminalBounds.u0 - margin && p.u <= terminalBounds.u1 + margin
    && p.v >= terminalBounds.v0 - margin && p.v <= terminalBounds.v1 + margin;
};
const secondaryRunway = brightwater.runways[1];
for (let i = 0; i <= 80; i++) {
  const along = -secondaryRunway.len / 2 + secondaryRunway.len * i / 80;
  for (const across of [-secondaryRunway.width / 2, 0, secondaryRunway.width / 2]) {
    assert.ok(!overlapsBrightwaterTerminal(secondaryRunway.point(along, across), 24),
      'Brightwater secondary runway must clear its terminal');
  }
}
for (const edge of brightwater.edges.filter((edge) => edge.name === 'B' && edge.kind === 'twy')) {
  const a = brightwater.nodes[edge.a], b = brightwater.nodes[edge.b];
  for (let i = 0; i <= 20; i++) {
    const t = i / 20;
    const point = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
    assert.ok(!overlapsBrightwaterTerminal(point, 42), 'Brightwater B taxiway must clear its terminal');
  }
}
let bwRunwayIntersection = null;
for (let i = 0; i <= 200; i++) {
  const along = -secondaryRunway.len / 2 + secondaryRunway.len * i / 200;
  const point = toBrightwaterFrame(secondaryRunway.point(along, 0));
  if (!bwRunwayIntersection || Math.abs(point.v) < Math.abs(bwRunwayIntersection.v)) bwRunwayIntersection = point;
}
assert.ok(Math.abs(bwRunwayIntersection.v) < 20, 'Brightwater crossing runway must intersect the primary runway centreline');
assert.ok(Math.abs(bwRunwayIntersection.u) < brightwater.runways[0].len / 2 - 50, 'Brightwater runway intersection must remain within the primary runway pavement');

const rapidExitAirportIds = new Set(['SPMI', 'SHBY', 'SNGT', 'SOLM', 'FLCH', 'SARL']);
for (const airport of AIRPORTS) {
  for (const runway of airport.runways) {
    if (rapidExitAirportIds.has(airport.id)) {
      assert.ok(runway.rapidExitNodes?.length >= 6, airport.id + ' ' + runway.id + ' has bidirectional rapid exits');
    } else {
      assert.equal(runway.rapidExitNodes?.length || 0, 0, airport.id + ' ' + runway.id + ' should use conventional exits');
      assert.ok(runway.exitNodes?.some((exit) => !exit.rapid), airport.id + ' ' + runway.id + ' retains conventional runway exits');
    }
    for (const exit of runway.exitNodes || []) {
      assert.equal(exit.runwayNode.kind, 'runway');
      assert.equal(exit.exitNode.kind, exit.rapid ? 'exit' : 'hold');
      assert.equal(exit.taxiNode.kind, 'twy');
      if (exit.rapid && exit.pathNodes?.length) {
        assert.equal(exit.pathNodes[0].id, exit.runwayNode.id);
        assert.equal(exit.pathNodes.at(-1).id, exit.taxiNode.id);
        for (let i = 1; i < exit.pathNodes.length; i++) {
          const from = exit.pathNodes[i - 1], to = exit.pathNodes[i];
          assert.ok(airport.edges.some((edge) => edge.a === from.id && edge.b === to.id),
            airport.id + ' rapid exit has a paved curved segment ' + i);
        }
      } else {
        assert.ok(airport.edges.some((edge) => edge.kind === 'conn'
          && ((edge.a === exit.runwayNode.id && edge.b === exit.exitNode.id)
            || (edge.b === exit.runwayNode.id && edge.a === exit.exitNode.id))),
        airport.id + ' conventional exit has a paved runway connection');
      }
    }
  }
  assert.ok(airport.validation?.connected, airport.id + ' taxi graph connected');
  assert.ok(airport.validation?.standClearanceOK, airport.id + ' gate stand clearance');
  assert.ok(airport.validation?.taxiwaySeparationOK, airport.id + ' taxiway separation');
}

// Every airport's initial AI taxi-out spawn must start at its assigned gate's
// connected apron lane node and have a valid graph route to a runway hold point.
for (const airport of AIRPORTS) {
  const gate = airport.gates.find((item) => !item.cargo) || airport.gates[0];
  assert.ok(gate, airport.id + ' has an AI-usable gate');
  const lane = airport.nodes[gate.laneNode];
  assert.equal(lane?.kind, 'lane', airport.id + ' gate has an apron lane node');
  const hold = holdNodeForEnd(airport, airport.runways[0], 0);
  const route = hold && taxiPath(airport, lane.id, hold.id);
  assert.ok(route && route.path.length >= 3, airport.id + ' gate lane connects to a runway hold');
  assert.equal(route.path[0].id, lane.id, airport.id + ' taxi route begins at the gate lane node');
  const firstTaxiwayIndex = route.path.findIndex((node, index) => index > 0 && node.kind === 'twy');
  assert.ok(firstTaxiwayIndex > 0 && firstTaxiwayIndex < route.path.length - 1,
    airport.id + ' initial taxi-out can begin on a paved taxiway node');
}

// Each runway lineup must follow the actual paved connector from its hold point,
// then continue along the selected runway centreline. This prevents the old
// direct hold-to-runway shortcut that crossed grass diagonally.
for (const airport of AIRPORTS) {
  for (const runway of airport.runways) {
    for (const endIdx of [0, 1]) {
      const hold = holdNodeForEnd(airport, runway, endIdx);
      assert.ok(hold, airport.id + ' ' + runway.id + ' has a hold point for end ' + endIdx);
      const entry = runwayEntryPath(airport, runway, endIdx, hold, 140);
      assert.ok(entry && entry.length === 3, airport.id + ' ' + runway.id + ' has a connected runway-entry path');
      const entryNode = airport.nodes[entry[0].id];
      assert.equal(entryNode?.kind, 'runway', airport.id + ' lineup begins at the runway node');
      const hasPavedConnector = airport.edges.some((edge) => edge.kind === 'conn'
        && ((edge.a === hold.id && edge.b === entryNode.id)
          || (edge.b === hold.id && edge.a === entryNode.id)));
      assert.ok(hasPavedConnector, airport.id + ' lineup first leg uses a paved connector');
      const end = runway.ends[endIdx], axis = headingVec(end.hdg);
      const along = (p) => (p.x - end.thr.x) * axis.x + (p.z - end.thr.z) * axis.z;
      const cross = (p) => (p.x - end.thr.x) * -axis.z + (p.z - end.thr.z) * axis.x;
      assert.ok(along(entry[1]) > along(entry[0]), airport.id + ' lineup turns forward onto runway');
      assert.ok(Math.abs(cross(entry[1])) < 1e-5 && Math.abs(cross(entry[2])) < 1e-5,
        airport.id + ' lineup follow-on points stay on runway centreline');
      assert.ok(along(entry[2]) > along(entry[1]), airport.id + ' lineup centreline points progress toward runway');
    }
  }
}

// City road traffic includes a varied passenger and service fleet while keeping
// the simulation instanced and bounded for lower-end graphics presets.
const trafficIds = new Set(CITY_TRAFFIC_FLEET.map((vehicle) => vehicle.id));
for (const id of [
  'sedan', 'suv', 'pickup', 'taxi', 'panelVan', 'deliveryVan',
  'cityBus', 'schoolBus', 'coachBus', 'boxTruck', 'semiTrailer',
  'fireEngine', 'policeSUV', 'ambulance'
]) assert.ok(trafficIds.has(id), 'city traffic fleet must include ' + id);
assert.equal(trafficIds.size, CITY_TRAFFIC_FLEET.length, 'city traffic vehicle IDs must be unique');
for (const vehicle of CITY_TRAFFIC_FLEET) {
  assert.ok(vehicle.weight > 0 && vehicle.speed > 0, vehicle.id + ' has valid spawn weight and speed');
  assert.ok(vehicle.length >= 4 && vehicle.width >= 1.7 && vehicle.height >= 1.5,
    vehicle.id + ' has plausible road-vehicle dimensions');
  assert.ok(vehicle.parts.length >= 2 && vehicle.wheelX.length >= 2,
    vehicle.id + ' has body, cab and wheel geometry');
  assert.ok(vehicle.palette.length > 0, vehicle.id + ' has a paint palette');
}
assert.equal(chooseCityVehicle({ w: 9 }, () => 0).id, 'sedan');
assert.equal(chooseCityVehicle({ w: 24, hw: true }, () => 0.85).id, 'semiTrailer',
  'highway traffic weighting should favour heavy freight');
assert.equal(cityTrafficDemand(720, 100), 10);
assert.equal(cityTrafficDemand(72000, 60), 60);
assert.ok(cityTrafficSpeed(CITY_TRAFFIC_FLEET.find((vehicle) => vehicle.id === 'semiTrailer'), 28)
  < cityTrafficSpeed(CITY_TRAFFIC_FLEET.find((vehicle) => vehicle.id === 'sedan'), 28),
  'trucks should travel slower than cars');
assert.ok(cityTrafficSpeed(CITY_TRAFFIC_FLEET[0], 16, 6)
  < cityTrafficSpeed(CITY_TRAFFIC_FLEET[0], 16, 100),
  'traffic should slow behind a close vehicle');
const airportsSource = readFileSync(new URL('../src/world/airports.js', import.meta.url), 'utf8');
assert.ok(airportsSource.includes("'four-intersecting', 'midway'"), 'Midway-style runway crossings should clip edge markings cleanly');
const citiesSource = readFileSync(new URL('../src/world/cities.js', import.meta.url), 'utf8');
const modelSource = readFileSync(new URL('../src/aircraft/model.js', import.meta.url), 'utf8');
const typesSource = readFileSync(new URL('../src/aircraft/types.js', import.meta.url), 'utf8');
const visualSource = readFileSync(new URL('../src/sim/visualSync.js', import.meta.url), 'utf8');
const qualitySource = readFileSync(new URL('../src/core/quality.js', import.meta.url), 'utf8');
const weatherSource = readFileSync(new URL('../src/world/weather.js', import.meta.url), 'utf8');
const skySource = readFileSync(new URL('../src/world/sky.js', import.meta.url), 'utf8');
const geographySource = readFileSync(new URL('../src/world/geography.js', import.meta.url), 'utf8');
const lightPoolsSource = readFileSync(new URL('../src/world/lightPools.js', import.meta.url), 'utf8');
const liverySource = readFileSync(new URL('../src/aircraft/livery.js', import.meta.url), 'utf8');
assert.ok(airportsSource.includes('async build(ap)'));
assert.match(citiesSource, /city-school/);
assert.match(citiesSource, /city-hospital/);
assert.match(citiesSource, /cityStreamInterval/);
assert.ok(citiesSource.includes('CITY_TRAFFIC_FLEET'), 'cities should use the varied shared road-traffic fleet');
assert.ok(citiesSource.includes("name: 'airport-access-road'"), 'city roads should connect to each airport terminal');
assert.ok(citiesSource.includes('ap.terminal.v1 + 28'), 'airport access roads should reach the terminal landside entrance');
assert.ok(citiesSource.includes('protectedCrossing'), 'airport access roads must stay outside runway/taxiway reserve');
assert.ok(citiesSource.includes('allowAirportAccess'), 'only validated terminal-frontage roads may enter airport bounds');
assert.ok(citiesSource.includes('this.emergencyLights'), 'emergency vehicles should have visible roof flashers');
assert.ok(citiesSource.includes('cityTrafficDemand(this.nearLen, this.limit, 28 / trafficFactor)')
  && citiesSource.includes('cityTrafficTimeFactor(night)'), 'city traffic should use a denser, bounded day/night-adjusted road-density target');
assert.deepEqual(QUALITY.map((preset) => preset.cars), [220, 480, 900, 1200],
  'traffic budgets should rise across quality presets while retaining a bounded laptop setting');
assert.match(modelSource, /wing-cloud-flythrough/);
assert.match(visualSource, /cloudFlowSpeed/);
assert.match(trafficSource, /eligibleAirlinesFor/);
assert.ok(trafficSource.includes('function pickTrafficType'), 'AI widebody selection must be weighted');
assert.ok(trafficSource.includes('seedA380') && trafficSource.includes('gate.superHeavy'),
  'AI must seed A380s on Code-F stands');
assert.ok(trafficSource.includes('const gates = this.freeGates(candidate, typeId, flight?.id || null);')
  && trafficSource.includes('if (!gates.length) continue;')
  && trafficSource.includes('fitsGate(g, ap, typeId)'),
  'AI routes must target airports with compatible, unreserved free gates');
assert.ok(trafficSource.includes("bestRunwayEnd(candidate, wx.windDir, wx.windSpd, t, { operation: 'arrival' })"),
  'AI routes must only target airports with a compatible landing runway');
assert.ok(trafficSource.includes('inboundApproachPoint(approachRunway.end, approachDistance)'), 'AI inbound flights should start on the selected runway extended centreline');
assert.ok(trafficSource.includes('this.arrivalSetup(f, approachRunway)'), 'spawned arrivals should plan against the runway they were positioned for');
assert.ok(trafficSource.includes('const localizerCapture = along > 7000 && along < 26000')
  && trafficSource.includes('const aligned = along > 4000 && along < 24000'),
  'AI arrivals should capture and establish final inside a bounded runway-centreline corridor');
assert.ok(trafficSource.includes('Math.max(250, f.arrRw.rw.width * 0.85)')
  && trafficSource.includes('Math.abs(angDiff(f.hdg, f.arrRw.end.hdg)) < 15'),
  'AI must be close to the runway centreline and heading before declaring final');
assert.ok(trafficSource.includes('const stableCrossTrack = Math.max(75, f.arrRw.rw.width * 1.4'),
  'final stability limits should tighten toward the threshold');
assert.ok(trafficSource.includes('function gateEnvelopeOverlaps')
  && trafficSource.includes('gateEnvelopeOverlaps(g, typeId, otherGate, other.typeId)'),
  'AI gate assignments must prevent aircraft physical envelopes from overlapping');
assert.ok(trafficSource.includes('export function eligibleAirlinesFor'));
assert.ok(trafficSource.includes('airline.fleet?.includes(typeId)'));
assert.ok(trafficSource.includes('this.primeInitialTaxi(f)'));
assert.match(trafficSource, /const lane = f\.ap\.nodes\[f\.gate\.laneNode\]/);
assert.match(trafficSource, /node\.kind === 'twy'/);
assert.match(trafficSource, /this\.nodesToPts\(f\.ap, tp\.path\)\.slice\(startIndex \+ 1\)/);
assert.ok(trafficSource.includes('runwayEntryPath(f.ap, r.rw, r.endIdx, f.holdNode, runwayStart)'),
  'AI lineup must follow the graph-connected hold-to-runway connector');
assert.ok(trafficSource.includes('f.path = entryPath'), 'AI lineup should use the validated runway-entry path');
assert.ok(trafficSource.includes("['A319', 'A320'].includes(typeId)"));
assert.ok(trafficSource.includes("wingtip: wingtipProfile"));
// Fleet winglet restoration regression: use the original aircraft-family profiles,
// while preserving every existing raked/raked787 wingtip exactly.
assert.ok(modelSource.includes("sharklet: { r: 0.55, cant: 8, h: t.wingtipH, sw: 38, ct: 0.42 }"));
assert.ok(modelSource.includes("blended: { r: 1.0, cant: 18, h: t.wingtipH, sw: 42, ct: 0.3 }"));
assert.ok(modelSource.includes("scimitar: { r: 0.22, cant: 14, h: t.wingtipH, sw: 50, ct: 0.2 }"));
assert.ok(modelSource.includes("function wingtipLowerStations(t, tip, side)"));
assert.ok(modelSource.includes("if (type === 'raked' || type === 'raked787')"));
assert.ok(modelSource.includes("const extra = Number.isFinite(t.rakedSweepDeg)"));
assert.ok(!modelSource.includes("a321neoSharkletStations"));
assert.ok(!modelSource.includes("A321NEO_SHARKLET_DIMENSIONS"));
assert.equal(TYPES.A20N.wingtip, 'sharklet');
assert.equal(TYPES.A21N.wingtip, 'sharklet');
assert.equal(TYPES.A319.wingtip, 'sharklet');
assert.equal(TYPES.B738.wingtip, 'blended');
assert.equal(TYPES.B38M.wingtip, 'scimitar');
assert.equal(TYPES.B39M.wingtip, 'scimitar');
assert.equal(TYPES.A333.wingtip, 'a330');
assert.equal(TYPES.A359.wingtip, 'raked');
assert.equal(TYPES.A35K.wingtip, 'raked');
assert.equal(TYPES.B789.wingtip, 'raked787');
assert.equal(TYPES.MD82.wingtip, 'none');
assert.ok(modelSource.includes('const tipExt = (t.wingtip === \'none\' || raked) ? 0 : 0.3;'));
assert.ok(modelSource.includes('const yRoot = t.highWing ? Hh * 0.92'),
  'high-wing aircraft should mount the wing near the fuselage crown');
assert.ok(modelSource.includes("t.engines.type === 'trijet' ? 3"),
  'MD-11F engine state should have exactly three channels');
assert.ok(modelSource.includes("const n = engineCount(t)"),
  'engine animation arrays should follow the aircraft engine-count helper');
assert.ok(modelSource.includes("e.type === 'trijet'"),
  'MD-11F should build two wing engines and one centreline tail engine');
assert.ok(modelSource.includes("engines.type === 'trijet' ? 3"),
  'MD-11F engine animation state should contain exactly three channels');
assert.ok(modelSource.includes("tailEng.group.position.set(tailX, tailY, 0)"),
  'MD-11F third engine should be mounted on the fuselage centreline at the tail');
assert.ok(modelSource.includes("gr.type === 'fuselage'"),
  'Avro RJ main gear should use fuselage-side fairings and attachment points');
assert.ok(modelSource.includes('engineCowlTexture(al)'), 'commercial engines should receive airline paint');
assert.ok(liverySource.includes('export function wingletTexture(al)') && liverySource.includes('export function engineCowlTexture(al)'),
  'wingtip and engine artwork functions should be present');
assert.ok(trafficSource.includes("f.state = 'taxiOut'"));
assert.ok(fleetForAirline('SBR').includes('AT46'));
assert.ok(!fleetForAirline('AER').includes('AT46'));
assert.ok(new Set(AIRLINES.map((airline) => airline.fleet.join(','))).size > 12, 'airlines must have distinct fleet lists');
assert.ok(citiesSource.includes('Suburban walk-up apartments'));
assert.ok(citiesSource.includes('one to three visible storeys'));
assert.ok(citiesSource.includes('const panes = []'));
assert.ok(weatherSource.includes('cloudDrift'));
assert.ok(weatherSource.includes('Independent low, mid and high altitude decks'), 'weather should render separate low, mid and high cloud layers');
assert.ok(trafficSource.includes('this.rotateVariation = (R() - 0.5) * 8.0'), 'same-type departures should vary their rotation point');
assert.ok(weatherSource.includes('this.windAt(camPos.x, cloudLevel'));
assert.ok(skySource.includes('moonLight'));
assert.ok(skySource.includes('cloudShadow'));
assert.doesNotMatch(geographySource, /export const CONTINENTS|EARTH_RADIUS/);
assert.ok(citiesSource.includes('createGroundPoolMesh'), 'road traffic should use instanced ground-light pools');
assert.ok(citiesSource.includes('this.groundLights') && citiesSource.includes('this.emergencyGroundLights'),
  'car headlights, taillights and emergency beacons should spill onto the road');
assert.ok(modelSource.includes('_groundLightPools()') && modelSource.includes('heightAt('),
  'player and AI aircraft landing/taxi beams should project onto the terrain');
assert.ok(lightPoolsSource.includes('AdditiveBlending') && lightPoolsSource.includes('InstancedMesh'),
  'ground illumination should use soft-edged, batched light pools');
console.log('Selective airline, airport, city and aircraft-effect checks passed.');

assert.ok(weatherSource.includes("y: 9800 + cl.seed * 1400"), 'weather should include a high cloud deck');
assert.ok(weatherSource.includes("cover: 0.40, alpha: 0.43"), 'weather should render distinct cloud layers');
assert.ok(modelSource.includes("type === 'downturned'"), 'Avro RJ should use a subtle downturned wingtip shape');
assert.ok(trafficSource.includes('safeRunwaySpeed'), 'AI takeoff rotation must be bounded by runway remaining');
assert.ok(airportsSource.includes('serviceSideV'), 'Sarlo hangars should be moved away from the remote apron');
