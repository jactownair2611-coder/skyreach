// Shared, dependency-free data and traffic rules for procedural city road vehicles.
const part = (size, at, tone = 'body') => ({ size, at, tone });

export const CITY_TRAFFIC_FLEET = [
  {
    id: 'sedan', weight: 25, speed: 1.0, length: 4.6, width: 1.86, height: 2.0,
    palette: [0xf3f3ef, 0x202329, 0x858b92, 0xb9bec4, 0x9c2926, 0x244c86, 0x326449, 0xc7b99e],
    wheelRadius: 0.34, wheelX: [-1.38, 1.38],
    parts: [part([4.55, 0.82, 1.86], [0, 0.76, 0]), part([2.45, 0.76, 1.62], [-0.12, 1.48, 0], 'glass'), part([1.92, 0.13, 1.58], [-0.12, 1.91, 0]), part([1.28, 0.09, 1.83], [1.45, 1.1, 0]), part([0.82, 0.08, 1.82], [-1.78, 1.08, 0])],
  },
  {
    id: 'suv', weight: 15, speed: 0.96, length: 4.95, width: 2.02, height: 2.35,
    palette: [0xf0f0eb, 0x202329, 0x747a82, 0x254b7d, 0x8c2523, 0x495b46, 0xc7c5bc],
    wheelRadius: 0.42, wheelX: [-1.55, 1.55],
    parts: [part([4.9, 1.04, 2.02], [0, 0.88, 0]), part([2.75, 0.96, 1.78], [-0.12, 1.83, 0], 'glass'), part([2.38, 0.14, 1.78], [-0.12, 2.38, 0]), part([1.25, 0.1, 1.98], [1.55, 1.35, 0])],
  },
  {
    id: 'pickup', weight: 8, speed: 0.94, length: 5.55, width: 2.04, height: 2.2,
    palette: [0xf0f0ec, 0x202329, 0x787e84, 0x8c2622, 0x244d82, 0x53654b, 0xd2c7ae],
    wheelRadius: 0.4, wheelX: [-1.75, 1.72],
    parts: [part([5.35, 0.92, 2.04], [0, 0.82, 0]), part([2.12, 0.92, 1.82], [1.08, 1.68, 0], 'glass'), part([1.82, 0.14, 1.82], [1.08, 2.22, 0]), part([1.7, 0.52, 1.96], [-1.35, 1.52, 0], 'trim'), part([1.65, 0.09, 1.8], [-1.35, 1.78, 0])],
  },
  {
    id: 'taxi', weight: 5, speed: 0.98, length: 4.65, width: 1.88, height: 2.05,
    palette: [0xf0bd19, 0xe5b21a, 0xe2a912],
    wheelRadius: 0.34, wheelX: [-1.4, 1.4],
    parts: [part([4.58, 0.82, 1.88], [0, 0.76, 0], 'taxiYellow'), part([2.45, 0.76, 1.64], [-0.1, 1.48, 0], 'glass'), part([1.9, 0.13, 1.58], [-0.1, 1.91, 0], 'taxiYellow'), part([0.58, 0.13, 0.42], [-0.18, 2.02, 0], 'amber')],
  },
  {
    id: 'panelVan', weight: 8, speed: 0.9, length: 5.45, width: 2.05, height: 2.55,
    palette: [0xf3f3ef, 0xe0e1df, 0x1d4e7c, 0xb6b9bd, 0x9a2925, 0x2d684c],
    wheelRadius: 0.39, wheelX: [-1.72, 1.7],
    parts: [part([5.35, 1.42, 2.05], [0, 1.0, 0]), part([2.18, 0.84, 1.92], [1.22, 2.02, 0], 'glass'), part([1.95, 0.14, 1.9], [1.22, 2.52, 0]), part([1.32, 0.7, 1.92], [-1.3, 1.94, 0], 'glass')],
  },
  {
    id: 'deliveryVan', weight: 7, speed: 0.86, length: 6.0, width: 2.18, height: 2.8, heavy: true,
    palette: [0xf2f2ef, 0xe1e2df, 0x1f4e80, 0x9d2724, 0x333b43],
    wheelRadius: 0.42, wheelX: [-1.95, 1.95],
    parts: [part([5.85, 1.72, 2.18], [-0.08, 1.13, 0]), part([2.05, 0.86, 2.02], [1.8, 2.14, 0], 'glass'), part([1.88, 0.14, 2.0], [1.8, 2.64, 0])],
  },
  {
    id: 'cityBus', weight: 7, speed: 0.76, length: 12.0, width: 2.58, height: 3.35, bus: true,
    palette: [0xf2f1ec, 0x1e5792, 0xb52d2b, 0x25805d, 0xd1a52b, 0xe6e8e6],
    wheelRadius: 0.48, wheelX: [-4.35, 4.35],
    parts: [part([11.9, 2.68, 2.58], [0, 1.72, 0]), part([10.4, 0.84, 2.54], [-0.1, 2.54, 0], 'glass'), part([11.5, 0.14, 2.48], [0, 3.13, 0]), part([11.2, 0.12, 0.04], [0, 1.22, 1.3], 'accent')],
  },
  {
    id: 'schoolBus', weight: 3, speed: 0.72, length: 10.8, width: 2.52, height: 3.15, bus: true,
    palette: [0xffffff],
    wheelRadius: 0.47, wheelX: [-3.95, 3.9],
    parts: [part([10.65, 2.42, 2.52], [0, 1.56, 0], 'busYellow'), part([8.25, 0.72, 2.48], [-0.25, 2.45, 0], 'glass'), part([10.4, 0.13, 2.42], [0, 2.86, 0], 'busYellow'), part([10.3, 0.12, 0.04], [0, 1.0, 1.28], 'trim'), part([0.5, 0.28, 0.08], [5.12, 1.15, 0], 'trim')],
  },
  {
    id: 'coachBus', weight: 3, speed: 0.82, length: 13.2, width: 2.6, height: 3.55, bus: true, heavy: true,
    palette: [0xf0f1ed, 0x1e4c7f, 0x8e2626, 0x2f6657, 0xb9bfc3],
    wheelRadius: 0.49, wheelX: [-4.9, 4.9],
    parts: [part([13.0, 2.82, 2.6], [0, 1.82, 0]), part([11.4, 0.92, 2.55], [-0.1, 2.72, 0], 'glass'), part([12.5, 0.15, 2.5], [0, 3.28, 0]), part([12.0, 0.1, 0.04], [0, 1.28, 1.31], 'accent')],
  },
  {
    id: 'boxTruck', weight: 6, speed: 0.72, length: 9.2, width: 2.58, height: 3.8, heavy: true,
    palette: [0xf0f0ec, 0xe2e3df, 0x3b5e8b, 0xa42b27, 0x737a80],
    wheelRadius: 0.49, wheelX: [-3.45, -1.9, 3.55],
    parts: [part([6.2, 3.0, 2.58], [-0.72, 1.94, 0]), part([2.35, 1.55, 2.45], [3.65, 1.42, 0]), part([2.0, 0.72, 2.4], [3.68, 2.35, 0], 'glass'), part([1.88, 0.13, 2.35], [3.65, 2.9, 0]), part([0.18, 0.45, 2.3], [4.75, 0.72, 0], 'trim')],
  },
  {
    id: 'semiTrailer', weight: 7, speed: 0.64, length: 17.4, width: 2.62, height: 4.1, heavy: true,
    palette: [0xf2f1ed, 0xe3e4e0, 0x24507d, 0x9d2c26, 0x68737e, 0xb9bfc4],
    wheelRadius: 0.5, wheelX: [-5.8, -4.7, -3.6, 3.15, 5.4],
    parts: [part([9.1, 3.25, 2.62], [-2.15, 2.1, 0]), part([2.85, 1.62, 2.55], [5.45, 1.42, 0]), part([2.32, 0.78, 2.48], [5.45, 2.39, 0], 'glass'), part([2.15, 0.14, 2.48], [5.45, 2.83, 0]), part([8.9, 0.1, 0.04], [-2.15, 0.63, 1.33], 'accent'), part([0.2, 0.42, 2.4], [6.88, 0.75, 0], 'trim')],
  },
  {
    id: 'fireEngine', weight: 2, speed: 0.94, length: 9.5, width: 2.62, height: 3.2, heavy: true, emergency: 'fire',
    palette: [0xffffff],
    wheelRadius: 0.49, wheelX: [-3.4, 0, 3.25],
    parts: [part([8.9, 1.55, 2.62], [-0.05, 1.22, 0], 'fireRed'), part([2.55, 1.52, 2.54], [3.1, 1.36, 0], 'fireRed'), part([2.15, 0.7, 2.46], [3.1, 2.28, 0], 'glass'), part([2.35, 0.13, 2.5], [3.1, 2.86, 0], 'fireRed'), part([6.4, 0.13, 0.34], [-0.8, 2.12, 0], 'trim'), part([5.9, 0.15, 0.1], [-0.8, 2.28, 0], 'chrome'), part([0.92, 0.13, 1.15], [1.8, 2.98, 0], 'trim'), part([0.36, 0.13, 0.3], [1.55, 3.07, -0.26], 'amber'), part([0.36, 0.13, 0.3], [2.05, 3.07, 0.26], 'red')],
  },
  {
    id: 'policeSUV', weight: 2.5, speed: 1.08, length: 5.0, width: 2.04, height: 2.55, emergency: 'police',
    palette: [0xffffff],
    wheelRadius: 0.42, wheelX: [-1.58, 1.58],
    parts: [part([4.95, 1.04, 2.04], [0, 0.88, 0]), part([2.8, 0.98, 1.8], [-0.12, 1.84, 0], 'glass'), part([2.42, 0.13, 1.8], [-0.12, 2.4, 0]), part([2.0, 0.2, 0.04], [0, 0.98, 1.04], 'trim'), part([0.9, 0.13, 1.15], [-0.12, 2.52, 0], 'trim'), part([0.32, 0.13, 0.3], [-0.38, 2.64, -0.28], 'red'), part([0.32, 0.13, 0.3], [0.14, 2.64, 0.28], 'blue')],
  },
  {
    id: 'ambulance', weight: 1.8, speed: 1.02, length: 6.5, width: 2.32, height: 3.05, heavy: true, emergency: 'medical',
    palette: [0xffffff],
    wheelRadius: 0.43, wheelX: [-2.05, 2.08],
    parts: [part([6.35, 1.88, 2.32], [-0.05, 1.28, 0], 'white'), part([2.12, 0.9, 2.22], [2.05, 2.52, 0], 'glass'), part([2.0, 0.14, 2.2], [2.05, 3.04, 0], 'white'), part([5.55, 0.16, 0.035], [-0.08, 1.45, 1.18], 'red'), part([5.55, 0.16, 0.035], [-0.08, 1.45, -1.18], 'red'), part([0.9, 0.13, 1.0], [0.15, 3.12, 0], 'trim'), part([0.32, 0.13, 0.26], [-0.1, 3.22, -0.24], 'red'), part([0.32, 0.13, 0.26], [0.4, 3.22, 0.24], 'blue')],
  },
];

