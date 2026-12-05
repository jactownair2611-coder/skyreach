// AI traffic: every AI aircraft uses the same AircraftVisual models as the player and runs a full
// gate-to-gate lifecycle: parked (turnaround with ground services) -> clearance -> pushback -> taxi ->
// hold short -> line up -> takeoff -> climb -> cruise -> descent -> ILS approach -> landing -> rollout ->
// runway exit -> taxi in -> gate (and again). Motion is kinematic but follows real procedures, uses
// runway occupancy locks and taxi spacing, and always points the nose along the direction of travel.
import * as THREE from 'three';
import { AircraftVisual } from '../aircraft/model.js';
import { TYPES, AIRLINES } from '../aircraft/types.js';
import { AIRPORTS, surfaceAt } from '../world/geography.js';
import { taxiPath, holdNodeForEnd } from '../world/airportLayout.js';
import { bestRunwayEnd } from '../sim/nav.js';
import { DEG, KT, FT, NM, clamp, lerp, wrap360, angDiff, headingVec, vecHeading, headingToRotY, rng } from '../core/math.js';

const R = rng(7771);
const pick = (a) => a[Math.floor(R() * a.length)];
const CARGO_TYPES = ['B77F', 'B748F', 'B763F'];
const PAX_BY_SIZE = {
  hub: ['A20N', 'A21N', 'A333', 'A359', 'B738', 'B38M', 'B77W', 'B789', 'E175', 'E290', 'CRJ9', 'BCS3', 'DH8D'],
  regional: ['A20N', 'B738', 'B38M', 'E175', 'E290', 'CRJ9', 'BCS3', 'DH8D', 'A21N'],
  small: ['E175', 'CRJ9', 'DH8D', 'E290'],
};
const PAX_AIRLINES = AIRLINES.filter((a) => !a.cargo);
const CARGO_AIRLINES = AIRLINES.filter((a) => a.cargo);
const isHeavy = (t) => t.cat === 'wide' || t.cat === 'jumbo';
const isCargoType = (id) => CARGO_TYPES.includes(id);

function apDist(a, b) { return Math.hypot(a.x - b.x, a.z - b.z); }
function fitsGate(g, ap, typeId) {
  const t = TYPES[typeId];
  if (isCargoType(typeId)) return g.cargo;
  if (g.cargo) return false;
  if (isHeavy(t) && ap.size !== 'hub') return false;
  return true;
}
function typesFor(ap, cargo) {
  if (cargo) return ap.size === 'hub' ? CARGO_TYPES : ['B763F'];
  return PAX_BY_SIZE[ap.size] || PAX_BY_SIZE.small;
}
function gateOriginFor(g, vis) { const f = headingVec(g.hdg); return { x: g.nose.x - f.x * (vis.info.xN + 1.2), z: g.nose.z - f.z * (vis.info.xN + 1.2) }; }
function groundY(x, z) { return surfaceAt(x, z).h; }

let SEQ = 0;
class AIFlight {
  constructor(tr, { typeId, airline, ap, dest }) {
    this.tr = tr; this.G = tr.G;
    this.id = 'AI' + (++SEQ);
    this.typeId = typeId; this.t = TYPES[typeId];
    this.al = airline; this.airline = airline.id;
    this.callsign = `${airline.call} ${100 + Math.floor(R() * 899)}`;
    this.ap = ap; this.dest = dest;
    this.vis = new AircraftVisual(typeId, airline.id, { lodDist: 900 });
    this.vis.setShadows(true);
    tr.G.scene.add(this.vis.root);
    this.gearH = this.vis.gearH;
    this.x = 0; this.y = 0; this.z = 0; this.hdg = 0; this.pitch = 0; this.roll = 0;
    this.v = 0; this.vs = 0; this.onGround = true; this.gear = 1; this.flaps = 0; this.n1 = 20; this.n1T = 0;
    this.state = 'init'; this.timer = 0; this.path = null; this.pi = 0;
    this.lights = { nav: true, beacon: false, strobe: false, landing: false, taxi: false, turnoff: false, logo: true, wing: false };
    this.gate = null; this.client = null; this.lock = null; this.steer = 0;
    this.engOn = false;
  }
  get vref() { return this.t.vref * KT; }
  get vr() { return (this.t.vr || this.t.vref + 5) * KT; }
  pose() { return { x: this.x, z: this.z, hdg: this.hdg }; }
  setPose(x, z, hdg, v) { this.x = x; this.z = z; this.hdg = wrap360(hdg); this.v = v; this.onGround = true; this.y = groundY(x, z) + this.gearH - 0.18; }
  dispose() {
    if (this.client) this.G.ground?.aiRemove(this.id);
    if (this.gate && this.gate.occupied === this.id) this.gate.occupied = null;
    this.tr.unlock(this);
    this.vis.dispose();
  }
  // ---- placement
  parkAt(ap, g, { turnaround = false } = {}) {
    this.ap = ap; this.gate = g; g.occupied = this.id;
    const o = gateOriginFor(g, this.vis);
    this.setPose(o.x, o.z, g.hdg, 0);
    this.state = 'parked'; this.engOn = false; this.n1 = 0; this.n1T = 0;
    Object.assign(this.lights, { beacon: false, strobe: false, landing: false, taxi: false, turnoff: false, wing: false });
    this.flaps = 0; this.gear = 1;
    this.registerGround(turnaround);
  }
  registerGround(fullTurn) {
    const G = this.G; if (!G.ground || this.client) return;
    const P = G.player; if (!P) return;
    if (apDist(this.ap, P.fm.pos) > 9000) return; // services only simulated near the player
    const self = this;
    this.client = G.ground.aiArrive({
      id: this.id, vis: this.vis, t: this.t, ap: this.ap, gate: this.gate, isPlayer: false, callsign: this.callsign, airline: this.airline,
      pose: () => self.pose(), setPose: (x, z, h, v) => self.setPose(x, z, h, v), instant: !fullTurn, fullTurn,
    });
  }
  say(event, extra) { this.G.atc?.aiEvent?.(this, event, extra || {}); }
}

