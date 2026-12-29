// Navigation database: waypoints, VORs, ILS per runway end, route building for the FMC.
import { AIRPORTS, CITIES } from '../world/geography.js';
import { NM, FT, DEG, headingVec, vecHeading, wrap360, rng, clamp } from '../core/math.js';

const R = rng(4242);
const syll = ['KA', 'LO', 'MI', 'RE', 'SA', 'TU', 'VE', 'NO', 'BI', 'DA', 'FE', 'GO', 'HU', 'JI', 'PA', 'RO', 'ZE', 'WI', 'TA', 'LU'];
const used = new Set();
function fixName() {
  for (;;) {
    const n = (syll[(R() * syll.length) | 0] + syll[(R() * syll.length) | 0] + 'X').slice(0, 5).replace(/(.)(.)(.)(.)(.)/, (m) => m);
    const s = n.slice(0, 4) + 'ABCDEFGHKLMNPRSTUVWXYZ'[(R() * 22) | 0];
    if (!used.has(s)) { used.add(s); return s; }
  }
}

export const FIXES = [];
// enroute grid of fixes every ~22km
for (let x = -90000; x <= 90000; x += 22000) for (let z = -90000; z <= 90000; z += 22000) {
  FIXES.push({ id: fixName(), x: x + (R() - 0.5) * 8000, z: z + (R() - 0.5) * 8000, kind: 'fix' });
}
// VOR at each city
export const VORS = CITIES.map((c, i) => ({ id: c.name.replace(/[^A-Z]/gi, '').toUpperCase().slice(0, 3), name: c.name, x: c.x + 3000, z: c.z - 2500, freq: (112.0 + i * 0.35).toFixed(2), kind: 'vor' }));
for (const v of VORS) FIXES.push({ ...v });

// ILS / runway ends
export const ILS = [];
let fq = 108.1;
for (const ap of AIRPORTS) {
  for (const rw of ap.runways) rw.ends.forEach((e, ei) => {
    const ils = { ap: ap.id, rwy: e.name, end: e, rw, endIdx: ei, freq: fq.toFixed(2), course: e.hdg, thr: e.thr, elev: ap.elev, gs: 3.0, ident: 'I' + ap.id.slice(1, 3) + e.name.slice(0, 2) };
    fq += 0.15; if (fq > 111.95) fq = 108.1;
    e.ils = ils;
    ILS.push(ils);
  });
}
export function ilsFor(apId, rwyName) { return ILS.find((i) => i.ap === apId && i.rwy === rwyName); }
export function ilsByFreq(f) { return ILS.filter((i) => Math.abs(+i.freq - +f) < 0.001); }

// Communication frequencies per airport
export function freqsFor(ap) {
  const i = AIRPORTS.indexOf(ap);
  const b = 118 + (i * 0.725) % 17;
  const f = (k) => (Math.round((b + k * 0.175) * 200) / 200).toFixed(3);
  return { atis: f(0), del: ap.size === 'small' ? null : f(1), gnd: f(2), twr: f(3), app: ap.size === 'small' ? null : f(4), dep: ap.size === 'small' ? null : f(5) };
}
export const CENTER = [
  { name: 'Skyreach Center North', freq: '127.350', test: (x, z) => z < 0 },
  { name: 'Skyreach Center South', freq: '132.475', test: (x, z) => z >= 0 },
];

function wpAt(id, x, z, extra = {}) { return { id, x, z, alt: null, spd: null, ...extra }; }

// Shared runway scoring for departures and arrivals. Wind direction is degrees FROM;
// wind speed is m/s. Aircraft can be either a type object or an AI flight with .t.
// Conservative AI landing-runway estimate: touchdown speed, rollout braking,
// aircraft class and a fixed end-of-runway reserve are considered separately
// from takeoff performance. Short runways are not selected when this aircraft
// cannot safely stop within the paved length.
export function landingRunwayRequiredLength(aircraft) {
  const type = aircraft?.t || aircraft;
  if (!type) return 0;
  const category = type.cat || '';
  const vrefKt = clamp(Number(type.vref) || 95, 55, 190);
  const touchdownSpeed = Math.max(45, vrefKt - 5) * 0.514444;
  const conservativeDeceleration = 2.4;
  const groundRoll = touchdownSpeed * touchdownSpeed / (2 * conservativeDeceleration);
  const classReserve = category === 'jumbo' ? 620
    : category === 'wide' ? 520
      : category === 'narrow' ? 430
        : category === 'regional' ? 360
          : category === 'turboprop' ? 300
            : category === 'bizjet' ? 330 : 200;
  const weightReserve = clamp(((Number(type.mass?.mtow) || 60000) - 60000) / 180000, 0, 1) * 100;
  return Math.ceil(groundRoll * 1.18 + classReserve + weightReserve + 90);
}

