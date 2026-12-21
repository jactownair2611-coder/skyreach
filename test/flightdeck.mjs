import assert from 'node:assert/strict';
import { Systems } from '../src/sim/systems.js';
import { Copilot } from '../src/cockpit/copilot.js';

function fakeEngine(idx) {
  return { idx, running: false, n1: 0, n2: 0, egt: 20, ff: 0, thrust: 0, fuel: false, starter: false, fuelPress: false, _fuelAvail: true, _tank: idx % 2 ? 'R' : 'L', failed: false, fire: false };
}
function fakeFlightModel(count = 2) {
  return {
    eng: Array.from({ length: count }, (_, i) => fakeEngine(i)),
    fuel: 8000,
    pos: { y: 20 },
    out: { ias: 0, mach: 0, agl: 0, oat: 15, vs: 0 },
    ctl: { thr: Array(count).fill(0), gearDown: true, speedbrake: 0, park: true, flapIdx: 0, spoilersArmed: false },
    onGround: true,
    vel: { y: 0 },
    surf: { spoiler: 0 },
    hyd: [0, 0],
  };
}
function profile(type) {
  const fm = fakeFlightModel(type.count || 2);
  const sys = new Systems(type, fm);
  sys.atGate();
  assert.equal(sys.sw.bat, false, type.name + ' should be cold and dark at the gate');
  assert.equal(sys.sw.extPwr, false, type.name + ' should require ground power selection');
  assert.equal(sys.gpuAvail, true, type.name + ' should expose ground power at the gate');
  return { fm, sys };
}

const airbusType = { icao: 'A20N', name: 'Airbus A320neo', cockpit: 'airbus', cat: 'narrow', engines: { n: 2, type: 'turbofan', model: 'CFM56' }, mass: { fuel: 20000, mtow: 75000 } };
const { fm: systemFm, sys: system } = profile(airbusType);
system.sw.bat = true;
system.sw.extPwr = true;
system.sw.apuMaster = true;
system.sw.apuStart = true;
system.sw.apuBleed = true;
system.sw.pumpL = [true, true];
system.sw.pumpR = [true, true];
for (let i = 0; i < 42; i++) system.update(1);
assert.equal(system.apuAvail, true, 'APU should stabilize after its start sequence');
assert.equal(system.bleed, true, 'APU bleed should become available');
assert.equal(system.starterPower, true, 'APU bleed and DC should supply conventional jet start power');
system.sw.extPwr = false;
system.sw.apuGen = true;
system.sw.irMode = [1, 1, 1];
for (let i = 0; i < 21; i++) system.update(1);
assert.equal(system.ac, true, 'APU generator should power AC after ground power is removed');
assert.deepEqual(system.irAligned, [true, true, true], 'all three inertial references should align');
system.coldAndDark();
assert.equal(system.sw.bat, false);
assert.equal(system.sw.apuGen, false);
assert.deepEqual(system.sw.irMode, [0, 0, 0]);
assert.deepEqual(system.sw.engMaster, [false, false]);

function fakeCopilotAircraft({ typeId = 'TEST', family, architecture, name, maker, count = 2, pressurized = true, gpu = true }) {
  const fm = fakeFlightModel(count);
  const sw = {
    bat: false, extPwr: false, apuMaster: false, apuStart: false, apuBleed: false, apuGen: false,
    irMode: [0, 0, 0], engMaster: Array(count).fill(false), engStart: Array(count).fill(false),
    gen: Array(count).fill(true), pumpL: [false, false], pumpC: [false, false], pumpR: [false, false],
    hydElec: [false, false], packs: [true, true], probeHeat: false, yawDamper: false,
    lights: { beacon: false, nav: false, logo: false, taxi: false, landing: false, strobe: false },
    seatbelt: false, ignSel: 'NORM',
  };
  const sys = {
    family, engineArchitecture: architecture, pressurized, gpuAvail: gpu, dc: true, ac: true, apuAvail: true,
    irAligned: [true, true, true], tanks: { C: 10 }, sw, fuelTotal: () => 500,
  };
  const t = { name, icao: 'TEST', maker, mass: { fuel: 1000 }, engines: { n: count, type: architecture } };
  return { typeId, t, fm, sys, towed: false };
}
const cases = [
  { typeId: 'A20N', family: 'airbus', architecture: 'turbofan', name: 'Airbus A320neo', maker: 'Airbus', count: 2, pressurized: true, apu: true, irs: true, order: [2, 1] },
  { typeId: 'B738', family: 'boeing', architecture: 'turbofan', name: 'Boeing 737-800', maker: 'Boeing', count: 2, pressurized: true, apu: true, irs: true, order: [2, 1] },
  { typeId: 'B789', family: '787', architecture: 'turbofan', name: 'Boeing 787-9', maker: 'Boeing', count: 2, pressurized: true, apu: false, irs: true, order: [2, 1] },
  { typeId: 'DH8D', family: 'regional-turboprop', architecture: 'turboprop', name: 'De Havilland Dash 8 Q400', maker: 'De Havilland', count: 2, pressurized: true, apu: false, irs: true, order: [2, 1] },
  { typeId: 'C172', family: 'general-aviation', architecture: 'piston', name: 'Cessna 172', maker: 'Cessna', count: 1, pressurized: false, apu: false, irs: false, order: [1] },
  { typeId: 'B744', family: 'boeing', architecture: 'turbofan', name: 'Boeing 747-400', maker: 'Boeing', count: 4, pressurized: true, apu: true, irs: true, order: [2, 3, 1, 4] },
];
for (const item of cases) {
  const P = fakeCopilotAircraft(item);
  const copilot = new Copilot(P);
  const reply = copilot.command('Copilot, start the ' + item.name);
  assert.match(reply, /startup checklist started/i, item.name);
  assert.equal(copilot.phase, 'running');
  assert.equal(copilot.steps.some((s) => s.name.startsWith('APU start')), item.apu, item.name + ' APU profile');
  assert.equal(copilot.steps.some((s) => s.name.includes('alignment')), item.irs, item.name + ' IR profile');
  const engineSteps = copilot.steps.filter((s) => s.name.startsWith('Start engine')).map((s) => Number(s.name.match(/\d+/)[0]));
  assert.deepEqual(engineSteps, item.order, item.name + ' engine start order');
  let ticks = 0;
  while (copilot.phase === 'running' && ticks++ < 100) {
    const step = copilot.steps[copilot.index];
    copilot.update(0.1);
    if (step?.name.startsWith('Start engine')) {
      const idx = Number(step.name.match(/\d+/)[0]) - 1;
      P.fm.eng[idx].running = true;
      P.fm.eng[idx].n2 = 60;
    }
  }
  assert.equal(copilot.phase, 'complete', item.name + ' startup should complete in the simulation harness');
}
const wrongPlane = fakeCopilotAircraft(cases[0]);
assert.match(new Copilot(wrongPlane).command('Start the Boeing 737'), /has the Airbus A320neo loaded/i);
const movingPlane = fakeCopilotAircraft(cases[0]);
movingPlane.fm.ctl.park = false;
assert.match(new Copilot(movingPlane).command('Start the A320'), /parking brake set/i);
console.log('Flight deck tests passed: cold gate, APU/ground power, IR alignment, aircraft-specific copilot profiles, engine order and safety guards.');