export class Traffic {
  constructor(G) {
    this.G = G; this.flights = []; this.level = 2; this.locks = new Map(); this.populated = new Set(); this._spawnT = 0;
  }
  reset(level, P) {
    for (const f of this.flights) f.dispose();
    this.flights = []; this.locks.clear(); this.populated.clear();
    this.level = level ?? 2;
    if (!this.level || !P) return;
    this.populate(P.dep, true);
    // arrivals into the departure airport and the destination, plus enroute traffic for the sky
    const nArr = this.level;
    for (let i = 0; i < nArr; i++) this.spawnInbound(P.dep, 22000 + i * 14000 + R() * 6000);
    if (P.dest && P.dest !== P.dep) for (let i = 0; i < Math.max(1, nArr - 1); i++) this.spawnInbound(P.dest, 30000 + i * 15000);
    for (let i = 0; i < this.level * 2; i++) this.spawnEnroute();
  }
  maxFlights() { return [0, 14, 24, 36][this.level] || 24; }
  // ---- spawning
  newFlight(ap, dest, cargo = R() < 0.18) {
    const types = typesFor(ap, cargo).filter((id) => TYPES[id]);
    const typeId = pick(types);
    const airline = isCargoType(typeId) ? pick(CARGO_AIRLINES.length ? CARGO_AIRLINES : AIRLINES) : pick(PAX_AIRLINES);
    if (!dest) dest = this.pickDest(ap, typeId);
    const f = new AIFlight(this, { typeId, airline, ap, dest });
    this.flights.push(f);
    return f;
  }
  pickDest(ap, typeId) {
    const t = TYPES[typeId];
    const ok = AIRPORTS.filter((a) => a !== ap && apDist(a, ap) > 25000 && (!isHeavy(t) || a.size === 'hub') && (a.size !== 'small' || t.cat === 'regional' || t.cat === 'turboprop') && (!isCargoType(typeId) || a.gates.some((g) => g.cargo)));
    return ok.length ? pick(ok) : AIRPORTS.find((a) => a !== ap);
  }
  freeGates(ap, typeId) { return ap.gates.filter((g) => !g.occupied && fitsGate(g, ap, typeId)); }
  populate(ap, initial = false) {
    if (this.populated.has(ap.id)) return;
    this.populated.add(ap.id);
    const frac = [0, 0.35, 0.55, 0.75][this.level] || 0.5;
    const gates = ap.gates.filter((g) => !g.occupied);
    let n = 0;
    for (const g of gates) {
      if (R() > frac || this.flights.length >= this.maxFlights()) continue;
      const cargo = g.cargo;
      const types = typesFor(ap, cargo).filter((id) => TYPES[id] && fitsGate(g, ap, id));
      if (!types.length) continue;
      const typeId = pick(types);
      const airline = cargo ? pick(CARGO_AIRLINES) : pick(PAX_AIRLINES);
      const f = new AIFlight(this, { typeId, airline, ap, dest: this.pickDest(ap, typeId) });
      this.flights.push(f);
      // staggered departures: the first couple leave soon so the airport comes alive immediately
      const busy = R() < 0.45;
      f.parkAt(ap, g, { turnaround: busy });
      f.timer = initial && n < 2 ? 70 + n * 110 + R() * 40 : 180 + R() * 1500;
      n++;
    }
  }
  spawnInbound(ap, dist) {
    if (this.flights.length >= this.maxFlights()) return null;
    const from = AIRPORTS.filter((a) => a !== ap && apDist(a, ap) > 30000);
    const origin = from.length ? pick(from) : AIRPORTS[0];
    const f = this.newFlight(origin, ap, ap.gates.some((g) => g.cargo) && R() < 0.2);
    if (isHeavy(f.t) && ap.size !== 'hub') { this.remove(f); return null; }
    const brg = vecHeading(origin.x - ap.x, origin.z - ap.z);
    const d = headingVec(brg);
    f.x = ap.x + d.x * dist; f.z = ap.z + d.z * dist;
    f.y = ap.elev + clamp(dist * 0.055, 900, 7500);
    f.hdg = wrap360(brg + 180); f.v = 250 * KT; f.onGround = false; f.gear = 0; f.engOn = true; f.n1 = 50;
    f.state = 'descent'; f.ap = ap; this.setLights(f, 'air');
    return f;
  }
  spawnEnroute() {
    if (this.flights.length >= this.maxFlights()) return;
    const a = pick(AIRPORTS); const f = this.newFlight(a, null);
    const b = f.dest; const s = 0.25 + R() * 0.5;
    f.x = lerp(a.x, b.x, s); f.z = lerp(a.z, b.z, s);
    f.y = (18000 + Math.floor(R() * 12) * 1000) * FT; f.cruiseAlt = f.y;
    f.hdg = vecHeading(b.x - a.x, b.z - a.z); f.v = 300 * KT; f.onGround = false; f.gear = 0; f.engOn = true; f.n1 = 82;
    f.ap = b; f.state = 'cruise'; this.setLights(f, 'air');
  }
  remove(f) { f.dispose(); this.flights = this.flights.filter((x) => x !== f); }

