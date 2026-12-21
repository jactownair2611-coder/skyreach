// The fictional continent of "Aerisia", the tropical continent of "Solaria" across the ocean and
// the island chains between them: cities, airports, coastlines, mountains,
// rivers, lakes, beaches. Provides the authoritative height function used by terrain,
// vegetation, buildings, aircraft ground contact and the AI.
import { makeNoise, smoothstep, clamp, lerp, distToSegment, rng, headingVec } from '../core/math.js';
import { buildLayout } from './airportLayout.js';

export const EARTH_RADIUS = 6371000;
export const MAP_HALF = 10050000; // global equirectangular world coverage to 90 degrees latitude
// Global east/west and north/south coordinates are arc-length coordinates on a spherical Earth.
// Local airport/runway construction remains planar, while route planning and the globe view use great circles.
export const WORLD = { x0: -20100000, x1: 20100000, z0: -10050000, z1: 10050000 };
export function worldPoint(lonDeg, latDeg) {
  return { x: EARTH_RADIUS * lonDeg * Math.PI / 180, z: -EARTH_RADIUS * latDeg * Math.PI / 180 };
}
export function worldToLatLon(x, z) {
  return { lon: (Number(x) || 0) / EARTH_RADIUS, lat: clamp(-(Number(z) || 0) / EARTH_RADIUS, -Math.PI / 2, Math.PI / 2) };
}
function latLonVector(point) {
  const { lon, lat } = worldToLatLon(point.x, point.z);
  const c = Math.cos(lat);
  return { x: c * Math.cos(lon), y: Math.sin(lat), z: c * Math.sin(lon) };
}
export function greatCircleDistance(a, b) {
  const A = worldToLatLon(a.x, a.z), B = worldToLatLon(b.x, b.z);
  const dLat = B.lat - A.lat;
  const dLon = ((B.lon - A.lon + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(A.lat) * Math.cos(B.lat) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS * Math.asin(Math.sqrt(clamp(h, 0, 1)));
}
export function greatCircleInterpolate(a, b, t) {
  const A = latLonVector(a), B = latLonVector(b);
  const dot = clamp(A.x * B.x + A.y * B.y + A.z * B.z, -1, 1);
  const omega = Math.acos(dot);
  let v;
  if (omega < 1e-7) v = A;
  else {
    const sinOmega = Math.sin(omega);
    const wa = Math.sin((1 - clamp(t, 0, 1)) * omega) / sinOmega;
    const wb = Math.sin(clamp(t, 0, 1) * omega) / sinOmega;
    v = { x: A.x * wa + B.x * wb, y: A.y * wa + B.y * wb, z: A.z * wa + B.z * wb };
  }
  const lon = Math.atan2(v.z, v.x);
  const lat = Math.atan2(v.y, Math.hypot(v.x, v.z));
  return { x: EARTH_RADIUS * lon, z: -EARTH_RADIUS * lat };
}
// Navigation uses a local tangent-plane metric inside the airport region so
// runway geometry, thresholds and short final retain exact simulator distances.
// Farther away it switches to spherical great-circle metrics.
const LOCAL_APPROACH_KINDS = new Set(['rwy', 'sid', 'star', 'iaf', 'faf']);
function usesLocalAirportFrame(a, b, planar, localLimit) {
  return planar <= localLimit
    && (a?.local === true || b?.local === true
      || LOCAL_APPROACH_KINDS.has(a?.kind) || LOCAL_APPROACH_KINDS.has(b?.kind));
}
export function navigationDistance(a, b, localLimit = 85000) {
  const dx = wrapWorldX((Number(b.x) || 0) - (Number(a.x) || 0));
  const dz = (Number(b.z) || 0) - (Number(a.z) || 0);
  const planar = Math.hypot(dx, dz);
  return usesLocalAirportFrame(a, b, planar, localLimit) ? planar : greatCircleDistance(a, b);
}
export function navigationBearing(a, b, localLimit = 85000) {
  const dx = wrapWorldX((Number(b.x) || 0) - (Number(a.x) || 0));
  const dz = (Number(b.z) || 0) - (Number(a.z) || 0);
  if (usesLocalAirportFrame(a, b, Math.hypot(dx, dz), localLimit)) {
    return (Math.atan2(dx, -dz) * 180 / Math.PI + 360) % 360;
  }
  return greatCircleInitialBearing(a, b);
}
export function greatCircleDestinationPoint(origin, bearingDeg, distanceM) {
  const A = worldToLatLon(origin.x, origin.z);
  const bearing = (Number(bearingDeg) || 0) * Math.PI / 180;
  const delta = Math.max(0, Number(distanceM) || 0) / EARTH_RADIUS;
  const sinLat = Math.sin(A.lat), cosLat = Math.cos(A.lat);
  const sinDelta = Math.sin(delta), cosDelta = Math.cos(delta);
  const lat = Math.asin(clamp(sinLat * cosDelta + cosLat * sinDelta * Math.cos(bearing), -1, 1));
  const lon = A.lon + Math.atan2(
    Math.sin(bearing) * sinDelta * cosLat,
    cosDelta - sinLat * Math.sin(lat)
  );
  return { x: wrapWorldX(EARTH_RADIUS * lon), z: -EARTH_RADIUS * lat };
}
export function greatCircleInitialBearing(a, b) {
  const A = worldToLatLon(a.x, a.z), B = worldToLatLon(b.x, b.z);
  const dLon = ((B.lon - A.lon + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
  const y = Math.sin(dLon) * Math.cos(B.lat);
  const x = Math.cos(A.lat) * Math.sin(B.lat) - Math.sin(A.lat) * Math.cos(B.lat) * Math.cos(dLon);
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}
export function greatCircleWaypoints(a, b, spacing = 650 * 1852) {
  const distance = greatCircleDistance(a, b);
  const count = Math.max(1, Math.ceil(distance / Math.max(100000, spacing)));
  const points = [];
  let previousX = a.x;
  const circumference = Math.PI * 2 * EARTH_RADIUS;
  for (let i = 1; i < count; i++) {
    const p = greatCircleInterpolate(a, b, i / count);
    while (p.x - previousX > circumference / 2) p.x -= circumference;
    while (p.x - previousX < -circumference / 2) p.x += circumference;
    points.push(p); previousX = p.x;
  }
  return points;
}
export const SOLARIA = { name: 'Solaria', x: 404000, z: 0, ax: 62000, az: 88000 };
const VESPERA = { name: 'Vespera', ...worldPoint(-45, 22), ax: 1500000, az: 1050000, climate: 'temperate' };
const NORDHEIM = { name: 'Nordheim', ...worldPoint(55, 50), ax: 1300000, az: 950000, climate: 'cold' };
const AURELIA = { name: 'Aurelia', ...worldPoint(128, -18), ax: 1750000, az: 1120000, climate: 'tropical' };
export const CONTINENTS = [
  { name: 'Aerisia', x: 0, z: 0, ax: 98000, az: 98000, climate: 'temperate', farSize: 260000 },
  { ...SOLARIA, climate: 'tropical', farSize: 210000 },
  { ...VESPERA, farSize: 3900000 },
  { ...NORDHEIM, farSize: 3400000 },
  { ...AURELIA, farSize: 4300000 },
];
const N = makeNoise(7331);
const N2 = makeNoise(9127);

// ---------------- Cities ----------------
// tier 3 = metropolis, 2 = city, 1 = town
export const CITIES = [
  { name: 'Port Meridian', x: 52000, z: 30000, tier: 3, r: 7500, coastal: true },
  { name: 'Halcyon Bay', x: 18000, z: 60000, tier: 3, r: 7000, coastal: true },
  { name: 'Northgate', x: -2000, z: -68000, tier: 3, r: 6500 },
  { name: 'Cedar Falls', x: -28000, z: -14000, tier: 2, r: 5000 },
  { name: 'Ironridge', x: -40000, z: -36000, tier: 2, r: 4000, mountain: true },
  { name: 'Lakeside', x: -9000, z: 25000, tier: 2, r: 4200 },
  { name: 'Westhaven', x: -78000, z: 18000, tier: 2, r: 4800 },
  { name: 'Silverpine', x: -34000, z: -76000, tier: 1, r: 3000 },
  { name: 'Sunreach', x: 58000, z: -42000, tier: 2, r: 4500, coastal: true },
  { name: 'Coral Key', x: 88000, z: 47000, tier: 1, r: 2600, coastal: true },
  { name: 'Redmesa', x: -72000, z: 60000, tier: 1, r: 3200 },
  { name: 'Brightwater', x: 30000, z: 8000, tier: 2, r: 4200 },
  { name: 'Ashford', x: -42000, z: 40000, tier: 1, r: 3200 },
  { name: 'Kestrel Point', x: -13000, z: 67500, tier: 1, r: 3000, coastal: true },
  { name: 'Highland', x: 12000, z: -38000, tier: 1, r: 3000 },
  { name: 'Eastmoor', x: 42000, z: -12000, tier: 2, r: 3800 },
  // tropical island towns (island-hopping chain off the east and south coasts)
  { name: 'Palmera Cay', x: 94600, z: 10200, tier: 1, r: 1500, coastal: true },
  { name: 'Isla Azul', x: 96300, z: 75400, tier: 1, r: 2000, coastal: true },
  { name: 'Mango Cay', x: 77600, z: 95200, tier: 1, r: 1300, coastal: true },
  { name: 'Hibiscus Harbour', x: 51200, z: 98000, tier: 1, r: 1500, coastal: true },
  // mid-ocean islands
  { name: 'Brisa Cay', x: 151500, z: 22500, tier: 1, r: 1200, coastal: true },
  { name: 'Orchid Atoll', x: 131500, z: -57500, tier: 1, r: 1100, coastal: true },
  { name: 'Seashell Cay', x: 181000, z: 72500, tier: 1, r: 1200, coastal: true },
  { name: 'Tortuga Key', x: 206500, z: -27500, tier: 1, r: 1500, coastal: true },
  { name: 'Coconut Island', x: 256800, z: 37500, tier: 1, r: 1500, coastal: true },
  { name: 'Laguna Azul', x: 301500, z: -42500, tier: 1, r: 1500, coastal: true },
  { name: 'Pina Islet', x: 326000, z: 77800, tier: 1, r: 1100, coastal: true },
  { name: 'Kailani', x: 471500, z: 97500, tier: 1, r: 1300, coastal: true },
  // Solaria
  { name: 'Solmara', x: 349000, z: 2000, tier: 3, r: 6500, coastal: true, solaria: true },
  { name: 'Puerto Brisa', x: 368000, z: 60000, tier: 2, r: 4000, coastal: true, solaria: true },
  { name: 'Verdemar', x: 447000, z: -46000, tier: 2, r: 4200, solaria: true },
  { name: 'Playa Dorada', x: 455000, z: 42000, tier: 2, r: 3600, coastal: true, solaria: true },
  { name: 'Cascada', x: 391000, z: -66000, tier: 1, r: 2600, solaria: true },
  { name: 'Selva Verde', x: 404000, z: 24000, tier: 1, r: 2200, solaria: true },
  // Vespera: a major west-coast trading continent with inland mountain and valley towns.
  { name: 'Vespera City', ...worldPoint(-45.3, 22.4), tier: 3, r: 16000 },
  { name: 'Bracken Bay', ...worldPoint(-42.4, 21.2), tier: 2, r: 10500, coastal: true },
  { name: 'Lumen', ...worldPoint(-39.5, 20.8), tier: 3, r: 14500, coastal: true },
  { name: 'Ember Pass', ...worldPoint(-47.2, 17.8), tier: 1, r: 6500, mountain: true },
  { name: 'Silver Coast', ...worldPoint(-43.0, 24.3), tier: 2, r: 10000, coastal: true },
  { name: 'Vale Crossing', ...worldPoint(-49.5, 23.5), tier: 2, r: 9000 },
  { name: 'Northpoint', ...worldPoint(-41.0, 26.2), tier: 1, r: 6000 },
  { name: 'Cloudreach', ...worldPoint(-46.5, 27.0), tier: 1, r: 5500, coastal: true },
  // Nordheim: fjords, snow country, conifer forests and mountain valleys.
  { name: 'Northstar', ...worldPoint(55.0, 50.7), tier: 3, r: 16000 },
  { name: 'Fjordmark', ...worldPoint(51.7, 51.2), tier: 2, r: 22000, coastal: true },
  { name: 'Borealis Bay', ...worldPoint(57.5, 48.7), tier: 3, r: 12000, coastal: true },
  { name: 'Skarvik', ...worldPoint(50.5, 46.8), tier: 2, r: 8000, coastal: true },
  { name: 'Glacier Point', ...worldPoint(59.0, 53.2), tier: 1, r: 6000, mountain: true },
  { name: 'Pinefjord', ...worldPoint(53.7, 55.5), tier: 1, r: 11000, coastal: true },
  { name: 'Hemlock', ...worldPoint(61.5, 49.0), tier: 2, r: 8500 },
  { name: 'Wolf Peak', ...worldPoint(47.8, 50.5), tier: 1, r: 9000, mountain: true },
  // Aurelia: a warm southern continent with a long Pacific-facing coastline.
  { name: 'Aurelia City', ...worldPoint(128.5, -18.3), tier: 3, r: 16000, coastal: true },
  { name: 'Indigo Coast', ...worldPoint(122.0, -16.5), tier: 3, r: 14000, coastal: true },
  { name: 'Gemstone', ...worldPoint(132.0, -20.5), tier: 2, r: 22000 },
  { name: 'Kyora', ...worldPoint(136.0, -14.2), tier: 2, r: 10000, coastal: true },
  { name: 'Ayana', ...worldPoint(125.2, -23.2), tier: 1, r: 7000 },
  { name: 'Raku', ...worldPoint(130.0, -26.5), tier: 1, r: 13000, mountain: true },
  { name: 'Coral Bay', ...worldPoint(123.0, -22.5), tier: 2, r: 9000, coastal: true },
  { name: 'Saffron', ...worldPoint(134.0, -17.2), tier: 1, r: 11000 },
];

// ---------------- Airports ----------------
// hdg = runway heading (true), len = main runway length (m)
export const AIRPORT_SPECS = [
  { id: 'SPMI', name: 'Port Meridian Intl', city: 'Port Meridian', x: 44000, z: 40500, hdg: 85, len: 3700, size: 'hub', gates: 16, cargo: 5, runwayLayout: 'triple-parallel', parallelOffsets: [-1500, -3000], approachFeature: 'urban', approachLength: 1400 },
  { id: 'SHBY', name: 'Halcyon Bay Intl', city: 'Halcyon Bay', x: 6500, z: 55000, hdg: 100, len: 3600, size: 'hub', gates: 14, cargo: 3, runwayLayout: 'parallel', parallelOffset: -1650, approachFeature: 'bay', approachLength: 2100 },
  { id: 'SNGT', name: 'Northgate Intl', city: 'Northgate', x: 10500, z: -62000, hdg: 140, len: 3500, size: 'hub', gates: 12, cargo: 3, runwayLayout: 'parallel', parallelOffset: -1500, approachFeature: 'urban', approachLength: 1400 },
  { id: 'SCDF', name: 'Cedar Falls Regional', city: 'Cedar Falls', x: -18500, z: -6500, hdg: 50, len: 2800, size: 'regional', gates: 8, cargo: 1, runwayLayout: 'intersecting', crossAngle: 72, crossOffsetU: 280, crossOffsetV: -90, approachFeature: 'urban', approachLength: 1250 },
  { id: 'SIRR', name: 'Ironridge Mountain', city: 'Ironridge', x: -33000, z: -43500, hdg: 120, len: 2500, size: 'regional', gates: 6, approachFeature: 'mountain', approachLength: 1850 },
  { id: 'SLKS', name: 'Lakeside Municipal', city: 'Lakeside', x: -500, z: 32000, hdg: 160, len: 2400, size: 'regional', gates: 6, runwayLayout: 'intersecting', crossAngle: -72, crossOffsetU: 500, approachFeature: 'lake', approachLength: 1500 },
  { id: 'SWHV', name: 'Westhaven Intl', city: 'Westhaven', x: -68000, z: 11000, hdg: 30, len: 3100, size: 'regional', gates: 8, cargo: 2, runwayLayout: 'parallel', parallelOffset: -1750, roadBridge: true, approachFeature: 'bridge', approachLength: 1600 },
  { id: 'SSPN', name: 'Silverpine Field', city: 'Silverpine', x: -25000, z: -84000, hdg: 70, len: 1900, size: 'small', gates: 4, approachFeature: 'forest', approachLength: 1300 },
  { id: 'SSRC', name: 'Sunreach Coastal', city: 'Sunreach', x: 49500, z: -50000, hdg: 10, len: 2900, size: 'regional', gates: 8, approachFeature: 'coast', approachLength: 2700 },
  { id: 'SCKY', name: 'Coral Key Island', city: 'Coral Key', x: 85500, z: 39500, hdg: 157, len: 2300, size: 'small', gates: 4, approachFeature: 'beach', approachLength: 3000 },
  { id: 'SRMS', name: 'Redmesa Regional', city: 'Redmesa', x: -63000, z: 68000, hdg: 135, len: 2600, size: 'regional', gates: 6, approachFeature: 'mesa', approachLength: 1750 },
  { id: 'SBWT', name: 'Brightwater Intl', city: 'Brightwater', x: 23000, z: 18500, hdg: 175, len: 3200, size: 'regional', gates: 10, cargo: 2, runwayLayout: 'intersecting', crossAngle: -68, crossOffsetU: 420, crossOffsetV: -80, approachFeature: 'urban', approachLength: 1500 },
  { id: 'SASH', name: 'Ashford County', city: 'Ashford', x: -50000, z: 31000, hdg: 95, len: 2000, size: 'small', gates: 4, approachFeature: 'rural', approachLength: 1100 },
  { id: 'SKPT', name: 'Kestrel Point', city: 'Kestrel Point', x: -22500, z: 69500, hdg: 80, len: 2200, size: 'small', gates: 4, approachFeature: 'cliff', approachLength: 2400 },
  { id: 'SHLD', name: 'Highland Regional', city: 'Highland', x: 21000, z: -31000, hdg: 20, len: 2500, size: 'regional', gates: 6, approachFeature: 'valley', approachLength: 1800 },
  { id: 'SEMR', name: 'Eastmoor Regional', city: 'Eastmoor', x: 51000, z: -5000, hdg: 145, len: 2700, size: 'regional', gates: 6, runwayLayout: 'parallel', parallelOffset: -1350, approachFeature: 'urban', approachLength: 1300 },
  { id: 'SPMC', name: 'Meridian Cargo Field', city: 'Port Meridian', x: 62000, z: 18500, hdg: 175, len: 3300, size: 'regional', gates: 4, cargo: 6, runwayLayout: 'parallel', parallelOffset: -1500, approachFeature: 'cargo', approachLength: 1300 },
  { id: 'SHBE', name: 'Halcyon Executive', city: 'Halcyon Bay', x: 31000, z: 66500, hdg: 45, len: 1800, size: 'small', gates: 4, approachFeature: 'urban', approachLength: 1150 },
  { id: 'SNGA', name: 'Northgate Airpark', city: 'Northgate', x: -15000, z: -61000, hdg: 90, len: 1900, size: 'small', gates: 4, runwayLayout: 'intersecting', crossAngle: 78, crossOffsetU: 220, approachFeature: 'urban', approachLength: 1200 },
  { id: 'STRK', name: 'Trailhead Strip', city: 'Ironridge', x: -55000, z: -26000, hdg: 0, len: 1700, size: 'small', gates: 3, approachFeature: 'mountain', approachLength: 2100 },
  { id: 'SOLV', name: 'Olive Valley', city: 'Westhaven', x: -84000, z: 40000, hdg: 150, len: 2100, size: 'small', gates: 4, approachFeature: 'valley', approachLength: 1900 },
  { id: 'SGLD', name: 'Goldcoast Intl', city: 'Sunreach', x: 66000, z: -24000, hdg: 160, len: 3000, size: 'regional', gates: 8, cargo: 2, runwayLayout: 'parallel', parallelOffset: -1450, approachFeature: 'coast', approachLength: 2500 },
  // Tropical island airports are aligned individually so the selected approach arrives from
  // offshore, crosses the island's natural beach fringe, and then reaches the runway threshold.
  { id: 'SPLC', name: 'Palmera Cay', city: 'Palmera Cay', x: 92000, z: 8000, hdg: 143, len: 2200, size: 'small', gates: 4, island: true, approachFeature: 'beach', approachLength: 3000 },
  { id: 'SAZL', name: 'Isla Azul Intl', city: 'Isla Azul', x: 94000, z: 72000, hdg: 153, len: 3600, size: 'regional', gates: 8, cargo: 1, island: true, superHeavyCapable: true, superGateIndex: 0, standSpacing: 100, approachFeature: 'lagoon', approachLength: 4100 },
  { id: 'SMGO', name: 'Mango Cay', city: 'Mango Cay', x: 76000, z: 92000, hdg: 156, len: 2000, size: 'small', gates: 4, island: true, approachFeature: 'lagoon', approachLength: 2600 },
  { id: 'SHBS', name: 'Hibiscus Harbour', city: 'Hibiscus Harbour', x: 50000, z: 95000, hdg: 162, len: 2100, size: 'small', gates: 4, island: true, approachFeature: 'harbor', approachLength: 2600 },
  { id: 'SBRZ', name: 'Brisa Cay', city: 'Brisa Cay', x: 150000, z: 20000, hdg: 135, len: 2300, size: 'small', gates: 4, island: true, approachFeature: 'reef', approachLength: 3000 },
  { id: 'SORC', name: 'Orchid Atoll', city: 'Orchid Atoll', x: 130000, z: -60000, hdg: 157, len: 2000, size: 'small', gates: 4, island: true, approachFeature: 'atoll', approachLength: 3000 },
  { id: 'SSHL', name: 'Seashell Cay', city: 'Seashell Cay', x: 180000, z: 70000, hdg: 149, len: 2100, size: 'small', gates: 4, island: true, approachFeature: 'beach', approachLength: 3100 },
  { id: 'STRT', name: 'Tortuga Key Intl', city: 'Tortuga Key', x: 204000, z: -30000, hdg: 153, len: 2900, size: 'regional', gates: 8, cargo: 1, island: true, runwayLayout: 'parallel', parallelOffset: -1450, approachFeature: 'beach', approachLength: 3300 },
  { id: 'SCOC', name: 'Coconut Island', city: 'Coconut Island', x: 254000, z: 35000, hdg: 143, len: 2600, size: 'regional', gates: 6, island: true, approachFeature: 'reef', approachLength: 3000 },
  { id: 'SLGA', name: 'Laguna Azul', city: 'Laguna Azul', x: 299000, z: -45000, hdg: 142, len: 2400, size: 'small', gates: 4, island: true, approachFeature: 'lagoon', approachLength: 2800 },
  { id: 'SPNA', name: 'Pina Islet', city: 'Pina Islet', x: 324000, z: 75000, hdg: 151, len: 1900, size: 'small', gates: 3, island: true, approachFeature: 'beach', approachLength: 2700 },
  { id: 'SKAI', name: 'Kailani', city: 'Kailani', x: 469000, z: 95000, hdg: 127, len: 3600, size: 'regional', gates: 4, island: true, superHeavyCapable: true, superGateIndex: 0, standSpacing: 100, approachFeature: 'cliff', approachLength: 4100 },
  { id: 'SOLM', name: 'Solmara Intl', city: 'Solmara', x: 356000, z: 15000, hdg: 95, len: 3800, size: 'hub', gates: 16, cargo: 4, solaria: true, runwayLayout: 'triple-parallel', parallelOffsets: [-1550, -3100], approachFeature: 'coastal', approachLength: 1700 },
  { id: 'SPBR', name: 'Puerto Brisa', city: 'Puerto Brisa', x: 362000, z: 49000, hdg: 130, len: 2900, size: 'regional', gates: 8, cargo: 1, solaria: true, approachFeature: 'beach', approachLength: 2600 },
  { id: 'SVRD', name: 'Verdemar Regional', city: 'Verdemar', x: 439000, z: -37000, hdg: 40, len: 2700, size: 'regional', gates: 6, solaria: true, approachFeature: 'mountain', approachLength: 2000 },
  { id: 'SPLY', name: 'Playa Dorada Intl', city: 'Playa Dorada', x: 446000, z: 30000, hdg: 165, len: 3100, size: 'regional', gates: 10, cargo: 1, solaria: true, runwayLayout: 'parallel', parallelOffset: -1500, approachFeature: 'beach', approachLength: 3000 },
  { id: 'SCAS', name: 'Cascada Field', city: 'Cascada', x: 386000, z: -71000, hdg: 10, len: 2000, size: 'small', gates: 4, solaria: true, approachFeature: 'jungle', approachLength: 1550 },
  { id: 'SSVA', name: 'Selva Verde Airstrip', city: 'Selva Verde', x: 397000, z: 32000, hdg: 70, len: 1900, size: 'small', gates: 3, solaria: true, approachFeature: 'forest', approachLength: 1550 },
  // Vespera continent — two hubs, coastal gateways and terrain-specific regional fields.
  { id: 'SVES', name: 'Vespera International', city: 'Vespera City', climate: 'temperate', ...worldPoint(-45.1, 22.0), hdg: 82, len: 3900, size: 'hub', gates: 18, cargo: 6, runwayLayout: 'parallel', parallelOffset: -1650, approachFeature: 'coast', approachLength: 2400 },
  { id: 'SLUM', name: 'Lumen Gateway Intl', city: 'Lumen', climate: 'temperate', ...worldPoint(-39.8, 20.5), hdg: 110, len: 3700, size: 'hub', gates: 16, cargo: 5, runwayLayout: 'triple-parallel', parallelOffsets: [-1500, -3000], approachFeature: 'bay', approachLength: 2200 },
  { id: 'SBRK', name: 'Bracken Bay Intl', city: 'Bracken Bay', climate: 'temperate', ...worldPoint(-42.4, 21.2), hdg: 67, len: 3300, size: 'regional', gates: 10, cargo: 2, approachFeature: 'coast', approachLength: 1900 },
  { id: 'STHR', name: 'Ember Pass Mountain', city: 'Ember Pass', climate: 'temperate', ...worldPoint(-47.2, 17.8), hdg: 135, len: 2500, size: 'regional', gates: 5, approachFeature: 'mountain', approachLength: 2200 },
  { id: 'SVLY', name: 'Vale Crossing Field', city: 'Vale Crossing', climate: 'temperate', ...worldPoint(-49.5, 23.5), hdg: 40, len: 2200, size: 'regional', gates: 6, approachFeature: 'valley', approachLength: 1800 },
  { id: 'SCOA', name: 'Silver Coast Intl', city: 'Silver Coast', climate: 'temperate', ...worldPoint(-43.0, 24.3), hdg: 160, len: 2900, size: 'regional', gates: 8, cargo: 1, approachFeature: 'coast', approachLength: 2200 },
  { id: 'SNPT', name: 'Northpoint Field', city: 'Northpoint', climate: 'temperate', ...worldPoint(-41.0, 26.2), hdg: 95, len: 2100, size: 'small', gates: 4, approachFeature: 'forest', approachLength: 1600 },
  { id: 'SCLD', name: 'Cloudreach Field', city: 'Cloudreach', climate: 'temperate', ...worldPoint(-46.5, 27.0), hdg: 20, len: 1900, size: 'small', gates: 4, approachFeature: 'cliff', approachLength: 1900 },
  // Nordheim continent — fjord, snowfield and mountain approaches.
  { id: 'SNOR', name: 'Northstar International', city: 'Northstar', climate: 'cold', ...worldPoint(55.0, 50.7), hdg: 130, len: 4000, size: 'hub', gates: 20, cargo: 6, runwayLayout: 'parallel', parallelOffset: -1700, approachFeature: 'fjord', approachLength: 2400 },
  { id: 'SFJO', name: 'Fjordmark International', city: 'Fjordmark', climate: 'cold', ...worldPoint(51.7, 51.2), hdg: 85, len: 3100, size: 'regional', gates: 10, cargo: 2, approachFeature: 'fjord', approachLength: 2300 },
  { id: 'SBOR', name: 'Borealis Bay Intl', city: 'Borealis Bay', climate: 'cold', ...worldPoint(57.5, 48.7), hdg: 140, len: 3600, size: 'hub', gates: 14, cargo: 3, approachFeature: 'mountain', approachLength: 2500 },
  { id: 'SICE', name: 'Iceport Cargo Intl', city: 'Glacier Point', climate: 'cold', ...worldPoint(59.0, 53.2), hdg: 70, len: 3400, size: 'regional', gates: 6, cargo: 7, approachFeature: 'cliff', approachLength: 2300 },
  { id: 'SKAP', name: 'Skarvik Field', city: 'Skarvik', climate: 'cold', ...worldPoint(50.5, 46.8), hdg: 5, len: 2300, size: 'regional', gates: 6, approachFeature: 'valley', approachLength: 1800 },
  { id: 'SPNF', name: 'Pinefjord Airfield', city: 'Pinefjord', climate: 'cold', ...worldPoint(53.7, 55.5), hdg: 165, len: 1900, size: 'small', gates: 4, approachFeature: 'forest', approachLength: 1600 },
  { id: 'SHEM', name: 'Hemlock Regional', city: 'Hemlock', climate: 'cold', ...worldPoint(61.5, 49.0), hdg: 95, len: 2700, size: 'regional', gates: 8, approachFeature: 'mountain', approachLength: 2100 },
  { id: 'SWPK', name: 'Wolf Peak Airfield', city: 'Wolf Peak', climate: 'cold', ...worldPoint(47.8, 50.5), hdg: 120, len: 2100, size: 'small', gates: 4, approachFeature: 'mountain', approachLength: 2100 },
  // Aurelia continent — long-haul hubs, island-facing gateways and inland terrain airports.
  { id: 'SAUR', name: 'Aurelia International', city: 'Aurelia City', climate: 'tropical', ...worldPoint(128.5, -18.3), hdg: 92, len: 4200, size: 'hub', gates: 20, cargo: 6, runwayLayout: 'triple-parallel', parallelOffsets: [-1600, -3200], approachFeature: 'coastal', approachLength: 2600 },
  { id: 'SIND', name: 'Indigo Coast Intl', city: 'Indigo Coast', climate: 'tropical', ...worldPoint(122.0, -16.5), hdg: 145, len: 3800, size: 'hub', gates: 16, cargo: 4, runwayLayout: 'parallel', parallelOffset: -1700, approachFeature: 'coast', approachLength: 2500 },
  { id: 'SGEM', name: 'Gemstone Intl', city: 'Gemstone', climate: 'tropical', ...worldPoint(132.0, -20.5), hdg: 55, len: 3200, size: 'regional', gates: 10, cargo: 2, approachFeature: 'valley', approachLength: 2000 },
  { id: 'SKYO', name: 'Kyora International', city: 'Kyora', climate: 'tropical', ...worldPoint(136.0, -14.2), hdg: 120, len: 3500, size: 'hub', gates: 12, cargo: 3, approachFeature: 'coast', approachLength: 2600 },
  { id: 'SAYA', name: 'Ayana Field', city: 'Ayana', climate: 'tropical', ...worldPoint(125.2, -23.2), hdg: 18, len: 2300, size: 'regional', gates: 6, approachFeature: 'rural', approachLength: 1700 },
  { id: 'SRAK', name: 'Raku Mountain Regional', city: 'Raku', climate: 'tropical', ...worldPoint(130.0, -26.5), hdg: 135, len: 2500, size: 'regional', gates: 6, approachFeature: 'mountain', approachLength: 2300 },
  { id: 'SBAY', name: 'Coral Bay Intl', city: 'Coral Bay', climate: 'tropical', ...worldPoint(123.0, -22.5), hdg: 90, len: 2800, size: 'regional', gates: 8, approachFeature: 'coast', approachLength: 2200 },
  { id: 'SSAF', name: 'Saffron Field', city: 'Saffron', climate: 'tropical', ...worldPoint(134.0, -17.2), hdg: 160, len: 2100, size: 'small', gates: 4, approachFeature: 'cliff', approachLength: 1900 },
];

// City-airports: a few regional / international fields sit inside their city (San Diego / Chicago Midway
// style). The city is re-centred so downtown lies just off one approach end, offset to the side, with
// suburbs wrapped around the field. side = which side of the approach course downtown sits on.
const CITY_AIRPORTS = [
  { city: 'Brightwater', ap: 'SBWT', side: 1, r: 6500 },
  { city: 'Cedar Falls', ap: 'SCDF', side: -1, r: 6500 },
  { city: 'Eastmoor', ap: 'SEMR', side: 1, r: 6000 },
  { city: 'Westhaven', ap: 'SWHV', side: -1, r: 6500 },
];
for (const ca of CITY_AIRPORTS) {
  const c = CITIES.find((k) => k.name === ca.city), s = AIRPORT_SPECS.find((k) => k.id === ca.ap);
  if (!c || !s) continue;
  const h = s.hdg * Math.PI / 180, fx = Math.sin(h), fz = -Math.cos(h); // landing direction for runway end 0
  const rx = -fz, rz = fx; // right of the approach course
  const back = s.len / 2 + 1900, lat = 1350 * ca.side;
  c.x = s.x - fx * back + rx * lat; c.z = s.z - fz * back + rz * lat;
  c.r = ca.r; c.tier = Math.max(c.tier, 2); c.airport = s.id;
}

// Tropical islands: r = shore radius (m, with noisy coastline), peak = optional volcanic hill well clear of the runway
export const ISLANDS = [
  { name: 'Coral Key', x: 87000, z: 43000, r: 7500, wob: 1500 },
  { name: 'Palmera Cay', x: 92600, z: 8800, r: 5200, wob: 700, peak: { x: 89400, z: 10600, r: 2200, h: 340 } },
  { name: 'Isla Azul', x: 94600, z: 73200, r: 8200, wob: 800, peak: { x: 98000, z: 66500, r: 2100, h: 220 } },
  { name: 'Mango Cay', x: 76400, z: 92900, r: 4600, wob: 600 },
  { name: 'Hibiscus Harbour', x: 50300, z: 95900, r: 4800, wob: 600, peak: { x: 52800, z: 92600, r: 1800, h: 180 } },
  { name: 'Brisa Cay', x: 150800, z: 20800, r: 4800, wob: 600 },
  { name: 'Orchid Atoll', x: 130600, z: -58600, r: 4600, wob: 600 },
  { name: 'Seashell Cay', x: 180600, z: 71000, r: 4700, wob: 600, peak: { x: 177400, z: 73800, r: 1500, h: 150 } },
  { name: 'Tortuga Key', x: 204400, z: -29200, r: 6200, wob: 800, peak: { x: 205600, z: -34600, r: 2300, h: 380 } },
  { name: 'Coconut Island', x: 254600, z: 35800, r: 5600, wob: 700, peak: { x: 258800, z: 33200, r: 1800, h: 220 } },
  { name: 'Laguna Azul', x: 299700, z: -44100, r: 5000, wob: 650 },
  { name: 'Pina Islet', x: 324500, z: 75900, r: 4300, wob: 500 },
  { name: 'Kailani', x: 469800, z: 95600, r: 7600, wob: 600, peak: { x: 475000, z: 101500, r: 1500, h: 220 } },
];

// ---------------- Rivers & Lakes ----------------
function densify(pts, seed) {
  const r = rng(seed);
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
    const steps = 8;
    const nx = -(bz - az), nz = bx - ax;
    const nl = Math.hypot(nx, nz) || 1;
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const w = (s === 0) ? 0 : Math.sin(t * Math.PI) * (r() - 0.5) * 2600 + N.noise2((ax + t * (bx - ax)) / 9000, seed) * 1800 * (s === 0 ? 0 : 1);
      out.push([ax + (bx - ax) * t + (nx / nl) * w, az + (bz - az) * t + (nz / nl) * w]);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}
export const RIVERS = [
  { name: 'Meridian River', w: 120, pts: densify([[-50000, -48000], [-36000, -26000], [-22000, -18000], [-4000, -4000], [16000, 2000], [36000, 14000], [54000, 12000], [78000, 14000]], 11) },
  { name: 'Ash River', w: 95, pts: densify([[-68000, -30000], [-62000, -2000], [-52000, 22000], [-36000, 50000], [-20000, 62000], [-4000, 84000]], 23) },
  { name: 'Sunreach Creek', w: 70, pts: densify([[24000, -62000], [36000, -44000], [48000, -30000], [60000, -22000], [78000, -14000]], 37) },
];
export const LAKES = [
  { name: 'Lake Serene', x: -14000, z: 16000, r: 4800 },
  { name: 'Mirror Tarn', x: -56000, z: -16000, r: 2200 },
  { name: 'Highland Lake', x: 22000, z: -44000, r: 3000 },
  { name: 'Bayou Pond', x: 38000, z: 46000, r: 2200 },
];

// ---------------- Height ----------------
// Signed distance to coast (positive = inland)
export function coastDist(x, z) {
  const w1 = N.fbm(z / 40000, 3.1, 4) * 11000 + N.noise2(z / 6000, 1.7) * 1500;
  const w2 = N.fbm(x / 38000, 7.3, 4) * 10000 + N.noise2(x / 5000, 4.4) * 1400;
  const w3 = N.fbm(z / 35000, 9.9, 3) * 8000;
  const w4 = N.fbm(x / 35000, 2.2, 3) * 8000;
  let d = Math.min(70000 + w1 - x, 74000 + w2 - z, 93000 + w3 + x, 93000 + w4 + z);
  // bay near Halcyon
  const bay = Math.hypot((x - 26000) * 0.8, z - 76000) - 9000;
  d = Math.min(d, bay);
  // Solaria: a noisy ellipse far to the east
  if (x > 250000) {
    const S = SOLARIA, ex = (x - S.x) / S.ax, ez = (z - S.z) / S.az, er = Math.hypot(ex, ez);
    const wob = N.fbm(x / 30000 + 3.3, z / 30000 - 1.1, 4) * 9000 + N.noise2(x / 5000, z / 5000) * 1400;
    d = Math.max(d, (1 - er) * Math.min(S.ax, S.az) * 1.15 + wob);
  }
  // Three additional continental landmasses. Their broad coast masks use the same
  // signed-distance convention as Aerisia and Solaria so terrain, water and cities agree.
  for (const C of [VESPERA, NORDHEIM, AURELIA]) {
    const ex = (x - C.x) / C.ax, ez = (z - C.z) / C.az;
    const er = Math.hypot(ex, ez);
    if (er > 1.35) continue;
    const wobble = N.fbm(x / 260000 + C.x / 900000, z / 240000 + C.z / 800000, 4) * 52000
      + N.noise2(x / 34000 + C.x / 100000, z / 34000 + C.z / 100000) * 8500;
    d = Math.max(d, (1 - er) * Math.min(C.ax, C.az) * 1.12 + wobble);
  }
  // islands (Coral Key and the tropical chain)
  for (const I of ISLANDS) {
    const dd = Math.hypot(x - I.x, z - I.z);
    if (dd > I.r + I.wob + 9000) continue;
    d = Math.max(d, I.r + N.noise2(x / 3000, z / 3000) * I.wob - dd);
  }
  return d;
}

const MTN = [
  { x: -62000, z: -58000, r: 42000, h: 3300 },
  { x: -18000, z: -82000, r: 22000, h: 1700 },
  { x: 32000, z: -70000, r: 20000, h: 1400 },
  { x: -82000, z: -10000, r: 22000, h: 1500 },
  // Solaria's volcanic spine
  { x: 418000, z: -6000, r: 26000, h: 1700 },
  { x: 404000, z: -52000, r: 16000, h: 1100 },
  // Vespera's Ember Range
  { x: VESPERA.x - 420000, z: VESPERA.z - 180000, r: 620000, h: 4200 },
  { x: VESPERA.x + 410000, z: VESPERA.z + 230000, r: 390000, h: 2500 },
  // Nordheim's high arctic spine and fjord-side peaks
  { x: NORDHEIM.x - 150000, z: NORDHEIM.z + 260000, r: 650000, h: 4700 },
  { x: NORDHEIM.x + 520000, z: NORDHEIM.z - 260000, r: 430000, h: 2900 },
  // Aurelia's Raku and eastern tablelands
  { x: AURELIA.x - 220000, z: AURELIA.z - 420000, r: 740000, h: 4100 },
  { x: AURELIA.x + 500000, z: AURELIA.z + 270000, r: 460000, h: 2600 },
];

function rawHeight(x, z) {
  const cd = coastDist(x, z);
  if (cd < -200) {
    return Math.max(-420, -8 - (-cd) * 0.035 + N.noise2(x / 4000, z / 4000) * 6);
  }
  // rolling land
  const southFlat = smoothstep(10000, 55000, z) * 0.7; // flatter low-lying south
  let h = 14
    + (N.fbm(x / 16000, z / 16000, 5) * 0.5 + 0.5) * 210 * (1 - southFlat)
    + N.fbm(x / 3200, z / 3200, 4) * 35 * (1 - southFlat * 0.7)
    + N2.noise2(x / 700, z / 700) * 5;
  // mountains
  for (const m of MTN) {
    const d = Math.hypot(x - m.x, z - m.z);
    if (d < m.r) {
      const mask = smoothstep(m.r, m.r * 0.25, d);
      h += N.ridged(x / 14000, z / 14000, 6) * m.h * mask + N.fbm(x / 2500, z / 2500, 3) * 120 * mask;
    }
  }
  // islands are low and sandy apart from their volcanic hills
  for (const I of ISLANDS) {
    if (I.name === 'Coral Key') continue;
    const d = Math.hypot(x - I.x, z - I.z);
    if (d < I.r + 3000) h = lerp(h, 6 + Math.max(0, h - 14) * 0.12, smoothstep(I.r + 3000, I.r, d));
  }
  for (const I of ISLANDS) {
    if (!I.peak) continue;
    const pk = I.peak; const d = Math.hypot(x - pk.x, z - pk.z);
    if (d < pk.r) h += pk.h * Math.pow(smoothstep(pk.r, 0, d), 1.6) * (0.85 + 0.3 * N.noise2(x / 900, z / 900));
  }
  // coastal ramp (beaches)
  const ramp = smoothstep(-200, 4500, cd);
  h = lerp(-6, h, ramp);
  if (cd > -200 && cd < 900) h = Math.min(h, lerp(-2, 6, smoothstep(-200, 900, cd)) + Math.max(0, h - 6) * smoothstep(300, 900, cd));
  return h;
}

// river data precomputation: water level per vertex (monotonic descent)
for (const rv of RIVERS) {
  let prev = Infinity;
  rv.levels = rv.pts.map(([x, z]) => {
    let h = rawHeight(x, z) - 3;
    h = Math.min(h, prev - 0.5);
    prev = h;
    return Math.max(0.4, h);
  });
  // Smooth to remove steps
  for (let k = 0; k < 3; k++) for (let i = 1; i < rv.levels.length - 1; i++) rv.levels[i] = Math.min(rv.levels[i], (rv.levels[i - 1] + rv.levels[i + 1]) * 0.5 + 0.2);
  let minx = Infinity, maxx = -Infinity, minz = Infinity, maxz = -Infinity;
  rv.pts.forEach(([x, z]) => { minx = Math.min(minx, x); maxx = Math.max(maxx, x); minz = Math.min(minz, z); maxz = Math.max(maxz, z); });
  rv.bb = { minx: minx - 3000, maxx: maxx + 3000, minz: minz - 3000, maxz: maxz + 3000 };
}
for (const lk of LAKES) lk.level = rawHeight(lk.x, lk.z) - 2;

// Airport layouts & elevations
export const AIRPORTS = AIRPORT_SPECS.map((s) => {
  const lay = buildLayout(s);
  let e = rawHeight(s.x, s.z);
  if (s.id === 'SCKY') e = 4;
  if (s.island) e = Math.min(e, 5);
  lay.elev = Math.max(4, e);
  return lay;
});
for (const c of CITIES) c.elev = c.airport ? AIRPORTS.find((a) => a.id === c.airport).elev : Math.max(4, rawHeight(c.x, c.z));


// World-axis-aligned bounds of each airport's terrain-cut footprint. The terrain
// streamer uses these to refine coarse tiles near fields before their meshes can
// interpolate across a narrow runway/apron and leave it buried under a triangle.
const AIRPORT_TERRAIN_REGIONS = AIRPORTS.map((ap) => {
  const b = ap.bounds, xs = [], zs = [];
  for (const u of [b.umin, b.umax]) for (const v of [b.vmin, b.vmax]) {
    xs.push(ap.C.x + ap.U.x * u + ap.V.x * v);
    zs.push(ap.C.z + ap.U.z * u + ap.V.z * v);
  }
  const margin = 1800; // matches the terrain blend width in heightAt, plus a small guard
  return {
    minX: Math.min(...xs) - margin, maxX: Math.max(...xs) + margin,
    minZ: Math.min(...zs) - margin, maxZ: Math.max(...zs) + margin,
  };
});

export function tileIntersectsAirportTerrain(x0, z0, size) {
  const x1 = x0 + size, z1 = z0 + size;
  for (const r of AIRPORT_TERRAIN_REGIONS) {
    if (x1 >= r.minX && x0 <= r.maxX && z1 >= r.minZ && z0 <= r.maxZ) return true;
  }
  return false;
}

function riverInfo(x, z) {
  let best = null;
  for (const rv of RIVERS) {
    if (x < rv.bb.minx || x > rv.bb.maxx || z < rv.bb.minz || z > rv.bb.maxz) continue;
    for (let i = 0; i < rv.pts.length - 1; i++) {
      const a = rv.pts[i], b = rv.pts[i + 1];
      // quick reject
      if (Math.abs(x - a[0]) > 6000 && Math.abs(x - b[0]) > 6000 && Math.sign(x - a[0]) === Math.sign(x - b[0])) continue;
      if (Math.abs(z - a[1]) > 6000 && Math.abs(z - b[1]) > 6000 && Math.sign(z - a[1]) === Math.sign(z - b[1])) continue;
      const r = distToSegment(x, z, a[0], a[1], b[0], b[1]);
      if (!best || r.d < best.d) best = { d: r.d, level: lerp(rv.levels[i], rv.levels[i + 1], r.t), w: rv.w * (0.6 + 0.4 * (i / rv.pts.length)) + 30 };
    }
  }
  return best;
}

export function airportLocal(ap, x, z) {
  const dx = x - ap.C.x, dz = z - ap.C.z;
  return { u: dx * ap.U.x + dz * ap.U.z, v: dx * ap.V.x + dz * ap.V.z };
}

function airportBridgePavementAt(ap, x, z) {
  const rw = ap.runways.find((r) => r.overRoad);
  if (!rw) return false;
  const dx = x - rw.center.x, dz = z - rw.center.z;
  const RU = headingVec(rw.hdg), RV = headingVec(rw.hdg + 90);
  const along = dx * RU.x + dz * RU.z;
  const across = dx * RV.x + dz * RV.z;
  const taxiOffset = rw.width / 2 + 165;
  const runwayLimit = rw.len / 2 + 65;
  if (Math.abs(along) <= runwayLimit && Math.abs(across) <= rw.width / 2 + 7) return true;
  if (Math.abs(along) <= runwayLimit && Math.abs(across - taxiOffset) <= 18) return true;
  // Each runway-to-hold-to-taxi connector is a straight segment at one of
  // the five runway stations. Keep the raised collision strip beneath it.
  if (rw.nodes.some((n) =>
    Math.abs(along - n.u) <= 16 &&
    across >= -rw.width / 2 - 12 &&
    across <= taxiOffset + 12
  )) return true;

  // The long connector from the field-level taxiway system to the raised
  // parallel taxi lane is also pavement. Including it here keeps aircraft
  // wheel contact continuous from the ground network onto the bridge ramp.
  for (const edge of ap.edges) {
    if (!edge.bridgeTransition) continue;
    const a = ap.nodes[edge.a], b = ap.nodes[edge.b];
    const hit = distToSegment(x, z, a.x, a.z, b.x, b.z);
    if (hit.d <= 18) return true;
  }
  return false;
}

// Final terrain height (meters). Also returns flags through `out` when provided.
export function heightAt(x, z, out) {
  let h = rawHeight(x, z);
  let water = null;
  // rivers
  const ri = riverInfo(x, z);
  if (ri && ri.d < ri.w * 4) {
    const bed = ri.level - 3.5;
    const k = smoothstep(ri.w * 4, ri.w * 0.5, ri.d);
    h = lerp(h, Math.min(h, bed + (ri.d / ri.w) * 2), k);
    if (ri.d < ri.w * 1.3) h = Math.min(h, bed + Math.max(0, ri.d - ri.w * 0.5) * 0.05);
    if (h < ri.level) water = { type: 'river', level: ri.level };
  }
  // lakes
  for (const lk of LAKES) {
    const d = Math.hypot(x - lk.x, z - lk.z);
    const rr = lk.r * (1 + 0.18 * N.noise2(x / 1600, z / 1600));
    if (d < rr * 1.35) {
      if (d < rr) {
        const depth = 18 * Math.sqrt(1 - d / rr) + 1;
        h = Math.min(h, lk.level - depth);
        water = { type: 'lake', level: lk.level };
      } else {
        h = Math.max(h, lerp(lk.level + 0.8, h, smoothstep(rr, rr * 1.35, d)));
      }
    }
  }
  // cities - gentle flattening
  for (const c of CITIES) {
    const d = Math.hypot(x - c.x, z - c.z);
    if (d < c.r * 1.4) {
      const k = smoothstep(c.r * 1.4, c.r * 0.3, d) * 0.85;
      if (!water) h = lerp(h, Math.max(h * 0.3 + c.elev * 0.7, 3), k);
    }
  }
  // airports - fully flat
  for (const ap of AIRPORTS) {
    const dx = x - ap.C.x, dz = z - ap.C.z;
    if (dx * dx + dz * dz > 9e6 * 4) continue;
    const { u, v } = airportLocal(ap, x, z);
    const b = ap.bounds;
    const du = Math.max(b.umin - u, 0, u - b.umax);
    const dv = Math.max(b.vmin - v, 0, v - b.vmax);
    const d = Math.hypot(du, dv);
    if (d < 1600) {
      const k = smoothstep(1600, 0, d);
      h = lerp(h, ap.elev, k);
      if (d < 1) { h = ap.elev; water = null; }
    }
  }

  if (out) {
    out.water = water;
    out.coast = coastDist(x, z);
    out.river = ri;
  }
  return h;
}

// Ground/water surface height for collisions
const _tmp = {};
function airportBridgeDeckHeight(ap, x, z) {
  const rw = ap.runways.find((r) => r.overRoad);
  if (!rw) return null;
  const profileAt = (px, pz) => {
    const dx = px - rw.center.x, dz = pz - rw.center.z;
    const RU = headingVec(rw.hdg), RV = headingVec(rw.hdg + 90);
    const along = Math.abs(dx * RU.x + dz * RU.z - rw.bridgeCrossU);
    const across = Math.abs(dx * RV.x + dz * RV.z);
    if (along >= rw.bridgeRampHalfLength || across >= rw.bridgeFadeWidth) return null;
    const alongFactor = along <= rw.bridgeDeckHalfLength
      ? 1
      : 1 - smoothstep(rw.bridgeDeckHalfLength, rw.bridgeRampHalfLength, along);
    const acrossFactor = across <= rw.bridgeFullWidth
      ? 1
      : 1 - smoothstep(rw.bridgeFullWidth, rw.bridgeFadeWidth, across);
    const factor = alongFactor * acrossFactor;
    return factor > 0.0001 ? ap.elev + rw.bridgeRise * factor : null;
  };

  // Transition edges run from the grounded taxi network up to the raised
  // parallel taxiway. Use a smooth longitudinal grade and meet the bridge's
  // exact deck height at the elevated endpoint.
  let transition = null;
  for (const edge of ap.edges) {
    if (!edge.bridgeTransition) continue;
    const a = ap.nodes[edge.a], b = ap.nodes[edge.b];
    const hit = distToSegment(x, z, a.x, a.z, b.x, b.z);
    if (hit.d > 18 || (transition && hit.d >= transition.distance)) continue;
    const targetY = profileAt(b.x, b.z);
    if (targetY == null) continue;
    const t = smoothstep(0, 1, hit.t);
    transition = { distance: hit.d, height: lerp(ap.elev, targetY, t) };
  }
  if (transition) return transition.height;
  return profileAt(x, z);
}

export function surfaceAt(x, z) {
  const h = heightAt(x, z, _tmp);
  let s = h;
  let water = false;
  if (h < 0 && _tmp.coast < 300) { s = 0; water = true; }
  if (_tmp.water && _tmp.water.level > h) { s = _tmp.water.level; water = true; }

  // Ground terrain and roads remain at field level. Only aircraft pavement
  // (the raised runway, parallel taxiway, and runway connectors) receives the
  // elevated deck height for wheel contact and ground-relative calculations.
  for (const ap of AIRPORTS) {
    if (!ap.roadBridge || !airportBridgePavementAt(ap, x, z)) continue;
    const deck = airportBridgeDeckHeight(ap, x, z);
    if (deck != null && deck > s) { s = deck; water = false; }
  }
  return { h: s, ground: h, water };
}

export function nearestCity(x, z) {
  let best = CITIES[0], bd = Infinity;
  for (const c of CITIES) { const d = Math.hypot(x - c.x, z - c.z); if (d < bd) { bd = d; best = c; } }
  return { city: best, dist: bd };
}
export function cityInfluence(x, z) {
  let m = 0;
  for (const c of CITIES) {
    const d = Math.hypot(x - c.x, z - c.z);
    if (d < c.r * 1.3) m = Math.max(m, smoothstep(c.r * 1.3, c.r * 0.2, d));
  }
  return m;
}
export function airportById(id) { return AIRPORTS.find((a) => a.id === id); }
export function wrapWorldX(x) {
  const circumference = Math.PI * 2 * EARTH_RADIUS;
  return ((((Number(x) || 0) + circumference / 2) % circumference) + circumference) % circumference - circumference / 2;
}
// Convert eastward physical distance to the equirectangular world-x increment.
// Close to airports we blend back to the local flat runway frame so taxiways,
// runway centre-lines and the existing flare/ground-contact code remain exact.
export function mapEastScaleAt(x, z) {
  const latitude = Math.abs(worldToLatLon(x, z).lat);
  const globeScale = clamp(1 / Math.max(0.22, Math.cos(latitude)), 1, 4.2);
  let nearest = Infinity;
  const p = { x, z };
  for (const airport of AIRPORTS) {
    const d = greatCircleDistance(p, airport.C);
    if (d < nearest) nearest = d;
    if (nearest < 30000) break;
  }
  return lerp(1, globeScale, smoothstep(35000, 140000, nearest));
}
export function nearestAirport(x, z) {
  let best = null, bd = Infinity;
  for (const a of AIRPORTS) { const d = Math.hypot(x - a.C.x, z - a.C.z); if (d < bd) { bd = d; best = a; } }
  return { ap: best, dist: bd };
}
export function inAirportBounds(x, z, margin = 0) {
  for (const ap of AIRPORTS) {
    const dx = x - ap.C.x, dz = z - ap.C.z;
    if (dx * dx + dz * dz > 3.6e7) continue;
    const { u, v } = airportLocal(ap, x, z);
    const b = ap.bounds;
    if (u > b.umin - margin && u < b.umax + margin && v > b.vmin - margin && v < b.vmax + margin) return ap;
  }
  return null;
}
export { N as noiseA, N2 as noiseB, clamp };