const fleetIds = new Set(CITY_TRAFFIC_FLEET.map((vehicle) => vehicle.id));
if (fleetIds.size !== CITY_TRAFFIC_FLEET.length) throw new Error('City traffic vehicle IDs must be unique');

export function chooseCityVehicle(path, random = Math.random) {
  const width = Number(path?.w) || 0;
  const highway = !!path?.hw || width > 20;
  const arterial = !highway && width >= 14;
  const weighted = CITY_TRAFFIC_FLEET.map((vehicle) => {
    let factor = 1;
    if (highway) {
      factor = vehicle.heavy ? 1.85 : vehicle.bus ? 0.8 : 1;
    } else if (arterial) {
      factor = vehicle.heavy ? 1.12 : vehicle.bus ? 1.55 : 1;
    } else {
      // Residential streets see school buses and local service vehicles,
      // while the heaviest freight is biased toward arterial roads.
      factor = vehicle.id === 'schoolBus' ? 2.0
        : vehicle.heavy ? 0.52
          : vehicle.bus ? 1.08 : 1;
    }
    return { vehicle, weight: vehicle.weight * factor };
  });
  const total = weighted.reduce((sum, item) => sum + item.weight, 0);
  let value = Math.max(0, Math.min(0.999999999, Number(random()) || 0)) * total;
  for (const item of weighted) {
    value -= item.weight;
    if (value < 0) return item.vehicle;
  }
  return weighted[weighted.length - 1].vehicle;
}
export function cityTrafficDemand(nearRoadLength, limit, spacing = 72) {
  const length = Math.max(0, Number(nearRoadLength) || 0);
  const cap = Math.max(0, Math.floor(Number(limit) || 0));
  const gap = Math.max(25, Number(spacing) || 72);
  return Math.min(cap, Math.round(length / gap));
}


