// Ground operations: turnarounds for the player and AI aircraft. Jetbridges dock to L1 (and L2 on
// widebodies at hub gates), stairs at remote stands, GPU, catering high-loaders, fuel bowsers with hoses,
// belt loaders/container loaders with baggage trains, chocks & cones, walkaround inspections, and
// pushback with a tug + towbar along a realistic main-gear arc in the direction requested.
import * as THREE from 'three';
import { AIRPORTS, surfaceAt } from '../world/geography.js';
import { DEG, clamp, lerp, headingVec, headingToRotY, angDiff, wrap360, vecHeading } from '../core/math.js';
import {
  mats, makeTug, makeTowbar, makeBagTractor, makeBagCart, makeBeltLoader, makeCateringTruck, makeFuelTruck,
  makeStairs, makeGPU, makeCargoLoader, makeCone, makeChock, makeWorker, poseWorker, makeJetbridge, makeBag, makePassengerBus, makeDeiceTruck,
} from './models.js';
import { AIRLINES } from '../aircraft/types.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Mid-distance LOD for ground equipment: bake a model's current pose into one vertex-coloured mesh
// (one draw call instead of ~30-110). Rebuilt periodically so articulated poses stay roughly current.
const SNAP_MAT = new THREE.MeshLambertMaterial({ vertexColors: true });
const _inv = new THREE.Matrix4(), _mm = new THREE.Matrix4();
function bakeSnapshot(root) {
  root.updateMatrixWorld(true);
  _inv.copy(root.matrixWorld).invert();
  const geos = [];
  const walk = (o, vis) => {
    if (o.userData.isSnap) return;
    vis = vis && o.visible;
    if (vis && o.isMesh && !o.isInstancedMesh && !o.isSkinnedMesh && o.geometry?.attributes.position) {
      let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
      if (!g.attributes.normal) g.computeVertexNormals();
      g.applyMatrix4(_mm.multiplyMatrices(_inv, o.matrixWorld));
      const m = Array.isArray(o.material) ? o.material[0] : o.material;
      const c = m && m.color ? m.color : new THREE.Color(0.6, 0.6, 0.6);
      const n = g.attributes.position.count, cl = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { cl[i * 3] = c.r; cl[i * 3 + 1] = c.g; cl[i * 3 + 2] = c.b; }
      g.setAttribute('color', new THREE.BufferAttribute(cl, 3));
      geos.push(g);
    }
    for (const ch of o.children) walk(ch, vis);
  };
  walk(root, true);
  if (!geos.length) return null;
  const merged = mergeGeometries(geos, false);
  for (const g of geos) g.dispose();
  if (!merged) return null;
  const mesh = new THREE.Mesh(merged, SNAP_MAT);
  mesh.userData.isSnap = true; mesh.castShadow = false; mesh.receiveShadow = false;
  return mesh;
}

const $ = (id) => document.getElementById(id);
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// ---------------------------------------------------------------- frames
// Aircraft-local planar frame: x forward (nose), z right wing. pose = {x, z, hdg}
function a2w(pose, lx, lz, out = {}) {
  const f = headingVec(pose.hdg), r = headingVec(pose.hdg + 90);
  out.x = pose.x + f.x * lx + r.x * lz; out.z = pose.z + f.z * lx + r.z * lz;
  return out;
}

// ---------------------------------------------------------------- driving vehicle
class Veh {
  constructor(ops, model, gy) {
    this.ops = ops; this.m = model; this.g = model.group; this.gy = gy;
    this.x = 0; this.z = 0; this.hdg = 0; this.v = 0; this.steer = 0;
    this.path = []; this.vmax = 5; this.done = true; this.reverse = false;
    this.segmentStart = null; this.bestTargetDistance = Infinity; this.noProgress = 0;
    this.trailers = [];
    ops.group.add(this.g);
    if (model.seat) {
      const d = makeWorker(Math.floor(Math.random() * 9), 'ramp');
      d.root.position.copy(model.seat); d.root.position.y -= 0.0;
      poseWorker(d, 'sit', 0);
      this.g.add(d.root); this.driver = d;
    }
    this.blink = Math.random();
  }
  place(x, z, hdg) { this.x = x; this.z = z; this.hdg = hdg; this.segmentStart = { x, z }; this.bestTargetDistance = Infinity; this.noProgress = 0; this.sync(0); let lead = this; for (const t of this.trailers) { t.snap(lead); lead = t; } }
  // drive through world waypoints; last waypoint reached with heading finalHdg (pre-alignment points added)
  driveTo(pts, finalHdg, { vmax = 5, align = 9 } = {}) {
    // Collapse duplicate/near-duplicate waypoints. Very short segments can make
    // a non-holonomic vehicle steer back and forth around the same location.
    const path = [];
    for (const p of pts) {
      const q = { x: p.x, z: p.z };
      const prev = path[path.length - 1] || { x: this.x, z: this.z };
      if (Math.hypot(q.x - prev.x, q.z - prev.z) > 0.35) path.push(q);
    }
    if (finalHdg != null && path.length) {
      const last = path[path.length - 1], f = headingVec(finalHdg);
      path.splice(path.length - 1, 0, { x: last.x - f.x * align, z: last.z - f.z * align }, { x: last.x - f.x * align * 0.45, z: last.z - f.z * align * 0.45 });
    }
    this.path = path; this.finalHdg = finalHdg; this.vmax = vmax; this.done = !path.length; this.reverse = false;
    this.segmentStart = { x: this.x, z: this.z }; this.bestTargetDistance = Infinity; this.noProgress = 0;
  }
  backUp(dist, vmax = 1.6) {
    const f = headingVec(this.hdg);
    this.path = [{ x: this.x - f.x * dist, z: this.z - f.z * dist }]; this.finalHdg = null; this.vmax = vmax; this.done = false; this.reverse = true;
    this.segmentStart = { x: this.x, z: this.z }; this.bestTargetDistance = Infinity; this.noProgress = 0;
  }
  update(dt) {
    let moved = 0;
    // Integrate steering in small steps. This keeps turning and waypoint
    // capture stable when the simulation runs at an accelerated rate.
    let remaining = Math.max(0, dt);
    while (remaining > 1e-6 && !this.done && this.path.length) {
      const h = Math.min(remaining, 1 / 30);
      remaining -= h;
      const tgt = this.path[0];
      const dx = tgt.x - this.x, dz = tgt.z - this.z;
      const d = Math.hypot(dx, dz);
      const last = this.path.length === 1;

      if (this.reverse) {
        const vt = Math.min(this.vmax, d * 0.8 + 0.2);
        this.v = lerp(this.v, -vt, 1 - Math.exp(-h * 2));
        if (d < 0.18) {
          this.path.shift(); this.v = 0;
          if (!this.path.length) this.done = true;
        }
      } else {
        // Capture a waypoint either by reaching it or by crossing its
        // segment end inside a small corridor. Without this, a truck that
        // turns a little wide can orbit a point forever.
        const sx = this.segmentStart ? this.segmentStart.x : this.x;
        const sz = this.segmentStart ? this.segmentStart.z : this.z;
        const segX = tgt.x - sx, segZ = tgt.z - sz;
        const segLen = Math.hypot(segX, segZ);
        const segLen2 = segLen * segLen;
        const relX = this.x - sx, relZ = this.z - sz;
        const along = segLen2 > 0.25 ? (relX * segX + relZ * segZ) / segLen2 : 0;
        const crossTrack = segLen > 0.5 ? Math.abs(relX * segZ - relZ * segX) / segLen : Infinity;
        const captureRadius = last ? 0.7 : clamp(1.8 + Math.abs(this.v) * 0.22, 2.0, 3.1);
        const passed = segLen > 1.0 && along >= 1.0 &&
          crossTrack <= clamp(2.8 + Math.abs(this.v) * 0.42, 3.5, 5.5);

        if (d <= captureRadius || passed) {
          this.segmentStart = { x: tgt.x, z: tgt.z };
          this.path.shift(); this.bestTargetDistance = Infinity; this.noProgress = 0;
          if (!this.path.length) {
            this.done = true; this.v = 0;
            if (this.finalHdg != null) this.hdg = wrap360(this.hdg + clamp(angDiff(this.hdg, this.finalHdg), -6, 6));
          }
          continue;
        }

        // If the distance to an intermediate waypoint stops improving, move
        // on rather than allowing the vehicle to circle that waypoint forever.
        if (d < this.bestTargetDistance - 0.2) {
          this.bestTargetDistance = d; this.noProgress = 0;
        } else {
          this.noProgress += h;
        }
        if (this.noProgress > 9 && this.path.length > 1) {
          this.segmentStart = { x: tgt.x, z: tgt.z };
          this.path.shift(); this.bestTargetDistance = Infinity; this.noProgress = 0;
          continue;
        }

        const want = vecHeading(dx, dz);
        const err = angDiff(this.hdg, want);
        const absErr = Math.abs(err);
        const turnScale = clamp(1 - Math.max(0, absErr - 25) / 115, 0.28, 1);
        const baseV = last
          ? Math.min(this.vmax, Math.sqrt(Math.max(0, d - 0.45) * 1.25))
          : Math.min(this.vmax, 1.2 + Math.max(0, 1 - absErr / 60) * this.vmax);
        const vt = Math.min(baseV, Math.max(0.75, this.vmax * turnScale));
        this.v = lerp(this.v, vt, 1 - Math.exp(-h * 1.5));
        const minRadius = this.m.wb / Math.tan(38 * DEG);
        const maxRate = (Math.abs(this.v) / Math.max(0.5, minRadius)) / DEG;
        const rate = clamp(err * 2.0, -maxRate, maxRate);
        this.steer = Math.atan((rate * DEG) * this.m.wb / Math.max(0.3, this.v)) / DEG;
        this.hdg = wrap360(this.hdg + rate * h);
      }

      const f = headingVec(this.hdg);
      this.x += f.x * this.v * h; this.z += f.z * this.v * h;
      moved += this.v * h;
    }
    if (this.done || !this.path.length) { this.v = 0; this.steer *= 0.9; }
    this.sync(moved, dt);
    for (let i = 0; i < this.trailers.length; i++) this.trailers[i].follow(i === 0 ? this : this.trailers[i - 1], dt);
  }
  sync(moved, dt = 0) {
    this.g.position.set(this.x, this.gy, this.z);
    this.g.rotation.y = headingToRotY(this.hdg);
    for (const w of this.m.wheels) {
      w.g.userData.spin.rotation.z -= moved / w.r;
      if (w.front) w.g.rotation.y = -clamp(this.steer, -40, 40) * DEG;
    }
    this.blink += dt;
    if (this.m.beacon) this.m.beacon.material.emissiveIntensity = (Math.sin(this.blink * 9) > 0.3) ? 2.5 : 0.2;
  }
  hitchWorld(out = V3()) { const h = this.m.hitch || V3(this.m.back, 0, 0); return out.set(h.x, h.y, h.z).applyMatrix4(this.g.matrixWorld); }
  pointWorld(local, out = V3()) { this.g.updateMatrixWorld(); return out.copy(local).applyMatrix4(this.g.matrixWorld); }
  dispose() { this.ops.group.remove(this.g); this.g.traverse((o) => { if (o.geometry && o.geometry.userData.temp) o.geometry.dispose(); }); }
}
class Trailer {
  constructor(ops, model, gy) { this.ops = ops; this.m = model; this.g = model.group; this.gy = gy; this.x = 0; this.z = 0; this.hdg = 0; ops.group.add(this.g); }
  hitchOf(lead) { const f = headingVec(lead.hdg); const hx = lead.m.hitch ? lead.m.hitch.x : lead.m.back; return { x: lead.x + f.x * hx, z: lead.z + f.z * hx }; }
  snap(lead) { const h = this.hitchOf(lead); const f = headingVec(lead.hdg); const L = this.m.hitchFront.x; this.hdg = lead.hdg; this.x = h.x - f.x * L; this.z = h.z - f.z * L; this.sync(0); }
  follow(lead, dt) {
    const h = this.hitchOf(lead); const L = this.m.hitchFront.x;
    // front axle (x = wb) of cart steered toward hitch, rear axle trails
    let dx = h.x - this.x, dz = h.z - this.z; const d = Math.hypot(dx, dz) || 1;
    const nh = vecHeading(dx, dz);
    const ox = this.x, oz = this.z;
    this.hdg = nh; this.x = h.x - (dx / d) * L; this.z = h.z - (dz / d) * L;
    const moved = Math.hypot(this.x - ox, this.z - oz) * Math.sign((this.x - ox) * dx + (this.z - oz) * dz || 1);
    this.sync(moved); void dt;
  }
  sync(moved) {
    this.g.position.set(this.x, this.gy, this.z); this.g.rotation.y = headingToRotY(this.hdg);
    for (const w of this.m.wheels) w.g.userData.spin.rotation.z -= moved / w.r;
  }
  dispose() { this.ops.group.remove(this.g); }
}

