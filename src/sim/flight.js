// 6-DOF rigid body flight model with aerodynamic coefficients, landing gear springs, tires, brakes,
// nosewheel steering and turbofan/turboprop engine spool dynamics.
// World frame: x east, y up, z south (north = -z). Body: +x nose, +y up, +z right wing.
import * as THREE from 'three';
import { DEG, RAD, KT, FT, G, clamp, lerp, smoothstep, isa, wrap360 } from '../core/math.js';
import { calculateSurfaceGrip } from '../world/surfaceConditions.js?v=surface-conditions-01';

export function flapDetents(t) {
  if (t.maker === 'Airbus') return [
    { name: '0', slat: 0, flap: 0 }, { name: '1', slat: 0.7, flap: 0 }, { name: '1+F', slat: 0.7, flap: 0.3 },
    { name: '2', slat: 0.85, flap: 0.5 }, { name: '3', slat: 0.85, flap: 0.7 }, { name: 'FULL', slat: 1, flap: 1 }];
  if (t.engines.type === 'turboprop') return [
    { name: 'UP', slat: 0, flap: 0 }, { name: '5', slat: 0, flap: 0.2 }, { name: '10', slat: 0, flap: 0.4 }, { name: '15', slat: 0, flap: 0.6 }, { name: '35', slat: 0, flap: 1 }];
  if (t.maker === 'Embraer' || t.maker === 'Bombardier') return [
    { name: 'UP', slat: 0, flap: 0 }, { name: '1', slat: 0.6, flap: 0.1 }, { name: '2', slat: 0.6, flap: 0.3 }, { name: '3', slat: 0.85, flap: 0.5 }, { name: '4', slat: 0.85, flap: 0.6 }, { name: '5', slat: 1, flap: 0.8 }, { name: 'FULL', slat: 1, flap: 1 }];
  return [
    { name: 'UP', slat: 0, flap: 0 }, { name: '1', slat: 0.5, flap: 0.05 }, { name: '5', slat: 0.8, flap: 0.18 },
    { name: '15', slat: 0.8, flap: 0.4 }, { name: '20', slat: 1, flap: 0.55 }, { name: '25', slat: 1, flap: 0.75 }, { name: '30', slat: 1, flap: 1 }];
}

const tmpV = new THREE.Vector3(), tmpV2 = new THREE.Vector3(), tmpV3 = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();