// Deterministic two-axis urban signal controller. Both axes receive an all-red
// pedestrian interval after their vehicle phase so crossings never overlap traffic.
export function citySignalPhase(timeSeconds, offsetSeconds = 0) {
  const cycle = 69;
  const raw = (Number(timeSeconds) || 0) + (Number(offsetSeconds) || 0);
  const t = ((raw % cycle) + cycle) % cycle;
  if (t < 26) return { phase: 'major-green', greenAxis: 'major', yellowAxis: null, walkAxis: null, cycleTime: t };
  if (t < 29) return { phase: 'major-yellow', greenAxis: null, yellowAxis: 'major', walkAxis: null, cycleTime: t };
  if (t < 36) return { phase: 'pedestrian-major', greenAxis: null, yellowAxis: null, walkAxis: 'major', cycleTime: t };
  if (t < 59) return { phase: 'minor-green', greenAxis: 'minor', yellowAxis: null, walkAxis: null, cycleTime: t };
  if (t < 62) return { phase: 'minor-yellow', greenAxis: null, yellowAxis: 'minor', walkAxis: null, cycleTime: t };
  return { phase: 'pedestrian-minor', greenAxis: null, yellowAxis: null, walkAxis: 'minor', cycleTime: t };
}

export function citySignalAllows(approach, phase, vehicle = null) {
  if (!approach?.axis || !phase) return true;
  if (vehicle?.emergency) return true;
  return phase.greenAxis === approach.axis;
}

