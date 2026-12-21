// Aircraft-specific procedure cards. Shared cockpit families use common flows only where
// the airframe systems are genuinely related; the model-specific entries retain their own
// checklist title, starter order and final configuration.
const PROCEDURE_FLEETS = [
  [['A20N','A21N','A319','A320'], { platform: 'A320 family', title: 'Airbus A320 family — cold-and-dark to engine start', order: [1, 0], electrical: 'APU/EXT', alignment: true }],
  [['A333','A332','A339','A343','A346','A359','A35K','A388'], { platform: 'Airbus widebody', title: 'Airbus widebody — electrical, ADIRS and engine start', order: [1, 0], electrical: 'APU/EXT', alignment: true }],
  [['BCS3'], { platform: 'A220', title: 'Airbus A220 — integrated power-up and start flow', order: [1, 0], electrical: 'APU/EXT', alignment: true }],
  [['B736','B737','B738','B739','B38M','B39M'], { platform: '737', title: 'Boeing 737 — overhead setup, IRS and engine start', order: [1, 0], electrical: 'APU/EXT', alignment: true }],
  [['B712','MD82','MD88','MD90'], { platform: 'MD-80/90', title: 'MD-80/90 — DC power, pneumatic start and post-start', order: [1, 0], electrical: 'APU/EXT', alignment: true }],
  [['B752','B753'], { platform: '757', title: 'Boeing 757 — electrical, IRS and pneumatic start', order: [1, 0], electrical: 'APU/EXT', alignment: true }],
  [['B763','B764','B763F'], { platform: '767', title: 'Boeing 767 — electrical, IRS and engine start', order: [1, 0], electrical: 'APU/EXT', alignment: true }],
  [['B772','B77W','B77L','B77F'], { platform: '777', title: 'Boeing 777 — electrical, IRS and engine start', order: [1, 0], electrical: 'APU/EXT', alignment: true }],
  [['B788','B789','B78X'], { platform: '787', title: 'Boeing 787 — electrical starter and integrated systems flow', order: [1, 0], electrical: 'ELECTRIC', alignment: true }],
  [['B744','B748','B748F','B748F'], { platform: '747', title: 'Boeing 747 — four-engine electrical and start sequence', order: [1, 2, 0, 3], electrical: 'APU/EXT', alignment: true }],
  [['E170','E175','E190','E195'], { platform: 'E-Jet', title: 'Embraer E-Jet — electrical, flight-control and engine start flow', order: [1, 0], electrical: 'APU/EXT', alignment: true }],
  [['E290','E175E2','E195E2'], { platform: 'E-Jet E2', title: 'Embraer E2 — integrated electrical and engine start flow', order: [1, 0], electrical: 'APU/EXT', alignment: true }],
  [['E145'], { platform: 'ERJ-145', title: 'Embraer ERJ-145 — APU, pneumatic and engine start flow', order: [1, 0], electrical: 'APU/EXT', alignment: true }],
  [['CRJ2','CRJ7','CRJ9','CRJX'], { platform: 'CRJ', title: 'Bombardier CRJ — APU, electrical and engine start flow', order: [1, 0], electrical: 'APU/EXT', alignment: true }],
  [['DH8D'], { platform: 'Dash 8 Q400', title: 'Dash 8 Q400 — propeller, condition-lever and starter flow', order: [0, 1], electrical: 'GPU', alignment: false }],
  [['AT76'], { platform: 'ATR 72', title: 'ATR 72 — propeller, condition-lever and starter flow', order: [0, 1], electrical: 'GPU', alignment: false }],
  [['SF34'], { platform: 'Saab 340', title: 'Saab 340 — electrical, propeller and engine start flow', order: [0, 1], electrical: 'GPU', alignment: false }],
  [['S2000'], { platform: 'Saab 2000', title: 'Saab 2000 — electrical, propeller and engine start flow', order: [0, 1], electrical: 'GPU', alignment: false }],
  [['DHC6'], { platform: 'Twin Otter', title: 'Twin Otter — battery, fuel and twin turboprop start flow', order: [0, 1], electrical: 'BATTERY', alignment: false }],
  [['C208'], { platform: 'Cessna 208', title: 'Cessna 208 — single turboprop cockpit and start flow', order: [0], electrical: 'BATTERY', alignment: false }],
  [['PC12'], { platform: 'Pilatus PC-12', title: 'Pilatus PC-12 — single turboprop power and start flow', order: [0], electrical: 'BATTERY', alignment: false }],
  [['C172'], { platform: 'Cessna 172', title: 'Cessna 172 — piston-engine pre-start and magneto flow', order: [0], electrical: 'BATTERY', alignment: false }],
  [['PA28'], { platform: 'Piper PA-28', title: 'Piper PA-28 — piston-engine pre-start and magneto flow', order: [0], electrical: 'BATTERY', alignment: false }],
  [['SR22'], { platform: 'Cirrus SR22', title: 'Cirrus SR22 — integrated avionics and piston-engine start flow', order: [0], electrical: 'BATTERY', alignment: false }],
  [['BE58'], { platform: 'Beechcraft Baron', title: 'Beechcraft Baron — twin piston and electrical start flow', order: [1, 0], electrical: 'BATTERY', alignment: false }],
  [['GLF6','GL7T','C68A','LJ75','E55P'], { platform: 'Business jet', title: 'Business jet — electrical, fuel and engine start flow', order: [1, 0], electrical: 'APU/EXT', alignment: true }],
];
const PROCEDURE_BY_TYPE = new Map();
for (const [ids, procedure] of PROCEDURE_FLEETS) for (const id of ids) PROCEDURE_BY_TYPE.set(id, procedure);
// Aircraft-aware simulator copilot. This is deterministic in-game automation, not an external AI service.
export class Copilot {
  constructor(aircraft, notify = () => {}) {
    this.aircraft = aircraft;
    this.notify = notify;
    this.phase = 'idle';
    this.steps = [];
    this.index = 0;
    this.elapsed = 0;
    this.logs = [];
    this.status = 'Standby';
    this.profile = this._profile();
  }
  _profile() {
    const p = this.aircraft;
    const s = p.sys;
    const listed = PROCEDURE_BY_TYPE.get(p.typeId);
    const fallback = s.engineArchitecture === 'piston'
      ? { platform: 'piston single/twin', title: (p.t.name || p.typeId) + ' — piston pre-start and magneto flow', order: p.fm.eng.length === 2 ? [1, 0] : [0], electrical: 'BATTERY', alignment: false }
      : s.engineArchitecture === 'turboprop'
        ? { platform: 'turboprop', title: (p.t.name || p.typeId) + ' — propeller and condition-lever start flow', order: p.fm.eng.length === 2 ? [0, 1] : [0], electrical: 'GPU', alignment: false }
        : { platform: 'transport jet', title: (p.t.name || p.typeId) + ' — electrical, IRS and engine start flow', order: p.fm.eng.length === 4 ? [1, 2, 0, 3] : p.fm.eng.length === 2 ? [1, 0] : [0], electrical: 'APU/EXT', alignment: !!s.pressurized };
    const procedure = listed || fallback;
    return {
      name: p.t.name || p.typeId,
      procedureName: (procedure.title.includes(' — ') ? (p.t.name || p.typeId) + ' — ' + procedure.title.split(' — ').slice(1).join(' — ') : procedure.title),
      procedurePlatform: procedure.platform,
      engineOrder: procedure.order.slice(),
      electricalFlow: procedure.electrical,
      code: p.typeId,
      family: s.family,
      engine: s.engineArchitecture,
      engines: p.fm.eng.length,
      usesAPU: (s.engineArchitecture === 'turbofan' && s.family !== 'general-aviation') || (s.family === '787' && !s.gpuAvail),
      needsBleed: s.engineArchitecture === 'turbofan' && s.family !== '787',
      needsIR: !!s.pressurized && procedure.alignment,
    };
  }
  _say(message, kind = 'pilot') {
    this.status = message;
    this.logs.push({ message, kind, time: Date.now() });
    if (this.logs.length > 30) this.logs.shift();
    this.notify(message, kind);
    return message;
  }
  _matchesAircraft(text) {
    const p = this.aircraft;
    const raw = (text || '').toUpperCase();
    const names = [p.typeId, p.t.icao, p.t.name, p.t.maker].filter(Boolean).map((v) => String(v).toUpperCase());
    const codes = raw.match(/\b(?:A\d{3}[A-Z]?|B\d{2,3}[A-Z0-9-]*|E\d{3}[A-Z0-9-]*|737(?:-\d{3})?|747(?:-\d{3})?|757(?:-\d{3})?|767(?:-\d{3})?|777(?:-\d{3})?|787(?:-\d{3})?|A318|A319|A320|A321|A330|A340|A350|A380|CRJ\d{2,3}|DH8[DQ]|SF34|S2000|PC12|C172|C152|AT76)\b/g) || [];
    const makers = ['AIRBUS', 'BOEING', 'EMBRAER', 'BOMBARDIER', 'CANADAIR', 'DE HAVILLAND', 'SAAB', 'CESSNA', 'PIPER', 'ATR'];
    const requestedMaker = makers.find((maker) => raw.includes(maker));
    if (requestedMaker && !names.some((name) => name.includes(requestedMaker))) return false;
    if (!codes.length) return true;
    return codes.some((code) => names.some((name) => name.includes(code) || code.includes(name.replace(/[^A-Z0-9]/g, ''))));
  }
  command(text) {
    const cmd = String(text || '').trim();
    if (!cmd) return this._say('Enter a request such as “Copilot, start the A320”.');
    const low = cmd.toLowerCase();
    if (/\b(stop|cancel|abort|stand down)\b/.test(low)) {
      this.abort('Startup assistance cancelled. The aircraft remains in its current state.');
      return this.status;
    }
    if (/\b(status|progress|where are we)\b/.test(low) && this.phase === 'running') {
      return this._say('Startup step ' + (this.index + 1) + ' of ' + this.steps.length + ': ' + this.steps[this.index].name + '.');
    }
    if (!/\b(start|startup|start-up|power up|prepare|engine start)\b/.test(low)) {
      return this._say('I can run the aircraft-specific simulator startup. Try “Start the ' + this.aircraft.t.name + '”, “status”, or “cancel”.');
    }
    if (!this._matchesAircraft(cmd)) {
      return this._say('This flight has the ' + this.aircraft.t.name + ' loaded. Select another aircraft from the flight menu before asking me to start it.');
    }
    if (this.phase === 'running') return this._say('Startup is already in progress. Say “status” or “cancel”.');
    const p = this.aircraft, fm = p.fm, sys = p.sys;
    if (!fm.onGround || p.towed || (fm.out.gs || 0) > 0.8 || !fm.ctl.park) {
      return this._say('I can only run the startup sequence while the aircraft is stopped on the ground with the parking brake set.', 'warn');
    }
    if (!fm.eng.length || fm.eng.some((e) => e.running)) {
      return this._say('Startup is not available because one or more engines are already running.', 'warn');
    }
    if (sys.fuelTotal() < 1) return this._say('Startup blocked: no usable fuel is available.', 'warn');
    this.profile = this._profile();
    this.steps = [];
    this.index = 0;
    this.elapsed = 0;
    this._step(this.profile.electricalFlow === 'BATTERY' ? 'Battery master and essential DC bus' : 'Battery, external power and AC/DC bus check', () => {
      sys.sw.bat = true;
      if (sys.gpuAvail) sys.sw.extPwr = true;
    }, () => sys.dc && (!sys.gpuAvail || (sys.sw.extPwr && sys.ac)), 12);
    if (this.profile.usesAPU && (this.profile.needsBleed || !sys.gpuAvail)) {
      this._step('APU start and stabilization', () => {
        sys.sw.apuMaster = true;
        sys.sw.apuStart = true;
        if (this.profile.needsBleed) sys.sw.apuBleed = true;
      }, () => sys.apuAvail, 65);
      this._step('APU electrical configuration', () => {
        if (!sys.sw.extPwr || !sys.gpuAvail) sys.sw.apuGen = true;
        sys.sw.apuBleed = !!this.profile.needsBleed;
      }, () => sys.ac || !sys.pressurized, 12);
    }
    this._step(this.profile.engine === 'piston' ? 'Mixture, magnetos and electric fuel supply' : this.profile.engine === 'turboprop' ? 'Fuel boost pumps, propeller controls and condition levers' : 'Fuel pumps, hydraulic supply and engine start configuration', () => {
      sys.sw.pumpL = [true, true];
      sys.sw.pumpC = [sys.tanks.C > 1, sys.tanks.C > 1];
      sys.sw.pumpR = [true, true];
      sys.sw.gen.fill(true);
      sys.sw.hydElec = [true, true];
      sys.sw.packs = [false, false];
      if (sys.sw.mag) sys.sw.mag.fill(true);
      if (sys.sw.fuelPump !== undefined) sys.sw.fuelPump = true;
      if (sys.sw.propDeice !== undefined) sys.sw.propDeice = true;
      sys.sw.probeHeat = true;
      sys.sw.yawDamper = true;
      sys.sw.lights.beacon = true;
    }, () => sys.dc && sys.fuelTotal() > 1, 10);
    if (this.profile.needsIR) {
      this._step('Inertial reference alignment', () => {
        sys.sw.irMode = [1, 1, 1];
      }, () => sys.irAligned && sys.irAligned.length >= 3 && sys.irAligned.every(Boolean), 45);
      this._step('Set inertial references to NAV', () => {
        sys.sw.irMode = [2, 2, 2];
      }, () => sys.sw.irMode.every((v) => v === 2), 5);
    }
    this.engineOrder = this.profile.engineOrder.filter((i) => i >= 0 && i < this.profile.engines);
    if (this.engineOrder.length !== this.profile.engines) this.engineOrder = Array.from({ length: this.profile.engines }, (_, i) => i);
    for (const index of this.engineOrder) {
      const engineAction = this.profile.engine === 'piston' ? 'Piston engine' : this.profile.engine === 'turboprop' ? 'Turboprop engine' : 'Turbofan engine';
      this._step('Start engine ' + (index + 1) + ' — ' + engineAction + ' starter and stabilization', () => {
        sys.sw.gen[index] = true;
        if (sys.family === 'airbus') sys.sw.ignSel = 'START';
        if (sys.sw.mag && this.profile.engine === 'piston') sys.sw.mag[index] = true;
        sys.sw.engMaster[index] = true;
        if (sys.family !== 'airbus') sys.sw.engStart[index] = true;
      }, () => {
        const e = fm.eng[index];
        return !!(e && e.running && e.n2 >= 55);
      }, 70, () => {
        const e = fm.eng[index];
        if (e) return !e.failed && !e.fire;
        return false;
      });
    }
    this._step('After-start checklist — generators, hydraulics, air conditioning and exterior lights', () => {
      sys.sw.engStart.fill(false);
      sys.sw.ignSel = 'NORM';
      sys.sw.apuBleed = false;
      sys.sw.packs = [true, true];
      sys.sw.hydElec = [true, true];
      sys.sw.probeHeat = true;
      sys.sw.yawDamper = true;
      sys.sw.seatbelt = true;
      sys.sw.lights.nav = true;
      sys.sw.lights.logo = true;
      sys.sw.lights.beacon = true;
      sys.sw.lights.taxi = false;
      sys.sw.lights.landing = false;
      sys.sw.lights.strobe = false;
      sys.sw.lights.cabin = true;
      sys.sw.lights.reading = false;
    }, () => fm.eng.every((e) => e.running && e.n2 >= 55) && sys.ac && sys.dc, 15);
    this._step('Transfer electrical load to engine generators', () => {
      if (fm.eng.every((e) => e.running && e.n2 >= 55)) {
        sys.sw.apuGen = false;
        sys.sw.extPwr = false;
        sys.sw.apuMaster = false;
      }
    }, () => fm.eng.every((e) => e.running) && sys.ac && sys.dc, 18);
    this.phase = 'running';
    this._say('Copilot: ' + this.profile.procedureName + ' startup checklist started. This simulator flow follows the selected airframe’s configured electrical, alignment and engine-start architecture.');
    return this.status;
  }
  _step(name, action, done, timeout, guard = null) {
    this.steps.push({ name, action, done, timeout, guard, started: false, elapsed: 0, state: 'pending' });
  }
  update(dt) {
    if (this.phase !== 'running') return;
    const step = this.steps[this.index];
    if (!step) {
      this.phase = 'complete';
      this._say('Startup complete. Engines and simulated electrical systems are stable. Pilot: review the route, performance brief, warnings and clearances before taxi.');
      return;
    }
    if (!step.started) {
      step.started = true;
      step.state = 'active';
      try { step.action(); }
      catch (error) { this.abort('Copilot stopped at ' + step.name + ': ' + error.message); return; }
      this._say('Copilot: ' + step.name + '…');
    }
    step.elapsed += Math.max(0, dt || 0);
    if (step.guard && !step.guard()) {
      this.abort('Startup stopped: a simulated engine fault was detected during ' + step.name + '.');
      return;
    }
    let ready = false;
    try { ready = !!step.done(); }
    catch (error) { this.abort('Startup check failed at ' + step.name + ': ' + error.message); return; }
    if (ready) {
      step.state = 'complete';
      this.index++;
      this.elapsed = 0;
      if (this.index >= this.steps.length) this.update(0);
    } else if (step.elapsed > step.timeout) {
      step.state = 'failed';
      this.abort('Startup timed out at ' + step.name + '. Check the cockpit indications and retry when ready.');
    }
  }
  abort(message = 'Copilot cancelled.') {
    if (this.phase === 'running') {
      const step = this.steps[this.index];
      if (step) step.state = 'cancelled';
    }
    this.phase = 'aborted';
    this._say(message, 'warn');
  }
  reset() {
    this.phase = 'idle';
    this.steps = [];
    this.index = 0;
    this.elapsed = 0;
    this.status = 'Standby';
    this.logs = [];
  }
  get progress() {
    return this.steps.length ? Math.round((this.index / this.steps.length) * 100) : 0;
  }
  get currentStep() {
    const step = this.steps[this.index];
    return step ? step.name : (this.phase === 'complete' ? 'Complete' : 'Standby');
  }
}