  // ---- runway occupancy
  rwKey(ap, rw) { return ap.id + ':' + rw.id; }
  lockRunway(f, ap, rw) { const k = this.rwKey(ap, rw); const cur = this.locks.get(k); if (cur && cur !== f.id) return false; if (this.playerOnRunway(ap, rw)) return false; this.locks.set(k, f.id); f.lock = k; return true; }
  unlock(f) { if (f.lock && this.locks.get(f.lock) === f.id) this.locks.delete(f.lock); f.lock = null; }
  runwayBusy(ap, rw, exceptId) { const cur = this.locks.get(this.rwKey(ap, rw)); return !!cur && cur !== exceptId; }
  playerOnRunway(ap, rw) {
    const P = this.G.player; if (!P) return false;
    const p = P.fm.pos; const e = rw.ends[0]; const u = { x: (e.far.x - e.thr.x) / rw.len, z: (e.far.z - e.thr.z) / rw.len };
    const dx = p.x - e.thr.x, dz = p.z - e.thr.z; const along = dx * u.x + dz * u.z, across = Math.abs(dx * -u.z + dz * u.x);
    const agl = p.y - ap.elev;
    if (along > -250 && along < rw.len + 250 && across < rw.width / 2 + 25 && agl < 60) return true; // on (or just above) the runway
    // on final within 6 km and aligned
    for (const end of rw.ends) {
      const eu = { x: (end.far.x - end.thr.x) / rw.len, z: (end.far.z - end.thr.z) / rw.len };
      const ddx = p.x - end.thr.x, ddz = p.z - end.thr.z; const al = -(ddx * eu.x + ddz * eu.z), ac = Math.abs(ddx * -eu.z + ddz * eu.x);
      if (al > 0 && al < 6500 && ac < 400 && agl < 700 && !P.fm.onGround) return true;
    }
    return false;
  }
  arrivalClose(ap, rw, km = 7) {
    for (const f of this.flights) if ((f.state === 'final' || f.state === 'flare') && f.ap === ap && f.rw === rw && f.distThr < km * 1000) return true;
    return false;
  }

  // ---- update
  update(dt) {
    if (!dt || !this.level) return;
    const G = this.G, P = G.player; if (!P) return;
    const cam = G.camera.position;
    // lazily populate airports the player approaches
    for (const ap of AIRPORTS) if (!this.populated.has(ap.id) && apDist(ap, P.fm.pos) < 28000) this.populate(ap);
    // occasionally spawn more traffic to keep the sky alive
    this._spawnT -= dt;
    if (this._spawnT <= 0) {
      this._spawnT = 90 + R() * 120;
      const near = AIRPORTS.filter((a) => apDist(a, P.fm.pos) < 40000);
      if (near.length && R() < 0.7) this.spawnInbound(pick(near), 40000 + R() * 15000); else this.spawnEnroute();
    }
    for (const f of this.flights.slice()) {
      try { this.step(f, dt); } catch (e) { console.error('AI', f.callsign, e); this.remove(f); continue; }
      if (f.dead) { this.remove(f); continue; }
      this.sync(f, dt, cam);
    }
  }
  setLights(f, phase) {
    const L = f.lights;
    L.nav = true; L.logo = this.G.night > 0.3 || phase !== 'air';
    if (phase === 'park') Object.assign(L, { beacon: false, strobe: false, landing: false, taxi: false, turnoff: false, wing: false });
    if (phase === 'push') Object.assign(L, { beacon: true, strobe: false, landing: false, taxi: false });
    if (phase === 'taxi') Object.assign(L, { beacon: true, strobe: false, landing: false, taxi: true, turnoff: true });
    if (phase === 'rwy') Object.assign(L, { beacon: true, strobe: true, landing: true, taxi: true, turnoff: true });
    if (phase === 'air') Object.assign(L, { beacon: true, strobe: true, landing: f.y < 10000 * FT + (f.ap ? f.ap.elev : 0), taxi: false, turnoff: false, wing: this.G.night > 0.5 });
  }
  sync(f, dt, cam) {
    const vis = f.vis, root = vis.root;
    const d = cam.distanceTo(root.position);
    const show = d < 32000;
    root.visible = show;
    root.position.set(f.x, f.y, f.z);
    root.rotation.set(f.roll * DEG, headingToRotY(f.hdg), f.pitch * DEG, 'YZX');
    if (!show) return;
    const st = vis.state;
    st.gear = lerp(st.gear, f.gear, 1 - Math.exp(-dt * 0.35));
    st.flaps = lerp(st.flaps, f.flaps, 1 - Math.exp(-dt * 0.4)); st.slats = Math.min(1, st.flaps * 1.6);
    f.n1 = lerp(f.n1, f.engOn ? Math.max(20, f.n1T) : 0, 1 - Math.exp(-dt * (f.engOn ? 0.35 : 0.15)));
    for (let i = 0; i < st.n1.length; i++) st.n1[i] = f.n1;
    st.steer = f.steer;
    st.speedbrake = f.spoilers || 0; st.groundSpoilers = (f.spoilers || 0) > 0.5;
    for (let i = 0; i < st.rev.length; i++) st.rev[i] = f.rev || 0;
    st.wheelRot[0] += (f.onGround ? f.v : 0) * dt / 0.6; st.wheelRot[1] += (f.onGround ? f.v : 0) * dt / 0.6;
    if (f.onGround) st.wheelRot[0] = st.wheelRot[0] % (Math.PI * 200);
    st.night = this.G.night || 0;
    for (const k of Object.keys(st.lights)) st.lights[k] = !!f.lights[k];
    vis.update(dt, cam, this.G.t);
  }

