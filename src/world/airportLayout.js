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
  const rwW = hub ? 60 : regional ? 45 : 30;
  const twyOff = rwW / 2 + 165;
  const laneOff = twyOff + (hub ? 75 : 60);
  const faceOffMag = laneOff + (hub ? 108 : regional ? 82 : 60);
  const noseOffMag = faceOffMag - (hub ? 14 : 12);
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
    const offsets = Array.isArray(spec.parallelOffsets) && spec.parallelOffsets.length ? spec.parallelOffsets : spec.runwayLayout === 'triple-parallel' ? [spec.parallelOffset ?? 1550, (spec.parallelOffset ?? 1550) * 2] : [spec.parallelOffset ?? 1450];
    offsets.slice(0, 2).forEach((offset, index) => {
      const runwayIndex = index + 1;
      const spaced = Math.abs(offset) || (1450 + index * 1500);
      rwyDefs.push({ u: 0, v: spaced, hdg: H, len: Math.round((Array.isArray(spec.parallelLengths) && spec.parallelLengths[runwayIndex - 1]) || L * (0.84 + ((seed + runwayIndex * 17) % 11) * 0.012)), w: Math.max(24, rwW - runwayIndex * 6), twy: String.fromCharCode(65 + runwayIndex) });
    });
  }
  const wantMidfield = !!spec.midfieldTerminal || (spec.midfieldTerminal !== false && rwyDefs.length >= 2 && (hub || spec.runwayLayout === 'parallel' || spec.runwayLayout === 'triple-parallel') && (seed % 3 === 0));
  const midfield = wantMidfield && spec.id !== 'SWHV' && rwyDefs.length >= 2 && Math.abs((rwyDefs[1].v || 0)) > 900;
  if (rwyDefs.length > 1 && Math.abs(wrap360((rwyDefs[1].hdg ?? H) - H)) < 2) {
    if (midfield) { for (let i = 1; i < rwyDefs.length; i++) rwyDefs[i].v = Math.abs(rwyDefs[i].v) || (1500 * i); }
    else { for (let i = 1; i < rwyDefs.length; i++) rwyDefs[i].v = -termSide * (Math.abs(rwyDefs[i].v) || (1500 * i)); }
  }
  const parallelSet = rwyDefs.length > 1 && rwyDefs.every((rd) => Math.abs(wrap360((rd.hdg ?? H) - H)) < 2);
  const parallelOrder = parallelSet ? rwyDefs.map((rd, index) => ({ index, v: rd.v || 0 })).sort((a, b) => a.v - b.v) : [];
  const parallelLabels = rwyDefs.length === 2 ? ['L', 'R'] : rwyDefs.length === 3 ? ['L', 'C', 'R'] : [];
  const parallelSuffix = new Map();
  if (parallelLabels.length) parallelOrder.forEach((entry, rank) => parallelSuffix.set(entry.index, parallelLabels[rank]));
  let midTermV = 0;
  if (midfield) { const vs = rwyDefs.map((r) => r.v || 0).sort((a, b) => a - b); midTermV = (vs[0] + vs[vs.length - 1]) / 2; }
  rwyDefs.forEach((rd, ri) => {
    const RH = rd.hdg ?? H; const RU = headingVec(RH), RV = headingVec(RH + 90);
    const center = W(rd.u || 0, rd.v || 0);
    const point = (u, v) => ({ x: center.x + RU.x * u + RV.x * v, z: center.z + RU.z * u + RV.z * v });
    let sufA = '', sufB = '';
    if (parallelSet && parallelLabels.length) { sufA = parallelSuffix.get(ri) || ''; sufB = sufA === 'L' ? 'R' : sufA === 'R' ? 'L' : sufA; }
    const nA = rwyNumber(RH) + sufA, nB = rwyNumber(RH + 180) + sufB; const half = rd.len / 2;
    const rw = { id: `${nA}/${nB}`, v: rd.v || 0, u: rd.u || 0, len: rd.len, width: rd.w, hdg: RH, center, point, overRoad: !!spec.roadBridge && ri === 1, bridgeCrossU: spec.roadBridgeCrossU ?? 200, bridgeRise: spec.roadBridgeRise ?? 10.5, bridgeDeckHalfLength: spec.roadBridgeDeckHalfLength ?? 85, bridgeRampHalfLength: spec.roadBridgeRampHalfLength ?? 2100, bridgeFullWidth: spec.roadBridgeFullWidth ?? 205, bridgeFadeWidth: spec.roadBridgeFadeWidth ?? 360, ends: [{ name: nA, hdg: wrap360(RH), thr: point(-half, 0), far: point(half, 0), u: -half }, { name: nB, hdg: wrap360(RH + 180), thr: point(half, 0), far: point(-half, 0), u: half }], nodes: [] };
    const sideSign = midfield ? (Math.sign(midTermV - (rd.v || 0)) || termSide) : termSide;
    const stations = [-half + 45, -half * 0.5, 0, half * 0.5, half - 45]; const twyNodes = [];
    stations.forEach((u, si) => {
      const rp = point(u, 0), hp = point(u, sideSign * (rd.w / 2 + 45)), tp = point(u, sideSign * (rd.w / 2 + 45 + 120));
      const rn = addNodeAt(u, 0, rp, 'runway', { rwy: rw.id }); rw.nodes.push(rn);
      const hs = addNodeAt(u, sideSign * (rd.w / 2 + 45), hp, 'hold', { rwy: rw.id });
      const tn = addNodeAt(u, sideSign * (rd.w / 2 + 165), tp, 'twy', { rwy: rw.id });
      const cname = `${rd.twy}${si + 1}`; link(rn, hs, cname, 'conn'); link(hs, tn, cname, 'conn');
      twyNodes.push(tn); rn.station = si; hs.station = si; tn.station = si; hs.conn = cname;
    });
    for (let i = 0; i < rw.nodes.length - 1; i++) link(rw.nodes[i], rw.nodes[i + 1], rw.id, 'runway');
    rw.twyNodes = twyNodes; rw.twyName = rd.twy; rw.sideSign = sideSign; runways.push(rw);
  });
  const laneV = midfield ? midTermV + termSide * (hub ? 70 : 55) : termSide * laneOff;
  const noseV = midfield ? midTermV + termSide * (hub ? 56 : 42) : termSide * noseOffMag;
  const faceV = midfield ? midTermV + termSide * (hub ? 100 : 75) : termSide * faceOffMag;
  const twyA = runways[0].twyNodes.slice();
  const nG = Math.max(2, spec.gates || (hub ? 12 : regional ? 6 : 3));
  const remoteN = hub ? 4 : regional ? 2 : 0;
  const cargoN = Math.max(0, spec.cargo || 0);
  const spacing = hub ? 72 : regional ? 58 : 48;
  const termLen = Math.max(nG * spacing * 0.55, hub ? 280 : regional ? 160 : 90);
  const remoteSpacing = 55, remoteCenterU = L / 2 + 180, cargoSpacing = 70, cargoStart = -L / 2 - 80, jbCount = hub ? 2 : 1;
  const gates = [];
  const addStandGroup = ({ kind, count, centerU, spacing: sp, laneV: lv, noseV: nv, faceV: fv, jetbridges = 0 }) => {
    const list = []; if (count <= 0) return list;
    const startU = centerU - ((count - 1) * sp) / 2;
    for (let i = 0; i < count; i++) {
      const u = startU + i * sp;
      const nose = addNode(u, nv, 'stand', { gate: true, kind });
      const lane = addNode(u, lv, 'twy', { standLane: true });
      link(nose, lane, kind === 'cargo' ? 'C' : kind === 'remote' ? 'R' : 'G', 'apron');
      let best = null, bd = Infinity;
      for (const t of twyA) { const d = Math.hypot(t.x - lane.x, t.z - lane.z); if (d < bd) { bd = d; best = t; } }
      if (best) link(lane, best, 'A', 'twy');
      const g = { id: `${kind[0].toUpperCase()}${i + 1}`, kind, u, v: nv, x: nose.x, z: nose.z, hdg: wrap360(H + (Math.sign(fv - (midfield ? midTermV : 0)) || termSide) * 90), node: nose.id, jetbridges, face: W(u, fv) };
      gates.push(g); list.push(g);
    }
    return list;
  };
  const piers = [];
  const depth = hub ? 70 : regional ? 45 : 32;
  const vLo = Math.min(faceV, faceV + termSide * depth), vHi = Math.max(faceV, faceV + termSide * depth);
  if (shape === 'linear' || shape === 'field') piers.push({ u0: -termLen / 2, u1: termLen / 2, v0: vLo, v1: vHi, role: 'main' });
  else if (shape === 'T') {
    piers.push({ u0: -termLen / 2, u1: termLen / 2, v0: vLo, v1: vHi, role: 'main' });
    const stemLen = hub ? 160 : regional ? 110 : 70;
    piers.push({ u0: -28, u1: 28, v0: Math.min(faceV - termSide * stemLen, faceV), v1: Math.max(faceV - termSide * stemLen, faceV), role: 'stem' });
  } else if (shape === 'Y') {
    piers.push({ u0: -termLen * 0.22, u1: termLen * 0.22, v0: vLo, v1: vHi, role: 'main' });
    const arm = hub ? 150 : 100;
    for (const side of [-1, 1]) piers.push({ u0: side * 20, u1: side * (20 + arm), v0: Math.min(faceV - termSide * 30, faceV + termSide * 20), v1: Math.max(faceV - termSide * 30, faceV + termSide * 20), role: 'arm' });
  } else if (shape === 'X') {
    piers.push({ u0: -termLen * 0.18, u1: termLen * 0.18, v0: vLo, v1: vHi, role: 'core' });
    const arm = hub ? 170 : 115;
    for (const side of [-1, 1]) {
      piers.push({ u0: side * 18, u1: side * (18 + arm), v0: Math.min(faceV - termSide * 25, faceV + termSide * 25), v1: Math.max(faceV - termSide * 25, faceV + termSide * 25), role: 'arm' });
      piers.push({ u0: side * 18, u1: side * (18 + arm * 0.65), v0: Math.min(faceV + termSide * depth, faceV + termSide * (depth + 40)), v1: Math.max(faceV + termSide * depth, faceV + termSide * (depth + 40)), role: 'landside' });
    }
  } else {
    const nPiers = hub ? 3 : 2, pierW = hub ? 36 : 28, pierGap = hub ? 95 : 70;
    const totalW = nPiers * pierW + (nPiers - 1) * pierGap; let uCursor = -totalW / 2;
    for (let p = 0; p < nPiers; p++) { piers.push({ u0: uCursor, u1: uCursor + pierW, v0: Math.min(faceV - termSide * (hub ? 140 : 90), faceV + termSide * 20), v1: Math.max(faceV - termSide * (hub ? 140 : 90), faceV + termSide * 20), role: 'concourse' }); uCursor += pierW + pierGap; }
    piers.push({ u0: -totalW / 2 - 10, u1: totalW / 2 + 10, v0: vLo, v1: vHi, role: 'main' });
  }
  const terminalGates = addStandGroup({ kind: 'terminal', count: nG, centerU: 0, spacing, laneV, noseV, faceV, jetbridges: jbCount });
  const remoteLaneOff = (midfield ? midTermV : 0) + termSide * (Math.abs(laneV - (midfield ? midTermV : 0)) + (hub ? 220 : 160));
  const remoteNoseOff = remoteLaneOff + termSide * (hub ? 88 : 68);
  const remoteFaceOff = remoteNoseOff + termSide * 24;
  const remoteGates = addStandGroup({ kind: 'remote', count: remoteN, centerU: remoteCenterU, spacing: remoteSpacing, laneV: remoteLaneOff, noseV: remoteNoseOff, faceV: remoteFaceOff });
  const intersectPush = spec.runwayLayout === 'intersecting' ? 220 : 0;
  const cargoLaneOff = (midfield ? midTermV : 0) + termSide * (Math.abs(laneV - (midfield ? midTermV : 0)) + (hub ? 360 : 300) + intersectPush);
  const cargoNoseOff = cargoLaneOff + termSide * (hub ? 88 : 68);
  const cargoFaceOff = cargoNoseOff + termSide * 24;
  const cargoGates = addStandGroup({ kind: 'cargo', count: cargoN, centerU: cargoStart + cargoN * cargoSpacing / 2, spacing: cargoSpacing, laneV: cargoLaneOff, noseV: cargoNoseOff, faceV: cargoFaceOff });
  const apronZones = [{ kind: 'terminal', gates: terminalGates, laneOff: laneV, noseOff: noseV, faceOff: faceV }, { kind: 'remote', gates: remoteGates, laneOff: remoteLaneOff, noseOff: remoteNoseOff, faceOff: remoteFaceOff }, { kind: 'cargo', gates: cargoGates, laneOff: cargoLaneOff, noseOff: cargoNoseOff, faceOff: cargoFaceOff }].filter((z) => z.gates.length);
  twyA.sort((a, b) => a.u - b.u);
  for (let i = 0; i < twyA.length - 1; i++) link(twyA[i], twyA[i + 1], 'A');
  if (runways.length > 1) {
    for (let ri = 1; ri < runways.length; ri++) { const secondaryNodes = runways[ri].twyNodes; for (let i = 0; i < secondaryNodes.length - 1; i++) link(secondaryNodes[i], secondaryNodes[i + 1], runways[ri].twyName); }
    if (spec.runwayLayout === 'intersecting') {
      const aEdges = edges.filter((e) => e.name === 'A' && e.kind === 'twy');
      const bEdges = edges.filter((e) => e.name === 'B' && e.kind === 'twy');
      const cross2 = (ax, az, bx, bz) => ax * bz - az * bx; let junctionHit = null;
      for (const ea of aEdges) { const a0 = nodes[ea.a], a1 = nodes[ea.b]; const rx = a1.x - a0.x, rz = a1.z - a0.z;
        for (const eb of bEdges) { const b0 = nodes[eb.a], b1 = nodes[eb.b]; const sx = b1.x - b0.x, sz = b1.z - b0.z; const denom = cross2(rx, rz, sx, sz); if (Math.abs(denom) < 1e-6) continue;
          const qx = b0.x - a0.x, qz = b0.z - a0.z; const ta = cross2(qx, qz, sx, sz) / denom, tbp = cross2(qx, qz, rx, rz) / denom;
          if (ta < -1e-5 || ta > 1.00001 || tbp < -1e-5 || tbp > 1.00001) continue;
          const x = a0.x + rx * ta, z = a0.z + rz * ta; const distanceToFieldCenter = Math.hypot(x - C.x, z - C.z);
          if (!junctionHit || distanceToFieldCenter < junctionHit.distanceToFieldCenter) junctionHit = { ea, eb, x, z, distanceToFieldCenter };
        }
      }
      if (junctionHit) {
        const dx = junctionHit.x - C.x, dz = junctionHit.z - C.z;
        const junction = addNodeAt(dx * U.x + dz * U.z, dx * V.x + dz * V.z, { x: junctionHit.x, z: junctionHit.z }, 'twy', { taxiwayJunction: true, taxiways: ['A', 'B'] });
        const splitTaxiEdge = (edge, name) => { const index = edges.findIndex((e) => e.name === name && e.kind === 'twy' && ((e.a === edge.a && e.b === edge.b) || (e.a === edge.b && e.b === edge.a))); if (index < 0) return; const [original] = edges.splice(index, 1); link(nodes[original.a], junction, name, 'twy'); link(junction, nodes[original.b], name, 'twy'); };
        splitTaxiEdge(junctionHit.ea, 'A'); splitTaxiEdge(junctionHit.eb, 'B');
      }
    } else {
      const outerHalf = Math.max(...runways.map((rw) => rw.len / 2));
      const endLinks = [-1, 1].map((side) => { const u = side * (outerHalf + 130); return runways.map((rw) => { const across = rw.sideSign * (rw.width / 2 + 165); const p = rw.point(u, across); const dx = p.x - C.x, dz = p.z - C.z; const ext = addNodeAt(dx * U.x + dz * U.z, dx * V.x + dz * V.z, p, 'twy', { rwy: rw.id, parallelConnector: true }); const laneEnd = side < 0 ? rw.twyNodes[0] : rw.twyNodes[rw.twyNodes.length - 1]; link(laneEnd, ext, `${rw.twyName}${side < 0 ? 'W' : 'E'}`, 'twy'); return ext; }); });
      for (let ri = 1; ri < runways.length; ri++) for (let end = 0; end < endLinks.length; end++) { link(endLinks[end][ri - 1], endLinks[end][ri], `X${ri}${end === 0 ? 'W' : 'E'}`, 'conn'); if (runways[ri].overRoad) { edges[edges.length - 1].bridgeTransition = true; edges[edges.length - 1].bridgeRunway = runways[ri].id; } else if (runways[ri - 1].overRoad) { edges[edges.length - 1].bridgeTransition = true; edges[edges.length - 1].bridgeRunway = runways[ri - 1].id; } }
    }
  }
  const remoteMinU = remoteN ? remoteCenterU - remoteN * remoteSpacing / 2 : -Infinity;
  const allV = [...rwyDefs.map((r) => r.v || 0), faceV, noseV, laneV, remoteFaceOff, cargoFaceOff, ...piers.flatMap((p) => [p.v0, p.v1])];
  const bounds = { umin: Math.min(-L / 2 - 350, remoteMinU - 120), umax: Math.max(L / 2 + 350, cargoStart + cargoN * cargoSpacing + 120), vmin: Math.min(...allV) - 320, vmax: Math.max(...allV) + 320 };
  for (const rw of runways) { const RU = headingVec(rw.hdg), RV = headingVec(rw.hdg + 90); for (const along of [-rw.len / 2 - 60, rw.len / 2 + 60]) for (const across of [-rw.width / 2 - 20, rw.width / 2 + 20]) { const x = rw.center.x + RU.x * along + RV.x * across - C.x, z = rw.center.z + RU.z * along + RV.z * across - C.z; const u = x * U.x + z * U.z, v = x * V.x + z * V.z; bounds.umin = Math.min(bounds.umin, u); bounds.umax = Math.max(bounds.umax, u); bounds.vmin = Math.min(bounds.vmin, v); bounds.vmax = Math.max(bounds.vmax, v); } }
  for (const n of nodes) { const dx = n.x - C.x, dz = n.z - C.z; const u = dx * U.x + dz * U.z, v = dx * V.x + dz * V.z; bounds.umin = Math.min(bounds.umin, u - 28); bounds.umax = Math.max(bounds.umax, u + 28); bounds.vmin = Math.min(bounds.vmin, v - 28); bounds.vmax = Math.max(bounds.vmax, v + 28); }
  const tower = W(-termLen / 2 - 70, faceV + termSide * (depth + 40));
  const mainPier = piers.find((p) => p.role === 'main' || p.role === 'core') || piers[0];
  const terminal = { u0: mainPier.u0, u1: mainPier.u1, v0: mainPier.v0, v1: mainPier.v1, height: hub ? 24 : regional ? 14 : 10, style: terminalStyle, shape, piers };
  const remoteBldg = remoteN ? { u0: remoteCenterU - 42, u1: remoteCenterU + 42, v0: Math.min(remoteFaceOff, remoteFaceOff + termSide * 30), v1: Math.max(remoteFaceOff, remoteFaceOff + termSide * 30), height: 9 } : null;
  const cargoBldg = cargoN ? { u0: cargoStart - 45, u1: cargoStart + cargoN * cargoSpacing + 20, v0: Math.min(cargoFaceOff, cargoFaceOff + termSide * 64), v1: Math.max(cargoFaceOff, cargoFaceOff + termSide * 64), height: 18 } : null;
  const adj = nodes.map(() => []); edges.forEach((e, i) => { adj[e.a].push({ to: e.b, e: i }); adj[e.b].push({ to: e.a, e: i }); });
  return { ...spec, H, U, V, C, W, rwW, twyOff: termSide * twyOff, laneOff: laneV, faceOff: faceV, noseOff: noseV, terminalStyle, terminalShape: shape, terminalSide: termSide, midfield, runways, gates, apronZones, nodes, edges, adj, bounds, tower, terminal, remoteBldg, cargoBldg, termLen, remoteLaneOff, remoteNoseOff, remoteFaceOff, cargoLaneOff, cargoNoseOff, cargoFaceOff };
}

