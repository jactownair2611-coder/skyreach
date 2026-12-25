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
    return {
      name: p.t.name || p.typeId,
      code: p.typeId,
      family: s.family,
      engine: s.engineArchitecture,
      engines: p.fm.eng.length,
      usesAPU: (s.engineArchitecture === 'turbofan' && s.family !== 'general-aviation') || (s.family === '787' && !s.gpuAvail),
      needsBleed: s.engineArchitecture === 'turbofan' && s.family !== '787',
      needsIR: !!s.pressurized,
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
    this._step('Battery and ground power', () => {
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
    this._step('Fuel pumps and engine supplies', () => {
      sys.sw.pumpL = [true, true];
      sys.sw.pumpC = [sys.tanks.C > 1, sys.tanks.C > 1];
      sys.sw.pumpR = [true, true];
      sys.sw.gen.fill(true);
      sys.sw.hydElec = [true, true];
      sys.sw.packs = [false, false];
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
    this.engineOrder = this.profile.engines === 4 ? [1, 2, 0, 3]
      : this.profile.engines === 2 ? [1, 0]
      : Array.from({ length: this.profile.engines }, (_, i) => i);
    for (const index of this.engineOrder) {
      this._step('Start engine ' + (index + 1), () => {
        sys.sw.gen[index] = true;
        if (sys.family === 'airbus') sys.sw.ignSel = 'START';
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
    this._step('Secure start equipment and configure flight deck', () => {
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
    }, () => fm.eng.every((e) => e.running && e.n2 >= 55) && sys.ac && sys.dc, 15);
    this._step('Transfer electrical load to engine generators', () => {
      if (fm.eng.every((e) => e.running && e.n2 >= 55)) {
        sys.sw.apuGen = false;
        sys.sw.extPwr = false;
        sys.sw.apuMaster = false;
      }
    }, () => fm.eng.every((e) => e.running) && sys.ac && sys.dc, 18);
    this.phase = 'running';
    this._say('Copilot: ' + this.profile.name + ' startup checklist started. I will handle power, aircraft-specific systems, alignment and the engine sequence.');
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