// ---------------------------------------------------------------- crew member with task queue
class Crew {
  constructor(ops, role, gy, seed) {
    this.ops = ops; this.w = makeWorker(seed, role); this.root = this.w.root; this.gy = gy;
    this.x = 0; this.y = gy; this.z = 0; this.hdg = 0; this.tasks = []; this.t = Math.random() * 10; this.anim = 'idle'; this.speed = 1.4;
    ops.group.add(this.root);
  }
  place(x, z, hdg = 0) { this.x = x; this.y = this.gy; this.z = z; this.hdg = hdg; }
  walk(x, z, speed = 1.4) { this.tasks.push({ k: 'walk', x, z, speed }); return this; }
  walk3D(x, y, z, speed = 1.2) { this.tasks.push({ k: 'walk', x, y, z, speed }); return this; }
  act(anim, dur, face = null) { this.tasks.push({ k: 'act', anim, dur, face }); return this; }
  call(fn) { this.tasks.push({ k: 'fn', fn }); return this; }
  follow(fn, anim = 'wingwalk') { this.tasks.push({ k: 'follow', fn, anim }); return this; }
  clear() { this.tasks = []; return this; }
  get idle() { return this.tasks.length === 0; }
  update(dt) {
    this.t += dt;
    const k = this.tasks[0];
    let anim = 'idle', spd = 1.4;
    if (k) {
      if (k.k === 'walk') {
        const dx = k.x - this.x, dz = k.z - this.z, d = Math.hypot(dx, dz);
        const targetY = Number.isFinite(k.y) ? k.y : this.gy;
        this.y = lerp(this.y ?? this.gy, targetY, 1 - Math.exp(-dt * 2.8));
        if (d < 0.15 && Math.abs(this.y - targetY) < 0.07) this.tasks.shift();
        else {
          if (d >= 0.02) {
            const want = vecHeading(dx, dz);
            this.hdg = wrap360(this.hdg + clamp(angDiff(this.hdg, want), -400 * dt, 400 * dt));
            const s = Math.min(k.speed, d * 2 + 0.3);
            this.x += (dx / d) * s * dt; this.z += (dz / d) * s * dt;
            anim = this.carry ? 'carry' : 'walk'; spd = s;
          } else { anim = 'walk'; spd = 0.2; }
        }
      } else if (k.k === 'act') {
        k.dur -= dt; anim = k.anim;
        if (k.face != null) this.hdg = wrap360(this.hdg + clamp(angDiff(this.hdg, typeof k.face === 'function' ? k.face() : k.face), -200 * dt, 200 * dt));
        if (k.dur <= 0) this.tasks.shift();
      } else if (k.k === 'fn') { this.tasks.shift(); k.fn(this); }
      else if (k.k === 'follow') {
        const p = k.fn(); if (!p) { this.tasks.shift(); } else {
          const dx = p.x - this.x, dz = p.z - this.z, d = Math.hypot(dx, dz);
          const s = Math.min(3.0, d * 1.5);
          if (d > 0.05) { this.x += (dx / d) * s * dt; this.z += (dz / d) * s * dt; }
          this.hdg = wrap360(this.hdg + clamp(angDiff(this.hdg, p.hdg), -200 * dt, 200 * dt));
          anim = s > 0.15 ? k.anim : (p.anim || 'idle'); spd = s;
        }
      }
    }
    this.root.position.set(this.x, this.y ?? this.gy, this.z);
    this.root.rotation.y = headingToRotY(this.hdg);
    poseWorker(this.w, anim, this.t, spd);
  }
  dispose() { this.ops.group.remove(this.root); }
}

// ---------------------------------------------------------------- bridge wrapper (per gate)
class Bridge {
  constructor(ops, ap, gate, idx) {
    this.ops = ops; this.ap = ap; this.gate = gate; this.idx = idx;
    const hub = ap.size === 'hub';
    const f = headingVec(gate.hdg), l = headingVec(gate.hdg - 90);
    const toFace = (gate.faceOff ?? ap.faceOff) - (gate.noseOff ?? ap.noseOff); // nose → this gate's terminal section
    const lat = idx === 0 ? 7 : 20;
    const along = toFace - 4.5;
    this.pos = { x: gate.nose.x + f.x * along + l.x * lat, z: gate.nose.z + f.z * along + l.z * lat };
    this.gy = ap.elev + 0.09;
    this.P = makeJetbridge({ floorH: hub ? 4.7 : 4.3, link: 3.0, label: idx === 0 ? gate.id : gate.id + 'B', parkYaw: 10 * DEG });
    this.P.root.position.set(this.pos.x, this.gy, this.pos.z);
    this.P.root.rotation.y = headingToRotY(gate.hdg + 180);
    ops.group.add(this.P.root);
    this.P.root.updateMatrixWorld(true);
    this.park = { yaw: 10 * DEG, length: 16.5, floorH: this.P.floorR - 0.3, cabYaw: -10 * DEG, canopy: 0 };
    this.cur = { ...this.park };
    this.state = 'parked'; // parked | docking | docked | undocking
    this.client = null; this.door = null; this.stage = 0;
    this.P.pose(this.cur);
  }
  targetFor(client, door, pre = 0) {
    const vis = client.vis; const dl = vis.doorLocal(door); if (!dl) return null;
    vis.root.updateMatrixWorld(true);
    const sill = dl.sill.clone(); sill.z += dl.side * 0.1;
    const dw = vis.root.localToWorld(sill.clone());
    const nOut = V3(0, 0, dl.side).transformDirection(vis.root.matrixWorld); nOut.y = 0; nOut.normalize();
    const cabLen = this.P.CL + 1.1 + pre;
    const pc = dw.clone().addScaledVector(nOut, cabLen);
    const root = this.P.root; root.updateMatrixWorld(true);
    const lp = root.worldToLocal(pc.clone());
    const yaw = Math.atan2(lp.z, lp.x);
    const length = Math.hypot(lp.x, lp.z);
    const dirW = nOut.clone().negate();
    const dl2 = dirW.clone().transformDirection(new THREE.Matrix4().copy(root.matrixWorld).invert());
    const cabWorldYaw = Math.atan2(dl2.z, dl2.x);
    let cabYaw = cabWorldYaw - yaw; while (cabYaw > Math.PI) cabYaw -= Math.PI * 2; while (cabYaw < -Math.PI) cabYaw += Math.PI * 2;
    const floorH = dw.y - this.gy - 0.32;
    return { yaw, length, floorH, cabYaw, canopy: 0 };
  }
  dock(client, door, instant = false) {
    this.client = client; this.door = door; this.state = 'docking'; this.stage = 0;
    if (instant) {
      const t = this.targetFor(client, door, 0); if (!t) return;
      this.cur = { ...t, canopy: 1 }; this.P.pose(this.cur); this.state = 'docked'; client.vis.door(door, true);
    }
  }
  undock() { if (this.state === 'parked') return; this.state = 'undocking'; this.stage = 0; this.timer = 0; }
  update(dt) {
    const c = this.cur;
    const step = (tgt, rates) => {
      let doneAll = true;
      for (const k of ['yaw', 'length', 'floorH', 'cabYaw', 'canopy']) {
        const r = rates[k]; const d = tgt[k] - c[k];
        if (Math.abs(d) > 1e-4) { doneAll = doneAll && Math.abs(d) <= r * dt; c[k] += clamp(d, -r * dt, r * dt); }
      }
      return doneAll;
    };
    const fast = { yaw: 3.5 * DEG, length: 0.8, floorH: 0.15, cabYaw: 8 * DEG, canopy: 0.5 };
    const slow = { yaw: 0.8 * DEG, length: 0.22, floorH: 0.06, cabYaw: 2 * DEG, canopy: 0.5 };
    if (this.state === 'docking') {
      if (!this.client || !this.client.vis.root.parent) { this.undock(); return; }
      if (this.stage === 0) { const t = this.targetFor(this.client, this.door, 2.2); if (t && step({ ...t, canopy: 0 }, fast)) this.stage = 1; }
      else if (this.stage === 1) { const t = this.targetFor(this.client, this.door, 0); if (t && step({ ...t, canopy: 0 }, slow)) this.stage = 2; }
      else if (this.stage === 2) { if (step({ ...c, canopy: 1 }, { yaw: 0, length: 0, floorH: 0, cabYaw: 0, canopy: 0.35 })) { this.stage = 3; this.timer = 1.5; } }
      else if (this.stage === 3) { this.timer -= dt; if (this.timer <= 0) { this.client.vis.door(this.door, true); this.state = 'docked'; } }
      this.P.pose(c);
    } else if (this.state === 'undocking') {
      if (this.stage === 0) { if (this.client && this.client.vis.root.parent) this.client.vis.door(this.door, false); this.timer += dt; if (this.timer > (this.client ? 6 : 0)) this.stage = 1; }
      else if (this.stage === 1) { if (step({ ...c, canopy: 0 }, { yaw: 0, length: 0, floorH: 0, cabYaw: 0, canopy: 0.4 })) this.stage = 2; }
      else if (this.stage === 2) { const t = { ...c, length: c.length + 2.2 }; if (this._back == null) this._back = t; if (step(this._back, slow)) { this.stage = 3; this._back = null; } }
      else if (this.stage === 3) { if (step(this.park, fast)) { this.state = 'parked'; this.client = null; } }
      this.P.pose(c);
    } else if (this.state === 'docked' && this.client) {
      // auto-leveller follows small height changes (loading)
      const t = this.targetFor(this.client, this.door, 0); if (t) { c.floorH += clamp(t.floorH - c.floorH, -0.02 * dt, 0.02 * dt); this.P.pose(c); }
    }
    // beacon while moving
    const moving = this.state === 'docking' || this.state === 'undocking';
    this.P.lamp.material = moving ? (Math.sin(performance.now() / 120) > 0 ? M_BEACON_ON() : M_BEACON_OFF()) : M_BEACON_OFF();
  }
  dispose() { this.ops.group.remove(this.P.root); }
}
let _bOn, _bOff;
const M_BEACON_ON = () => (_bOn ||= new THREE.MeshStandardMaterial({ color: 0xffa000, emissive: 0xff9000, emissiveIntensity: 3 }));
const M_BEACON_OFF = () => (_bOff ||= new THREE.MeshStandardMaterial({ color: 0x8a5a10, emissive: 0x201000, emissiveIntensity: 0.2 }));