  // follow a ground path of points with pure pursuit; returns true when the end is reached
  follow(f, dt, vmax = 9) {
    const pts = f.path; if (!pts || f.pi >= pts.length) return true;
    // spacing: stop for any aircraft (AI or player) close ahead
    const blocked = this.blockedAhead(f);
    let tgt = pts[f.pi];
    let d = Math.hypot(tgt.x - f.x, tgt.z - f.z);
    while (d < (f.pi === pts.length - 1 ? 0.6 : 6) && f.pi < pts.length - 1) { f.pi++; tgt = pts[f.pi]; d = Math.hypot(tgt.x - f.x, tgt.z - f.z); }
    const last = f.pi === pts.length - 1;
    // hold-short rule: never enter a runway that's in use by someone else
    if (tgt.rwyEnter && this.runwayBusy(f.ap, tgt.rwyEnter, f.id) && Math.hypot(tgt.x - f.x, tgt.z - f.z) < 70) { f.v = Math.max(0, f.v - 2 * dt); f.waitRwy = true; return false; }
    if (tgt.rwyEnter && this.playerOnRunway(f.ap, tgt.rwyEnter) && d < 70) { f.v = Math.max(0, f.v - 2 * dt); return false; }
    f.waitRwy = false;
    // lookahead point
    const look = Math.max(8, f.v * 2.2);
    let la = tgt;
    if (d < look && !last) { const n = pts[f.pi + 1]; const k = (look - d) / Math.max(1, Math.hypot(n.x - tgt.x, n.z - tgt.z)); la = { x: lerp(tgt.x, n.x, clamp(k, 0, 1)), z: lerp(tgt.z, n.z, clamp(k, 0, 1)) }; }
    const want = vecHeading(la.x - f.x, la.z - f.z);
    const err = angDiff(f.hdg, want);
    // speed: slow for corners and at the end
    let corner = 0;
    if (!last) { const n = pts[f.pi + 1]; corner = Math.abs(angDiff(vecHeading(tgt.x - f.x, tgt.z - f.z), vecHeading(n.x - tgt.x, n.z - tgt.z))); }
    let vt = vmax;
    if (corner > 25 && d < 60) vt = Math.min(vt, 4.5);
    if (Math.abs(err) > 30) vt = Math.min(vt, 3);
    if (last) vt = Math.min(vt, Math.sqrt(Math.max(0, d - 0.3) * 1.2) + 0.05);
    if (tgt.slow) vt = Math.min(vt, tgt.slow);
    if (blocked) vt = 0;
    f.v += clamp(vt - f.v, -1.6 * dt, 0.7 * dt);
    if (f.v < 0) f.v = 0;
    const L = f.t.gear ? f.t.gear.wb : 15;
    const turnRate = clamp(err * 1.4, -1, 1) * Math.min(25, (f.v / Math.max(6, L)) * 57.3 * 0.7);
    f.hdg = wrap360(f.hdg + turnRate * dt);
    f.steer = clamp(err * 1.2, -60, 60);
    const h = headingVec(f.hdg);
    f.x += h.x * f.v * dt; f.z += h.z * f.v * dt;
    f.y = groundY(f.x, f.z) + f.gearH - 0.18; f.pitch = 0; f.roll = 0;
    if (last && d < 0.8 && f.v < 0.4) { f.v = 0; return true; }
    return false;
  }
  blockedAhead(f) {
    const h = headingVec(f.hdg);
    const check = (x, z, len) => {
      const dx = x - f.x, dz = z - f.z; const fwd = dx * h.x + dz * h.z; const lat = Math.abs(dx * -h.z + dz * h.x);
      return fwd > 0 && fwd < f.t.L / 2 + len / 2 + 35 && lat < 22;
    };
    for (const o of this.flights) if (o !== f && o.onGround && o.state !== 'parked' && o.state !== 'pushback' && check(o.x, o.z, o.t.L)) {
      // avoid deadlock: the aircraft with lower id yields only if the other one isn't also facing it
      const oh = headingVec(o.hdg); const facing = (oh.x * h.x + oh.z * h.z) < -0.5;
      if (!facing || f.id > o.id) return true;
    }
    const P = this.G.player;
    if (P && P.fm.onGround && check(P.fm.pos.x, P.fm.pos.z, P.t.L)) return true;
    return false;
  }
  // convert graph nodes to ground path points; marks points where a runway is entered
  nodesToPts(ap, nodes) {
    const pts = [];
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i]; const p = { x: n.x, z: n.z, id: n.id, kind: n.kind };
      if (n.kind === 'runway' && i > 0 && nodes[i - 1].kind !== 'runway') p.rwyEnter = ap.runways.find((r) => r.id === n.rwy);
      pts.push(p);
    }
    return pts;
  }
  nearestNode(ap, x, z, kinds, hdg) {
    let best = null, bd = Infinity;
    for (const n of ap.nodes) {
      if (kinds && !kinds.includes(n.kind)) continue;
      let d = Math.hypot(n.x - x, n.z - z);
      if (hdg != null) { const h = headingVec(hdg); if ((n.x - x) * h.x + (n.z - z) * h.z < -5) d += 400; }
      if (d < bd) { bd = d; best = n; }
    }
    return best;
  }
  wind(ap) { const s = this.G.weather.sample(ap.x, ap.z); return s.windDir; }

  // ---------------------------------------------------------------- state machine
  step(f, dt) {
    const G = this.G;
    switch (f.state) {
      case 'parked': {
        f.timer -= dt;
        if (f.client && f.timer > 60 && f.timer < 75 && !f._prep) { f._prep = true; G.ground.aiPrepare(f.id); }
        if (f.timer <= 0) {
          if (f.client && !G.ground.aiReady(f.id)) { f.timer = 10; break; }
          // far from the player: recycle instead of departing
          if (!f.client && apDist(f.ap, G.player.fm.pos) > 60000) { f.dead = true; break; }
          if (!f.dest || f.dest === f.ap) f.dest = this.pickDest(f.ap, f.typeId);
          f.state = 'clearance'; f.timer = 6 + R() * 6; f._prep = false;
          f.say('clearance');
        }
        break;
      }
      case 'clearance': {
        f.timer -= dt;
        if (f.timer <= 0) {
          if (f.client && !f._prepD) { f._prepD = true; G.ground.aiPrepare(f.id); f.timer = 30; break; }
          if (f.client && !G.ground.aiReady(f.id)) { f.timer = 5; break; }
          f._prepD = false;
          f.state = 'pushback'; f.say('push'); this.setLights(f, 'push');
          // tail toward the runway end in use
          const r = bestRunwayEnd(f.ap, this.wind(f.ap)); f.depRw = r;
          const hold = holdNodeForEnd(f.ap, r.rw, r.endIdx) || f.ap.nodes.find((n) => n.kind === 'hold');
          const g = f.gate; const toHold = g ? angDiff(g.hdg, vecHeading(hold.x - f.x, hold.z - f.z)) : 0;
          // after a "tail left" push the nose points gate.hdg+90; we want to face the hold afterwards
          f.pushDir = toHold > 0 ? 'left' : 'right';
          if (f.client) {
            G.ground.aiPush(f.id, f.pushDir, () => { f.pushDone = true; });
          } else {
            // unseen: simple kinematic push onto the lane
            const ln = g ? f.ap.nodes[g.laneNode] : this.nearestNode(f.ap, f.x, f.z, ['lane']);
            f.pushDone = true; f.setPose(ln.x, ln.z, wrap360((g ? g.hdg : f.hdg) + (f.pushDir === 'left' ? 90 : -90)), 0);
          }
          f.timer = 0;
        }
        break;
      }
      case 'pushback': {
        f.timer += dt;
        if (f.timer > 20) { f.engOn = true; f.n1T = 22; }
        if (f.pushDone) {
          f.engOn = true; f.n1T = 22;
          if (f.gate && f.gate.occupied === f.id) f.gate.occupied = null;
          if (f.client) { G.ground.aiRemove(f.id); f.client = null; }
          f.gate = null; f.pushDone = false;
          f.state = 'startup'; f.timer = 25 + R() * 20;
        }
        break;
      }
      case 'startup': {
        f.timer -= dt; f.n1T = 21;
        if (f.timer <= 0) {
          const r = f.depRw || bestRunwayEnd(f.ap, this.wind(f.ap)); f.depRw = r;
          const hold = holdNodeForEnd(f.ap, r.rw, r.endIdx);
          const start = this.nearestNode(f.ap, f.x, f.z, ['lane', 'twy'], f.hdg);
          const tp = hold && start ? taxiPath(f.ap, start.id, hold.id) : null;
          if (!tp) { f.dead = !f.client; f.state = 'parkedWait'; break; }
          f.path = [{ x: f.x + headingVec(f.hdg).x * 10, z: f.z + headingVec(f.hdg).z * 10 }, ...this.nodesToPts(f.ap, tp.path)];
          f.pi = 0; f.taxiRoute = tp.route.filter((n) => n && !/^G\d+$/.test(n));
          f.holdNode = hold; f.state = 'taxiOut'; f.flaps = 0.3; this.setLights(f, 'taxi');
          f.say('taxi', { route: tp.route, rw: r.end.name });
        }
        break;
      }
      case 'taxiOut': {
        f.n1T = f.v < 3 ? 30 : 24;
        if (this.follow(f, dt, 9.5)) { f.state = 'holdShort'; f.timer = 0; f.say('ready', { rw: f.depRw.end.name }); }
        break;
      }
      case 'holdShort': {
        f.timer += dt; f.n1T = 21;
        const r = f.depRw;
        if (f.timer > 8 && !this.arrivalClose(f.ap, r.rw, 6) && this.lockRunway(f, f.ap, r.rw)) {
          // line up: hold -> runway node -> point along the runway in the takeoff direction
          const rn = f.ap.nodes.find((n) => n.kind === 'runway' && n.rwy === r.rw.id && n.station === f.holdNode.station) || r.rw.nodes[0];
          const e = r.end; const u = { x: (e.far.x - e.thr.x) / r.rw.len, z: (e.far.z - e.thr.z) / r.rw.len };
          // join the centreline a little downstream so the turn is smooth, then align
          f.path = [{ x: rn.x + u.x * 25, z: rn.z + u.z * 25, slow: 4 }, { x: rn.x + u.x * 70, z: rn.z + u.z * 70, slow: 3 }];
          f.pi = 0; f.rwU = u; f.state = 'lineup'; this.setLights(f, 'rwy'); f.say('lineup', { rw: r.end.name });
        }
        break;
      }
      case 'lineup': {
        if (this.follow(f, dt, 5)) { f.state = 'takeoffRoll'; f.timer = 0; f.say('takeoff', { rw: f.depRw.end.name }); f.hdg = f.depRw.end.hdg; }
        break;
      }
      case 'takeoffRoll': {
        f.timer += dt; f.n1T = f.timer < 3 ? 50 : 95;
        if (f.timer < 3) break;
        const e = f.depRw.end; f.hdg = wrap360(f.hdg + clamp(angDiff(f.hdg, e.hdg), -1, 1) * dt);
        // stay on centreline
        const dx = f.x - e.thr.x, dz = f.z - e.thr.z; const cross = dx * -f.rwU.z + dz * f.rwU.x;
        f.hdg = wrap360(e.hdg - clamp(cross * 0.8, -3, 3));
        f.v += (2.1 - f.v * 0.004) * dt;
        const h = headingVec(f.hdg); f.x += h.x * f.v * dt; f.z += h.z * f.v * dt;
        f.y = groundY(f.x, f.z) + f.gearH - 0.18;
        if (f.v > f.vr) f.pitch = Math.min(8.5, f.pitch + 2.8 * dt);
        if (f.v > f.vr + 8 * KT && f.pitch > 7) { f.state = 'climb'; f.onGround = false; f.cruiseAlt = this.cruiseAltFor(f); f.timer = 0; f.vs = 2; }
        break;
      }
      case 'climb': case 'cruise': case 'descent': case 'arrive': case 'hold': case 'final': case 'flare':
        this.stepAir(f, dt); break;
      case 'rollout': {
        f.n1T = f.v > 30 * KT ? 70 : 22; f.rev = f.v > 60 * KT ? 1 : 0; f.spoilers = f.v > 20 * KT ? 1 : 0;
        f.pitch = Math.max(0, f.pitch - 2 * dt);
        f.v = Math.max(9, f.v - 2.4 * dt);
        const e = f.arrRw.end; const u = f.rwU;
        const dx = f.x - e.thr.x, dz = f.z - e.thr.z; const along = dx * u.x + dz * u.z; const cross = dx * -u.z + dz * u.x;
        f.hdg = wrap360(e.hdg - clamp(cross * 0.6, -3, 3));
        const h = headingVec(f.hdg); f.x += h.x * f.v * dt; f.z += h.z * f.v * dt; f.y = groundY(f.x, f.z) + f.gearH - 0.18;
        if (f.v < 16) {
          // choose the next exit ahead
          const rw = f.arrRw.rw;
          let exitN = null, bu = Infinity;
          for (const rn of rw.nodes) {
            const a = (rn.x - e.thr.x) * u.x + (rn.z - e.thr.z) * u.z;
            if (a > along + 60 && a - along < bu) { bu = a - along; exitN = rn; }
          }
          if (!exitN) exitN = rw.nodes.reduce((b, n) => (((n.x - e.thr.x) * u.x + (n.z - e.thr.z) * u.z) > ((b.x - e.thr.x) * u.x + (b.z - e.thr.z) * u.z) ? n : b));
          const hold = f.ap.nodes.find((n) => n.kind === 'hold' && n.rwy === rw.id && n.station === exitN.station && (rw !== f.ap.runways[0] || n.v >= 0)) || f.ap.nodes.find((n) => n.kind === 'hold' && n.rwy === rw.id && n.station === exitN.station);
          f.path = [{ x: exitN.x - u.x * 30, z: exitN.z - u.z * 30 }, { x: exitN.x, z: exitN.z, slow: 6 }, { x: hold.x, z: hold.z, slow: 6 }];
          f.pi = 0; f.state = 'exit'; f.rev = 0; f.exitHold = hold;
        }
        break;
      }
      case 'exit': {
        f.n1T = 22; f.spoilers = 0;
        if (this.follow(f, dt, 12)) {
          this.unlock(f); f.flaps = 0; this.setLights(f, 'taxi'); f.lights.strobe = false; f.lights.landing = false;
          f.say('vacated', { rw: f.arrRw.end.name });
          const g = this.chooseGate(f);
          if (!g) { f.dead = true; break; }
          f.gate = g; g.occupied = f.id;
          const lane = f.ap.nodes[g.laneNode];
          const tp = taxiPath(f.ap, f.exitHold.id, lane.id);
          if (!tp) { f.dead = true; break; }
          f.path = [...this.nodesToPts(f.ap, tp.path).slice(1, -1), ...this.gateEntry(f, g, tp.path.length > 1 ? tp.path[tp.path.length - 2] : f.exitHold)];
          f.pi = 0; f.state = 'taxiIn'; f.say('taxiIn', { route: tp.route, gate: g.id });
        }
        break;
      }
      case 'taxiIn': {
        f.n1T = f.v < 3 ? 28 : 22;
        if (f.pi >= f.path.length - 3) f.lights.taxi = false;
        if (this.follow(f, dt, 9)) {
          const g = f.gate; const o = gateOriginFor(g, f.vis); f.setPose(o.x, o.z, g.hdg, 0);
          f.state = 'parked'; f.engOn = false; f.n1T = 0; this.setLights(f, 'park'); f.lights.beacon = true; f._beaconOffT = 30;
          f.timer = 900 + R() * 1200; f.dest = this.pickDest(f.ap, f.typeId);
          f.registerGround(true);
          f.say('parked', { gate: g.id });
        }
        break;
      }
      case 'parkedWait': f.timer -= dt; if (f.timer < -120) f.dead = true; break;
      default: break;
    }
    if (f.state === 'parked' && f._beaconOffT != null) { f._beaconOffT -= dt; if (f._beaconOffT <= 0) { f.lights.beacon = false; f._beaconOffT = null; } }
  }
  chooseGate(f) {
    const free = this.freeGates(f.ap, f.typeId);
    if (!free.length) return null;
    // prefer jetbridge gates for passengers
    free.sort((a, b) => (b.jetbridge - a.jetbridge) || (Math.abs(a.u) - Math.abs(b.u)));
    return free[Math.floor(R() * Math.min(3, free.length))];
  }
  // path from the apron lane into a nose-in stand: smooth quarter-turn off the lane, then straight to the stop line.
  // `ref` is the taxi node we arrive from (decides which way along the lane we travel)
  gateEntry(f, g, ref) {
    const ap = f.ap; const lane = ap.nodes[g.laneNode];
    const o = gateOriginFor(g, f.vis); const fg = headingVec(g.hdg);
    const toO = (o.x - lane.x) * fg.x + (o.z - lane.z) * fg.z;
    const Rr = clamp(toO * 0.55, 12, 32);
    const H = headingVec(ap.H);
    const sgn = ref ? (((lane.x - ref.x) * H.x + (lane.z - ref.z) * H.z) >= 0 ? 1 : -1) : 1;
    const ld = { x: H.x * sgn, z: H.z * sgn };
    const A = { x: lane.x - ld.x * Rr, z: lane.z - ld.z * Rr };
    const s = [{ x: A.x - ld.x * 25, z: A.z - ld.z * 25, slow: 5 }, { x: A.x, z: A.z, slow: 4 }];
    const C = { x: A.x + fg.x * Rr, z: A.z + fg.z * Rr };
    for (let k = 1; k <= 6; k++) {
      const a = (k / 6) * Math.PI / 2;
      s.push({ x: C.x - fg.x * Rr * Math.cos(a) + ld.x * Rr * Math.sin(a), z: C.z - fg.z * Rr * Math.cos(a) + ld.z * Rr * Math.sin(a), slow: 3.5 });
    }
    s.push({ x: o.x - fg.x * 6, z: o.z - fg.z * 6, slow: 2 }, { x: o.x, z: o.z, slow: 1.2 });
    return s;
  }
  cruiseAltFor(f) {
    const d = apDist(f, f.dest);
    const ft = clamp(Math.round((d / 1000) * 90 / 1000) * 1000, 9000, f.t.cat === 'turboprop' ? 22000 : 34000);
    return ft * FT;
  }
  arrivalSetup(f) {
    const ap = f.ap;
    const r = bestRunwayEnd(ap, this.wind(ap));
    // parallel operations at hubs: arrivals use the second runway in the same direction when available
    let rw = r.rw, endIdx = r.endIdx;
    if (ap.runways.length > 1) { rw = ap.runways[1]; endIdx = rw.ends.reduce((bi, e, i) => (Math.abs(angDiff(e.hdg, r.end.hdg)) < Math.abs(angDiff(rw.ends[bi].hdg, r.end.hdg)) ? i : bi), 0); }
    const end = rw.ends[endIdx];
    f.arrRw = { rw, end, endIdx }; f.rw = rw;
    f.rwU = { x: (end.far.x - end.thr.x) / rw.len, z: (end.far.z - end.thr.z) / rw.len };
    f.iaf = { x: end.thr.x - f.rwU.x * 17000, z: end.thr.z - f.rwU.z * 17000, y: ap.elev + 17000 * Math.tan(3 * DEG) + 30 };
  }
  stepAir(f, dt) {
    const ap = f.ap; const dest = f.state === 'climb' || f.state === 'cruise' ? f.dest : ap;
    f.onGround = false;
    let tgtHdg = f.hdg, tgtAlt = f.y, tgtSpd = f.v, vsMax = 10;
    if (f.state === 'climb' || f.state === 'cruise') {
      if (!f.iaf || f.ap !== f.dest) { f.ap = f.dest; this.arrivalSetup(f); }
      tgtHdg = vecHeading(f.iaf.x - f.x, f.iaf.z - f.z);
      if (f.timer < 40 && f.depRw && f.state === 'climb') tgtHdg = f.depRw.end.hdg; // runway heading until ~1500 ft
      f.timer += dt;
      tgtAlt = f.cruiseAlt || 20000 * FT;
      const agl = f.y - (f.depRw ? f.ap.elev : 0);
      tgtSpd = (f.y < 10000 * FT ? 250 : 300) * KT; if (f.t.cat === 'turboprop') tgtSpd = Math.min(tgtSpd, 240 * KT);
      if (f.timer < 30) tgtSpd = Math.min(tgtSpd, f.vr + 30 * KT);
      vsMax = f.y < 10000 * FT ? 11 : 8;
      if (f.timer > 4) f.gear = 0;
      if (f.timer > 35) f.flaps = 0;
      if (f.timer > 45 && f.lock) { this.unlock(f); f.say('departure'); }
      void agl;
      if (f.state === 'climb' && Math.abs(f.y - tgtAlt) < 30) f.state = 'cruise';
      // top of descent: 3 degree path to the IAF
      const dI = Math.hypot(f.iaf.x - f.x, f.iaf.z - f.z);
      if ((f.y - f.iaf.y) > dI * 0.05 - 800 && f.timer > 60) { f.state = 'descent'; f.say('descent'); }
      this.setLights(f, 'air');
    } else if (f.state === 'descent' || f.state === 'arrive') {
      if (!f.iaf) this.arrivalSetup(f);
      const dI = Math.hypot(f.iaf.x - f.x, f.iaf.z - f.z);
      tgtHdg = vecHeading(f.iaf.x - f.x, f.iaf.z - f.z);
      tgtAlt = Math.max(f.iaf.y, f.iaf.y + dI * 0.055);
      tgtAlt = Math.min(tgtAlt, f.y);
      tgtSpd = (f.y < 10000 * FT ? (dI < 15000 ? 200 : 250) : 280) * KT;
      vsMax = 12;
      if (f.state === 'descent' && dI < 45000) { f.state = 'arrive'; f.say('approach'); }
      if (dI < 9000) f.flaps = 0.2;
      // intercept the localizer: within 2.5 km of the IAF or already on the extended centreline
      const dx = f.x - f.arrRw.end.thr.x, dz = f.z - f.arrRw.end.thr.z; const along = -(dx * f.rwU.x + dz * f.rwU.z); const cross = dx * -f.rwU.z + dz * f.rwU.x;
      if (dI < 2500 || (along > 6000 && along < 20000 && Math.abs(cross) < 1500 && Math.abs(angDiff(f.hdg, f.arrRw.end.hdg)) < 60)) {
        if (this.arrivalClose(ap, f.rw, 9)) { f.state = 'hold'; f.holdT = 150; f.say('hold'); }
        else { f.state = 'final'; f.say('final', { rw: f.arrRw.end.name }); }
      }
      this.setLights(f, 'air');
    } else if (f.state === 'hold') {
      f.holdT -= dt; tgtHdg = wrap360(f.hdg + 3 * 2); tgtAlt = f.iaf.y + 300; tgtSpd = 210 * KT;
      if (f.holdT <= 0) f.state = 'arrive';
    } else if (f.state === 'final' || f.state === 'flare') {
      const e = f.arrRw.end; const u = f.rwU;
      const dx = f.x - e.thr.x, dz = f.z - e.thr.z; const along = -(dx * u.x + dz * u.z); const cross = dx * -u.z + dz * u.x;
      f.distThr = along;
      // localizer tracking: intercept angle proportional to cross-track
      tgtHdg = wrap360(e.hdg - clamp(cross * 0.03, -35, 35));
      const gsAlt = ap.elev + Math.max(0, along) * Math.tan(3 * DEG) + 15;
      tgtAlt = gsAlt; vsMax = 9;
      tgtSpd = (along > 9000 ? 180 : along > 5500 ? 160 : this.t2vapp(f)) * KT;
      if (along < 12000) f.gear = 1;
      f.flaps = along < 4500 ? 1 : along < 8000 ? 0.65 : 0.4;
      this.setLights(f, 'rwy');
      if (along < 3500 && !f.lock) {
        if (!this.lockRunway(f, ap, f.rw)) { this.goAround(f); return; }
        f.say('landingClear', { rw: e.name });
      }
      const gy = groundY(f.x, f.z) + f.gearH - 0.18;
      if (f.y - gy < 14 && f.state === 'final') f.state = 'flare';
      if (f.state === 'flare') {
        f.vs = Math.max(f.vs, -1.1); tgtAlt = gy - 2; f.pitch = lerp(f.pitch, 5.5, 1 - Math.exp(-dt * 1.5)); f.n1T = 30;
        f.v -= 0.4 * dt;
        f.y += f.vs * dt; f.vs = lerp(f.vs, -0.9, 1 - Math.exp(-dt * 2));
        const h = headingVec(f.hdg); f.x += h.x * f.v * dt; f.z += h.z * f.v * dt; f.hdg = wrap360(f.hdg + clamp(angDiff(f.hdg, tgtHdg), -2, 2) * dt); f.roll = lerp(f.roll, 0, 1 - Math.exp(-dt * 3));
        if (f.y <= gy) { f.y = gy; f.onGround = true; f.state = 'rollout'; f.vs = 0; f.say('touchdown'); }
        return;
      }
      if (along < -200) { this.goAround(f); return; }
    }
    // ---- generic air kinematics
    const err = angDiff(f.hdg, tgtHdg);
    const bankT = clamp(err * 1.2, -25, 25);
    f.roll = lerp(f.roll, bankT, 1 - Math.exp(-dt * 1.2));
    const turnRate = (9.81 * Math.tan(f.roll * DEG)) / Math.max(60, f.v) / DEG;
    f.hdg = wrap360(f.hdg + turnRate * dt);
    f.v += clamp(tgtSpd - f.v, -1.0 * dt, 1.3 * dt);
    const vsT = clamp((tgtAlt - f.y) * 0.08, -vsMax, vsMax);
    f.vs = lerp(f.vs, vsT, 1 - Math.exp(-dt * 0.8));
    f.y += f.vs * dt;
    const gamma = Math.atan2(f.vs, Math.max(40, f.v)) / DEG;
    const aoa = clamp(5.5 - (f.v - this.t2vapp(f) * KT) * 0.06 - f.flaps * 2, 1.5, 9);
    f.pitch = lerp(f.pitch, gamma + aoa, 1 - Math.exp(-dt * 1.5));
    const h = headingVec(f.hdg); const hs = f.v * Math.cos(gamma * DEG);
    f.x += h.x * hs * dt; f.z += h.z * hs * dt;
    f.n1T = clamp(55 + (tgtSpd - f.v) * 2 + f.vs * 2.5, 28, 96);
    // never descend into terrain
    const gy = groundY(f.x, f.z); if (f.y < gy + 150 && f.state !== 'final') f.y = Math.max(f.y, gy + 150);
    if (Math.abs(f.x) > 140000 || Math.abs(f.z) > 140000) f.dead = true;
  }
  t2vapp(f) { return f.t.vref + 5; }
  goAround(f) {
    this.unlock(f); f.state = 'climb'; f.timer = 25; f.cruiseAlt = f.ap.elev + 3000 * FT; f.dest = f.ap; f.iaf = null; f.flaps = 0.4; f.gear = 0;
    f.say('goAround');
  }

  // ---- queries
  tcas(P) {
    const out = []; if (!P) return out;
    for (const f of this.flights) {
      if (f.onGround) continue;
      const d = Math.hypot(f.x - P.fm.pos.x, f.z - P.fm.pos.z);
      if (d < 40 * NM) out.push({ x: f.x, y: f.y, z: f.z, callsign: f.callsign, hdg: f.hdg });
    }
    return out;
  }
  near(x, z, r) { return this.flights.filter((f) => Math.hypot(f.x - x, f.z - z) < r); }
  textState() {
    const P = this.G.player;
    const list = this.flights.map((f) => ({ cs: f.callsign, type: f.typeId, st: f.state, ap: f.ap && f.ap.id, d: P ? Math.round(Math.hypot(f.x - P.fm.pos.x, f.z - P.fm.pos.z)) : null, alt: Math.round(f.y / FT), hdg: Math.round(f.hdg), kt: Math.round(f.v / KT) }));
    list.sort((a, b) => a.d - b.d);
    return { n: this.flights.length, locks: [...this.locks.entries()], near: list.slice(0, 8) };
  }
}
void THREE;
