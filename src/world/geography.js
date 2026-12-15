// The fictional continent of "Aerisia", the tropical continent of "Solaria" across the ocean and
// the island chains between them: cities, airports, coastlines, mountains,
// rivers, lakes, beaches.
import { buildLayout } from './airportLayout.js';

export const MAP_HALF = 100000; // Aerisia spans -100km..100km
// Full playable world AABB covering Aerisia + ocean + Solaria + islands
export const WORLD = { x0: -108000, x1: 492000, z0: -108000, z1: 108000 };
export const SOLARIA = { name: 'Solaria', x: 404000, z: 0, ax: 62000, az: 88000 };

function hash(n) { n = (n | 0) * 16807 % 2147483647; return (n - 1) / 2147483646; }
function noise2(x, z, seed = 0) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const a = hash(ix * 374761393 + iz * 668265263 + seed * 1013904223);
  const b = hash((ix + 1) * 374761393 + iz * 668265263 + seed * 1013904223);
  const c = hash(ix * 374761393 + (iz + 1) * 668265263 + seed * 1013904223);
  const d = hash((ix + 1) * 374761393 + (iz + 1) * 668265263 + seed * 1013904223);
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}
function fbm(x, z, oct = 4, seed = 0) {
  let a = 0, f = 1, amp = 1, norm = 0;
  for (let i = 0; i < oct; i++) {
    a += noise2(x * f, z * f, seed + i * 17) * amp;
    norm += amp; amp *= 0.5; f *= 2;
  }
  return a / norm;
}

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

export function coastDist(x, z) {
  // Approximate distance to coast for Aerisia continent (rough ellipse)
  const ax = 95000, az = 90000;
  const er = Math.hypot(x / ax, z / az);
  const coast = (er - 1) * Math.min(ax, az);
  let d = coast;
  const S = SOLARIA, ex = (x - S.x) / S.ax, ez = (z - S.z) / S.az, er2 = Math.hypot(ex, ez);
  d = Math.min(d, (er2 - 1) * Math.min(S.ax, S.az));
  for (const I of ISLANDS) {
    d = Math.min(d, Math.hypot(x - I.x, z - I.z) - I.r);
  }
  return d;
}

export function airportLocal(x, z) {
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
  if (cd > 800) {
    // ocean
    h = -40 - fbm(x * 0.0002, z * 0.0002, 3, 3) * 20;
  } else if (cd > 0) {
    h = -2 + (1 - cd / 800) * 4;
  } else {
    const land = -cd;
    h = 8 + fbm(x * 0.00015, z * 0.00015, 5, 1) * 180;
    h += fbm(x * 0.0004, z * 0.0004, 3, 7) * 60;
    // beach taper
    if (land < 600) h = h * (land / 600) + 1;
    // mountains in interior
    const interior = Math.max(0, land - 5000) / 40000;
    h += interior * interior * (220 + fbm(x * 0.00008, z * 0.00008, 4, 11) * 400);
  }
  // Flatten around airports
  for (const a of AIRPORTS) {
    const dx = x - a.x, dz = z - a.z;
    const d = Math.hypot(dx, dz);
    const r = (a.size === 'hub' ? 2200 : a.size === 'regional' ? 1400 : 900);
    if (d < r) {
      const t = 1 - d / r;
      const elev = a.elev || 10;
      h = h * (1 - t * t) + elev * (t * t);
    }
  }
  for (const L of LAKES) {
    const d = Math.hypot(x - L.x, z - L.z);
    if (d < L.r) h = Math.min(h, -2);
  }
  o.h = h;
  return h;
}

export function surfaceAt(x, z) {
  const h = heightAt(x, z, _tmp);
  if (h < -1) return 'water';
  const a = airportLocal(x, z);
  if (a) return 'airport';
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

export function airportById(id) {
  return AIRPORTS.find((a) => a.id === id) || null;
}

export function nearestAirport(x, z) {
  let best = null, bd = Infinity;
  for (const a of AIRPORTS) {
    const d = Math.hypot(x - a.x, z - a.z);
    if (d < bd) { bd = d; best = a; }
  }
  return best;
}

export function inAirportBounds(x, z) {
  return !!airportLocal(x, z);
}

export const noiseA = (x, z) => fbm(x, z, 4, 1);
export const noiseB = (x, z) => fbm(x, z, 4, 9);
export function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

// Build airport runtime objects with layouts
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
    bounds: {
      x0: s.x - pad,
      x1: s.x + pad,
      z0: s.z - pad,
      z1: s.z + pad,
    },
  };
});
