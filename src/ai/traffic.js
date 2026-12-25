// AI traffic: every AI aircraft uses the same AircraftVisual models as the player and runs a full
// gate-to-gate lifecycle: parked (turnaround with ground services) -> clearance -> pushback -> taxi ->
// hold short -> line up -> takeoff -> climb -> cruise -> descent -> ILS approach -> landing -> rollout ->
// runway exit -> taxi in -> gate (and again). Motion is kinematic but follows real procedures, uses
// runway occupancy locks and taxi spacing, and always points the nose along the direction of travel.
import * as THREE from 'three';
import { AircraftVisual } from '../aircraft/model.js';
import { TYPES, AIRLINES, liveriesFor, aircraftIdFor } from '../aircraft/types.js';
import { AIRPORTS, WORLD, surfaceAt, cityInfluence, EARTH_RADIUS, greatCircleDistance, greatCircleInitialBearing, greatCircleInterpolate, navigationDistance, navigationBearing, mapEastScaleAt, wrapWorldX } from '../world/geography.js';
import { taxiPath, holdNodeForEnd } from '../world/airportLayout.js';
import { bestRunwayEnd } from '../sim/nav.js';
import { DEG, RAD, KT, FT, NM, clamp, lerp, wrap360, angDiff, headingVec, vecHeading, headingToRotY, rng } from '../core/math.js';
import { choosePatternSide, localizerInterceptHeading, turnLeadDistance, waypointPassed, isRunwayAligned, isComplexArrivalFeature } from './approachGuidance.js';

const R = rng(7771);
const pick = (a) => a[Math.floor(R() * a.length)];
const CARGO_TYPES = ['B77F', 'B748F', 'B763F', 'A30F', 'A31F', 'A21F', 'A332F', 'B738F', 'B752F', 'B744F', 'B762F', 'M11F', 'AT76F'];
const PAX_BY_SIZE = {
  hub: ['A20N', 'A21N', 'A318', 'A19N', 'A321', 'A319', 'A332', 'A333', 'A338', 'A343', 'A345', 'A359', 'A35U', 'A35K', 'A388', 'B736', 'B735', 'B737', 'B738', 'B739', 'B38M', 'B39M', 'B752', 'B744', 'B77W', 'B772', 'B778', 'B788', 'B789', 'B78X', 'E175', 'E190', 'E195', 'E75E', 'E90E', 'E95E', 'E290', 'CRJ7', 'CRJ9', 'CRJX', 'BCS3', 'BCS1', 'DH8D', 'AT76', 'GLF6', 'GL7T', 'A320', 'B753', 'B712', 'MD88', 'MD90', 'B763', 'B764', 'A339', 'A346', 'B748', 'E145', 'PC12'],
  regional: ['A318', 'A19N', 'A20N', 'A21N', 'A321', 'A319', 'B735', 'B737', 'B738', 'B38M', 'B739', 'B39M', 'B752', 'E175', 'E190', 'E195', 'E75E', 'E90E', 'E95E', 'E290', 'CRJ2', 'CRJ5', 'CRJ7', 'CRJ9', 'CRJX', 'BCS3', 'BCS1', 'DH8D', 'AT76', 'AT46', 'C68A', 'GLF6', 'LJ75', 'A320', 'B712', 'MD82', 'MD88', 'B753', 'E145', 'C208', 'PC12', 'BE58', 'SR22'],
  small: ['E175', 'CRJ2', 'CRJ5', 'CRJ7', 'CRJ9', 'DH8D', 'AT76', 'AT46', 'E290', 'C68A', 'LJ75', 'E55P', 'E145', 'C172', 'SR22', 'PA28', 'BE58', 'C208', 'PC12'],
};
// island strips are short-hop country: turboprops, small regionals and business jets
const ISLAND_FLEET = {
  hub: PAX_BY_SIZE.hub,
  regional: ['A319', 'A20N', 'A21N', 'B737', 'B738', 'E175', 'E190', 'E75E', 'E90E', 'E290', 'CRJ5', 'CRJ7', 'CRJ9', 'BCS3', 'BCS1', 'DH8D', 'AT76', 'AT46', 'DHC6', 'GLF6', 'C68A', 'LJ75', 'C208', 'PC12', 'E145', 'B712'],
  small: ['DHC6', 'DHC6', 'AT76', 'AT46', 'DH8D', 'CRJ2', 'CRJ5', 'E175', 'C68A', 'LJ75', 'E55P', 'C208', 'BE58', 'PC12', 'C172', 'SR22'],
};
const TROPIC_IDS = ['ISA', 'PLM', 'HBS', 'CRL', 'SUN', 'LAG', 'MNG', 'TRT', 'REF', 'KAI', 'SOL', 'VRD', 'BRS', 'CAS', 'OCN', 'HRZ', 'CST', 'VSA', 'OCE', 'SLO', 'PAC', 'NVA'];
const PAX_AIRLINES = AIRLINES.filter((a) => !a.cargo && !a.private);
const TROPIC_AIRLINES = PAX_AIRLINES.filter((a) => TROPIC_IDS.includes(a.id));
const PRIVATE_AIRLINES = AIRLINES.filter((a) => a.private);
const CARGO_AIRLINES = AIRLINES.filter((a) => a.cargo);
const isHeavy = (t) => t.cat === 'wide' || t.cat === 'jumbo';
const AI_CRITICAL_STATES = new Set([
  'pushback', 'startup', 'taxi', 'lineup', 'takeoff', 'takeoffRoll', 'rotation',
  'holdShort', 'final', 'flare', 'rollout', 'goAround', 'vacating', 'taxiIn', 'taxiOut', 'arrive'
]);
function takeoffAcceleration(f) {
  const mtow = Math.max(1800, Number(f.t.mass?.mtow) || 18000);
  const thrustPerEngine = Math.max(8000, Number(f.t.thrust) || 30000);
  // Aircraft type thrust is rated per engine. Use total installed thrust so
  // twins and four-engine aircraft are not underpowered on the takeoff roll.
  const engines = Math.max(1, Number(f.t.engines?.n) || (f.t.prop ? 1 : 2));
  const totalThrust = thrustPerEngine * engines;
  const ratio = totalThrust / mtow;
  const categoryFactor = f.t.cat === 'ga' ? 1.08 : f.t.cat === 'turboprop' ? 0.92 : isHeavy(f.t) ? 0.86 : 1;
  return clamp(ratio * 0.88 * categoryFactor * (f.takeoffPerf || 1), 0.72, 2.8);
}
function climbCapability(f, altitude) {
  const mtow = Math.max(1800, Number(f.t.mass?.mtow) || 18000);
  const ratio = (Number(f.t.thrust) || 30000) / mtow;
  const categoryBase = f.t.cat === 'ga' ? 4.5 : f.t.cat === 'turboprop' ? 7.0 : isHeavy(f.t) ? 8.2 : f.t.cat === 'bizjet' ? 12.5 : 11.5;
  const powerFactor = clamp(Math.sqrt(ratio / 1.55), 0.62, 1.22);
  const altitudeFactor = altitude < 10000 * FT ? 1 : altitude < 25000 * FT ? 0.82 : 0.62;
  return categoryBase * powerFactor * altitudeFactor;
}
// rough still-air range limits so the Twin Otter does not try to cross the ocean
const GA_RANGE = { C172: 260000, PA28: 280000, SR22: 520000, BE58: 650000, C208: 520000, PC12: 2200000, DHC6: 180000 };
const ULTRA_LONG_RANGE = { A35U: 18000000, B778: 16100000, A345: 16000000, B789: 14100000, A359: 15000000 };
const maxRange = (t) => {
  if (ULTRA_LONG_RANGE[t.icao]) return ULTRA_LONG_RANGE[t.icao];
  if (GA_RANGE[t.icao]) return GA_RANGE[t.icao];
  if (t.cat === 'ga') return 650000;
  if (t.cat === 'turboprop') return 2200000;
  if (t.cat === 'regional') return 4500000;
  if (t.cat === 'narrow') return 7800000;
  if (t.cat === 'bizjet') return 11500000;
  if (t.cat === 'wide') return 15500000;
  if (t.cat === 'jumbo') return 14500000;
  return 4000000;
};
// GA cruise altitudes (ft): low and slow for the pistons
const GA_CRUISE = { C172: 6500, PA28: 6500, SR22: 9500, BE58: 9500, C208: 10500, PC12: 25000 };
const SMALL_OK = ['regional', 'turboprop', 'bizjet', 'ga'];
const tropical = (ap) => !!(ap.island || ap.solaria || ap.climate === 'tropical' || (!ap.climate && ap.x > 85000 && ap.x < 600000));
// Fictional airline hub network. Multiple airlines intentionally share major hubs.
const AIRLINE_HUBS = {
  AER:['SPMI','SBWT','SVES','SLUM','SNOR','SAUR'], MRD:['SPMI','SBWT','SCDF'], CST:['SHBY','SWHV','SSRC','SBRK','SCOA'], HJT:['SHBY','SHBE','SBRK'],
  SBR:['SNGT','SHLD','SCDF'], NGT:['SNGT','SNGA'], AFR:['SPMI','SPMC','SWHV'], GLC:['SPMI','SPMC','SOLM'],
  ISA:['SAZL','SCKY','SPLC'], PLM:['SAZL','SPLC','SMGO'], HBS:['SHBS','SAZL'], CRL:['SAZL','SCKY','SBRZ'],
  SUN:['SMGO','SHBS','SCOC'], LAG:['SLGA','SCOC','STRT'], MNG:['SSRC','SGLD','SPLC'], TRT:['STRT','SCKY'],
  REF:['SBRZ','SORC','SSHL'], KAI:['SKAI','SAZL','SHBS'], SOL:['SOLM','SPLY','SPBR'], VRD:['SOLM','SVRD','SSVA'],
  BRS:['SPBR','SBRZ','SSHL'], CAS:['SCAS','SVRD','SOLM'], OCN:['SOLM','SPLY','STRT'], HRZ:['SPLY','SOLM','SPBR'],
  AUR:['SPMI','SHBY','SOLM'], RYL:['SPMI','SNGT'], TRN:['SHBY','SPMI','SOLM'], ZPH:['SNGT','SBWT','SOLM'],
  BLT:['SWHV','SHBY','SGLD'], RDR:['SBWT','SWHV','SNGT'], SMT:['SIRR','SNGT','SHLD'], EMR:['SBWT','SEMR','SOLM'],
  VAL:['SBWT','SSRC','SPLY'], PRP:['SIRR','SHLD','SNGT'], ORN:['SWHV','SSRC','SPBR'], STL:['SNGT','SSRC','SPMI'],
  ISF:['SAZL','SHBS','SPMC','SICE','SAUR'], SWC:['SPMC','SPMI','SOLM','SICE','SAUR'],
  // New continent-based passenger carrier networks.
  VSA:['SVES','SLUM','SBRK','SVLY'], NTH:['SNOR','SBOR','SFJO','SICE'],
  ELL:['SLUM','SFJO','SBRK'], BRI:['SBRK','SVES','SVLY','SBAY'],
  OCE:['SVES','SIND','SBAY'], VYA:['SVES','SNOR','SCOA'],
  SLO:['SLUM','SAUR','SAYA'], MTR:['SNOR','SFJO','SKAP','SBRK'],
  FJO:['SFJO','SKAP','SWPK','SPNF'], PAC:['SAUR','SIND','SKYO','SBAY'],
  NVA:['SVES','SNOR','SAUR','SLUM'],
  // New global cargo carrier hubs.
  VFC:['SVES','SICE','SPMC','SAUR'], NXC:['SLUM','SAUR','SICE'],
  NCF:['SNOR','SICE','SBOR','SPMC'], AFC:['SVES','SNOR','SAUR','SPMI'],
  PCF:['SAUR','SIND','SKYO','SPMC'], ORF:['SLUM','SBOR','SICE'],
  GCF:['SNOR','SICE','SFJO'], ACF:['SAUR','SGEM','SIND','SICE']
};
// Special editions inherit the same hubs as their parent carrier, allowing the
// normal local/regional traffic selection to place them at the correct airports.
for (const [specialId, baseId] of Object.entries({
  AERX: 'AER', CSTW: 'CST', ISAA: 'ISA', SOLS: 'SOL',
  SBRH: 'SBR', VSAU: 'VSA', VFCX: 'VFC',
  MRD30: 'MRD', NGTS: 'NGT', GLC50: 'GLC',
})) AIRLINE_HUBS[specialId] = AIRLINE_HUBS[baseId] || [];
export function airlineFor(t, ap, cargo) {
  const typeId = aircraftIdFor(t);
  const specialEligible = AIRLINES.filter((airline) => airline.specialLivery
    && airline.fleet?.includes(typeId)
    && (cargo || t.cargo ? !!airline.cargo : !airline.cargo));
  const localSpecial = specialEligible.filter((airline) => (AIRLINE_HUBS[airline.id] || []).includes(ap.id));
  if (localSpecial.length && R() < 0.18) return pick(localSpecial);
  const regionalSpecial = specialEligible.filter((airline) => {
    if (localSpecial.some((local) => local.id === airline.id)) return false;
    return (AIRLINE_HUBS[airline.id] || []).some((id) => {
      const hub = AIRPORTS.find((airport) => airport.id === id);
      return hub && apDist(hub, ap) < (tropical(ap) ? 175000 : 115000);
    });
  });
  if (regionalSpecial.length && R() < 0.09) return pick(regionalSpecial);
  if (cargo || t.cargo) {
    const eligible = CARGO_AIRLINES.filter((airline) => airline.fleet?.includes(typeId));
    const local = eligible.filter((airline) => (AIRLINE_HUBS[airline.id] || []).includes(ap.id));
    const pool = local.length && R() < 0.82 ? local : eligible;
    return pick(pool.length ? pool : CARGO_AIRLINES.filter((airline) => airline.fleet?.includes(typeId)));
  }
  if (t.cat === 'bizjet' || t.cat === 'ga' || t.cat === 'turboprop') return pick(liveriesFor(t));
  const eligible = PAX_AIRLINES.filter((airline) => airline.fleet?.includes(typeId));
  const local = eligible.filter((airline) => (AIRLINE_HUBS[airline.id] || []).includes(ap.id));
  const regional = eligible.filter((airline) => (AIRLINE_HUBS[airline.id] || []).some((id) => {
    const hub = AIRPORTS.find((airport) => airport.id === id);
    return hub && apDist(hub, ap) < (tropical(ap) ? 175000 : 115000);
  }));
  const tropicalPool = eligible.filter((airline) => TROPIC_IDS.includes(airline.id));
  const pool = local.length && R() < 0.78 ? local
    : regional.length ? regional
      : tropical(ap) && tropicalPool.length ? tropicalPool : eligible;
  return pick(pool.length ? pool : eligible);
}
const isCargoType = (id) => CARGO_TYPES.includes(id);

