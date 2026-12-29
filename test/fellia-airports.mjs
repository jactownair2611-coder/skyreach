import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AIRPORTS, AIRPORT_SPECS, CITIES } from '../src/world/geography.js';
import { TYPES, AIRLINES, fleetForAirline } from '../src/aircraft/types.js';
import { moisture, aridity, speciesAt } from '../src/world/biomes.js';
import { holdNodeForEnd, taxiPath } from '../src/world/airportLayout.js';

const cityNames = ['Coralhaven', 'Palmereef', 'Beachport', 'Azure Range', 'Saba Point'];
for (const name of cityNames) {
  assert.ok(CITIES.some((city) => city.name === name && city.fellia), `Fellia coastal city ${name} exists`);
}
const spec = (id) => AIRPORT_SPECS.find((airport) => airport.id === id);
const airport = (id) => AIRPORTS.find((entry) => entry.id === id);
const felliaInternational = ['FLCH', 'FLSU', 'FLBP', 'FLAZ'].map(airport);
assert.equal(felliaInternational.length, 4);
assert.deepEqual(felliaInternational.map((a) => a.runways.length), [3, 2, 1, 4],
  'the four international airports have distinct runway layouts');
assert.equal(airport('FLCH').runways.length, 3, 'Coralhaven has triple parallel runways');
assert.equal(airport('FLSU').runways.length, 2, 'Palmereef has intersecting runways');
assert.equal(airport('FLBP').runways.length, 1, 'Beachport is a single-runway coastal field');
assert.equal(airport('FLAZ').runways.length, 4, 'Azure Range has four intersecting runways');
const azure = airport('FLAZ');
const airportModels = readFileSync(new URL('../src/world/airports.js', import.meta.url), 'utf8');
assert.ok(airportModels.includes('terminal-${ap.id}-satellite-transit-')
  && airportModels.includes('terminal-${ap.id}-block-link-'),
  'satellite and multi-block hubs use separate concourses with dedicated connectors');
assert.ok(airportModels.includes('terminal-${ap.id}-ring-west')
  && airportModels.includes('terminal-${ap.id}-ring-east')
  && airportModels.includes('terminal-${ap.id}-ring-north')
  && airportModels.includes('terminal-${ap.id}-ring-south'),
  'ring-style airports are built from separate terminal blocks around the central hall');
assert.equal(spec('FLAZ').runwayLayout, 'midway');
assert.equal(spec('FLAZ').terminalShape, 'midway');
assert.equal(spec('SARL').terminalLayout, undefined, 'Sarlo keeps its original terminal profile');
assert.equal(spec('SPMI').terminalLayout, 'miami', 'Port Meridian uses a Miami-style terminal plan');
assert.equal(spec('SPMI').terminalShape, 'ring', 'Port Meridian uses a multi-block ring terminal footprint');
assert.equal(spec('SHBY').terminalLayout, 'satellite', 'Halcyon Bay uses detached satellite concourses');
assert.equal(spec('SHBY').terminalShape, 'satellite');
assert.equal(spec('SHBY').runwayLayout, 'terminal-between-parallel', 'Halcyon Bay places its terminal between parallel runways');
assert.equal(airport('SHBY').runways.length, 2);
assert.ok(airport('SHBY').runways[0].v > 0 && airport('SHBY').runways[1].v < 0,
  'Halcyon Bay runways flank the central terminal apron');
assert.ok(airport('SHBY').runways.every((rw) => rw.twyNodes.every((node) => node.v * rw.v < 0)),
  'each Halcyon Bay runway taxiway faces inward toward the terminal');
assert.ok(Math.abs(airport('SHBY').runways[0].v) <= 810,
  'Halcyon Bay runways sit close to the central terminal complex');
assert.ok(Math.abs(airport('SNGT').runways[0].v) <= 835,
  'Northgate runways sit close to the central terminal complex');
