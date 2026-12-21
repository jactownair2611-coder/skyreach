// Aircraft systems: electrical, APU, bleed, engine start, fuel tanks & pumps, hydraulics,
// lights, anti-ice, transponder, pressurization, warnings.
import { clamp, FT, KT } from '../core/math.js';

export class Systems {
  constructor(type, fm) {
    this.t = type; this.fm = fm;
    // Fleet-wide systems profile: every aircraft is assigned an architecture
    // from its actual engine, cockpit and airframe data rather than defaulting
    // every non-Airbus aircraft to the same Boeing configuration.
    const icao = type.icao || '';
    const name = type.name || '';
    const engineModel = type.engines?.model || '';
    this.family = (/^B78/.test(icao) || /787/.test(name)) ? '787'
      : (type.cockpit === 'airbus' ? 'airbus'
      : (type.cockpit === 'embraer' ? 'embraer'
      : (type.cockpit === 'dash8' ? 'regional-turboprop'
      : (type.cat === 'bizjet' ? 'business-jet'
      : (type.cat === 'ga' ? 'general-aviation' : 'boeing')))));
    this.engineArchitecture = /Lycoming|Continental|IO-|O-360|IO-550/i.test(engineModel)
      ? 'piston'
      : (type.engines?.type === 'turboprop' ? 'turboprop' : 'turbofan');
    this.pressurized = ['narrow', 'wide', 'jumbo', 'regional', 'bizjet'].includes(type.cat)
      || ['DH8D', 'AT76', 'PC12'].includes(icao);
    this.electricalStart = this.family === '787' || this.engineArchitecture !== 'turbofan';
    this.electricPacks = this.family === '787';
    this.starterPower = false;
    this.elecBuses = { ac1: false, ac2: false, dc1: false, dc2: false, hot: false };
    const nE = fm.eng.length;
    this.sw = {
      bat: false, extPwr: false, apuMaster: false, apuStart: false, apuBleed: false, apuGen: false, irMode: [0, 0, 0],
      gen: new Array(nE).fill(true), engMaster: new Array(nE).fill(false), engStart: new Array(nE).fill(false), mag: new Array(nE).fill(false), fuelPump: false,
      ignSel: 'NORM', pumpL: [false, false], pumpC: [false, false], pumpR: [false, false], xfeed: false,
      hydElec: [false, false], packs: [true, true], wingAI: false, engAI: false, probeHeat: false,
      lights: { nav: false, beacon: false, strobe: false, landing: false, taxi: false, turnoff: false, logo: false, wing: false, panel: 0.6, flood: 0.4, dome: false, cabin: false, reading: false },
      cabinMode: 'AUTO', readingLights: [false, false], propDeice: false, propSync: false,
      seatbelt: false, noSmoking: true, xpdr: 'STBY', squawk: '2000', autobrake: 'OFF', fdOn: true,
      emerLights: 'ARM', wipers: 0, cabinSigns: true, yawDamper: true,
    };
    this.gpuAvail = false;
    this.iceProtectionRemaining = 0;
    this.irAlignment = [0, 0, 0]; this.irAligned = [false, false, false];
    this.apuN = 0; this.apuAvail = false; this.apuEgt = 20;
    this.ac = false; this.dc = false; this.bleed = false;
    this.hydP = [0, 0, 0];
    const cap = type.mass.fuel;
    this.cap = { L: cap * 0.4, C: cap * 0.2, R: cap * 0.4 };
    this.tanks = { L: 0, C: 0, R: 0 };
    this.setFuel(fm.fuel);
    this.cabinAlt = 0; this.cabinVs = 0;
    this.warnings = []; this.cautions = []; this.memos = [];
    this.master = { warn: false, caut: false };
    this.batV = 25.5;
    this.chime = null;
  }
  setFuel(kg) {
    const w = Math.min(kg, this.cap.L + this.cap.R);
    this.tanks.L = w / 2; this.tanks.R = w / 2; this.tanks.C = Math.max(0, kg - w);
    this.fm.fuel = kg;
  }
  coldAndDark() {
    const s = this.sw;
    s.bat = false; s.extPwr = false; s.apuMaster = false; s.apuStart = false; s.apuBleed = false; s.apuGen = false;
    s.engMaster.fill(false); s.engStart.fill(false); s.mag.fill(false); s.fuelPump = false; s.propDeice = false; s.propSync = false; s.cabinMode = 'AUTO'; s.readingLights = [false, false]; s.lights.cabin = false; s.lights.reading = false; s.pumpL = [false, false]; s.pumpC = [false, false]; s.pumpR = [false, false];
    s.hydElec = [false, false]; s.irMode = [0, 0, 0];
    this.irAlignment = [0, 0, 0]; this.irAligned = [false, false, false];
    for (const k of Object.keys(s.lights)) if (typeof s.lights[k] === 'boolean') s.lights[k] = false;
    for (const e of this.fm.eng) { e.running = false; e.n1 = 0; e.n2 = 0; e.fuel = false; e.egt = 20; }
    this.apuN = 0; this.apuAvail = false; this.apuStarting = false; this.apuEgt = 20;
    this.hydP = [0, 0, 0];
  }
  // ready for taxi: engines running, lights set
  readyToFly(air = false) {
    const s = this.sw;
    s.bat = true; s.apuMaster = false; s.engMaster.fill(true); s.pumpL = [true, true]; s.pumpR = [true, true]; s.pumpC = [this.tanks.C > 0, this.tanks.C > 0];
    s.hydElec = [true, true];
    Object.assign(s.lights, { nav: true, beacon: true, strobe: air, landing: air, taxi: !air, logo: true, wing: false });
    s.seatbelt = true; s.xpdr = air ? 'TA/RA' : 'STBY'; s.probeHeat = true;
    for (const e of this.fm.eng) e.setRunning();
    this.ac = true; this.dc = true;
  }
  // At a gate, begin cold and dark. Ground power is available but must be selected by the pilot or copilot.
  atGate() {
    this.coldAndDark();
    this.gpuAvail = true;
  }
  fuelTotal() { return this.tanks.L + this.tanks.C + this.tanks.R; }
  update(dt) {
    const s = this.sw, fm = this.fm;
    this.iceProtectionRemaining = Math.max(0, this.iceProtectionRemaining - Math.max(0, dt || 0));
    // ---- APU
    if (s.apuMaster && s.bat) {
      if (s.apuStart && this.apuN < 1) this.apuStarting = true;
      if (this.apuStarting || this.apuN > 0) {
        this.apuN = Math.min(100, this.apuN + dt * (this.apuN < 95 ? 2.6 : 1));
        this.apuEgt += ((this.apuN < 60 ? 650 : 420) - this.apuEgt) * dt * 0.3;
      }
      if (this.apuN >= 99.5) { this.apuAvail = true; this.apuStarting = false; s.apuStart = false; }
    } else {
      this.apuN = Math.max(0, this.apuN - dt * 4); this.apuAvail = false; this.apuStarting = false;
      this.apuEgt += (20 - this.apuEgt) * dt * 0.05;
    }
    // ---- electrics
    const engGen = fm.eng.some((e, i) => e.running && e.n2 > 55 && s.gen[i]);
    const ext = s.extPwr && this.gpuAvail;
    const apuGen = this.apuAvail && s.apuMaster && s.apuGen;
    this.dc = s.bat || engGen || ext || this.apuAvail;
    this.ac = engGen || ext || apuGen;
    for (let i = 0; i < 3; i++) {
      if (!s.irMode[i]) { this.irAlignment[i] = 0; this.irAligned[i] = false; }
      else if (this.dc && !this.irAligned[i]) {
        this.irAlignment[i] = Math.min(20, this.irAlignment[i] + dt);
        this.irAligned[i] = this.irAlignment[i] >= 20;
      } else if (!this.dc) { this.irAlignment[i] = 0; this.irAligned[i] = false; }
    }
    // Expose separate bus states for aircraft-specific indications and future failures.
    this.elecBuses.hot = !!s.bat;
    this.elecBuses.ac1 = !!(engGen || ext || apuGen);
    this.elecBuses.ac2 = !!(engGen || ext || apuGen);
    this.elecBuses.dc1 = !!this.dc;
    this.elecBuses.dc2 = !!(s.bat || engGen || ext || this.apuAvail);
    if (s.bat && !this.ac) this.batV = Math.max(21, this.batV - dt * 0.002); else this.batV = Math.min(28, this.batV + dt * 0.01);
    // ---- bleed / starter supply
    const engBleed = fm.eng.some((e) => e.running && e.n2 > 55);
    // Piston engines do not provide pneumatic bleed. Turbofans and turboprops
    // retain the simplified pneumatic supply used for packs and aircraft services.
    this.bleed = (this.family === '787' || this.engineArchitecture === 'piston')
      ? false
      : ((this.apuAvail && s.apuBleed) || engBleed || (this.gpuAvail && this.gpuAir));
    // Starter architecture is selected fleet-wide:
    // - 787: electrically powered starter system.
    // - piston / propeller aircraft: DC starter or starter-generator.
    // - conventional turbofan aircraft: pneumatic start with DC controls.
    this.starterPower = this.family === '787'
      ? !!(this.dc && (this.apuAvail || ext || engGen))
      : (this.electricalStart ? !!this.dc : !!(this.bleed && this.dc));
    // ---- engine start logic. Use the architecture-specific starter supply
    // calculated above: DC starter-generators for piston/turboprop aircraft,
    // pneumatic start with DC controls for conventional turbofans, and the
    // 787's electrically powered start system.
    fm.eng.forEach((e, i) => {
      const startAvailable = this.starterPower;
      if (this.family === 'airbus' && s.ignSel === 'START' && s.engMaster[i] && !e.running && e.n2 < 50 && startAvailable) s.engStart[i] = true;
      if (this.family === 'airbus' && s.ignSel === 'START' && !s.engMaster[i] && !e.running) s.engStart[i] = false;
      if (e.running && e.n2 > 55) s.engStart[i] = false;
    });
    // ---- fuel feed
    const pumpsL = this.ac && (s.pumpL[0] || s.pumpL[1]);
    const pumpsR = this.ac && (s.pumpR[0] || s.pumpR[1]);
    const pumpsC = this.ac && (s.pumpC[0] || s.pumpC[1]) && this.tanks.C > 1;
    const suction = fm.pos.y < 25000 * FT;
    let used = 0;
    fm.eng.forEach((e, i) => {
      const side = i < fm.eng.length / 2 ? 'L' : 'R';
      e.fuel = s.engMaster[i] && this.dc;
      e.starter = s.engStart[i] && this.dc;
      const sidePump = side === 'L' ? pumpsL : pumpsR;
      let tank = pumpsC ? 'C' : side;
      if (!pumpsC && s.xfeed) tank = this.tanks.L > this.tanks.R ? 'L' : 'R';
      e._tank = tank;
      e.fuelPress = pumpsC || sidePump || (s.xfeed && (pumpsL || pumpsR));
      const avail = this.tanks[tank] > 0.5 && (e.fuelPress || suction);
      e._fuelAvail = avail;
      if (e.running) { const ff = e.ff * dt; this.tanks[tank] = Math.max(0, this.tanks[tank] - ff); used += ff; }
    });
    if (this.apuN > 50) { const f = 0.035 * dt; this.tanks.L = Math.max(0, this.tanks.L - f); used += f; }
    fm.fuel = this.fuelTotal();
    // Engine start & update are called by main with the profile-selected starter supply.
    // ---- hydraulics
    fm.eng.forEach((e, i) => { for (const k of (fm.eng.length === 1 ? [0, 1] : [i < fm.eng.length / 2 ? 0 : 1])) this.hydP[k] = e.running ? 3000 : (s.hydElec[k] && this.ac ? 2950 : Math.max(0, this.hydP[k] - dt * 300)); });
    this.hydP[2] = Math.max(this.hydP[0], this.hydP[1]) > 2000 ? 3000 : (this.ac ? 2900 : 0);
    fm.hyd = this.hydP[0] > 1500 || this.hydP[1] > 1500 || this.hydP[2] > 1500;
    // ---- pressurization
    const alt = fm.pos.y / FT;
    const packs = this.pressurized && (this.electricPacks
      ? (this.ac && (s.packs[0] || s.packs[1]))
      : (this.bleed && (s.packs[0] || s.packs[1])));
    const targetCab = packs ? Math.min(8000, Math.max(0, alt * 0.2)) : alt;
    this.cabinVs = clamp((targetCab - this.cabinAlt) * 0.05, -750, packs ? 600 : 3000);
    this.cabinAlt += this.cabinVs * dt / 60 * 60 / 60;
    // ---- icing
    // ---- warnings
    const W = [], C = [], Mm = [];
    if (fm.stall > 0.1 && !fm.onGround && fm.out.ias > 25) W.push('STALL');
    if (fm.eng.some((e) => e.fire)) W.push('ENG FIRE');
    if (this.pressurized && this.cabinAlt > 10000) W.push('CABIN ALTITUDE');
    if (fm.out.ias / KT > this.t.vmo + 6 || fm.out.mach > this.t.mmo + 0.01) W.push('OVERSPEED');
    const agl = fm.out.agl / FT;
    if (!fm.onGround && agl < 750 && fm.surf.gear < 0.9 && fm.ctl.thr.every((v) => v < 0.3) && fm.vel.y < 0) W.push('TOO LOW GEAR');
    if (fm.onGround && fm.ctl.thr.some((v) => v > 0.7) && (fm.ctl.flapIdx === 0 || fm.ctl.park || fm.ctl.speedbrake > 0.1) && fm.out.ias / KT > 5) W.push('CONFIG');
    fm.eng.forEach((e, i) => { if (s.engMaster[i] && !e.running && !e.starter && e.n2 < 15) C.push(`ENG ${i + 1} SHUTDOWN`); if (e.running && !e.fuelPress) C.push(`ENG ${i + 1} FUEL PRESS LO`); });
    if (this.fuelTotal() < this.t.mass.fuel * 0.06) C.push('FUEL LOW');
    if (!this.ac && s.bat) C.push('ELEC AC BUS OFF');
    if (fm.ctl.park && !fm.onGround) C.push('PARK BRAKE ON');
    if (!fm.hyd) C.push('HYD SYS LO PR');
    if (this.iceWarn) C.push('ICE DETECTED');
    if (s.seatbelt) Mm.push('SEAT BELTS'); if (s.noSmoking) Mm.push('NO SMOKING');
    if (fm.ctl.park) Mm.push('PARK BRK');
    if (this.apuAvail) Mm.push('APU AVAIL'); else if (this.apuN > 0) Mm.push('APU START');
    if (s.apuBleed && this.apuAvail) Mm.push('APU BLEED');
    if (fm.ctl.spoilersArmed) Mm.push('GND SPLRS ARMED');
    if (s.autobrake !== 'OFF') Mm.push('AUTO BRK ' + s.autobrake);
    if (s.wingAI) Mm.push('WING A.ICE'); if (s.engAI) Mm.push('ENG A.ICE');
    if (s.propDeice) Mm.push('PROP DEICE');
    if (this.iceProtectionRemaining > 0) Mm.push('DE-ICE FLUID ACTIVE');
    if (fm.surf.spoiler > 0.05 && !fm.onGround) Mm.push('SPEED BRK');
    const newW = W.some((w) => !this.warnings.includes(w));
    const newC = C.some((c) => !this.cautions.includes(c));
    if (newW) this.master.warn = true;
    if (newC) this.master.caut = true;
    if (!W.length) this.master.warn = false;
    this.warnings = W; this.cautions = C; this.memos = Mm;
    return used;
  }
}