export function citySignalStopOffset(vehicle) {
  return Math.max(8, Math.min(15, (Number(vehicle?.length) || 4.5) * 0.5 + 4));
}

// The simulator exposes the day/night blend to city traffic. Daytime demand
// is higher, while night traffic remains active but less dense.
export function cityTrafficTimeFactor(night = 0) {
  const n = Math.max(0, Math.min(1, Number(night) || 0));
  return 1.17 - n * 0.46;
}

export function cityBusStopApproachSpeed(distanceToStop, currentSpeed) {
  const distance = Math.max(0, Number(distanceToStop) || 0);
  const speed = Math.max(0, Number(currentSpeed) || 0);
  if (distance <= 4.5) return 0;
  return Math.min(speed, Math.sqrt(2 * 1.8 * Math.max(0, distance - 4.5)));
}

export function cityTrafficSpeed(vehicle, roadSpeed, gap = Infinity) {
  const base = Math.max(0, Number(roadSpeed) || 0) * (Number(vehicle?.speed) || 1);
  if (!Number.isFinite(gap)) return base;
  const safe = Math.max(12, Number(vehicle?.length) || 4.5);
  if (gap <= 1.5) return 0;
  const factor = Math.max(0, Math.min(1, (gap - 2) / (safe * 1.8)));
  return base * factor;
}


// Build a lane-to-lane cubic connector between two road-segment endpoints.
// The incoming and outgoing tangents come from the actual road geometry, so
// vehicles follow a curved path through junctions instead of snapping headings.