export class Engine {
  constructor(type, idx) {
    this.idx = idx;
    this.prop = type.engines.type === 'turboprop';
    this.n1 = 0; this.n2 = 0; this.egt = 15; this.ff = 0; this.oilP = 0;
    this.running = false; this.starter = false; this.fuel = false; this.ign = false;
    this.thrust = 0; this.rev = 0; this.revCmd = false; this.fire = false; this.failed = false;
    this.tMax = type.thrust; // per engine (N)
    this.spoolFactor = type.flight?.propSpool ?? 1;
  }
  setRunning() { this.running = true; this.fuel = true; this.n2 = 62; this.n1 = 21; this.egt = 420; this.oilP = 45; }
  update(dt, thr, env, bleed, fuelAvail, starterPower = bleed) {
    const idleN1 = env.onGround ? 20.5 : 24 + 6 * clamp(env.alt / 10000, 0, 1);
    const canRun = this.fuel && fuelAvail && !this.failed && !this.fire;
    if (this.running && !canRun) this.running = false;
    if (!this.running) {
      // starting / windmilling
      const wind = clamp(env.ias / 300, 0, 1) * 18;
      let targetN2 = wind;
      if (this.starter && starterPower) targetN2 = Math.max(targetN2, 26);
      this.n2 += (targetN2 - this.n2) * dt * (targetN2 > this.n2 ? 0.12 : 0.05);
      this.n1 += (this.n2 * 0.3 - this.n1) * dt * 0.3;
      if (canRun && this.n2 > 18 && (this.starter || this.n2 > 15)) { this.lightOff = (this.lightOff || 0) + dt; if (this.lightOff > 2) { this.running = true; this.lightOff = 0; } }
      this.egt += ((this.n2 > 15 && canRun ? 300 : env.oat) - this.egt) * dt * 0.2;
      this.ff = 0; this.thrust = 0; this.oilP = this.n2 * 0.6;
      if (this.starter && this.n2 > 50) this.starter = false;
      return;
    }
    // accelerating to idle after light-off
    const n2Idle = 60;
    if (this.n2 < n2Idle - 1) {
      this.n2 += dt * 2.2; this.n1 += (idleN1 - this.n1) * dt * 0.12;
      this.egt += (650 - this.egt) * dt * 0.4;
      this.ff = 0.08; this.thrust = 0;
      if (this.n2 > 50) this.starter = false;
      return;
    }
    const rev = this.revCmd && env.onGround;
    this.rev += ((rev ? 1 : 0) - this.rev) * dt * 0.6;
    if (this.rev < 0.02) this.rev = 0;
    const cmd = rev ? lerp(idleN1, 78, thr) : lerp(idleN1, 100, thr);
    const up = cmd > this.n1;
    const rate = (up ? (this.n1 < 40 ? 0.18 : 0.5) : 0.45) * (this.prop ? this.spoolFactor : 1);
    this.n1 += (cmd - this.n1) * Math.min(1, dt * rate);
    this.n2 = lerp(60, 100, (this.n1 - 20) / 80);
    const sigma = env.rho / 1.225;
    const f = Math.pow(clamp((this.n1 - 18) / 82, 0, 1), 1.75) + 0.035;
    let T = this.tMax * f * Math.pow(sigma, 0.72) * (1 - 0.32 * env.mach + (this.prop ? -0.25 * env.mach : 0));
    if (this.rev > 0.5) T *= -0.45; else T *= (1 - this.rev);
    this.thrust = T;
    this.ff = Math.abs(T) * 1.55e-5 + 0.06; // kg/s
    this.egt += ((350 + this.n1 * 5.5 + (1 - sigma) * 80) - this.egt) * dt * 0.5;
    this.oilP = 40 + this.n2 * 0.25;
  }
}

