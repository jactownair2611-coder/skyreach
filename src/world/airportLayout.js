// Pure-data airport layout generator: runways, taxiways, taxi graph, gates, buildings.
// No Three.js dependency so the geography/height function can use the bounds.
import { headingVec, wrap360 } from '../core/math.js';

export function rwyNumber(hdg) {
  let n = Math.round(wrap360(hdg) / 10);
  if (n === 0) n = 36;
  return String(n).padStart(2, '0');
}

// Builds the full layout for an airport spec.
// spec: { id, name, x, z, hdg, len, size: 'hub'|'regional'|'small', gates, cargo }
export function buildLayout(spec) {
  const H = spec.hdg;
  const U = headingVec(H);           // along runway
  const V = headingVec(H + 90);      // to the right (terminal side)
  const C = { x: spec.x, z: spec.z };
  const W = (u, v) => ({ x: C.x + U.x * u + V.x * v, z: C.z + U.z * u + V.z * v });

  const hub = spec.size === 'hub';
  const regional = spec.size === 'regional';
  const terminalStyle = spec.terminalStyle || (spec.island ? 'island' : spec.solaria ? 'tropical' : hub ? 'hub' : (spec.cargo || 0) >= 4 ? 'cargo' : regional ? 'regional' : 'field');
  const L = spec.len;
  const rwW = hub ? 60 : regional ? 45 : 30;
  const twyOff = hub ? 190 : regional ? 160 : 120;
  const laneOff = twyOff + (hub ? 75 : 60);
  const faceOff = laneOff + (hub ? 108 : regional ? 82 : 60);
  const noseOff = faceOff - (hub ? 14 : 12);

  const nodes = [];
  const edges = [];
  const addNode = (u, v, kind, extra = {}) => {
    const p = W(u, v);
    const n = { id: nodes.length, u, v, x: p.x, z: p.z, kind, ...extra };
    nodes.push(n);
    return n;
  };
  const link = (a, b, name, kind = 'twy') => {
    edges.push({ a: a.id, b: b.id, name, kind, len: Math.hypot(a.x - b.x, a.z - b.z) });
  };

  const runways = [];
  const rwyDefs = [{ v: 0, len: L, w: rwW, twy: 'A', twyV: twyOff }];
  if (hub) rwyDefs.push({ v: -1350, len: Math.round(L * 0.88), w: rwW - 10, twy: 'B', twyV: -1350 + twyOff });

  rwyDefs.forEach((rd, ri) => {
    let sufA = '', sufB = '';
    if (rwyDefs.length > 1) {
      // facing H, larger v is on the right
      sufA = ri === 0 ? 'R' : 'L';
      sufB = ri === 0 ? 'L' : 'R';
    }
    const nA = rwyNumber(H) + sufA, nB = rwyNumber(H + 180) + sufB;
    const half = rd.len / 2;
    const rw = {
      id: `${nA}/${nB}`, v: rd.v, len: rd.len, width: rd.w, hdg: H,
      center: W(0, rd.v),
      ends: [
        { name: nA, hdg: wrap360(H), thr: W(-half, rd.v), far: W(half, rd.v), u: -half },
        { name: nB, hdg: wrap360(H + 180), thr: W(half, rd.v), far: W(-half, rd.v), u: half },
      ],
      nodes: [],
    };
    // connector stations
    const stations = [-half + 45, -half * 0.5, 0, half * 0.5, half - 45];
    const sideSign = Math.sign(rd.twyV - rd.v); // direction from runway to its taxiway
    const twyNodes = [];
    stations.forEach((u, si) => {
      const rn = addNode(u, rd.v, 'runway', { rwy: rw.id });
      rw.nodes.push(rn);
      const hs = addNode(u, rd.v + sideSign * (rd.w / 2 + 45), 'hold', { rwy: rw.id });
      const tn = addNode(u, rd.twyV, 'twy');
      const cname = `${rd.twy}${si + 1}`;
      link(rn, hs, cname, 'conn');
      link(hs, tn, cname, 'conn');
      twyNodes.push(tn);
      rn.station = si; hs.station = si; tn.station = si; hs.conn = cname;
    });
    for (let i = 0; i < rw.nodes.length - 1; i++) link(rw.nodes[i], rw.nodes[i + 1], rw.id, 'runway');
    rw.twyNodes = twyNodes;
    rw.twyName = rd.twy;
    runways.push(rw);
  });

  // taxiway A nodes list for main runway (we will insert apron connectors)
  const twyA = runways[0].twyNodes.slice();

  // Terminal + gates
  const nG = spec.gates;
  const spacing = hub ? 80 : regional ? 58 : 48;
  const termLen = nG * spacing + 40;
  const gates = [];
  const laneNodes = [];
  const apronU = [];
  for (let i = 0; i < nG; i++) {
    const u = -termLen / 2 + 20 + spacing * (i + 0.5);
    apronU.push(u);
  }
  // cargo stands
  const cargoN = spec.cargo || 0;
  const cargoStart = termLen / 2 + 140;
  const cargoSpacing = 85;
  for (let i = 0; i < cargoN; i++) apronU.push(cargoStart + cargoSpacing * (i + 0.5));

  const jbCount = hub ? nG - 2 : regional ? Math.ceil(nG / 2) : 0;
  apronU.forEach((u, i) => {
    const isCargo = i >= nG;
    const ln = addNode(u, laneOff, 'lane');
    laneNodes.push(ln);
    const nose = W(u, noseOff);
    const st = addNode(u, noseOff - 8, 'stand');
    // Stand limits include wingtip clearance. Hubs reserve every fourth stand for super-heavy aircraft.
    const maxSpan = isCargo
      ? (hub ? 82 : regional ? 54 : 38)
      : hub ? (i % 4 === 0 ? 88 : i % 2 === 0 ? 76 : 48)
        : regional ? 44 : 36;
    const gateClass = isCargo ? 'cargo' : maxSpan >= 88 ? 'super' : maxSpan >= 70 ? 'wide' : 'standard';
    // pushback point: lane node itself
    const g = {
      id: isCargo ? `C${i - nG + 1}` : `${hub ? 'G' : 'G'}${i + 1}`,
      idx: i, u, nose, hdg: wrap360(H + 90),
      laneNode: ln.id, standNode: st.id,
      jetbridge: !isCargo && i < jbCount,
      cargo: isCargo,
      heavy: hub || isCargo,
      gateClass, maxSpan,
      occupied: null,
      faceOff, noseOff,
    };
    st.gate = g.id;
    link(ln, st, g.id, 'stand');
    gates.push(g);
  });
  laneNodes.sort((a, b) => a.u - b.u);
  for (let i = 0; i < laneNodes.length - 1; i++) link(laneNodes[i], laneNodes[i + 1], 'P', 'lane');

  // apron connectors from lane to taxiway A: at both lane ends + middle
  const lu = laneNodes.map((n) => n.u);
  const umin = Math.min(...lu), umax = Math.max(...lu);
  const conU = [umin, (umin + umax) / 2, umax];
  conU.forEach((u, ci) => {
    const t = addNode(u, twyOff, 'twy');
    twyA.push(t);
    // nearest lane node
    let best = laneNodes[0];
    for (const n of laneNodes) if (Math.abs(n.u - u) < Math.abs(best.u - u)) best = n;
    link(t, best, `K${ci + 1}`, 'conn');
  });
  twyA.sort((a, b) => a.u - b.u);
  for (let i = 0; i < twyA.length - 1; i++) {
    if (Math.abs(twyA[i].u - twyA[i + 1].u) < 1) { link(twyA[i], twyA[i + 1], 'A'); continue; }
    link(twyA[i], twyA[i + 1], 'A');
  }
  if (runways[1]) {
    const tb = runways[1].twyNodes;
    for (let i = 0; i < tb.length - 1; i++) link(tb[i], tb[i + 1], 'B');
    // crossings: from runway 1 end-runway-nodes to taxiway B nodes (C crossing taxiways)
    [0, 4].forEach((si) => {
      const rn = runways[0].nodes[si];
      const holdCross = addNode(rn.u, -(runways[0].width / 2 + 45), 'hold', { rwy: runways[0].id });
      holdCross.conn = `C${si + 1}`;
      link(rn, holdCross, `C${si + 1}`, 'conn');
      // nearest B node
      let best = tb[0];
      for (const n of tb) if (Math.abs(n.u - rn.u) < Math.abs(best.u - rn.u)) best = n;
      link(holdCross, best, `C${si + 1}`, 'conn');
    });
  }

  const bounds = {
    umin: -L / 2 - 350, umax: Math.max(L / 2 + 350, cargoStart + cargoN * cargoSpacing + 120),
    vmin: Math.min(...rwyDefs.map((r) => r.v)) - 300,
    vmax: faceOff + 260,
  };

  const tower = W(-termLen / 2 - 70, faceOff + 90);
  const terminal = {
    u0: -termLen / 2, u1: termLen / 2, v0: faceOff, v1: faceOff + (hub ? 70 : 45),
    height: hub ? 24 : regional ? 14 : 10, style: terminalStyle,
  };
  const cargoBldg = cargoN ? { u0: cargoStart, u1: cargoStart + cargoN * cargoSpacing, v0: faceOff + 5, v1: faceOff + 60, height: 18 } : null;

  // adjacency
  const adj = nodes.map(() => []);
  edges.forEach((e, i) => { adj[e.a].push({ to: e.b, e: i }); adj[e.b].push({ to: e.a, e: i }); });

  return {
    ...spec, H, U, V, C, W, rwW, twyOff, laneOff, faceOff, noseOff, terminalStyle,
    runways, gates, nodes, edges, adj, bounds, tower, terminal, cargoBldg, termLen,
  };
}