// ---------------------------------------------------------------- client (aircraft being serviced)
// spec: {id, vis, t, ap, gate, isPlayer, pose(), setPose(x,z,hdg), callsign, airline}
class Client {
  constructor(ops, spec) {
    Object.assign(this, spec);
    this.ops = ops;
    this.gy = this.ap.elev + 0.09;
    this.svc = {}; this.crew = []; this.props = []; this.veh = [];
    this.msgs = [];
    this.push = null;
    const t = this.t;
    this.R = t.D / 2;
    this.xN = this.vis.info.xN; this.xNG = this.vis.info.xNG; this.xMG = this.vis.info.xMG;
    this.span = t.span;
    this.remote = !this.gate || !this.gate.jetbridge;
    this.doors = this.vis.doorNames();
  }
  local(lx, lz) { return a2w(this.pose(), lx, lz); }
  hdgRel(rel) { return wrap360(this.pose().hdg + rel); }
  sillH(door) { const dl = this.vis.doorLocal(door); if (!dl) return 3; this.vis.root.updateMatrixWorld(true); const w = this.vis.root.localToWorld(dl.sill.clone()); return w.y - this.gy; }
  doorX(door) { const dl = this.vis.doorLocal(door); return dl ? dl.center.x : 0; }
  doorZ(door) { const dl = this.vis.doorLocal(door); return dl ? dl.center.z : 0; }
}

// service road spawn points (aircraft-local)
function roadPt(c, side) {
  const toFace = c.gate
    ? (c.gate.faceOff ?? c.ap.faceOff) - (c.gate.noseOff ?? c.ap.noseOff)
    : 20;
  return { lx: c.xN + 1.2 + toFace - 6, lz: side * 48 };
}

export class GroundOps {
  constructor(G) {
    this.G = G; mats();
    this.group = new THREE.Group(); this.group.name = 'groundOps';
    G.scene.add(this.group);
    this.bridges = new Map(); // key apId:gateId:idx
    this.clients = new Map();
    this.panelOpen = false; this.menu = 'main';
    this.nearAp = null;
    this.t = 0;
  }
  // ---------------- airport bridges near camera
  ensureBridges(camPos) {
    for (const ap of AIRPORTS) {
      const d = Math.hypot(camPos.x - ap.x, camPos.z - ap.z);
      const want = d < 3500;
      const has = this.bridges.has(ap.id + ':built');
      if (want && !has) {
        this.bridges.set(ap.id + ':built', true);
        for (const g of ap.gates) {
          if (!g.jetbridge) continue;
          this.bridges.set(`${ap.id}:${g.id}:0`, new Bridge(this, ap, g, 0));
          if (ap.size === 'hub' && g.heavy && !g.cargo) this.bridges.set(`${ap.id}:${g.id}:1`, new Bridge(this, ap, g, 1));
        }
      } else if (!want && has && d > 4500) {
        for (const [k, b] of this.bridges) if (k.startsWith(ap.id + ':') && b instanceof Bridge && !b.client) { b.dispose(); this.bridges.delete(k); }
        if (![...this.bridges.keys()].some((k) => k.startsWith(ap.id + ':') && k !== ap.id + ':built')) this.bridges.delete(ap.id + ':built');
      }
    }
  }
  bridgeFor(c, idx = 0) {
    if (!c.gate || !c.gate.jetbridge) return null;
    // small turboprops and business jets board by stairs, not jet bridges
    if (c.t.cat === 'bizjet' || c.t.cat === 'turboprop' || c.t.D < 2.6) return null;
    if (!this.bridges.has(c.ap.id + ':built')) this.ensureBridges({ x: c.ap.x, z: c.ap.z });
    return this.bridges.get(`${c.ap.id}:${c.gate.id}:${idx}`) || null;
  }

  // ---------------- clients
  addClient(spec) {
    const c = new Client(this, spec);
    this.clients.set(c.id, c);
    return c;
  }
  removeClient(id) {
    const c = this.clients.get(id); if (!c) return;
    for (const v of c.veh) v.dispose();
    for (const p of c.props) this.group.remove(p);
    for (const w of c.crew) w.dispose();
    if (c.tow) { this.group.remove(c.tow); }
    for (let i = 0; i < 2; i++) { const b = this.bridgeFor(c, i); if (b && b.client === c) { b.client = null; b.undock(); } }
    this.clients.delete(id);
  }
  attachPlayer(P) {
    if (!P.gate) return;
    P.vis.root.position.copy(P.fm.pos); P.vis.root.quaternion.copy(P.fm.q); P.vis.root.updateMatrixWorld(true);
    const c = this.addPlayerClient(P, P.dep, P.gate);
    // aircraft arrives "on blocks": chocks, cones, bridge/stairs and GPU already connected
    this.setupParked(c, true);
  }
  addPlayerClient(P, ap, gate) {
    return this.addClient({
      id: 'PLR', vis: P.vis, t: P.t, ap, gate, isPlayer: true, P, callsign: P.callsign, airline: P.airline,
      pose: () => ({ x: P.fm.pos.x, z: P.fm.pos.z, hdg: P.fm.heading }),
      setPose: (x, z, hdg, v) => {
        const fm = P.fm; fm.placeOnGround(x, surfaceAt(x, z).h, z, hdg);
        const f = headingVec(hdg); fm.vel.set(f.x * v, 0, f.z * v); fm.out.gs = Math.abs(v);
        P.vis.root.position.copy(fm.pos); P.vis.root.quaternion.copy(fm.q);
      },
    });
  }
  detachPlayer(P) { void P; this.removeClient('PLR'); }
  // player arriving at a gate: parked on the stop line with parking brake set → services become available
  checkPlayerGate(P) {
    if (!P || this.clients.has('PLR') || !P.fm.onGround || (P.fm.out.gs || 0) > 0.3) return;
    for (const ap of AIRPORTS) {
      if (Math.hypot(P.fm.pos.x - ap.x, P.fm.pos.z - ap.z) > 5000) continue;
      for (const g of ap.gates) {
        const f = headingVec(g.hdg);
        const nose = { x: P.fm.pos.x + f.x * (P.vis.info.xN + 1.2), z: P.fm.pos.z + f.z * (P.vis.info.xN + 1.2) };
        if (Math.hypot(nose.x - g.nose.x, nose.z - g.nose.z) < 9 && Math.abs(angDiff(P.fm.heading, g.hdg)) < 15 && (!g.occupied || g.occupied === 'PLR')) {
          if (!P.fm.ctl.park) { if (!this._parkHint) { this._parkHint = true; this.G.say('Ground: On stand - set the parking brake for chocks and services.', 'ai', 'Ground'); } return; }
          g.occupied = 'PLR'; P.gate = g;
          const c = this.addPlayerClient(P, ap, g);
          this.setupParked(c, false);
          this.G.say(`Ground: Welcome to ${ap.name || ap.id}, chocks in. Jetbridge / stairs and ground power on request (Y).`, 'ai', 'Ground');
          this._parkHint = false;
          return;
        }
      }
    }
  }

  // AI interface ------------------------------------------------------------
  aiArrive(spec) { const c = this.addClient(spec); this.setupParked(c, !!spec.instant); if (!spec.instant || spec.fullTurn) this.fullTurnaround(c); return c; }
  aiReady(id) { const c = this.clients.get(id); return !c || this.busy(c) === 0; }
  aiPrepare(id) { const c = this.clients.get(id); if (c) this.prepareDeparture(c); }
  aiPush(id, dir, onDone) { const c = this.clients.get(id); if (!c) { onDone && onDone(); return; } this.startPush(c, dir, onDone); }
  aiRemove(id) { this.removeClient(id); }