export function bestRunwayEnd(ap, windDir = 270, windSpd = 0, aircraft = null, options = {}) {
  const type = aircraft?.t || aircraft;
  const category = type?.cat || '';
  const operation = options.operation || 'departure';
  let requiredLength = 0;

  if (type) {
    if (category === 'jumbo') requiredLength = 3300;
    else if (category === 'wide') requiredLength = 2750;
    else if (category === 'narrow') requiredLength = 2100;
    else if (category === 'regional') requiredLength = 1550;
    else if (category === 'turboprop') requiredLength = 1050;
    else if (category === 'bizjet') requiredLength = 1250;
    else requiredLength = 750;

    const mtow = type.mass?.mtow || 0;
    if (mtow >= 300000) requiredLength = Math.max(requiredLength, 3300);
    else if (mtow >= 200000) requiredLength = Math.max(requiredLength, 2800);

    if (operation === 'departure') {
      // Estimate takeoff distance from rated thrust across all engines. The
      // aircraft database stores thrust per engine, not aircraft-wide thrust.
      // Include a conservative low-performance case and clear runway margins.
      const engineCount = Math.max(1, Number(type.engines?.n) || (type.prop ? 1 : 2));
      const thrust = Math.max(8000, Number(type.thrust) || 30000) * engineCount;
      const weight = Math.max(1800, Number(mtow) || 18000);
      const categoryFactor = category === 'ga' ? 1.08 : category === 'turboprop' ? 0.92
        : category === 'wide' || category === 'jumbo' ? 0.86 : 1;
      const acceleration = clamp((thrust / weight) * 0.88 * categoryFactor * 0.94, 0.72, 2.8);
      const drag = category === 'wide' || category === 'jumbo' ? 0.0032 : 0.0038;
      const vr = (Number(type.vr) || (Number(type.vref) || 110) + 5) + 8;
      const targetSpeed = vr * 0.514444;
      const groundRoll = targetSpeed * drag < acceleration
        ? (acceleration / (drag * drag)) * -Math.log(1 - drag * targetSpeed / acceleration) - targetSpeed / drag
        : targetSpeed * targetSpeed / (2 * acceleration);
      requiredLength = Math.max(requiredLength, groundRoll * 1.12 + 300);
    } else {
      requiredLength = landingRunwayRequiredLength(type);
    }
  }

  const minWidth = category === 'jumbo' ? 55 : category === 'wide' ? 45 : 30;
  const candidates = [];

  for (const rw of ap.runways) {
    const unavailable = !!options.unavailable?.(rw);
    rw.ends.forEach((end, endIdx) => {
      const angle = (end.hdg - windDir) * DEG;
      const headwind = Math.cos(angle) * Math.max(0, windSpd || 0);
      const crosswind = Math.abs(Math.sin(angle) * Math.max(0, windSpd || 0));
      const shortfall = Math.max(0, requiredLength - rw.len);
      const widthShortfall = Math.max(0, minWidth - rw.width);

      // Headwind is beneficial; tailwind and crosswind progressively reduce the score.
      const crosswindWeight = category === 'wide' || category === 'jumbo' ? 1.15 : 0.85;
      const crosswindLimit = category === 'jumbo' ? 13 : category === 'wide' ? 15
        : category === 'narrow' ? 18 : category === 'regional' ? 19 : 22;
      const excessCrosswind = Math.max(0, crosswind - crosswindLimit);
      const tailwind = Math.max(0, -headwind);
      let score = headwind * 2.1
        - tailwind * 3.4
        - crosswind * crosswindWeight
        - excessCrosswind * 2.2
        - excessCrosswind * excessCrosswind * 0.12
        - tailwind * tailwind * 0.08
        // A real length shortfall outweighs a modest wind preference so
        // heavy aircraft do not select an obviously short crossing runway.
        - (shortfall > 0 ? 24 + shortfall * 0.14 : 0)
        - widthShortfall * 1.6;

      // When wind is light, use airport-designated approach ends as a tie-breaker.
      // The preference never overrules a meaningful headwind or runway-performance gain.
      if (operation === 'arrival' && windSpd < 3.5 && endIdx === (ap.approachEnd ?? 0)
          && ap.approachFeature) score += 1.1;

      // Prefer extra runway margin and use the primary runway as a final tie-breaker.
      score += Math.min(2000, Math.max(0, rw.len - requiredLength)) * 0.0012;
      if (rw === ap.runways[0]) score += 0.15;
      if (unavailable) score -= 1000;

      candidates.push({ rw, end, endIdx, score, unavailable });
    });
  }

  if (!candidates.length) return null;
  // Arrival aircraft must have enough usable runway to land and decelerate.
  // If the airport has no runway long/wide enough, refuse the arrival rather
  // than selecting a short runway and hoping the rollout will fit.
  const viable = operation === 'arrival' && type
    ? candidates.filter((c) => c.rw.len >= requiredLength && c.rw.width >= minWidth)
    : candidates;
  if (operation === 'arrival' && type && !viable.length) return null;
  // Prefer a runway with no current conflict. If every feasible runway is busy,
  // retain the best one so the caller can hold or go around safely.
  const open = viable.filter((c) => !c.unavailable);
  const pool = open.length ? open : viable;
  pool.sort((a, b) => b.score - a.score);
  const best = pool[0];
  return { rw: best.rw, end: best.end, endIdx: best.endIdx };
}