// Dijkstra over taxi graph. avoidRunway: don't traverse runway edges (only cross)
export function taxiPath(lay, fromId, toId, { allowRunway = false } = {}) {
  const N = lay.nodes.length;
  const dist = new Float64Array(N).fill(Infinity);
  const prev = new Int32Array(N).fill(-1);
  const prevE = new Int32Array(N).fill(-1);
  const done = new Uint8Array(N);
  dist[fromId] = 0;
  for (;;) {
    let u = -1, best = Infinity;
    for (let i = 0; i < N; i++) if (!done[i] && dist[i] < best) { best = dist[i]; u = i; }
    if (u < 0 || u === toId) break;
    done[u] = 1;
    for (const { to, e } of lay.adj[u]) {
      const ed = lay.edges[e];
      let w = ed.len;
      if (ed.kind === 'runway' && !allowRunway) w *= 50; // strongly discourage taxiing along runways
      if (dist[u] + w < dist[to]) { dist[to] = dist[u] + w; prev[to] = u; prevE[to] = e; }
    }
  }
  if (!isFinite(dist[toId])) return null;
  const path = [];
  const names = [];
  let c = toId;
  while (c >= 0) {
    path.unshift(lay.nodes[c]);
    if (prevE[c] >= 0) names.unshift(lay.edges[prevE[c]].name);
    c = prev[c];
  }
  // compress taxiway names
  const route = [];
  for (const n of names) if (route[route.length - 1] !== n) route.push(n);
  return { path, route };
}

// Choose the hold-short node for a runway end (closest to threshold)
export function holdNodeForEnd(lay, rw, endIdx) {
  const holds = lay.nodes.filter((n) => n.kind === 'hold' && n.rwy === rw.id);
  // prefer holds on terminal side (graph reachable) closest to threshold u
  const thrU = rw.ends[endIdx].u;
  let best = null, bd = Infinity;
  for (const h of holds) {
    // ignore crossing holds on the far side for main runway
    if (rw === lay.runways[0] && h.v < 0) continue;
    const d = Math.abs(h.u - thrU);
    if (d < bd) { bd = d; best = h; }
  }
  return best;
}