  // ---------------- turnaround setup
  setupParked(c, instant) {
    // chocks at nose gear + mains, cones at engines and wingtips
    const chockPts = [[c.xNG + 0.6, 0], [c.xNG - 0.6, 0], [c.xMG + 0.75, -c.t.gear.track / 2], [c.xMG + 0.75, c.t.gear.track / 2]];
    c.chocks = chockPts.map(([lx, lz]) => { const m = makeChock(); this.group.add(m); c.props.push(m); m.userData.l = [lx, lz]; m.visible = instant; return m; });
    const eng = c.vis.info.engines || [];
    const conePts = [[c.xN + 1.5, 0], [c.xMG - (c.t.L * 0.55), 0], [c.xMG - 3, -c.span / 2 - 1.2], [c.xMG - 3, c.span / 2 + 1.2]];
    for (const e of eng) if (e.pos) conePts.push([e.pos.x + 2.6, e.pos.z]);
    c.cones = conePts.map(([lx, lz]) => { const m = makeCone(); this.group.add(m); c.props.push(m); m.userData.l = [lx, lz]; m.visible = instant; return m; });
    this.placeProps(c);
    if (instant) {
      const b = this.bridgeFor(c, 0);
      if (b) { b.dock(c, 'L1', true); if (b.client === c) c.svc.bridge = { state: 'on' }; const b2 = this.bridgeFor(c, 1); if (b2 && c.doors.includes('L2') && (c.t.cat === 'wide' || c.t.cat === 'jumbo')) { b2.dock(c, 'L2', true); } }
      else if (c.doors.includes('L1') && c.t.cat !== 'cargo' && c.t.cat !== 'ga') this.svcStairs(c, true, true);
      this.svcGPU(c, true, true);
    } else {
      // marshaller/chocks crew arrives
      this.chocksCrew(c);
    }
  }
  placeProps(c) {
    const pose = c.pose();
    for (const m of c.props) {
      if (!m.userData.l) continue;
      const p = a2w(pose, m.userData.l[0], m.userData.l[1]);
      m.position.set(p.x, c.gy, p.z); m.rotation.y = headingToRotY(pose.hdg);
    }
  }
  chocksCrew(c) {
    const w = this.crewMember(c, 'ramp', -1);
    const pts = [...c.chocks, ...c.cones];
    for (const m of pts) {
      const [lx, lz] = m.userData.l;
      w.walk(...Object.values(c.local(lx + 0.6, lz + (lz >= 0 ? 0.6 : -0.6))), 1.8).act(m.userData.l && c.chocks.includes(m) ? 'kneel' : 'lift', 1.4).call(() => { m.visible = true; });
    }
    w.call(() => { w.leave = true; });
  }
  crewMember(c, role, side = 1) {
    const w = new Crew(this, role, c.gy, Math.floor(Math.random() * 99));
    const r = roadPt(c, side); const p = c.local(r.lx, r.lz);
    w.place(p.x, p.z, c.hdgRel(side > 0 ? -90 : 90));
    w.home = p;
    c.crew.push(w);
    return w;
  }
  spawnVeh(c, model, side) {
    const v = new Veh(this, model, c.gy);
    const r = roadPt(c, side); const p = c.local(r.lx, r.lz);
    v.place(p.x, p.z, c.hdgRel(side > 0 ? -90 : 90));
    v.side = side;
    c.veh.push(v);
    return v;
  }
  // leave: back up, drive to road, despawn
  vehLeave(c, v, backDist = 6) {
    v.backUp(backDist);
    v.onDone = () => {
      const r = roadPt(c, v.side); const p0 = c.local(r.lx - 4, v.side * (c.span / 2 + 8)), p1 = c.local(r.lx, r.lz + v.side * 30);
      v.driveTo([p0, p1], null, { vmax: 6 });
      v.onDone = () => { v.dispose(); c.veh = c.veh.filter((x) => x !== v); for (const t of v.trailers) t.dispose(); };
    };
  }
  // generic approach route: from road around the wingtip when the target is aft of the wing root
  approach(c, side, lx, lz) {
    const r = roadPt(c, side);
    const pts = [c.local(r.lx, side * (c.span / 2 + 10))];
    const wingLE = c.xN - c.t.wingS * c.t.L;
    if (lx < wingLE + 2) pts.push(c.local(c.xMG - 14, side * (c.span / 2 + 10)), c.local(lx - 6, side * (Math.abs(lz) + 14)));
    else pts.push(c.local(lx + 4, side * (Math.abs(lz) + 14)));
    return pts;
  }

