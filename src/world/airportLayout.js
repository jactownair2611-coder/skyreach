// Pure-data airport layout generator: runways, taxiways, taxi graph, gates, buildings.
// No Three.js dependency so the geography/height function can use the bounds.
import { headingVec, wrap360 } from '../core/math.js';

export function rwyNumber(hdg) {
  let n = Math.round(wrap360(hdg) / 10);
  if (n === 0) n = 36;
  return String(n).padStart(2, '0');
}

function hashId(id) {
  let h = 7;
  for (const c of String(id || '')) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h;
}

export function buildLayout(spec) {
  const H = spec.hdg;
  const U = headingVec(H);
  const V = headingVec(H + 90);
  const C = { x: spec.x, z: spec.z };
  const W = (u, v) => ({ x: C.x + U.x * u + V.x * v, z: C.z + U.z * u + V.z * v });
  const hub = spec.size === 'hub';
  const regional = spec.size === 'regional';
  const terminalStyle = spec.terminalStyle || (spec.island ? 'island' : spec.solaria ? 'tropical' : hub ? 'hub' : (spec.cargo || 0) >= 4 ? 'cargo' : regional ? 'regional' : 'field');
  const L = spec.len;
  // Wider runway/taxi/gate spacing so large jets (span ~80m) clear buildings and each other
  const rwW = hub ? 60 : regional ? 45 : 30;
  const twyOff = rwW / 2 + 230;
  const laneOff = twyOff + (hub ? 110 : 90);
  const faceOffMag = laneOff + (hub ? 150 : regional ? 115 : 85);
  const noseOffMag = faceOffMag - (hub ? 18 : 16);
  const seed = hashId(spec.id);
  const termSide = (spec.terminalSide === 1 || spec.terminalSide === -1) ? spec.terminalSide : ((seed >> 3) & 1) ? 1 : -1;
  const shape = spec.terminalShape || (hub ? (['X', 'T', 'Y', 'piers'][seed % 4]) : regional ? (['T', 'linear', 'Y', 'piers'][seed % 4]) : (['linear', 'T', 'linear'][seed % 3]));
  const nodes = [];
  const edges = [];
  const addNodeAt = (u, v, p, kind, extra = {}) => { const n = { id: nodes.length, u, v, x: p.x, z: p.z, kind, ...extra }; nodes.push(n); return n; };
  const addNode = (u, v, kind, extra = {}) => addNodeAt(u, v, W(u, v), kind, extra);
  const link = (a, b, name, kind = 'twy') => { edges.push({ a: a.id, b: b.id, name, kind, len: Math.hypot(a.x - b.x, a.z - b.z) }); };
  const runways = [];
  const rwyDefs = [{ v: 0, u: 0, hdg: H, len: L, w: rwW, twy: 'A' }];
  if (spec.runwayLayout === 'intersecting') {
    rwyDefs.push({ u: spec.crossOffsetU ?? 0, v: spec.crossOffsetV ?? 0, hdg: wrap360(H + (spec.crossAngle ?? 70)), len: Math.round(L * 0.72), w: Math.max(24, rwW - 8), twy: 'B' });
  } else if (hub || spec.runwayLayout === 'parallel' || spec.runwayLayout === 'triple-parallel') {
    const offsets = Array.isArray(spec.parallelOffsets) && spec.parallelOffsets.length ? spec.parallelOffsets : (spec.runwayLayout === 'triple-parallel' ? [-420, 420] : [hub ? 380 : 300]);
    for (let i = 0; i < offsets.length; i++) {
      rwyDefs.push({ v: offsets[i], u: 0, hdg: H, len: Math.round(L * (0.92 - i * 0.04)), w: Math.max(30, rwW - 4), twy: String.fromCharCode(66 + i) });
    }
  }
  for (let ri = 0; ri < rwyDefs.length; ri++) {
    const rd = rwyDefs[ri];
    const RH = rd.hdg, RU = headingVec(RH), RV = headingVec(RH + 90);
    const center = W(rd.u || 0, rd.v || 0);
    const point = (s, lat = 0) => ({ x: center.x + RU.x * s + RV.x * lat, z: center.z + RU.z * s + RV.z * lat });
    const nA = rwyNumber(RH), nB = rwyNumber(RH + 180);
    const half = rd.len / 2;
    const thrA = point(-half), thrB = point(half);
    const holdA = addNodeAt(-half + 80, (rd.v || 0) + termSide * (rd.w / 2 + 40), point(-half + 80, termSide * (rd.w / 2 + 40)), 'hold', { runway: `${nA}/${nB}`, end: nA });
    const holdB = addNodeAt(half - 80, (rd.v || 0) + termSide * (rd.w / 2 + 40), point(half - 80, termSide * (rd.w / 2 + 40)), 'hold', { runway: `${nA}/${nB}`, end: nB });
    runways.push({
      id: `${nA}/${nB}`, v: rd.v || 0, u: rd.u || 0, len: rd.len, width: rd.w, hdg: RH, center, point,
      ends: [
        { id: nA, hdg: RH, thr: thrA, hold: holdA.id, elev: spec.elev || 0 },
        { id: nB, hdg: wrap360(RH + 180), thr: thrB, hold: holdB.id, elev: spec.elev || 0 },
      ],
      holds: [holdA, holdB],
    });
  }
  const midfield = !!(spec.midfield);
  const midTermV = 0;
  const laneV = midfield ? midTermV + termSide * (hub ? 100 : 80) : termSide * laneOff;
  const noseV = midfield ? midTermV + termSide * (hub ? 82 : 62) : termSide * noseOffMag;
  const faceV = midfield ? midTermV + termSide * (hub ? 140 : 105) : termSide * faceOffMag;
  const nG = Math.max(2, spec.gates || (hub ? 12 : regional ? 6 : 3));
  const remoteN = hub ? 4 : regional ? 2 : 0;
  const cargoN = Math.max(0, spec.cargo || 0);
  const spacing = hub ? 98 : regional ? 78 : 64;
  const termLen = Math.max(nG * spacing * 0.55, hub ? 280 : regional ? 160 : 90);
  const remoteSpacing = hub ? 95 : 75;
  const remoteCenterU = L / 2 + 320;
  const cargoSpacing = hub ? 110 : 90;
  const cargoStart = -L / 2 - 200;
  const jbCount = hub ? Math.max(2, Math.floor(nG * 0.6)) : regional ? Math.max(1, Math.floor(nG * 0.4)) : 0;
  const gates = [];
  const addStandGroup = ({ kind, count, centerU, spacing: sp, laneV: lv, noseV: nv, faceV: fv, jetbridges = 0 }) => {
    const list = [];
    if (count <= 0) return list;
    const startU = centerU - ((count - 1) * sp) / 2;
    const faceSign = Math.sign(fv - (midfield ? midTermV : 0)) || termSide;
    for (let i = 0; i < count; i++) {
      const u = startU + i * sp;
      const lane = addNode(u, lv, 'lane', { standLane: true, apron: kind });
      const stand = addNode(u, nv, 'stand', { gate: true, apron: kind });
      const wantSuper = kind === 'terminal' && (
        (hub && (i === 0 || i === count - 1 || i % 5 === 0)) ||
        (regional && (i === 0 || i === Math.floor(count / 2))) ||
        (!!spec.superGates && i < (spec.superGates | 0))
      );
      const maxSpan = kind === 'cargo'
        ? (hub ? 82 : regional ? 68 : 48)
        : kind === 'remote'
          ? (hub ? 80 : regional ? 62 : 42)
          : wantSuper ? 92
            : hub ? (i % 3 === 0 ? 80 : i % 2 === 0 ? 72 : 54)
              : regional ? (i % 2 === 0 ? 68 : 52) : 42;
      const gateClass = kind === 'cargo' ? 'cargo' : maxSpan >= 88 ? 'super' : maxSpan >= 68 ? 'wide' : 'standard';
      const id = kind === 'cargo' ? `C${i + 1}` : kind === 'remote' ? `R${i + 1}` : `G${i + 1}`;
      link(lane, stand, id, 'stand');
      const g = {
        id, idx: gates.length, kind, u, v: nv,
        x: stand.x, z: stand.z,
        nose: { x: stand.x, z: stand.z },
        hdg: wrap360(H + faceSign * 90),
        node: stand.id, standNode: stand.id, laneNode: lane.id,
        jetbridges: kind === 'terminal' && i < jetbridges ? 1 : 0,
        jetbridge: kind === 'terminal' && i < jetbridges,
        cargo: kind === 'cargo', remote: kind === 'remote',
        heavy: hub || kind === 'cargo' || maxSpan >= 68,
        apron: kind, gateClass, maxSpan,
        laneOff: lv, noseOff: nv, faceOff: fv,
      };
      gates.push(g); list.push(g);
      stand.gate = id;
    }
    // Connect stand lanes along the apron
    for (let i = 0; i < list.length - 1; i++) {
      const a = nodes[list[i].laneNode], b = nodes[list[i + 1].laneNode];
      if (a && b) link(a, b, `${kind}-apron`, 'apron');
    }
    return list;
  };

  // Parallel taxiway A along main runway
  const twyA = [];
  const twyV = termSide * twyOff;
  for (let s = -L / 2; s <= L / 2 + 1; s += Math.max(180, L / 12)) {
    const u = Math.min(L / 2, Math.max(-L / 2, s));
    twyA.push(addNode(u, twyV, 'twy', { name: 'A' }));
  }
  for (let i = 0; i < twyA.length - 1; i++) link(twyA[i], twyA[i + 1], 'A', 'twy');
  // Connect holds to taxiway
  for (const rw of runways) {
    for (const h of rw.holds) {
      let best = null, bd = Infinity;
      for (const n of twyA) {
        const d = Math.hypot(n.x - h.x, n.z - h.z);
        if (d < bd) { bd = d; best = n; }
      }
      if (best) link(h, best, 'entry', 'twy');
    }
  }

  const vLo = Math.min(faceV, faceV - termSide * 30);
  const vHi = Math.max(faceV, faceV - termSide * 30);
  const piers = [];
  if (shape === 'linear' || shape === 'field') {
    piers.push({ u0: -termLen / 2, u1: termLen / 2, v0: vLo, v1: vHi, role: 'main' });
  } else if (shape === 'T' || shape === 'Y' || shape === 'X') {
    piers.push({ u0: -termLen / 2, u1: termLen / 2, v0: vLo, v1: vHi, role: 'main' });
    const depth = hub ? 160 : 110;
    const arm = termLen * 0.28;
    piers.push({ u0: -arm / 2, u1: arm / 2, v0: Math.min(faceV, faceV - termSide * depth), v1: Math.max(faceV, faceV - termSide * depth), role: 'stem' });
  } else {
    const nPiers = hub ? 3 : 2, pierW = hub ? 40 : 30, pierGap = hub ? 130 : 95;
    const totalW = nPiers * pierW + (nPiers - 1) * pierGap; let uCursor = -totalW / 2;
    for (let p = 0; p < nPiers; p++) {
      piers.push({
        u0: uCursor, u1: uCursor + pierW,
        v0: Math.min(faceV - termSide * (hub ? 140 : 90), faceV + termSide * 20),
        v1: Math.max(faceV - termSide * (hub ? 140 : 90), faceV + termSide * 20),
        role: 'concourse',
      });
      uCursor += pierW + pierGap;
    }
    piers.push({ u0: -totalW / 2 - 10, u1: totalW / 2 + 10, v0: vLo, v1: vHi, role: 'main' });
  }

  const terminalGates = addStandGroup({ kind: 'terminal', count: nG, centerU: 0, spacing, laneV, noseV, faceV, jetbridges: jbCount });
  const remoteLaneOff = (midfield ? midTermV : 0) + termSide * (Math.abs(laneV - (midfield ? midTermV : 0)) + (hub ? 300 : 220));
  const remoteNoseOff = remoteLaneOff + termSide * (hub ? 88 : 68);
  const remoteFaceOff = remoteNoseOff + termSide * 24;
  const remoteGates = addStandGroup({ kind: 'remote', count: remoteN, centerU: remoteCenterU, spacing: remoteSpacing, laneV: remoteLaneOff, noseV: remoteNoseOff, faceV: remoteFaceOff });
  const intersectPush = spec.runwayLayout === 'intersecting' ? 220 : 0;
  const cargoLaneOff = (midfield ? midTermV : 0) + termSide * (Math.abs(laneV - (midfield ? midTermV : 0)) + (hub ? 480 : 400) + intersectPush);
  const cargoNoseOff = cargoLaneOff + termSide * (hub ? 88 : 68);
  const cargoFaceOff = cargoNoseOff + termSide * 24;
  const cargoGates = addStandGroup({ kind: 'cargo', count: cargoN, centerU: cargoStart + (cargoN > 0 ? (cargoN - 1) * cargoSpacing / 2 : 0), spacing: cargoSpacing, laneV: cargoLaneOff, noseV: cargoNoseOff, faceV: cargoFaceOff });

  // Link apron lanes to main taxiway A
  for (const g of gates) {
    const lane = nodes[g.laneNode];
    if (!lane) continue;
    let best = null, bd = Infinity;
    for (const n of twyA) {
      const d = Math.hypot(n.x - lane.x, n.z - lane.z);
      if (d < bd) { bd = d; best = n; }
    }
    if (best) link(lane, best, 'to-A', 'twy');
  }

  const mainPier = piers.find((p) => p.role === 'main' || p.role === 'core') || piers[0];
  const terminal = {
    u0: mainPier ? mainPier.u0 : -termLen / 2,
    u1: mainPier ? mainPier.u1 : termLen / 2,
    v0: mainPier ? mainPier.v0 : Math.min(faceV, noseV),
    v1: mainPier ? mainPier.v1 : Math.max(faceV, noseV),
    height: hub ? 24 : regional ? 16 : 10,
    style: terminalStyle,
    piers,
  };

  // Bounds
  const allU = gates.map((g) => g.u).concat([-L / 2, L / 2, remoteCenterU, cargoStart]);
  const allV = [0, laneV, noseV, faceV, twyV, remoteLaneOff, cargoLaneOff];
  const padU = 200, padV = 200;
  const u0 = Math.min(...allU) - padU, u1 = Math.max(...allU) + padU;
  const v0 = Math.min(...allV) - padV, v1 = Math.max(...allV) + padV;
  const corners = [W(u0, v0), W(u1, v0), W(u1, v1), W(u0, v1)];
  const xs = corners.map((p) => p.x), zs = corners.map((p) => p.z);

  return {
    id: spec.id,
    hdg: H,
    U, V, C, W,
    runways,
    gates,
    nodes,
    edges,
    terminal,
    piers,
    terminalStyle,
    twyOff, laneOff, faceOffMag, noseOffMag, spacing,
    bounds: { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) },
  };
}

