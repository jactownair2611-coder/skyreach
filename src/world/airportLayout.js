// Pure-data airport layout generator: runways, taxiways, taxi graph, gates, buildings.
// No Three.js dependency so the geography/height function can use the bounds.
import { DEG, headingVec, wrap360 } from '../core/math.js';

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
  // Code-F / A380-capable fields need hub-scale pavement and apron clearances
  // without inheriting a hub terminal or hub traffic volume.
  const largeAircraft = hub || !!spec.superHeavyCapable;
  const terminalStyle = spec.terminalStyle || (spec.island ? 'island' : spec.solaria ? 'tropical' : hub ? 'hub' : (spec.cargo || 0) >= 4 ? 'cargo' : regional ? 'regional' : 'field');
  const terminalLayout = spec.terminalLayout || (spec.island ? 'caribbean' : hub ? 'hub' : regional ? 'regional' : 'field');
  const terminalHash = String(spec.id || spec.name || 'airport').split('').reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  const majorTerminalShapes = { SPMI: 'ring', SHBY: 'satellite', SNGT: 'multi-block', SOLM: 'multi-block' };
  const terminalShape = spec.terminalShape || majorTerminalShapes[spec.id] || (
    terminalStyle === 'island' || terminalStyle === 'tropical'
      ? ['island', 'pier', 'arc'][terminalHash % 3]
      : terminalStyle === 'cargo'
        ? 'industrial'
        : hub
          ? ['pier', 'satellite', 'arc', 'cross'][(terminalHash >>> 8) % 4]
          : regional
            ? ['linear', 'cross', 'pier', 'arc'][terminalHash % 4]
            : ['compact', 'field'][terminalHash % 2]
  );
  const L = spec.len;
  const rwW = spec.runwayWidth || (largeAircraft ? 60 : regional ? 45 : 30);
  // Keep every runway's connector endpoints on the same taxiway spine.
  // Previously this varied by airport size while runway connectors used
  // runwayWidth / 2 + 165, creating long diagonal links and zig-zag taxi lanes.
  const twyOff = rwW / 2 + 165;
  // The terminal-between-runways hubs use a compact apron section: keep the
  // concourse service lane close to the runway-side taxiway without placing
  // it beneath parked aircraft. Other airports retain their existing spacing.
  const betweenRunways = spec.runwayLayout === 'terminal-between-parallel';
  const laneOff = twyOff + (betweenRunways ? 75 : largeAircraft ? 115 : regional ? 75 : 65);
  const faceOff = laneOff + (betweenRunways ? 95 : largeAircraft ? 145 : regional ? 115 : 95);
  const noseOff = faceOff - (hub ? 14 : 12);

  const nodes = [];
  const edges = [];
  const addNodeAt = (u, v, p, kind, extra = {}) => {
    const n = { id: nodes.length, u, v, x: p.x, z: p.z, kind, ...extra };
    nodes.push(n);
    return n;
  };
  const addNode = (u, v, kind, extra = {}) => addNodeAt(u, v, W(u, v), kind, extra);
  const link = (a, b, name, kind = 'twy', width = 0) => {
    const edge = { a: a.id, b: b.id, name, kind, len: Math.hypot(a.x - b.x, a.z - b.z) };
    if (Number.isFinite(width) && width > 0) edge.width = width;
    edges.push(edge);
  };

  const runways = [];
  // Runway definitions are expressed in the airport's main-runway frame.
  // Additional runways can be parallel or intersecting without changing the
  // terminal/apron coordinate system.
  const rwyDefs = [{ v: 0, u: 0, hdg: H, len: L, w: rwW, twy: 'A', twyV: twyOff }];
  if (spec.runwayLayout === 'terminal-between-parallel') {
    const separation = Math.max(760, Number(spec.parallelSeparation) || 820);
    rwyDefs[0] = { u: 0, v: separation, hdg: H, len: L, w: rwW, twy: 'A' };
    rwyDefs.push({ u: 0, v: -separation, hdg: H,
      len: Number(spec.parallelLengths?.[0]) || Math.round(L * 0.92),
      w: Math.max(30, rwW - 6), twy: 'B' });
  } else if (spec.runwayLayout === 'midway') {
    // Midway-style field: two close parallel pairs crossing at right angles.
    // The explicit suffixes preserve the L/R designators on both runway axes.
    const lengths = spec.runwayLengths || [1964, 1680, 1988, 1176];
    const widths = spec.runwayWidths || [46, 46, 46, 18];
    rwyDefs[0] = { u: 0, v: 0, hdg: H, len: lengths[0], w: widths[0], twy: 'A', suffixA: 'R', suffixB: 'L' };
    rwyDefs.push(
      { u: 0, v: 220, hdg: H, len: lengths[1], w: widths[1], twy: 'B', suffixA: 'L', suffixB: 'R' },
      { u: 0, v: 0, hdg: wrap360(H + 90), len: lengths[2], w: widths[2], twy: 'C', suffixA: 'L', suffixB: 'R' },
      { u: -220, v: 0, hdg: wrap360(H + 90), len: lengths[3], w: widths[3], twy: 'D', suffixA: 'R', suffixB: 'L' },
    );
  } else if (spec.runwayLayout === 'intersecting' || spec.runwayLayout === 'four-intersecting') {
    const extra = spec.runwayLayout === 'four-intersecting'
      ? (spec.intersectingRunways || [{ angle: 45 }, { angle: 90 }, { angle: 135 }])
      : [{ angle: spec.crossAngle ?? 70, u: spec.crossOffsetU ?? 0, v: spec.crossOffsetV ?? 0 }];
    extra.forEach((cross, index) => rwyDefs.push({
      u: cross.u ?? 0, v: cross.v ?? 0, hdg: wrap360(H + (cross.angle ?? 70)),
      len: Number(spec.runwayLengths?.[index + 1]) || (spec.runwayLayout === 'four-intersecting' ? L : Math.round(L * 0.72)),
      w: Math.max(24, rwW - 8 - index * 2),
      twy: String.fromCharCode(66 + index), twyV: twyOff + 230 + index * 150,
    }));
  } else if (hub || spec.runwayLayout === 'parallel' || spec.runwayLayout === 'triple-parallel') {
    const offsets = Array.isArray(spec.parallelOffsets) && spec.parallelOffsets.length
      ? spec.parallelOffsets
      : spec.runwayLayout === 'triple-parallel'
        ? [spec.parallelOffset ?? -1450, -2900]
        : [spec.parallelOffset ?? -1350];
    offsets.slice(0, 2).forEach((offset, index) => {
      const runwayIndex = index + 1;
      rwyDefs.push({
        u: 0, v: offset, hdg: H,
        len: Math.round((Array.isArray(spec.parallelLengths) && spec.parallelLengths[runwayIndex - 1]) || L * (0.84 + (((String(spec.id || '').split('').reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) + runwayIndex * 17) % 11) * 0.012))),
        w: Math.max(24, rwW - runwayIndex * 6),
        twy: String.fromCharCode(65 + runwayIndex),
        twyV: offset + twyOff,
      });
    });
  }

  const parallelSet = rwyDefs.length > 1 &&
    rwyDefs.every((rd) => Math.abs(wrap360((rd.hdg ?? H) - H)) < 2);
  const parallelOrder = parallelSet
    ? rwyDefs.map((rd, index) => ({ index, v: rd.v || 0 })).sort((a, b) => a.v - b.v)
    : [];
  const parallelLabels = rwyDefs.length === 2 ? ['L', 'R'] : rwyDefs.length === 3 ? ['L', 'C', 'R'] : [];
  const parallelSuffix = new Map();
  if (parallelLabels.length) parallelOrder.forEach((entry, rank) => parallelSuffix.set(entry.index, parallelLabels[rank]));

  rwyDefs.forEach((rd, ri) => {
    const RH = rd.hdg ?? H;
    const RU = headingVec(RH), RV = headingVec(RH + 90);
    const center = W(rd.u || 0, rd.v || 0);
    const point = (u, v) => ({ x: center.x + RU.x * u + RV.x * v, z: center.z + RU.z * u + RV.z * v });
    let sufA = rd.suffixA || '', sufB = rd.suffixB || '';
    if (!rd.suffixA && parallelSet && parallelLabels.length) {
      sufA = parallelSuffix.get(ri) || '';
      sufB = sufA === 'L' ? 'R' : sufA === 'R' ? 'L' : sufA;
    }
    const nA = rwyNumber(RH) + sufA, nB = rwyNumber(RH + 180) + sufB;
    const half = rd.len / 2;
    const rw = {
      id: `${nA}/${nB}`, v: rd.v || 0, u: rd.u || 0, len: rd.len, width: rd.w, hdg: RH,
      center, point,
      overRoad: !!spec.roadBridge && ri === 1,
      bridgeCrossU: spec.roadBridgeCrossU ?? 200,
      bridgeRise: spec.roadBridgeRise ?? 10.5,
      bridgeDeckHalfLength: spec.roadBridgeDeckHalfLength ?? 85,
      bridgeRampHalfLength: spec.roadBridgeRampHalfLength ?? 2100,
      bridgeFullWidth: spec.roadBridgeFullWidth ?? 205,
      bridgeFadeWidth: spec.roadBridgeFadeWidth ?? 360,
      ends: [
        { name: nA, hdg: wrap360(RH), thr: point(-half, 0), far: point(half, 0), u: -half },
        { name: nB, hdg: wrap360(RH + 180), thr: point(half, 0), far: point(-half, 0), u: half },
      ],
      nodes: [],
    };
    const stations = [-half + 45, -half * 0.66, -half * 0.33, 0, half * 0.33, half * 0.66, half - 45];
    // On a terminal-between-runways field, each runway's taxiway and exits
    // face inward toward the shared terminal/apron rather than both pointing
    // to the same outside edge of the airfield.
    const sideSign = spec.runwayLayout === 'terminal-between-parallel'
      ? (rd.v > 0 ? -1 : 1) : 1;
    const twyNodes = [];
    const conventionalExitStations = [];
    stations.forEach((u, si) => {
      // The inward taxi lane at terminal-between-runways hubs must sit
      // closer to its runway than the concourse rear edge. The former 165 m
      // offset placed the lane almost against the long finger piers.
      const runwayTaxiOffset = rd.w / 2 + (betweenRunways ? 70 : 165);
      const rp = point(u, 0), hp = point(u, sideSign * (rd.w / 2 + 45));
      const tp = point(u, sideSign * runwayTaxiOffset);
      const rn = addNodeAt(u, 0, rp, 'runway', { rwy: rw.id });
      rw.nodes.push(rn);
      const hs = addNodeAt(u, sideSign * (rd.w / 2 + 45), hp, 'hold', { rwy: rw.id });
      const tn = addNodeAt(u, sideSign * runwayTaxiOffset, tp, 'twy', { rwy: rw.id });
      const cname = `${rd.twy}${si + 1}`;
      link(rn, hs, cname, 'conn'); link(hs, tn, cname, 'conn');
      conventionalExitStations.push({ runwayNode: rn, exitNode: hs, taxiNode: tn });
      twyNodes.push(tn);
      rn.station = si; hs.station = si; tn.station = si; hs.conn = cname;
    });
    for (let i = 0; i < rw.nodes.length - 1; i++) link(rw.nodes[i], rw.nodes[i + 1], rw.id, 'runway');
    rw.twyNodes = twyNodes; rw.twyName = rd.twy;
    // High-speed exits are opt-in per airport. This permits designated regional
    // fields such as Sarlo to retain their older paired-runway rapid exits while
    // keeping smaller and intersecting-runway airports conventional.
    rw.exitNodes = [];
    rw.rapidExitNodes = [];
    // Every runway keeps conventional perpendicular turnoffs, using the existing
    // runway-to-hold-to-taxi connectors. These are the only exits at small and
    // intersecting-runway airports.
    for (const station of conventionalExitStations.slice(1, -1)) {
      for (const direction of [-1, 1]) {
        rw.exitNodes.push({ ...station, direction, rapid: false });
      }
    }
    const rapidExitEligible = spec.quickExits === true
      && !['intersecting', 'four-intersecting', 'midway'].includes(spec.runwayLayout);
    if (rapidExitEligible) {
      // Pave the same sampled curve the AI will follow. A short two-point
      // diagonal plus a tight runtime fillet let wide aircraft cut over grass.
      const curveRadius = (a, b, c) => {
        const ab = Math.hypot(b.u - a.u, b.v - a.v);
        const bc = Math.hypot(c.u - b.u, c.v - b.v);
        const ca = Math.hypot(a.u - c.u, a.v - c.v);
        const twiceArea = Math.abs(
          (b.u - a.u) * (c.v - a.v) - (b.v - a.v) * (c.u - a.u)
        );
        return twiceArea > 1e-4 ? (ab * bc * ca) / (2 * twiceArea) : Infinity;
      };
      const cubicPoint = (p0, p1, p2, p3, t) => {
        const q = 1 - t;
        return {
          u: q*q*q*p0.u + 3*q*q*t*p1.u + 3*q*t*t*p2.u + t*t*t*p3.u,
          v: q*q*q*p0.v + 3*q*q*t*p1.v + 3*q*t*t*p2.v + t*t*t*p3.v,
        };
      };
      for (const rn of rw.nodes.slice(1, -1)) {
        for (const direction of [-1, 1]) {
          const lateral = sideSign * (rd.w / 2 + 48);
          const exitU = rn.u + direction * 145;
          const taxiU = rn.u + direction * 265;
          const taxiV = sideSign * (rd.w / 2 + 165);
          const start = { u: rn.u, v: 0 };
          const exit = { u: exitU, v: lateral };
          const taxi = { u: taxiU, v: taxiV };
          const joinLength = Math.hypot(taxi.u - exit.u, taxi.v - exit.v) || 1;
          const joinDir = {
            u: (taxi.u - exit.u) / joinLength,
            v: (taxi.v - exit.v) / joinLength,
          };
          const firstLength = Math.hypot(exit.u - start.u, exit.v - start.v);
          const handleA = Math.max(52, Math.min(92, firstLength * 0.52));
          const handleB = Math.max(42, Math.min(82, firstLength * 0.43));
          const p1 = { u: start.u + direction * handleA, v: 0 };
          const p2 = { u: exit.u - joinDir.u * handleB, v: exit.v - joinDir.v * handleB };
          const curveSteps = Math.max(12, Math.ceil(firstLength / 12));
          const curveSamples = [];
          for (let sample = 0; sample <= curveSteps; sample++) {
            curveSamples.push(cubicPoint(start, p1, p2, exit, sample / curveSteps));
          }

          const pathNodes = [{ ...rn, noFillet: true }];
          let previous = rn;
          const makeCurveNode = (uv, radius, kind = 'exit') => {
            const node = addNodeAt(uv.u, uv.v, point(uv.u, uv.v), kind, {
              rwy: rw.id, rapidExit: true, station: rn.station, direction,
              noFillet: true,
              ...(Number.isFinite(radius) && radius > 1 ? { r: radius } : {}),
            });
            return node;
          };
          for (let sample = 1; sample < curveSteps; sample++) {
            const node = makeCurveNode(
              curveSamples[sample],
              curveRadius(curveSamples[sample - 1], curveSamples[sample], curveSamples[sample + 1])
            );
            link(previous, node, rd.twy + 'X' + rn.station, 'exit', 28);
            pathNodes.push(node);
            previous = node;
          }
          const exitRadius = curveRadius(
            curveSamples[curveSteps - 2], curveSamples[curveSteps - 1],
            { u: exit.u + joinDir.u * 12, v: exit.v + joinDir.v * 12 }
          );
          const exitNode = makeCurveNode(exit, exitRadius);
          link(previous, exitNode, rd.twy + 'X' + rn.station, 'exit', 28);
          pathNodes.push(exitNode);
          previous = exitNode;

          // Continue the same tangent out to the parallel taxiway. Sampling
          // keeps both the visible pavement and the AI centerline coincident.
          const taxiSteps = Math.max(8, Math.ceil(joinLength / 15));
          for (let sample = 1; sample < taxiSteps; sample++) {
            const t = sample / taxiSteps;
            const uv = {
              u: exit.u + (taxi.u - exit.u) * t,
              v: exit.v + (taxi.v - exit.v) * t,
            };
            const node = makeCurveNode(uv, Infinity);
            link(previous, node, rd.twy + 'X' + rn.station, 'conn', 28);
            pathNodes.push(node);
            previous = node;
          }
          const taxiNode = addNodeAt(taxiU, taxiV, point(taxiU, taxiV), 'twy', {
            rwy: rw.id, rapidExit: true, station: rn.station,
            noFillet: true,
          });
          link(previous, taxiNode, rd.twy + 'X' + rn.station, 'conn', 28);
          pathNodes.push(taxiNode);
          twyNodes.push(taxiNode);
          const rapidExit = {
            runwayNode: rn, exitNode, taxiNode, direction, rapid: true,
            pathNodes,
          };
          rw.exitNodes.push(rapidExit);
          rw.rapidExitNodes.push(rapidExit);
        }
      }
    }
    runways.push(rw);
  });

  // taxiway A nodes list for main runway (we will insert apron connectors)
  const twyA = spec.runwayLayout === 'terminal-between-parallel'
    ? [] : runways[0].twyNodes.slice();

  // Terminal + gates
  const nG = spec.gates;
  // Hub stands are wide-body capable: 100 m pitch leaves clearance even
  // between the largest neighbouring wingspans. Regional and small fields
  // retain aircraft-appropriate stand spacing.
  const spacing = spec.standSpacing || (hub ? 100 : regional ? 58 : 48);
  const terminalCenterU = Number.isFinite(spec.terminalOffsetU) ? spec.terminalOffsetU : 0;
  // Larger airports receive multiple parallel concourse rows rather than one
  // continuous line of stands. Each row has its own apron taxilane and gate set.
  const terminalConcourseCount = nG > 0
    ? terminalLayout === 'midway' ? Math.min(3, Math.max(1, nG))
      : terminalLayout === 'miami' ? Math.min(3, Math.max(1, nG))
        : terminalLayout === 'narita' ? Math.min(2, Math.max(1, nG))
          : terminalLayout === 'mega-hub' ? Math.min(4, Math.max(3, Math.ceil(nG / 4)))
            : terminalLayout === 'caribbean' ? (nG >= 7 ? 2 : 1)
              : terminalLayout === 'linear' ? 1
                : nG >= 3 ? Math.min(4, Math.max(2, Math.ceil(nG / 4))) : 1
    : 0;
  const terminalConcourseSizes = Array.from({ length: terminalConcourseCount }, (_, i) =>
    Math.floor(nG / terminalConcourseCount) + (i < nG % terminalConcourseCount ? 1 : 0)
  );
  const maxConcourseGateCount = terminalConcourseSizes.length ? Math.max(...terminalConcourseSizes) : 0;
  const terminalPierWidth = terminalLayout === 'midway' ? 42
    : terminalLayout === 'miami' ? 54
      : terminalLayout === 'narita' ? 50
        : terminalLayout === 'mega-hub' ? 58
          : terminalLayout === 'caribbean' ? 28
            : hub ? 48 : regional ? 38 : 30;
  const terminalConcourseDepthBase = terminalShape === 'cube' ? 190
    : terminalShape === 'midway' ? 148
      : terminalShape === 'pier' ? 152
        : terminalShape === 'cross' ? 132
          : terminalShape === 'satellite' ? 124 : 112;
  const maxGatesPerSide = terminalConcourseSizes.length
    ? Math.ceil(Math.max(...terminalConcourseSizes) / 2) : 0;
  const terminalConcourseDepth = Math.max(
    terminalConcourseDepthBase,
    90 + Math.max(0, maxGatesPerSide - 1) * spacing
  );
  // Keep the next row beyond the previous pier, its service lane and the
  // tail envelope of the largest aircraft expected at this airport.
  const concourseLaneFaceGap = hub ? 130 : regional ? 105 : 85;
  const concourseRowVariation = hub
    ? (terminalShape === 'arc' ? 82 : terminalShape === 'satellite' ? 72
      : terminalShape === 'pier' ? 62 : terminalShape === 'cross' ? 54 : 0)
    : 0;
  const terminalRowSpacing = Number(spec.concourseRowSpacing)
    || (terminalConcourseDepth + concourseLaneFaceGap + concourseRowVariation + 40);
  // Each concourse is a narrow finger pier. Gate stands run along BOTH
  // long sides; pier length is along V and the piers are spaced across U.
  const termLen = terminalPierWidth;
  const concoursePitch = terminalPierWidth + (terminalLayout === 'mega-hub' ? 520
    : terminalLayout === 'miami' ? 470
      : terminalLayout === 'narita' ? 500
        : terminalLayout === 'midway' ? 390
          : terminalLayout === 'caribbean' ? 270 : hub ? 440 : 360);
  const terminalTotalWidth = terminalConcourseCount
    ? terminalConcourseCount * terminalPierWidth + (terminalConcourseCount - 1) * (concoursePitch - terminalPierWidth)
    : terminalPierWidth;
  const terminalLeftU = terminalCenterU - terminalTotalWidth / 2;
  const gates = [];
  const cargoN = spec.cargo || 0;
  const cargoStart = terminalCenterU + terminalTotalWidth / 2 + 140;
  const cargoSpacing = 108;
  const remoteN = spec.remote ?? (hub ? 3 : regional ? 2 : 0);
  const remoteSpacing = largeAircraft ? 100 : 68;
  const remoteCenterU = terminalCenterU - terminalTotalWidth / 2 - 300 - (remoteN - 1) * remoteSpacing / 2;
  // Remote parking sits on its own outer apron, away from the terminal frontage.
  const remoteLaneOff = laneOff + (largeAircraft ? 155 : 125);
  const remoteNoseOff = remoteLaneOff + (largeAircraft ? 165 : regional ? 125 : 105);
  const remoteFaceOff = remoteNoseOff + 22;
  const jbCount = hub ? Math.max(0, nG - 2) : regional ? Math.ceil(nG / 2) : 0;
  const noBridgeCount = Math.max(0, nG - jbCount);
  const noBridgeGateIndices = new Set(Array.from({ length: noBridgeCount }, (_, i) =>
    Math.min(nG - 1, Math.round(((i + 1) * nG) / (noBridgeCount + 1)) - 1)
  ));
  const hubGateFace = () => faceOff;

  // Each concourse owns a separate apron taxilane. Its two end connectors
  // leave the stand envelope before joining taxiway A, avoiding cross-apron
  // shortcuts through parked aircraft and neighbouring concourses.
  const addStandGroup = ({
    kind, count, centerU, spacing: standSpacing, laneV, noseV, faceV,
    concourseIndex = -1, gateIndexStart = 0,
  }) => {
    if (!count) return [];
    const groupGates = [];
    const laneNodes = [];
    for (let i = 0; i < count; i++) {
      const globalIndex = gateIndexStart + i;
      const u = centerU - (count - 1) * standSpacing / 2 + i * standSpacing;
      const gateFaceOff = kind === 'terminal'
        ? faceV + (hub ? hubGateFace(concourseIndex, u) - faceOff : 0)
        : faceV;
      const gateLaneV = laneV;
      const ln = addNode(u, gateLaneV, 'lane', { apron: kind, concourseIndex });
      laneNodes.push(ln);
      const dedicatedSuperStand = kind === 'terminal' && spec.superHeavyCapable
        && globalIndex === (spec.superGateIndex ?? 0);
      const airportSpanCap = Number.isFinite(spec.maxAircraftSpan)
        && kind === 'terminal' && globalIndex === (spec.maxAircraftGateIndex ?? 0)
        ? spec.maxAircraftSpan + 4 : null;
      const maxSpan = dedicatedSuperStand ? 88 : airportSpanCap ?? (kind === 'cargo'
        ? (hub ? 82 : regional ? 54 : 38)
        : kind === 'remote'
          ? (hub ? 76 : regional ? 44 : 36)
          : hub ? (globalIndex % 4 === 0 ? 88 : globalIndex % 2 === 0 ? 76 : 48)
            : regional ? 44 : 36);
      const gateClass = kind === 'cargo' ? 'cargo' : maxSpan >= 88 ? 'super' : maxSpan >= 70 ? 'wide' : 'standard';
      const jetbridge = kind === 'terminal' && (
        dedicatedSuperStand
        || (hub ? !noBridgeGateIndices.has(globalIndex) : regional && globalIndex % 2 === 0)
      );
      const superHeavy = kind === 'terminal' && gateClass === 'super' && jetbridge
        && (hub || dedicatedSuperStand);
      const id = kind === 'cargo' ? `C${i + 1}` : kind === 'remote' ? `R${i + 1}` : `G${globalIndex + 1}`;
      const terminalSection = kind === 'terminal' ? concourseIndex : -1;
      const gateNoseOff = kind === 'terminal' ? gateFaceOff - 14 : noseV;
      const nose = W(u, gateNoseOff);
      const st = addNode(u, gateNoseOff - 8, 'stand', { apron: kind, concourseIndex });
      const gate = {
        id, idx: gates.length, u, nose, hdg: wrap360(H + 90),
        laneNode: ln.id, standNode: st.id,
        jetbridge, superHeavy,
        cargo: kind === 'cargo', remote: kind === 'remote',
        heavy: hub || kind === 'cargo',
        apron: kind, gateClass, maxSpan,
        maxAircraftSpan: spec.maxAircraftSpan ?? null,
        maxAircraftLength: spec.maxAircraftLength ?? null,
        laneOff: gateLaneV, noseOff: gateNoseOff, faceOff: gateFaceOff,
        terminalSection, concourseIndex,
        concourseName: kind === 'terminal' ? String.fromCharCode(65 + concourseIndex) : null,
        occupied: null,
      };
      st.gate = id;
      link(ln, st, id, 'stand');
      gates.push(gate);
      groupGates.push(gate);
    }
    laneNodes.sort((a, b) => a.u - b.u);
    const laneName = kind === 'terminal' && concourseIndex >= 0
      ? `P${String.fromCharCode(65 + concourseIndex)}`
      : kind === 'terminal' ? 'P' : kind === 'remote' ? 'R' : 'F';
    for (let i = 0; i < laneNodes.length - 1; i++) link(laneNodes[i], laneNodes[i + 1], laneName, 'lane');

    if (kind === 'terminal' && concourseIndex >= 0) {
      const minU = laneNodes[0].u, maxU = laneNodes[laneNodes.length - 1].u;
      const endMargin = Math.max(170, spacing / 2 + 104, (Math.max(...groupGates.map((gate) => gate.maxSpan)) / 2) + 80);
      for (const end of [
        { u: minU - endMargin, v: laneNodes[0].v, node: laneNodes[0], side: 'W' },
        { u: maxU + endMargin, v: laneNodes[laneNodes.length - 1].v, node: laneNodes[laneNodes.length - 1], side: 'E' },
      ]) {
        const laneEnd = addNode(end.u, end.v, 'lane', {
          apron: kind, concourseIndex, concourseEnd: true,
        });
        link(laneEnd, end.node, laneName, 'lane');
        const p = W(end.u, twyOff);
        let taxiNode = twyA.find((existing) => Math.hypot(existing.x - p.x, existing.z - p.z) < 0.5);
        if (!taxiNode) {
          taxiNode = addNodeAt(end.u, twyOff, p, 'twy', { apron: kind, concourseIndex });
          twyA.push(taxiNode);
        }
        link(taxiNode, laneEnd, `K${String.fromCharCode(65 + concourseIndex)}${end.side}`, 'conn');
      }
    } else if (kind === 'remote') {
      // Remote stands must not be connected by perpendicular shortcuts through
      // the parked-aircraft row. Route both ends beyond the stand envelope first,
      // then turn back to the shared apron spine outside the remote stand group.
      const minU = laneNodes[0].u, maxU = laneNodes[laneNodes.length - 1].u;
      const endMargin = Math.max(190, standSpacing / 2 + 115,
        Math.max(...groupGates.map((gate) => gate.maxSpan)) / 2 + 95);
      for (const end of [
        { u: minU - endMargin, node: laneNodes[0], side: 'W' },
        { u: maxU + endMargin, node: laneNodes[laneNodes.length - 1], side: 'E' },
      ]) {
        const laneEnd = addNode(end.u, laneV, 'lane', { apron: 'remote' });
        link(laneEnd, end.node, 'R' + end.side, 'lane');
        const apronPoint = W(end.u, twyOff);
        let taxiNode = twyA.find((existing) =>
          Math.hypot(existing.x - apronPoint.x, existing.z - apronPoint.z) < 0.5
        );
        if (!taxiNode) {
          taxiNode = addNode(end.u, twyOff, 'twy', { apron: 'remote', remoteApronEnd: true });
          twyA.push(taxiNode);
        }
        link(taxiNode, laneEnd, 'R' + end.side + '-APRON', 'conn');
      }
    } else {
      const uValues = laneNodes.map((n) => n.u);
      const connectU = laneNodes.length >= 3
        ? [uValues[0], uValues.at(-1)]
        : uValues;
      const prefix = kind === 'remote' ? 'R' : 'F';
      connectU.forEach((u, ci) => {
        const p = W(u, twyOff);
        let taxiNode = twyA.find((existing) => Math.hypot(existing.x - p.x, existing.z - p.z) < 0.5);
        if (!taxiNode) {
          taxiNode = addNodeAt(u, twyOff, p, 'twy', { apron: kind });
          twyA.push(taxiNode);
        }
        let nearest = laneNodes[0];
        for (const node of laneNodes) if (Math.abs(node.u - u) < Math.abs(nearest.u - u)) nearest = node;
        link(taxiNode, nearest, `${prefix}${ci + 1}`, 'conn');
      });
    }
    return groupGates;
  };

  const terminalConcourseGates = [];
  let gateIndexStart = 0;
  for (let concourseIndex = 0; concourseIndex < terminalConcourseCount; concourseIndex++) {
    const count = terminalConcourseSizes[concourseIndex];
    const pierCenterU = terminalLeftU + terminalPierWidth / 2 + concourseIndex * concoursePitch;
    const leftCount = Math.ceil(count / 2);
    const rightCount = count - leftCount;
    const pierFrontV = faceOff;
    const pierGateV = pierFrontV + 48;
    const makeSide = (side, sideCount, firstIndex) => {
      if (!sideCount) return [];
      const wallU = pierCenterU + side * terminalPierWidth / 2;
      // Keep the nose close enough to the pier for a standard jetbridge
      // extension to reach the forward passenger door. The taxi lane remains
      // well outside the parked-aircraft envelope.
      const noseU = wallU + side * (hub ? 16 : 14);
      const laneOffset = hub ? 174 : regional ? 138 : 115;
      const laneU = wallU + side * laneOffset;
      const laneNodesForSide = [];
      const sideGates = [];
      const taxiEntryPoint = W(laneU, twyOff);
      let taxiEntry = twyA.find((node) =>
        Math.hypot(node.x - taxiEntryPoint.x, node.z - taxiEntryPoint.z) < 0.5
      );
      if (!taxiEntry) {
        taxiEntry = addNodeAt(laneU, twyOff, taxiEntryPoint, 'lane', {
          apron: 'terminal', concourseIndex, concourseSide: side,
        });
        twyA.push(taxiEntry);
      }
      laneNodesForSide.push(taxiEntry);
      for (let i = 0; i < sideCount; i++) {
        const globalIndex = firstIndex + i;
        const v = pierGateV + i * spacing;
        const lane = addNode(laneU, v, 'lane', {
          apron: 'terminal', concourseIndex, concourseSide: side,
        });
        const nose = W(noseU, v);
        const stand = addNode(noseU, v, 'stand', {
          apron: 'terminal', concourseIndex, concourseSide: side,
        });
        link(lane, stand, 'G' + (globalIndex + 1), 'stand');
        laneNodesForSide.push(lane);
        const dedicatedSuperStand = spec.superHeavyCapable
          && globalIndex === (spec.superGateIndex ?? 0);
        const airportSpanCap = Number.isFinite(spec.maxAircraftSpan)
          && globalIndex === (spec.maxAircraftGateIndex ?? 0)
          ? spec.maxAircraftSpan + 4 : null;
        const maxSpan = dedicatedSuperStand ? 88 : airportSpanCap
          ?? (hub ? (globalIndex % 4 === 0 ? 88 : globalIndex % 2 === 0 ? 76 : 48)
            : regional ? 44 : 36);
        const gateClass = maxSpan >= 88 ? 'super' : maxSpan >= 70 ? 'wide' : 'standard';
        const jetbridge = dedicatedSuperStand
          || (hub ? !noBridgeGateIndices.has(globalIndex) : regional && globalIndex % 2 === 0);
        const superHeavy = gateClass === 'super' && jetbridge && (hub || dedicatedSuperStand);
        const gate = {
          id: 'G' + (globalIndex + 1), idx: gates.length, u: noseU, v,
          nose, hdg: wrap360(H + (side < 0 ? 0 : 180)),
          laneNode: lane.id, standNode: stand.id,
          jetbridge, superHeavy, cargo: false, remote: false,
          heavy: hub, apron: 'terminal', gateClass, maxSpan,
          maxAircraftSpan: spec.maxAircraftSpan ?? null,
          maxAircraftLength: spec.maxAircraftLength ?? null,
          laneOff: laneU, noseOff: v, faceOff: pierFrontV,
          bridgeDistance: Math.abs(noseU - wallU),
          terminalSection: concourseIndex, concourseIndex,
          concourseName: String.fromCharCode(65 + concourseIndex),
          concourseSide: side,
          pierCenterU, pierWidth: terminalPierWidth,
          pierFrontV, pierLength: terminalConcourseDepth,
          occupied: null,
        };
        stand.gate = gate.id;
        gates.push(gate);
        sideGates.push(gate);
      }
      laneNodesForSide.sort((a, b) => a.v - b.v);
      for (let i = 0; i < laneNodesForSide.length - 1; i++) {
        link(laneNodesForSide[i], laneNodesForSide[i + 1],
          'P' + String.fromCharCode(65 + concourseIndex) + (side < 0 ? 'L' : 'R'), 'lane');
      }
      return sideGates;
    };
    const rowGates = [
      ...makeSide(-1, leftCount, gateIndexStart),
      ...makeSide(1, rightCount, gateIndexStart + leftCount),
    ];
    terminalConcourseGates.push(rowGates);
    gateIndexStart += count;
  }
  const terminalGates = terminalConcourseGates.flat();
  const remoteGates = addStandGroup({
    kind: 'remote', count: remoteN, centerU: remoteCenterU, spacing: remoteSpacing,
    laneV: remoteLaneOff, noseV: remoteNoseOff, faceV: remoteFaceOff,
  });
  // Freight operations are pushed farther out again to create a separate cargo ramp.
  const cargoLaneOff = laneOff + (hub ? 360 : 300);
  const cargoNoseOff = cargoLaneOff + (hub ? 165 : regional ? 130 : 110);
  const cargoFaceOff = cargoNoseOff + 24;
  const cargoGates = addStandGroup({
    kind: 'cargo', count: cargoN, centerU: cargoStart + cargoN * cargoSpacing / 2,
    spacing: cargoSpacing, laneV: cargoLaneOff, noseV: cargoNoseOff, faceV: cargoFaceOff,
  });
  const terminalApronFaceOff = terminalGates.length
    ? Math.max(faceOff, ...terminalGates.map((gate) => gate.faceOff)) : faceOff;
  const terminalMinFace = terminalGates.length ? Math.min(...terminalGates.map((gate) => gate.faceOff)) : faceOff;
  const terminalMaxFace = terminalGates.length ? Math.max(...terminalGates.map((gate) => gate.faceOff)) : faceOff;
  const terminalApronZones = terminalConcourseGates.map((rowGates, concourseIndex) => ({
    kind: 'terminal',
    concourseIndex,
    gates: rowGates,
    laneOff,
    noseOff,
    // Keep the apron slab beyond the main taxiway's paved edge and light envelope.
    v0: twyOff + ((hub || largeAircraft) ? 25 : 22),
    faceOff,
    fingerPier: true,
    pierCenterU: rowGates[0]?.pierCenterU ?? terminalCenterU,
    pierWidth: terminalPierWidth,
    pierFrontV: faceOff,
    pierBackV: faceOff + terminalConcourseDepth,
  }));
  const apronZones = [
    ...terminalApronZones,
    { kind: 'remote', gates: remoteGates, laneOff: remoteLaneOff, noseOff: remoteNoseOff, faceOff: remoteFaceOff },
    { kind: 'cargo', gates: cargoGates, laneOff: cargoLaneOff, noseOff: cargoNoseOff, faceOff: cargoFaceOff },
  ].filter((zone) => zone.gates.length);

  if (spec.runwayLayout === 'terminal-between-parallel') {
    // Keep the two runway-parallel taxiways independent along their length.
    // Each joins the shared terminal-side apron spine only beyond a terminal
    // end, so aircraft do not cut through the terminal or gate stands.
    // End connectors must clear both the terminal concourses and the remote
    // stand row. The old terminal-only offset could place a connector inside
    // the remote stand envelope, producing a taxiway through parked aircraft.
    const terminalConnectorExtent = Math.abs(terminalCenterU) + (terminalTotalWidth + 78) / 2;
    const remoteConnectorExtent = remoteN
      ? Math.abs(remoteCenterU) + ((remoteN - 1) * remoteSpacing) / 2 + 90
      : 0;
    const endU = Math.max(terminalConnectorExtent, remoteConnectorExtent) + 260;
    for (let ri = 0; ri < runways.length; ri++) {
      const rw = runways[ri];
      for (const sign of [-1, 1]) {
        const u = sign * endU;
        const nearest = rw.twyNodes.reduce((best, node) =>
          Math.abs(node.u - u) < Math.abs(best.u - u) ? node : best, rw.twyNodes[0]);
        const branchV = rw.v + nearest.v;
        const branchPoint = rw.point(u, nearest.v);
        const branch = Math.abs(nearest.u - u) < 0.01
          ? nearest
          : addNodeAt(u, branchV, branchPoint, 'twy', {
            rwy: rw.id, terminalEndConnector: true,
          });
        if (branch !== nearest) {
          link(nearest, branch, rw.twyName + (sign < 0 ? 'W' : 'E'), 'twy', 30);
        }
        const steps = Math.max(8, Math.ceil(Math.abs(branchV - twyOff) / 90));
        let previous = branch;
        for (let step = 1; step < steps; step++) {
          const v = branchV + (twyOff - branchV) * step / steps;
          const node = addNode(u, v, 'conn', { terminalEndConnector: true, rwy: rw.id });
          link(previous, node, rw.twyName + (sign < 0 ? 'W' : 'E') + '-APRON', 'conn', 30);
          previous = node;
        }
        let apronNode = twyA.find((node) =>
          Math.abs(node.u - u) < 0.01 && Math.abs(node.v - twyOff) < 0.01
        );
        if (!apronNode) {
          apronNode = addNode(u, twyOff, 'twy', { terminalApronSpine: true });
          twyA.push(apronNode);
        }
        link(previous, apronNode, rw.twyName + (sign < 0 ? 'W' : 'E') + '-APRON', 'conn', 30);
      }
    }
    // The first runway's own taxiway nodes are not part of the apron spine.
    // Its continuous parallel taxi lane is linked separately, just like runway B.
    for (let ri = 0; ri < runways.length; ri++) {
      const taxiNodes = runways[ri].twyNodes;
      for (let i = 0; i < taxiNodes.length - 1; i++) {
        link(taxiNodes[i], taxiNodes[i + 1], runways[ri].twyName);
      }
    }
  }
  twyA.sort((a, b) => a.u - b.u);
  for (let i = 0; i < twyA.length - 1; i++) link(twyA[i], twyA[i + 1], 'A');
  if (runways.length > 1) {
    // Every secondary parallel runway gets its own continuous taxi lane.
    for (let ri = 1; ri < runways.length; ri++) {
      const secondaryNodes = runways[ri].twyNodes;
      if (spec.runwayLayout !== 'terminal-between-parallel') {
        for (let i = 0; i < secondaryNodes.length - 1; i++) {
          link(secondaryNodes[i], secondaryNodes[i + 1], runways[ri].twyName);
        }
      }
    }

    if (spec.runwayLayout === 'terminal-between-parallel') {
      // The inward-facing runway taxiways reach the shared apron only through
      // their own end connectors, keeping cross-field movement away from gates.
    } else if (spec.runwayLayout === 'midway') {
      // Join the two parallel pairs and the crossing pair with short paved
      // taxiway connectors between their nearest taxi-lane nodes.
      const joinLanes = (left, right, name) => {
        let a = null, b = null, best = Infinity;
        for (const na of left.twyNodes) for (const nb of right.twyNodes) {
          const d = Math.hypot(na.x - nb.x, na.z - nb.z);
          if (d < best) { best = d; a = na; b = nb; }
        }
        if (a && b) link(a, b, name, 'conn');
      };
      joinLanes(runways[0], runways[1], 'AB');
      joinLanes(runways[0], runways[2], 'AC');
      joinLanes(runways[2], runways[3], 'CD');
    } else if (spec.runwayLayout === 'intersecting' || spec.runwayLayout === 'four-intersecting') {
      const tb = runways[1].twyNodes;
      // Join the taxiway systems where their actual centerline segments meet.
      // Runway-local U values cannot be compared across two different headings.
      const aEdges = edges.filter((e) => e.name === 'A' && e.kind === 'twy');
      const bEdges = edges.filter((e) => e.name === 'B' && e.kind === 'twy');
      const cross2 = (ax, az, bx, bz) => ax * bz - az * bx;
      let junctionHit = null;

      for (const ea of aEdges) {
        const a0 = nodes[ea.a], a1 = nodes[ea.b];
        const rx = a1.x - a0.x, rz = a1.z - a0.z;
        for (const eb of bEdges) {
          const b0 = nodes[eb.a], b1 = nodes[eb.b];
          const sx = b1.x - b0.x, sz = b1.z - b0.z;
          const denom = cross2(rx, rz, sx, sz);
          if (Math.abs(denom) < 1e-6) continue;
          const qx = b0.x - a0.x, qz = b0.z - a0.z;
          const ta = cross2(qx, qz, sx, sz) / denom;
          const tbp = cross2(qx, qz, rx, rz) / denom;
          if (ta < -1e-5 || ta > 1.00001 || tbp < -1e-5 || tbp > 1.00001) continue;
          const x = a0.x + rx * ta, z = a0.z + rz * ta;
          const distanceToFieldCenter = Math.hypot(x - C.x, z - C.z);
          if (!junctionHit || distanceToFieldCenter < junctionHit.distanceToFieldCenter) {
            junctionHit = { ea, eb, x, z, distanceToFieldCenter };
          }
        }
      }

      if (junctionHit) {
        const dx = junctionHit.x - C.x, dz = junctionHit.z - C.z;
        const junction = addNodeAt(
          dx * U.x + dz * U.z,
          dx * V.x + dz * V.z,
          { x: junctionHit.x, z: junctionHit.z },
          'twy',
          { taxiwayJunction: true, taxiways: ['A', 'B'] },
        );
        const splitTaxiEdge = (edge, name) => {
          const index = edges.findIndex((e) =>
            e.name === name && e.kind === 'twy' &&
            ((e.a === edge.a && e.b === edge.b) || (e.a === edge.b && e.b === edge.a))
          );
          if (index < 0) return;
          const [original] = edges.splice(index, 1);
          link(nodes[original.a], junction, name, 'twy');
          link(junction, nodes[original.b], name, 'twy');
        };
        splitTaxiEdge(junctionHit.ea, 'A');
        splitTaxiEdge(junctionHit.eb, 'B');
      }
      // Connect the remaining crossing-runway taxi lanes into the shared graph.
      for (let ri = 2; ri < runways.length; ri++) {
        let bestA = null, bestB = null, bestD = Infinity;
        for (const a of runways[0].twyNodes) for (const b of runways[ri].twyNodes) {
          const d = Math.hypot(a.x - b.x, a.z - b.z);
          if (d < bestD) { bestD = d; bestA = a; bestB = b; }
        }
        if (bestA && bestB) link(bestA, bestB, `X${ri}`, 'conn');
      }
    } else {
      // Parallel runways use end-around taxiway connectors. Each runway has
      // its own parallel taxi lane; the connecting taxiways join those lanes
      // beyond the runway thresholds so no long diagonal connector cuts across
      // a runway, apron or the gap between runway pavement.
      const outerHalf = Math.max(...runways.map((rw) => rw.len / 2));
      const endLinks = [-1, 1].map((side) => {
        const u = side * (outerHalf + 110);
        return runways.map((rw) => {
          const across = rw.width / 2 + 165;
          const p = rw.point(u, across);
          const dx = p.x - C.x, dz = p.z - C.z;
          const ext = addNodeAt(
            dx * U.x + dz * U.z,
            dx * V.x + dz * V.z,
            p,
            'twy',
            { rwy: rw.id, parallelConnector: true },
          );
          const laneEnd = side < 0 ? rw.twyNodes[0] : rw.twyNodes[rw.twyNodes.length - 1];
          link(laneEnd, ext, `${rw.twyName}${side < 0 ? 'W' : 'E'}`, 'twy');
          return ext;
        });
      });

      // Join adjacent lanes at both ends. For the bridge airport, flag the
      // ground-to-deck link so its pavement and aircraft wheel contact follow
      // the same gradual transition profile used by the elevated taxi lane.
      for (let ri = 1; ri < runways.length; ri++) {
        for (let end = 0; end < endLinks.length; end++) {
          const groundSide = endLinks[end][ri - 1];
          const nextSide = endLinks[end][ri];
          link(groundSide, nextSide, `X${ri}${end === 0 ? 'W' : 'E'}`, 'conn');
          if (runways[ri].overRoad) {
            edges[edges.length - 1].bridgeTransition = true;
            edges[edges.length - 1].bridgeRunway = runways[ri].id;
          } else if (runways[ri - 1].overRoad) {
            edges[edges.length - 1].bridgeTransition = true;
            edges[edges.length - 1].bridgeRunway = runways[ri - 1].id;
          }
        }
      }
    }
  }

  const remoteMinU = remoteN ? remoteCenterU - remoteN * remoteSpacing / 2 : -Infinity;
  const bounds = {
    umin: Math.min(-L / 2 - 350, remoteMinU - 120),
    umax: Math.max(L / 2 + 350, cargoStart + cargoN * cargoSpacing + 120),
    vmin: Math.min(...rwyDefs.map((r) => r.v)) - 300,
    vmax: Math.max(terminalMaxFace + (hub ? 390 : 260), cargoFaceOff + (cargoN ? 180 : 0)),
  };
  // Include rotated runway footprints in the main airport frame so terrain
  // flattening and airport bounds cover intersecting-runway fields as well.
  for (const rw of runways) {
    const RU = headingVec(rw.hdg), RV = headingVec(rw.hdg + 90);
    for (const along of [-rw.len / 2 - 60, rw.len / 2 + 60]) {
      for (const across of [-rw.width / 2 - 20, rw.width / 2 + 20]) {
        const x = rw.center.x + RU.x * along + RV.x * across - C.x;
        const z = rw.center.z + RU.z * along + RV.z * across - C.z;
        const u = x * U.x + z * U.z, v = x * V.x + z * V.z;
        bounds.umin = Math.min(bounds.umin, u);
        bounds.umax = Math.max(bounds.umax, u);
        bounds.vmin = Math.min(bounds.vmin, v);
        bounds.vmax = Math.max(bounds.vmax, v);
      }
    }
  }

  // Cover every generated taxiway, hold point and apron connector in the
  // flattened airport footprint, including nodes belonging to rotated runways.
  for (const n of nodes) {
    const dx = n.x - C.x, dz = n.z - C.z;
    const u = dx * U.x + dz * U.z, v = dx * V.x + dz * V.z;
    bounds.umin = Math.min(bounds.umin, u - 28);
    bounds.umax = Math.max(bounds.umax, u + 28);
    bounds.vmin = Math.min(bounds.vmin, v - 28);
    bounds.vmax = Math.max(bounds.vmax, v + 28);
  }

  const tower = W(terminalCenterU - terminalTotalWidth / 2 - 70, faceOff + 90);
  // Visitor deck on the side opposite the terminal/apron.
  const spottingU = -Math.min(360, L * 0.12);
  const spottingV = -(rwW / 2 + 170);
  const spottingArea = {
    u: spottingU, v: spottingV,
    position: W(spottingU, spottingV), target: W(spottingU, 0),
    length: 72, depth: 34,
  };
  bounds.umin = Math.min(bounds.umin, spottingU - spottingArea.length / 2 - 12);
  bounds.umax = Math.max(bounds.umax, spottingU + spottingArea.length / 2 + 12);
  bounds.vmin = Math.min(bounds.vmin, spottingV - spottingArea.depth / 2 - 12);
  const hasConcourseTerminal = terminalConcourseCount > 0;
  const terminalSpineExtra = hasConcourseTerminal ? 78 : 0;
  // The terminal-between-runways footprint must cover the full generated
  // finger-pier length. The former fixed 180 m bound ended before the actual
  // pier rear, allowing runway taxi lanes to appear clear in tests while
  // physically touching/cutting through the concourse geometry.
  const terminalBackExtent = hasConcourseTerminal
    ? (spec.runwayLayout === 'terminal-between-parallel' ? terminalConcourseDepth + 24 : 520)
    : 45;
  const terminal = {
    u0: terminalCenterU - (terminalTotalWidth + terminalSpineExtra) / 2,
    u1: terminalCenterU + (terminalTotalWidth + terminalSpineExtra) / 2,
    v0: terminalMinFace,
    v1: terminalMaxFace + terminalBackExtent,
    centerU: terminalCenterU,
    height: hub ? (terminalShape === 'cube' ? 34 : 24) : regional ? 14 : 10, style: terminalStyle, shape: terminalShape,
    sectionCount: terminalConcourseCount,
    fingerPiers: terminalConcourseCount > 0,
    rowSpacing: terminalRowSpacing,
    concourseDepth: terminalConcourseDepth,
  };
  bounds.umin = Math.min(bounds.umin, terminal.u0 - 20);
  bounds.umax = Math.max(bounds.umax, terminal.u1 + 20);
  bounds.vmin = Math.min(bounds.vmin, terminal.v0 - 20);
  bounds.vmax = Math.max(bounds.vmax, terminal.v1 + 20);
  const remoteBldg = remoteN ? {
    u0: remoteCenterU - 42, u1: remoteCenterU + 42,
    v0: remoteFaceOff + 12, v1: remoteFaceOff + 42, height: 9,
  } : null;
  const cargoBldg = cargoN ? {
    u0: cargoStart - 45, u1: cargoStart + cargoN * cargoSpacing + 20,
    v0: cargoFaceOff + 6, v1: cargoFaceOff + 70, height: 18,
  } : null;

  // adjacency
  const adj = nodes.map(() => []);
  edges.forEach((e, i) => { adj[e.a].push({ to: e.b, e: i }); adj[e.b].push({ to: e.a, e: i }); });

  const seed = runways[0]?.twyNodes?.[0]?.id ?? 0;
  const reached = new Uint8Array(nodes.length);
  const queue = [seed]; reached[seed] = 1;
  for (let qi = 0; qi < queue.length; qi++) {
    for (const item of adj[queue[qi]]) {
      if (!reached[item.to]) { reached[item.to] = 1; queue.push(item.to); }
    }
  }
  const invalidEdges = edges.filter((e) =>
    !nodes[e.a] || !nodes[e.b] || !Number.isFinite(e.len) || e.len < 0.1
  ).length;
  const standGroups = [
    ...terminalConcourseGates.flatMap((group) => [-1, 1]
      .map((side) => group.filter((gate) => gate.concourseSide === side))
      .filter((sideGates) => sideGates.length)),
    remoteGates,
    cargoGates,
  ].filter((group) => group.length);
  let standClearanceOK = true;
  for (const group of standGroups) {
    const fingerPierGroup = group[0].concourseSide != null;
    const ordered = [...group].sort((a, b) =>
      fingerPierGroup ? a.v - b.v : a.u - b.u
    );
    for (let i = 1; i < ordered.length; i++) {
      const clearanceMargin = Number.isFinite(spec.maxAircraftSpan) ? 8 : 10;
      const required = ((ordered[i - 1].maxSpan || 0) + (ordered[i].maxSpan || 0)) / 2 + clearanceMargin;
      const separation = fingerPierGroup
        ? ordered[i].v - ordered[i - 1].v
        : ordered[i].u - ordered[i - 1].u;
      if (separation < required) standClearanceOK = false;
    }
  }
  const taxiwaySeparationOK = laneOff - twyOff >= (betweenRunways ? 70 : hub ? 108 : regional ? 64 : 56);
  const concourseStandRowClearanceOK = terminalConcourseGates.every((group, index) => {
    const groupMin = Math.min(...group.map((gate) => gate.u - (gate.maxSpan || 36) / 2));
    const groupMax = Math.max(...group.map((gate) => gate.u + (gate.maxSpan || 36) / 2));
    return terminalConcourseGates.slice(index + 1).every((nextGroup) => {
      const nextMin = Math.min(...nextGroup.map((gate) => gate.u - (gate.maxSpan || 36) / 2));
      const nextMax = Math.max(...nextGroup.map((gate) => gate.u + (gate.maxSpan || 36) / 2));
      return Math.max(nextMin - groupMax, groupMin - nextMax) >= 70;
    });
  });
  const terminalCenter = { u: (terminal.u0 + terminal.u1) / 2, v: (terminal.v0 + terminal.v1) / 2 };
  const terminalHalf = { u: (terminal.u1 - terminal.u0) / 2, v: (terminal.v1 - terminal.v0) / 2 };
  const runwayTerminalClearanceOK = runways.every((rw) => {
    const angle = (rw.hdg - H) * DEG;
    const along = [Math.cos(angle), Math.sin(angle)];
    const across = [-Math.sin(angle), Math.cos(angle)];
    const delta = [rw.u - terminalCenter.u, rw.v - terminalCenter.v];
    const halfLength = rw.len / 2, halfWidth = rw.width / 2;
    const axes = [[1, 0], [0, 1], along, across];
    let bestGap = -Infinity;
    for (const axis of axes) {
      const runwayRadius = Math.abs(axis[0] * along[0] + axis[1] * along[1]) * halfLength
        + Math.abs(axis[0] * across[0] + axis[1] * across[1]) * halfWidth;
      const terminalRadius = Math.abs(axis[0]) * terminalHalf.u + Math.abs(axis[1]) * terminalHalf.v;
      const gap = Math.abs(axis[0] * delta[0] + axis[1] * delta[1]) - runwayRadius - terminalRadius;
      bestGap = Math.max(bestGap, gap);
    }
    return bestGap >= 35;
  });
  // Keep the complete terminal footprint clear of runway taxiways and their connectors.
  // Expand the terminal rectangle by a safety margin and test every taxi graph segment.
  const terminalTaxiwayClearanceFailures = edges
    .filter((edge) => edge.kind === 'twy' || edge.kind === 'conn')
    .filter((edge) => {
      const a = nodes[edge.a], b = nodes[edge.b];
      if (!a || !b) return true;
      // Node u/v and terminal bounds share the airport-local frame.
      // Re-projecting world coordinates here can mix frames for offset runways
      // and report false terminal intersections.
      const ax = Number.isFinite(a.u) ? a.u : (a.x - C.x) * U.x + (a.z - C.z) * U.z;
      const ay = Number.isFinite(a.v) ? a.v : (a.x - C.x) * V.x + (a.z - C.z) * V.z;
      const bx = Number.isFinite(b.u) ? b.u : (b.x - C.x) * U.x + (b.z - C.z) * U.z;
      const by = Number.isFinite(b.v) ? b.v : (b.x - C.x) * V.x + (b.z - C.z) * V.z;
      const dx = bx - ax, dy = by - ay;
      const minX = terminal.u0 - 35, maxX = terminal.u1 + 35;
      const minY = terminal.v0 - 35, maxY = terminal.v1 + 35;
      let t0 = 0, t1 = 1;
      const clip = (p, q) => {
        if (Math.abs(p) < 1e-9) return q >= 0;
        const r = q / p;
        if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; }
        else { if (r < t0) return false; if (r < t1) t1 = r; }
        return true;
      };
      return clip(-dx, ax - minX) && clip(dx, maxX - ax)
        && clip(-dy, ay - minY) && clip(dy, maxY - ay);
    })
    .map((edge) => ({ id: edge.id, kind: edge.kind, name: edge.name, a: edge.a, b: edge.b, aU: nodes[edge.a]?.u, aV: nodes[edge.a]?.v, bU: nodes[edge.b]?.u, bV: nodes[edge.b]?.v, terminal: { u0: terminal.u0, u1: terminal.u1, v0: terminal.v0, v1: terminal.v1 } }));
  const terminalTaxiwayClearanceOK = terminalTaxiwayClearanceFailures.length === 0;

  // Check each concourse taxilane against every actual pier footprint.
  // Unlike the terminal's broad bounding box, these footprints preserve the
  // open apron corridors between parallel concourses.
  const terminalConcourseFootprints = terminalConcourseGates.map((rowGates) => {
    const centerU = rowGates[0]?.pierCenterU ?? terminalCenterU;
    const halfWidth = (rowGates[0]?.pierWidth ?? terminalPierWidth) / 2 + 10;
    const frontV = rowGates[0]?.pierFrontV ?? faceOff;
    const length = rowGates[0]?.pierLength ?? terminalConcourseDepth;
    return {
      minU: centerU - halfWidth,
      maxU: centerU + halfWidth,
      minV: frontV - 10,
      maxV: frontV + length + 10,
    };
  }).filter(Boolean);
  const terminalConcourseLaneClearanceOK = edges
    .filter((edge) => edge.kind === 'lane'
      && nodes[edge.a]?.apron === 'terminal'
      && nodes[edge.b]?.apron === 'terminal')
    .every((edge) => {
      const a = nodes[edge.a], b = nodes[edge.b];
      return terminalConcourseFootprints.every((footprint) => {
        const dx = b.u - a.u, dy = b.v - a.v;
        let t0 = 0, t1 = 1;
        const clip = (p, q) => {
          if (Math.abs(p) < 1e-9) return q >= 0;
          const r = q / p;
          if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; }
          else { if (r < t0) return false; if (r < t1) t1 = r; }
          return true;
        };
        return !(clip(-dx, a.u - footprint.minU)
          && clip(dx, footprint.maxU - a.u)
          && clip(-dy, a.v - footprint.minV)
          && clip(dy, footprint.maxV - a.v));
      });
    });

  const gateSpawnClearanceOK = gates.every((gate) => runways.every((rw) => {
    const angle = (rw.hdg - H) * DEG;
    const du = gate.u - rw.u;
    const dv = (gate.concourseSide != null ? gate.v : gate.noseOff) - rw.v;
    const along = du * Math.cos(angle) + dv * Math.sin(angle);
    const across = -du * Math.sin(angle) + dv * Math.cos(angle);
    const outsideAlong = Math.max(0, Math.abs(along) - rw.len / 2);
    const outsideAcross = Math.max(0, Math.abs(across) - rw.width / 2);
    const clearance = Math.hypot(outsideAlong, outsideAcross);
    return clearance >= Math.max(70, (gate.maxSpan || 36) * 0.5 + 28);
  }));
  const gateNodesValid = gates.every((gate) =>
    Number.isInteger(gate.laneNode) && Number.isInteger(gate.standNode)
      && !!nodes[gate.laneNode] && !!nodes[gate.standNode]
  );
  const validation = {
    connected: queue.length === nodes.length,
    disconnectedNodes: nodes.length - queue.length,
    invalidEdges,
    standClearanceOK,
    concourseStandRowClearanceOK,
    taxiwaySeparationOK,
    runwayTerminalClearanceOK,
    terminalTaxiwayClearanceOK,
    terminalTaxiwayClearanceFailures,
    terminalConcourseLaneClearanceOK,
    concourseCount: terminalConcourseCount,
    concourseGateCounts: terminalConcourseSizes,
    gateSpawnClearanceOK,
    gateNodesValid,
    runwayCount: runways.length,
    gateCount: gates.length,
  };

  return {
    ...spec, H, U, V, C, W, rwW, twyOff, laneOff, faceOff, noseOff, terminalStyle, terminalShape,
    runways, gates, apronZones, nodes, edges, adj, bounds, tower, spottingArea, terminal, remoteBldg, cargoBldg, termLen, validation,
    remoteLaneOff, remoteNoseOff, remoteFaceOff, cargoLaneOff, cargoNoseOff, cargoFaceOff, terminalCenterU,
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
    // Ignore far-side holds for the legacy one-sided main-runway layout.
    // Terminal-between-parallel runways intentionally use inward-facing holds,
    // which may have a negative runway-local V on the positive-offset runway.
    if (rw === lay.runways[0] && lay.runwayLayout !== 'terminal-between-parallel' && h.v < 0) continue;
    const d = Math.abs(h.u - thrU);
    if (d < bd) { bd = d; best = h; }
  }
  return best;
}


