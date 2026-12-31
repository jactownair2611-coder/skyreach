// Flight control law (fly-by-wire style), autopilot, autothrust, LNAV/VNAV, ILS approach,
// autoland (flare/retard/rollout) and autobrake.
import { DEG, RAD, KT, FT, NM, G, clamp, lerp, angDiff, headingVec, vecHeading, wrap360 } from '../core/math.js';
import { routeDistRemaining, ilsFor } from './nav.js';

const kRoll = (ias) => clamp(Math.pow(150 / Math.max(ias, 60), 1.5), 0.3, 2.2);

// A damped, bounded ILS vertical-speed command. Glide-slope dot error is
// converted to geometric height error, then combined with vertical-rate
// damping. A slew limit prevents a noisy deviation sample from commanding
// a sudden climb/descent reversal.
export function glideSlopeVerticalSpeed(groundSpeed, deviationDots, distance, actualVs, previousCommand, dt) {
  const gs = Math.max(0, Number(groundSpeed) || 0);
  const pathVs = -gs * Math.tan(3 * DEG);
  const dots = Number.isFinite(deviationDots) ? deviationDots : 0;
  const range = clamp(Number(distance) || 0, 0, 22000);
  const angleError = dots * 0.35 * DEG;
  const heightError = Math.tan(angleError) * range;
  const rateError = (Number(actualVs) || 0) - pathVs;
  const correction = clamp(heightError * 0.010 - rateError * 0.16, -2.0, 2.0);
  const rawTarget = clamp(pathVs + correction, -20, 1.5);
  const previous = Number.isFinite(previousCommand) ? previousCommand : pathVs;
  const maxStep = 1.5 * Math.max(0, Number(dt) || 0);
  return previous + clamp(rawTarget - previous, -maxStep, maxStep);
}
export class Autopilot {
  constructor(fm, sys) {
    this.fm = fm; this.sys = sys; this.t = fm.t;
    this.mcp = { spd: 250, mach: 0.78, machMode: false, hdg: 0, alt: 5000, vs: 0, fpa: 0, ap: false, at: false, fd: true, autoland: true, bankLimit: 25 };
    this.lat = 'MAN'; this.ver = 'MAN'; this.thr = 'MAN';
    this.armed = { lnav: false, vnav: false, loc: false, gs: false };
    this.route = null; this.ils = null; this.navFreq = null;
    this.gammaT = 0; this.thetaT = 0; this.phiT = 0;
    this.thrCmd = 0; this.atInt = 0;
    this.law = 'normal';
    this.flare = false; this.retard = false; this.rollout = false;
    this.abrake = { active: false, int: 0 };
    this.fmaMsg = '';
    this.v1 = this.t.vr - 5; this.vr = this.t.vr; this.v2 = this.t.vr + 8; this.vref = this.t.vref;
    this.costIndex = 40;
    this.decel = 0; this.lastGs = 0;
    this.ilsDev = { loc: null, gs: null, dist: null };
  }
  get engaged() { return this.mcp.ap; }
  engageAP() {
    if (this.fm.onGround) return false;
    this.mcp.ap = true;
    if (this.lat === 'MAN') { this.lat = 'HDG'; this.mcp.hdg = Math.round(this.fm.heading); }
    if (this.ver === 'MAN') { this.ver = 'VS'; this.mcp.vs = Math.round(this.fm.out.vs / FT * 60 / 100) * 100; }
    return true;
  }
  disconnectAP(reason = '') { if (this.mcp.ap) { this.mcp.ap = false; this.apDiscAlert = 3; this.fmaMsg = 'AP OFF ' + reason; } if (!this.mcp.fd) { this.lat = 'MAN'; this.ver = 'MAN'; } }
  engageAT() { this.mcp.at = true; if (this.thr === 'MAN') this.thr = 'SPD'; this.thrCmd = Math.max(...this.fm.ctl.thr); }
  disconnectAT() { this.mcp.at = false; this.thr = 'MAN'; }
  resolveILS() {
    const planned = this.route?.ils || ilsFor(this.route?.dest, this.route?.arrRwy);
    const candidates = [
      planned,
      this.route?.ils,
      this.route?.arrival?.ils,
      this.route?.arrRwy?.end?.ils,
      this.fm?.ils,
      this.fm?.route?.ils,
      this.ils,
    ];
    const ils = candidates.find((item) => item && item.end && Number.isFinite(Number(item.freq)));
    if (ils && ils !== this.ils) this.tuneILS(ils);
    return this.ils;
  }
  setLat(m) {
    if (m === 'HDG') { this.lat = 'HDG'; this.armed.lnav = false; this.armed.loc = false; }
    if (m === 'LNAV') { if (!this.route) return false; if (!this.t.lnav) return false; if (this.fm.onGround) { this.armed.lnav = true; } else this.lat = 'LNAV'; }
    if (m === 'LOC') {
      const ils = this.resolveILS();
      if (!ils) { this.fmaMsg = 'NO DESTINATION ILS'; return false; }
      this.armed.loc = true;
      this.fmaMsg = 'LOC ARMED';
    }
    return true;
  }
  setVer(m) {
    const fm = this.fm;
    if (m === 'ALT') { this.mcp.alt = Math.round(fm.pos.y / FT / 100) * 100; this.ver = 'ALT'; this.armed.vnav = false; }
    if (m === 'VS') { this.ver = 'VS'; this.mcp.vs = Math.round(fm.out.vs / FT * 60 / 100) * 100; this.armed.vnav = false; }
    if (m === 'FLCH') { this.gInt = undefined; this.ver = 'FLCH'; this.gammaT = Math.asin(clamp(fm.out.vs / Math.max(fm.out.tas, 30), -0.3, 0.3)); this.armed.vnav = false; if (this.mcp.at) this.thr = this.mcp.alt * FT > fm.pos.y ? 'THR CLB' : 'IDLE'; }
    if (m === 'VNAV') { if (!this.route || !this.t.vnav) return false; if (fm.onGround) this.armed.vnav = true; else { this.gInt = undefined; this.ver = 'VNAV'; this.gammaT = Math.asin(clamp(fm.out.vs / Math.max(fm.out.tas, 30), -0.3, 0.3)); } }
    if (m === 'APP') {
      const ils = this.resolveILS();
      if (!ils) { this.fmaMsg = 'NO DESTINATION ILS'; return false; }
      this.armed.loc = true;
      this.armed.gs = true;
      this.gsVsT = undefined; this.gErrI = 0;
      this.fmaMsg = 'LOC G/S ARMED';
    }
    return true;
  }
  tuneILS(ils) {
    const next = ils && ils.end && ils.freq ? ils : null;
    if (next !== this.ils) {
      this.armed.loc = false; this.armed.gs = false;
      if (this.lat === 'LOC') this.lat = 'HDG';
      if (this.ver === 'GS') this.ver = 'VS';
      this.gsVsT = undefined; this.gErrI = 0;
    }
    this.ils = next;
    this.navFreq = next ? next.freq : null;
    this.fmaMsg = next ? 'ILS ' + next.freq + ' SET' : 'ILS NOT TUNED';
    return !!next;
  }