// Replace each path corner with a circular arc (radius scaled to the aircraft, limited by the leg
// lengths). Arc points carry `r` so the follower can slow for them. Returns the new points and an
// index map from old to new indices.
function filletPath(pts, t, x0, z0) {
  const wb = t.gear ? t.gear.wb : 15;
  const Rw = clamp(wb * 0.9 + 6, 14, 34);
  const out = [], map = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    map[i] = out.length;
    if (i === pts.length - 1 || p.noFillet) { out.push(p); continue; }
    const a = i === 0 ? { x: x0, z: z0 } : pts[i - 1], b = pts[i + 1];
    const ax = p.x - a.x, az = p.z - a.z, bx = b.x - p.x, bz = b.z - p.z;
    const la = Math.hypot(ax, az), lb = Math.hypot(bx, bz);
    if (la < 1 || lb < 1) { out.push(p); continue; }
    const ux = ax / la, uz = az / la, vx = bx / lb, vz = bz / lb;
    const th = Math.acos(clamp(ux * vx + uz * vz, -1, 1));
    if (th < 12 * DEG || th > 150 * DEG) { out.push(p); continue; }
    const tanH = Math.tan(th / 2);
    let R = Math.min(Rw, (la * (i === 0 ? 0.9 : 0.48)) / tanH, (lb * (i + 1 === pts.length - 1 ? 0.9 : 0.48)) / tanH);
    if (R < 6) { out.push(p); continue; }
    const T = R * tanH;
    const sx = p.x - ux * T, sz = p.z - uz * T; // arc start
    const turn = Math.sign(ux * vz - uz * vx);     // +1 = turning right (x right, z back)
    const cx = sx - uz * R * turn, cz = sz + ux * R * turn;
    const n = Math.max(3, Math.ceil(th / (12 * DEG)));
    const a0 = Math.atan2(sz - cz, sx - cx);
    for (let k = 0; k <= n; k++) {
      const ang = a0 + turn * th * (k / n);
      const q = { x: cx + Math.cos(ang) * R, z: cz + Math.sin(ang) * R, r: R };
      if (k === 0) { for (const key of Object.keys(p)) if (key !== 'x' && key !== 'z') q[key] = p[key]; q.r = R; }
      out.push(q);
    }
  }
  return { pts: out, map };
}
function apDist(a, b) { return navigationDistance(a.C || a, b.C || b); }
function fitsGate(g, ap, typeId) {
  const t = TYPES[typeId];
  if (!t) return false;
  const span = Number(t.span) || 0;
  if (isCargoType(typeId)) {
    return !!g.cargo && (!g.maxSpan || span + 4 <= g.maxSpan);
  }
  if (g.cargo) return false;
  if (isHeavy(t) && ap.size !== 'hub' && !ap.superHeavyCapable) return false;
  // Keep a minimum wingtip margin; the A380 is limited to marked super-heavy stands.
  const clearance = typeId === 'A388' ? 7 : isHeavy(t) ? 4 : 3;
  if (g.maxSpan && span + clearance > g.maxSpan) return false;
  if (typeId === 'A388' && (g.gateClass !== 'super' || !g.jetbridge)) return false;
  return true;
}
function typesFor(ap, cargo) {
  if (cargo) {
    if (ap.size === 'hub') return CARGO_TYPES;
    if (ap.size === 'regional') return ['A21F','B738F','B752F','B763F','AT76F'];
    return ['A21F','B738F','AT76F'];
  }
  const fleet = ap.island ? ISLAND_FLEET : PAX_BY_SIZE;
  const selected = fleet[ap.size] || fleet.small;
  return ap.superHeavyCapable && !cargo ? [...selected, 'A388'] : selected;
}
const HUB_SUPER_PRIORITY = [
  'A388', 'A388', 'A388', 'B748', 'B748', 'B744', 'B744', 'A346',
  'A35K', 'A359', 'A333', 'A332', 'A339', 'B77W', 'B77L', 'B772',
  'B763', 'B764', 'B788', 'B789', 'B78X',
];
const HUB_WIDE_PRIORITY = [
  'B748', 'B744', 'A346', 'A35K', 'A359', 'A333', 'A332', 'A339',
  'B77W', 'B77L', 'B772', 'B763', 'B764', 'B788', 'B789', 'B78X',
];
function pickGateType(ap, gate, cargo = false) {
  const pool = typesFor(ap, cargo).filter((id) => TYPES[id] && fitsGate(gate, ap, id));
  if (!pool.length) return null;
  if (ap.size === 'hub' && cargo && gate.cargo && (gate.maxSpan || 0) >= 76) {
    const freightHeavy = pool.filter((id) => isHeavy(TYPES[id]));
    if (freightHeavy.length && R() < 0.72) {
      const preferred = ['B748F', 'B748F', 'B77F', 'B77F', 'B763F'].filter((id) => pool.includes(id));
      return preferred.length ? pick(preferred) : pick(freightHeavy);
    }
  }
  if ((ap.size === 'hub' || ap.superHeavyCapable) && !cargo && gate.jetbridge && (gate.maxSpan || 0) >= 76) {
    const heavy = pool.filter((id) => isHeavy(TYPES[id]));
    const heavyChance = (gate.maxSpan || 0) >= 88 ? 0.78 : 0.62;
    if (heavy.length && R() < heavyChance) {
      const preferredIds = (gate.maxSpan >= 88 ? HUB_SUPER_PRIORITY : HUB_WIDE_PRIORITY);
      const preferred = preferredIds.filter((id) => pool.includes(id));
      return preferred.length ? pick(preferred) : pick(heavy);
    }
  }
  return pick(pool);
}
function gateOriginFor(g, vis) { const f = headingVec(g.hdg); return { x: g.nose.x - f.x * (vis.info.xN + 1.2), z: g.nose.z - f.z * (vis.info.xN + 1.2) }; }
function groundY(x, z) { return surfaceAt(x, z).h; }
const smooth01 = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