export function taxiPath(lay, fromId, toId, { allowRunway = false } = {}) {
  if (!lay || fromId == null || toId == null) return [];
  if (fromId === toId) return [fromId];
  const adj = new Map();
  for (const e of lay.edges || []) {
    if (!allowRunway && e.kind === 'runway') continue;
    if (!adj.has(e.a)) adj.set(e.a, []);
    if (!adj.has(e.b)) adj.set(e.b, []);
    adj.get(e.a).push({ to: e.b, len: e.len || 1 });
    adj.get(e.b).push({ to: e.a, len: e.len || 1 });
  }
  const dist = new Map([[fromId, 0]]);
  const prev = new Map();
  const pq = [[0, fromId]];
  while (pq.length) {
    pq.sort((a, b) => a[0] - b[0]);
    const [d, u] = pq.shift();
    if (d !== dist.get(u)) continue;
    if (u === toId) break;
    for (const { to, len } of adj.get(u) || []) {
      const nd = d + len;
      if (nd < (dist.get(to) ?? Infinity)) {
        dist.set(to, nd);
        prev.set(to, u);
        pq.push([nd, to]);
      }
    }
  }
  if (!dist.has(toId)) return [];
  const path = [];
  for (let cur = toId; cur != null; cur = prev.get(cur)) path.push(cur);
  path.reverse();
  return path;
}

export function holdNodeForEnd(lay, end) {
  if (!lay || !end) return null;
  for (const rw of lay.runways || []) {
    for (const e of rw.ends || []) {
      if (e.id === end || e === end) return e.hold;
    }
  }
  return null;
}