  ilsDeviation() {
    const ils = this.ils, fm = this.fm;
    if (!ils) { this.ilsDev = { loc: null, gs: null, dist: null }; return this.ilsDev; }
    const e = ils.end;
    const u = headingVec(ils.course);
    const along = (fm.pos.x - e.thr.x) * u.x + (fm.pos.z - e.thr.z) * u.z; // negative before threshold
    const xte = (fm.pos.x - e.thr.x) * (-u.z) + (fm.pos.z - e.thr.z) * u.x; // positive to the right
    // Use runway-frame cross-track geometry, not the bearing to a distant
    // localizer point. This keeps the course scale consistent at 30 NM and
    // avoids the false narrow capture band that made LOC appear usable only
    // when the aircraft spawned close to the airport.
    const locDeg = Math.atan2(xte, Math.max(300, -along)) * RAD;
    const distGs = Math.max(10, -along + 300);
    const h = fm.pos.y - fm.gearH * 0.3 - ils.elev;
    const gsAng = Math.atan2(h, distGs) * RAD;
    const dist = Math.hypot(fm.pos.x - e.thr.x, fm.pos.z - e.thr.z);
    const valid = dist < 30 * NM && Math.abs(angDiff(fm.heading, ils.course)) < 100
      && along < 0 && Math.abs(locDeg) < 35;
    this.ilsDev = { loc: valid ? -locDeg / 0.35 : null, gs: valid ? (3 - gsAng) / 0.35 : null, dist, along, xte, gsAng, h };
    return this.ilsDev;
  }

