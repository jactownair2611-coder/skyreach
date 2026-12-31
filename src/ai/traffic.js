// AI traffic: every AI aircraft uses the same AircraftVisual models as the player and runs a full
// gate-to-gate lifecycle: parked (turnaround with ground services) -> clearance -> pushback -> taxi ->
// hold short -> line up -> takeoff -> climb -> cruise -> descent -> ILS approach -> landing -> rollout ->
// runway exit -> taxi in -> gate (and again). Motion is kinematic but follows real procedures, uses
// runway occupancy locks and taxi spacing, and always points the nose along the direction of travel.
import * as THREE from 'three';
import { AircraftVisual } from '../aircraft/model.js?a321neo-sharklet-rebuild-03';
import { TYPES, AIRLINES, liveriesFor, aircraftIdFor } from '../aircraft/types.js';
import { AIRPORTS, surfaceAt, cityInfluence } from '../world/geography.js';
import { taxiPath, holdNodeForEnd, runwayEntryPath } from '../world/airportLayout.js';
import { runwayFrame, runwayPoint, inboundApproachPoint } from './arrivalGeometry.js';
import { bestRunwayEnd, departureRunwayRequiredLength } from '../sim/nav.js?airline-runway-performance-01';
import { routeClassForDistance, turnaroundDurationFor, blockTimeSecondsFor } from './airlineSchedule.js?airline-ops-schedule-01';
import { DEG, RAD, KT, FT, NM, clamp, lerp, wrap360, angDiff, headingVec, vecHeading, headingToRotY, rng } from '../core/math.js';

