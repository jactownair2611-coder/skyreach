// Local pure geography — no CDN, no base64. Flat plane distances; continent spacing preserved.
import { makeNoise, smoothstep, clamp, lerp, distToSegment, rng, headingVec } from '../core/math.js';
import { buildLayout } from './airportLayout.js';

export const EARTH_RADIUS = 6371000;
export const MAP_HALF = 10050000;
export const WORLD = { x0: -20100000, x1: 20100000, z0: -10050000, z1: 10050000 };

export function worldPoint(lonDeg, latDeg) {
  return { x: EARTH_RADIUS * lonDeg * Math.PI / 180, z: -EARTH_RADIUS * latDeg * Math.PI / 180 };
}
export function worldToLatLon(x, z) {
  return { lon: (Number(x) || 0) / EARTH_RADIUS, lat: clamp(-(Number(z) || 0) / EARTH_RADIUS, -Math.PI / 2, Math.PI / 2) };
}
export function wrapWorldX(x) {
  const half = Math.PI * EARTH_RADIUS;
  const w = half * 2;
  let v = Number(x) || 0;
  v = ((v + half) % w + w) % w - half;
  return v;
}

export function greatCircleDistance(a, b) {
  const dx = wrapWorldX((Number(b.x) || 0) - (Number(a.x) || 0));
  const dz = (Number(b.z) || 0) - (Number(a.z) || 0);
  return Math.hypot(dx, dz);
}
export function navigationDistance(a, b, localLimit = 85000) {
  return greatCircleDistance(a, b);
}
export function navigationBearing(a, b, localLimit = 85000) {
  const dx = wrapWorldX((Number(b.x) || 0) - (Number(a.x) || 0));
  const dz = (Number(b.z) || 0) - (Number(a.z) || 0);
  return (Math.atan2(dx, -dz) * 180 / Math.PI + 360) % 360;
}
export function greatCircleInitialBearing(a, b) { return navigationBearing(a, b); }
export function greatCircleDestinationPoint(origin, bearingDeg, distanceM) {
  const bearing = (Number(bearingDeg) || 0) * Math.PI / 180;
  const d = Math.max(0, Number(distanceM) || 0);
  return {
    x: wrapWorldX((Number(origin.x) || 0) + Math.sin(bearing) * d),
    z: (Number(origin.z) || 0) - Math.cos(bearing) * d,
  };
}
export function greatCircleInterpolate(a, b, t) {
  const u = Math.max(0, Math.min(1, Number(t) || 0));
  return {
    x: wrapWorldX((Number(a.x) || 0) + wrapWorldX((Number(b.x) || 0) - (Number(a.x) || 0)) * u),
    z: (Number(a.z) || 0) + ((Number(b.z) || 0) - (Number(a.z) || 0)) * u,
  };
}
export function greatCircleWaypoints(a, b, spacing = 650 * 1852) {
  const distance = greatCircleDistance(a, b);
  const step = Math.max(50000, Number(spacing) || 50000);
  const count = Math.max(1, Math.ceil(distance / step));
  const points = [];
  for (let i = 1; i < count; i++) points.push(greatCircleInterpolate(a, b, i / count));
  return points;
}
export function mapEastScaleAt(x, z) { return 1; }

export const SOLARIA = { name: 'Solaria', x: 404000, z: 0, ax: 62000, az: 88000 };
const VESPERA = { name: 'Vespera', ...worldPoint(-45, 22), ax: 1500000, az: 1050000, climate: 'temperate' };
const NORDHEIM = { name: 'Nordheim', ...worldPoint(55, 50), ax: 1300000, az: 950000, climate: 'cold' };
const AURELIA = { name: 'Aurelia', ...worldPoint(128, -18), ax: 1750000, az: 1120000, climate: 'tropical' };
export const CONTINENTS = [
  { name: 'Aerisia', x: 0, z: 0, ax: 100000, az: 95000, climate: 'temperate', farSize: 180000 },
  { ...SOLARIA, climate: 'tropical', farSize: 210000 },
  { ...VESPERA, farSize: 2800000 },
  { ...NORDHEIM, farSize: 2400000 },
  { ...AURELIA, farSize: 3200000 },
];