  // input: pilot { pitch, roll, yaw, tiller, thrLever (array or null), brakeL, brakeR, toga, revCmd }
  update(dt, input) {
    const fm = this.fm, o = fm.out, m = this.mcp, ctl = fm.ctl;
    if (!o.ias && o.ias !== 0) return;
    const ias = o.ias / KT, theta = fm.pitch, phi = fm.bank, hdg = fm.heading;
    const tas = Math.max(o.tas, 20);
    const gamma = Math.asin(clamp(o.vs / tas, -1, 1)) * RAD;
    const alpha = o.alpha || 0;
    const agl = o.agl / FT;
    const dev = this.ilsDeviation();
    const wxSample = this.weather?.sample ? this.weather.sample(fm.pos.x, fm.pos.z) : null;
    const shear = this.weather?.windShearAt ? this.weather.windShearAt(fm.pos.x, fm.pos.y, fm.pos.z) : 0;
    const apTurbulenceNow = this.weather?.turbulenceAt ? this.weather.turbulenceAt(fm.pos, o.agl || 0) : 0;
    const aircraftCat = this.t.cat || 'narrow';
    const shearLimit = aircraftCat === 'ga' ? 8 : aircraftCat === 'regional' ? 11 : 15;
    const turbulenceLimit = aircraftCat === 'ga' ? 1.45 : aircraftCat === 'regional' ? 2.0 : aircraftCat === 'turboprop' ? 1.8 : 2.55;
    const windKt = wxSample ? wxSample.windSpd / KT : 0;
    const crosswindKt = wxSample && this.ils ? Math.abs(Math.sin((wxSample.windDir + 180 - this.ils.course) * Math.PI / 180) * windKt) : 0;
    const crosswindLimit = aircraftCat === 'ga' ? 12 : aircraftCat === 'regional' ? 25 : aircraftCat === 'turboprop' ? 20 : this.t.mass.mtow > 180000 ? 35 : aircraftCat === 'wide' ? 32 : 30;
    this.accKt = this.accKt === undefined ? 0 : lerp(this.accKt, ((o.ias - (this.prevIasA ?? o.ias)) / Math.max(dt, 1e-3)) / KT, clamp(dt * 2, 0, 1));
    this.prevIasA = o.ias;
    if (this.apDiscAlert) this.apDiscAlert = Math.max(0, this.apDiscAlert - dt);
    // pilot override disconnects
    if (m.ap && (Math.abs(input.pitch) > 0.35 || Math.abs(input.roll) > 0.35) && !this.rollout) this.disconnectAP('OVERRIDE');
    if (m.ap && !this.sys.ac) this.disconnectAP('ELEC');
    if (m.ap && !fm.onGround && agl < 2500 && (shear > shearLimit || apTurbulenceNow > turbulenceLimit)) {
      this.disconnectAP(shear > shearLimit ? 'WIND SHEAR' : 'TURBULENCE');
    }
    if (m.ap && !fm.onGround && agl < 1000 && (this.lat === 'LOC' || this.ver === 'GS') && crosswindKt > crosswindLimit) {
      this.disconnectAP('CROSSWIND LIMIT');
      this.fmaMsg = 'CROSSWIND LIMIT - GO AROUND';
    }
    // CAT-I style decision gate: below 200 ft AGL without the required 550 m visibility,
    // the approach is no longer continued automatically.
    if (!fm.onGround && m.ap && (this.lat === 'LOC' || this.ver === 'GS' || this.ver === 'FLARE')
      && agl < 200 && wxSample && wxSample.vis < 550) {
      this.disconnectAP('MINIMUMS');
      this.fmaMsg = 'MINIMUMS - GO AROUND';
      // Leave pitch control to the pilot; autothrust advances to TOGA for the missed approach.
      this.mcp.at = true; this.thr = 'TOGA'; this.thrCmd = 1;
    }
    // speed target
    const machNow = o.mach;
    if (!m.machMode && fm.pos.y > 29000 * FT && this.ver !== 'MAN' && machNow > 0.7) { m.machMode = true; m.mach = Math.round(machNow * 100) / 100; }
    if (m.machMode && fm.pos.y < 28000 * FT) { m.machMode = false; m.spd = Math.round(ias); }
    let spdT = m.machMode ? m.mach * o.a * Math.sqrt(o.rho / 1.225) / KT : m.spd;
    // ---- VNAV speed/altitude targets
    let vnavAlt = null;
    if (this.route) {
      const r = this.route;
      // sequence waypoint (LNAV logic also sequences)
      const distRem = routeDistRemaining(r, fm.pos.x, fm.pos.z);
      this.distRem = distRem;
      const destElev = r.ils ? r.ils.elev : 0;
      const pathAlt = destElev + 50 * FT + distRem * Math.tan(3 * DEG) * 1.0;
      this.todDist = Math.max(0, (r.cruise - destElev) / Math.tan(3 * DEG));
      if (this.ver === 'VNAV') {
        const phase = fm.pos.y < r.cruise - 150 && pathAlt > fm.pos.y + 300 ? 'CLB' : pathAlt < fm.pos.y - 60 || distRem < this.todDist ? 'DES' : 'CRZ';
        this.vnavPhase = phase;
        const a = r.legs[r.active];
        if (phase === 'CLB') {
          vnavAlt = Math.min(r.cruise, m.alt * FT);
          if (a && a.alt && a.alt.below) vnavAlt = Math.min(vnavAlt, a.alt.below);
          spdT = fm.pos.y < 10000 * FT ? 250 : Math.min(this.t.vmo - 15, 300);
        } else if (phase === 'CRZ') { vnavAlt = Math.min(r.cruise, m.alt * FT); spdT = fm.pos.y < 10000 * FT ? 250 : Math.min(this.t.vmo - 20, 290); }
        else {
          vnavAlt = Math.max(pathAlt, m.alt * FT);
          if (a && a.alt && a.alt.at && r.active >= r.legs.length - 3) vnavAlt = Math.max(vnavAlt, a.alt.at - 20);
          spdT = fm.pos.y < 10500 * FT ? 250 : Math.min(this.t.vmo - 30, 280);
          if (a && a.spd) spdT = Math.min(spdT, a.spd + (distRem > 15 * NM ? 20 : 0));
          if (distRem < 14 * NM) spdT = Math.min(spdT, 200);
          if (distRem < 8 * NM) spdT = Math.min(spdT, this.vref + 25);
          if (distRem < 5.5 * NM) spdT = this.vref + 5;
        }
        if (m.machMode && phase !== 'DES') spdT = Math.min(spdT, m.mach * o.a * Math.sqrt(o.rho / 1.225) / KT);
        this.vnavSpd = spdT;
      }
    }
    if (this.ver === 'GS' || this.ver === 'FLARE') spdT = this.vnavSpd && this.ver === 'GS' && !this.route ? spdT : spdT;
    this.spdTarget = spdT;

    // ---- arming captures
    if (this.armed.lnav && !fm.onGround && agl > 50) { this.lat = 'LNAV'; this.armed.lnav = false; }
    if (this.armed.vnav && !fm.onGround && agl > 400) { this.gInt = undefined; this.ver = 'VNAV'; this.armed.vnav = false; this.gammaT = gamma * DEG; }
    if (this.armed.loc && dev.loc !== null && Math.abs(dev.loc) < 1.6 && Math.abs(angDiff(hdg, this.ils.course)) < 70) { this.lat = 'LOC'; this.armed.loc = false; }
    // Glide-slope capture is made from below (positive deviation), with a
    // small tolerance for noise at the centre. The previous sign window only
    // captured aircraft already above the beam.
    if (this.armed.gs && this.lat === 'LOC' && dev.gs !== null && dev.gs > -0.15 && dev.gs < 1.5) {
      this.ver = 'GS'; this.armed.gs = false;
      this.gsVsT = undefined;
      this.gErrI = 0;
      this.flareTheta = undefined;
    }
    // takeoff -> SRS / runway track until engagement
    if (this.ver === 'SRS' && agl > 1500 && !this.armed.vnav) { if (this.mcp.at && this.thr === 'TOGA') this.thr = 'THR CLB'; if (this.mcp.alt * FT > fm.pos.y + 100) { this.ver = 'FLCH'; } else { this.ver = 'ALT*'; this.capVs = fm.out.vs; } }

    // ---- lateral guidance (target bank)
    let phiT = null;
    const bl = m.bankLimit;
    if (this.lat === 'HDG') phiT = clamp(angDiff(hdg, m.hdg) * 1.3, -bl, bl);
    else if (this.lat === 'LNAV' && this.route) {
      const r = this.route;
      let a = r.legs[r.active], p = r.legs[r.active - 1];
      if (a && p) {
        const crs = vecHeading(a.x - p.x, a.z - p.z);
        const u = headingVec(crs);
        const xte = (fm.pos.x - p.x) * (-u.z) + (fm.pos.z - p.z) * u.x;
        const toGo = (a.x - fm.pos.x) * u.x + (a.z - fm.pos.z) * u.z;
        // turn anticipation
        const n = r.legs[r.active + 1];
        let antic = 300;
        if (n) { const nc = vecHeading(n.x - a.x, n.z - a.z); const dA = Math.abs(angDiff(crs, nc)); const R = tas * tas / (G * Math.tan(bl * DEG)); antic = Math.min(R * Math.tan(dA * DEG / 2), 8000) + tas * 1.5; }
        if (toGo < antic && r.active < r.legs.length - 1) { r.active++; }
        else if (toGo < 0 && r.active >= r.legs.length - 1) { /* end of route */ }
        const wxTurb = this.weather?.turbulenceAt ? this.weather.turbulenceAt(fm.pos, agl * FT) : 0;
        const trackGain = 1.6 + Math.min(0.55, wxTurb * 0.18);
        const trkT = wrap360(crs - clamp(xte * 0.012, -40, 40));
        phiT = clamp(angDiff(o.trk, trkT) * trackGain, -bl, bl);
        this.xte = xte;
      }
    } else if ((this.lat === 'LOC' || this.armed.loc) && this.ils && dev.xte !== undefined && dev.along < 0 && dev.dist < 30 * NM) {
      // While LOC is armed, actively intercept the beam instead of waiting
      // for an already-captured deviation. Once captured, the same bounded
      // cross-track controller tracks the runway centreline.
      const xte = dev.xte;
      const gain = clamp(dev.dist / 8000, 0.3, 1.2);
      const wxTurb = this.weather?.turbulenceAt ? this.weather.turbulenceAt(fm.pos, agl * FT) : 0;
      const locGain = 1.5 + Math.min(0.65, wxTurb * 0.22);
      const interceptLimit = this.armed.loc ? 25 : 30;
      const trkT = wrap360(this.ils.course - clamp(xte * 0.06 / gain, -interceptLimit, interceptLimit));
      phiT = clamp(angDiff(o.trk, trkT) * locGain, -bl, bl);
      if (agl < 200) phiT = clamp(phiT, -5, 5);
    } else if (this.lat === 'ROLLOUT') phiT = 0;
    else if (this.lat === 'RWY') phiT = 0;

    // ---- vertical guidance (target vertical speed or flight path)
    let vsT = null; // m/s
    const altT = m.alt * FT;
    const capT = (target, maxVs) => clamp((target - fm.pos.y) * 0.09, -maxVs, maxVs);
    if ((this.ver === 'ALT' || this.ver === 'ALT*' || this.ver === 'VS') && this.mcp.at && this.thr !== 'SPD' && this.thr !== 'TOGA') this.thr = 'SPD';
    if ((this.ver === 'ALT' || this.ver === 'ALT*') && this.thr === 'TOGA' && this.mcp.at && agl > 1500) this.thr = 'SPD';
    if (this.ver === 'ALT' || this.ver === 'ALT*') { vsT = capT(altT, this.ver === 'ALT' ? 5 : Math.max(5, Math.abs(this.capVs || 8))); if (Math.abs(altT - fm.pos.y) < 15) this.ver = 'ALT'; }
    else if (this.ver === 'VS') {
      vsT = m.vs * FT / 60;
      if ((vsT > 0 && fm.pos.y > altT - Math.abs(o.vs) * 9) || (vsT < 0 && fm.pos.y < altT + Math.abs(o.vs) * 9)) { this.ver = 'ALT*'; this.capVs = o.vs; }
    } else if (this.ver === 'FLCH' || (this.ver === 'VNAV' && this.vnavPhase === 'CLB') || this.ver === 'SRS') {
      // speed on elevator
      const tgtAlt = this.ver === 'VNAV' ? vnavAlt : altT;
      const climbing = this.ver === 'SRS' || tgtAlt > fm.pos.y;
      let sT = this.ver === 'SRS' ? this.v2 + 10 : spdT;
      if (this.ver === 'SRS') sT = Math.max(sT, Math.min(ias, this.v2 + 15));
      const accKt = this.accKt || 0;
      const errS = ias - sT;
      if (this.gInt === undefined) { this.gInt = 0; this.gF = gamma; }
      this.gInt = clamp(this.gInt + errS * 0.01 * dt, -2, 2);
      // zero-acceleration flight path (gamma + accel/g) plus speed error correction
      const gDeg = gamma + clamp(accKt * 3.0, -6, 6) + clamp(errS * 0.3, -6, 6) + this.gInt;
      this.gF = lerp(this.gF ?? gamma, gDeg, clamp(dt * 1.5, 0, 1));
      const gMin = climbing ? (errS < -8 ? -4 : 0) : -9;
      this.gammaT = clamp(this.gF, gMin, climbing ? 16 : 1.5) * DEG;
      if (this.ver === 'SRS') this.gammaT = Math.min(this.gammaT, 15 * DEG - alpha * DEG);
      vsT = Math.sin(this.gammaT) * tas;
      if (this.ver !== 'SRS' && Math.abs(tgtAlt - fm.pos.y) < Math.max(80, Math.abs(o.vs) * 10)) {
        if (this.ver === 'FLCH') { this.ver = 'ALT*'; this.capVs = o.vs; }
        else vsT = capT(tgtAlt, Math.max(4, Math.abs(o.vs)));
      }
      if (this.mcp.at && this.ver !== 'SRS') this.thr = climbing ? 'THR CLB' : 'IDLE';
      if (this.ver === 'VNAV' && Math.abs(tgtAlt - fm.pos.y) < 60 && this.mcp.at) this.thr = 'SPD';
    } else if (this.ver === 'VNAV') {
      if (this.vnavPhase === 'CRZ') { vsT = capT(vnavAlt, 6); if (this.mcp.at) this.thr = 'SPD'; }
      else { // DES path
        const pathVs = -o.gs * Math.tan(3 * DEG);
        vsT = Math.min(0, pathVs + (vnavAlt - fm.pos.y) * 0.04);
        vsT = Math.max(vsT, -20);
        if (vnavAlt <= m.alt * FT + 1) vsT = capT(m.alt * FT, Math.abs(pathVs) + 2);
        if (this.mcp.at) this.thr = 'SPD';
        this.dragReq = fm.pos.y > vnavAlt + 300 && ias > spdT + 10;
      }
    } else if (this.ver === 'GS' && this.ils) {
      this.gsVsT = glideSlopeVerticalSpeed(
        o.gs, dev.gs, dev.dist, o.vs, this.gsVsT, dt
      );
      vsT = this.gsVsT;
      if (this.mcp.at) { this.thr = 'SPD'; spdT = Math.min(spdT, this.vref + 5); this.spdTarget = spdT; }
      if (m.ap && m.autoland && agl < 50 && agl > 0) {
        this.ver = 'FLARE'; this.flare = true;
        this.armed.gs = this.armed.loc = false;
        this.gErrI = 0; this.flareTheta = undefined;
      }
    }
    if (this.ver === 'FLARE') {
      // Flare is a one-way transition. A small radio-altitude bounce must not
      // re-arm the glide-slope capture loop and restart pitch hunting.
      this.gErrI = lerp(this.gErrI || 0, 0, clamp(dt * 2, 0, 1));
      const flareTarget = -(0.75 + clamp(agl, 0, 50) * 0.035);
      vsT = Math.min(0, Math.max(flareTarget, o.vs - 1.0));
      if (agl < 30 && this.mcp.at) this.thr = 'RETARD';
      phiT = 0;
      if (fm.onGround && fm.wow[1] && fm.wow[2]) { this.ver = 'ROLLOUT'; this.lat = 'ROLLOUT'; this.rollout = true; }
    }
    if (this.ver === 'ROLLOUT') { vsT = null; }

    // ---- FD / AP attitude targets
    let thetaT, phiCmd;
    const active = m.ap;
    if (vsT !== null) {
      const gT = Math.asin(clamp(vsT / tas, -0.35, 0.35)) * RAD;
      const precisionApproach = this.ver === 'GS' || this.ver === 'FLARE';
      const integralGain = precisionApproach ? 0.035 : 0.3;
      const integralLimit = precisionApproach ? 0.55 : 3;
      this.gErrI = clamp((this.gErrI || 0) + (gT - gamma) * dt * integralGain,
        -integralLimit, integralLimit);
      if (this.ver === 'FLARE') this.gErrI = lerp(this.gErrI, 0, clamp(dt * 2, 0, 1));
      if (fm.onGround) this.gErrI = 0;
      let tgt = gT + alpha * Math.cos(phi * DEG) + this.gErrI;
      if (this.ver === 'FLARE') {
        // flare: pitch-attitude law referenced to the attitude at flare initiation
        if (this.flareTheta === undefined) this.flareTheta = theta;
        tgt = clamp(this.flareTheta + (vsT - o.vs) * 1.6, this.flareTheta - 1, this.flareTheta + 5);
      } else this.flareTheta = undefined;
      // alpha protection in AP modes
      const aProt = 10.5 + fm.surf.slat * 3;
      if (alpha > aProt) tgt = Math.min(tgt, theta - (alpha - aProt) * 1.5);
      this.thetaT = clamp(tgt, -12, 22);
    }
    if (phiT !== null) this.phiT += clamp(phiT - this.phiT, -4 * dt, 4 * dt);
    this.fd = { pitch: vsT !== null ? this.thetaT - theta : null, roll: phiT !== null ? this.phiT - phi : null };

    // ---- inner loops / control law
    const qd = fm.w.z * RAD, pd = fm.w.x * RAD;
    const rawApTurbulence = this.weather?.turbulenceAt ? this.weather.turbulenceAt(fm.pos, agl * FT) : 0;
    const apResponse = this.t.cat === 'ga' ? 1.45 : this.t.cat === 'regional' ? 1.12 : this.t.cat === 'turboprop' ? 1.25 : this.t.cat === 'wide' ? 0.8 : this.t.mass.mtow > 180000 ? 0.72 : 0.95;
    const apTurbulence = rawApTurbulence * apResponse;
    // Slightly firmer attitude damping in turbulence helps the AP recover deviations
    // without pretending the aircraft is immune to the gusts.
    const kq = clamp(Math.pow(150 / Math.max(ias, 60), 2), 0.25, 2.5) * Math.sqrt(clamp(this.t.mass.mtow / 78000, 1, 5)) * (1 + Math.min(0.22, apTurbulence * 0.07));
    if (fm.onGround) {
      // direct law on ground
      ctl.elev = input.pitch;
      ctl.ail = input.roll;
      this.gammaT = 0;
      this.manTheta = theta; this.manPhi = 0;
      if (this.rollout) { ctl.elev = clamp(-0.1 - theta * 0.05, -0.4, 0.2); }
      this.thetaT = theta;
    } else if (active && vsT !== null) {
      ctl.elev = clamp(kq * (0.09 * (this.thetaT - theta) - 0.22 * qd), -1, 1);
    } else if (this.law === 'direct') {
      ctl.elev = input.pitch;
    } else {
      // FBW normal law: stick commands flight-path rate, neutral holds path, auto-trim
      if (this.manGamma === undefined || this.prevGround || this.wasActive) this.manGamma = gamma;
      // on stick release, settle on (close to) the current flight path instead of overshooting
      if (Math.abs(input.pitch) < 0.02 && Math.abs(this.prevStickP || 0) >= 0.02) this.manGamma = gamma + (this.manGamma - gamma) * 0.1;
      this.prevStickP = input.pitch;
      if (agl < 50 && Math.abs(input.pitch) < 0.05) this.manGamma = Math.min(this.manGamma, gamma + 0.3);
      this.manGamma = clamp(this.manGamma + input.pitch * 6 * dt * (Math.abs(phi) > 33 ? 0.5 : 1), -15, 18);
      if (Math.abs(input.pitch) > 0.02) this.manGamma = lerp(this.manGamma, gamma + input.pitch * 8, dt * 1.0);
      const tT = clamp(alpha + this.manGamma, -15, 25);
      ctl.elev = clamp(kq * (0.1 * (tT - theta) - 0.22 * qd) + input.pitch * 0.25, -1, 1);
      // alpha protection
      if (fm.stall > 0 || alpha > 12 + fm.surf.slat * 3) ctl.elev = Math.min(ctl.elev, -0.2);
    }
    if (!fm.onGround) this.manGamma = this.manGamma ?? gamma;
    this.wasActive = !!(active && vsT !== null);
    if (fm.onGround) this.manGamma = undefined;
    this.prevGround = fm.onGround;
    // auto-trim (integrates elevator to zero)
    if (!fm.onGround) fm.ctl.trim = clamp(fm.ctl.trim + ctl.elev * dt * 0.5, -2.5, 2.5);
    else if (!this.rollout) fm.ctl.trim += (this.toTrim(fm) - fm.ctl.trim) * dt * 0.5;
    // roll
    if (!fm.onGround) {
      if (active && phiT !== null) phiCmd = this.phiT;
      else if (this.law === 'direct') phiCmd = null;
      else {
        if (this.manPhi === undefined) this.manPhi = phi;
        if (Math.abs(input.roll) > 0.05) {
          // stick deflection commands a roll rate (full stick = 15 deg/s), bank limited to 67 deg
          let pCmd = input.roll * 15;
          if (phi * Math.sign(pCmd) > 60) pCmd *= clamp((67 - Math.abs(phi)) / 7, 0, 1);
          const phNeed = (pCmd * DEG) * fm.b / (2 * tas);
          const ff = (0.48 * phNeed) / 0.135;
          ctl.ail = clamp(ff + 0.03 * kRoll(ias) * (pCmd - pd), -1, 1);
          this.manPhi = phi; phiCmd = undefined;
        } else {
          // neutral stick holds the bank angle; beyond 33 deg it returns towards 33
          if (Math.abs(this.manPhi) > 33) this.manPhi -= Math.sign(this.manPhi) * 5 * dt;
          phiCmd = this.manPhi;
        }
      }
      if (phiCmd !== null && phiCmd !== undefined) { const kr = clamp(Math.pow(150 / Math.max(ias, 60), 1.5), 0.3, 2.2) * (1 + Math.min(0.3, apTurbulence * 0.1)); ctl.ail = clamp(kr * (0.045 * (phiCmd - phi) - 0.12 * pd), -1, 1); }
      else if (this.law === 'direct' || active) ctl.ail = input.roll;
      if (active) this.manPhi = phi;
    }
    // yaw damper / turn coordination
    if (!fm.onGround) {
      const r = -fm.w.y * RAD;
      const rCoord = (G * Math.tan(phi * DEG) / tas) * RAD;
      ctl.rud = clamp(input.yaw + (this.sys.sw.yawDamper ? (0.03 * (o.beta || 0) - 0.04 * (r - rCoord)) : 0), -1, 1);
      ctl.tiller = 0;
    } else {
      ctl.rud = input.yaw;
      ctl.tiller = clamp(input.tiller + input.yaw * 0.12, -1, 1);
      if (this.rollout && this.ils) {
        const xte = dev.xte;
        const he = angDiff(this.ils.course, hdg);
        const c = clamp(-xte * 0.04 - he * 0.12, -1, 1);
        ctl.rud = c; ctl.tiller = c * 0.15;
        if (ias < 30) { this.rollout = false; this.disconnectAP('ROLLOUT END'); this.lat = 'MAN'; this.ver = 'MAN'; }
      }
    }

    // ---- autothrust
    const thrLever = input.thr;
    if (input.toga) { if (fm.onGround) { this.ver = 'SRS'; this.lat = this.armed.lnav ? 'RWY' : 'RWY'; this.thr = 'TOGA'; this.mcp.at = true; this.gammaT = 0; this.gInt = undefined; } else { this.thr = 'TOGA'; this.ver = 'SRS'; this.lat = 'HDG'; this.mcp.hdg = Math.round(hdg); this.gammaT = gamma * DEG; this.flare = false; } }
    if (this.mcp.at) {
      let cmd = this.thrCmd;
      if (this.thr === 'TOGA') cmd = 1;
      else if (this.thr === 'THR CLB') cmd = 0.9;
      else if (this.thr === 'IDLE') cmd = 0;
      else if (this.thr === 'RETARD') cmd = 0;
      else if (this.thr === 'SPD') {
        const acc = (o.ias - (this.lastIas ?? o.ias)) / Math.max(dt, 1e-3);
        const err = spdT - ias;
        this.atInt = clamp(this.atInt + err * dt * 0.004, -0.4, 0.6);
        cmd = clamp(0.45 + this.atInt + err * 0.03 - acc / KT * 0.05, 0, 1);
      }
      this.thrCmd += clamp(cmd - this.thrCmd, -dt * 0.25, dt * 0.25);
      if (thrLever && thrLever.moved) { this.disconnectAT(); }
      else ctl.thr.fill(this.thrCmd);
      if (fm.onGround && this.thr === 'RETARD') { this.disconnectAT(); ctl.thr.fill(0); }
    }
    if (!this.mcp.at && thrLever) for (let i = 0; i < ctl.thr.length; i++) ctl.thr[i] = thrLever.v[i] ?? ctl.thr[i];
    this.lastIas = o.ias;
    // reversers (pilot)
    for (let i = 0; i < ctl.rev.length; i++) ctl.rev[i] = !!input.rev && fm.onGround;
    for (let i = 0; i < fm.eng.length; i++) fm.eng[i].revCmd = ctl.rev[i];

    // ---- brakes / autobrake
    const gs = o.gs;
    const decel = (this.lastGs - gs) / Math.max(dt, 1e-3);
    this.lastGs = gs;
    const ab = this.sys.sw.autobrake;
    if (ab !== 'OFF' && fm.onGround) {
      const rto = ab === 'RTO';
      const trigger = rto ? (ias > 80 && ctl.thr.every((v) => v < 0.1) && this.wasTakeoff) : fm.surf.groundSpoiler > 0.5;
      if (trigger) this.abrake.active = true;
    }
    if (input.brakeL > 0.3 || input.brakeR > 0.3 || gs < 3 || (!fm.onGround && this.abrake.active)) { if (this.abrake.active && fm.onGround && gs >= 3) this.sys.sw.autobrake = 'OFF'; this.abrake.active = false; this.abrake.int = 0; }
    let bL = input.brakeL, bR = input.brakeR;
    if (this.abrake.active) {
      const tgt = { LO: 1.7, MED: 3.0, MAX: 5.5, RTO: 6.5 }[ab] || 2;
      this.abrake.int = clamp(this.abrake.int + (tgt - decel) * dt * 0.25, 0, 1);
      bL = Math.max(bL, this.abrake.int); bR = Math.max(bR, this.abrake.int);
    }
    ctl.brakeL = bL; ctl.brakeR = bR;
    if (fm.onGround && ctl.thr.some((v) => v > 0.6) && ias > 40) this.wasTakeoff = true;
    if (!fm.onGround && agl > 400) this.wasTakeoff = false;
    if (!fm.onGround && this.rollout) this.rollout = false;
  }
  toTrim(fm) { return 0.4; }
  fma() {
    const thr = this.mcp.at ? this.thr : '';
    const lat = this.lat === 'MAN' ? '' : this.lat;
    const ver = this.ver === 'MAN' ? '' : this.ver === 'VNAV' ? 'VNAV ' + (this.vnavPhase || '') : this.ver;
    const arm = [this.armed.lnav && 'LNAV', this.armed.loc && 'LOC', this.armed.gs && 'G/S', this.armed.vnav && 'VNAV'].filter(Boolean).join(' ');
    const ap = this.mcp.ap ? (this.ver === 'GS' || this.ver === 'FLARE' || this.ver === 'ROLLOUT' ? 'LAND 3' : 'AP1') : this.mcp.fd ? 'FD' : '';
    return { thr, lat, ver, arm, ap };
  }
}