export function taxiPath(lay, fromId, toId, { allowRunway = false } = {}) {
  const N = lay.nodes.length; const dist = new Float64Array(N).fill(Infinity); const prev = new Int32Array(N).fill(-1); const prevE = new Int32Array(N).fill(-1); const done = new Uint8Array(N); dist[fromId] = 0;
  for (;;) { let u = -1, best = Infinity; for (let i = 0; i < N; i++) if (!done[i] && dist[i] < best) { best = dist[i]; u = i; } if (u < 0 || u === toId) break; done[u] = 1;
    for (const { to, e } of lay.adj[u]) { const ed = lay.edges[e]; let w = ed.len; if (ed.kind === 'runway' && !allowRunway) w *= 50; if (dist[u] + w < dist[to]) { dist[to] = dist[u] + w; prev[to] = u; prevE[to] = e; } } }
  if (!isFinite(dist[toId])) return null; const path = [], names = []; let c = toId; while (c >= 0) { path.unshift(lay.nodes[c]); if (prevE[c] >= 0) names.unshift(lay.edges[prevE[c]].name); c = prev[c]; } return { path, names, dist: dist[toId] };
}

export function holdNodeForEnd(lay, end) {
  const thr = end.thr; const thrU = (thr.x - lay.C.x) * lay.U.x + (thr.z - lay.C.z) * lay.U.z; let best = null, bd = Infinity;
  for (const h of lay.nodes) { if (h.kind !== 'hold') continue; const d = Math.abs(h.u - thrU); if (d < bd) { bd = d; best = h; } } return best;
}