export const CITIES = [
  { id: 'aer_cap', name: 'Aerisia City', x: 0, z: 0, pop: 1200000, radius: 18000 },
  { id: 'northport', name: 'Northport', x: -22000, z: -48000, pop: 420000, radius: 9000 },
  { id: 'southbay', name: 'Southbay', x: 18000, z: 52000, pop: 380000, radius: 8500 },
  { id: 'westfield', name: 'Westfield', x: -62000, z: 12000, pop: 210000, radius: 7000 },
  { id: 'eastreach', name: 'Eastreach', x: 58000, z: -18000, pop: 260000, radius: 7500 },
  { id: 'sol_cap', name: 'Solaria Prime', x: 404000, z: 0, pop: 900000, radius: 14000 },
  { id: 'sol_north', name: 'Coral Heights', x: 390000, z: -42000, pop: 180000, radius: 6000 },
  { id: 'sol_south', name: 'Palm Bay', x: 418000, z: 45000, pop: 160000, radius: 5500 },
];

export const AIRPORT_SPECS = [
  { id: 'KAER', name: 'Aerisia International', x: 8000, z: -6000, hdg: 90, len: 3800, size: 'hub', gates: 18, cargo: 4, elev: 12 },
  { id: 'KNPT', name: 'Northport Field', x: -24000, z: -50000, hdg: 45, len: 2800, size: 'regional', gates: 8, cargo: 1, elev: 18 },
  { id: 'KSBY', name: 'Southbay Municipal', x: 20000, z: 54000, hdg: 180, len: 2600, size: 'regional', gates: 6, elev: 8 },
  { id: 'KWST', name: 'Westfield Regional', x: -64000, z: 14000, hdg: 270, len: 2400, size: 'regional', gates: 5, elev: 22 },
  { id: 'KEST', name: 'Eastreach Airport', x: 60000, z: -16000, hdg: 110, len: 3000, size: 'regional', gates: 7, cargo: 2, elev: 15 },
  { id: 'KSOL', name: 'Solaria International', x: 410000, z: 5000, hdg: 80, len: 3600, size: 'hub', gates: 14, cargo: 3, elev: 6, solaria: true, terminalStyle: 'tropical' },
  { id: 'KCRL', name: 'Coral Heights', x: 388000, z: -44000, hdg: 200, len: 2200, size: 'regional', gates: 4, elev: 4, solaria: true },
  { id: 'KPLM', name: 'Palm Bay', x: 420000, z: 47000, hdg: 15, len: 2100, size: 'regional', gates: 4, elev: 3, solaria: true },
  { id: 'KISL', name: 'Isle Haven', x: 180000, z: -8000, hdg: 95, len: 1800, size: 'field', gates: 3, elev: 2, island: true },
  { id: 'KATD', name: 'Atoll Downs', x: 240000, z: 22000, hdg: 60, len: 1600, size: 'field', gates: 2, elev: 1, island: true },
  { id: 'KREE', name: 'Reef Point', x: 300000, z: -25000, hdg: 140, len: 1700, size: 'field', gates: 2, elev: 2, island: true },
  { id: 'KLAG', name: 'Lagoon Strip', x: 140000, z: 35000, hdg: 250, len: 1500, size: 'field', gates: 2, elev: 1, island: true },
];

export const ISLANDS = [
  { x: 180000, z: -8000, r: 9000 },
  { x: 240000, z: 22000, r: 7000 },
  { x: 300000, z: -25000, r: 8000 },
  { x: 140000, z: 35000, r: 6500 },
  { x: 210000, z: 8000, r: 5000 },
  { x: 270000, z: 12000, r: 4500 },
];
export const RIVERS = [
  { x0: -40000, z0: -60000, x1: 5000, z1: 10000 },
  { x0: 20000, z0: -30000, x1: 45000, z1: 40000 },
];
export const LAKES = [
  { x: -15000, z: 25000, r: 3500 },
  { x: 35000, z: -40000, r: 2800 },
  { x: 395000, z: 25000, r: 4000 },
];

const N = makeNoise(1), N2 = makeNoise(9);
export { N as noiseA, N2 as noiseB, clamp };