  // ---------------- individual services
  svcStairs(c, on, instant = false) {
    if (on) {
      if (c.svc.stairs) return;
      const list = ['L1'];
      if (c.t.cat !== 'cargo' && c.doors.includes('L2') && c.t.cat === 'narrow') list.push('L2');
      c.svc.stairs = { state: 'arriving', units: [] };
      list.forEach((door, i) => {
        const m = makeStairs(); const v = this.spawnVeh(c, m, -1);
        const h = c.sillH(door) - 0.05; m.setHeight(h);
        const dx = c.doorX(door), dz = c.doorZ(door);
        const fz = dz - 0.25 - m.topFront; // vehicle faces +z(local) toward fuselage from the left
        const tgt = c.local(dx, fz);
        const hdg = c.hdgRel(90);
        if (instant) { v.place(tgt.x, tgt.z, hdg); v.done = true; c.vis.door(door, true); }
        else { v.driveTo([...this.approach(c, -1, dx, dz), c.local(dx, -(Math.abs(dz) + 12)), tgt], hdg, { vmax: 4, align: 8 }); v.onDone = () => { c.vis.door(door, true); }; void i; }
        c.svc.stairs.units.push({ v, door });
      });
      c.svc.stairs.state = instant ? 'on' : 'arriving';
    } else {
      const s = c.svc.stairs; if (!s) return;
      for (const u of s.units) { c.vis.door(u.door, false); const v = u.v; v.t0 = 4; v.waitThen = () => this.vehLeave(c, v, 7); }
      delete c.svc.stairs;
    }
  }
  svcBridge(c, on) {
    const b = this.bridgeFor(c, 0);
    if (!b) return this.svcStairs(c, on);
    const b2 = this.bridgeFor(c, 1);
    if (on) { b.dock(c, 'L1'); if (b2 && c.doors.includes('L2') && (c.t.cat === 'wide' || c.t.cat === 'jumbo')) b2.dock(c, 'L2'); c.svc.bridge = { state: 'on' }; }
    else { if (b.client === c) b.undock(); if (b2 && b2.client === c) b2.undock(); delete c.svc.bridge; }
  }
  svcGPU(c, on, instant = false) {
    if (on) {
      if (c.svc.gpu || c.t.cat === 'ga') return; // light aircraft run on their own battery
      const m = makeGPU(); const v = this.spawnVeh(c, m, -1);
      const lx = c.xNG + 2.5, lz = -3.2;
      const tgt = c.local(lx, lz); const hdg = c.hdgRel(180);
      const plug = () => { c.vis.root.updateMatrixWorld(true); const w = c.vis.root.localToWorld(V3(c.xNG - 0.8, -c.R * 0.85, 0.4)); m.setCable(w); };
      if (instant) { v.place(tgt.x, tgt.z, hdg); v.done = true; v.g.updateMatrixWorld(true); plug(); }
      else { v.driveTo([c.local(c.xN + 8, -8), c.local(c.xN + 6, -3.2), tgt], hdg, { vmax: 3, align: 5 }); v.onDone = () => { v.g.updateMatrixWorld(true); plug(); }; }
      c.svc.gpu = { v, state: 'on' };
    } else {
      const s = c.svc.gpu; if (!s) return; s.v.m.setCable(null); this.vehLeave(c, s.v, 3); delete c.svc.gpu;
    }
  }
  svcCatering(c, on) {
    if (on) {
      if (c.svc.catering) return;
      const rd = c.doors.filter((d) => /^R\d/.test(d));
      if (!rd.length) return;
      const doors = (c.t.cat === 'wide' || c.t.cat === 'jumbo') ? [rd[0], rd[rd.length - 1]] : [rd[rd.length - 1]];
      const al = AIRLINES.find((x) => x.id === c.airline || x === c.airline) || AIRLINES[0];
      const units = doors.map((door) => {
        const m = makeCateringTruck(parseInt((al.tail || '#1f4fa0').slice(1), 16));
        const v = this.spawnVeh(c, m, 1);
        const dx = c.doorX(door), dz = c.doorZ(door);
        const front = 2.2 + 3.0 + 1.2 + 1.65; // body x + platform at full extension + platform length
        const tgt = c.local(dx, dz + 0.3 + front);
        const hdg = c.hdgRel(-90);
        v.driveTo([...this.approach(c, 1, dx, dz), c.local(dx, dz + front + 12), tgt], hdg, { vmax: 4, align: 9 });
        const u = { v, door, m, lift: 0, ext: 0, phase: 'drive', timer: 0 };
        v.onDone = () => { u.phase = 'lift'; };
        return u;
      });
      c.svc.catering = { units, state: 'arriving' };
    } else {
      const s = c.svc.catering; if (!s) return;
      for (const u of s.units) if (u.phase !== 'gone') u.phase = 'lower';
    }
  }
  updCatering(c, dt) {
    const s = c.svc.catering; if (!s) return;
    let allDone = true;
    for (const u of s.units) {
      const targetH = c.sillH(u.door) - 1.12 - 0.04;
      if (u.phase === 'lift') { u.lift = Math.min(targetH, u.lift + 0.35 * dt); if (u.lift >= targetH - 0.001) u.phase = 'ext'; }
      else if (u.phase === 'ext') { u.ext = Math.min(1, u.ext + 0.4 * dt); if (u.ext >= 1) { u.phase = 'work'; u.timer = 40; c.vis.door(u.door, true); } }
      else if (u.phase === 'work') { u.timer -= dt; if (u.timer <= 0) { u.phase = 'lower'; } }
      else if (u.phase === 'lower') { c.vis.door(u.door, false); u.ext = Math.max(0, u.ext - 0.4 * dt); if (u.ext <= 0) { u.lift = Math.max(0, u.lift - 0.5 * dt); if (u.lift <= 0) { u.phase = 'gone'; this.vehLeave(c, u.v, 8); } } }
      if (u.phase !== 'gone') allDone = false;
      u.m.setLift(u.lift, u.ext);
    }
    s.state = s.units.some((u) => u.phase === 'work' || u.phase === 'ext' || u.phase === 'lift' || u.phase === 'drive') ? 'on' : s.state;
    if (allDone) delete c.svc.catering;
  }
  fuelPoint(c) {
    const t = c.t; const pos = t.engines.pos || [0.33];
    const zF = (pos.length > 1 ? (pos[0] + pos[1]) / 2 : Math.min(0.62, pos[0] + 0.2)) * t.span / 2;
    const wingLE = c.xN - t.wingS * t.L; const sweep = (t.sweep || 25) * DEG;
    const xLE = wingLE - (zF - c.R) * Math.tan(sweep);
    const chord = lerp(t.rootChord || 5, t.tipChord || 1.5, clamp(zF / (t.span / 2), 0, 1));
    const y = (t.wingZ || -0.5) * c.R + (zF - c.R) * Math.tan((t.dihedral || 5) * DEG) - 0.2;
    return { lx: xLE - chord * 0.35, lz: zF, ly: y, xLE };
  }
  svcFuel(c, on) {
    if (on) {
      if (c.svc.fuel) return;
      if (c.t.engines.type === 'rear') { /* CRJ/E-jets: wing coupling still underwing */ }
      const m = makeFuelTruck(); const v = this.spawnVeh(c, m, 1);
      const fp = this.fuelPoint(c);
      const zT = fp.lz + 2.4;
      const sweep = (c.t.sweep || 25) * DEG;
      const xLEt = c.xN - c.t.wingS * c.t.L - (zT - c.R) * Math.tan(sweep);
      let rearX = xLEt + 2.5;
      for (const e of c.vis.info.engines || []) if (e.pos && Math.abs(e.pos.z - zT) < 3.8) rearX = Math.max(rearX, e.pos.x + (c.t.engines.nacL || 4) * 0.7 + 1.5);
      const lx = rearX + 2.5;
      const tgt = c.local(lx, zT);
      const hdg = c.hdgRel(0);
      v.driveTo([c.local(c.xN + 8, c.span / 2 + 6), c.local(lx + 14, zT + 4), tgt], hdg, { vmax: 4, align: 10 });
      const u = { v, m, phase: 'drive', timer: 0, fp };
      v.onDone = () => { u.phase = 'hose'; u.timer = 6; };
      c.svc.fuel = u;
      const w = this.crewMember(c, 'ramp', 1); u.w = w;
      w.walk(...Object.values(c.local(lx + 3, zT + 2.2)), 1.5).act('idle', 1);
    } else {
      const u = c.svc.fuel; if (!u) return; if (u.phase !== 'leave') { u.phase = 'unhose'; u.timer = 4; }
    }
  }
  updFuel(c, dt) {
    const u = c.svc.fuel; if (!u) return;
    if (u.phase === 'hose') {
      u.timer -= dt;
      if (u.w && u.w.idle && !u.walked) { u.walked = true; const p = c.local(u.fp.lx - 0.3, u.fp.lz + 0.8); u.w.walk(p.x, p.z, 1.2).act('inspect', 8); }
      if (u.timer <= 0) { c.vis.root.updateMatrixWorld(true); u.m.setHose(c.vis.root.localToWorld(V3(u.fp.lx, u.fp.ly, u.fp.lz))); u.phase = 'pump'; u.timer = 55; if (c.isPlayer) this.G.say('Fueler: Hose connected, starting fuel transfer.', 'ai', 'Fuel'); }
    } else if (u.phase === 'pump') {
      u.timer -= dt;
      if (c.isPlayer && c.P) { const fm = c.P.fm; const t = c.t; const cap = t.mass.fuel; if (fm.fuel != null && fm.fuel < cap * 0.75) fm.fuel = Math.min(cap * 0.75, fm.fuel + cap * 0.012 * dt); }
      if (u.w && u.w.idle) u.w.act('idle', 5);
      if (u.timer <= 0) { u.phase = 'unhose'; u.timer = 4; }
    } else if (u.phase === 'unhose') {
      u.timer -= dt;
      if (u.timer <= 0) { u.m.setHose(null); u.phase = 'leave'; if (c.isPlayer) this.G.say('Fueler: Fueling complete, fuel slip is with the captain.', 'ai', 'Fuel'); this.vehLeave(c, u.v, 0.5); if (u.w) { u.w.clear().walk(u.w.home.x, u.w.home.z, 1.5).call((w) => { w.leave = true; }); } delete c.svc.fuel; }
    }
  }
  svcBaggage(c, on) {
    if (on) {
      if (c.svc.bags) return;
      const cargoDoors = c.doors.filter((d) => ['FWD', 'AFT', 'BULK'].includes(d));
      const main = c.doors.includes('MDC') ? ['MDC'] : [];
      const wide = (c.t.cat === 'wide' || c.t.cat === 'jumbo') || c.t.cat === 'cargo';
      const units = [];
      const use = [...main, ...cargoDoors.filter((d) => d !== 'BULK' || !wide)].slice(0, 3);
      for (const door of use) {
        const dl = c.vis.doorLocal(door); if (!dl) continue;
        const side = dl.side;
        const sill = c.sillH(door);
        const loaderType = (wide || door === 'MDC') && door !== 'BULK' ? 'loader' : 'belt';
        const m = loaderType === 'loader' ? makeCargoLoader() : makeBeltLoader();
        const v = this.spawnVeh(c, m, side);
        let front;
        if (loaderType === 'belt') { m.setBoom(sill + 0.05); front = m.boomPoint(1).x + 0.15; }
        else { front = 3.4 + 2.7 + 0.7; }
        const dx = c.doorX(door), dz = dl.center.z;
        const tgt = c.local(dx + (loaderType === 'belt' ? 0.2 : 0), dz + side * (0.35 + front));
        const hdg = c.hdgRel(side > 0 ? -90 : 90);
        v.driveTo([...this.approach(c, side, dx, dz), c.local(dx, side * (Math.abs(dz) + front + 12)), tgt], hdg, { vmax: 4, align: 10 });
        if (loaderType === 'belt') m.setBoom(1.3);
        const u = { v, m, door, side, sill, type: loaderType, phase: 'drive', lift: loaderType === 'belt' ? 1.3 : 1.0, count: 0, items: [], timer: 0 };
        v.onDone = () => { u.phase = 'raise'; };
        units.push(u);
        // baggage train (tractor + 3 carts) parks alongside, carts parallel to fuselage
        if (loaderType === 'belt' || door !== 'MDC') {
          const tr = makeBagTractor(); const tv = this.spawnVeh(c, tr, side);
          const nC = 3;
          for (let i = 0; i < nC; i++) { const cm = makeBagCart(10 + ((i * 3) % 5), i * 7); const tl = new Trailer(this, cm, c.gy); tv.trailers.push(tl); }
          tv.place(tv.x, tv.z, tv.hdg);
          const along = dx + 6 + nC * 4.3;
          const tz = side * (Math.abs(dz) + front + 3.5);
          const ttgt = c.local(along, tz);
          tv.driveTo([...this.approach(c, side, along, tz), c.local(along + 6, tz + side * 3), ttgt], c.hdgRel(0), { vmax: 3.5, align: 12 });
          u.train = tv;
          const wk = this.crewMember(c, 'ramp', side); const wk2 = this.crewMember(c, 'ramp', side);
          u.crew = [wk, wk2];
        }
      }
      c.svc.bags = { units, state: 'arriving' };
    } else {
      const s = c.svc.bags; if (!s) return;
      for (const u of s.units) if (u.phase !== 'gone') u.phase = 'finish';
    }
  }
  updBags(c, dt) {
    const s = c.svc.bags; if (!s) return;
    let all = true;
    for (const u of s.units) {
      const m = u.m;
      if (u.type === 'belt') m.setBoom(u.lift); else m.setLift(u.lift);
      if (u.phase === 'raise') {
        const tgt = u.type === 'belt' ? u.sill + 0.05 : u.sill - 0.1;
        u.lift = Math.min(tgt, u.lift + 0.3 * dt);
        if (u.lift >= tgt - 0.001) { u.phase = 'open'; u.timer = 4; c.vis.door(u.door, true); }
      } else if (u.phase === 'open') {
        u.timer -= dt;
        if (u.timer <= 0) {
          u.phase = 'unload'; u.count = 0; u.timer = 0;
          // position ramp workers: one at belt foot, one at the cart
          if (u.crew && u.train) {
            const foot = u.v.pointWorld(u.type === 'belt' ? m.boomPoint(0.02) : V3(1, 0, 0));
            const cart = u.train.trailers[0];
            const cp = cart ? { x: cart.x, z: cart.z } : foot;
            u.crew[0].clear().walk(foot.x, foot.z, 1.6);
            u.crew[1].clear().walk(cp.x + 0.8, cp.z + 0.8, 1.6);
          }
        }
      } else if (u.phase === 'unload' || u.phase === 'load') {
        u.timer -= dt;
        const total = u.type === 'belt' ? 14 : 4;
        if (u.timer <= 0 && u.count < total) {
          u.timer = u.type === 'belt' ? 2.6 : 9;
          u.count++;
          if (u.type === 'belt') {
            const bag = makeBag(u.count + (u.phase === 'load' ? 5 : 0)); m.boom.add(bag);
            u.items.push({ bag, t: 0, dir: u.phase === 'load' ? 1 : -1 });
            if (u.crew) { for (const w of u.crew) if (w.idle) w.act('lift', 2.4, () => vecHeading(c.pose().x - w.x, c.pose().z - w.z)); }
          } else {
            u.items.push({ ct: true, t: 0, dir: u.phase === 'load' ? 1 : -1 });
          }
        }
        if (u.count >= total && u.items.length === 0) {
          if (u.phase === 'unload') { u.phase = 'load'; u.count = 0; u.timer = 3; }
          else { u.phase = 'finish'; }
        }
      } else if (u.phase === 'finish') {
        c.vis.door(u.door, false);
        u.timer = 5; u.phase = 'lower';
      } else if (u.phase === 'lower') {
        u.timer -= dt;
        if (u.timer <= 0) {
          u.lift = Math.max(u.type === 'belt' ? 1.3 : 1.0, u.lift - 0.35 * dt);
          if (u.lift <= (u.type === 'belt' ? 1.3 : 1.0) + 0.001) {
            u.phase = 'gone'; for (const it of u.items) if (it.bag) m.boom.remove(it.bag); u.items = [];
            this.vehLeave(c, u.v, 7);
            if (u.train) { const tv = u.train; tv.driveTo([c.local(c.xN + 10, u.side * (c.span / 2 + 12)), c.local(roadPt(c, u.side).lx, u.side * 70)], null, { vmax: 4 }); tv.onDone = () => { tv.dispose(); for (const t of tv.trailers) t.dispose(); c.veh = c.veh.filter((x) => x !== tv); }; }
            if (u.crew) for (const w of u.crew) w.clear().walk(w.home.x, w.home.z, 1.5).call((ww) => { ww.leave = true; });
          }
        }
      }
      // move bags along the belt (t 0 → 1 up toward the door)
      for (const it of u.items) {
        it.t += dt * (it.ct ? 0.16 : 0.32);
        if (it.bag) it.bag.position.set((it.dir > 0 ? it.t : 1 - it.t) * m.boomLen, 0.14, 0);
        else if (u.type === 'loader' && m.container) { const tt = it.dir > 0 ? it.t : 1 - it.t; m.container.position.x = -1.5 + tt * 4.5; m.container.visible = tt < 0.95; }
      }
      // bags on carts: show fewer during unloading → more during loading
      if (u.train && u.type === 'belt') {
        const cart = u.train.trailers[0];
        if (cart && cart.m.bags) { const n = cart.m.bags.length; const k = u.phase === 'unload' ? Math.min(n, Math.round(u.count / 14 * n)) : u.phase === 'load' ? Math.max(0, n - Math.round(u.count / 14 * n)) : null; if (k != null) cart.m.bags.forEach((b, i) => { b.visible = i < k; }); }
      }
      u.items = u.items.filter((it) => { if (it.t >= 1) { if (it.bag) m.boom.remove(it.bag); return false; } return true; });
      if (u.phase !== 'gone') all = false;
    }
    if (all) delete c.svc.bags;
  }
  svcWalkaround(c) {
    if (c.svc.walk) return;
    const w = this.crewMember(c, 'inspector', -1);
    const eng = (c.vis.info.engines || []).filter((e) => e.pos);
    const s = c.span / 2;
    // Explicit walkaround stations. The inspector pauses, turns toward the
    // component and performs a visible inspection/kneel action at each stop.
    const stations = [
      { label: 'Nose, radome and forward fuselage', points: [[c.xN + 2.5, 0, 180], [c.xNG + 1.2, 1.2, 270]] },
      { label: 'Pitot/static probes and left wing leading edge', points: [[c.xN - 1.8, -2.1, 90], [c.xN - c.t.wingS * c.t.L + 1, c.R + 2.5, 270]] },
      { label: 'Left engine nacelle and inlet area', points: eng.filter((e) => e.pos.z < 0).map((e) => [e.pos.x + 2.8, e.pos.z - 1.5, 180]) },
      { label: 'Left wing, control surfaces and tip', points: [[c.xMG - 3, -s + 1, 0], [c.xMG - c.t.L * 0.25, -s * 0.72, 0]] },
      { label: 'Left main gear, tyres and brake assemblies', points: [[c.xMG + 0.5, -c.t.gear.track / 2 - 1.6, 90], [c.xMG + 0.7, -c.t.gear.track / 2 - 1.0, 90]] },
      { label: 'Aft fuselage, tailplane and APU area', points: [[c.xMG - c.t.L * 0.4, 2.5, 0], [c.xMG - c.t.L * 0.52, 0, 0]] },
      { label: 'Right main gear, tyres and brake assemblies', points: [[c.xMG + 0.5, c.t.gear.track / 2 + 1.6, 270], [c.xMG + 0.7, c.t.gear.track / 2 + 1.0, 270]] },
      { label: 'Right wing, control surfaces and tip', points: [[c.xMG - 3, s - 1, 180], [c.xMG - c.t.L * 0.25, s * 0.72, 180]] },
      { label: 'Right engine nacelle and inlet area', points: eng.filter((e) => e.pos.z > 0).map((e) => [e.pos.x + 2.8, e.pos.z + 1.5, 180]) },
      { label: 'Right wing leading edge and lights', points: [[c.xN - c.t.wingS * c.t.L + 1, -c.R - 2.5, 90], [c.xN + 3, 2, 0]] },
    ];
    const state = c.svc.walk = { w, phase: 'inspection', station: 0, completed: [] };
    for (const station of stations) {
      for (const [lx, lz, rel] of station.points) {
        const p = c.local(lx, lz);
        w.walk(p.x, p.z, 1.25).act('inspect', 3.2, () => c.hdgRel(rel))
          .act('kneel', station.label.includes('gear') ? 2.0 : 0.7, () => c.hdgRel(rel));
      }
      w.call(() => {
        state.station++;
        state.completed.push(station.label);
        if (c.isPlayer) this.G.say('Ground inspection: ' + station.label + ' checked.', 'ai', 'Ground');
      });
    }
    w.call(() => {
      state.phase = 'complete';
      if (c.isPlayer) this.G.say('Ground: Detailed exterior walkaround complete. Review any reported defects before dispatch.', 'ai', 'Ground');
      delete c.svc.walk;
    }).walk(w.home.x, w.home.z, 1.5).call((ww) => { ww.leave = true; });
  }
  fullTurnaround(c) {
    this.svcBridge(c, true);
    this.svcGPU(c, true);
    setTimeoutSim(this, 4, () => this.svcBaggage(c, true));
    setTimeoutSim(this, 10, () => this.svcCatering(c, true));
    setTimeoutSim(this, 16, () => this.svcFuel(c, true));
    setTimeoutSim(this, 22, () => this.svcWalkaround(c));
    setTimeoutSim(this, 26, () => this.svcPassengers(c, true));
  }
  busy(c) {
    let n = 0;
    for (const k of ['catering', 'fuel', 'bags', 'walk']) if (c.svc[k]) n++;
    n += c.veh.filter((v) => !v.done).length ? 0 : 0;
    return n;
  }
  prepareDeparture(c) {
    this.svcCatering(c, false); this.svcFuel(c, false); this.svcBaggage(c, false);
    this.svcBridge(c, false); this.svcStairs(c, false); this.svcGPU(c, false);
    for (const d of c.doors) c.vis.door(d, false);
    // remove cones/chocks (crew picks them up)
    const w = this.crewMember(c, 'ramp', 1);
    for (const m of [...c.cones, ...c.chocks.slice(2)]) { const [lx, lz] = m.userData.l; const p = c.local(lx + 0.6, lz); w.walk(p.x, p.z, 1.8).act('lift', 1.0).call(() => { m.visible = false; }); }
    w.call((ww) => { ww.leave = true; });
  }

