// Navigation database: waypoints, VORs, ILS per runway end, route building for the FMC.
import { AIRPORTS, CITIES, greatCircleDistance, greatCircleInitialBearing, greatCircleDestinationPoint, greatCircleWaypoints, navigationDistance, navigationBearing } from '../world/geography.js?airport-gate-frame-01';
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
      requiredLength *= 0.82;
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
  // Prefer a runway with no current conflict. If every runway is busy, retain the best
  // weather/performance choice so the caller can hold or go around safely.
  const open = candidates.filter((c) => !c.unavailable);
  const pool = open.length ? open : candidates;
  pool.sort((a, b) => b.score - a.score);
  const best = pool[0];
  return { rw: best.rw, end: best.end, endIdx: best.endIdx };
}

// Build a full route from origin runway end to destination runway end
export function buildRoute(orig, depRw, dest, arrRw, cruiseFt) {
  const legs = [];
  const de = depRw.end, ae = arrRw.end;
  legs.push(wpAt('RW' + de.name, de.far.x, de.far.z, { kind: 'rwy', local: true, alt: null }));
  // SID and arrival fixes are placed by direct geodesic bearings from the runway.
  const depVector = headingVec(de.hdg), arrVector = headingVec(ae.hdg);
  const sidFix = { x: de.thr.x + depVector.x * 6 * NM, z: de.thr.z + depVector.z * 6 * NM };
  legs.push(wpAt(orig.id.slice(1) + '1D', sidFix.x, sidFix.z, { kind: 'sid', local: true, alt: { above: 4000 * FT } }));
  const fafPoint = { x: ae.thr.x - arrVector.x * 5 * NM, z: ae.thr.z - arrVector.z * 5 * NM };
  const iafPoint = { x: ae.thr.x - arrVector.x * 11 * NM, z: ae.thr.z - arrVector.z * 11 * NM };
  const starPoint = { x: ae.thr.x - arrVector.x * 20 * NM, z: ae.thr.z - arrVector.z * 20 * NM };
  const faf = wpAt('FF' + ae.name, fafPoint.x, fafPoint.z, { kind: 'faf', local: true, alt: { at: dest.elev + 1600 * FT }, spd: 160 });
  const iaf = wpAt('IF' + ae.name, iafPoint.x, iafPoint.z, { kind: 'iaf', local: true, alt: { at: dest.elev + 3000 * FT }, spd: 200 });
  const star = wpAt(dest.id.slice(1) + '1A', starPoint.x, starPoint.z, { kind: 'star', local: true, alt: { below: dest.elev + 7000 * FT }, spd: 230 });
  // Global enroute fixes follow a great-circle arc rather than a straight line
  // through the equirectangular map. Short legs keep LNAV corrections manageable.
  const a = legs[1], b = star;
  const enroute = greatCircleWaypoints(a, b, 650 * NM);
  enroute.forEach((point, index) => {
    legs.push(wpAt('GC' + String(index + 1).padStart(2, '0'), point.x, point.z, { kind: 'fix' }));
  });
  legs.push(star, iaf, faf);
  legs.push(wpAt('RW' + ae.name, ae.thr.x, ae.thr.z, { kind: 'rwy', local: true, alt: { at: dest.elev + 50 * FT }, spd: null, thr: true }));
  // distances
  let tot = 0;
  for (let i = 1; i < legs.length; i++) {
    const d = navigationDistance(legs[i - 1], legs[i]);
    legs[i].dist = d; tot += d;
    legs[i].crs = navigationBearing(legs[i - 1], legs[i]);
  }
  legs[0].dist = 0; legs[0].crs = de.hdg;
  const crz = cruiseFt ?? clamp(Math.round((tot / NM) * 350 / 1000) * 1000, 8000, 37000);
  return { orig: orig.id, dest: dest.id, depRwy: de.name, arrRwy: ae.name, legs, total: tot, cruise: crz * FT, ils: ae.ils, active: 1 };
}

export function routeDistRemaining(route, x, z) {
  if (!route) return 0;
  const a = route.legs[route.active];
  if (!a) return 0;
  let d = navigationDistance({ x, z }, a);
  for (let i = route.active + 1; i < route.legs.length; i++) d += route.legs[i].dist;
  return d;
}