for (const id of ['SHBY', 'SNGT']) {
  const ap = airport(id);
  const remote = ap.gates.filter((gate) => gate.remote);
  assert.ok(remote.length > 0, `${id} retains remote stands`);
  const remoteEnds = ap.nodes.filter((node) => node.remoteApronEnd);
  assert.equal(remoteEnds.length, 2,
    `${id} remote apron has two end-only taxi connectors`);
  const remoteMinU = Math.min(...remote.map((gate) => gate.u - (gate.maxSpan || 36) / 2));
  const remoteMaxU = Math.max(...remote.map((gate) => gate.u + (gate.maxSpan || 36) / 2));
  assert.ok(remoteEnds.every((node) => node.u < remoteMinU - 100 || node.u > remoteMaxU + 100),
    `${id} remote apron connectors sit completely beyond the parked-aircraft row`);
  assert.ok(ap.validation.terminalTaxiwayClearanceOK,
    `${id} taxiway centerlines do not cut through the terminal footprint`);
  assert.ok(ap.terminal.v1 >= Math.max(...ap.gates.filter((gate) => gate.apron === 'terminal')
    .map((gate) => gate.pierFrontV + gate.pierLength)) + 20,
    `${id} terminal bounds include the complete generated concourse rear edge`);
  for (const runway of ap.runways) {
    for (const node of runway.twyNodes) {
      const globalV = runway.v + node.v;
      assert.ok(globalV > ap.terminal.v1 + 100 || globalV < ap.terminal.v0 - 100,
        `${id} inward runway taxi lane clears the full concourse depth`);
    }
  }
  const remoteLaneIds = new Set(remote.map((gate) => gate.laneNode));
  assert.ok(!ap.edges.some((edge) =>
    edge.kind === 'conn' && (remoteLaneIds.has(edge.a) || remoteLaneIds.has(edge.b))
  ), `${id} remote stand lanes do not have direct connector shortcuts through parked stands`);
}
assert.ok(airport('SHBY').validation.connected, 'both runway systems connect to the shared apron taxi network');
assert.ok(airport('SHBY').validation.runwayTerminalClearanceOK
  && airport('SHBY').validation.terminalTaxiwayClearanceOK
  && airport('SHBY').validation.gateSpawnClearanceOK,
  'Halcyon Bay runways, terminal, taxiways and gate spawns remain clear');
const shbyGate = airport('SHBY').gates.find((gate) => !gate.cargo);
for (const runway of airport('SHBY').runways) {
  const hold = holdNodeForEnd(airport('SHBY'), runway, 0);
  assert.ok(hold && taxiPath(airport('SHBY'), shbyGate.laneNode, hold.id),
    'Halcyon Bay gate apron has a taxi route to each runway');
}
assert.equal(spec('SNGT').terminalLayout, 'mega-hub', 'Northgate uses a large multi-terminal hub plan');
assert.equal(spec('SNGT').terminalShape, 'multi-block');
assert.equal(spec('SNGT').runwayLayout, 'terminal-between-parallel');
assert.equal(airport('SNGT').runways.length, 2);
assert.ok(airport('SNGT').validation.connected, 'Northgate taxi graph is fully connected');
assert.equal(airport('SNGT').validation.invalidEdges, 0, 'Northgate has no zero-length or invalid taxi edges');
assert.ok(airport('SNGT').validation.runwayTerminalClearanceOK
  && airport('SNGT').validation.terminalTaxiwayClearanceOK
  && airport('SNGT').validation.gateSpawnClearanceOK,
  'Northgate runways, terminal, taxiways and gate spawns remain clear');