export class FlightModel {
  constructor(type, { fuel = null, payload = null } = {}) {
    this.t = type;
    this.S = type.wingArea; this.b = type.span; this.c = this.S / this.b;
    this.AR = this.b * this.b / this.S;
    this.detents = flapDetents(type);
    this.fuel = fuel ?? type.mass.fuel * 0.45;
    this.payload = payload ?? (type.mass.mtow - type.mass.empty - type.mass.fuel) * 0.6;
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.q = new THREE.Quaternion();
    this.w = new THREE.Vector3(); // body angular velocity (rad/s): x roll, y yaw(left+), z pitch
    this.eng = [];
    const nE = type.engines.single ? 1 : type.engines.type === 'rear' ? 2 : type.engines.pos.length * 2;
    for (let i = 0; i < nE; i++) this.eng.push(new Engine(type, i));
    // pilot/AP surface commands (-1..1)
    this.ctl = { elev: 0, ail: 0, rud: 0, tiller: 0, thr: new Array(nE).fill(0), brakeL: 0, brakeR: 0, park: true, flapIdx: 0, speedbrake: 0, spoilersArmed: false, gearDown: true, rev: new Array(nE).fill(false), trim: 0 };
    // actual surface positions
    this.surf = { elev: 0, ail: 0, rud: 0, flap: 0, slat: 0, gear: 1, spoiler: 0, groundSpoiler: 0, steer: 0 };
    this.hyd = true; // hydraulics available
    this.gearH = type.gear.gearH;
    this.contacts = [];
    this.onGround = true; this.wow = [false, false, false]; this.compress = [0, 0, 0];
    this.crashed = null;
    this.wheelRot = [0, 0];
    this.env = { rho: 1.225, alt: 0, oat: 15, ias: 0, mach: 0, onGround: true };
    this.windW = new THREE.Vector3();
    this.turb = 0;
    this.ice = 0;
    this.time = 0;
    this.out = {};
    this.lastTouch = null;
    if (typeof window !== 'undefined') window.__skyreachFlightModel = this;
  }
  get mass() { return this.t.mass.empty + this.fuel + this.payload; }
  setContacts(contacts, gearH) {
    this.contacts = contacts.map((c) => ({ ...c, k: 0, d: 0 }));
    // static load split from the gear geometry (nose vs mains), so light aircraft with the mains well aft
    // of the CG get a nose strut stiff enough for their real nose load
    const n = this.contacts.find((c) => c.name === 'nose'), mn = this.contacts.find((c) => c.name !== 'nose');
    this.noseShare = n && mn && n.x > mn.x ? clamp(Math.max(0.12, -mn.x / (n.x - mn.x)), 0.12, 0.3) : 0.12;
    this.gearH = gearH;
  }
  // place on ground at world (x, groundY, z) facing heading (deg)
  placeOnGround(x, gy, z, hdg) {
    this.q.setFromAxisAngle(V3(0, 1, 0), (90 - hdg) * DEG);
    this.pos.set(x, gy + this.gearH - 0.18, z);
    this.vel.set(0, 0, 0); this.w.set(0, 0, 0);
    this.onGround = true; this.crashed = null;
    this.surf.gear = 1; this.ctl.gearDown = true;
    this.airT = 0; this.surf.groundSpoiler = 0; this.surf.spoiler = 0; this.surf.rud = 0; this.surf.ail = 0; this.surf.elev = 0; this.surf.steer = 0;
  }
  placeInAir(x, y, z, hdg, spd) {
    this.q.setFromAxisAngle(V3(0, 1, 0), (90 - hdg) * DEG);
    const p = tmpQ.setFromAxisAngle(V3(0, 0, 1), 2.5 * DEG); this.q.multiply(p);
    this.pos.set(x, y, z);
    const f = V3(1, 0, 0).applyQuaternion(this.q); f.y = 0; f.normalize();
    this.vel.copy(f).multiplyScalar(spd);
    this.w.set(0, 0, 0); this.onGround = false; this.crashed = null;
    this.airT = 10; this.surf.groundSpoiler = 0; this.surf.spoiler = 0; this.surf.rud = 0; this.surf.ail = 0; this.surf.steer = 0;
    this.surf.gear = 0; this.ctl.gearDown = false; this.ctl.park = false;
    for (const e of this.eng) e.setRunning();
  }

  // attitude
  axes() {
    const xb = V3(1, 0, 0).applyQuaternion(this.q), yb = V3(0, 1, 0).applyQuaternion(this.q), zb = V3(0, 0, 1).applyQuaternion(this.q);
    return { xb, yb, zb };
  }
  get heading() { const xb = V3(1, 0, 0).applyQuaternion(this.q); return wrap360(Math.atan2(xb.x, -xb.z) * RAD); }
  get pitch() { const xb = V3(1, 0, 0).applyQuaternion(this.q); return Math.asin(clamp(xb.y, -1, 1)) * RAD; }
  get bank() { const yb = V3(0, 1, 0).applyQuaternion(this.q), zb = V3(0, 0, 1).applyQuaternion(this.q); return Math.atan2(-zb.y, yb.y) * RAD; }

  // env: { groundAt(x,z) -> {h, water, surface}, windAt(x,y,z, out), turbAt(pos, agl) }
  step(dt, world) {
    if (this.crashed) return;
    const n = Math.max(1, Math.ceil(dt / 0.004));
    const h = dt / n;
    for (let i = 0; i < n; i++) this._sub(h, world, i === 0);
    this.time += dt;
  }