let SEQ = 0;
class AIFlight {
  constructor(tr, { typeId, airline, ap, dest }) {
    this.tr = tr; this.G = tr.G;
    this.id = 'AI' + (++SEQ);
    this.typeId = typeId; this.t = TYPES[typeId];
    this.al = airline; this.airline = airline.id;
    this.callsign = `${airline.call} ${100 + Math.floor(R() * 899)}`;
    this.ap = ap; this.dest = dest;
    this.vis = new AircraftVisual(typeId, airline.id, { lodDist: tr.G.quality ? tr.G.quality.aiLod : 900 });
    this.vis.setShadows(!!(tr.G.quality && tr.G.gfx >= 2));
    tr.G.scene.add(this.vis.root);
    this.gearH = this.vis.gearH;
    this.x = 0; this.y = 0; this.z = 0; this.hdg = 0; this.pitch = 0; this.roll = 0;
    this.v = 0; this.vs = 0; this.onGround = true; this.gear = 1; this.flaps = 0; this.n1 = 20; this.n1T = 0;
    this.state = 'init'; this.timer = 0; this.path = null; this.pi = 0;
    this.lights = { nav: true, beacon: false, strobe: false, landing: false, taxi: false, turnoff: false, logo: true, wing: false };
    this.gate = null; this.client = null; this.lock = null; this.steer = 0;
    this.engOn = false;
    // Per-flight performance spread prevents identical types from using identical runway marks.
    this.takeoffPerf = 0.94 + R() * 0.12;
    this.rotateVariation = (R() - 0.5) * 4.0;
    this.flareHeight = 6.2 + R() * 2.8;
    this.touchdownSink = 0.75 + R() * 0.55;
    this._stepAcc = 0;
    this._visualAcc = 0;
  }
  get vref() { return this.t.vref * KT; }
  get vr() { return (this.t.vr || this.t.vref + 5) * KT; }
  pose() { return { x: this.x, z: this.z, hdg: this.hdg }; }
  setPose(x, z, hdg, v) { this.yawRate = 0; this.x = x; this.z = z; this.hdg = wrap360(hdg); this.v = v; this.onGround = true; this.y = groundY(x, z) + this.gearH - 0.18; }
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
    this.G = G; this.flights = []; this.level = 2; this.locks = new Map(); this.crossingLocks = new Map();
    this.departureQueues = new Map(); this.populated = new Set(); this.routeHistory = new Map(); this._spawnT = 0; this._populateT = 0;
    this.pendingSpawns = []; this.queuedGates = new Set(); this._spawnBuildAcc = 0;
    this._tcasCache = null;
    this._wind = new THREE.Vector3();
  }
  reset(level, P) {
    for (const f of this.flights) f.dispose();
    this.flights = []; this.locks.clear(); this.crossingLocks.clear(); this.departureQueues.clear(); this.populated.clear(); this.routeHistory.clear();
    this.pendingSpawns = []; this.queuedGates.clear(); this._spawnBuildAcc = 0;
    this.level = level ?? 2;
    if (!this.level || !P) return;
    this.populate(P.dep, true);
    // Keep one aircraft visible immediately, then stream arrivals, gate traffic and
    // enroute traffic into the simulation in small batches instead of constructing
    // an entire airport fleet in the same start-flight frame.
    const firstGate = this.pendingSpawns.findIndex((item) => item.kind === 'gate');
    const priorityIndex = firstGate >= 0 ? firstGate + 1 : 0;
    const nArr = Math.min(5, this.level + 2);
    const arrivals = [];
    for (let i = 0; i < nArr; i++) arrivals.push({ kind: 'inbound', ap: P.dep, dist: 14500 + i * 8500 + R() * 4500 });
    if (P.dest && P.dest !== P.dep) {
      for (let i = 0; i < Math.max(1, nArr - 1); i++) arrivals.push({ kind: 'inbound', ap: P.dest, dist: 30000 + i * 15000 });
    }
    for (let i = 0; i < this.level * 2; i++) arrivals.push({ kind: 'enroute' });
    this.pendingSpawns.splice(priorityIndex, 0, ...arrivals);
    this.processPendingSpawns(1);
  }
  maxFlights() {
    const caps = this.G.quality?.aiMaxFlights;
    return caps?.[this.level] ?? ([0, 14, 24, 36][this.level] || 24);
  }
  // ---- spawning
  newFlight(ap, dest, cargo = R() < 0.18) {
    let types = typesFor(ap, cargo).filter((id) => TYPES[id]);
    // AI fleets can only select models operated by at least one matching carrier.
    types = types.filter((id) => AIRLINES.some((airline) =>
      airline.fleet?.includes(id)
      && (cargo ? !!airline.cargo
        : !airline.cargo && (TYPES[id].cat === 'ga' || TYPES[id].cat === 'bizjet' ? !!airline.private : true))));
    if (dest) {
      const destinationFits = types.filter((id) => dest.gates.some((gate) => fitsGate(gate, dest, id)));
      if (destinationFits.length) types = destinationFits;
    }
    if (!types.length) return null;
    const heavy = types.filter((id) => isHeavy(TYPES[id]));
    let typeId;
    if (ap.size === 'hub' && dest?.size === 'hub' && heavy.length && R() < 0.72) {
      const preferred = HUB_SUPER_PRIORITY.filter((id) => heavy.includes(id));
      typeId = preferred.length ? pick(preferred) : pick(heavy);
    } else if (ap.size === 'hub' && !dest && heavy.length && R() < 0.34) {
      const preferred = HUB_WIDE_PRIORITY.filter((id) => heavy.includes(id));
      typeId = preferred.length ? pick(preferred) : pick(heavy);
    } else {
      typeId = pick(types);
    }
    const airline = airlineFor(TYPES[typeId], ap, isCargoType(typeId));
    if (!dest) dest = this.pickDest(ap, typeId, airline);
    const f = new AIFlight(this, { typeId, airline, ap, dest });
    this.flights.push(f);
    return f;
  }
  pickDest(ap, typeId, airline = null) {
    const t = TYPES[typeId];
    const ok = AIRPORTS.filter((a) => a !== ap && apDist(a, ap) > 25000
      && (!isHeavy(t) || a.size === 'hub') && (a.size !== 'small' || SMALL_OK.includes(t.cat))
      && apDist(a, ap) < maxRange(t)
      && a.gates.some((gate) => fitsGate(gate, a, typeId)));
    if (!ok.length) return AIRPORTS.find((a) => a !== ap);
    const key = (airline?.id || 'GEN') + ':' + ap.id;
    const recent = this.routeHistory.get(key) || [];
    const fresh = ok.filter((a) => !recent.includes(a.id));
    const candidates = fresh.length ? fresh : ok;
    const hubs = AIRLINE_HUBS[airline?.id] || [];
    const hubOptions = candidates.filter((a) => hubs.includes(a.id));
    const pool = hubOptions.length && Math.random() < 0.68 ? hubOptions : candidates;
    const dest = pool[Math.floor(Math.random() * pool.length)];
    this.routeHistory.set(key, [...recent.filter((id) => id !== dest.id), dest.id].slice(-4));
    return dest;
  }
  freeGates(ap, typeId) { return ap.gates.filter((g) => !g.occupied && fitsGate(g, ap, typeId)); }
  populate(ap, initial = false) {
    if (this.populated.has(ap.id)) return;
    this.populated.add(ap.id);
    const frac = [0, 0.35, 0.55, 0.75][this.level] || 0.5;
    const gates = ap.gates.filter((g) => !g.occupied && !this.queuedGates.has(g));
    // Every active hub gets one scheduled A380 on a genuine super-heavy,
    // jetbridge-equipped stand. Remaining stands use gate-width-weighted fleets.
    const a380Gate = this.level > 0 && ap.size === 'hub'
      ? gates.find((gate) => !gate.cargo && gate.jetbridge && fitsGate(gate, ap, 'A388'))
      : null;
    let n = 0;
    for (const g of gates) {
      const guaranteedA380 = g === a380Gate;
      const earlyDeparture = initial && n < 2;
      if (!guaranteedA380 && !earlyDeparture && R() > frac) continue;
      if (this.flights.length + this.pendingSpawns.length >= this.maxFlights()) break;
      const cargo = g.cargo;
      const typeId = guaranteedA380 ? 'A388' : pickGateType(ap, g, cargo);
      if (!typeId || !fitsGate(g, ap, typeId)) continue;
      this.pendingSpawns.push({ kind: 'gate', ap, gate: g, initial, ordinal: n, typeId });
      this.queuedGates.add(g);
      n++;
    }
  }
  spawnAtGate(item) {
    const { ap, gate, initial, ordinal, typeId } = item;
    this.queuedGates.delete(gate);
    if (!gate || gate.occupied || this.flights.length >= this.maxFlights()) return null;
    if (!typeId || !fitsGate(gate, ap, typeId)) return null;
    const cargo = gate.cargo;
    const airline = airlineFor(TYPES[typeId], ap, cargo);
    const f = new AIFlight(this, { typeId, airline, ap, dest: this.pickDest(ap, typeId, airline) });
    this.flights.push(f);
    const immediateDeparture = initial && ordinal === 0;
    f.parkAt(ap, gate, { turnaround: immediateDeparture ? false : R() < 0.45 });
    // One pre-cleared aircraft starts pushback as soon as the first traffic
    // update runs. Further departures retain short staggered gate timers, so
    // the airport is active immediately without a mass aircraft-model spawn.
    if (immediateDeparture) {
      if (f.client) this.G.ground?.aiRemove(f.id);
      f.client = null;
      f.state = 'clearance';
      f.timer = 0;
    } else {
      f.timer = initial && ordinal < 2 ? 4 + ordinal * 5 + R() * 3 : 150 + R() * 1050;
    }
    return f;
  }
  processPendingSpawns(limit = 1) {
    let spawned = 0;
    while (spawned < limit && this.pendingSpawns.length && this.flights.length < this.maxFlights()) {
      const item = this.pendingSpawns.shift();
      if (item.kind === 'gate') this.spawnAtGate(item);
      else if (item.kind === 'inbound') this.spawnInbound(item.ap, item.dist);
      else if (item.kind === 'enroute') this.spawnEnroute();
      spawned++;
    }
    return spawned;
  }
  spawnInbound(ap, dist) {
    if (this.flights.length >= this.maxFlights()) return null;
    const from = AIRPORTS.filter((a) => a !== ap && apDist(a, ap) > 30000);
    const hubOrigins = from.filter((airport) => airport.size === 'hub');
    const origin = ap.size === 'hub' && hubOrigins.length && R() < 0.72
      ? pick(hubOrigins) : (from.length ? pick(from) : AIRPORTS[0]);
    const f = this.newFlight(origin, ap, ap.gates.some((g) => g.cargo) && R() < 0.2);
    if (!f) return null;
    if ((isHeavy(f.t) && ap.size !== 'hub') || apDist(origin, ap) > maxRange(f.t) || (ap.size === 'small' && !SMALL_OK.includes(f.t.cat))) { this.remove(f); return null; }
    const fullRouteDistance = Math.max(1, greatCircleDistance(ap.C, origin.C));
    const position = greatCircleInterpolate(ap.C, origin.C, clamp(dist / fullRouteDistance, 0, 0.45));
    f.x = position.x; f.z = position.z;
    f.y = ap.elev + clamp(dist * 0.055, 900, 7500);
    f.hdg = greatCircleInitialBearing(position, ap.C); f.v = 250 * KT; f.onGround = false; f.gear = 0; f.engOn = true; f.n1 = 50;
    f.state = 'descent'; f.ap = ap; this.setLights(f, 'air');
    return f;
  }
  spawnEnroute() {
    if (this.flights.length >= this.maxFlights()) return;
    const a = pick(AIRPORTS); const f = this.newFlight(a, null);
    if (!f) return null;
    const b = f.dest, fraction = 0.18 + Math.random() * 0.64;
    const position = greatCircleInterpolate(a.C, b.C, fraction);
    f.x = position.x; f.z = position.z;
    f.y = (24000 + Math.floor(Math.random() * 13) * 1000) * FT; f.cruiseAlt = f.y;
    f.hdg = wrap360(greatCircleInitialBearing(position, b.C) + (Math.random() - 0.5) * 4); f.v = 300 * KT; f.onGround = false; f.gear = 0; f.engOn = true; f.n1 = 82;
    f.ap = b; f.state = 'cruise'; this.setLights(f, 'air');
    return f;
  }
  remove(f) { this.releaseDepartureQueue(f); this.releaseRunwayCrossing(f); f.dispose(); this.flights = this.flights.filter((x) => x !== f); }

  // ---- runway occupancy
  rwKey(ap, rw) { return ap.id + ':' + rw.id; }
  lockRunway(f, ap, rw) {
    const k = this.rwKey(ap, rw), cur = this.locks.get(k), crossing = this.crossingLocks.get(k);
    if ((cur && cur !== f.id) || (crossing && crossing !== f.id) || this.playerOnRunway(ap, rw)) return false;
    this.locks.set(k, f.id); f.lock = k; return true;
  }
  unlock(f) {
    if (f.lock && this.locks.get(f.lock) === f.id) this.locks.delete(f.lock);
    f.lock = null;
    this.releaseRunwayCrossing(f);
  }
  runwayBusy(ap, rw, exceptId) {
    const k = this.rwKey(ap, rw), cur = this.locks.get(k), crossing = this.crossingLocks.get(k);
    return (!!cur && cur !== exceptId) || (!!crossing && crossing !== exceptId);
  }
  setStopBar(ap, nodeId, active) {
    if (nodeId == null) return;
    this.G.airports?.setStopBar?.(ap, nodeId, active);
  }
  requestRunwayCrossing(f, rw, holdNodeId = null) {
    const key = this.rwKey(f.ap, rw), owner = this.crossingLocks.get(key);
    if (owner === f.id) return true;
    if (owner || this.runwayBusy(f.ap, rw, f.id) || this.playerOnRunway(f.ap, rw) || this.arrivalClose(f.ap, rw, 6)) {
      this.setStopBar(f.ap, holdNodeId, true);
      f.waitRwy = true;
      return false;
    }
    this.crossingLocks.set(key, f.id);
    f.crossingLock = key; f.crossingRw = rw; f.crossingHoldId = holdNodeId;
    this.setStopBar(f.ap, holdNodeId, false);
    f.say('crossing', { rw: rw.id });
    f.waitRwy = false;
    return true;
  }
  releaseRunwayCrossing(f) {
    if (!f.crossingLock) return;
    if (this.crossingLocks.get(f.crossingLock) === f.id) this.crossingLocks.delete(f.crossingLock);
    this.setStopBar(f.ap, f.crossingHoldId, true);
    f.crossingLock = null; f.crossingRw = null; f.crossingHoldId = null;
  }
  updateRunwayCrossing(f) {
    const rw = f.crossingRw;
    if (!rw) return;
    const axis = headingVec(rw.hdg);
    const across = Math.abs((f.x - rw.center.x) * -axis.z + (f.z - rw.center.z) * axis.x);
    if (across > rw.width / 2 + (f.t.span || 0) / 2 + 18) {
      f.say('crossingVacated', { rw: rw.id });
      this.releaseRunwayCrossing(f);
    }
  }
  departureQueueKey(f) { return f.ap && f.depRw ? this.rwKey(f.ap, f.depRw.rw) : null; }
  enqueueDeparture(f) {
    const key = this.departureQueueKey(f);
    if (!key) return 1;
    if (f.departureQueueKey === key) {
      const i = (this.departureQueues.get(key) || []).indexOf(f);
      return i >= 0 ? i + 1 : 1;
    }
    this.releaseDepartureQueue(f);
    const queue = this.departureQueues.get(key) || [];
    queue.push(f); this.departureQueues.set(key, queue);
    f.departureQueueKey = key;
    return queue.length;
  }
  isDepartureQueueLead(f) {
    const queue = f.departureQueueKey && this.departureQueues.get(f.departureQueueKey);
    return !!queue && queue[0] === f;
  }
  releaseDepartureQueue(f) {
    const key = f.departureQueueKey;
    if (!key) return;
    const queue = this.departureQueues.get(key);
    if (queue) {
      const i = queue.indexOf(f);
      if (i >= 0) queue.splice(i, 1);
      if (!queue.length) this.departureQueues.delete(key);
    }
    f.departureQueueKey = null;
  }
  beginDeparturePush(f) {
    const G = this.G;
    f.state = 'pushback'; f.say('push'); this.setLights(f, 'push');
    const r = f.depRw || this.selectRunway(f.ap, f.t, 'departure', f); f.depRw = r;
    const hold = holdNodeForEnd(f.ap, r.rw, r.endIdx) || f.ap.nodes.find((n) => n.kind === 'hold');
    const g = f.gate; const toHold = g ? angDiff(g.hdg, vecHeading(hold.x - f.x, hold.z - f.z)) : 0;
    f.pushDir = toHold > 0 ? 'left' : 'right';
    if (f.client) {
      G.ground.aiPush(f.id, f.pushDir, () => { f.pushDone = true; });
    } else {
      const ln = g ? f.ap.nodes[g.laneNode] : this.nearestNode(f.ap, f.x, f.z, ['lane']);
      f.pushAnim = { x0: f.x, z0: f.z, h0: f.hdg, x1: ln.x, z1: ln.z, h1: wrap360((g ? g.hdg : f.hdg) + (f.pushDir === 'left' ? 90 : -90)), t: 0 };
    }
    f.timer = 0;
  }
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
    // Build at most one new AI aircraft model per interval. Flight simulation
    // for already-loaded aircraft continues independently of this model budget.
    if (this.pendingSpawns.length) {
      this._spawnBuildAcc += dt;
      if (this._spawnBuildAcc >= 0.75) {
        this._spawnBuildAcc = 0;
        this.processPendingSpawns(1);
      }
    }
    // Airport population scans run below render frequency.
    this._populateT -= dt;
    if (this._populateT <= 0) {
      this._populateT = 0.75;
      for (const ap of AIRPORTS) {
        if (!this.populated.has(ap.id) && apDist(ap, P.fm.pos) < 28000) this.populate(ap);
      }
    }
    // Occasionally spawn more traffic to keep the sky alive.
    this._spawnT -= dt;
    if (this._spawnT <= 0) {
      this._spawnT = 90 + R() * 120;
      const near = AIRPORTS.filter((a) => apDist(a, P.fm.pos) < 40000);
      const item = near.length && R() < 0.7
        ? { kind: 'inbound', ap: pick(near), dist: 40000 + R() * 15000 }
        : { kind: 'enroute' };
      if (this.flights.length + this.pendingSpawns.length < this.maxFlights()) this.pendingSpawns.push(item);
    }
    const px = P.fm.pos.x, pz = P.fm.pos.z;
    for (const f of this.flights.slice()) {
      const d = Math.hypot(f.x - px, f.z - pz);
      const critical = AI_CRITICAL_STATES.has(f.state)
        || (f.onGround && !['parked', 'parkedWait', 'departureQueue'].includes(f.state));
      // Nearby taxi, takeoff and approach stay precise. Distant cruise/parked
      // aircraft use fewer updates but still advance their timers and procedures.
      let interval;
      if (critical) interval = d < 18000 ? 0.04 : 0.075;
      else if (f.state === 'parked' || f.state === 'departureQueue') interval = d < 9000 ? 0.10 : 0.24;
      else if (d < 16000) interval = 0.06;
      else if (d < 45000) interval = 0.11;
      else interval = 0.20;
      f._stepAcc = Math.min(interval * 1.6, (f._stepAcc || 0) + dt);
      if (f._stepAcc >= interval) {
        const simDt = f._stepAcc;
        f._stepAcc = 0;
        const maxStep = critical ? 0.04 : d < 18000 ? 0.06 : 0.16;
        const n = Math.max(1, Math.ceil(simDt / maxStep));
        const sdt = simDt / n;
        try {
          for (let i = 0; i < n && !f.dead; i++) this.step(f, sdt);
        } catch (e) {
          console.error('AI', f.callsign, e);
          this.remove(f);
          continue;
        }
      }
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
    // Keep transforms current every render frame; animate detail at a lower
    // cadence based on distance, not at the full render frequency.
    root.position.set(f.x, f.y, f.z);
    const earthAnchor = root.userData.earthAnchor || (root.userData.earthAnchor = {});
    earthAnchor.x = f.x; earthAnchor.y = f.y; earthAnchor.z = f.z;
    root.rotation.set(f.roll * DEG, headingToRotY(f.hdg), f.pitch * DEG, 'YZX');
    const focused = f === this.G.camFocus;
    vis.forceHi = focused;
    const d = cam.distanceTo(root.position);
    const show = focused || d < 32000;
    root.visible = show;
    if (!show) return;
    f._visualAcc = (f._visualAcc || 0) + dt;
    const visualInterval = d < 11000 ? 1 / 30 : 0.12;
    if (f._visualAcc < visualInterval) return;
    const visualDt = f._visualAcc;
    f._visualAcc = 0;
    const st = vis.state;
    st.gear = lerp(st.gear, f.gear, 1 - Math.exp(-visualDt * 0.35));
    st.flaps = lerp(st.flaps, f.flaps, 1 - Math.exp(-visualDt * 0.4));
    st.slats = Math.min(1, st.flaps * 1.6);
    f.n1 = lerp(f.n1, f.engOn ? Math.max(20, f.n1T) : 0,
      1 - Math.exp(-visualDt * (f.engOn ? 0.35 : 0.15)));
    for (let i = 0; i < st.n1.length; i++) st.n1[i] = f.n1;
    st.steer = f.steer;
    st.speedbrake = f.spoilers || 0;
    st.groundSpoilers = (f.spoilers || 0) > 0.5;
    for (let i = 0; i < st.rev.length; i++) st.rev[i] = f.rev || 0;
    st.wheelRot[0] += (f.onGround ? f.v : 0) * visualDt / 0.6;
    st.wheelRot[1] += (f.onGround ? f.v : 0) * visualDt / 0.6;
    if (f.onGround) st.wheelRot[0] = st.wheelRot[0] % (Math.PI * 200);
    st.night = this.G.night || 0;
    const bankRad = Math.min(Math.abs(f.roll || 0) * DEG, Math.PI * 0.48);
    const bankLoad = f.onGround ? 0 : 1 / Math.max(0.52, Math.cos(bankRad));
    const wx = this.G.weather?.sample ? this.G.weather.sample(f.x, f.z) : null;
    const agl = Math.max(0, f.y - groundY(f.x, f.z));
    const turbulence = this.G.weather?.turbulenceAt ? this.G.weather.turbulenceAt(f, agl) : (wx?.turb || 0);
    const idSeed = Number.parseInt(String(f.id).replace(/\\D/g, ''), 10) || 1;
    // Wind buffeting should not visibly flap an aircraft's wings while it is parked.
    // Let ground gust response fade in only after the aircraft starts rolling.
    const groundMotion = f.onGround ? smooth01((f.v - 1.5) / 8) : 1;
    const gustFlex = Math.sin((this.G.t || 0) * 2.1 + idSeed * 0.61)
      * clamp(turbulence * 0.22, 0, 0.24) * groundMotion;
    const gustLoad = !f.onGround
      ? clamp(turbulence * 0.12 + Math.abs(f.vs || 0) * 0.014, 0, 0.42) + gustFlex
      : 0;
    const wingElasticity =
      f.t.cat === 'wide' || f.t.cat === 'jumbo' ? 0.048 :
      f.t.cat === 'narrow' ? 0.036 :
      f.t.cat === 'regional' ? 0.030 :
      f.t.cat === 'turboprop' ? 0.026 :
      f.t.cat === 'bizjet' ? 0.028 : 0.020;
    const groundRoll = f.onGround ? smooth01((f.v - 3) / 24) * 0.10 : 0;
    const loadFactor = f.onGround ? groundRoll : clamp(bankLoad + gustLoad, -0.45, 3.4);
    const flexTarget = f.t.span * wingElasticity * (loadFactor + gustFlex * (f.onGround ? 0.08 : 0));
    st.wingFlex = lerp(st.wingFlex || 0, flexTarget, 1 - Math.exp(-visualDt * 2.8));

    // AI now drives the same condensation state used by the player's aircraft:
    // high angle of attack / turn load, moisture, cold air and cloud proximity.
    const iasKt = Math.max(0, f.v / KT);
    const flightPathAngle = Math.atan2(f.vs || 0, Math.max(25, f.v)) / DEG;
    const alpha = Math.max(0, (f.pitch || 0) - flightPathAngle);
    const highAoA = smooth01(clamp((alpha - 6.5) / 6.5, 0, 1)) * smooth01(clamp((iasKt - 55) / 30, 0, 1));
    const highLoad = smooth01(clamp((loadFactor - 1.15) / 0.65, 0, 1)) * 0.7;
    const humidity = 0.4 + (wx?.cover || 0) * 0.5 + (wx?.precip || 0) * 0.3;
    const coldMoisture = clamp((f.y - 6000 * FT) / (24000 * FT), 0, 1);
    const vaporTarget = (highAoA + highLoad) * humidity * (0.48 + coldMoisture * 0.52);
    st.vapor = (st.vapor || 0) + (clamp(vaporTarget * (f.y < 6000 ? 0.68 : 0.5), 0, 0.62) - (st.vapor || 0)) * Math.min(1, visualDt * 3.5);
    const cloudDensity = this.G.weather?.cloudDensityAt ? this.G.weather.cloudDensityAt(f) : 0;
    st.cloudFlowSpeed = Math.max(0, f.v || 0);
    st.cloudFade = (st.cloudFade || 0) + (clamp(cloudDensity * 1.1, 0, 1) - (st.cloudFade || 0)) * (1 - Math.exp(-visualDt * 2.5));

    const aileronCommand = clamp((f.roll || 0) / 34, -1, 1);
    st.ailL = -aileronCommand * 0.58;
    st.ailR = aileronCommand * 0.58;
    st.elev = clamp(-(f.pitch || 0) / 24, -1, 1);
    st.rudder = clamp((f.yawRate || 0) / 22, -1, 1);
    for (const k of Object.keys(st.lights)) st.lights[k] = !!f.lights[k];
    const visualSteps = Math.max(1, Math.ceil(visualDt / (1 / 30)));
    const visualStep = visualDt / visualSteps;
    for (let i = 0; i < visualSteps; i++) vis.update(visualStep, cam, this.G.t);
  }
  // follow a ground path of points with pure pursuit; returns true when the end is reached
  follow(f, dt, vmax = 9) {
    if (!f.path || f.pi >= f.path.length) return true;
    // round every corner of a new path into an arc so the gear stays on the pavement
    if (f._filleted !== f.path) { const r = filletPath(f.path, f.t, f.x, f.z); f.pi = r.map[f.pi] ?? f.pi; f.path = r.pts; f._filleted = r.pts; f._p0 = { x: f.x, z: f.z }; }
    const pts = f.path;
    // spacing: stop for any aircraft (AI or player) close ahead
    const blocked = this.blockedAhead(f);
    let tgt = pts[f.pi];
    let d = Math.hypot(tgt.x - f.x, tgt.z - f.z);
    while (d < (f.pi === pts.length - 1 ? 0.6 : 6) && f.pi < pts.length - 1) { f.pi++; tgt = pts[f.pi]; d = Math.hypot(tgt.x - f.x, tgt.z - f.z); }
    const last = f.pi === pts.length - 1;
    if (last && f.noStop && d < 8) { f.noStop = false; return true; } // rolling handover to the next path
    // Stop at the hold bar until ATC grants an exclusive runway-crossing clearance.
    if (tgt.rwyEnter && d < 85 && !this.requestRunwayCrossing(f, tgt.rwyEnter, tgt.holdNodeId)) {
      f.v = Math.max(0, f.v - 2.4 * dt);
      f.waitRwy = true;
      return false;
    }
    this.updateRunwayCrossing(f);
    if (!tgt.rwyEnter) f.waitRwy = false;
    // steer from the middle of the wheelbase: on an arc the nose swings out and the mains cut in by
    // about the same small amount, instead of the nose wheel running wide into the grass
    const wb0 = f.t.gear ? f.t.gear.wb : 15;
    const hh = headingVec(f.hdg), refA = wb0 * 0.42;
    const rx = f.x + hh.x * refA, rz = f.z + hh.z * refA;
    // pure-pursuit lookahead point: project onto the current leg, then walk `look` metres along the path
    // (aiming at a far-away waypoint instead would let a small heading error grow into a big offset)
    const look = clamp(f.v * 1.6, 7, 20);
    let la = tgt;
    {
      const p0 = f.pi > 0 ? pts[f.pi - 1] : (f._p0 || tgt);
      const sx = tgt.x - p0.x, sz = tgt.z - p0.z, sl = Math.hypot(sx, sz);
      let rem;
      if (sl > 0.5) {
        const tp = clamp(((rx - p0.x) * sx + (rz - p0.z) * sz) / sl, 0, sl);
        rem = look - (sl - tp);
        if (rem <= 0) la = { x: p0.x + sx / sl * (tp + look), z: p0.z + sz / sl * (tp + look) };
      } else rem = look - d;
      if (rem > 0 && !last) {
        let a = tgt, j = f.pi + 1;
        la = pts[j];
        while (j < pts.length) {
          const b = pts[j]; const bl = Math.hypot(b.x - a.x, b.z - a.z);
          if (bl >= rem) { const k = rem / Math.max(0.01, bl); la = { x: lerp(a.x, b.x, k), z: lerp(a.z, b.z, k) }; break; }
          rem -= bl; a = b; la = b; j++;
        }
      } else if (rem > 0) la = tgt;
    }
    const aheadOfRef = (la.x - rx) * hh.x + (la.z - rz) * hh.z;
    const useRef = aheadOfRef > 3 && f.v > 0.3;
    const want = useRef ? vecHeading(la.x - rx, la.z - rz) : vecHeading(la.x - f.x, la.z - f.z);
    const err = angDiff(f.hdg, want);
    // speed: slow for corners and at the end
    let corner = 0;
    if (!last) { const n = pts[f.pi + 1]; corner = Math.abs(angDiff(vecHeading(tgt.x - f.x, tgt.z - f.z), vecHeading(n.x - tgt.x, n.z - tgt.z))); }
    let vt = vmax;
    if (corner > 25 && d < 60) vt = Math.min(vt, corner > 70 ? 4 : 5.5);
    if (Math.abs(err) > 30) vt = Math.min(vt, 3);
    if (last && !f.noStop) vt = Math.min(vt, Math.sqrt(Math.max(0, d - 0.3) * 1.2) + 0.05);
    if (tgt.slow) vt = Math.min(vt, tgt.slow);
    // slow down ahead of curves (arc radius stored on filleted points): ~1.2 m/s^2 lateral, 1 m/s^2 braking
    {
      let dist = d, prev = tgt;
      for (let j = f.pi; j < pts.length && dist < 140; j++) {
        const q = pts[j]; if (j > f.pi) { dist += Math.hypot(q.x - prev.x, q.z - prev.z); prev = q; }
        if (q.r) vt = Math.min(vt, Math.sqrt(1.2 * q.r + 2 * 1.0 * Math.max(0, dist - 4)));
      }
    }
    if (blocked) vt = 0;
    f.v += clamp(vt - f.v, -1.6 * dt, 0.7 * dt);
    if (f.v < 0) f.v = 0;
    // curvature to the lookahead point (pure pursuit), limited by the nose-wheel geometry; the yaw rate is
    // rate-limited so the aircraft never snaps left/right, and the nose-wheel angle follows the curvature
    const wb = f.t.gear ? f.t.gear.wb : 15;
    const Ld = Math.max(4, useRef ? Math.hypot(la.x - rx, la.z - rz) + refA : Math.hypot(la.x - f.x, la.z - f.z));
    const kMax = Math.tan(60 * DEG) / wb;
    let kappa = clamp((2 * Math.sin(err * DEG)) / Ld, -kMax, kMax);
    if (Math.abs(err) > 90) kappa = Math.sign(err) * kMax;
    const rateT = (f.v * kappa) / DEG; // deg/s (positive = turning right)
    f.yawRate = (f.yawRate || 0) + clamp(rateT - (f.yawRate || 0), -12 * dt, 12 * dt);
    f.hdg = wrap360(f.hdg + f.yawRate * dt);
    const steerT = clamp(Math.atan(wb * kappa) / DEG, -60, 60);
    f.steer = (f.steer || 0) + clamp(steerT - (f.steer || 0), -30 * dt, 30 * dt);
    const h = headingVec(f.hdg);
    f.x += h.x * f.v * dt; f.z += h.z * f.v * dt;
    f.y = groundY(f.x, f.z) + f.gearH - 0.18; f.pitch = 0; f.roll = 0;
    if (last && d < 0.8 && f.v < 0.4) { f.v = 0; return true; }
    return false;
  }
  blockedAhead(f) {
    const ownHeading = headingVec(f.hdg);
    const ownSpeed = Math.max(0, f.v || 0);
    const ownHalfLength = Math.max(8, (f.t.L || 20) * 0.5 + 4);
    const ownHalfSpan = Math.max(8, (f.t.span || 24) * 0.5 + 4);

    // Compare the actual ground footprints as oriented rectangles (nose-tail
    // and wingtip axes), rather than checking only aircraft centre points.
    const overlapsAt = (other, ownTime, otherTime = 0) => {
      const otherHeading = headingVec(other.hdg);
      const ownPos = {
        x: f.x + ownHeading.x * ownSpeed * ownTime,
        z: f.z + ownHeading.z * ownSpeed * ownTime,
      };
      const otherSpeed = Math.max(0, other.v || 0);
      const otherPos = {
        x: other.x + otherHeading.x * otherSpeed * otherTime,
        z: other.z + otherHeading.z * otherSpeed * otherTime,
      };
      const dx = otherPos.x - ownPos.x, dz = otherPos.z - ownPos.z;
      const ownSide = { x: -ownHeading.z, z: ownHeading.x };
      const otherSide = { x: -otherHeading.z, z: otherHeading.x };
      const otherHalfLength = Math.max(8, (other.t?.L || 20) * 0.5 + 4);
      const otherHalfSpan = Math.max(8, (other.t?.span || 24) * 0.5 + 4);
      const axes = [ownHeading, ownSide, otherHeading, otherSide];
      for (const axis of axes) {
        const distance = Math.abs(dx * axis.x + dz * axis.z);
        const ownRadius = ownHalfLength * Math.abs(ownHeading.x * axis.x + ownHeading.z * axis.z)
          + ownHalfSpan * Math.abs(ownSide.x * axis.x + ownSide.z * axis.z);
        const otherRadius = otherHalfLength * Math.abs(otherHeading.x * axis.x + otherHeading.z * axis.z)
          + otherHalfSpan * Math.abs(otherSide.x * axis.x + otherSide.z * axis.z);
        if (distance > ownRadius + otherRadius) return false;
      }
      return true;
    };
    const conflictsWith = (other, moving) => {
      const dx = other.x - f.x, dz = other.z - f.z;
      const reach = ownHalfLength + ownHalfSpan
        + Math.max(8, (other.t?.L || 20) * 0.5 + (other.t?.span || 24) * 0.5)
        + ownSpeed * 8 + (moving ? Math.max(0, other.v || 0) * 8 : 0) + 20;
      if (dx * dx + dz * dz > reach * reach) return false;
      const otherHeading = headingVec(other.hdg);
      const otherSpeed = moving ? Math.max(0, other.v || 0) : 0;
      const rvx = ownHeading.x * ownSpeed - otherHeading.x * otherSpeed;
      const rvz = ownHeading.z * ownSpeed - otherHeading.z * otherSpeed;
      const vv = rvx * rvx + rvz * rvz;
      const closest = vv > 0.04
        ? clamp(-((dx * rvx) + (dz * rvz)) / vv, 0, 8)
        : 0;
      const times = [0, closest, clamp(closest - 0.6, 0, 8), clamp(closest + 0.6, 0, 8)];
      for (const time of times) {
        if (overlapsAt(other, time, moving ? time : 0)) return true;
      }
      return false;
    };

    const ownId = Number(String(f.id || '').replace(/\D/g, '')) || 0;
    for (const other of this.flights) {
      if (other === f || !other.onGround || other.dead) continue;
      const moving = ['taxiOut', 'taxiIn', 'exit', 'lineup', 'holdShort', 'takeoffRoll', 'pushback'].includes(other.state);
      // At a crossing conflict, only the higher sequence-numbered aircraft
      // yields. This avoids both aircraft stopping nose-to-nose forever.
      if (moving) {
        const dx = other.x - f.x, dz = other.z - f.z;
        const otherId = Number(String(other.id || '').replace(/\D/g, '')) || 0;
        const otherHeading = headingVec(other.hdg);
        const headingDot = otherHeading.x * ownHeading.x + otherHeading.z * ownHeading.z;
        const forward = dx * ownHeading.x + dz * ownHeading.z;
        if (headingDot < 0.75 && ownId < otherId) continue;
        // A same-direction aircraft ahead still has right of way regardless
        // of its sequence number; followers maintain nose-to-tail spacing.
        if (headingDot >= 0.75 && forward <= 0) continue;
      }
      // Parked aircraft, aircraft waiting for clearance and moving traffic all
      // occupy real stand/taxiway space and must be treated as obstacles.
      if (conflictsWith(other, moving)) return true;
    }

    const player = this.G.player;
    if (player && player.fm?.onGround && player.t) {
      const obstacle = {
        x: player.fm.pos.x,
        z: player.fm.pos.z,
        hdg: player.fm.heading,
        v: 0,
        t: player.t,
      };
      if (conflictsWith(obstacle, false)) return true;
    }
    return false;
  }
  // convert graph nodes to ground path points; marks points where a runway is entered
  nodesToPts(ap, nodes) {
    const pts = [];
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i]; const p = { x: n.x, z: n.z, id: n.id, kind: n.kind };
      if (n.kind === 'runway' && i > 0 && nodes[i - 1].kind !== 'runway') {
        p.rwyEnter = ap.runways.find((r) => r.id === n.rwy);
        if (nodes[i - 1].kind === 'hold') p.holdNodeId = nodes[i - 1].id;
      }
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
  runwayApproachBusy(ap, rw, ignoreFlight = null) {
    const phases = new Set(['descent', 'arrive', 'final', 'flare', 'hold', 'goAround']);
    return this.flights.some((f) => f !== ignoreFlight
      && f.ap === ap && f.rw === rw && phases.has(f.state)
      && Math.hypot(f.x - rw.center.x, f.z - rw.center.z) < 36000);
  }
  selectRunway(ap, aircraft, operation = 'arrival', ignoreFlight = null) {
    const wx = this.G.weather.sample(ap.x, ap.z);
    return bestRunwayEnd(ap, wx.windDir, wx.windSpd, aircraft, {
      operation,
      unavailable: (rw) => this.runwayBusy(ap, rw, ignoreFlight?.id)
        || this.playerOnRunway(ap, rw)
        || this.arrivalClose(ap, rw, 8)
        || this.runwayApproachBusy(ap, rw, ignoreFlight),
    });
  }

  // ---------------------------------------------------------------- state machine
  step(f, dt) {
    const G = this.G;
    switch (f.state) {
      case 'parked': {
        f.timer -= dt;
        // the player has come close: bring this aircraft's ground services in (already set up)
        if (!f.client && f.gate && (f._svcChk = (f._svcChk || 0) - dt) <= 0) { f._svcChk = 5; f.registerGround(false); }
        if (f.client && f.timer > 60 && f.timer < 75 && !f._prep) { f._prep = true; G.ground.aiPrepare(f.id); }
        if (f.timer <= 0) {
          if (f.client && !G.ground.aiReady(f.id)) {
            f._serviceWait = (f._serviceWait || 0) + dt;
            if (f._serviceWait < 120) { f.timer = 10; break; }
            G.ground.aiRemove(f.id); f.client = null; f._serviceWait = 0;
          }
          if (!f.dest || f.dest === f.ap) f.dest = this.pickDest(f.ap, f.typeId, f.al);
          f.state = 'clearance'; f.timer = 6 + R() * 6; f._prep = false;
          f.say('clearance');
        }
        break;
      }
      case 'clearance': {
        f.timer -= dt;
        if (f.timer <= 0) {
          if (f.client && !f._prepD) { f._prepD = true; G.ground.aiPrepare(f.id); f.timer = 30; break; }
          if (f.client && !G.ground.aiReady(f.id)) {
            f._departureServiceWait = (f._departureServiceWait || 0) + dt;
            if (f._departureServiceWait < 90) { f.timer = 5; break; }
            G.ground.aiRemove(f.id); f.client = null; f._departureServiceWait = 0;
          }
          f._departureServiceWait = 0;
          f._prepD = false;
          const r = this.selectRunway(f.ap, f.t, 'departure', f); f.depRw = r;
          const position = this.enqueueDeparture(f);
          if (position > 1) {
            f.state = 'departureQueue'; f.timer = 0;
            f.say('queue', { position });
          } else this.beginDeparturePush(f);
        }
        break;
      }
      case 'departureQueue': {
        // Aircraft wait at their stand until first in sequence, avoiding a crowd at one hold point.
        f.n1T = 21;
        if (this.isDepartureQueueLead(f)) this.beginDeparturePush(f);
        break;
      }
      case 'pushback': {
        f.timer += dt;
        if (f.pushAnim) {
          const A = f.pushAnim; A.t = Math.min(1, A.t + dt / 50);
          const m = smooth01(A.t / 0.75), r = smooth01((A.t - 0.45) / 0.55);
          const px = f.x, pz = f.z;
          f.x = lerp(A.x0, A.x1, m); f.z = lerp(A.z0, A.z1, m); f.hdg = wrap360(A.h0 + angDiff(A.h0, A.h1) * r);
          f.v = 0; f.y = groundY(f.x, f.z) + f.gearH - 0.18; f.steer = clamp(angDiff(A.h0, A.h1) * (r > 0 && r < 1 ? 0.6 : 0), -60, 60);
          void px; void pz;
          if (A.t >= 1) { f.pushAnim = null; f.pushDone = true; f.steer = 0; f.yawRate = 0; }
        }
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
          const r = f.depRw || this.selectRunway(f.ap, f.t, 'departure', f); f.depRw = r;
          const hold = holdNodeForEnd(f.ap, r.rw, r.endIdx);
          const start = this.nearestNode(f.ap, f.x, f.z, ['lane', 'twy'], f.hdg);
          const tp = hold && start ? taxiPath(f.ap, start.id, hold.id) : null;
          if (!tp) { this.releaseDepartureQueue(f); f.dead = !f.client; f.state = 'parkedWait'; break; }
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
          // Vary the runway entry point slightly while preserving a safe takeoff distance.
          const runwayStart = clamp(95 + (f.takeoffPerf - 1) * 260 + R() * 95, 70, 230);
          f.takeoffStartAlong = runwayStart;
          f.path = [{ x: e.thr.x + u.x * runwayStart, z: e.thr.z + u.z * runwayStart, slow: 4 }, { x: e.thr.x + u.x * (runwayStart + 55), z: e.thr.z + u.z * (runwayStart + 55), slow: 3 }];
          f.pi = 0; f.rwU = u; f.state = 'lineup'; this.setLights(f, 'rwy');
          this.setStopBar(f.ap, f.holdNode?.id, false);
          this.releaseDepartureQueue(f);
          f.say('lineup', { rw: r.end.name });
        }
        break;
      }
      case 'lineup': {
        if (this.follow(f, dt, 5)) {
          f.state = 'takeoffRoll'; f.timer = 0; f.say('takeoff', { rw: f.depRw.end.name }); f.hdg = f.depRw.end.hdg;
          this.setStopBar(f.ap, f.holdNode?.id, true);
        }
        break;
      }
      case 'takeoffRoll': {
        f.timer += dt; f.n1T = f.timer < 3 ? 50 : 95;
        if (f.timer < 3) break;
        const e = f.depRw.end; f.hdg = wrap360(f.hdg + clamp(angDiff(f.hdg, e.hdg), -1, 1) * dt);
        // stay on centreline
        const dx = f.x - e.thr.x, dz = f.z - e.thr.z; const cross = dx * -f.rwU.z + dz * f.rwU.x;
        f.hdg = wrap360(e.hdg - clamp(cross * 0.8, -3, 3));
        // Use each airframe's thrust-to-weight ratio instead of one universal runway acceleration.
        const accel = takeoffAcceleration(f);
        f.v += (accel - f.v * (isHeavy(f.t) ? 0.0032 : 0.0038)) * dt;
        const h = headingVec(f.hdg); f.x += h.x * f.v * dt; f.z += h.z * f.v * dt;
        f.y = groundY(f.x, f.z) + f.gearH - 0.18;
        // Begin rotation at VR and complete the pitch-up without delaying
        // liftoff by accelerating several extra knots with the nose flat.
        const rotateSpeed = f.vr + (f.rotateVariation || 0) * KT;
        if (f.v >= rotateSpeed) f.pitch = Math.min(7.2, f.pitch + 4.0 * dt);
        if (f.v > rotateSpeed + 3 * KT && f.pitch > 6.5) {
          f.state = 'climb'; f.onGround = false; f.steer = 0; f.yawRate = 0; f.depAp = f.ap; f.cruiseAlt = this.cruiseAltFor(f); f.timer = 0; f.vs = 0.5;
          f.ap = f.dest; this.arrivalSetup(f); f.patAlt = f.ap.elev + 2500 * FT;
        }
        break;
      }
      case 'climb': case 'cruise': case 'descent': case 'arrive': case 'hold': case 'final': case 'flare': case 'goAround':
        this.stepAir(f, dt); break;
      case 'rollout': {
        f.timer += dt;
        f.rev = f.v > 60 * KT ? 1 : 0; f.spoilers = f.v > 20 * KT ? 1 : 0;
        f.n1T = f.rev ? 70 : 22;
        f.pitch = f.timer < 1.2 ? f.pitch : Math.max(0, f.pitch - 1.6 * dt); f.roll = 0; // mains first, then lower the nose
        const e = f.arrRw.end; const u = f.rwU; const rw = f.arrRw.rw;
        const dx = f.x - e.thr.x, dz = f.z - e.thr.z; const along = dx * u.x + dz * u.z; const cross = dx * -u.z + dz * u.x;
        const alongOf = (n) => (n.x - e.thr.x) * u.x + (n.z - e.thr.z) * u.z;
        // pick the first exit we can comfortably slow down for (to ~10 m/s with ~2 m/s^2)
        if (!f.exitN && f.v < 45) {
          const need = Math.max(0, (f.v * f.v - 100) / 4) + 40;
          let best = null;
          for (const rn of rw.nodes) { const a2 = alongOf(rn); if (a2 > along + need && (!best || a2 < alongOf(best))) best = rn; }
          f.exitN = best || rw.nodes.reduce((bb, n) => (alongOf(n) > alongOf(bb) ? n : bb));
        }
        let vt = 9;
        if (f.exitN) { const rem = alongOf(f.exitN) - along; vt = Math.max(9, Math.sqrt(Math.max(0, 81 + 2 * 1.8 * (rem - 75)))); vt = Math.min(vt, 21); }
        const dec = f.v > 25 ? 2.4 : 1.8;
        f.v = f.v > vt ? Math.max(vt, f.v - dec * dt) : Math.min(vt, f.v + 0.6 * dt);
        f.hdg = wrap360(e.hdg - clamp(cross * 0.6, -3, 3));
        const h = headingVec(f.hdg); f.x += h.x * f.v * dt; f.z += h.z * f.v * dt; f.y = groundY(f.x, f.z) + f.gearH - 0.18;
        // Commit to the selected exit before the aircraft passes it. The old
        // ordering cleared an exit inside 35 m before the <75 m turnoff test,
        // so aircraft could repeatedly skip every exit and roll to the runway end.
        const exitRemaining = f.exitN ? alongOf(f.exitN) - along : Infinity;
        if (f.exitN && exitRemaining < 82) {
          const exitN = f.exitN; f.exitN = null;
          const holds = f.ap.nodes.filter((n) => n.kind === 'hold' && n.rwy === rw.id);
          const hold = holds.find((n) => n.station === exitN.station && (rw !== f.ap.runways[0] || n.v >= 0))
            || holds.find((n) => n.station === exitN.station)
            || holds.reduce((best, n) => !best || Math.hypot(n.x - exitN.x, n.z - exitN.z) < Math.hypot(best.x - exitN.x, best.z - exitN.z) ? n : best, null);
          if (hold) {
            f.path = [{ x: exitN.x - u.x * 30, z: exitN.z - u.z * 30, slow: 8 }, { x: exitN.x, z: exitN.z, slow: 7 }, { x: hold.x, z: hold.z, slow: 7 }];
            f.pi = 0; f._filleted = null; f.state = 'exit'; f.rev = 0; f.exitHold = hold; f.noStop = true;
          } else {
            // No graph hold node: take the aircraft off the runway edge and
            // release the runway lock instead of leaving it rolling forever.
            const side = cross >= 0 ? 1 : -1;
            const tx = -u.z * side, tz = u.x * side;
            f.path = [{ x: exitN.x, z: exitN.z, slow: 6 }, { x: exitN.x + tx * (rw.width / 2 + 28), z: exitN.z + tz * (rw.width / 2 + 28), slow: 5 }];
            f.pi = 0; f._filleted = null; f.state = 'exit'; f.rev = 0;
            f.exitHold = this.nearestNode(f.ap, exitN.x + tx * (rw.width / 2 + 28), exitN.z + tz * (rw.width / 2 + 28), ['twy', 'lane']) || exitN;
            f.noStop = true;
          }
        } else if (f.exitN && exitRemaining < -35) {
          f.exitN = null; // genuinely passed an unusable exit; select the next one
        }
        break;
      }
      case 'exit': {
        f.n1T = 22; f.spoilers = 0;
        if (f.lock) {
          // runway vacated as soon as the whole aircraft is clear of the runway edge
          const e = f.arrRw.end, u = f.rwU; const cr = Math.abs((f.x - e.thr.x) * -u.z + (f.z - e.thr.z) * u.x);
          if (cr > f.arrRw.rw.width / 2 + f.t.span / 2 + 5) this.unlock(f);
        }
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
          f.timer = 600 + R() * 600; f.dest = this.pickDest(f.ap, f.typeId, f.al);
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
    const remote = free.filter((g) => g.remote);
    const terminal = free.filter((g) => !g.remote);
    // Give some arrivals a bus gate so the remote apron is part of normal operations.
    const pool = remote.length && terminal.length && R() < 0.28 ? remote : terminal.length ? terminal : remote;
    pool.sort((a, b) => (b.jetbridge - a.jetbridge) || (Math.abs(a.u) - Math.abs(b.u)));
    return pool[Math.floor(R() * Math.min(3, pool.length))];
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
    // ~1,000 ft of cruise altitude per 1.5 km of trip, between 8,000 ft and the type's ceiling
    const cap = Math.min(GA_CRUISE[f.t.id] || (f.t.cat === 'turboprop' ? (f.t.id === 'DHC6' ? 12000 : 24000) : f.t.cat === 'bizjet' ? 45000 : 37000), f.t.ceiling || 37000);
    const ft = clamp(Math.round(d / 1500) * 1000, Math.min(8000, cap), cap);
    return ft * FT;
  }
  // runway-frame helpers: along = metres before the threshold on the approach side, cross = metres right of centreline
  rwFrame(f, x, z) {
    const e = f.arrRw.end, u = f.rwU;
    const dx = x - e.thr.x, dz = z - e.thr.z;
    return { along: -(dx * u.x + dz * u.z), cross: dx * -u.z + dz * u.x };
  }
  rwPoint(f, along, cross) {
    const e = f.arrRw.end, u = f.rwU;
    return { x: e.thr.x - u.x * along - u.z * cross, z: e.thr.z - u.z * along + u.x * cross, local: true };
  }
  // Choose the side of the arrival pattern with the clearest terrain corridor.
  // Airport specs can explicitly set approachSide; otherwise sample both sides of
  // the runway and prefer the lower surrounding terrain, retaining current-side bias on ties.
  chooseApproachSide(f, cross = 0) {
    const ap = f.ap;
    if (ap.approachSide === 1 || ap.approachSide === -1) return ap.approachSide;
    const offsets = isComplexArrivalFeature(ap.approachFeature)
      ? [9000, 8200, 6800, 5200, 3600] : ap.size === 'small' ? [4200, 5200, 4200] : [6500, 7600, 6500];
    const stations = offsets.length === 5 ? [30000, 22000, 15000, 9000, 5000] : [22000, 16500, 11500];
    const score = (side) => {
      let total = 0;
      for (let i = 0; i < stations.length; i++) {
        const p = this.rwPoint(f, stations[i], side * offsets[i]);
        const terrain = groundY(p.x, p.z);
        total += Math.max(0, terrain - ap.elev - 80);
        // Prefer a side with a broad, continuously descending corridor, not just
        // one low point close to the airport.
        if (i > 0) {
          const prev = this.rwPoint(f, stations[i - 1], side * offsets[i - 1]);
          total += Math.max(0, terrain - groundY(prev.x, prev.z) - 180) * 1.8;
        }
      }
      return total / stations.length;
    };
    const left = score(-1), right = score(1);
    return choosePatternSide(left, right, cross, f.id);
  }

  // Select the runway from wind, aircraft performance and traffic, then build
  // an arrival that resembles a managed STAR -> downwind/base -> final sequence.
  arrivalSetup(f) {
    const ap = f.ap;
    const r = this.selectRunway(ap, f.t, 'arrival', f);
    if (!r) { f.dead = true; return; }
    const rw = r.rw, endIdx = r.endIdx;
    const end = rw.ends[endIdx];
    f.arrRw = { rw, end, endIdx }; f.rw = rw;
    f.rwU = { x: (end.far.x - end.thr.x) / rw.len, z: (end.far.z - end.thr.z) / rw.len };
    const terrainApproach = isComplexArrivalFeature(ap.approachFeature);
    const patternFt = terrainApproach ? (['mountain', 'cliff', 'mesa', 'fjord'].includes(ap.approachFeature) ? 5200 : 4300) : ap.size === 'hub' ? 3000 : ap.size === 'small' ? 2000 : 2500;
    f.patAlt = ap.elev + patternFt * FT;
    f.approachSide = this.chooseApproachSide(f, this.rwFrame(f, f.x, f.z).cross);
    f.approachProfile = ap.approachFeature || 'standard';
    this.planPattern(f);
  }
  planPattern(f) {
    const { along, cross } = this.rwFrame(f, f.x, f.z);
    const side = this.chooseApproachSide(f, cross);
    f.approachSide = side;
    const mountainProfile = isComplexArrivalFeature(f.approachProfile);
    const routeSpread = f.routeSpread || (f.routeSpread = 0.88 + Math.random() * 0.24);
    const offset = (mountainProfile ? (isHeavy(f.t) ? 10500 : 8200) : f.ap.size === 'small' ? 4800 : isHeavy(f.t) ? 8200 : 6800) * routeSpread;
    const wps = [];
    if (mountainProfile) {
      // Terrain-aware arrival: stay high and wide around the ridge, then make
      // a deliberate base-to-final turn only after reaching the clear side.
      wps.push({ ...this.rwPoint(f, 30000, side * offset), name: 'RIDGE-IAF' });
      wps.push({ ...this.rwPoint(f, 20500, side * offset * 0.92), name: 'RIDGE-DOWNWIND' });
      wps.push({ ...this.rwPoint(f, 12800, side * offset * 0.78), name: 'TERRAIN-BASE' });
      wps.push({ ...this.rwPoint(f, 8500, side * 3600), name: 'VALLEY-ENTRY' });
      wps.push({ ...this.rwPoint(f, 6000, side * 900), name: 'LATE-INTERCEPT' });
      wps.push({ ...this.rwPoint(f, 3400, 0), name: 'FAF' });
      f.wps = wps; f.wpi = 0; return;
    }

    // Long, well-aligned arrivals use an extended centreline transition.
    if (along > 30000 && Math.abs(cross) < Math.max(9000, along * 0.34)) {
      const iafAlong = clamp(along - (7600 + Math.random() * 4200), 20000, 44000);
      wps.push({ ...this.rwPoint(f, iafAlong, clamp(cross * 0.25, -3000, 3000)), name: 'IAF' });
      wps.push({ ...this.rwPoint(f, 16000, 0), name: 'IF' });
      wps.push({ ...this.rwPoint(f, 8500, 0), name: 'FAF' });
    } else {
      // Build a predictable arrival-side sequence. The first fix is moved ahead
      // of the aircraft if it is already near the field (e.g. after a go-around).
      const iafAlong = clamp(Math.max(along + 2600 + Math.random() * 2200, 23000 + Math.random() * 5000), 20000, 40000);
      wps.push({ ...this.rwPoint(f, iafAlong, side * offset), name: 'IAF' });
      wps.push({ ...this.rwPoint(f, 22000, side * offset), name: 'DOWNWIND' });
      wps.push({ ...this.rwPoint(f, 16000, side * offset * 0.68), name: 'BASE' });
      wps.push({ ...this.rwPoint(f, 11200, side * offset * 0.25), name: 'INTERCEPT' });
      wps.push({ ...this.rwPoint(f, 7500, 0), name: 'FAF' });
    }
    f.wps = wps;
    f.wpi = 0;
  }
  distToGo(f) {
    if (!f.wps) return apDist(f, f.ap);
    let d = 0, point = { x: f.x, z: f.z };
    for (let i = f.wpi; i < f.wps.length; i++) {
      const w = f.wps[i]; d += navigationDistance(point, w); point = w;
    }
    d += navigationDistance(point, f.arrRw.end.thr);
    return d;
  }
  // lateral guidance along the waypoint list; returns the heading to fly and true when the list is finished
  navWps(f) {
    let w = f.wps[f.wpi];
    while (w) {
      const current = { x: f.x, z: f.z };
      const d = navigationDistance(current, w);
      const brg = navigationBearing(current, w);
      // Turn anticipation uses geodesic bearings on global legs and retains
      // the exact runway-frame course for the final runway segment.
      const next = f.wps[f.wpi + 1];
      const nextBrg = next ? navigationBearing(w, next) : f.arrRw.end.hdg;
      const nextLegDistance = next
        ? navigationDistance(w, next)
        : navigationDistance(w, f.arrRw.end.thr);
      const turnBank = isHeavy(f.t) ? 20 : f.t.cat === 'ga' ? 22 : f.t.cat === 'turboprop' ? 24 : 27;
      const lead = turnLeadDistance(f.v, turnBank, angDiff(brg, nextBrg), nextLegDistance, w.name);
      const precisionFix = ['INTERCEPT', 'LATE-INTERCEPT', 'TERRAIN-BASE', 'VALLEY-ENTRY', 'IF', 'FAF'].includes(w.name);
      const previous = f.wpi > 0 ? f.wps[f.wpi - 1] : null;
      // Advance when the aircraft crosses the fix's inbound course, not only
      // when it gets within a tiny radius of the waypoint. Otherwise a wide
      // pass can make the AI orbit the missed point indefinitely.
      const localApproach = d <= 85000;
      const latitudeScale = localApproach ? 1 : Math.max(0.22, Math.cos(f.z / EARTH_RADIUS));
      const localPoint = (point) => ({ x: point.x * latitudeScale, z: point.z });
      const passedFix = waypointPassed(
        previous ? localPoint(previous) : null, localPoint(w), localPoint({ x: f.x, z: f.z }),
        precisionFix ? 9000 : 14000, Math.max(120, lead * 0.25)
      );
      const firstFixBehind = !previous && d < 14000
        && Math.abs(angDiff(f.hdg, brg)) > 105;
      const missedFixDistance = precisionFix ? 4200 : 8000;
      if (passedFix || firstFixBehind || d < lead
          || (d < missedFixDistance && Math.abs(angDiff(f.hdg, brg)) > 105)) {
        f.wpi++; w = f.wps[f.wpi]; continue;
      }
      return { hdg: brg, done: false };
    }
    return { hdg: f.arrRw.end.hdg, done: true };
  }
  stepAir(f, dt) {
    f.onGround = false;
    const ap = f.ap;
    let tgtHdg = f.hdg, tgtAlt = f.y, tgtSpd = f.v, vsUp = 12, vsDn = 9, maxBank = 25;
    const apAgl = f.y - ap.elev;
    const isTP = f.t.cat === 'turboprop' || f.t.cat === 'ga';
    const ga = f.t.cat === 'ga' ? (f.t.vmo < 210 ? 0.3 : 0.55) : 1; // GA climbs and descends gently
    f.timer += dt;
    if (f.state === 'climb' || f.state === 'cruise') {
      if (f.ap !== f.dest || !f.arrRw) { f.ap = f.dest; this.arrivalSetup(f); }
      const depElev = f.depAp ? f.depAp.elev : f.ap.elev;
      const agl = f.y - depElev;
      // initial climb: runway heading to 1,500 ft, V2 + 15 to 1,000 ft, then accelerate
      if (f.depRw && agl < 1500 * FT) { tgtHdg = f.depRw.end.hdg; maxBank = 5; } else tgtHdg = this.navWps(f).hdg;
      tgtAlt = f.cruiseAlt || 20000 * FT;
      tgtSpd = (f.y < 10000 * FT ? 250 : 290) * KT; if (isTP) tgtSpd = Math.min(tgtSpd, 230 * KT);
      const initialClimbMargin = f.t.cat === 'ga' ? 18 : f.t.cat === 'turboprop' ? 22 : isHeavy(f.t) ? 28 : 25;
      if (agl < 1000 * FT) tgtSpd = Math.min(tgtSpd, f.vr + initialClimbMargin * KT);
      else if (agl < 3000 * FT) tgtSpd = Math.min(tgtSpd, 210 * KT);
      // Climb rate scales with airframe class, available thrust and altitude.
      vsUp = climbCapability(f, f.y) * ga;
      if (isTP) vsUp = Math.min(vsUp, f.t.cat === 'ga' ? 4.8 : 7.8);
      if (agl > 50 * FT) f.gear = 0;
      if (agl > 1200 * FT) f.flaps = Math.max(0, f.flaps - 0.05 * dt);
      if (f.lock && (f.timer > 14 || agl > 400 * FT)) { this.unlock(f); f.say('departure'); } // runway free once we're airborne and clear
      if (f.state === 'climb' && Math.abs(f.y - tgtAlt) < 30) f.state = 'cruise';
      // top of descent: a 3 degree path down to pattern altitude plus room to slow down
      const dTogo = this.distToGo(f);
      const need = (f.y - f.patAlt) / Math.tan(3 * DEG) + 12000;
      if (agl > 1500 * FT && dTogo < need) { f.state = 'descent'; f.say('descent'); }
      this.setLights(f, 'air');
    } else if (f.state === 'descent' || f.state === 'arrive') {
      if (!f.arrRw || !f.wps) this.arrivalSetup(f);
      const nav = this.navWps(f);
      tgtHdg = nav.hdg;
      const dTogo = this.distToGo(f);
      // Follow a managed three-degree path to the pattern altitude, then reduce
      // speed according to aircraft class rather than sending every aircraft to 180 kt.
      const prof = f.patAlt + Math.max(0, dTogo - 16000) * Math.tan(3 * DEG);
      tgtAlt = Math.min(f.y + 50, prof);
      const vref = this.t2vapp(f) * KT;
      const approachCruiseKt = f.t.cat === 'ga' ? Math.min(125, f.t.vref + 45)
        : f.t.cat === 'turboprop' ? Math.min(185, f.t.vref + 65)
          : isHeavy(f.t) ? 215 : f.t.cat === 'bizjet' ? 205 : 220;
      const approachCruise = Math.max(vref + 12 * KT, approachCruiseKt * KT);
      tgtSpd = f.y > 10500 * FT ? Math.min(280 * KT, approachCruise + 55 * KT)
        : dTogo > 35000 ? approachCruise + 35 * KT
          : dTogo > 24000 ? approachCruise + 12 * KT : approachCruise;
      if (isTP) tgtSpd = Math.min(tgtSpd, 205 * KT);
      vsDn = (f.y - prof > 300 ? 17 : 12) * Math.max(0.5, ga);
      f.spoilers = f.y - prof > 450 ? 0.6 : 0;
      if (f.state === 'descent' && dTogo < 45000) { f.state = 'arrive'; f.say('approach'); }
      if (dTogo < 30000) f.flaps = Math.max(f.flaps, 0.2);
      if (f.wps[f.wpi] && ['BASE', 'INTERCEPT', 'TERRAIN-BASE', 'VALLEY-ENTRY'].includes(f.wps[f.wpi].name)) f.flaps = Math.max(f.flaps, 0.4);

      const { along, cross } = this.rwFrame(f, f.x, f.z);
      // Capture the localizer while there is still distance to correct the
      // vertical path; being high at the FAF alone should not force a full orbit.
      const activeFix = f.wps[f.wpi]?.name;
      const onInterceptLeg = ['INTERCEPT', 'LATE-INTERCEPT', 'IF', 'FAF'].includes(activeFix);
      const captureRange = onInterceptLeg ? 42000 : 30000;
      const captureCrossLimit = onInterceptLeg
        ? Math.max(9000, f.arrRw.rw.width * 7)
        : Math.max(2600, f.arrRw.rw.width * 4);
      const captureHeadingLimit = onInterceptLeg ? 95 : 70;
      const localizerCapture = along > 6500 && along < captureRange
        && Math.abs(cross) < captureCrossLimit
        && Math.abs(angDiff(f.hdg, f.arrRw.end.hdg)) < captureHeadingLimit;
      if (nav.done || localizerCapture) {
        // Do not announce final until the aircraft is genuinely close to the
        // centreline and within 12 degrees of runway heading.
        const aligned = along > 2800 && along < 28000
          && isRunwayAligned(cross, angDiff(f.hdg, f.arrRw.end.hdg), f.arrRw.rw.width);
        const trafficGap = this.gapAhead(f, along);
        // Keep the aircraft on the published approach and reduce speed behind
        // traffic; do not create an endless 360-degree hold.
        if (trafficGap < 4200 && along > 6500) {
          tgtSpd = Math.min(tgtSpd, vref + 8 * KT);
          tgtHdg = localizerInterceptHeading(f.arrRw.end.hdg, cross, along, 1.65, 1300);
        }
        if (!aligned && along < 3000) {
          this.goAround(f);
          return;
        } else if (!aligned) {
          // Continue a controlled localizer intercept until established.
          tgtHdg = localizerInterceptHeading(f.arrRw.end.hdg, cross, along, 1.65, 1300);
        } else {
          f.state = 'final'; f.gsCap = false; f.timer = 0; f.say('final', { rw: f.arrRw.end.name });
        }
      }
      this.setLights(f, 'air');
    } else if (f.state === 'hold') {
      // Legacy/queued holds rejoin the arrival route immediately. Do not keep
      // the aircraft in a continuous 40-degree heading chase that creates a circle.
      f.state = 'arrive';
      f.holdT = 0;
      f.patAlt = Math.min(f.patAlt || ap.elev + 3000 * FT, Math.max(ap.elev + 1800 * FT, f.y - 1200 * FT));
      this.planPattern(f);
      tgtHdg = this.navWps(f).hdg;
      tgtSpd = Math.max(this.t2vapp(f) * 1.25 * KT, 145 * KT);
      tgtAlt = Math.max(f.patAlt, ap.elev + 1800 * FT);
      vsDn = 12;
      f.spoilers = 0;
    } else if (f.state === 'goAround') {
      const e = f.arrRw.end;
      const missedSide = f.approachSide || 1;
      const missedHeading = wrap360(e.hdg + missedSide * 18);
      tgtHdg = apAgl < 1500 * FT ? e.hdg : missedHeading;
      tgtAlt = ap.elev + 3000 * FT;
      tgtSpd = Math.max(f.v, f.vref + 25 * KT);
      vsUp = 10; maxBank = apAgl < 400 * FT ? 3 : 25; f.spoilers = 0; f.rev = 0;
      if (apAgl > 200 * FT) f.gear = 0;
      if (apAgl > 800 * FT) f.flaps = Math.max(0.4, f.flaps - 0.1 * dt);
      if (f.y > ap.elev + 2700 * FT) {
        f.state = 'arrive';
        f.patAlt = Math.max(f.patAlt || ap.elev, ap.elev + 3000 * FT);
        this.planPattern(f);
      }
      this.setLights(f, 'air');
    } else if (f.state === 'final' || f.state === 'flare') {
      const e = f.arrRw.end; const u = f.rwU;
      const { along, cross } = this.rwFrame(f, f.x, f.z);
      f.distThr = along;
      const gy = groundY(f.x, f.z) + f.gearH - 0.18;
      const hRw = f.y - gy;
      // Localizer capture is based on the angular displacement to the centreline.
      // This avoids very aggressive heading swings when the aircraft is still far out.
      tgtHdg = localizerInterceptHeading(e.hdg, cross, along, along < 3000 ? 1.55 : 1.65, 1300);
      maxBank = hRw < 60 ? 4 : hRw < 300 ? 12 : 25;
      // glideslope: 3 degrees to a 50 ft threshold crossing; captured from below
      const gsAlt = ap.elev + Math.max(0, along) * Math.tan(3 * DEG) + 15;
      if (!f.gsCap && f.y >= gsAlt - 15) { f.gsCap = true; f.gear = 1; }
      const vapp = this.t2vapp(f) * KT;
      const wx = this.G.weather?.sample(f.x, f.z);
      const windNow = this.G.weather?.windAt ? this.G.weather.windAt(f.x, f.y, f.z, this._wind) : this._wind.set(0, 0, 0);
      const runwayTrack = headingVec(e.hdg);
      const crosswindKt = Math.abs(windNow.x * -runwayTrack.z + windNow.z * runwayTrack.x) / KT;
      const crosswindLimit = f.t.cat === 'ga' ? 12 : f.t.cat === 'turboprop' ? 20 : f.t.cat === 'regional' ? 25 : isHeavy(f.t) ? 35 : f.t.cat === 'wide' ? 32 : 30;
      const shear = this.G.weather?.windShearAt ? this.G.weather.windShearAt(f.x, f.y, f.z) : 0;
      const visMinimum = f.arrRw.end.ils ? 550 : 1500;
      const lowVisAtMinimums = wx && wx.vis < visMinimum && hRw < 1000 * FT;
      const excessiveCrosswind = crosswindKt > crosswindLimit;
      const severeShear = shear > (f.t.cat === 'ga' ? 9 : 13);
      if (f.state === 'final' && (lowVisAtMinimums || excessiveCrosswind || (severeShear && hRw < 1500 * FT))) {
        f.goAroundReason = lowVisAtMinimums ? 'visibility below approach minimums' : excessiveCrosswind ? 'crosswind exceeds aircraft limit' : 'wind shear';
        this.goAround(f); return;
      }
      const finalAddKt = f.t.cat === 'ga' ? 18
        : f.t.cat === 'turboprop' ? 30
          : isHeavy(f.t) ? 48 : f.t.cat === 'bizjet' ? 38 : 42;
      const finalFast = Math.max(vapp + 8 * KT, Math.min(vapp + finalAddKt * KT, 215 * KT));
      tgtSpd = along > 12000 ? finalFast
        : along > 7000 ? lerp(vapp + 8 * KT, finalFast, (along - 7000) / 5000)
          : vapp;
      if (along < 13000) f.gear = 1;
      f.flaps = Math.max(f.flaps, along < 7000 ? 1 : f.gsCap ? 0.65 : 0.4);
      f.spoilers = 0;
      this.setLights(f, 'rwy');
      // Spacing on final is handled with speed control; avoid orbiting the arrival.
      const gap = this.gapAhead(f, along);
      if (gap < 9000) tgtSpd = Math.min(tgtSpd, vapp);
      if (gap < 5000) tgtSpd = Math.min(tgtSpd, vapp + 4 * KT);
      if (along < 4500 && !f.lock) {
        if (this.lockRunway(f, ap, f.rw)) f.say('landingClear', { rw: e.name });
        else if (along < 700) { this.goAround(f); return; }
      }
      if (f.state === 'final') {
        if (f.gsCap) {
          // feed-forward descent along the glideslope plus a correction toward it
          tgtAlt = gsAlt; f.vsCmd = -f.v * Math.tan(3 * DEG) + clamp((gsAlt - f.y) * 0.25, -3, 3);
        } else { tgtAlt = Math.min(f.patAlt, gsAlt); f.vsCmd = null; }
        // unstable: too high or not aligned close in -> go around (smoothly, no jumps)
        const stableCrossTrack = Math.max(75, f.arrRw.rw.width * 1.4);
        const stableAltitudeError = Math.max(90, Math.min(180, along * 0.035));
        const unstableFinal = along < 3000 && (
          Math.abs(cross) > stableCrossTrack ||
          Math.abs(angDiff(f.hdg, e.hdg)) > 18 ||
          f.y - gsAlt > stableAltitudeError ||
          f.vs < -11.8 ||
          f.v > vapp + 42 * KT
        );
        if (unstableFinal || along < -300 || (along < 400 && !f.lock)) { this.goAround(f); return; }
        const flareGate = f.flareHeight || (isHeavy(f.t) ? 9.5 : 7.5);
        if (hRw < flareGate) { f.state = 'flare'; f.timer = 0; f.flareVs0 = f.vs; f.flarePitch = f.pitch; f.say('flare'); }
      }
      if (f.state === 'flare') {
        // flare: idle thrust, raise the nose ~3 degrees and arrest the sink to a gentle touchdown on the mains
        f.n1T = 22;
        const k = 1 - Math.exp(-dt * 0.95);
        const rawFlareTurb = this.G.weather?.turbulenceAt ? this.G.weather.turbulenceAt(f, Math.max(0, f.y - groundY(f.x, f.z))) : 0;
        const flareResponse = f.t.cat === 'ga' ? 1.7 : f.t.cat === 'turboprop' ? 1.3 : f.t.cat === 'regional' ? 1.12 : isHeavy(f.t) ? 0.68 : f.t.cat === 'wide' ? 0.78 : 0.95;
        const flareTurb = rawFlareTurb * flareResponse;
        const flareClock = this.G.t || f.timer || 0;
        const flareSeed = Number.parseInt(String(f.id).replace(/\D/g, ''), 10) || 1;
        const flareGust = Math.sin(flareClock * 3.7 + flareSeed * 0.41) * flareTurb * 0.55;
        f.vs = lerp(f.vs, -(f.touchdownSink || 0.85) + flareGust, k);
        f.roll = clamp(f.roll + Math.sin(flareClock * 2.6 + flareSeed) * flareTurb * 0.35 * dt, -7, 7);
        if (f.timer > 6) f.vs = Math.min(f.vs, -1.0);
        f.pitch = lerp(f.pitch, Math.min(f.flarePitch + 3.2, 7.5), 1 - Math.exp(-dt * 1.2));
        f.roll = lerp(f.roll, 0, 1 - Math.exp(-dt * 2));
        f.v = Math.max(f.v - 0.7 * dt, vapp - 12 * KT);
        const flareCourse = wrap360(e.hdg - clamp(cross * 0.08, -2, 2));
        const flareWind = this.G.weather?.windAt
          ? this.G.weather.windAt(f.x, f.y, f.z, this._wind)
          : this._wind.set(0, 0, 0);
        const flareTrack = headingVec(e.hdg);
        const flareCrosswind = flareWind.x * -flareTrack.z + flareWind.z * flareTrack.x;
        const crab = Math.asin(clamp(-flareCrosswind / Math.max(30, f.v), -0.45, 0.45)) * RAD;
        // De-crab smoothly during the flare; keep a small into-wind bank to arrest drift.
        const decrab = 1 - Math.exp(-Math.max(0, f.timer) / 1.8);
        const flareHeading = wrap360(flareCourse + crab * (1 - decrab));
        f.hdg = wrap360(f.hdg + clamp(angDiff(f.hdg, flareHeading), -2.8, 2.8) * dt);
        const driftBank = clamp(-flareCrosswind / Math.max(35, f.v) * 7, -5, 5) * decrab;
        f.roll = lerp(f.roll, driftBank, 1 - Math.exp(-dt * 1.4));
        f.y += f.vs * dt;
        const h = headingVec(f.hdg);
        f.x += (h.x * f.v + flareWind.x) * dt;
        f.z += (h.z * f.v + flareWind.z) * dt;
        // gently snap the last metres of centreline error
        f.x -= -u.z * cross * Math.min(1, dt * 0.4); f.z -= u.x * cross * Math.min(1, dt * 0.4);
        const gy2 = groundY(f.x, f.z) + f.gearH - 0.18;
        if (f.y <= gy2) {
          f.tdVs = f.vs; f.y = gy2; f.onGround = true; f.state = 'rollout'; f.vs = 0; f.timer = 0; f.say('touchdown');
          f.spoilers = 1;
        }
        return;
      }
    }
    tgtSpd = Math.min(tgtSpd, (f.t.vmo || 340) * 0.92 * KT, f.y < 10000 * FT ? 250 * KT : 1e9);
    if (f.t.cat === 'ga' && f.state !== 'final' && f.state !== 'flare') tgtSpd = Math.min(tgtSpd, (f.state === 'arrive' || f.state === 'hold' || f.state === 'goAround' ? f.t.vref * 1.6 : f.t.vmo * 0.85) * KT);
    this.flyKinematics(f, dt, { tgtHdg, tgtAlt, tgtSpd, vsUp, vsDn, maxBank });
  }
  flyKinematics(f, dt, { tgtHdg, tgtAlt, tgtSpd, vsUp, vsDn, maxBank }) {
    // Lightweight airborne deconfliction. Only the higher sequence-numbered
    // aircraft yields, preventing both aircraft from making the same evasive turn.
    if (!['final', 'flare', 'goAround'].includes(f.state)) {
      const now = this.G.t || f.timer || 0;
      for (const o of this.flights) {
        if (o === f || o.onGround || ['final', 'flare', 'goAround', 'rollout', 'exit'].includes(o.state)) continue;
        const ownSeq = Number(String(f.id).replace(/\D/g, '')) || 0;
        const otherSeq = Number(String(o.id).replace(/\D/g, '')) || 0;
        if (ownSeq < otherSeq) continue;
        const rx = o.x - f.x, rz = o.z - f.z;
        const ov = headingVec(o.hdg), fv = headingVec(f.hdg);
        const rvx = ov.x * o.v - fv.x * f.v, rvz = ov.z * o.v - fv.z * f.v;
        const vv = rvx * rvx + rvz * rvz;
        const tCpa = vv > 1 ? clamp(-(rx * rvx + rz * rvz) / vv, 0, 90) : 0;
        const cpa = Math.hypot(rx + rvx * tCpa, rz + rvz * tCpa);
        const verticalNow = o.y - f.y;
        const verticalCpa = verticalNow + (o.vs - f.vs) * tCpa;
        if (cpa < 4200 && Math.abs(verticalCpa) < 1000 * FT && tCpa < 85) {
          const bearing = vecHeading(rx, rz);
          const relative = wrap360(bearing - f.hdg);
          const turn = relative < 180 ? -22 : 22;
          f._trafficAvoidUntil = now + 75;
          f._trafficAvoidHeading = wrap360(f.hdg + turn);
          f._trafficAvoidAlt = f.y + (verticalCpa >= 0 ? -1000 : 1000) * FT;
          break;
        }
      }
      if (f._trafficAvoidUntil > now) {
        tgtHdg = f._trafficAvoidHeading;
        tgtAlt = f._trafficAvoidAlt;
        maxBank = Math.min(maxBank, 22);
      }
    }
    // Predictive obstacle clearance: sample the terrain well ahead, compare
    // both sides of a ridge, and climb/route around it instead of only reacting
    // when the aircraft is already close to the slope.
    if (!['final', 'flare', 'goAround', 'descent', 'arrive', 'hold'].includes(f.state) && !(f.state === 'climb' && f.y - (f.depAp ? f.depAp.elev : 0) < 1500 * FT)) {
      const h = headingVec(tgtHdg), right = { x: -h.z, z: h.x };
      let ter = groundY(f.x, f.z), ridge = 0, ridgeAt = 0;
      for (const d of [1800, 3600, 5400, 7200, 9000, 12000, 15000]) {
        const eh = groundY(f.x + h.x * d, f.z + h.z * d);
        if (eh > ter) { ter = eh; ridge = Math.max(ridge, eh); ridgeAt = d; }
      }
      const city = cityInfluence(f.x + h.x * 5000, f.z + h.z * 5000);
      tgtAlt = Math.max(tgtAlt, ter + 430 + city * 190);
      const predictedClearance = f.y + f.vs * Math.max(0, ridgeAt) / Math.max(60, f.v) - ridge;
      if (ridgeAt > 0 && predictedClearance < 520) {
        let left = 0, rightScore = 0;
        for (const d of [2500, 5000, 8000, 11000]) {
          left += groundY(f.x + h.x * d - right.x * 3200, f.z + h.z * d - right.z * 3200);
          rightScore += groundY(f.x + h.x * d + right.x * 3200, f.z + h.z * d + right.z * 3200);
        }
        const side = left <= rightScore ? -1 : 1;
        tgtHdg = wrap360(tgtHdg + side * (ridgeAt < 6500 ? 24 : 16));
        f._terrainAvoidUntil = (this.G.t || f.timer || 0) + 45;
        f._terrainAvoidSide = side;
      } else if (f._terrainAvoidUntil > (this.G.t || f.timer || 0)) {
        tgtHdg = wrap360(tgtHdg + (f._terrainAvoidSide || 1) * 12);
      }
    }
    // Weather-aware routing: detour around nearby convective cells instead of
    // threading directly through heavy precipitation and strong turbulence.
    if (!['final', 'flare', 'goAround', 'descent', 'arrive', 'hold'].includes(f.state) && this.G.weather?.sample) {
      const h = headingVec(tgtHdg), sideVec = { x: -h.z, z: h.x };
      let stormAhead = false;
      for (const d of [4500, 9000, 14000]) {
        const x = f.x + h.x * d, z = f.z + h.z * d;
        const wx = this.G.weather.sample(x, z);
        const cloud = this.G.weather.cloudDensityAt?.({ x, y: f.y, z }) || 0;
        if (wx.type === 'STORM' || (wx.precip > 0.72 && wx.turb > 0.55) || (cloud > 0.68 && wx.turb > 0.5)) { stormAhead = true; break; }
      }
      if (stormAhead) {
        const now = this.G.t || f.timer || 0;
        if (!(f._wxAvoidUntil > now)) {
          const left = this.G.weather.sample(f.x + h.x * 7000 - sideVec.x * 5000, f.z + h.z * 7000 - sideVec.z * 5000);
          const right = this.G.weather.sample(f.x + h.x * 7000 + sideVec.x * 5000, f.z + h.z * 7000 + sideVec.z * 5000);
          const leftRisk = left.precip * 1.2 + left.turb + (left.type === 'STORM' ? 1 : 0);
          const rightRisk = right.precip * 1.2 + right.turb + (right.type === 'STORM' ? 1 : 0);
          f._wxAvoidSide = leftRisk <= rightRisk ? -1 : 1;
          f._wxAvoidUntil = now + 32;
        }
        tgtHdg = wrap360(tgtHdg + (f._wxAvoidSide || 1) * 18);
      } else if (f._wxAvoidUntil > (this.G.t || f.timer || 0)) {
        tgtHdg = wrap360(tgtHdg + (f._wxAvoidSide || 1) * 12);
      }
    }
    // Use an air-relative heading that cancels the local crosswind while holding the requested ground track.
    const wind = this.G.weather?.windAt
      ? this.G.weather.windAt(f.x, f.y, f.z, this._wind)
      : this._wind.set(0, 0, 0);
    const track = headingVec(tgtHdg);
    const crossWind = wind.x * -track.z + wind.z * track.x;
    const crabAngle = Math.asin(clamp(-crossWind / Math.max(60, f.v), -0.45, 0.45)) * RAD;
    const correctedHeading = wrap360(tgtHdg + crabAngle);
    const err = angDiff(f.hdg, correctedHeading);

    // Low-amplitude gust inputs make AI aircraft ride through the same cloud turbulence as the player.
    const weather = this.G.weather;
    const agl = Math.max(0, f.y - groundY(f.x, f.z));
    const baseTurb = weather?.turbulenceAt ? weather.turbulenceAt(f, agl) : 0;
    const response = f.t.cat === 'ga' ? 1.75 : f.t.cat === 'turboprop' ? 1.35 : f.t.cat === 'regional' ? 1.15 : isHeavy(f.t) ? 0.68 : f.t.cat === 'wide' ? 0.78 : 0.95;
    const massDamping = clamp(Math.sqrt(78000 / Math.max(900, f.t.mass?.mtow || 78000)), 0.55, 1.8);
    const shear = weather?.windShearAt ? weather.windShearAt(f.x, f.y, f.z) : 0;
    const turb = baseTurb * response * massDamping + clamp(shear / 12, 0, 1.5) * 0.35;
    const clock = this.G.t || f.timer || 0;
    const idSeed = Number.parseInt(String(f.id).replace(/\D/g, ''), 10) || 1;
    const gustBank = Math.sin(clock * 2.1 + idSeed * 0.71) * turb * 1.55;
    const gustVertical = Math.sin(clock * 3.4 + idSeed * 0.37) * turb * 0.9;
    const gustPitch = Math.sin(clock * 2.75 + idSeed * 0.53) * turb * 0.55;
    const gustSide = Math.sin(clock * 4.1 + idSeed * 0.29) * turb * 0.7;
    const bankT = clamp(err * (1.4 + Math.min(0.45, turb * 0.12)) + gustBank, -maxBank, maxBank);
    f.roll += clamp(bankT - f.roll, -5 * dt, 5 * dt);
    const turnRate = (9.81 * Math.tan(f.roll * DEG)) / Math.max(50, f.v) / DEG;
    f.hdg = wrap360(f.hdg + turnRate * dt);
    f.v += clamp(tgtSpd - f.v, -0.9 * dt, 1.4 * dt);
    const vsBase = f.vsCmd != null && f.state === 'final' ? f.vsCmd : clamp((tgtAlt - f.y) * 0.09, -vsDn, vsUp);
    const vsT = clamp(vsBase + gustVertical, -vsDn, vsUp);
    f.vs += clamp(vsT - f.vs, -1.3 * dt, 1.3 * dt);
    f.y += f.vs * dt;
    const gamma = Math.atan2(f.vs, Math.max(40, f.v)) / DEG;
    const vref = this.t2vapp(f) * KT;
    const aoa = clamp(1.5 + 5 * (vref / Math.max(40, f.v)) ** 2 - f.flaps * 0.8, 1, 9.5);
    f.pitch = lerp(f.pitch, gamma + aoa + gustPitch, 1 - Math.exp(-dt * 1.5));
    const h = headingVec(f.hdg), side = { x: -h.z, z: h.x }; const hs = f.v * Math.cos(gamma * DEG);
    const eastScale = mapEastScaleAt(f.x, f.z);
    f.x += (h.x * hs + wind.x + side.x * gustSide) * eastScale * dt;
    f.z += (h.z * hs + wind.z + side.z * gustSide) * dt;
    f.x = wrapWorldX(f.x);
    const climbing = f.state === 'climb' || f.state === 'goAround';
    f.n1T = climbing && f.vs > 2 ? 90 : clamp(52 + (tgtSpd - f.v) * 2.5 + f.vs * 3 + f.flaps * 8 + (f.gear ? 5 : 0), 24, 96);
    // Solaria lies far east of Aerisia (the world extends to x=492 km).
    // The old +/-140 km guard silently deleted long-haul AI flights over the ocean.
    const worldMargin = 12000;
    if (f.x < WORLD.x0 - worldMargin || f.x > WORLD.x1 + worldMargin
      || f.z < WORLD.z0 - worldMargin || f.z > WORLD.z1 + worldMargin) f.dead = true;
  }
  // distance to the preceding arrival on the same runway (Infinity when none)
  gapAhead(f, along) {
    let g = Infinity;
    for (const o of this.flights) {
      if (o === f || o.ap !== f.ap || o.rw !== f.rw) continue;
      if (o.state === 'final' || o.state === 'flare') { if (o.distThr < along) g = Math.min(g, along - o.distThr); }
      else if (o.state === 'rollout' && o.lock) g = Math.min(g, along);
    }
    return g;
  }
  t2vapp(f) { return f.t.vref + 5; }
  goAround(f) {
    this.unlock(f); f.state = 'goAround'; f.timer = 0; f.vsCmd = null; f.spoilers = 0; f.rev = 0; f.flaps = Math.min(f.flaps, 0.65);
    f.say('goAround');
  }

  // ---- queries
  tcas(P) {
    const now = this.G.t || 0;
    if (this._tcasCache && this._tcasCache.player === P && now - this._tcasCache.time < 0.12) {
      return this._tcasCache.items;
    }
    const out = [];
    if (P) {
      for (const f of this.flights) {
        if (f.onGround) continue;
        const d = Math.hypot(f.x - P.fm.pos.x, f.z - P.fm.pos.z);
        if (d < 40 * NM) out.push({ x: f.x, y: f.y, z: f.z, callsign: f.callsign, hdg: f.hdg });
      }
    }
    this._tcasCache = { player: P, time: now, items: out };
    return out;
  }
  near(x, z, r) { return this.flights.filter((f) => Math.hypot(f.x - x, f.z - z) < r); }
  textState() {
    const P = this.G.player;
    const list = this.flights.map((f) => ({ cs: f.callsign, type: f.typeId, st: f.state, ap: f.ap && f.ap.id, d: P ? Math.round(Math.hypot(f.x - P.fm.pos.x, f.z - P.fm.pos.z)) : null, alt: Math.round(f.y / FT), hdg: Math.round(f.hdg), kt: Math.round(f.v / KT) }));
    list.sort((a, b) => a.d - b.d);
    const queues = [...this.departureQueues.entries()].map(([runway, queue]) => ({
      runway, aircraft: queue.map((f) => f.callsign), count: queue.length,
    }));
    return {
      n: this.flights.length,
      locks: [...this.locks.entries()],
      crossings: [...this.crossingLocks.entries()],
      queues,
      near: list.slice(0, 8),
    };
  }
}
void THREE;