const sngtGate = airport('SNGT').gates.find((gate) => !gate.cargo);
for (const runway of airport('SNGT').runways) {
  const hold = holdNodeForEnd(airport('SNGT'), runway, 0);
  assert.ok(hold && taxiPath(airport('SNGT'), sngtGate.laneNode, hold.id),
    'Northgate gate apron has a taxi route to each runway');
}
assert.equal(airport('SPLC').terminal.style, 'island', 'island airports use compact Caribbean terminal architecture');
assert.equal(spec('FLAZ').hdg, 44);
assert.deepEqual(azure.runways.map((rw) => Math.round(rw.len)), [1964, 1680, 1988, 1176]);
assert.deepEqual(azure.runways.map((rw) => Math.round(rw.width)), [46, 46, 46, 18]);
assert.equal(azure.terminal.centerU, 1050, 'terminal is offset clear of central runway crossings');
assert.equal(azure.terminal.sectionCount, 3, 'terminal is split into three concourse piers');
assert.equal(azure.gates.length, 17, 'passenger, remote and cargo gates are generated');
assert.ok(azure.validation.connected, 'all taxiway and gate nodes are connected');
assert.equal(azure.validation.invalidEdges, 0);
assert.ok(azure.validation.standClearanceOK && azure.validation.taxiwaySeparationOK);
assert.ok(azure.validation.runwayTerminalClearanceOK, 'no runway footprint intersects the terminal');
assert.ok(azure.validation.gateSpawnClearanceOK, 'gate spawn points are clear of runway pavements');
assert.ok(azure.validation.gateNodesValid, 'all gates have valid lane and stand spawn nodes');
for (const gate of azure.gates.filter((gate) => gate.apron === 'terminal')) {
  assert.ok(Number.isInteger(gate.laneNode) && Number.isInteger(gate.standNode));
  assert.ok(taxiPath(azure, gate.laneNode, gate.standNode), `${gate.id} has a connected stand taxi path`);
}
assert.equal(spec('FLBP').approachFeature, 'beach');
assert.equal(spec('FLBP').approachEnd, 1);
assert.ok(spec('FLBP').len < spec('FLCH').len, 'Beachport is smaller than the primary hub');
assert.equal(spec('FLSB').len, 620, 'Saba-style strip remains short');
assert.equal(spec('FLSB').city, 'Saba Point');
assert.equal(spec('FLSB').approachFeature, 'cliff');
assert.equal(spec('FLSB').approachEnd, 1);
assert.deepEqual(spec('FLSB').allowedAircraftIds, ['DHC6']);
assert.deepEqual(spec('FLSB').allowedAircraftCategories, ['ga']);
assert.equal(TYPES.DHC6.cat, 'turboprop');
assert.equal(TYPES.C172.cat, 'ga');
const trafficSource = readFileSync(new URL('../src/ai/traffic.js', import.meta.url), 'utf8');
const layoutSource = readFileSync(new URL('../src/world/airportLayout.js', import.meta.url), 'utf8');
const groundSource = readFileSync(new URL('../src/ground/ground.js', import.meta.url), 'utf8');
assert.ok(trafficSource.includes('const idAllowed = ap.allowedAircraftIds?.includes(typeId) || false;')
  && trafficSource.includes('const categoryAllowed = ap.allowedAircraftCategories?.includes(t.cat) || false;')
  && trafficSource.includes('if (!idAllowed && !categoryAllowed) return false;'),
  'Saba strip accepts the Twin Otter or GA aircraft rather than requiring both restrictions at once');
assert.match(trafficSource, /BEACH-FAF/, 'Beachport has a dedicated coastal final approach');
assert.ok(layoutSource.includes('const curveSteps = Math.max(12, Math.ceil(firstLength / 12))')
  && trafficSource.includes('if (n.noFillet) p.noFillet = true'),
  'AI quick-exit path reuses the rendered curved pavement samples');

assert.ok(groundSource.includes('surfaceAt(this.pos.x, this.pos.z).h + 0.09'),
  'each jetbridge foundation follows the pavement elevation at its own apron position');
assert.ok(groundSource.includes('surfaceAt(parkedPose.x, parkedPose.z).h + 0.09'),
  'AI ground equipment shares the parked aircraft local ground datum');

// Global airport regression sweep: every generated field must retain a
// connected taxi graph, valid gate nodes and non-overlapping runway/terminal
// and terminal/taxiway footprints.
for (const ap of AIRPORTS) {
  assert.ok(ap.validation.connected, `${ap.id} taxi graph is connected`);
  assert.equal(ap.validation.invalidEdges, 0, `${ap.id} has no invalid taxi edges`);
  assert.ok(ap.validation.gateNodesValid, `${ap.id} has valid gate lane and stand nodes`);
  assert.ok(ap.validation.runwayTerminalClearanceOK, `${ap.id} runways clear the terminal footprint`);
  assert.ok(ap.validation.terminalTaxiwayClearanceOK, `${ap.id} taxiways clear the terminal footprint`);
  assert.ok(ap.validation.gateSpawnClearanceOK, `${ap.id} gate spawn points clear runway pavements`);
}
assert.equal(spec('SLKS').runwayLayout, 'parallel',
  'Lakeside Municipal uses a parallel secondary runway clear of the terminal');
assert.equal(airport('SLKS').runways.length, 2);
assert.ok(airport('SLKS').validation.runwayTerminalClearanceOK,
  'both Lakeside runways clear the terminal building');