// Build a one-way ramp with the correct direction for the carriageway endpoint.
// Entry ramps run from the local street to the highway's upstream endpoint;
// exit ramps run from the highway's downstream endpoint back to the local street.
export function buildHighwayInterchangeRamp(highwayPath, highwayEnd, streetPath, streetEnd, segments = 24) {
  if (!highwayPath?.pts || !streetPath?.pts
    || ![0, 1].includes(highwayEnd) || ![0, 1].includes(streetEnd)) return null;
  const read = (path, index) => [
    Number(path.pts[index * 3]) || 0,
    Number(path.pts[index * 3 + 1]) || 0,
    Number(path.pts[index * 3 + 2]) || 0,
  ];
  const hCount = highwayPath.pts.length / 3;
  const sCount = streetPath.pts.length / 3;
  if (hCount < 2 || sCount < 2) return null;
  const hIndex = highwayEnd ? hCount - 1 : 0;
  const hInsideIndex = highwayEnd ? hCount - 2 : 1;
  const sIndex = streetEnd ? sCount - 1 : 0;
  const sInsideIndex = streetEnd ? sCount - 2 : 1;
  const highway = read(highwayPath, hIndex);
  const highwayInside = read(highwayPath, hInsideIndex);
  const street = read(streetPath, sIndex);
  const streetInside = read(streetPath, sInsideIndex);
  const isEntry = highwayEnd === 0;
  const p0 = isEntry ? street : highway;
  const p0Inside = isEntry ? streetInside : highwayInside;
  const p3 = isEntry ? highway : street;
  const p3Inside = isEntry ? highwayInside : streetInside;
  const normalize = (x, z) => {
    const length = Math.hypot(x, z);
    return length > 1e-5 ? [x / length, z / length] : null;
  };
  const startDir = normalize(p0[0] - p0Inside[0], p0[2] - p0Inside[2]);
  const endDir = normalize(p3Inside[0] - p3[0], p3Inside[2] - p3[2]);
  if (!startDir || !endDir) return null;
  const distance = Math.hypot(p3[0] - p0[0], p3[2] - p0[2]);
  if (distance < 25 || distance > 1500) return null;
  const handle = Math.max(32, Math.min(260, distance * 0.34));
  const p1 = [p0[0] + startDir[0] * handle, p0[1], p0[2] + startDir[1] * handle];
  const p2 = [p3[0] - endDir[0] * handle, p3[1], p3[2] - endDir[1] * handle];
  const count = Math.max(16, Math.min(48, Math.floor(segments) || 24));
  const points = new Float32Array((count + 1) * 3);
  const cumulative = new Float32Array(count + 1);
  let length = 0;
  for (let i = 0; i <= count; i++) {
    const t = i / count, u = 1 - t;
    const x = u*u*u*p0[0] + 3*u*u*t*p1[0] + 3*u*t*t*p2[0] + t*t*t*p3[0];
    const y = u*u*u*p0[1] + 3*u*u*t*p1[1] + 3*u*t*t*p2[1] + t*t*t*p3[1];
    const z = u*u*u*p0[2] + 3*u*u*t*p1[2] + 3*u*t*t*p2[2] + t*t*t*p3[2];
    points[i * 3] = x; points[i * 3 + 1] = y; points[i * 3 + 2] = z;
    if (i) length += Math.hypot(x - points[(i - 1) * 3], z - points[(i - 1) * 3 + 2]);
    cumulative[i] = length;
  }
  if (!(length > 0.5)) return null;
  return {
    pts: points, cum: cumulative, len: length,
    cx: (p0[0] + p3[0]) * 0.5, cz: (p0[2] + p3[2]) * 0.5,
    rad: length * 0.5,
    w: 8.6, hw: false, oneWay: true, highwayRamp: true,
    rampRole: isEntry ? 'entry' : 'exit',
    mergeTargetPath: isEntry ? highwayPath : null,
    cityId: highwayPath.cityId ?? streetPath.cityId,
    name: isEntry ? 'highway-entry-ramp' : 'highway-exit-ramp',
  };
}

// A merging vehicle yields until the receiving carriageway's entry zone clears.
export function isHighwayMergeBlocked(rampPath, cars, mergingCar) {
  const target = rampPath?.mergeTargetPath;
  if (!target || !Array.isArray(cars)) return false;
  const ownLength = Math.max(4.5, Number(mergingCar?.type?.length) || 4.5);
  return cars.some((other) => {
    if (other === mergingCar || other?.p !== target || !(other.dir > 0)) return false;
    const otherLength = Math.max(4.5, Number(other.type?.length) || 4.5);
    const clearDistance = Math.max(38, ownLength * 1.6 + otherLength * 0.8 + 18);
    return Number(other.s) >= -1 && Number(other.s) < clearDistance;
  });
}