  // ---------------- pushback
  pushPath(c, dir) {
    // returns function s -> {x,z,hdg}, total length
    const p0 = c.pose();
    const f0 = headingVec(p0.hdg), r0 = headingVec(p0.hdg + 90);
    const M0 = { x: p0.x + f0.x * c.xMG, z: p0.z + f0.z * c.xMG };
    const laneDist = c.gate ? (c.ap.noseOff - c.ap.laneOff) : 60;
    // along-coordinate measured from nose position (gate nose point)
    const noseAlong = c.xN + 1.2 - c.xMG; // distance nose→main gear
    const mAlong0 = -noseAlong; // main gear along coord relative to nose
    const wb = c.xNG - c.xMG;
    const R = clamp(wb * 1.6, 18, laneDist - noseAlong - 2);
    let a1, sgn;
    if (dir === 'straight') { a1 = -Math.min(laneDist + 8, 55); sgn = 0; }
    else { a1 = -laneDist + R; sgn = dir === 'left' ? 1 : -1; }
    const L1 = Math.max(0, mAlong0 - a1);
    const S = L1 + (sgn ? R * Math.PI / 2 : 0);
    const Ma1 = { x: M0.x - f0.x * L1, z: M0.z - f0.z * L1 };
    const C = sgn ? { x: Ma1.x - sgn * r0.x * R, z: Ma1.z - sgn * r0.z * R } : null;
    const at = (s) => {
      let mx, mz, h;
      if (s <= L1 || !sgn) { mx = M0.x - f0.x * s; mz = M0.z - f0.z * s; h = p0.hdg; }
      else {
        const th = (s - L1) / R; // radians
        h = p0.hdg + sgn * th / DEG;
        const rh = headingVec(h + 90);
        mx = C.x + sgn * R * rh.x; mz = C.z + sgn * R * rh.z;
      }
      const f = headingVec(h);
      return { x: mx - f.x * c.xMG, z: mz - f.z * c.xMG, hdg: wrap360(h) };
    };
    return { at, S };
  }
  startPush(c, dir = 'left', onDone) {
    if (c.push) return;
    this.prepareDeparture(c);
    const heavy = (c.t.cat === 'wide' || c.t.cat === 'jumbo') || c.t.cat === 'cargo';
    const m = makeTug(heavy); const tug = this.spawnVeh(c, m, -1);
    const bar = makeTowbar(heavy ? 7 : 5.5); this.group.add(bar); bar.visible = false;
    const barLen = bar.userData.len;
    const front = m.front;
    const lx = c.xNG + barLen + 0.2 + front;
    const tgt = c.local(lx, 0);
    tug.driveTo([c.local(c.xN + 14, -10), c.local(lx + 8, -1.5), tgt], c.hdgRel(180), { vmax: 4, align: 7 });
    const hs = this.crewMember(c, 'headset', -1);
    const ww = this.crewMember(c, 'wingwalker', 1);
    const path = this.pushPath(c, dir);
    c.push = { dir, tug, bar, barLen, phase: 'arrive', s: 0, v: 0, path, onDone, hs, ww, timer: 0 };
    c.tow = bar;
    if (c.isPlayer) this.G.say(`Ground: Tug is on the way, pushback ${dir === 'straight' ? 'straight back' : 'tail ' + dir}. Please close all doors.`, 'ai', 'Ground');
  }
  updPush(c, dt) {
    const p = c.push; if (!p) return;
    const pose = c.pose();
    const ng = c.local(c.xNG, 0);
    const setBar = (dirHdg) => {
      // towbar from tug pin (eye) to nose gear (head)
      const f = headingVec(dirHdg);
      p.bar.position.set(ng.x + f.x * p.barLen, c.gy, ng.z + f.z * p.barLen);
      p.bar.rotation.y = headingToRotY(dirHdg + 180);
      p.bar.visible = true;
    };
    if (p.phase === 'arrive') {
      if (p.tug.done) {
        p.phase = 'connect';
        p.hs.clear().walk(...Object.values(c.local(c.xNG + 1.0, -0.9)), 1.6).act('kneel', 4).call(() => { setBar(pose.hdg); p.barOn = true; }).walk(...Object.values(c.local(c.xNG + 3.5, -4.0)), 1.2).act('talk', 2.0, () => c.hdgRel(0)).call(() => { p.phase = 'brakes'; p.timer = 0; if (c.isPlayer) this.G.say('Ground: Tow bar connected, bypass pin inserted. Release parking brake when ready.', 'ai', 'Ground'); });
        const wp = c.local(c.xMG - 2, c.span / 2 + 2.5); p.ww.clear().walk(wp.x, wp.z, 1.8).act('idle', 1, () => c.hdgRel(180));
      }
    } else if (p.phase === 'connect') {
      if (p.barOn) setBar(pose.hdg);
    } else if (p.phase === 'brakes') {
      setBar(pose.hdg);
      p.timer += dt;
      const released = c.isPlayer ? !c.P.fm.ctl.park : p.timer > 3;
      if (released) { p.phase = 'push'; if (c.isPlayer) { c.P.towed = true; this.G.say('Ground: Brakes released, commencing pushback. Cleared to start engines.', 'ai', 'Ground'); } c.towing = true; if (c.gate) c.gate.occupied = null; }
      else if (c.isPlayer && p.timer > 25 && !p.nag) { p.nag = true; this.G.say('Ground: Standing by for brake release. (Press P)', 'ai', 'Ground'); }
    } else if (p.phase === 'push') {
      const remain = p.path.S - p.s;
      const vt = Math.min(1.35, Math.sqrt(Math.max(0, remain) * 0.25) + 0.05);
      p.v = approachV(p.v, vt, 0.25 * dt);
      p.s = Math.min(p.path.S, p.s + p.v * dt);
      const np = p.path.at(p.s);
      c.setPose(np.x, np.z, np.hdg, -p.v);
      // tug follows the nose-gear velocity direction
      const nNow = a2w(np, c.xNG, 0); const nNext = a2w(p.path.at(Math.min(p.path.S, p.s + 0.8)), c.xNG, 0);
      let dirH = vecHeading(nNow.x - nNext.x, nNow.z - nNext.z);
      if (Math.hypot(nNow.x - nNext.x, nNow.z - nNext.z) < 0.01) dirH = np.hdg;
      if (p.dirH == null) p.dirH = np.hdg;
      p.dirH = wrap360(p.dirH + clamp(angDiff(p.dirH, dirH), -20 * dt, 20 * dt));
      const fb = headingVec(p.dirH);
      const pin = { x: nNow.x + fb.x * p.barLen, z: nNow.z + fb.z * p.barLen };
      const th = wrap360(p.dirH + 180);
      const ft = headingVec(th);
      const old = { x: p.tug.x, z: p.tug.z };
      p.tug.x = pin.x + ft.x * -(-p.tug.m.front) * -1 + 0; // place tug: its front pin at `pin`
      p.tug.x = pin.x - ft.x * p.tug.m.front; p.tug.z = pin.z - ft.z * p.tug.m.front; p.tug.hdg = th;
      const mv = -Math.hypot(p.tug.x - old.x, p.tug.z - old.z);
      p.tug.steer = clamp(angDiff(p.tug.hdg, p.dirH + 180) * 3, -35, 35);
      p.tug.done = true; p.tug.sync(mv, dt);
      // tow bar between
      p.bar.position.set(pin.x, c.gy, pin.z); p.bar.rotation.y = headingToRotY(p.dirH + 180);
      if (c.isPlayer) { const st = c.P.vis.state; st.steer = clamp(angDiff(np.hdg, p.dirH) * 1.0, -70, 70); }
      if (p.s >= p.path.S - 0.01) { p.phase = 'stop'; p.timer = 0; c.setPose(np.x, np.z, np.hdg, 0); if (c.isPlayer) this.G.say('Ground: Pushback complete, set parking brake.', 'ai', 'Ground'); }
    } else if (p.phase === 'stop') {
      p.timer += dt;
      const set = c.isPlayer ? c.P.fm.ctl.park : p.timer > 3;
      if (c.isPlayer && c.P) c.P.towed = true;
      if (set) {
        p.phase = 'disconnect';
        if (c.isPlayer) c.P.towed = false;
        c.towing = false;
        p.hs.clear().walk(...Object.values(c.local(c.xNG + 1.0, -0.9)), 1.4).act('kneel', 4).call(() => { p.bar.visible = false; p.barOn = false; p.phase = 'tugAway'; this.vehLeaveTug(c, p); })
          .walk(...Object.values(c.local(c.xN + 6, -12)), 1.5).act('wave', 4, () => vecHeading(c.local(c.xN, 0).x - p.hs.x, c.local(c.xN, 0).z - p.hs.z)).call(() => {
            if (c.isPlayer) this.G.say('Ground: Disconnected, bypass pin removed and shown. Have a good flight.', 'ai', 'Ground');
            p.phase = 'done'; const cb = p.onDone; p.onDone = null; if (cb) cb();
          }).walk(...Object.values(c.local(c.xN + 6, -45)), 1.6).call((w) => { w.leave = true; });
        p.ww.clear().walk(...Object.values(c.local(c.xN + 4, c.span / 2 + 6)), 1.6).act('wave', 3, () => c.hdgRel(-90)).walk(...Object.values(c.local(c.xN + 6, 45)), 1.6).call((w) => { w.leave = true; });
      }
    } else if (p.phase === 'tugAway' || p.phase === 'done') {
      if (!p.barOn) p.bar.visible = false;
    }
    if (p.phase === 'connect' || p.phase === 'brakes') {
      // wing walker stays at right wingtip
    }
  }
  vehLeaveTug(c, p) {
    const tug = p.tug;
    tug.done = true;
    tug.backUp(6, 1.2);
    tug.onDone = () => {
      const pose = c.pose(); const side = -1;
      const a = a2w(pose, c.xN + 25, side * 15), b = a2w(pose, c.xN + 35, side * 60);
      tug.driveTo([a, b], null, { vmax: 5 });
      tug.onDone = () => { tug.dispose(); c.veh = c.veh.filter((x) => x !== tug); this.group.remove(p.bar); if (c.push && c.push.phase === 'done') this.finishPush(c); };
    };
  }
  finishPush(c) {
    // client stays only while crew still walking
    c.pushFinished = true;
  }