  _sub(dt, world, first) {
    const t = this.t, m = this.mass;
    const ctl = this.ctl, s = this.surf;
    // ---- actuators
    const hydRate = this.hyd ? 1 : 0.15;
    s.elev += clamp(ctl.elev - s.elev, -dt * 3.8, dt * 3.8);
    s.ail += clamp(ctl.ail - s.ail, -dt * 4.2, dt * 4.2);
    s.rud += clamp(ctl.rud - s.rud, -dt * 3.8, dt * 3.8);
    const det = this.detents[clamp(ctl.flapIdx, 0, this.detents.length - 1)];
    s.slat += clamp(det.slat - s.slat, -dt * 0.09 * hydRate, dt * 0.09 * hydRate);
    s.flap += clamp(det.flap - s.flap, -dt * 0.05 * hydRate, dt * 0.05 * hydRate);
    s.gear += clamp((ctl.gearDown ? 1 : 0) - s.gear, -dt * 0.1 * hydRate, dt * 0.1 * hydRate);
    s.spoiler += clamp(ctl.speedbrake - s.spoiler, -dt * 1.2, dt * 1.2);
    // ground spoilers: armed + on ground + thrust idle
    const thrIdle = ctl.thr.every((v) => v < 0.08) || ctl.rev.some((r) => r);
    // Real logic: armed spoilers only deploy after a touchdown (aircraft was airborne) or for a
    // rejected takeoff above ~72 kt with the levers at idle; reverse selection also deploys them.
    // They never deploy just because the aircraft is sitting armed on the runway at idle.
    if (!this.onGround) this.airT = (this.airT || 0) + dt; else if ((this.out.gs || 0) < 8 * KT) this.airT = 0;
    const gsNow = this.out.gs || 0;
    const mainsDown = this.wow[1] && this.wow[2];
    const armedTrigger = ctl.spoilersArmed && thrIdle && ((this.airT || 0) > 2 || gsNow > 72 * KT);
    const gsTarget = mainsDown && (armedTrigger || ctl.rev.some((r) => r)) ? 1 : 0;
    s.groundSpoiler += clamp(gsTarget - s.groundSpoiler, -dt * 1.5, dt * 2);
    // Nose-wheel steering responds to both the tiller and rudder pedals. The tiller
    // retains full low-speed authority; pedals provide a smaller steering angle so
    // keyboard/controller rudder input still turns the aircraft while taxiing.
    const gsKt = (this.out.gs || 0) / KT;
    const maxSteer = gsKt < 12 ? 72 : gsKt > 40 ? 8 : lerp(72, 8, (gsKt - 12) / 28);
    const pedalSteer = clamp(ctl.rud, -1, 1) * (gsKt < 40 ? 16 : 8) * DEG;
    const steerTarget = clamp(ctl.tiller * maxSteer * DEG + pedalSteer, -maxSteer * DEG, maxSteer * DEG);
    s.steer += clamp(steerTarget - s.steer, -dt * 2.6, dt * 2.6);

    // ---- atmosphere
    const alt = this.pos.y;
    const atm = isa(alt, world.dT || 0);
    const wind = world.windAt ? world.windAt(this.pos.x, this.pos.y, this.pos.z, this.windW) : this.windW.set(0, 0, 0);
    const turb = world.turb || V0;
    const vrelW = tmpV.copy(this.vel).sub(wind).sub(turb);
    const qi = tmpQ.copy(this.q).invert();
    const vb = vrelW.clone().applyQuaternion(qi);
    const V = Math.max(vb.length(), 0.1);
    const alpha = Math.atan2(-vb.y, vb.x);
    const beta = Math.asin(clamp(vb.z / V, -1, 1));
    const qbar = 0.5 * atm.rho * V * V;
    const mach = V / atm.a;
    const S = this.S, b = this.b, c = this.c;
    // ---- aero coefficients
    const flapE = s.flap, slatE = s.slat;
    const profile = t.flight || {};
    const aStall = (13.5 + (profile.stallAoA || 0) + slatE * 3.5 - flapE * 2 - this.ice * 4) * DEG;
    const CLa = 5.6 * (profile.liftSlope ?? 1) / (1 + 0.9 * Math.max(0, mach - 0.6));
    const CL0 = 0.22 + flapE * 0.78 + slatE * 0.05;
    let CL;
    const aEff = alpha;
    const CLlin = CL0 + CLa * aEff;
    const CLmax = (CL0 + CLa * aStall) * (profile.maxLift ?? 1);
    if (aEff < aStall) CL = CLlin;
    else { const over = aEff - aStall; CL = CLmax - over * 3.2; CL = Math.max(CL, 0.7 * CLmax * Math.cos(aEff)); }
    if (aEff < -12 * DEG) CL = Math.max(CL, -0.9);
    this.stall = aEff > aStall ? smoothstep(0, 4 * DEG, aEff - aStall) : 0;
    // spoilers
    const spl = Math.max(s.spoiler * 0.6, s.groundSpoiler);
    CL -= spl * 0.55 * (0.5 + 0.5 * clamp(CL, 0, 1));
    // ground effect
    const agl = this.out.agl ?? 100;
    const ge = agl < b ? Math.pow(1 - agl / b, 2) : 0;
    CL *= 1 + 0.08 * ge;
    const e = 0.78;
    let CD = (0.0195 + (CL * CL) / (Math.PI * e * this.AR) * (1 - 0.4 * ge) + flapE * flapE * 0.065 + slatE * 0.008 + s.gear * 0.021 + spl * 0.06 + this.ice * 0.015) * (profile.drag ?? 1);
    const mcrit = t.mmo - 0.04;
    if (mach > mcrit) CD += 0.4 * (mach - mcrit) * (mach - mcrit) * 10;
    if (this.stall) CD += this.stall * 0.25;
    const CY = -0.85 * beta + 0.18 * s.rud;
    // moments
    const vn = Math.max(V, 15);
    const p = this.w.x, r = -this.w.y, qp = this.w.z;
    const ph = p * b / (2 * vn), rh = r * b / (2 * vn), qh = qp * c / (2 * vn);
    const auth = clamp(V / 38, 0.22, 1);
    let Cl = (0.13 * s.ail * (profile.rollAuthority ?? 1) - 0.48 * ph * (profile.damping ?? 1) - 0.09 * beta + 0.08 * rh) ;
    Cl += (Math.random() - 0.5) * this.stall * 0.04;
    // roll spoilers
    Cl += 0.05 * s.ail * clamp(Math.abs(s.ail) * 2 - 0.3, 0, 1);
    let Cn = (0.13 * beta - 0.19 * rh * (profile.damping ?? 1) + 0.12 * s.rud * (profile.yawAuthority ?? 1) - 0.012 * s.ail - 0.03 * ph);
    const Cm0 = 0.04 - flapE * 0.12;
    let Cm = Cm0 - 1.15 * aEff - 17 * qh * (profile.damping ?? 1) + 1.45 * (s.elev * 0.35 + ctl.trim * 0.12) * (profile.pitchAuthority ?? 1) - this.stall * 0.12;
    // thrust pitching (underslung engines)
    // forces body
    const L = CL * qbar * S, D = CD * qbar * S, Y = CY * qbar * S;
    const vd = vb.clone().divideScalar(V);
    const zbB = V3(0, 0, 1);
    const liftDir = new THREE.Vector3().crossVectors(zbB, vd).normalize();
    const F = new THREE.Vector3();
    F.addScaledVector(liftDir, L).addScaledVector(vd, -D).addScaledVector(zbB, Y);
    const M = new THREE.Vector3(Cl * qbar * S * b * auth, -Cn * qbar * S * b * auth, Cm * qbar * S * c * auth);
    // thrust
    const eps = this.engPos || [];
    for (let i = 0; i < this.eng.length; i++) {
      const T = this.eng[i].thrust;
      F.x += T;
      const ep = eps[i];
      if (ep) { M.y += ep.z * T; M.z += -ep.y * T * 0.6; }
    }
    // ---- gear contacts
    const Fw = F.applyQuaternion(this.q); // world aero+thrust
    Fw.y -= m * G;
    const Mw = new THREE.Vector3();
    const wW = this.w.clone().applyQuaternion(this.q);
    const ground = this._ground(world, Fw, Mw, wW, dt, first);
    // ---- integrate translation
    this.vel.addScaledVector(Fw, dt / m);
    this.pos.addScaledVector(this.vel, dt);
    // ---- rotation
    const Ix = m * Math.pow(0.5 * b / 2, 2) * 0.8, Iy = m * Math.pow(0.39 * t.L, 2), Iz = m * Math.pow(0.31 * t.L, 2);
    const Mb = M.add(Mw.applyQuaternion(qi));
    const w = this.w;
    const Iw = V3(Ix * w.x, Iy * w.y, Iz * w.z);
    const gyro = new THREE.Vector3().crossVectors(w, Iw);
    w.x += (Mb.x - gyro.x) / Ix * dt;
    w.y += (Mb.y - gyro.y) / Iy * dt;
    w.z += (Mb.z - gyro.z) / Iz * dt;
    if (ground.anyContact) {
      // tyre scrub damps roll and pitch strongly; yaw is governed by the tyre forces themselves (only a light
      // damper here, otherwise the nose wheel can't overcome it and tight turns become impossible)
      const kd = 1 - dt * 0.6; w.x *= kd; w.z *= kd; w.y *= 1 - dt * (this.out.gs > 30 * KT ? 0.4 : 0.05);
    }
    const dq = new THREE.Quaternion(w.x * dt * 0.5, w.y * dt * 0.5, w.z * dt * 0.5, 1);
    this.q.multiply(dq).normalize();
    // outputs
    this.env.rho = atm.rho; this.env.alt = alt; this.env.oat = atm.T - 273.15; this.env.mach = mach;
    const o = this.out;
    o.alpha = alpha * RAD; o.beta = beta * RAD; o.tas = V; o.mach = mach;
    o.ias = V * Math.sqrt(atm.rho / 1.225);
    o.cas = o.ias;
    this.env.ias = o.ias / KT;
    o.gs = Math.hypot(this.vel.x, this.vel.z);
    o.vs = this.vel.y;
    o.alt = alt;
    o.nz = (Fw.y + m * G) / (m * G);
    o.load = (L * Math.cos(0) + 0) / (m * G);
    o.oat = atm.T - 273.15; o.rho = atm.rho; o.a = atm.a;
    o.trk = wrap360(Math.atan2(this.vel.x, -this.vel.z) * RAD);
    o.stall = this.stall;
  }