// Identify a movement from the inbound road's travel tangent to the outbound road.
export function classifyRoadTurn(fromPath, fromEnd, toPath, toEnd) {
  if (!fromPath?.pts || !toPath?.pts) return 'straight';
  const fromCount = fromPath.pts.length / 3, toCount = toPath.pts.length / 3;
  if (fromCount < 2 || toCount < 2) return 'straight';
  const fi = fromEnd ? fromCount - 1 : 0, fin = fromEnd ? fromCount - 2 : 1;
  const ti = toEnd ? toCount - 1 : 0, tin = toEnd ? toCount - 2 : 1;
  const ix = fromPath.pts[fi * 3] - fromPath.pts[fin * 3];
  const iz = fromPath.pts[fi * 3 + 2] - fromPath.pts[fin * 3 + 2];
  const ox = toPath.pts[tin * 3] - toPath.pts[ti * 3];
  const oz = toPath.pts[tin * 3 + 2] - toPath.pts[ti * 3 + 2];
  const il = Math.hypot(ix, iz) || 1, ol = Math.hypot(ox, oz) || 1;
  const dot = (ix * ox + iz * oz) / (il * ol);
  if (dot > 0.82) return 'straight';
  const cross = ix * oz - iz * ox;
  return cross > 0 ? 'right' : 'left';
}

// Arterials use two marked lanes per direction: the inner lane feeds left
// turns, the outer lane serves through/right movements. Local streets remain
// single-lane each way.
export function cityLaneFraction(path, turn = 'straight') {
  const width = Number(path?.w) || 0;
  if (!path || path.hw || width < 14) return 0.25;
  if (width >= 19.5) {
    if (turn === 'left') return 1 / 12;
    if (turn === 'right') return 5 / 12;
    return 0.25;
  }
  if (turn === 'left') return 0.125;
  return 0.375;
}

// Prefer continuing forward and avoid an immediate U-turn when another route exists.
export function chooseRoadLink(path, end, links, previousPath, random = Math.random) {
  if (!path?.pts || !Array.isArray(links) || !links.length) return null;
  const options = links.filter((link) => link?.path?.pts && link.path !== previousPath);
  const candidates = options.length ? options : links.filter((link) => link?.path?.pts);
  if (!candidates.length) return null;
  const count = path.pts.length / 3;
  const endpointIndex = end ? count - 1 : 0;
  const insideIndex = end ? count - 2 : 1;
  const inX = path.pts[endpointIndex * 3] - path.pts[insideIndex * 3];
  const inZ = path.pts[endpointIndex * 3 + 2] - path.pts[insideIndex * 3 + 2];
  const inLength = Math.hypot(inX, inZ) || 1;
  const weighted = candidates.map((link) => {
    const target = link.path;
    const targetCount = target.pts.length / 3;
    const targetEndpoint = link.end ? targetCount - 1 : 0;
    const targetInside = link.end ? targetCount - 2 : 1;
    const outX = target.pts[targetInside * 3] - target.pts[targetEndpoint * 3];
    const outZ = target.pts[targetInside * 3 + 2] - target.pts[targetEndpoint * 3 + 2];
    const outLength = Math.hypot(outX, outZ) || 1;
    const alignment = (inX * outX + inZ * outZ) / (inLength * outLength);
    let weight = Math.max(0.18, 1.1 + alignment * 0.95);
    if (target.highwayRamp) weight *= 0.92;
    else if (target.hw) weight *= 1.08;
    return { link, weight };
  });
  const total = weighted.reduce((sum, item) => sum + item.weight, 0);
  let value = Math.max(0, Math.min(0.999999999, Number(random()) || 0)) * total;
  for (const item of weighted) {
    value -= item.weight;
    if (value < 0) return item.link;
  }
  return weighted[weighted.length - 1].link;
}