  countMeshes(o) {
    if (o.userData._nm == null) { let n = 0; o.traverse((c) => { if (c.isMesh) n++; }); o.userData._nm = n; }
    return o.userData._nm;
  }
  // ---------------- per-frame
  update(dt) {
    this.t += dt;
    const cam = this.G.camera.position;
    this._bridgeCheckT = (this._bridgeCheckT || 0) - dt;
    if (this._bridgeCheckT <= 0) {
      this._bridgeCheckT = 0.65;
      this.ensureBridges(cam);
    }
    runTimers(this, dt);
    // distance cull ground equipment (vehicles, crew, props, bridges) by moving far objects to a hidden layer;
    // this leaves the gameplay-driven .visible flags untouched
    if ((this._cullN = (this._cullN || 0) + 1) % 15 === 0) {
      const Q = this.G.quality, R = Q ? Q.groundDist : 4000, near = Q ? Q.groundNear : 150;
      let baked = 0;
      for (const ch of this.group.children) {
        const p = ch.position, d = Math.hypot(p.x - cam.x, p.z - cam.z, Math.max(0, cam.y - p.y) * 1.5);
        let st = d > R ? 2 : d > near && this.countMeshes(ch) > 6 ? 1 : 0; // 0 full, 1 baked, 2 hidden
        const u = ch.userData;
        if (st === 1 && (!u.snap || this.t - u.snapT > 6) && baked < 3) {
          if (u.snap) { ch.remove(u.snap); u.snap.geometry.dispose(); }
          u.snap = bakeSnapshot(ch); u.snapT = this.t; baked++;
          if (u.snap) { ch.add(u.snap); u._st = -1; }
        }
        if (st === 1 && !u.snap) st = 0;
        if (u._st !== st) {
          u._st = st;
          ch.traverse((o) => { if (o === u.snap) return; o.layers.set(st === 0 ? 0 : 1); });
          if (u.snap) u.snap.layers.set(st === 1 ? 0 : 1);
        }
      }
    }
    for (const [k, b] of this.bridges) if (b instanceof Bridge) b.update(dt);
    for (const c of [...this.clients.values()]) {
      if (!c.vis.root.parent && !c.isPlayer) { this.removeClient(c.id); continue; }
      for (const v of [...c.veh]) {
        if (v.t0 != null) { v.t0 -= dt; if (v.t0 <= 0) { v.t0 = null; const f = v.waitThen; v.waitThen = null; f && f(); } }
        const was = v.done; v.update(dt);
        if (!was && v.done && v.onDone) { const f = v.onDone; v.onDone = null; f(); }
      }
      for (const w of [...c.crew]) { w.update(dt); if (w.leave && w.idle) { w.dispose(); c.crew = c.crew.filter((x) => x !== w); } }
      this.updCatering(c, dt); this.updFuel(c, dt); this.updBags(c, dt); this.updPush(c, dt);
      this.updPassengers(c, dt); this.updDeice(c, dt);
      if (!c.towing && !(c.push && c.push.phase === 'push')) this.placeProps(c);
      // stairs follow aircraft door height (auto)
      if (c.svc.stairs) for (const u of c.svc.stairs.units) { if (u.v.done && u.v.onDone == null && !u.opened) { u.opened = true; c.vis.door(u.door, true); } }
      // remove finished departure clients
      if (c.pushFinished && c.crew.length === 0 && c.veh.length === 0) this.clients.delete(c.id);
    }
    this._gateChk = (this._gateChk || 0) - dt;
    if (this._gateChk <= 0) { this._gateChk = 1; this.checkPlayerGate(this.G.player); }
    if (this.panelOpen) this.renderPanel();
  }