  _ground(world, Fw, Mw, wW, dt, first) {
    const m = this.mass;
    let any = false;
    const gearDown = this.surf.gear > 0.98;
    const pts = gearDown ? this.contacts : this.contacts.map((c) => ({ ...c, belly: true }));
    const k0 = m * G;
    const xb = tmpV2.set(1, 0, 0).applyQuaternion(this.q);
    let gy = 0;
    for (let i = 0; i < pts.length; i++) {
      const cp = pts[i];
      const isNose = cp.name === 'nose';
      const yOff = cp.belly ? -this.gearH * 0.55 : -this.gearH;
      const rLocal = V3(cp.x, yOff, cp.z);
      const r = rLocal.applyQuaternion(this.q);
      const P = r.clone().add(this.pos);
      const gnd = world.groundAt(P.x, P.z);
      gy = gnd.h;
      const pen = gnd.h - P.y;
      this.compress[i] = 0;
      this.wow[i] = false;
      if (pen <= 0) continue;
      if (gnd.water && !cp.belly) { this.crashed = 'Ditched in water'; return { anyContact: true }; }
      any = true; this.wow[i] = true;
      const vp = new THREE.Vector3().crossVectors(wW, r).add(this.vel);
      const ns = this.noseShare || 0.12;
      const share = isNose ? ns : (1 - ns) / 2;
      const kk = k0 * share / 0.28;
      const dd = 2 * Math.sqrt(kk * m * share) * 0.9;
      let N = kk * pen - dd * vp.y;
      if (cp.belly) N = kk * 2 * pen - dd * 2 * vp.y;
      N = Math.max(0, N);
      this.compress[i] = Math.min(pen, 0.6);
      // tire frame
      let fwd = xb.clone(); fwd.y = 0; fwd.normalize();
      if (isNose && !cp.belly) fwd.applyAxisAngle(V3(0, 1, 0), -this.surf.steer);
      const side = V3(-fwd.z, 0, fwd.x); // right
      const vl = vp.dot(fwd), vs = vp.dot(side);
      const weather = typeof window !== 'undefined' ? window.__skyreachWeatherSystem : null;
      const conditions = weather?.surfaceConditionsAt?.(P.x, P.z);
      const wetness = Math.max(conditions?.wetness || 0, gnd.wet ? 0.45 : 0);
      const waterDepthMm = Math.max(conditions?.waterDepthMm || 0, gnd.wet ? 0.7 : 0);
      const grip = calculateSurfaceGrip(gnd.surface, wetness, waterDepthMm, Math.abs(vl), !!gnd.wet);
      const mu = grip.mu;
      this.env.surfaceWetness = wetness;
      this.env.surfaceWaterDepthMm = waterDepthMm;
      let Flat = -clamp(vs / 0.35, -1, 1) * mu * N;
      let brake = 0;
      if (!isNose && !cp.belly) brake = Math.max(this.ctl.park ? 1 : 0, cp.z < 0 ? this.ctl.brakeL : this.ctl.brakeR);
      let Flong;
      if (cp.belly) { Flong = -clamp(vl / 0.5, -1, 1) * 0.5 * N; Flat = -clamp(vs / 0.5, -1, 1) * 0.5 * N; }
      else {
        // Standing water adds drag during the takeoff roll and after touchdown.
        const standingWaterDrag = waterDepthMm * 0.00075 * clamp(Math.abs(vl) / 38, 0, 1.4);
        const roll = (0.012 + standingWaterDrag) * N * clamp(vl / 0.2, -1, 1);
        const brk = brake * (mu * 0.85) * N * clamp(vl / 0.15, -1, 1);
        Flong = -roll - brk;
      }
      const Fc = new THREE.Vector3(0, N, 0).addScaledVector(fwd, Flong).addScaledVector(side, Flat);
      Fw.add(Fc);
      Mw.add(new THREE.Vector3().crossVectors(r, Fc));
      if (first && i > 0) this.wheelRot[1] += (vl / (this.t.gear.wheelD / 2)) * dt;
      if (first && i === 0) this.wheelRot[0] += (vl / (this.t.gear.wheelD * 0.34)) * dt;
      // touchdown & crash detection
      if (!this.wasWow?.[i]) {
        const vsTd = this.vel.y;
        if (!cp.belly && i > 0 && this.tdArmed) this.tdArmed = false, this.lastTouch = { vs: vsTd / FT * 60, time: this.time, g: 1 + Math.abs(vsTd) / 3 };
        if (vsTd < -5.5) this.crashed = 'Hard landing - structural failure';
        if (cp.belly && this.out.gs > 40) this.lastTouch = { vs: vsTd / FT * 60, belly: true, time: this.time };
      }
    }
    // tail strike & wingtip / engine checks
    const b = this.bank, pt = this.pitch;
    const gyc = world.groundAt(this.pos.x, this.pos.z).h;
    const aglc = this.pos.y - gyc - this.gearH;
    if (aglc < 1 && Math.abs(b) > 12) this.crashed = 'Wingtip / engine strike';
    if (aglc < 0.6 && pt > 13.5 && this.onGround) this.tailStrike = this.time;
    if (aglc < -this.gearH * 0.9) this.crashed = 'Impact with terrain';
    this.wasWow = this.wow.slice(0, 3);
    this.onGround = any;
    this.env.onGround = any;
    this.out.agl = this.pos.y - gyc - this.gearH;
    if (this.out.agl > 15) this.tdArmed = true;
    this.out.groundY = gyc;
    void gy;
    return { anyContact: any };
  }
}

const V0 = new THREE.Vector3();
function V3(x, y, z) { return new THREE.Vector3(x, y, z); }