export function buildRoadTurnConnector(fromPath, fromEnd, toPath, toEnd, laneFraction = 0.25, segments = 12, laneFractionOut = laneFraction) {
  if (!fromPath?.pts || !toPath?.pts || fromEnd === toEnd && fromPath === toPath) return null;
  const read = (path, index) => [
    Number(path.pts[index * 3]) || 0,
    Number(path.pts[index * 3 + 1]) || 0,
    Number(path.pts[index * 3 + 2]) || 0,
  ];
  const fromCount = fromPath.pts.length / 3;
  const toCount = toPath.pts.length / 3;
  if (fromCount < 2 || toCount < 2) return null;

  const fromIndex = fromEnd ? fromCount - 1 : 0;
  const fromInside = fromEnd ? fromCount - 2 : 1;
  const toIndex = toEnd ? toCount - 1 : 0;
  const toInside = toEnd ? toCount - 2 : 1;
  const a = read(fromPath, fromIndex), aIn = read(fromPath, fromInside);
  const b = read(toPath, toIndex), bOut = read(toPath, toInside);
  const normalizeXZ = (x, z) => {
    const n = Math.hypot(x, z);
    return n > 1e-5 ? [x / n, z / n] : null;
  };
  // Direction of travel into the junction and away from it.
  const inDir = normalizeXZ(a[0] - aIn[0], a[2] - aIn[2]);
  const outDir = normalizeXZ(bOut[0] - b[0], bOut[2] - b[2]);
  if (!inDir || !outDir) return null;
  const offsetIn = Math.max(0, Number(fromPath.w) || 12) * laneFraction;
  const offsetOut = Math.max(0, Number(toPath.w) || 12) * laneFractionOut;
  const p0 = [
    a[0] - inDir[1] * offsetIn,
    a[1],
    a[2] + inDir[0] * offsetIn,
  ];
  const p3 = [
    b[0] - outDir[1] * offsetOut,
    b[1],
    b[2] + outDir[0] * offsetOut,
  ];
  const dx = p3[0] - p0[0], dz = p3[2] - p0[2];
  const distance = Math.hypot(dx, dz);
  const alignment = inDir[0] * outDir[0] + inDir[1] * outDir[1];
  // A near-collinear continuation with coincident lane endpoints needs no
  // artificial detour; ordinary path-following is cleaner in that case.
  if (distance < 0.65 && alignment > 0.985) return null;

  const handle = Math.max(3.5, Math.min(18, Math.min(Number(fromPath.w) || 12, Number(toPath.w) || 12) * 1.05 + distance * 0.16));
  const p1 = [p0[0] + inDir[0] * handle, p0[1] + (p3[1] - p0[1]) / 3, p0[2] + inDir[1] * handle];
  const p2 = [p3[0] - outDir[0] * handle, p3[1] - (p3[1] - p0[1]) / 3, p3[2] - outDir[1] * handle];
  const count = Math.max(8, Math.min(20, Math.floor(segments) || 12));
  const points = new Float32Array((count + 1) * 3);
  const cumulative = new Float32Array(count + 1);
  let length = 0;
  for (let i = 0; i <= count; i++) {
    const t = i / count, u = 1 - t;
    const x = u*u*u*p0[0] + 3*u*u*t*p1[0] + 3*u*t*t*p2[0] + t*t*t*p3[0];
    const y = u*u*u*p0[1] + 3*u*u*t*p1[1] + 3*u*t*t*p2[1] + t*t*t*p3[1];
    const z = u*u*u*p0[2] + 3*u*u*t*p1[2] + 3*u*t*t*p2[2] + t*t*t*p3[2];
    points[i * 3] = x; points[i * 3 + 1] = y; points[i * 3 + 2] = z;
    if (i) length += Math.hypot(x - points[(i - 1) * 3], z - points[(i - 1) * 3 + 2]);
    cumulative[i] = length;
  }
  if (!(length > 0.5)) return null;
  return {
    pts: points, cum: cumulative, len: length,
    cx: (p0[0] + p3[0]) * 0.5, cz: (p0[2] + p3[2]) * 0.5,
    rad: length * 0.5, speed: Math.min(fromPath.speed || 14, toPath.speed || 14) * 0.7,
    w: 0, hw: false, isConnector: true, cityId: fromPath.cityId ?? toPath.cityId,
  };
}