// Build a safe runway-entry path from the selected hold-short connector.
// The first point is the runway centreline node directly linked to the hold;
// only then does the aircraft turn onto the runway for its lineup roll.
export function runwayEntryPath(lay, rw, endIdx, holdNode, requestedAlong = 125) {
  if (!lay || !rw || !rw.ends?.[endIdx] || !holdNode
    || holdNode.kind !== 'hold' || holdNode.rwy !== rw.id
    || !Number.isInteger(holdNode.station)) return null;

  const runwayNode = lay.nodes.find((n) =>
    n.kind === 'runway' && n.rwy === rw.id && n.station === holdNode.station
  );
  if (!runwayNode) return null;

  // Refuse to invent a straight-line shortcut if the layout graph does not
  // contain the actual paved hold-to-runway connector.
  const connected = lay.edges.some((edge) => edge.kind === 'conn'
    && ((edge.a === holdNode.id && edge.b === runwayNode.id)
      || (edge.b === holdNode.id && edge.a === runwayNode.id)));
  if (!connected) return null;

  const end = rw.ends[endIdx];
  const axis = headingVec(end.hdg);
  const nodeAlong = (runwayNode.x - end.thr.x) * axis.x
    + (runwayNode.z - end.thr.z) * axis.z;
  const minAlong = Math.max(65, nodeAlong + 15);
  const maxAlong = rw.len - 90;
  if (maxAlong <= minAlong) return null;
  const requested = Number.isFinite(Number(requestedAlong)) ? Number(requestedAlong) : 125;
  const startAlong = Math.min(maxAlong, Math.max(minAlong, requested));
  const pointAt = (along, slow) => ({
    x: end.thr.x + axis.x * along,
    z: end.thr.z + axis.z * along,
    slow,
  });

  return [
    { x: runwayNode.x, z: runwayNode.z, id: runwayNode.id, kind: 'runway', slow: 4 },
    pointAt(startAlong, 4),
    pointAt(startAlong + 55, 3),
  ];
}