// Build a full route from origin runway end to destination runway end
export function buildRoute(orig, depRw, dest, arrRw, cruiseFt) {
  const legs = [];
  const de = depRw.end, ae = arrRw.end;
  const dv = headingVec(de.hdg);
  legs.push(wpAt('RW' + de.name, de.far.x, de.far.z, { kind: 'rwy', alt: null }));
  // SID: climb out 6nm on runway heading then turn
  legs.push(wpAt(orig.id.slice(1) + '1D', de.thr.x + dv.x * 6 * NM, de.thr.z + dv.z * 6 * NM, { kind: 'sid', alt: { above: 4000 * FT } }));
  // approach geometry
  const av = headingVec(ae.hdg);
  const faf = wpAt('FF' + ae.name, ae.thr.x - av.x * 5 * NM, ae.thr.z - av.z * 5 * NM, { kind: 'faf', alt: { at: dest.elev + 1600 * FT }, spd: 160 });
  const iaf = wpAt('IF' + ae.name, ae.thr.x - av.x * 11 * NM, ae.thr.z - av.z * 11 * NM, { kind: 'iaf', alt: { at: dest.elev + 3000 * FT }, spd: 200 });
  const star = wpAt(dest.id.slice(1) + '1A', ae.thr.x - av.x * 20 * NM, ae.thr.z - av.z * 20 * NM, { kind: 'star', alt: { below: dest.elev + 7000 * FT }, spd: 230 });
  // enroute fixes near the straight line from SID fix to STAR fix
  const a = legs[1], b = star;
  const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz);
  const cands = [];
  for (const f of FIXES) {
    const t = ((f.x - a.x) * dx + (f.z - a.z) * dz) / (L * L);
    if (t < 0.12 || t > 0.88) continue;
    const px = a.x + dx * t, pz = a.z + dz * t;
    const d = Math.hypot(f.x - px, f.z - pz);
    if (d < 7000) cands.push({ f, t, d });
  }
  cands.sort((p, q) => p.t - q.t);
  let lastT = -1;
  for (const c of cands) if (c.t - lastT > 0.18) { legs.push(wpAt(c.f.id, c.f.x, c.f.z, { kind: c.f.kind })); lastT = c.t; }
  legs.push(star, iaf, faf);
  legs.push(wpAt('RW' + ae.name, ae.thr.x, ae.thr.z, { kind: 'rwy', alt: { at: dest.elev + 50 * FT }, spd: null, thr: true }));
  // distances
  let tot = 0;
  for (let i = 1; i < legs.length; i++) { const d = Math.hypot(legs[i].x - legs[i - 1].x, legs[i].z - legs[i - 1].z); legs[i].dist = d; tot += d; legs[i].crs = vecHeading(legs[i].x - legs[i - 1].x, legs[i].z - legs[i - 1].z); }
  legs[0].dist = 0; legs[0].crs = de.hdg;
  const crz = cruiseFt ?? clamp(Math.round((tot / NM) * 350 / 1000) * 1000, 8000, 37000);
  return { orig: orig.id, dest: dest.id, depRwy: de.name, arrRwy: ae.name, legs, total: tot, cruise: crz * FT, ils: ae.ils, active: 1 };
}

export function routeDistRemaining(route, x, z) {
  if (!route) return 0;
  const a = route.legs[route.active];
  if (!a) return 0;
  let d = Math.hypot(a.x - x, a.z - z);
  for (let i = route.active + 1; i < route.legs.length; i++) d += route.legs[i].dist;
  return d;
}