const sarlo = spec('SARL');
assert.equal(sarlo.runwayLayout, 'parallel', 'Sarlo has its restored side-by-side runway pair');
assert.equal(sarlo.quickExits, true, 'Sarlo retains its older rapid-exit layout');
assert.deepEqual(airport('SARL').runways.map((rw) => Math.round(rw.len)), [1964, 1680]);
assert.equal(Math.abs(airport('SARL').runways[1].v), 420, 'Sarlo runway centerlines remain close together');
assert.ok(airport('SARL').runways.every((rw) => rw.rapidExitNodes.length > 0), 'both Sarlo runways have quick exits');
const quickExitAirports = ['SPMI', 'SHBY', 'SNGT', 'SOLM', 'FLCH'];
for (const rw of [...airport('SARL').runways, ...quickExitAirports.flatMap((id) => airport(id).runways)]) {
  for (const exit of rw.rapidExitNodes) {
    assert.ok(exit.pathNodes?.length >= 8, 'quick exits use a sampled curved pavement centerline');
    assert.equal(exit.pathNodes[0].id, exit.runwayNode.id, 'curved exit begins at its runway node');
    assert.equal(exit.pathNodes.at(-1).id, exit.taxiNode.id, 'curved exit ends at its taxiway node');
    assert.ok(exit.pathNodes.every((node) => node.noFillet),
      'AI follows paved quick-exit curve points without adding an off-pavement fillet');
    assert.ok(exit.pathNodes.some((node) => Number.isFinite(node.r)),
      'quick-exit curve stores turn radius for safe taxi speed control');
  }
}
assert.ok(airport('SARL').edges.some((edge) => edge.kind === 'exit' && edge.width >= 28),
  'quick-exit curve geometry uses a wide paved turnoff');
assert.ok(airport('SARL').validation.connected && airport('SARL').validation.gateNodesValid);
assert.ok(airport('SARL').validation.runwayTerminalClearanceOK && airport('SARL').validation.gateSpawnClearanceOK);
assert.equal(sarlo.maxAircraftSpan, 51.92);
assert.equal(sarlo.maxAircraftLength, 61.37);
assert.equal(sarlo.standSpacing, undefined, 'Sarlo uses the original regional stand layout');
assert.equal(TYPES.B764.span, 51.92);
assert.equal(TYPES.B764.L, 61.37);
assert.ok(airport('SARL').gates.some((gate) => gate.maxSpan >= TYPES.B764.span + 4), 'Sarlo has a gate with proper 767-400ER clearance');
assert.equal(airport('SARL').gates.filter((gate) => gate.maxSpan >= TYPES.B764.span + 4).length, 1, 'only one original regional gate is upgraded for 767-400ER clearance');
assert.ok(TYPES.B77W.span > sarlo.maxAircraftSpan, '777-300ER is too large for Sarlo');
assert.ok(TYPES.A333.span > sarlo.maxAircraftSpan, 'A330-300 is too large for Sarlo');

for (const id of quickExitAirports) {
  assert.ok(airport(id).runways.some((rw) => rw.rapidExitNodes.length > 0), `${id} retains major-hub rapid exits`);
}
for (const id of ['SCDF', 'SLKS', 'SBWT', 'FLSU', 'FLAZ', 'FLBP', 'FLDN', 'FLWS', 'FLSB']) {
  assert.ok(airport(id).runways.every((rw) => rw.rapidExitNodes.length === 0), `${id} has no rapid exits`);
  assert.ok(airport(id).runways.every((rw) => rw.exitNodes.some((exit) => !exit.rapid)), `${id} retains conventional turnoffs`);
}

for (const id of ['FCA', 'OAS']) {
  assert.ok(AIRLINES.some((airline) => airline.id === id), `new Fellia airline ${id} is registered`);
  assert.ok(fleetForAirline(id).length >= 5, `${id} has a populated fleet`);
}
assert.ok(fleetForAirline('FCA').includes('E195E2'));
assert.ok(fleetForAirline('OAS').includes('DHC6'));
assert.ok(trafficSource.includes("FCA:['FLBP','FLCH','FLAZ']"));
assert.ok(trafficSource.includes("OAS:['FLSU','FLDN','FLWS','FLSB']"));
for (const id of ['RJ70', 'RJ85', 'RJ100']) {
  assert.equal(TYPES[id].wingtip, 'none', `${id} has no winglet`);
}
const cockpit = readFileSync(new URL('../src/cockpit/cockpit.js', import.meta.url), 'utf8');
assert.ok(cockpit.includes('const top = gs - 0.035'), 'the original glareshield/dashboard position is restored');
assert.ok(!cockpit.includes('const top = gs - 0.10'), 'the temporary lowered dashboard geometry is absent');

const centre = speciesAt(650000, 0, 40, 1000);
const coast = speciesAt(650000, 90000, 40, 1000);
assert.ok(centre.tropical < coast.tropical, 'Fellia interior is less tropical than its coast');
assert.ok(aridity(650000, 0) > aridity(650000, 90000), 'Fellia interior is more arid than its coast');
assert.ok(moisture(650000, 90000) > moisture(650000, 0), 'Fellia coast is wetter than its desert basin');
console.log('Fellia continent, airport, airline, aircraft-limit and climate checks passed.');