  // ---------------- player panel
  playerClient() { return this.clients.get('PLR'); }
  togglePanel() { this.panelOpen = !this.panelOpen; this.menu = 'main'; $('groundPanel').classList.toggle('hidden', !this.panelOpen); this._lastHtml = ''; if (this.panelOpen) this.renderPanel(); }
  closePanel() { this.panelOpen = false; $('groundPanel').classList.add('hidden'); }
  // Passenger and de-icing services use a small state machine so they remain deterministic
  // under pause / simulation-rate changes and all actors are disposed with their gate client.
  svcPassengers(c, on = true) {
    if (!c || c.t.cat === 'cargo' || c.t.cat === 'ga' || !c.gate || c.pushFinished) return;
    if (!on) {
      const state = c.svc.passengers;
      if (!state) return;
      state.cancelled = true;
      for (const w of state.walkers) { w.clear(); w.leave = true; }
      if (state.bus) this.vehLeave(c, state.bus, 5);
      delete c.svc.passengers;
      return;
    }
    if (c.svc.passengers) return;
    const door = c.doors.find((d) => c.vis.info.doors[d]?.kind === 'pax') || (c.doors.includes('L1') ? 'L1' : null);
    if (!door) { if (c.isPlayer) this.G.say('Ground: This aircraft has no passenger boarding door configured.', 'warn'); return; }
    if (!c.svc.bridge && !c.svc.stairs) this.svcBridge(c, true);
    const dl = c.vis.doorLocal(door);
    if (!dl) return;
    const side = dl.side || -1;
    const dx = c.doorX(door), dz = c.doorZ(door);
    const m = makePassengerBus();
    const bus = this.spawnVeh(c, m, side < 0 ? -1 : 1);
    const parking = c.local(dx + 3.0, dz + side * 7.4);
    const approach = this.approach(c, side < 0 ? -1 : 1, dx, dz);
    bus.driveTo([...approach, c.local(dx + 5.5, dz + side * 12), parking], c.hdgRel(side < 0 ? 90 : 270), { vmax: 5, align: 12 });
    const seats = Math.max(6, Math.min(14, Math.round((c.t.seats || (c.t.cat === 'wide' || c.t.cat === 'jumbo' ? 260 : 120)) / 24)));
    c.svc.passengers = { phase: 'bus-arriving', bus, door, dl, side, seats, spawned: 0, boarded: 0, timer: 0, walkers: [], total: seats, target: c.sillH(door) };
    if (c.isPlayer) this.G.say('Ground: Passenger shuttle dispatched. Boarding will start when the bus is on stand.', 'ai', 'Ground');
  }
  updPassengers(c, dt) {
    const p = c.svc.passengers;
    if (!p || p.cancelled) return;
    const bridge = this.bridgeFor(c, 0);
    const bridgeReady = !bridge || (bridge.client === c && bridge.state === 'docked');
    const stairsReady = !c.svc.stairs || c.svc.stairs.units.every((u) => u.v.done);
    if (p.phase === 'bus-arriving' && p.bus.done && bridgeReady && stairsReady) {
      c.vis.door(p.door, true);
      p.phase = 'boarding'; p.timer = 0;
      if (c.isPlayer) this.G.say('Ground: Shuttle on stand. Passengers are walking to the aircraft entrance.', 'ai', 'Ground');
    }
    if (p.phase !== 'boarding') return;
    p.timer -= dt;
    if (p.spawned < p.total && p.timer <= 0) {
      p.timer = 0.85;
      const i = p.spawned++;
      const lateral = headingVec(p.bus.hdg + 90);
      const start = { x: p.bus.x + lateral.x * 1.8 + Math.sin(i * 1.7) * 0.55, z: p.bus.z + lateral.z * 1.8 + Math.cos(i * 1.7) * 0.55 };
      const w = new Crew(this, 'passenger', c.gy, (i * 7 + 3) % 97);
      w.place(start.x, start.z, c.hdgRel(p.side < 0 ? 90 : 270));
      c.crew.push(w); p.walkers.push(w);
      const ext = c.local(c.doorX(p.door), c.doorZ(p.door) + p.side * 1.6);
      const sill = Math.max(1.5, p.target);
      const sillMid = c.local(c.doorX(p.door), c.doorZ(p.door) + p.side * 0.65);
      const door = c.local(c.doorX(p.door), c.doorZ(p.door) - p.side * 0.1);
      const inside = c.local(c.doorX(p.door) - 0.85, c.doorZ(p.door));
      w.walk(start.x + lateral.x * 0.3, start.z + lateral.z * 0.3, 1.05)
        .act('talk', 0.25)
        .walk(ext.x, ext.z, 1.1)
        .walk3D(sillMid.x, c.gy + sill * 0.45, sillMid.z, 0.95)
        .walk3D(door.x, c.gy + sill * 0.9, door.z, 0.85)
        .walk3D(inside.x, c.gy + sill, inside.z, 0.75)
        .call(() => { p.boarded++; w.leave = true; });
    }
    if (p.spawned >= p.total && p.boarded >= p.total) {
      p.phase = 'complete';
      this.vehLeave(c, p.bus, 7);
      if (c.isPlayer) this.G.say('Cabin: Boarding complete. ' + p.boarded + ' passengers have boarded via the ground shuttle.', 'ai', 'Ground');
      delete c.svc.passengers;
    }
  }
  svcDeice(c, on = true) {
    if (!c || !c.gate || c.t.cat === 'ga' || c.t.cat === 'cargo' || c.pushFinished) return;
    if (!on) {
      const p = c.svc.deice; if (!p) return;
      p.cancelled = true;
      if (p.fx) { this.group.remove(p.fx); p.fx.geometry.dispose(); p.fx.material.dispose(); }
      this.vehLeave(c, p.v, 5); delete c.svc.deice;
      return;
    }
    if (c.svc.deice) return;
    if (c.P?.fm.eng.some((e) => e.running)) {
      if (c.isPlayer) this.G.say('Ground: De-icing is unavailable while an engine is running. Shut down first.', 'warn');
      return;
    }
    const m = makeDeiceTruck();
    const v = this.spawnVeh(c, m, 1);
    const lx = c.xMG - c.t.L * 0.3, lz = c.span * 0.28;
    const target = c.local(lx, lz + 4);
    v.driveTo([...this.approach(c, 1, lx, lz), target], c.hdgRel(270), { vmax: 3.2, align: 10 });
    const n = 72, positions = new Float32Array(n * 3);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const material = new THREE.PointsMaterial({ color: 0xc9f1ff, size: 0.22, transparent: true, opacity: 0.62, depthWrite: false, sizeAttenuation: true });
    const fx = new THREE.Points(geometry, material); fx.frustumCulled = false; fx.visible = false; this.group.add(fx);
    c.svc.deice = { v, m, fx, phase: 'approaching', elapsed: 0, duration: 28, source: new THREE.Vector3(), target: new THREE.Vector3(target.x, c.gy + Math.max(2.3, c.t.D * 0.55), target.z), n, positions };
    if (c.isPlayer) this.G.say('Ground: De-icing truck requested. Keep engines shut down and brakes set during treatment.', 'ai', 'Ground');
  }
  updDeice(c, dt) {
    const p = c.svc.deice; if (!p || p.cancelled) return;
    if (p.phase === 'approaching' && p.v.done) {
      p.phase = 'spraying'; p.elapsed = 0; p.fx.visible = true;
      p.m.boom.rotation.z = -0.75; p.m.boomUpper.rotation.z = 0.55;
      p.v.g.updateMatrixWorld(true);
      p.source.copy(p.v.g.localToWorld(p.m.sprayOrigin.clone()));
      if (c.P?.sys) c.P.sys.iceProtectionRemaining = 0;
      if (c.isPlayer) this.G.say('Ground: De-icing fluid application started. Visible spray is covering the wing and forward airframe.', 'ai', 'Ground');
    }
    if (p.phase !== 'spraying') return;
    p.elapsed += dt;
    const attr = p.fx.geometry.attributes.position;
    const duration = p.duration;
    for (let i = 0; i < p.n; i++) {
      const phase = (p.elapsed * 0.48 + i / p.n) % 1;
      const spread = (i % 9) * 0.16;
      attr.setXYZ(i,
        p.source.x + (p.target.x - p.source.x) * phase + Math.sin(i * 12.7 + p.elapsed * 4) * spread,
        p.source.y + (p.target.y - p.source.y) * phase + Math.cos(i * 4.3 + p.elapsed * 3) * spread,
        p.source.z + (p.target.z - p.source.z) * phase + Math.sin(i * 3.9 + p.elapsed * 5) * spread);
    }
    attr.needsUpdate = true;
    p.fx.material.opacity = 0.45 + Math.sin(p.elapsed * 2.2) * 0.12;
    p.m.boom.rotation.z = -0.75 + Math.sin(p.elapsed * 0.65) * 0.035;
    if (p.elapsed >= duration) {
      p.phase = 'complete';
      if (c.P?.sys) { c.P.sys.iceProtectionRemaining = 1800; c.P.sys.deicedAt = this.t; }
      this.group.remove(p.fx); p.fx.geometry.dispose(); p.fx.material.dispose();
      this.vehLeave(c, p.v, 6);
      if (c.isPlayer) this.G.say('Ground: De-icing complete. Fluid coverage inspection finished; anti-ice systems remain the pilot’s responsibility.', 'ai', 'Ground');
      delete c.svc.deice;
    }
  }

  options() {
    const c = this.playerClient();
    const P = this.G.player;
    if (!c || !P) return [{ label: P && P.fm.onGround && P.fm.out.gs < 1 ? 'Not at a gate - ground services unavailable' : 'Ground services available only at the gate', fn: null }];
    if (c.push && c.push.phase !== 'done') return [{ label: `Pushback in progress (${c.push.phase})`, fn: null }];
    if (c.pushFinished) return [{ label: 'Pushback complete - contact ground for taxi', fn: null }];
    if (this.menu === 'services') return [
      { label: `Passenger shuttle ${c.svc.passengers ? 'boarding' : 'request boarding'}`, fn: () => this.svcPassengers(c, !c.svc.passengers) },
      { label: `De-icing truck ${c.svc.deice ? c.svc.deice.phase : 'request treatment'}`, fn: () => this.svcDeice(c, !c.svc.deice) },
      { label: 'Back to ground services', fn: () => { this.menu = 'main'; } },
    ];
    if (this.menu === 'push') return [
      { label: 'Push back - tail LEFT (nose ends pointing right)', fn: () => this.startPush(c, 'left') },
      { label: 'Push back - tail RIGHT (nose ends pointing left)', fn: () => this.startPush(c, 'right') },
      { label: 'Push back - straight back', fn: () => this.startPush(c, 'straight') },
      { label: 'Back', fn: () => { this.menu = 'main'; } },
    ];
    const s = c.svc;
    const st = (on) => (on ? '<em>(on)</em>' : '');
    const bridge = this.bridgeFor(c, 0);
    return [
      { label: bridge ? `Jetbridge ${s.bridge ? 'retract' : 'dock'} ${st(s.bridge)}` : `Passenger stairs ${s.stairs ? 'remove' : 'request'} ${st(s.stairs)}`, fn: () => (bridge ? this.svcBridge(c, !s.bridge) : this.svcStairs(c, !s.stairs)) },
      { label: `Ground power unit ${s.gpu ? 'disconnect' : 'connect'} ${st(s.gpu)}`, fn: () => this.svcGPU(c, !s.gpu) },
      { label: `Catering ${s.catering ? 'cancel' : 'request'} ${st(s.catering)}`, fn: () => this.svcCatering(c, !s.catering) },
      { label: `Fuel truck ${s.fuel ? 'stop' : 'request'} ${st(s.fuel)}`, fn: () => this.svcFuel(c, !s.fuel) },
      { label: `Baggage / cargo loading ${s.bags ? 'stop' : 'request'} ${st(s.bags)}`, fn: () => this.svcBaggage(c, !s.bags) },
      { label: `Walkaround inspection ${st(s.walk)}`, fn: () => this.svcWalkaround(c) },
      { label: 'Full turnaround (all services)', fn: () => this.fullTurnaround(c) },
      { label: 'Passengers / de-icing services...', fn: () => { this.menu = 'services'; } },
      { label: 'Request pushback...', fn: () => { this.menu = 'push'; } },
      { label: 'Toggle passenger / cargo doors (K)', fn: () => this.toggleDoors(P) },
    ];
  }
  renderPanel() {
    const opts = this.options();
    const html = opts.map((o, i) => `<button data-i="${i}" ${o.fn ? '' : 'disabled'}><span>${(i + 1) % 10}</span>${o.label}</button>`).join('');
    if (html === this._lastHtml) return;
    this._lastHtml = html;
    const el = $('groundOpts'); el.innerHTML = html;
    el.querySelectorAll('button').forEach((b) => { b.onclick = () => this.choose(+b.dataset.i + 1); });
  }
  choose(n) {
    const opts = this.options(); const o = opts[(n + 9) % 10];
    if (o && o.fn) { o.fn(); this._lastHtml = ''; this.renderPanel(); }
  }
  toggleDoors(P) {
    if (!P) return;
    const names = P.vis.doorNames().filter((n) => P.vis.info.doors[n].kind === 'pax' || n === 'L1');
    const anyOpen = names.some((n) => P.vis.state.doors[n]);
    for (const n of names) P.vis.door(n, !anyOpen);
    this.G.say(`Cabin: ${anyOpen ? 'Doors closing' : 'Doors opening'}.`, 'pilot');
  }
  // player tow hook: towStep only marks tow ownership; pose set in updPush via setPose
  towStep(P, dt) { void P; void dt; }
  textState(P) {
    const c = this.clients.get('PLR');
    const out = { clients: this.clients.size, bridges: [...this.bridges.values()].filter((b) => b instanceof Bridge).length };
    if (c) out.player = { svc: Object.keys(c.svc), push: c.push ? c.push.phase : null, veh: c.veh.length, crew: c.crew.length, passengers: c.svc.passengers ? { phase: c.svc.passengers.phase, boarded: c.svc.passengers.boarded, total: c.svc.passengers.total } : null, deice: c.svc.deice ? { phase: c.svc.deice.phase, elapsed: Math.round(c.svc.deice.elapsed || 0) } : null };
    void P;
    return out;
  }
}

function approachV(v, t, r) { return v + clamp(t - v, -r, r); }
// simulation-time timers (respect pause / sim rate)
function setTimeoutSim(ops, sec, fn) { (ops._timers ||= []).push({ t: sec, fn }); }
function runTimers(ops, dt) { if (!ops._timers) return; for (const tm of ops._timers) tm.t -= dt; const due = ops._timers.filter((tm) => tm.t <= 0); ops._timers = ops._timers.filter((tm) => tm.t > 0); for (const tm of due) tm.fn(); }
void surfaceAt; void V3;