const R = rng(7771);
const pick = (a) => a[Math.floor(R() * a.length)];
const pickAirline = (pool) => {
  const regular = pool.filter((airline) => !airline.special);
  const special = pool.filter((airline) => airline.special);
  return special.length && R() < 0.035 ? pick(special) : pick(regular.length ? regular : pool);
};
const CARGO_TYPES = ['B77F', 'B748F', 'B763F', 'A30F', 'A31F', 'A21F', 'A332F', 'B738F', 'B752F', 'B744F', 'B762F', 'M11F', 'AT76F'];
const PAX_BY_SIZE = {
  hub: ['A20N', 'A21N', 'A318', 'A19N', 'A321', 'A319', 'A332', 'A333', 'A338', 'A343', 'A345', 'A359', 'A35U', 'A35K', 'A388', 'B736', 'B735', 'B737', 'B738', 'B739', 'B38M', 'B39M', 'B752', 'B744', 'B77W', 'B772', 'B778', 'B788', 'B789', 'B78X', 'E175', 'E190', 'E195', 'E75E', 'E90E', 'E95E', 'E290', 'E195E2', 'RJ70', 'RJ85', 'RJ100', 'CRJ7', 'CRJ9', 'CRJX', 'BCS3', 'BCS1', 'DH8D', 'AT76', 'GLF6', 'GL7T', 'A320', 'B753', 'B712', 'MD88', 'MD90', 'B763', 'B764', 'A339', 'A346', 'B748', 'E145', 'PC12'],
  regional: ['A318', 'A19N', 'A20N', 'A21N', 'A321', 'A319', 'B735', 'B737', 'B738', 'B38M', 'B739', 'B39M', 'B752', 'E175', 'E190', 'E195', 'E75E', 'E90E', 'E95E', 'E290', 'RJ70', 'RJ85', 'RJ100', 'CRJ2', 'CRJ5', 'CRJ7', 'CRJ9', 'CRJX', 'BCS3', 'BCS1', 'DH8D', 'AT76', 'AT46', 'C68A', 'GLF6', 'LJ75', 'A320', 'B712', 'MD82', 'MD88', 'B753', 'E145', 'C208', 'PC12', 'BE58', 'SR22'],
  small: ['E175', 'CRJ2', 'CRJ5', 'CRJ7', 'CRJ9', 'DH8D', 'AT76', 'AT46', 'E290', 'E195E2', 'C68A', 'LJ75', 'E55P', 'E145', 'C172', 'SR22', 'PA28', 'BE58', 'C208', 'PC12'],
};
// island strips are short-hop country: turboprops, small regionals and business jets
const ISLAND_FLEET = {
  hub: PAX_BY_SIZE.hub,
  regional: ['A319', 'A20N', 'A21N', 'B737', 'B738', 'E175', 'E190', 'E75E', 'E90E', 'E290', 'RJ70', 'RJ85', 'CRJ5', 'CRJ7', 'CRJ9', 'BCS3', 'BCS1', 'DH8D', 'AT76', 'AT46', 'DHC6', 'GLF6', 'C68A', 'LJ75', 'C208', 'PC12', 'E145', 'B712'],
  small: ['DHC6', 'DHC6', 'AT76', 'AT46', 'DH8D', 'CRJ2', 'CRJ5', 'E175', 'C68A', 'LJ75', 'E55P', 'C208', 'BE58', 'PC12', 'C172', 'SR22'],
};
const TROPIC_IDS = ['ISA', 'PLM', 'HBS', 'CRL', 'SUN', 'LAG', 'MNG', 'TRT', 'REF', 'KAI', 'SOL', 'VRD', 'BRS', 'CAS', 'OCN', 'HRZ', 'CST', 'FEL', 'PCO', 'DUN', 'AZB', 'FCA', 'OAS'];
const PAX_AIRLINES = AIRLINES.filter((a) => !a.cargo && !a.private && !a.special);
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
  // Aircraft type thrust is rated per engine. The former calculation used only
  // one engine, leaving twins and especially four-engine jets underpowered on
  // the runway and making them roll past the threshold before reaching VR.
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
const GA_RANGE = { C172: 200000, PA28: 200000, SR22: 320000, BE58: 420000, C208: 400000, PC12: 900000 };
const maxRange = (t) => t.id === 'DHC6' ? 160000 : GA_RANGE[t.id] || (t.cat === 'turboprop' ? 420000 : Infinity);
// GA cruise altitudes (ft): low and slow for the pistons
const GA_CRUISE = { C172: 6500, PA28: 6500, SR22: 9500, BE58: 9500, C208: 10500, PC12: 25000 };
const SMALL_OK = ['regional', 'turboprop', 'bizjet', 'ga'];
const tropical = (ap) => !!(ap.island || ap.solaria || ap.x > 85000);
// Fictional airline hub network. Multiple airlines intentionally share major hubs.
const AIRLINE_HUBS = {
  AER:['SPMI','SBWT'], MRD:['SPMI','SBWT','SCDF'], CST:['SHBY','SWHV','SSRC'], HJT:['SHBY','SHBE'],
  SBR:['SNGT','SHLD','SCDF'], NGT:['SNGT','SNGA'], AFR:['SPMI','SPMC','SWHV'], GLC:['SPMI','SPMC','SOLM'],
  ISA:['SAZL','SCKY','SPLC'], PLM:['SAZL','SPLC','SMGO'], HBS:['SHBS','SAZL'], CRL:['SAZL','SCKY','SBRZ'],
  SUN:['SMGO','SHBS','SCOC'], LAG:['SLGA','SCOC','STRT'], MNG:['SSRC','SGLD','SPLC'], TRT:['STRT','SCKY'],
  REF:['SBRZ','SORC','SSHL'], KAI:['SKAI','SAZL','SHBS'], SOL:['SOLM','SPLY','SPBR'], VRD:['SOLM','SVRD','SSVA'],
  BRS:['SPBR','SBRZ','SSHL'], CAS:['SCAS','SVRD','SOLM'], OCN:['SOLM','SPLY','STRT'], HRZ:['SPLY','SOLM','SPBR'],
  AUR:['SPMI','SHBY','SOLM'], RYL:['SPMI','SNGT'], TRN:['SHBY','SPMI','SOLM'], ZPH:['SNGT','SBWT','SOLM'],
  BLT:['SWHV','SHBY','SGLD'], RDR:['SBWT','SWHV','SNGT'], SMT:['SIRR','SNGT','SHLD'], EMR:['SBWT','SEMR','SOLM'],
  VAL:['SBWT','SSRC','SPLY'],
  SRL:['SARL'], PRP:['SIRR','SHLD','SNGT'], ORN:['SWHV','SSRC','SPBR'], STL:['SNGT','SSRC','SPMI'],
  ISF:['SAZL','SHBS','SPMC'], IAT:['SAZL','SHBS','SPMC','FLSB'], SWC:['SPMC','SPMI','SOLM'],
  FEL:['FLCH','FLSU','FLBP'], PCO:['FLBP','FLAZ','FLCH'], DUN:['FLSU','FLAZ','FLDN'], AZB:['FLAZ','FLCH','FLBP'], FLC:['FLCH','FLSU','FLAZ'],
  FCA:['FLBP','FLCH','FLAZ'], OAS:['FLSU','FLDN','FLWS','FLSB']
};
export function eligibleAirlinesFor(t, cargo = false) {
  const typeId = aircraftIdFor(t);
  if (!typeId) return [];
  const freighter = cargo || !!t.cargo;
  const privateType = t.cat === 'bizjet' || t.cat === 'ga';
  return AIRLINES.filter((airline) => airline.fleet?.includes(typeId)
    && (freighter ? !!airline.cargo : privateType ? !!airline.private : !airline.cargo && !airline.private));
}
function airlineFor(t, ap, cargo) {
  const eligible = eligibleAirlinesFor(t, cargo);
  if (t.cat === 'bizjet' || t.cat === 'ga') {
    const privateLiveries = liveriesFor(t);
    if (privateLiveries.length) return pick(privateLiveries);
  }
  if (!eligible.length) return AIRLINES.find((a) => a.id === (cargo || t.cargo ? 'AFR' : 'AER'));
  if (cargo || t.cargo) {
    const local = eligible.filter((a) => (AIRLINE_HUBS[a.id] || []).includes(ap.id));
    return pickAirline(local.length && R() < 0.82 ? local : eligible);
  }
  if (t.cat === 'bizjet' || t.cat === 'ga') return pick(liveriesFor(t));
  const local = eligible.filter((a) => (AIRLINE_HUBS[a.id] || []).includes(ap.id));
  const regional = eligible.filter((a) => (AIRLINE_HUBS[a.id] || []).some((id) => {
    const hub = AIRPORTS.find((x) => x.id === id);
    return hub && apDist(hub, ap) < (tropical(ap) ? 175000 : 115000);
  }));
  const tropicalPool = eligible.filter((a) => TROPIC_IDS.includes(a.id));
  return pickAirline(local.length && R() < 0.9 ? local : regional.length ? regional
    : tropical(ap) && tropicalPool.length ? tropicalPool : eligible);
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
function apDist(a, b) { return Math.hypot(a.x - b.x, a.z - b.z); }
function fitsGate(g, ap, typeId) {
  const t = TYPES[typeId];
  if (!t) return false;
  const span = Number(t.span) || 0;
  // Explicit field restrictions are an allow-list union: e.g. DHC6 plus all GA types.
  if (ap.allowedAircraftIds || ap.allowedAircraftCategories) {
    const idAllowed = ap.allowedAircraftIds?.includes(typeId) || false;
    const categoryAllowed = ap.allowedAircraftCategories?.includes(t.cat) || false;
    if (!idAllowed && !categoryAllowed) return false;
  }
  if (Number.isFinite(ap.maxAircraftSpan) && span > ap.maxAircraftSpan + 0.01) return false;
  if (Number.isFinite(ap.maxAircraftLength) && (Number(t.L) || 0) > ap.maxAircraftLength + 0.01) return false;
  if (isCargoType(typeId)) {
    return !!g.cargo && (!g.maxSpan || span + 4 <= g.maxSpan);
  }
  if (g.cargo) return false;
  if (isHeavy(t) && ap.size !== 'hub' && !ap.allowWidebody && !(typeId === 'A388' && g.superHeavy)) return false;
  // The A380 is restricted to a bridged Code-F stand with extra wingtip clearance.
  const clearance = typeId === 'A388' ? 7 : isHeavy(t) ? 4 : 3;
  if (g.maxSpan && span + clearance > g.maxSpan) return false;
  if (typeId === 'A388' && (!g.superHeavy || !g.jetbridge)) return false;
  return true;
}
function gateEnvelopeOverlaps(a, typeA, b, typeB, margin = 8) {
  if (!a?.nose || !b?.nose) return false;
  const ta = TYPES[typeA], tb = TYPES[typeB];
  if (!ta || !tb) return false;
  const ha = headingVec(a.hdg), hb = headingVec(b.hdg);
  const ca = { x: a.nose.x - ha.x * (Number(ta.L) || 0) * 0.5, z: a.nose.z - ha.z * (Number(ta.L) || 0) * 0.5 };
  const cb = { x: b.nose.x - hb.x * (Number(tb.L) || 0) * 0.5, z: b.nose.z - hb.z * (Number(tb.L) || 0) * 0.5 };
  const delta = { x: cb.x - ca.x, z: cb.z - ca.z };
  const axes = [ha, { x: -ha.z, z: ha.x }, hb, { x: -hb.z, z: hb.x }];
  const halfA = [(Number(ta.L) || 0) * 0.5 + margin, (Number(ta.span) || 0) * 0.5 + margin];
  const halfB = [(Number(tb.L) || 0) * 0.5 + margin, (Number(tb.span) || 0) * 0.5 + margin];
  for (const axis of axes) {
    const distance = Math.abs(delta.x * axis.x + delta.z * axis.z);
    const radiusA = halfA[0] * Math.abs(ha.x * axis.x + ha.z * axis.z)
      + halfA[1] * Math.abs(-ha.z * axis.x + ha.x * axis.z);
    const radiusB = halfB[0] * Math.abs(hb.x * axis.x + hb.z * axis.z)
      + halfB[1] * Math.abs(-hb.z * axis.x + hb.x * axis.z);
    if (distance >= radiusA + radiusB) return false;
  }
  return true;
}
function typesFor(ap, cargo) {
  // Build AI availability from the complete aircraft catalogue rather than the
  // hand-maintained airline fleet samples. This keeps every player aircraft
  // eligible for AI traffic while airport runway/stand limits remain authoritative.
  return Object.keys(TYPES).filter((id) => {
    const t = TYPES[id];
    const isFreighter = !!t.cargo || CARGO_TYPES.includes(id);
    if (isFreighter !== !!cargo) return false;
    if (ap.size === 'small' && !SMALL_OK.includes(t.cat)) return false;
    if (t.cat === 'jumbo' && ap.size !== 'hub') return false;
    return ap.gates?.some((gate) => fitsGate(gate, ap, id));
  });
}

function trafficTypeWeight(typeId, { cargo = false, gate = null } = {}) {
  const t = TYPES[typeId];
  if (!t) return 0;
  if (cargo || t.cargo) return t.cat === 'jumbo' ? 4.8 : t.cat === 'wide' ? 3.4 : 1;
  if (typeId === 'A388') return gate ? (gate.superHeavy ? 15 : 0) : 4.8;
  if (t.cat === 'jumbo') return gate?.superHeavy ? 5.2 : 4.4;
  if (t.cat === 'wide') return 3.3;
  if (t.cat === 'narrow') return 1.0;
  if (t.cat === 'regional') return 0.55;
  if (t.cat === 'turboprop') return 0.28;
  if (t.cat === 'bizjet') return 0.14;
  if (t.cat === 'ga') return 0.08;
  return 0.5;
}
function pickTrafficType(types, options = {}) {
  if (!types.length) return null;
  const weights = types.map((id) => trafficTypeWeight(id, options));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  if (!(total > 0)) return pick(types);
  let roll = R() * total;
  for (let i = 0; i < types.length; i++) {
    roll -= weights[i];
    if (roll <= 0) return types[i];
  }
  return types[types.length - 1];
}
function gateOriginFor(g, vis) { const f = headingVec(g.hdg); return { x: g.nose.x - f.x * (vis.info.xN + 1.2), z: g.nose.z - f.z * (vis.info.xN + 1.2) }; }
function groundY(x, z) { return surfaceAt(x, z).h; }
const smooth01 = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

let SEQ = 0;
class AIFlight {
  constructor(tr, { typeId, airline, ap, dest }) {
    this.tr = tr; this.G = tr.G;
    const sequence = ++SEQ;
    this.id = 'AI' + sequence;
    this.tailNumber = `${airline.id}-${String(sequence).padStart(4, '0')}`;
    this.flightNumber = 100 + Math.floor(R() * 899);
    this.legNumber = 0;
    this.callsign = `${airline.call} ${this.flightNumber}`;
    this.typeId = typeId; this.t = TYPES[typeId];
    this.al = airline; this.airline = airline.id;
    this.ap = ap; this.dest = dest; this.destGate = null; this.schedule = null; this.routePlan = null; this.activeLeg = null;
    this.previousAirportId = null; this.currentOriginId = ap.id;
    this.airportHistory = [ap.id]; this.destinationHistory = []; this.flightHistory = [];
    this._groundTurnPending = false;
    // A320ceo aircraft can appear with either the classic upper/lower wingtip
    // fences or the later blended Sharklets. Neo variants retain standard Sharklets.
    const wingtipProfile = ['A319', 'A320'].includes(typeId) && R() < 0.48 ? 'a320fence' : null;
    this.wingtipProfile = wingtipProfile || this.t.wingtip;
    this.vis = new AircraftVisual(typeId, airline.id, {
      lodDist: tr.G.quality ? tr.G.quality.aiLod : 900,
      wingtip: wingtipProfile,
    });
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
    this.takeoffPerf = 0.92 + R() * 0.16;
    // A broader, bounded VR spread creates different rotation points for consecutive same-type departures.
    this.rotateVariation = (R() - 0.5) * 8.0;
    const landingRoll = R();
    this.landingStyle = landingRoll < 0.22 ? 'firm' : landingRoll < 0.44 ? 'soft' : 'normal';
    this.flareHeight = this.landingStyle === 'firm' ? 5.2 + R() * 2.5
      : this.landingStyle === 'soft' ? 8.4 + R() * 2.7 : 6.2 + R() * 3.4;
    this.touchdownSink = this.landingStyle === 'firm' ? 1.3 + R() * 0.35
      : this.landingStyle === 'soft' ? 0.52 + R() * 0.28 : 0.78 + R() * 0.42;
    this.touchdownDistance = null;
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
    this.tr.releaseDestination(this);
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
    if (fullTurn) this._groundTurnPending = true;
    const G = this.G; if (!G.ground || this.client) return;
    const P = G.player; if (!P) return;
    if (apDist(this.ap, P.fm.pos) > 9000) return; // defer detailed service actors until the airport is nearby
    const self = this;
    const runFullTurn = !!this._groundTurnPending;
    this.client = G.ground.aiArrive({
      id: this.id, vis: this.vis, t: this.t, ap: this.ap, gate: this.gate, isPlayer: false, callsign: this.callsign, airline: this.airline,
      pose: () => self.pose(), setPose: (x, z, h, v) => self.setPose(x, z, h, v), instant: !runFullTurn, fullTurn: runFullTurn,
    });
    if (runFullTurn) this._groundTurnPending = false;
  }
  say(event, extra) { this.G.atc?.aiEvent?.(this, event, extra || {}); }
  closeDoors() {
    for (const name of this.vis.doorNames()) this.vis.door(name, false);
  }
}

export class Traffic {
  constructor(G) {
    this.G = G; this.flights = []; this.level = 2; this.locks = new Map(); this.crossingLocks = new Map();
    this.departureQueues = new Map(); this.populated = new Set(); this.routeHistory = new Map(); this.gateReservations = new Map();
    this.clock = 0; this._spawnT = 0; this._populateT = 0;
    this._tcasCache = null;
    this._wind = new THREE.Vector3();
  }
  reset(level, P) {
    for (const f of this.flights) f.dispose();
    this.flights = []; this.locks.clear(); this.crossingLocks.clear(); this.departureQueues.clear(); this.populated.clear(); this.routeHistory.clear(); this.gateReservations.clear();
    this.clock = 0;
    this.level = level ?? 2;
    if (!this.level || !P) return;

    // Reserve the first traffic slots for arrivals and enroute aircraft before
    // seeding parked departures. On lower graphics tiers the parked-gate pass
    // can otherwise fill maxFlights completely, causing every initial
    // spawnInbound() call to return before a single landing is scheduled.
    const nArr = Math.min(this.level + 1, 4);
    for (let i = 0; i < nArr; i++) this.spawnInbound(P.dep, 36000 + i * 7000 + R() * 2500);
    if (P.dest && P.dest !== P.dep) {
      for (let i = 0; i < Math.max(1, nArr - 1); i++) this.spawnInbound(P.dest, 38000 + i * 8000);
    }
    for (let i = 0; i < this.level * 3; i++) this.spawnEnroute();

    // Populate the departure airport last so it uses only the capacity left
    // after the initial arrival bank has reserved its gates.
    this.populate(P.dep, true);
  }
  maxFlights() {
    const caps = this.G.quality?.aiMaxFlights;
    return caps?.[this.level] ?? ([0, 14, 24, 36][this.level] || 24);
  }
  // ---- spawning
  newFlight(ap, dest, cargo = R() < 0.18) {
    const types = typesFor(ap, cargo).filter((id) => eligibleAirlinesFor(TYPES[id], isCargoType(id)).length);
    if (!types.length) return null;
    const typeId = pickTrafficType(types, { cargo });
    const airline = airlineFor(TYPES[typeId], ap, isCargoType(typeId));
    const f = new AIFlight(this, { typeId, airline, ap, dest: null });
    this.flights.push(f);
    const planned = dest ? this.reserveDestination(f, dest) : this.pickDest(ap, typeId, airline, f);
    if (!planned) { this.remove(f); return null; }
    return f;
  }
  pickDest(ap, typeId, airline = null, flight = null) {
    const t = TYPES[typeId];
    if (!ap || !t) return null;
    const ok = [];
    for (const candidate of AIRPORTS) {
      const distance = apDist(candidate, ap);
      if (candidate === ap || distance <= 25000 || distance >= maxRange(t)
        || (candidate.size === 'small' && !SMALL_OK.includes(t.cat))) continue;
      const gates = this.freeGates(candidate, typeId, flight?.id || null);
      if (!gates.length) continue;
      const wx = this.G.weather?.sample?.(candidate.x, candidate.z) || { windDir: 270, windSpd: 0 };
      const arrivalRunway = bestRunwayEnd(candidate, wx.windDir, wx.windSpd, t, { operation: 'arrival' });
      const departureRunway = bestRunwayEnd(candidate, wx.windDir, wx.windSpd, t, { operation: 'departure' });
      const minRunwayWidth = t.cat === 'jumbo' ? 55 : t.cat === 'wide' ? 45 : 30;
      if (!arrivalRunway || !departureRunway
        || departureRunway.rw.len < departureRunwayRequiredLength(t)
        || departureRunway.rw.width < minRunwayWidth) continue;
      ok.push({
        airport: candidate, gate: gates[Math.floor(R() * gates.length)], distance,
        routeClass: routeClassForDistance(distance),
      });
    }
    if (!ok.length) return null;

    const key = (airline?.id || 'GEN') + ':' + ap.id;
    const recent = flight?.destinationHistory || this.routeHistory.get(key) || [];
    const fresh = ok.filter((item) => !recent.includes(item.airport.id));
    let candidates = fresh.length ? fresh : ok;
    const hubs = AIRLINE_HUBS[airline?.id] || [];
    const hubOptions = candidates.filter((item) => hubs.includes(item.airport.id));
    if (hubOptions.length && R() < 0.68) candidates = hubOptions;

    const preferredClass = t.cat === 'wide' || t.cat === 'jumbo' ? 'long'
      : t.cat === 'narrow' ? 'regional' : 'short';
    const preferred = candidates.filter((item) => item.routeClass === preferredClass);
    if (preferred.length && R() < (preferredClass === 'long' ? 0.72 : 0.58)) candidates = preferred;
    const selected = candidates[Math.floor(R() * candidates.length)];
    if (flight && !this.reserveDestination(flight, selected.airport, selected.gate)) return null;
    this.routeHistory.set(key, [...recent.filter((id) => id !== selected.airport.id), selected.airport.id].slice(-8));
    return selected.airport;
  }
  reserveDestination(flight, ap, preferredGate = null) {
    if (!flight || !ap) return false;
    this.releaseDestination(flight);
    const free = this.freeGates(ap, flight.typeId, flight.id);
    const gate = preferredGate && free.includes(preferredGate)
      ? preferredGate : (free.length ? free[Math.floor(R() * free.length)] : null);
    if (!gate) return false;
    this.gateReservations.set(ap.id + ':' + gate.id, flight.id);
    flight.dest = ap;
    flight.destGate = gate;
    const distance = apDist(flight.ap, ap);
    const routeClass = routeClassForDistance(distance);
    const blockTimeSeconds = blockTimeSecondsFor(flight.t, distance);
    const turnaroundSeconds = turnaroundDurationFor(flight.t, routeClass, R(), !!flight.t.cargo);
    flight.schedule = {
      originAirportId: flight.ap.id,
      destinationAirportId: ap.id,
      distanceKm: Math.round(distance / 100) / 10,
      routeClass,
      blockTimeSeconds,
      turnaroundSeconds,
      scheduledOffBlockAt: this.clock + turnaroundSeconds,
      scheduledOnBlockAt: this.clock + turnaroundSeconds + blockTimeSeconds,
    };
    flight.routePlan = flight.schedule;
    return true;
  }
  releaseDestination(flight) {
    if (!flight?.destGate) return;
    const key = flight.dest?.id + ':' + flight.destGate.id;
    if (this.gateReservations.get(key) === flight.id) this.gateReservations.delete(key);
    flight.destGate = null;
  }
  freeGates(ap, typeId, ownerId = null) {
    return (ap?.gates || []).filter((g) => {
      const heldBy = this.gateReservations.get(ap.id + ':' + g.id);
      if (g.occupied || (heldBy && heldBy !== ownerId) || !fitsGate(g, ap, typeId)) return false;
      // A free gate must also have a clear physical aircraft envelope. Gate IDs
      // alone are not enough: adjacent or crossing stands can still overlap
      // when a long/wide aircraft is parked, taxiing in, or already inbound.
      for (const other of this.flights) {
        if (other.dead || other.id === ownerId || other.ap !== ap) continue;
        const otherGate = other.gate || other.destGate;
        if (!otherGate || otherGate === g) continue;
        if (gateEnvelopeOverlaps(g, typeId, otherGate, other.typeId)) return false;
      }
      return true;
    });
  }
  // Seed one visible taxi-out aircraft using the same connected taxi graph and
  // runway occupancy logic as every later departure.
  primeInitialTaxi(f) {
    if (!f || !f.gate || !f.ap) return false;
    const r = this.selectRunway(f.ap, f.t, 'departure', f);
    if (!r || !r.rw) return false;
    const hold = holdNodeForEnd(f.ap, r.rw, r.endIdx);
    // Route from the stand's apron lane to the runway, but place the aircraft
    // on the first actual taxiway node. Some generated apron-lane nodes sit
    // outside the rendered paved apron at compact fields, which made the
    // initial taxi-out aircraft appear on grass despite having a valid route.
    const lane = f.ap.nodes[f.gate.laneNode];
    const tp = hold && lane?.kind === 'lane' ? taxiPath(f.ap, lane.id, hold.id) : null;
    if (!tp || !tp.path || tp.path.length < 3) return false;
    const startIndex = tp.path.findIndex((node, index) => index > 0 && node.kind === 'twy');
    if (startIndex < 1 || startIndex >= tp.path.length - 1) return false;
    const start = tp.path[startIndex], next = tp.path[startIndex + 1];
    f.setPose(start.x, start.z, vecHeading(next.x - start.x, next.z - start.z), 0);
    f.path = this.nodesToPts(f.ap, tp.path).slice(startIndex + 1);
    f.pi = 0; f._filleted = null;
    f.taxiRoute = tp.route.filter((n) => n && !(/^G[0-9]+$/.test(String(n))));
    f.holdNode = hold; f.depRw = r;
    if (f.gate.occupied === f.id) f.gate.occupied = null;
    if (f.client) this.G.ground?.aiRemove(f.id);
    f.gate = null; f.client = null;
    f.state = 'taxiOut'; f.timer = 0; f.engOn = true;
    f.closeDoors();
    f.n1 = 22; f.n1T = 24; f.flaps = 0.3;
    this.setLights(f, 'taxi');
    f.say('taxi', { route: tp.route, rw: r.end.name });
    return true;
  }

  populate(ap, initial = false) {
    if (this.populated.has(ap.id)) return;
    this.populated.add(ap.id);
    const frac = [0, 0.58, 0.78, 0.94][this.level] || 0.68;
    const gates = ap.gates.filter((g) => !g.occupied && !this.gateReservations.has(ap.id + ':' + g.id));
    let n = 0;
    for (const g of gates) {
      if (this.flights.length >= this.maxFlights()) continue;
      const cargo = g.cargo;
      const types = typesFor(ap, cargo).filter((id) => TYPES[id] && fitsGate(g, ap, id));
      if (!types.length) continue;

      // Give Code-F stands a meaningful chance to seed one A380 at Medium traffic or above.
      const alreadyHasA380 = this.flights.some((flight) => flight.typeId === 'A388'
        && (flight.ap === ap || flight.dest === ap));
      const seedA380 = !cargo && g.superHeavy && this.level >= 2 && !alreadyHasA380
        && types.includes('A388') && R() < 0.38;
      if (!seedA380 && R() > frac) continue;

      let typeId = seedA380 ? 'A388' : pickTrafficType(types, { gate: g, cargo });
      const airline = airlineFor(TYPES[typeId], ap, cargo);
      // At an airline hub, reinforce an existing type/operator pairing often
      // enough for realistic banks of two, three or four matching aircraft.
      if (!cargo && airline?.fleet?.length) {
        const sameTypePool = this.flights.filter((prior) => prior.ap === ap
          && prior.airline === airline.id && airline.fleet.includes(prior.typeId)
          && types.includes(prior.typeId) && fitsGate(g, ap, prior.typeId)
          && this.flights.filter((other) => other.ap === ap && other.airline === airline.id && other.typeId === prior.typeId).length < 4);
        if (sameTypePool.length && R() < 0.52) {
          typeId = sameTypePool[Math.floor(R() * sameTypePool.length)].typeId;
        }
      }
      const f = new AIFlight(this, { typeId, airline, ap, dest: null });
      this.flights.push(f);
      this.pickDest(ap, typeId, airline, f);
      // staggered departures: the first couple leave soon so the airport comes alive immediately
      const primeCandidate = initial && n < 2;
      f.parkAt(ap, g, { turnaround: primeCandidate ? false : R() < 0.45 });
      const primed = primeCandidate && !!f.dest && this.primeInitialTaxi(f);
      // Stagger all remaining gate departures behind the initial taxi movement.
      f.timer = initial && n < 2 ? (primed ? 0 : 35 + n * 45 + R() * 25)
        : Math.max(180, (f.schedule?.turnaroundSeconds || 600) * (0.72 + R() * 0.56));
      n++;
    }
  }
  spawnInbound(ap, dist) {
    if (this.flights.length >= this.maxFlights()) return null;
    const from = AIRPORTS.filter((a) => a !== ap && apDist(a, ap) > 30000);
    const origin = from.length ? pick(from) : AIRPORTS[0];
    const f = this.newFlight(origin, ap, ap.gates.some((g) => g.cargo) && R() < 0.2);
    if (!f) return null;
    if (!this.freeGates(ap, f.typeId, f.id).length
      || (isHeavy(f.t) && ap.size !== 'hub' && !ap.allowWidebody && !this.freeGates(ap, f.typeId, f.id).some((gate) => gate.superHeavy))
      || apDist(origin, ap) > maxRange(f.t)
      || (ap.size === 'small' && !SMALL_OK.includes(f.t.cat))) {
      this.remove(f); return null;
    }
    // Seed arrivals on the selected runway's extended centreline. The previous
    // 13-19 km spawn was inside the arrival pattern, while its IAF was 23-28 km
    // out; aircraft turned back toward a fix behind them and never stabilized.
    f.depAp = origin; f.previousAirportId = origin.id; f.currentOriginId = origin.id;
    f.activeLeg = { ...(f.schedule || {}), fromId: origin.id, toId: ap.id, simulatedInbound: true };
    const approachRunway = this.selectRunway(ap, f.t, 'arrival', f);
    if (!approachRunway) { this.remove(f); return null; }
    const terrainApproach = ['mountain', 'cliff', 'mesa', 'valley'].includes(ap.approachFeature);
    const approachDistance = terrainApproach
      ? clamp(Number(dist) || 36000, 28000, 45000)
      : clamp(Number(dist) || 18500, 15000, 24000);
    const inbound = inboundApproachPoint(approachRunway.end, approachDistance);
    f.x = inbound.x; f.z = inbound.z;
    f.y = ap.elev + 2500 * FT + Math.max(0, approachDistance - 16000) * Math.tan(3 * DEG);
    f.hdg = approachRunway.end.hdg;
    f.v = 250 * KT; f.onGround = false; f.gear = 0; f.engOn = true; f.n1 = 50;
    f.state = 'descent'; f.ap = ap;
    this.arrivalSetup(f, approachRunway);
    // Do not inject arrivals directly onto short final. All AI aircraft use
    // the same managed descent, waypoint sequencing, localizer capture and
    // glideslope capture so they cannot inherit an invalid low-altitude spawn.
    const approachBase = Number.isFinite(f.runwayElev) ? f.runwayElev : ap.elev;
    f.y = Math.max(
      approachBase + 2500 * FT + Math.max(0, approachDistance - 16000) * Math.tan(3 * DEG),
      groundY(f.x, f.z) + f.gearH + 1800 * FT
    );
    this.setLights(f, 'air');
    return f;
  }
  spawnEnroute() {
    if (this.flights.length >= this.maxFlights()) return;
    const a = pick(AIRPORTS); const f = this.newFlight(a, null);
    if (!f || !f.dest) return;
    const b = f.dest; const s = 0.18 + Math.random() * 0.64;
    f.x = lerp(a.x, b.x, s); f.z = lerp(a.z, b.z, s);
    f.y = (17000 + Math.floor(Math.random() * 15) * 1000) * FT; f.cruiseAlt = f.y;
    f.hdg = wrap360(vecHeading(b.x - a.x, b.z - a.z) + (Math.random() - 0.5) * 9); f.v = 300 * KT; f.onGround = false; f.gear = 0; f.engOn = true; f.n1 = 82;
    f.depAp = a; f.previousAirportId = a.id; f.currentOriginId = a.id;
    f.activeLeg = { ...(f.schedule || {}), fromId: a.id, toId: b.id, simulatedEnroute: true };
    f.ap = b; f.state = 'cruise'; this.setLights(f, 'air');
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
    this.clock += dt;
    const cam = G.camera.position;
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
      this._spawnT = 35 + R() * 55;
      const near = AIRPORTS.filter((a) => apDist(a, P.fm.pos) < 40000);
      if (near.length && R() < 0.7) this.spawnInbound(pick(near), 40000 + R() * 15000);
      else this.spawnEnroute();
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
    if (phase !== 'park') f.closeDoors();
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
    root.rotation.set(f.roll * DEG, headingToRotY(f.hdg), f.pitch * DEG, 'YZX');
    const focused = f === this.G.camFocus;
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
    const idSeed = Number.parseInt(String(f.id).replace(/\D/g, ''), 10) || 1;
    const gustFlex = Math.sin((this.G.t || 0) * 3.2 + idSeed * 0.61) * clamp(turbulence * 0.32, 0, 0.38);
    const gustLoad = !f.onGround ? clamp(turbulence * 0.12 + Math.abs(f.vs || 0) * 0.014, 0, 0.42) + gustFlex : gustFlex * 0.55;
    const wingElasticity =
      f.t.cat === 'wide' || f.t.cat === 'jumbo' ? 0.022 :
      f.t.cat === 'narrow' ? 0.018 :
      f.t.cat === 'regional' ? 0.016 :
      f.t.cat === 'turboprop' ? 0.014 :
      f.t.cat === 'bizjet' ? 0.016 : 0.012;
    const groundRoll = f.onGround ? smooth01((f.v - 3) / 24) * 0.14 : 0;
    const loadFactor = f.onGround ? groundRoll : clamp(bankLoad + gustLoad, -0.45, 3.4);
    const flexTarget = f.t.span * wingElasticity * (loadFactor + gustFlex * (f.onGround ? 0.6 : 0));
    st.wingFlex = lerp(st.wingFlex || 0, flexTarget, 1 - Math.exp(-visualDt * 3.6));
    const iasKt = Math.max(0, f.v / KT);
    const flightPathAngle = Math.atan2(f.vs || 0, Math.max(25, f.v)) / DEG;
    const alpha = Math.max(0, (f.pitch || 0) - flightPathAngle);
    const highAoA = smooth01(clamp((alpha - 6.5) / 6.5, 0, 1)) * smooth01(clamp((iasKt - 55) / 30, 0, 1));
    const highLoad = smooth01(clamp((loadFactor - 1.15) / 0.65, 0, 1)) * 0.7;
    const humidity = 0.4 + (wx?.cover || 0) * 0.5 + (wx?.precip || 0) * 0.3;
    const coldMoisture = clamp((f.y - 6000 * FT) / (24000 * FT), 0, 1);
    const vaporTarget = (highAoA + highLoad) * humidity * (0.48 + coldMoisture * 0.52);
    st.vapor = (st.vapor || 0) + (clamp(vaporTarget * (f.y < 6000 ? 0.68 : 0.5), 0, 0.62) - (st.vapor || 0)) * Math.min(1, visualDt * 3.5);
    const cloudDensity = this.G.weather?.cloudDensityAt ? this.G.weather.cloudDensityAt(f) : (wx?.cover || 0);
    st.cloudFlowSpeed = Math.max(0, f.v || 0);
    st.cloudFade = (st.cloudFade || 0) + (clamp(cloudDensity * 1.1, 0, 1) - (st.cloudFade || 0)) * (1 - Math.exp(-visualDt * 2.5));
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
    const h = headingVec(f.hdg);
    const speed = Math.max(0, f.v || 0);
    const ownId = Number(String(f.id || '').replace(/\D/g, '')) || 0;
    const check = (x, z, len) => {
      const dx = x - f.x, dz = z - f.z;
      const forward = dx * h.x + dz * h.z;
      const lateral = Math.abs(dx * -h.z + dz * h.x);
      const safeGap = Math.max(38, (f.t.L + len) * 0.5 + 16);
      if (forward > 0 && forward < safeGap + speed * 5 && lateral < 18) return true;
      return false;
    };
    for (const o of this.flights) {
      if (o === f || !o.onGround) continue;
      const activeGroundState = ['taxiOut', 'taxiIn', 'exit', 'lineup', 'holdShort', 'takeoffRoll'].includes(o.state)
        || (o.state === 'pushback' && (o.pushAnim || o.client));
      if (!activeGroundState) continue;
      const dx = o.x - f.x, dz = o.z - f.z;
      const distance = Math.hypot(dx, dz);
      const safeGap = Math.max(38, (f.t.L + o.t.L) * 0.5 + 16);
      const oh = headingVec(o.hdg);
      const dot = oh.x * h.x + oh.z * h.z;
      // Immediate nose-to-tail or crossing protection.
      if (check(o.x, o.z, o.t.L)) {
        if (distance < safeGap && dot > 0.35) return true;
        if (dot <= 0.35 && ownId > (Number(String(o.id || '').replace(/\D/g, '')) || 0)) return true;
      }
      // Predict a short ground-movement window so aircraft approaching a taxiway
      // intersection yield before their noses reach the conflict point.
      const ov = Math.max(0, o.v || 0);
      const rvx = h.x * speed - oh.x * ov;
      const rvz = h.z * speed - oh.z * ov;
      const closingSq = rvx * rvx + rvz * rvz;
      if (closingSq < 0.04) continue;
      const tClosest = clamp(-(dx * rvx + dz * rvz) / closingSq, 0, 8);
      if (tClosest < 0.5) continue;
      const px = dx - rvx * tClosest;
      const pz = dz - rvz * tClosest;
      const predictedGap = Math.hypot(px, pz);
      const crossing = dot < 0.75;
      const required = crossing ? Math.max(24, (f.t.L + o.t.L) * 0.28 + 12) : safeGap;
      if (predictedGap < required && ownId > (Number(String(o.id || '').replace(/\D/g, '')) || 0)) return true;
    }
    const P = this.G.player;
    if (P && P.fm.onGround) {
      const px = P.fm.pos.x, pz = P.fm.pos.z;
      const playerLength = P.t?.L || 18;
      if (check(px, pz, playerLength)) return true;
      const dx = px - f.x, dz = pz - f.z;
      const gap = Math.hypot(dx, dz);
      const safe = Math.max(35, (f.t.L + playerLength) * 0.5 + 14);
      if (gap < safe + speed * 4) return true;
    }
    return false;
  }
  // convert graph nodes to ground path points; marks points where a runway is entered
  nodesToPts(ap, nodes) {
    const pts = [];
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      const p = { x: n.x, z: n.z, id: n.id, kind: n.kind };
      if (n.noFillet) p.noFillet = true;
      if (Number.isFinite(n.r)) p.r = n.r;
      if (Number.isFinite(n.slow)) p.slow = n.slow;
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
        if (f.client && f.timer > 60 && f.timer < 75 && !f._prep && G.ground.aiReady(f.id)) {
          f._prep = true; f._prepD = true; G.ground.aiPrepare(f.id);
        }
        if (f.timer <= 0) {
          if (f._groundTurnPending && !f.client) f.registerGround(false);
          if (f.client && !G.ground.aiReady(f.id)) { f.timer = 10; break; }
          if (f._groundTurnPending && !f.client) f._groundTurnPending = false; // off-screen services complete on the scheduled turnaround clock
          if (!f.dest || f.dest === f.ap) {
            if (!this.pickDest(f.ap, f.typeId, f.al, f)) { f.timer = 180 + R() * 120; break; }
          }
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
          f.gate = null; f.pushDone = false; f.closeDoors();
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
        if (f.timer > 8 && !this.arrivalClose(f.ap, r.rw, 6)) {
          // Build the paved path before locking the runway. If a layout ever
          // lacks a valid connector, the aircraft remains safely hold-short
          // without reserving the runway indefinitely.
          // Keep some entry-point variation while preserving more runway for rotation.
          const runwayStart = clamp(82 + (f.takeoffPerf - 1) * 90 + R() * 48, 55, 145);
          const entryPath = runwayEntryPath(f.ap, r.rw, r.endIdx, f.holdNode, runwayStart);
          if (entryPath && this.lockRunway(f, f.ap, r.rw)) {
            f.takeoffStartAlong = runwayStart;
            f.path = entryPath;
            f.pi = 0; f._filleted = null; f._p0 = null;
            const e = r.end;
            f.rwU = { x: (e.far.x - e.thr.x) / r.rw.len, z: (e.far.z - e.thr.z) / r.rw.len };
            f.state = 'lineup'; this.setLights(f, 'rwy');
            this.setStopBar(f.ap, f.holdNode?.id, false);
            this.releaseDepartureQueue(f);
            f.say('lineup', { rw: r.end.name });
          }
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
        // Rotate at VR and complete the pitch-up without spending an extra
        // six knots accelerating with the nose still flat on the runway.
        const runwayRemaining = Math.max(120, f.depRw.rw.len - (f.takeoffStartAlong || 100) - 95);
        // Bound the varied VR by the speed achievable before the runway end.
        const safeRunwaySpeed = Math.sqrt(Math.max(0, 2 * accel * runwayRemaining * 0.78));
        const requestedRotateSpeed = f.vr + (f.rotateVariation || 0) * KT;
        const rotateSpeed = Math.min(requestedRotateSpeed, Math.max(20 * KT, safeRunwaySpeed - 16 * KT));
        if (f.v >= rotateSpeed) f.pitch = Math.min(7.2, f.pitch + 4.0 * dt);
        if (f.v >= Math.min(safeRunwaySpeed - 4 * KT, rotateSpeed + 7 * KT) && f.pitch > 6.5) {
          f.state = 'climb'; f.onGround = false; f.steer = 0; f.yawRate = 0; f.depAp = f.ap;
          f.previousAirportId = f.ap.id; f.currentOriginId = f.ap.id; f.legNumber++;
          f.activeLeg = { ...(f.schedule || {}), fromId: f.ap.id, toId: f.dest.id, tailNumber: f.tailNumber,
            flightNumber: f.flightNumber, legNumber: f.legNumber, actualOffBlockAt: this.clock };
          f.cruiseAlt = this.cruiseAltFor(f); f.timer = 0; f.vs = 0.5;
          f.ap = f.dest; this.arrivalSetup(f);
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
        // Select the first forward high-speed exit with enough runway remaining
        // to decelerate smoothly. Keep a rolling taxi speed through the turn.
        const runwayAxis = headingVec(rw.hdg);
        const travelDirection = u.x * runwayAxis.x + u.z * runwayAxis.z >= 0 ? 1 : -1;
        if (!f.exitN) {
          const need = Math.max(0, (f.v * f.v - 100) / 4) + 55;
          const available = (list) => (list || []).filter((exit) => exit.direction === travelDirection)
            .filter((exit) => alongOf(exit.runwayNode) > along + need)
            .sort((a, b) => alongOf(a.runwayNode) - alongOf(b.runwayNode));
          // Use a high-speed exit at designated major hubs when one is safely
          // reachable; otherwise vacate through a conventional 90-degree turnoff.
          const rapidCandidates = available(rw.rapidExitNodes);
          const conventionalCandidates = available((rw.exitNodes || []).filter((exit) => !exit.rapid));
          f.exitN = rapidCandidates[0] || conventionalCandidates[0] || null;
        }
        let vt = 10;
        if (f.exitN) {
          const rem = alongOf(f.exitN.runwayNode) - along;
          vt = Math.min(23, Math.max(10, Math.sqrt(Math.max(0, 100 + 2 * 1.8 * (rem - 85)))));
        }
        const runwayRemaining = Math.max(0, rw.len - along);
        const wxRollout = this.G.weather?.sample?.(f.x, f.z);
        const wetPenalty = clamp((wxRollout?.precip || 0) * 0.55, 0, 0.55);
        // Use the low-speed braking figure for the runway-end safety envelope;
        // actual high-speed braking is stronger, so this remains conservative.
        const safeStopRoom = Math.max(0, runwayRemaining - 55);
        const endSafeSpeed = Math.sqrt(2 * 1.8 * safeStopRoom);
        vt = Math.min(vt, endSafeSpeed);
        const dec = f.v > 25 ? 2.4 - wetPenalty * 0.8 : 1.8 - wetPenalty * 0.45;
        f.v = f.v > vt ? Math.max(vt, f.v - dec * dt) : Math.min(vt, f.v + 0.6 * dt);
        f.hdg = wrap360(e.hdg - clamp(cross * 0.6, -3, 3));
        const h = headingVec(f.hdg); f.x += h.x * f.v * dt; f.z += h.z * f.v * dt; f.y = groundY(f.x, f.z) + f.gearH - 0.18;
        // Commit to the selected exit before the aircraft passes it. The old
        // ordering cleared an exit inside 35 m before the <75 m turnoff test,
        // so aircraft could repeatedly skip every exit and roll to the runway end.
        const exitRemaining = f.exitN ? alongOf(f.exitN.runwayNode) - along : Infinity;
        if (f.exitN && exitRemaining < 92) {
          const selected = f.exitN; f.exitN = null;
          const exitNode = selected.exitNode, taxiNode = selected.taxiNode;
          // Track the runway centreline until the aircraft reaches the exit junction.
          // Starting directly at exitNode caused the follower to cut across the shoulder.
          f.path = selected.pathNodes?.length
            ? this.nodesToPts(f.ap, selected.pathNodes)
            : [
                { x: selected.runwayNode.x, z: selected.runwayNode.z, slow: 18 },
                { x: exitNode.x, z: exitNode.z, slow: 14 },
                { x: taxiNode.x, z: taxiNode.z, slow: 10 },
              ];
          f.pi = 0; f._filleted = null; f.state = 'exit'; f.rev = 0;
          f.exitHold = taxiNode; f.noStop = true;
        } else if (f.exitN && exitRemaining < -35) {
          f.exitN = null;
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
          if (!g || !this.beginTaxiIn(f, g)) { f.state = 'gateWait'; f.timer = 0; f.v = 0; break; }
        }
        break;
      }
      case 'gateWait': {
        f.n1T = 18; f.v = 0;
        const g = this.chooseGate(f);
        if (g && this.beginTaxiIn(f, g)) break;
        f.timer += dt;
        if (f.timer > 900) f.timer = 0;
        break;
      }
      case 'taxiIn': {
        f.n1T = f.v < 3 ? 28 : 22;
        if (f.pi >= f.path.length - 3) f.lights.taxi = false;
        if (this.follow(f, dt, 9)) {
          const g = f.gate; const o = gateOriginFor(g, f.vis); f.setPose(o.x, o.z, g.hdg, 0);
          f.state = 'parked'; f.engOn = false; f.n1T = 0; this.setLights(f, 'park'); f.lights.beacon = true; f._beaconOffT = 30;
          if (f.activeLeg) {
            const completed = { ...f.activeLeg, actualOnBlockAt: this.clock, arrivalAirportId: f.ap.id };
            f.flightHistory.push(completed);
            if (f.flightHistory.length > 20) f.flightHistory.shift();
            f.previousAirportId = completed.fromId || f.previousAirportId;
            f.destinationHistory.push(f.ap.id);
            if (f.destinationHistory.length > 8) f.destinationHistory.shift();
          }
          f.airportHistory.push(f.ap.id);
          if (f.airportHistory.length > 24) f.airportHistory.shift();
          f.activeLeg = null; f.dest = null; f.routePlan = null;
          this.pickDest(f.ap, f.typeId, f.al, f);
          f.timer = f.schedule?.turnaroundSeconds || (240 + R() * 180);
          f._prep = false; f._prepD = false;
          f.registerGround(true);
          f.say('parked', { gate: g.id, nextDestination: f.dest?.id || null, routeClass: f.schedule?.routeClass || null });
        }
        break;
      }
      case 'parkedWait': f.timer -= dt; if (f.timer < -120) f.dead = true; break;
      default: break;
    }
    if (f.state === 'parked' && f._beaconOffT != null) { f._beaconOffT -= dt; if (f._beaconOffT <= 0) { f.lights.beacon = false; f._beaconOffT = null; } }
  }
  chooseGate(f) {
    const free = this.freeGates(f.ap, f.typeId, f.id);
    if (f.destGate && free.includes(f.destGate)) return f.destGate;
    if (!free.length) return null;
    const remote = free.filter((g) => g.remote);
    const terminal = free.filter((g) => !g.remote);
    // Give some arrivals a bus gate so the remote apron is part of normal operations.
    const pool = remote.length && terminal.length && R() < 0.28 ? remote : terminal.length ? terminal : remote;
    // Spread arrivals across the available concourses instead of repeatedly
    // choosing only the three most central gate positions. Keep jetbridge
    // stands preferred for aircraft that can use them.
    const bridged = pool.filter((gate) => gate.jetbridge);
    const candidates = bridged.length ? bridged : pool;
    return candidates[Math.floor(R() * candidates.length)];
  }
  beginTaxiIn(f, g) {
    if (!f || !g || !f.exitHold) return false;
    const lane = f.ap.nodes[g.laneNode];
    const tp = lane ? taxiPath(f.ap, f.exitHold.id, lane.id) : null;
    if (!tp) return false;
    f.gate = g; g.occupied = f.id; this.releaseDestination(f);
    f.path = [...this.nodesToPts(f.ap, tp.path).slice(1, -1), ...this.gateEntry(f, g, tp.path.length > 1 ? tp.path[tp.path.length - 2] : f.exitHold)];
    f.pi = 0; f.state = 'taxiIn'; f.say('taxiIn', { route: tp.route, gate: g.id });
    return true;
  }
  // path from the apron lane into a nose-in stand: smooth quarter-turn off the lane, then straight to the stop line.
  // `ref` is the taxi node we arrive from (decides which way along the lane we travel)
  gateEntry(f, g, ref) {
    const ap = f.ap; const lane = ap.nodes[g.laneNode];
    const o = gateOriginFor(g, f.vis); const fg = headingVec(g.hdg);
    const toO = (o.x - lane.x) * fg.x + (o.z - lane.z) * fg.z;
    const Rr = clamp(toO * 0.55, 12, 32);
    // Finger-pier taxilanes run parallel to the pier (airport V axis).
    // Legacy nose-in rows use the runway-parallel U axis.
    const laneAxis = g.concourseSide != null
      ? headingVec(ap.H + 90)
      : headingVec(ap.H);
    const approachDot = ref
      ? (lane.x - ref.x) * laneAxis.x + (lane.z - ref.z) * laneAxis.z
      : 1;
    const sgn = Math.abs(approachDot) < 0.5 ? 1 : approachDot >= 0 ? 1 : -1;
    const ld = { x: laneAxis.x * sgn, z: laneAxis.z * sgn };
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
    return { x: e.thr.x - u.x * along - u.z * cross, z: e.thr.z - u.z * along + u.x * cross };
  }
  // Choose the side of the arrival pattern with the clearest terrain corridor.
  // Airport specs can explicitly set approachSide; otherwise sample both sides of
  // the runway and prefer the lower surrounding terrain, retaining current-side bias on ties.
  chooseApproachSide(f, cross = 0) {
    const ap = f.ap;
    if (ap.approachSide === 1 || ap.approachSide === -1) return ap.approachSide;
    const offsets = ap.approachFeature === 'mountain' || ap.approachFeature === 'cliff' || ap.approachFeature === 'mesa'
      ? [9000, 8200, 6800, 5200, 3600] : ap.size === 'small' ? [4200, 5200, 4200] : [6500, 7600, 6500];
    const stations = offsets.length === 5 ? [30000, 22000, 15000, 9000, 5000] : [22000, 16500, 11500];
    const score = (side) => {
      let total = 0;
      for (let i = 0; i < stations.length; i++) {
        const p = this.rwPoint(f, stations[i], side * offsets[i]);
        const terrain = groundY(p.x, p.z);
        total += Math.max(0, terrain - f.runwayElev - 80);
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
    if (Math.abs(left - right) < 35) return Math.abs(cross) > 1200 ? Math.sign(cross) : 1;
    return left < right ? -1 : 1;
  }

  // Select the runway from wind, aircraft performance and traffic, then build
  // an arrival that resembles a managed STAR -> downwind/base -> final sequence.
  arrivalSetup(f, selectedRunway = null) {
    const ap = f.ap;
    const r = selectedRunway || this.selectRunway(ap, f.t, 'arrival', f);
    if (!r) { f.dead = true; return; }
    const rw = r.rw, endIdx = r.endIdx;
    const end = rw.ends[endIdx];
    f.arrRw = { rw, end, endIdx }; f.rw = rw;
    f.rwU = { x: (end.far.x - end.thr.x) / rw.len, z: (end.far.z - end.thr.z) / rw.len };
    // Airport metadata elevation can differ from the actual runway deck. Use
    // the selected threshold's surface height for the entire vertical profile.
    f.runwayElev = groundY(end.thr.x, end.thr.z);
    // Stagger touchdown targets along the usable runway instead of clustering every arrival at one point.
    f.touchdownDistance = clamp(rw.len * (0.14 + R() * 0.11), 180, Math.min(720, rw.len * 0.32));
    const terrainApproach = ['mountain', 'cliff', 'mesa', 'valley'].includes(ap.approachFeature);
    const patternFt = terrainApproach ? 5200 : ap.size === 'hub' ? 3000 : ap.size === 'small' ? 2000 : 2500;
    f.patAlt = f.runwayElev + patternFt * FT;
    f.approachSide = this.chooseApproachSide(f, this.rwFrame(f, f.x, f.z).cross);
    f.approachProfile = ap.approachFeature || 'standard';
    this.planPattern(f);
  }
  planPattern(f) {
    const { along, cross } = this.rwFrame(f, f.x, f.z);
    const side = this.chooseApproachSide(f, cross);
    f.approachSide = side;
    const mountainProfile = ['mountain', 'cliff', 'mesa', 'valley'].includes(f.approachProfile);
    const routeSpread = f.routeSpread || (f.routeSpread = 0.88 + Math.random() * 0.24);
    const offset = (mountainProfile ? (isHeavy(f.t) ? 10500 : 8200) : f.ap.size === 'small' ? 4800 : isHeavy(f.t) ? 8200 : 6800) * routeSpread;
    const wps = [];
    if (mountainProfile) {
      // Terrain-aware arrival: stay high and wide around the ridge, then make
      // a deliberate base-to-final turn only after reaching the clear side.
      wps.push({ ...this.rwPoint(f, 30000, side * offset), name: 'RIDGE-IAF' });
      wps.push({ ...this.rwPoint(f, 20500, side * offset * 0.92), name: 'RIDGE-DOWNWIND' });
      wps.push({ ...this.rwPoint(f, 11200, side * offset * 0.78), name: 'MOUNTAIN-BASE' });
      wps.push({ ...this.rwPoint(f, 6200, side * 2600), name: 'LATE-INTERCEPT' });
      wps.push({ ...this.rwPoint(f, 3300, 0), name: 'FAF' });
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
  planRecoveryIntercept(f) {
    const { along, cross } = this.rwFrame(f, f.x, f.z);
    const side = this.chooseApproachSide(f, cross);
    const offset = ['mountain', 'cliff', 'mesa', 'valley'].includes(f.approachProfile)
      ? 9000 : f.ap.size === 'small' ? 4800 : isHeavy(f.t) ? 8200 : 6800;
    // Always rejoin from a real downwind/base leg. Do not generate an IAF
    // behind the aircraft's current position, which can create endless turns.
    const downwindAlong = Math.max(22000, Math.max(0, along) + 9000);
    f.wps = [
      { ...this.rwPoint(f, clamp(downwindAlong, 22000, 36000), side * offset), name: 'RECOVERY-DOWNWIND' },
      { ...this.rwPoint(f, 15000, side * offset * 0.72), name: 'RECOVERY-BASE' },
      { ...this.rwPoint(f, 10500, side * 2600), name: 'RECOVERY-INTERCEPT' },
      { ...this.rwPoint(f, 7500, 0), name: 'FAF' }
    ];
    f.wpi = 0;
    f.approachSide = side;
    f.state = 'arrive';
    f.gsCap = false;
    f.vsCmd = null;
    f.spoilers = 0;
    f.holdT = 0;
    f.holdHdg = null;
    f._arriveWatchIndex = -1;
    f._arriveWatchDist = Infinity;
    f._arriveStall = 0;
    f.timer = 0;
  }
  distToGo(f) {
    if (!f.wps) return apDist(f, f.ap);
    let d = 0, px = f.x, pz = f.z;
    for (let i = f.wpi; i < f.wps.length; i++) { const w = f.wps[i]; d += Math.hypot(w.x - px, w.z - pz); px = w.x; pz = w.z; }
    const e = f.arrRw.end; d += Math.hypot(e.thr.x - px, e.thr.z - pz);
    return d;
  }
  // lateral guidance along the waypoint list; returns the heading to fly and true when the list is finished
  navWps(f) {
    let w = f.wps[f.wpi];
    while (w) {
      const d = Math.hypot(w.x - f.x, w.z - f.z);
      const brg = vecHeading(w.x - f.x, w.z - f.z);
      // Turn anticipation uses an aircraft-specific bank limit and groundspeed,
      // rather than one fixed turn radius for every airframe.
      const next = f.wps[f.wpi + 1];
      const nextBrg = next ? vecHeading(next.x - w.x, next.z - w.z) : f.arrRw.end.hdg;
      const turnBank = isHeavy(f.t) ? 20 : f.t.cat === 'ga' ? 22 : f.t.cat === 'turboprop' ? 24 : 27;
      const radius = (f.v * f.v) / (9.81 * Math.tan(turnBank * DEG));
      const lead = clamp(radius * Math.tan(Math.min(80, Math.abs(angDiff(brg, nextBrg))) * DEG / 2), 450, 6200);
      if (d < lead || (d < 3200 && Math.abs(angDiff(f.hdg, brg)) > 105)) { f.wpi++; w = f.wps[f.wpi]; continue; }
      return { hdg: brg, done: false };
    }
    return { hdg: f.arrRw.end.hdg, done: true };
  }
  stepAir(f, dt) {
    f.onGround = false;
    const ap = f.ap;
    let tgtHdg = f.hdg, tgtAlt = f.y, tgtSpd = f.v, vsUp = 12, vsDn = 9, maxBank = 25;
    const runwayElev = Number.isFinite(f.runwayElev) ? f.runwayElev : ap.elev;
    const apAgl = f.y - runwayElev;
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
      let nav = this.navWps(f);
      tgtHdg = nav.hdg;
      const dTogo = this.distToGo(f);
      // Arrival routes must make measurable progress. A stale waypoint or a
      // repeated turn can otherwise leave an aircraft circling forever in ARRIVE.
      if (f.state === 'arrive') {
        const wp = f.wps?.[f.wpi];
        const wpDist = wp ? Math.hypot(wp.x - f.x, wp.z - f.z) : Infinity;
        if (f._arriveWatchIndex !== f.wpi || !Number.isFinite(f._arriveWatchDist)) {
          f._arriveWatchIndex = f.wpi;
          f._arriveWatchDist = wpDist;
          f._arriveStall = 0;
        } else if (wpDist < f._arriveWatchDist - 8) {
          f._arriveWatchDist = wpDist;
          f._arriveStall = 0;
        } else {
          f._arriveStall = (f._arriveStall || 0) + dt;
        }
        if (f._arriveStall > 38) {
          const frame = this.rwFrame(f, f.x, f.z);
          if ((f._arriveRecoveries || 0) < 1) {
            f._arriveRecoveries = 1;
            this.planRecoveryIntercept(f);
            nav = this.navWps(f);
            tgtHdg = nav.hdg;
          } else if (frame.along > 9000) {
            // Last-resort bounded intercept: one centreline join and the FAF,
            // never another full pattern that can reproduce the same orbit.
            f._arriveRecoveries = 2;
            const joinAlong = clamp(frame.along - 2600, 8200, 15000);
            f.wps = [
              { ...this.rwPoint(f, joinAlong, clamp(frame.cross * 0.18, -2200, 2200)), name: 'DIRECT-INTERCEPT' },
              { ...this.rwPoint(f, 7500, 0), name: 'FAF' },
            ];
            f.wpi = 0;
            f._arriveWatchIndex = -1;
            f._arriveWatchDist = Infinity;
            f._arriveStall = 0;
            nav = this.navWps(f);
            tgtHdg = nav.hdg;
          } else {
            this.goAround(f);
            return;
          }
        }
      }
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
      if (f.wps[f.wpi] && ['BASE', 'INTERCEPT'].includes(f.wps[f.wpi].name)) f.flaps = Math.max(f.flaps, 0.4);

      const { along, cross } = this.rwFrame(f, f.x, f.z);
      // Capture the localizer while there is still distance to correct the
      // vertical path; being high at the FAF alone should not force a full orbit.
      const localizerCapture = along > 7000 && along < 26000
        && Math.abs(cross) < Math.max(650, f.arrRw.rw.width * 1.5)
        && Math.abs(angDiff(f.hdg, f.arrRw.end.hdg)) < 25;
      if (nav.done || localizerCapture) {
        const aligned = along > 4000 && along < 24000
          && Math.abs(cross) < Math.max(250, f.arrRw.rw.width * 0.85)
          && Math.abs(angDiff(f.hdg, f.arrRw.end.hdg)) < 15;
        // If the waypoint list ends before the aircraft is established on
        // the runway centreline, do not keep steering at the runway from a
        // stale terminal waypoint. Rebuild a bounded downwind/base intercept
        // from the aircraft's current position so it has a real route to fly.
        if (nav.done && !aligned && along > 5000) {
          this.planRecoveryIntercept(f);
          tgtHdg = this.navWps(f).hdg;
        // Only aircraft ahead on this runway can delay this arrival.
        } else {
          const trafficGap = this.gapAhead(f, along);
          if (trafficGap < 10000 && along > 8000) {
            // Re-sequence with a defined downwind/base route. A heading-only
            // traffic hold can look like an endless orbit when the aircraft
            // rejoins from a poor position.
            this.planRecoveryIntercept(f);
            tgtHdg = this.navWps(f).hdg;
          } else if (!aligned && along < 5000) {
          this.goAround(f);
          return;
        } else if (!aligned) {
          // Continue a controlled localizer intercept rather than declaring final
          // while still significantly displaced from the runway course.
          tgtHdg = wrap360(f.arrRw.end.hdg - clamp(Math.atan2(cross, Math.max(1800, along)) * RAD * 1.8, -35, 35));
          } else {
            f.state = 'final'; f.gsCap = false; f.timer = 0; f.say('final', { rw: f.arrRw.end.name });
          }
        }
      }
      this.setLights(f, 'air');
    } else if (f.state === 'hold') {
      // A hold is a temporary sequencing action, never a permanent orbit.
      // Release after the maximum delay even if a stale traffic estimate remains.
      f.holdT -= dt;
      // Keep a fixed, bounded hold heading. Recomputing this from the current
      // heading every frame creates a moving target and makes the aircraft orbit.
      tgtHdg = Number.isFinite(f.holdHdg) ? f.holdHdg : wrap360(f.hdg + f.holdDir * 40);
      tgtSpd = Math.max(this.t2vapp(f) * 1.45 * KT, 150 * KT);
      tgtAlt = Math.max(f.patAlt, f.y - 600 * dt);
      vsDn = 15;
      f.spoilers = f.y - f.patAlt > 200 ? 0.6 : 0;
      if (f.holdT <= 0) {
        const holdAlong = this.rwFrame(f, f.x, f.z).along;
        const trafficStillClose = this.gapAhead(f, holdAlong) < 4200;
        if (!trafficStillClose || f.holdT < -20) {
          f.patAlt = Math.min(f.patAlt, Math.max(runwayElev + 1800 * FT, f.y - 1800 * FT));
          this.planRecoveryIntercept(f);
        }
      }
    } else if (f.state === 'goAround') {
      const e = f.arrRw.end;
      const missedSide = f.approachSide || 1;
      const missedHeading = wrap360(e.hdg + missedSide * 18);
      tgtHdg = apAgl < 1500 * FT ? e.hdg : missedHeading;
      tgtAlt = runwayElev + 3000 * FT;
      tgtSpd = Math.max(f.v, f.vref + 25 * KT);
      vsUp = 10; maxBank = apAgl < 400 * FT ? 3 : 25; f.spoilers = 0; f.rev = 0;
      if (apAgl > 200 * FT) f.gear = 0;
      if (apAgl > 800 * FT) f.flaps = Math.max(0.4, f.flaps - 0.1 * dt);
      if (f.y > runwayElev + 2700 * FT) {
        f.patAlt = Math.max(f.patAlt || runwayElev, runwayElev + 3000 * FT);
        this.planRecoveryIntercept(f);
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
      const interceptAngle = Math.atan2(cross, Math.max(900, along)) * RAD;
      tgtHdg = wrap360(e.hdg - clamp(interceptAngle * (along < 3000 ? 1.8 : 1.55), -32, 32));
      maxBank = hRw < 60 ? 4 : hRw < 300 ? 12 : 25;
      // glideslope: 3 degrees to a 50 ft threshold crossing; captured from below
      const thresholdElev = Number.isFinite(f.runwayElev) ? f.runwayElev : groundY(e.thr.x, e.thr.z);
      const gsAlt = thresholdElev + Math.max(0, along) * Math.tan(3 * DEG) + 15;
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
      // Keep a modest, aircraft-class-specific speed margin on final. The
      // previous +30 to +48 kt target left many aircraft fast close to touchdown.
      const finalAddKt = f.t.cat === 'ga' ? 12
        : f.t.cat === 'turboprop' ? 18
          : isHeavy(f.t) ? 25 : f.t.cat === 'bizjet' ? 20 : 20;
      const finalFast = Math.max(vapp + 6 * KT, Math.min(vapp + finalAddKt * KT, 195 * KT));
      tgtSpd = along > 12000 ? finalFast
        : along > 7000 ? lerp(vapp + 8 * KT, finalFast, (along - 7000) / 5000)
          : vapp;
      if (along < 13000) f.gear = 1;
      f.flaps = Math.max(f.flaps, along < 7000 ? 1 : f.gsCap ? 0.65 : 0.4);
      f.spoilers = 0;
      this.setLights(f, 'rwy');
      // spacing on final: slow early behind slower traffic, make a 360 if too close, go around only on short final
      const gap = this.gapAhead(f, along);
      if (gap < 14000) tgtSpd = Math.min(tgtSpd, vapp);
      if (gap < 8500 && along > 9000 && f.state === 'final') {
        // A short-final conflict is a go-around, not a 360-degree orbit.
        this.goAround(f);
        return;
      }
      if (along < 7000 && !f.lock) {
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
          Math.abs(f.y - gsAlt) > stableAltitudeError ||
          f.vs < -11.8 ||
          f.v > vapp + 30 * KT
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
        const flareFrame = this.rwFrame(f, f.x, f.z);
        const runwayAlongNow = -flareFrame.along;
        const distanceToTouchdown = Math.max(0, (f.touchdownDistance || 300) - runwayAlongNow);
        const sinkNeeded = hRw / Math.max(0.8, distanceToTouchdown / Math.max(60, f.v));
        const profileMix = f.landingStyle === 'soft' ? 0.72 : f.landingStyle === 'firm' ? 0.18 : 0.45;
        const sinkTarget = clamp(sinkNeeded * (1 - profileMix) + (f.touchdownSink || 0.85) * profileMix, 0.45, 1.8);
        f.vs = lerp(f.vs, -sinkTarget + flareGust, k);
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
        const touchdownFrame = this.rwFrame(f, f.x, f.z);
        const runwayAlong = -touchdownFrame.along;
        const onRunwaySurface = runwayAlong >= -8 && runwayAlong <= f.arrRw.rw.len + 8
          && Math.abs(touchdownFrame.cross) <= Math.max(2, f.arrRw.rw.width * 0.5 - 3);
        const runwayRemaining = Math.max(0, f.arrRw.rw.len - runwayAlong);
        const stoppingDistance = (f.v * f.v) / (2 * 1.8);
        const landingEnvelopeUnsafe = touchdownFrame.along > 25 || runwayRemaining < stoppingDistance + 45;
        const runwayLockValid = !!f.lock && this.locks.get(f.lock) === f.id;
        if (f.y <= gy2 && onRunwaySurface && !landingEnvelopeUnsafe && runwayLockValid) {
          f.tdVs = f.vs; f.y = gy2; f.onGround = true; f.state = 'rollout'; f.vs = 0; f.timer = 0; f.say('touchdown');
          f.spoilers = 1;
        } else if (f.y <= gy2 && (!onRunwaySurface || landingEnvelopeUnsafe || !runwayLockValid)) {
          // Never declare a landing on terrain beside or beyond the runway.
          // Recover into a missed approach instead of snapping through the ground.
          f.y = gy2 + 1.2;
          f.vs = Math.max(0.5, f.vs);
          this.goAround(f);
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
    // Damped altitude capture prevents heavy aircraft from hunting above and
    // below the selected cruise level after a climb or a small gust.
    const altitudeError = tgtAlt - f.y;
    const verticalGain = f.state === 'cruise' ? 0.022 : 0.045;
    const verticalDamping = isHeavy(f.t) ? 0.78 : f.t.cat === 'wide' ? 0.70 : 0.62;
    const vsBase = f.vsCmd != null && f.state === 'final'
      ? f.vsCmd
      : clamp(altitudeError * verticalGain - f.vs * verticalDamping, -vsDn, vsUp);
    const vsT = clamp(vsBase + gustVertical, -vsDn, vsUp);
    f.vs += clamp(vsT - f.vs, -1.3 * dt, 1.3 * dt);
    f.y += f.vs * dt;
    const gamma = Math.atan2(f.vs, Math.max(40, f.v)) / DEG;
    const vref = this.t2vapp(f) * KT;
    const aoa = clamp(1.5 + 5 * (vref / Math.max(40, f.v)) ** 2 - f.flaps * 0.8, 1, 9.5);
    f.pitch = lerp(f.pitch, gamma + aoa + gustPitch, 1 - Math.exp(-dt * 1.5));
    const h = headingVec(f.hdg), side = { x: -h.z, z: h.x }; const hs = f.v * Math.cos(gamma * DEG);
    f.x += (h.x * hs + wind.x + side.x * gustSide) * dt;
    f.z += (h.z * hs + wind.z + side.z * gustSide) * dt;
    const climbing = f.state === 'climb' || f.state === 'goAround';
    f.n1T = climbing && f.vs > 2 ? 90 : clamp(52 + (tgtSpd - f.v) * 2.5 + f.vs * 3 + f.flaps * 8 + (f.gear ? 5 : 0), 24, 96);
    if (Math.abs(f.x) > 140000 || Math.abs(f.z) > 140000) f.dead = true;
  }
  // distance to the preceding arrival on the same runway (Infinity when none)
  gapAhead(f, along) {
    let g = Infinity;
    for (const o of this.flights) {
      if (o === f || o.ap !== f.ap || o.rw !== f.rw) continue;
      if (o.state === 'final' || o.state === 'flare') { if (o.distThr < along) g = Math.min(g, along - o.distThr); }
      else if ((o.state === 'rollout' || o.state === 'exit') && o.lock) {
        const otherAlong = this.rwFrame(o, o.x, o.z).along;
        if (otherAlong < along) g = Math.min(g, along - otherAlong);
      }
    }
    return g;
  }
  orbit(f, why) { f.state = 'hold'; f.holdT = why === 'traffic' ? 45 : 35; f.holdDir = this.rwFrame(f, f.x, f.z).cross >= 0 ? 1 : -1; f.holdHdg = wrap360(f.hdg + f.holdDir * 40); f.vsCmd = null; }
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