export function coastDist(x, z) {
  const ax = 95000, az = 90000;
  const er = Math.hypot(x / ax, z / az);
  let d = (er - 1) * Math.min(ax, az);
  const S = SOLARIA, ex = (x - S.x) / S.ax, ez = (z - S.z) / S.az, er2 = Math.hypot(ex, ez);
  d = Math.min(d, (er2 - 1) * Math.min(S.ax, S.az));
  for (const I of ISLANDS) d = Math.min(d, Math.hypot(x - I.x, z - I.z) - I.r);
  return d;
}

export const AIRPORTS = AIRPORT_SPECS.map((s) => {
  const lay = buildLayout(s);
  const pad = s.size === 'hub' ? 2800 : s.size === 'regional' ? 1800 : 1200;
  return {
    ...s,
    layout: lay,
    gates: lay.gates,
    runways: lay.runways,
    nodes: lay.nodes,
    edges: lay.edges,
    terminal: lay.terminal,
    bounds: { x0: s.x - pad, x1: s.x + pad, z0: s.z - pad, z1: s.z + pad },
  };
});

export function airportLocal(x, z) {
  // support both (x,z) and (ap,x,z) call shapes
  if (typeof x === 'object' && x && z != null) {
    const ap = x, px = z, pz = arguments[2];
    if (!ap?.bounds) return null;
    const b = ap.bounds;
    return (px >= b.x0 && px <= b.x1 && pz >= b.z0 && pz <= b.z1) ? ap : null;
  }
  for (const a of AIRPORTS) {
    if (!a.bounds) continue;
    const b = a.bounds;
    if (x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1) return a;
  }
  return null;
}

const _tmp = { h: 0 };
export function heightAt(x, z, out) {
  const o = out || _tmp;
  let h = 0;
  const cd = coastDist(x, z);
  if (cd > 800) h = -40 - N(x * 0.0002, z * 0.0002) * 20;
  else if (cd > 0) h = -2 + (1 - cd / 800) * 4;
  else {
    const land = -cd;
    h = 8 + N(x * 0.00015, z * 0.00015) * 180 + N2(x * 0.0004, z * 0.0004) * 60;
    if (land < 600) h = h * (land / 600) + 1;
    const interior = Math.max(0, land - 5000) / 40000;
    h += interior * interior * (220 + N(x * 0.00008, z * 0.00008) * 400);
  }
  for (const a of AIRPORTS) {
    const d = Math.hypot(x - a.x, z - a.z);
    const r = a.size === 'hub' ? 2200 : a.size === 'regional' ? 1400 : 900;
    if (d < r) {
      const t = 1 - d / r;
      h = h * (1 - t * t) + (a.elev || 10) * (t * t);
    }
  }
  for (const L of LAKES) {
    if (Math.hypot(x - L.x, z - L.z) < L.r) h = Math.min(h, -2);
  }
  o.h = h;
  return h;
}

export function surfaceAt(x, z) {
  const h = heightAt(x, z, _tmp);
  if (h < -1) return 'water';
  if (airportLocal(x, z)) return 'airport';
  const cd = coastDist(x, z);
  if (cd > -200 && cd < 80) return 'beach';
  if (h > 400) return 'rock';
  if (h > 180) return 'hill';
  return 'grass';
}

export function nearestCity(x, z) {
  let best = null, bd = Infinity;
  for (const c of CITIES) {
    const d = Math.hypot(x - c.x, z - c.z);
    if (d < bd) { bd = d; best = c; }
  }
  return best;
}
export function cityInfluence(x, z) {
  let u = 0;
  for (const c of CITIES) {
    const d = Math.hypot(x - c.x, z - c.z);
    const t = Math.max(0, 1 - d / (c.radius * 1.4));
    u = Math.max(u, t * t);
  }
  return u;
}
export function airportById(id) { return AIRPORTS.find((a) => a.id === id) || null; }
export function nearestAirport(x, z) {
  let best = null, bd = Infinity;
  for (const a of AIRPORTS) {
    const d = Math.hypot(x - a.x, z - a.z);
    if (d < bd) { bd = d; best = a; }
  }
  return best;
}
export function inAirportBounds(x, z, margin = 0) {
  for (const a of AIRPORTS) {
    if (!a.bounds) continue;
    const b = a.bounds, m = margin || 0;
    if (x >= b.x0 - m && x <= b.x1 + m && z >= b.z0 - m && z <= b.z1 + m) return true;
  }
  return false;
}
