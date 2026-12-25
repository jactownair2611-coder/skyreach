// Detailed procedural aircraft model builder.
// Local frame: +X = nose, +Y = up, +Z = right wing. Origin at CG on fuselage centerline. Ground at y = -gearH.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TYPES, AIRLINES } from './types.js';
import { fuselageTexture, tailTexture, wingTexture, spinnerTexture } from './livery.js';
import { loftBand, latheX, tireGeometry, geomBetween, fixOrientation, naca, camberLine, sectionPoint } from './geom.js';
import { makeGlowPointsMaterial } from '../world/cities.js';
import { DEG, clamp, smoothstep, lerp } from '../core/math.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const ACTIVE_AI_BEAM_VISUALS = new Set();
const MAX_AI_BEAM_VISUALS = 4;

// ---------------------------------------------------------------- materials
const matCache = new Map();
function std(key, params) {
  if (matCache.has(key)) return matCache.get(key);
  const m = new THREE.MeshStandardMaterial(params);
  matCache.set(key, m);
  return m;
}
function materials(t, al) {
  const eng = t.engines.color === 'grey' ? '#c9cdd2' : al.engine;
  return {
    fus: std('fus' + t.id + al.id, { map: fuselageTexture(t, al), metalness: 0.15, roughness: 0.33 }),
    tail: std('tail' + al.id, { map: tailTexture(t, al), metalness: 0.15, roughness: 0.35, emissive: '#ffffff', emissiveIntensity: 0, emissiveMap: tailTexture(t, al) }),
    wing: std('wing' + t.maker, { map: wingTexture(t.maker), metalness: 0.35, roughness: 0.42 }),
    belly: std('belly' + al.id, { color: al.belly, metalness: 0.15, roughness: 0.4, side: THREE.DoubleSide }),
    cowl: std('cowl' + eng, { color: eng, metalness: 0.25, roughness: 0.3, side: THREE.DoubleSide }),
    cowlGrey: std('cowlGrey', { color: '#c9cdd2', metalness: 0.3, roughness: 0.35, side: THREE.DoubleSide }),
    lip: std('lip', { color: '#dfe3e8', metalness: 0.95, roughness: 0.18, side: THREE.DoubleSide }),
    dark: std('dark', { color: '#151617', metalness: 0.2, roughness: 0.85, side: THREE.DoubleSide }),
    liner: std('liner', { color: '#2a2c2f', metalness: 0.3, roughness: 0.7, side: THREE.DoubleSide }),
    bladeTi: std('bladeTi', { color: '#8e959c', metalness: 0.9, roughness: 0.3, side: THREE.DoubleSide }),
    bladeComp: std('bladeComp', { color: '#1d1f22', metalness: 0.4, roughness: 0.35, side: THREE.DoubleSide }),
    spinner: std('spinner', { map: spinnerTexture(), metalness: 0.6, roughness: 0.3, side: THREE.DoubleSide }),
    core: std('core', { color: '#8d9196', metalness: 0.75, roughness: 0.4, side: THREE.DoubleSide }),
    exhaust: std('exhaust', { color: '#4a4643', metalness: 0.7, roughness: 0.55, side: THREE.DoubleSide }),
    gear: std('gear', { color: '#b8bcc1', metalness: 0.6, roughness: 0.4 }),
    chrome: std('chrome', { color: '#eef0f2', metalness: 1.0, roughness: 0.1 }),
    tire: std('tire', { color: '#1a1a1b', metalness: 0.0, roughness: 0.92, side: THREE.DoubleSide }),
    hub: std('hub', { color: '#a3a8ae', metalness: 0.75, roughness: 0.3 }),
    brake: std('brake', { color: '#5b5752', metalness: 0.6, roughness: 0.6 }),
    hole: std('hole', { color: '#0b0c0d', metalness: 0, roughness: 1 }),
    door: std('doorInt', { color: '#d6d8da', metalness: 0.2, roughness: 0.6 }),
    propBlade: std('propBlade', { color: '#202224', metalness: 0.3, roughness: 0.5, side: THREE.DoubleSide }),
    glassLens: std('lens', { color: '#ffffff', metalness: 0.2, roughness: 0.05, emissive: '#ffffff', emissiveIntensity: 0 }),
    blur: std('blur', { color: '#2a2b2d', transparent: true, opacity: 0.25, depthWrite: false, side: THREE.DoubleSide }),
  };
}

// ---------------------------------------------------------------- fuselage profile
export function fuselageProfile(t) {
  const L = t.L, R = t.D / 2, Hh = t.H / 2, nl = t.nose.len * t.D, tl = t.tail.len * t.D;
  const eT = { airbus: 0.6, a350: 0.64, boeing737: 0.52, boeing777: 0.6, boeing787: 0.7, boeing747: 0.62, boeing767: 0.58, embraer: 0.58, crj: 0.62, q400: 0.6, a220: 0.66 }[t.nose.style] || 0.6;
  const d = t.nose.droop * Hh;
  const hump = t.nose.hump;
  const yEnd = t.tail.up * Hh, re = 0.06 * R;

  return (s) => {
    let yT, yB, hw;
    if (s < nl) {
      const u = clamp(s / nl, 0, 1);
      const b = 1 - (1 - u) * (1 - u);
      if (t.nose.style === 'ga') {
        // piston/turboprop cowling: blunt front behind the spinner, then a raked windshield up to the cabin roof
        const uC = t.nose.cowl || 0.55;
        yT = u < uC ? Hh * (0.28 + 0.2 * Math.pow(u / uC, 0.45)) : Hh * (0.48 + 0.52 * smoothstep(uC, 1, u));
        yB = -Hh * (0.42 + 0.58 * Math.pow(b, 0.45));
        hw = R * (0.5 + 0.5 * Math.pow(b, 0.4));
        const yM = (yT + yB) / 2;
        return { yT, yB, hw, yM };
      }
      if (t.nose.style === 'boeing747') yT = -d + (Hh + d) * Math.pow(b, eT);
      else {
        // radome rising to a windshield sill, then a steeply raked windshield up to the crown
        const sill = 0.41 + (eT - 0.6) * 0.5, uS = 0.42;
        const r = 1 - Math.pow(1 - Math.min(u / uS, 1), 2);
        const w1 = sill * Math.sqrt(r);
        const w2 = (1 - sill) * smoothstep(uS - 0.06, 0.8, u);
        yT = -d + (Hh + d) * (w1 + w2);
      }
      yB = -d - (Hh - d) * Math.pow(b, 0.42);
      hw = R * Math.pow(b, 0.5);
    } else if (s > L - tl) {
      const u = clamp((s - (L - tl)) / tl, 0, 1);
      yT = Hh - (Hh - (yEnd + re)) * Math.pow(u, 1.7);
      yB = -Hh + (Hh + yEnd - re) * (1 - Math.pow(1 - u, 1.45));
      hw = re + (R - re) * ((yT - yB) / (2 * Hh));
    } else { yT = Hh; yB = -Hh; hw = R; }
    const yM = (yT + yB) / 2;
    if (hump) yT += hump.h * smoothstep(nl * 0.5, nl * 1.55, s) * (1 - smoothstep(hump.s1, hump.s1 + 10, s));
    return { yT, yB, hw, yM };
  };
}
function fusPoint(prof, xN, s, a, k = 1, out = new THREE.Vector3()) {
  const p = prof(s);
  const c = Math.cos(a);
  const y = p.yM + (c >= 0 ? (p.yT - p.yM) : (p.yM - p.yB)) * c * k;
  return out.set(xN - s, y + (k - 1) * 0 , p.hw * Math.sin(a) * k);
}

function fuselageGeometry(t, prof, xN, s0, s1, segA = 72) {
  const L = t.L, nl = t.nose.len * t.D, tl = t.tail.len * t.D;
  const ss = [];
  const add = (s) => { if (s >= s0 - 1e-6 && s <= s1 + 1e-6) ss.push(s); };
  for (let i = 0; i <= 30; i++) add(nl * (1 - Math.cos((Math.PI / 2) * (i / 30))) );
  for (let s = nl + 1.2; s < L - tl; s += 1.2) add(s);
  for (let i = 0; i <= 26; i++) add(L - tl + tl * (i / 26));
  add(s0); add(s1);
  ss.sort((a, b) => a - b);
  const rings = ss.filter((v, i) => i === 0 || v - ss[i - 1] > 1e-4);
  const pos = [], uv = [], idx = [];
  const p = new THREE.Vector3();
  for (const s of rings) for (let i = 0; i <= segA; i++) {
    const a = (i / segA) * Math.PI * 2;
    fusPoint(prof, xN, Math.max(s, 0.0005), a, 1, p);
    pos.push(p.x, p.y, p.z); uv.push(s / L, i / segA);
  }
  const n = segA + 1;
  for (let r = 0; r < rings.length - 1; r++) for (let i = 0; i < segA; i++) {
    const a = r * n + i, b = a + 1, c = a + n, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  // tail end cap
  if (s1 >= L - 1e-3) {
    const base = (rings.length - 1) * n; const ci = pos.length / 3;
    const pr = prof(L); pos.push(xN - L, pr.yM, 0); uv.push(1, 0.5);
    for (let i = 0; i < segA; i++) idx.push(ci, base + i, base + i + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // stitch seam normals
  const nr = g.attributes.normal;
  for (let r = 0; r < rings.length; r++) {
    const a = r * n, b = r * n + segA;
    const x = nr.getX(a) + nr.getX(b), y = nr.getY(a) + nr.getY(b), z = nr.getZ(a) + nr.getZ(b);
    const l = Math.hypot(x, y, z) || 1;
    nr.setXYZ(a, x / l, y / l, z / l); nr.setXYZ(b, x / l, y / l, z / l);
  }
  // orientation check: mid-body right side normal should point +z
  const mid = Math.floor(rings.length / 2) * n + Math.floor(segA / 4);
  if (nr.getZ(mid) < 0) {
    const ix = g.index.array; for (let i = 0; i < ix.length; i += 3) { const tt = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = tt; }
    for (let i = 0; i < nr.count; i++) nr.setXYZ(i, -nr.getX(i), -nr.getY(i), -nr.getZ(i));
  }
  return g;
}

// Patch of fuselage surface (for doors) in s range and angle range, scaled radially by k
function fusPatch(prof, xN, L, sA, sB, aA, aB, k, ns = 6, na = 8) {
  const pos = [], uv = [], idx = [];
  const p = new THREE.Vector3();
  for (let i = 0; i <= ns; i++) for (let j = 0; j <= na; j++) {
    const s = lerp(sA, sB, i / ns), a = lerp(aA, aB, j / na);
    fusPoint(prof, xN, s, a, k, p);
    pos.push(p.x, p.y, p.z); uv.push(s / L, (((a / (Math.PI * 2)) % 1) + 1) % 1);
  }
  const n = na + 1;
  for (let i = 0; i < ns; i++) for (let j = 0; j < na; j++) {
    const a = i * n + j, b = a + 1, c = a + n, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  // ensure outward: compare normal with radial direction
  const nr = g.attributes.normal; const c0 = Math.floor(pos.length / 6);
  const pr = prof((sA + sB) / 2);
  const radial = V(0, pos[c0 * 3 + 1] - pr.yM, pos[c0 * 3 + 2]);
  if (radial.dot(V(nr.getX(c0), nr.getY(c0), nr.getZ(c0))) < 0) {
    const ix = g.index.array; for (let i = 0; i < ix.length; i += 3) { const tt = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = tt; }
    g.computeVertexNormals();
  }
  return g;
}

// ---------------------------------------------------------------- pivots
function pivotFor(geom, mat, hinge) {
  const piv = new THREE.Group();
  piv.position.copy(hinge);
  const g = geom.clone(); g.translate(-hinge.x, -hinge.y, -hinge.z);
  const m = new THREE.Mesh(g, mat); piv.add(m);
  return piv;
}

// ---------------------------------------------------------------- wing
function wingtipHeightFor(typeId, variant, baseType) {
  if (variant === 'none' || variant === 'raked' || variant === 'raked787') return 0;
  const heights = {
    B738: { blended: 2.44, scimitar: 2.44 },
    B38M: { scimitar: 2.45, maxAT: 2.45 },
    A20N: { sharklet: 2.43, a320fence: 1.82 },
    A21N: { sharklet: 2.43, a320fence: 1.82 },
    A319: { sharklet: 2.43 }, A320: { sharklet: 2.43 },
    A333: { a330: 2.74 }, A332: { a330: 2.74 }, A343: { a330: 2.74 }, A346: { a330: 2.74 },
    A388: { a330: 1.8 }, A339: { sharklet: 3.7 },
    A359: { a350: 4.4 }, A35K: { a350: 4.4 },
    B737: { blended: 2.44 }, B739: { blended: 2.44 },
    B752: { blended: 3.4 }, B753: { blended: 3.4 },
    B763: { blended: 3.4 }, B763F: { blended: 3.4 },
    E170: { canted: 1.6 }, E175: { canted: 1.6 },
    E190: { canted: 1.35 }, E195: { canted: 1.35 },
    B744: { canted: 1.8 }, BCS3: { canted: 1.75 },
    CRJ2: { crj: 1.1 }, CRJ7: { crj: 1.4 }, CRJ9: { crj: 1.4 }, CRJX: { crj: 1.4 },
    GLF6: { blended: 1.7 }, GL7T: { blended: 1.7 },
    LJ75: { canted: 1.1 }, E55P: { canted: 0.9 }, E145: { canted: 0.75 }, PC12: { canted: 0.55 },
  };
  return heights[typeId]?.[variant] ?? (baseType.wingtipH || 1.5);
}
function rakedWingtipLength(t) {
  return t.cat === 'regional' ? 1.6 : 3.4;
}
function wingPlanform(t, side, xN) {
  const b = t.span / 2;
  const raked = t.wingtip === 'raked' || t.wingtip === 'raked787';
  const rake = raked ? (t.cat === 'regional' ? 1.6 : 3.4) : 0;
  const tipExt = (t.wingtip === 'none' || raked) ? 0 : 0.3;
  const b0 = b - rake - tipExt;
  const R = t.D / 2, Hh = t.H / 2;
  const z0 = t.highWing ? 0.0 : R * 0.75;
  const xLE0 = xN - t.wingS * t.L;
  const sweepLE = Math.atan(Math.tan(t.sweep * DEG) + 0.25 * (t.rootChord - t.tipChord) / (b0 - z0));
  const yRoot = t.highWing ? Hh * 0.92 : t.wingZ * Hh;
  const G = t.dihedral * DEG * (t.highWing ? 1 : 1);
  const flex = t.wingFlex || 0.3;
  const chordAt = (eta) => eta < t.kink ? lerp(t.rootChord, t.kinkChord, eta / t.kink) : lerp(t.kinkChord, t.tipChord, (eta - t.kink) / (1 - t.kink));
  const st = (eta) => {
    const z = z0 + eta * (b0 - z0);
    const le = V(xLE0 - (z - z0) * Math.tan(sweepLE), yRoot + (z - z0) * Math.tan(G) + flex * eta * eta * 0.5, z * side);
    return { le, chord: chordAt(eta), tc: lerp(t.tc[0], t.tc[1], Math.min(eta / 0.5, 1)), roll: side * G, twist: eta * 3 * DEG, v: eta, eta };
  };
  return { st, b0, z0, rake, xLE0, sweepLE, yRoot, G, chordAt, side };
}
function wingtipStations(t, tip, side) {
  const out = [];
  const type = t.wingtip === 'maxAT' ? 'scimitar' : (t.wingtip === 'a320fence' ? 'sharklet' : t.wingtip);
  const outward = V(0, -Math.sin(tip.roll * side) * 0, side); // unit lateral
  const c0 = tip.chord;
  if (type === 'raked' || type === 'raked787') {
    const rake = t.cat === 'regional' ? 1.6 : 3.4;
    const n = 6;
    for (let i = 1; i <= n; i++) {
      const u = i / n;
      const dz = rake * u;
      const sweep = Math.tan(lerp(t.sweep + 8, t.sweep + 30, u) * DEG);
      const le = tip.le.clone();
      le.x -= dz * Math.tan((t.sweep + 8 + 22 * u * u) * DEG);
      le.z += dz * side;
      le.y += dz * Math.tan(tip.roll * side) + (type === 'raked787' ? 0.6 * u * u : 0.05 * u);
      const chord = lerp(c0, c0 * 0.22, Math.pow(u, 0.8));
      le.x -= (c0 - chord) * 0.25 * u;
      out.push({ le, chord, tc: tip.tc * (1 - 0.2 * u), roll: tip.roll, twist: tip.twist, v: 1 });
    }
    return out;
  }
  if (type === 'none') return out;
  const P = {
    sharklet: { r: 0.55, cant: 8, h: t.wingtipH, sw: 38, ct: 0.42 },
    blended: { r: 1.0, cant: 18, h: t.wingtipH, sw: 42, ct: 0.3 },
    // 737 MAX AT winglet: sharp junction (no big blend), 2.5 m upper blade tapering to a point
    scimitar: { r: 0.22, cant: 14, h: t.wingtipH, sw: 50, ct: 0.2 },
    a350: { r: 2.4, cant: 22, h: t.wingtipH, sw: 45, ct: 0.3 },
    a330: { r: 0.45, cant: 10, h: t.wingtipH, sw: 40, ct: 0.4 },
    canted: { r: 0.6, cant: 28, h: t.wingtipH, sw: 40, ct: 0.4 },
    crj: { r: 0.55, cant: 15, h: t.wingtipH, sw: 40, ct: 0.42 },
  }[type] || { r: 0.5, cant: 15, h: 1.5, sw: 40, ct: 0.4 };
  const psiMax = (90 - P.cant) * DEG;
  const nArc = 8;
  const base = tip.le.clone();
  const r = P.r;
  let lastLE = null, lastPsi = 0;
  for (let i = 1; i <= nArc; i++) {
    const psi = psiMax * (i / nArc);
    const lat = r * Math.sin(psi), up = r * (1 - Math.cos(psi));
    const le = base.clone(); le.z += lat * side; le.y += up;
    const chord = lerp(c0, c0 * 0.85, i / nArc);
    le.x -= (c0 - chord) * 0.7 + (r * psi) * Math.tan(P.sw * DEG) * 0.5;
    out.push({ le, chord, tc: 0.1, roll: side * (tip.roll * side + psi), twist: 0, v: 1 });
    lastLE = le; lastPsi = psi;
  }
  const hStraight = Math.max(0.1, P.h - r * (1 - Math.cos(psiMax)));
  const nS = 4;
  const cA = c0 * 0.85, cB = c0 * P.ct;
  for (let i = 1; i <= nS; i++) {
    const u = i / nS, dist = hStraight / Math.sin(psiMax) * u;
    const le = lastLE.clone();
    le.z += dist * Math.cos(psiMax) * side; le.y += dist * Math.sin(psiMax);
    le.x -= dist * Math.tan(P.sw * DEG);
    const chord = lerp(cA, cB, u);
    le.x -= (cA - chord) * 0.3;
    out.push({ le, chord, tc: 0.09, roll: side * lastPsi, twist: 0, v: 1 });
  }
  return out;
}
function wingtipLowerStations(t, tip, side) {
  if (!['scimitar', 'maxAT'].includes(t.wingtip)) return [];
  // 737 MAX AT winglet lower blade: 1.37 m long, raked down about 60 deg and swept back, tapering to a point
  const out = [];
  const L = 1.37, dn = Math.sin(60 * DEG), outw = Math.cos(60 * DEG);
  const c0 = tip.chord * 0.62;
  for (let i = 1; i <= 5; i++) {
    const u = i / 5;
    const le = tip.le.clone();
    le.x -= tip.chord * 0.12 + u * L * Math.tan(48 * DEG) * 0.75;
    le.y -= u * L * dn; le.z += u * L * outw * side;
    const chord = lerp(c0, c0 * 0.28, Math.pow(u, 0.9));
    out.push({ le, chord, tc: 0.09, roll: side * (-60 * DEG), twist: 0, v: 1 });
  }
  return out;
}

// Build one wing side. Returns { group, surfaces, tipLE, lightPts, enginePoint(eta) }
function wingSurfaceProfile(t) {
  const id = t.id;
  const panels = (ranges, options = {}) => {
    const groundOnly = new Set(options.groundOnly || []);
    const speedOff = new Set(options.speedOff || []);
    const rollOff = new Set(options.rollOff || []);
    return ranges.map(([a,b], i) => {
      const custom = (options.panelOverrides || [])[i] || {};
      const onlyGround = groundOnly.has(i);
      const f = i / Math.max(1, ranges.length - 1);
      return {
        a,b,
        x0:custom.x0 ?? lerp(options.x0 ?? 0.53, options.x0End ?? 0.57, f),
        x1:custom.x1 ?? lerp(options.x1 ?? 0.72, options.x1End ?? 0.75, f),
        flight:!onlyGround, ground:true,
        speed:!onlyGround && !speedOff.has(i),
        roll:!onlyGround && !rollOff.has(i),
        speedAngleDeg:custom.speedAngleDeg ?? (options.speedAngles || [])[i] ?? options.speedAngleDeg ?? 30,
        groundAngleDeg:custom.groundAngleDeg ?? (options.groundAngles || [])[i] ?? options.groundAngleDeg ?? 48,
        rollAngleDeg:custom.rollAngleDeg ?? options.rollAngleDeg ?? 24,
        rollThreshold:options.rollThreshold ?? 0.18,
        rateDegPerSec:options.rateDegPerSec ?? 105
      };
    });
  };
  const base = {
    slatSpans:[[0.13,0.28],[0.36,0.55],[0.55,0.75],[0.75,0.96]],
    leadingEdgeFlapSpans:[],
    flapSpans:[[0.04,t.kink],[t.kink+0.01,0.74]],
    ailSpans:[{a:0.76,b:0.96,droopDeg:5}],
    slatChord:0.13,slatAngleDeg:22,slatTravel:0.075,slatDrop:0.035,
    aileronStart:0.72,
    flapElements:[{x0:0.72,x1:1,travel:0.15,drop:0.025,angleDeg:35}],
    spoilerPanels:panels([[0.10,0.22],[0.25,0.37],[0.42,0.54],[0.58,0.70]],{speedAngleDeg:30,groundAngleDeg:45,rollAngleDeg:22})
  };

  // A330/A340: seven slat panels, two single-slotted flaps and six spoilers
  // per wing. Spoiler 1 has lower deployment limits and is not a roll panel.
  if (['A332','A333','A339','A343','A346'].includes(id)) {
    const a346=id==='A346';
    return {
      ...base,
      flapTrackCount:3, trackLength:0.31,
      slatSpans:[[.055,.145],[.155,.245],[.255,.345],[.355,.445],[.455,.545],[.555,.645],[.655,.745]],
      slatChord:.135,slatAngleDeg:24,slatTravel:.082,slatDrop:.032,
      flapSpans:[[.045,.315],[.325,.72]],
      flapElements:[{x0:.695,x1:1,travel:.17,drop:.035,angleDeg:a346?34:32}],
      ailSpans:[{a:.755,b:.855,droopDeg:10},{a:.865,b:.965,droopDeg:0}],
      spoilerPanels:panels([[.075,.155],[.165,.255],[.265,.355],[.405,.495],[.505,.595],[.605,.695]],{
        x0:.535,x1:.715,speedAngleDeg:30,groundAngleDeg:50,rollAngleDeg:35,
        speedAngles:[25,30,30,30,a346?35:30,a346?40:30],
        groundAngles:[35,50,50,50,50,50],rollOff:[0]
      })
    };
  }

  // A320 family: five slats, two flap assemblies and five spoiler panels.
  // Panel 1 is ground-only; panel 5 is used for roll, not speed-brake.
  if (['A319','A320','A20N','A21N'].includes(id)) {
    const a321=id==='A21N';
    return {
      ...base,
      slatSpans:[[.105,.235],[.245,.375],[.385,.515],[.525,.655],[.665,.795]],
      slatChord:.125,slatAngleDeg:23,slatTravel:.072,slatDrop:.03,
      flapSpans:[[.045,.32],[.33,.72]],
      flapElements:a321
        ? [{x0:.665,x1:.855,travel:.13,drop:.025,angleDeg:23},{x0:.875,x1:1,travel:.205,drop:.045,angleDeg:37}]
        : [{x0:.70,x1:1,travel:.155,drop:.03,angleDeg:32}],
      ailSpans:[{a:.765,b:.96,droopDeg:4}],
      spoilerPanels:panels([[.09,.18],[.19,.28],[.29,.38],[.43,.52],[.53,.62]],{
        x0:.54,x1:.72,speedAngleDeg:30,groundAngleDeg:50,rollAngleDeg:25,
        groundOnly:[0],speedOff:[4],rollOff:[0]
      })
    };
  }

  // A350: six broad spoiler panels and seven leading-edge slat sections.
  if (['A359','A35K'].includes(id)) {
    return {
      ...base,
      flapTrackCount:3, trackLength:0.34,
      slatSpans:[[.06,.15],[.16,.25],[.26,.35],[.36,.45],[.46,.55],[.56,.65],[.66,.75]],
      slatChord:.135,slatAngleDeg:24,slatTravel:.085,slatDrop:.032,
      flapSpans:[[.045,.32],[.33,.73]],
      flapElements:[{x0:.69,x1:1,travel:.17,drop:.035,angleDeg:32}],
      ailSpans:[{a:.755,b:.855,droopDeg:8},{a:.865,b:.965,droopDeg:0}],
      spoilerPanels:panels([[.075,.155],[.165,.245],[.255,.335],[.405,.485],[.495,.575],[.585,.665]],{
        x0:.535,x1:.72,speedAngleDeg:30,groundAngleDeg:50,rollAngleDeg:32,
        groundAngles:[35,50,50,50,50,50],rollOff:[0]
      })
    };
  }

  // 737 NG/MAX: two inboard leading-edge flaps, four outboard slats,
  // double-slotted trailing-edge flaps and four flight/two ground spoilers.
  if (['B736','B737','B738','B739','B38M','B39M'].includes(id)) {
    return {
      ...base,
      flapTrackCount:3, trackLength:0.33,
      leadingEdgeFlapSpans:[[.065,.165],[.175,.285]],
      slatSpans:[[.335,.455],[.465,.585],[.595,.715],[.725,.845]],
      slatChord:.135,slatAngleDeg:22,slatTravel:.078,slatDrop:.04,
      flapSpans:[[.045,.32],[.33,.735]],
      flapElements:[{x0:.645,x1:.835,travel:.12,drop:.025,angleDeg:24},{x0:.855,x1:1,travel:.205,drop:.05,angleDeg:39}],
      ailSpans:[{a:.765,b:.96,droopDeg:0}],
      spoilerPanels:panels([[.075,.155],[.165,.245],[.255,.335],[.405,.485],[.495,.575],[.585,.665]],{
        x0:.535,x1:.72,speedAngleDeg:30,groundAngleDeg:50,rollAngleDeg:20,
        groundOnly:[0,5],rollThreshold:.19
      })
    };
  }

  // 777: seven spoiler sets per wing; inboard double-element and outboard
  // single-element flap assemblies.
  if (['B772','B77W','B77L','B77F'].includes(id)) {
    return {
      ...base,
      flapTrackCount:4, trackLength:0.36,
      slatSpans:[[.055,.135],[.145,.225],[.235,.315],[.325,.405],[.415,.495],[.505,.585],[.595,.675],[.685,.765]],
      slatChord:.14,slatAngleDeg:23,slatTravel:.085,slatDrop:.04,
      flapSpans:[[.045,.34],[.35,.74]],flapSplitEta:.47,
      flapElementsInboard:[{x0:.64,x1:.835,travel:.13,drop:.03,angleDeg:23},{x0:.855,x1:1,travel:.21,drop:.05,angleDeg:37}],
      flapElementsOutboard:[{x0:.70,x1:1,travel:.16,drop:.03,angleDeg:32}],
      ailSpans:[{a:.77,b:.96,droopDeg:0}],
      spoilerPanels:panels([[.065,.135],[.145,.215],[.225,.295],[.305,.375],[.415,.485],[.495,.565],[.575,.645]],{
        x0:.535,x1:.72,speedAngleDeg:35,groundAngleDeg:50,rollAngleDeg:26
      })
    };
  }

  // 747: triple-element flap assemblies, eight slat segments and six spoilers.
  if (['B744','B748','B748F'].includes(id)) {
    return {
      ...base,
      flapTrackCount:4, trackLength:0.37,
      slatSpans:[[.06,.15],[.16,.25],[.26,.35],[.36,.45],[.46,.55],[.56,.65],[.66,.75],[.76,.85]],
      slatChord:.14,slatAngleDeg:24,slatTravel:.085,slatDrop:.04,
      flapSpans:[[.04,.32],[.33,.74]],
      flapElements:[{x0:.61,x1:.755,travel:.10,drop:.02,angleDeg:18},{x0:.775,x1:.875,travel:.16,drop:.04,angleDeg:29},{x0:.895,x1:1,travel:.23,drop:.06,angleDeg:40}],
      ailSpans:[{a:.77,b:.96,droopDeg:0}],
      spoilerPanels:panels([[.065,.145],[.155,.235],[.245,.325],[.385,.465],[.475,.555],[.565,.645]],{x0:.53,x1:.72,speedAngleDeg:32,groundAngleDeg:50,rollAngleDeg:24})
    };
  }

  // 757/767: inboard double-element flaps and outboard single-element flaps.
  if (['B752','B753','B763','B763F','B764'].includes(id)) {
    return {
      ...base,
      flapTrackCount:3, trackLength:0.34,
      slatSpans:[[.08,.19],[.20,.31],[.32,.43],[.44,.55],[.56,.67],[.68,.79]],
      slatChord:.135,slatAngleDeg:23,slatTravel:.08,slatDrop:.04,
      flapSpans:[[.045,.33],[.34,.735]],flapSplitEta:.48,
      flapElementsInboard:[{x0:.65,x1:.84,travel:.13,drop:.03,angleDeg:23},{x0:.86,x1:1,travel:.205,drop:.05,angleDeg:36}],
      flapElementsOutboard:[{x0:.70,x1:1,travel:.16,drop:.03,angleDeg:32}],
      ailSpans:[{a:.77,b:.96,droopDeg:0}],
      spoilerPanels:panels([[.07,.15],[.16,.24],[.25,.33],[.40,.48],[.49,.57],[.58,.66]],{x0:.535,x1:.72,speedAngleDeg:32,groundAngleDeg:48,rollAngleDeg:24})
    };
  }

  // Embraer E-Jets: four slats, two trailing-edge flap assemblies and five
  // spoilers per wing; the two inboard panels are ground-only in this profile.
  if (['E170','E175','E190','E195','E145','E290','E175E2','E195E2'].includes(id)) {
    return {
      ...base,
      slatSpans:[[.12,.25],[.27,.40],[.42,.55],[.57,.70]],
      slatChord:.12,slatAngleDeg:23,slatTravel:.075,slatDrop:.035,
      flapSpans:[[.045,.32],[.33,.72]],
      flapElements:[{x0:.70,x1:1,travel:.15,drop:.03,angleDeg:32}],
      ailSpans:[{a:.76,b:.95,droopDeg:0}],
      spoilerPanels:panels([[.09,.18],[.19,.28],[.34,.43],[.44,.53],[.54,.63]],{
        x0:.54,x1:.72,speedAngleDeg:27,groundAngleDeg:45,rollAngleDeg:21,
        groundOnly:[0,1],rollOff:[0,1]
      })
    };
  }

  if (['CRJ2','CRJ7','CRJ9','CRJX'].includes(id)) {
    return {
      ...base,
      slatSpans:[[.17,.31],[.33,.47],[.49,.63],[.65,.79]],
      slatChord:.12,slatAngleDeg:21,slatTravel:.065,slatDrop:.03,
      flapSpans:[[.05,.33],[.34,.72]],
      flapElements:[{x0:.71,x1:1,travel:.145,drop:.028,angleDeg:30}],
      spoilerPanels:panels([[.11,.21],[.23,.33],[.43,.53],[.55,.65]],{speedAngleDeg:27,groundAngleDeg:44,rollAngleDeg:20})
    };
  }

  if (t.engines.type==='turboprop') {
    return {
      ...base,slatSpans:[],leadingEdgeFlapSpans:[],
      flapSpans:[[.04,.36],[.37,.72]],
      flapElements:[{x0:.68,x1:1,travel:.14,drop:.025,angleDeg:30}],
      spoilerPanels:panels([[.18,.31],[.43,.56]],{speedAngleDeg:24,groundAngleDeg:40,rollAngleDeg:16})
    };
  }
  return base;
}

// Build one wing side. Returns { group, surfaces, tipLE, lightPts, enginePoint(eta) }
function buildWing(t, M, xN, side, hi) {
  const pf = wingPlanform(t, side, xN);
  // Subdivide each planform interval spanwise so aerodynamic flex deforms a
  // continuous wing surface instead of a handful of broad, visibly hinged panels.
  const spanStations = (a, b, segments = 5) =>
    Array.from({ length: segments + 1 }, (_, i) => pf.st(lerp(a, b, i / segments)));
  const g = new THREE.Group(); g.name = side > 0 ? 'wingR' : 'wingL';
  const surfaces = { flaps: [], slats: [], ailerons: [], spoilers: [] };
  const isProp = t.engines.type === 'turboprop';
  const layout = wingSurfaceProfile(t);
  const N = hi ? 32 : 12;
  const bps = new Set([0, 1, t.kink]);
  for (const span of [...layout.slatSpans, ...layout.leadingEdgeFlapSpans, ...layout.flapSpans]) {
    bps.add(span[0]); bps.add(span[1]);
  }
  for (const span of layout.ailSpans) { bps.add(span.a); bps.add(span.b); }
  const etas = [...bps].sort((x, y) => x - y);
  const fixed = [];
  const hingeAt = (st, x) => {
    const p = st.le.clone();
    p.x -= st.chord * x;
    p.y += camberLine(x, 0.015) * st.chord - naca(x, st.tc) * st.chord * 0.6;
    return p;
  };

  for (let i = 0; i < etas.length - 1; i++) {
    const ea = etas[i], eb = etas[i + 1], em = (ea + eb) * 0.5;
    const sts = spanStations(ea, eb, 5);
    const isSlat = layout.slatSpans.some((span) => em > span[0] && em < span[1]);
    const isKrueger = !isSlat && layout.leadingEdgeFlapSpans.some((span) => em > span[0] && em < span[1]);
    const inFlap = layout.flapSpans.some((span) => em > span[0] && em < span[1]);
    const inAil = layout.ailSpans.some((span) => em > span.a && em < span.b);
    const elements = layout.flapElementsInboard && em < (layout.flapSplitEta ?? 0.5)
      ? layout.flapElementsInboard
      : (layout.flapElementsOutboard || layout.flapElements);
    const trailingStart = inFlap ? elements[0].x0 : (inAil ? layout.aileronStart : 1);

    if (isSlat || isKrueger) {
      const geo = loftBand(sts, 0, layout.slatChord, { N, m: 0.012 });
      const hinge = sts[0].le.clone().lerp(sts[sts.length - 1].le, 0.5);
      const piv = pivotFor(geo, M.wing, hinge); g.add(piv);
      const axis = new THREE.Vector3().subVectors(sts[sts.length - 1].le, sts[0].le).normalize();
      const cm = (sts[0].chord + sts[sts.length - 1].chord) * 0.5;
      const move = isKrueger
        ? V(cm * 0.035, -cm * 0.075, side * cm * 0.006)
        : V(cm * layout.slatTravel, -cm * layout.slatDrop, side * cm * 0.002);
      surfaces.slats.push({
        piv, axis, side, base: hinge.clone(), move,
        angleDeg: isKrueger ? 31 : layout.slatAngleDeg,
        role: isKrueger ? 'leading-edge-flap' : 'slat'
      });
    }
    fixed.push(loftBand(sts, (isSlat || isKrueger) ? layout.slatChord : 0, trailingStart, { N }));
  }

  // Independent trailing-edge elements retain visible slot gaps.
  for (const [ea, eb] of layout.flapSpans) {
    const sts = spanStations(ea, eb, 5), eta = (ea + eb) * 0.5;
    const elements = layout.flapElementsInboard && eta < (layout.flapSplitEta ?? 0.5)
      ? layout.flapElementsInboard
      : (layout.flapElementsOutboard || layout.flapElements);
    for (let j = 0; j < elements.length; j++) {
      const element = elements[j];
      const geo = loftBand(sts, element.x0, element.x1, { N, m: 0.018 });
      const hA = hingeAt(sts[0], element.x0), hB = hingeAt(sts[sts.length - 1], element.x0);
      const hinge = hA.clone().lerp(hB, 0.5);
      const piv = pivotFor(geo, M.wing, hinge); g.add(piv);
      const axis = new THREE.Vector3().subVectors(hB, hA).normalize();
      surfaces.flaps.push({
        piv, axis, side, base: hinge.clone(),
        chord: (sts[0].chord + sts[sts.length - 1].chord) * 0.5, eta,
        angleDeg: element.angleDeg, travel: element.travel, drop: element.drop,
        elementIndex: j
      });
    }

    // Track fairings are placed under each flap assembly; quantity and scale
    // vary by aircraft family instead of using the same generic canoe everywhere.
    if (hi && !isProp) {
      const count = layout.flapTrackCount || 2;
      for (let j = 0; j < count; j++) {
        const u = (j + 0.5) / count;
        const st = pf.st(lerp(ea, eb, u)), c = st.chord;
        const fg = new THREE.SphereGeometry(1, 18, 12);
        fg.scale(c * (layout.trackLength ?? 0.34), c * 0.052, c * 0.032);
        fg.translate(st.le.x - c * 0.84, st.le.y - st.tc * c * 0.66, st.le.z);
        fixed.push(fg);
      }
    }
  }

  for (const ail of layout.ailSpans) {
    const sts = spanStations(ail.a, ail.b, 5), x0 = layout.aileronStart;
    const geo = loftBand(sts, x0, 1, { N, m: 0.016 });
    const hA = hingeAt(sts[0], x0), hB = hingeAt(sts[sts.length - 1], x0);
    const hinge = hA.clone().lerp(hB, 0.5);
    const piv = pivotFor(geo, M.wing, hinge); g.add(piv);
    const axis = new THREE.Vector3().subVectors(hB, hA).normalize();
    surfaces.ailerons.push({
      piv, axis, side, base: hinge.clone(),
      chord: (sts[0].chord + sts[sts.length - 1].chord) * 0.5,
      eta: (ail.a + ail.b) * 0.5, droopDeg: ail.droopDeg || 0
    });
  }

  // Each spoiler's operating roles and travel limits live on the panel itself.
  for (const panel of layout.spoilerPanels) {
    const sts = spanStations(panel.a, panel.b, 5);
    const geo = loftBand(sts, panel.x0, panel.x1, {
      N: hi ? 20 : 8, m: 0.018, thinTop: [0.0015, 0.0055]
    });
    const hA = hingeAt(sts[0], panel.x0), hB = hingeAt(sts[sts.length - 1], panel.x0);
    const hinge = hA.clone().lerp(hB, 0.5);
    const piv = pivotFor(geo, M.wing, hinge); g.add(piv);
    surfaces.spoilers.push({
      ...panel, piv, axis: new THREE.Vector3().subVectors(hB, hA).normalize(),
      side, eta: (panel.a + panel.b) * 0.5, base: hinge.clone(), curAngle: 0
    });
  }
  // wingtip device
  const tip = pf.st(1);
  const wl = wingtipStations(t, tip, side);
  let tipLE = tip.le.clone(), tipChord = tip.chord;
  const wingletN = hi ? 26 : 10;
  if (wl.length) {
    fixed.push(loftBand([tip, ...wl], 0, 1, { N: wingletN, capStart: false }));
    const last = wl[wl.length - 1]; tipLE = last.le.clone(); tipChord = last.chord;
  }
  const lowerTip = wingtipLowerStations(t, tip, side);
  if (lowerTip.length) fixed.push(loftBand([
    { ...tip, le: tip.le.clone().add(V(-tip.chord * 0.12, 0, 0)), chord: tip.chord * 0.62 },
    ...lowerTip
  ], 0, 1, { N: wingletN, capStart: true }));
  const wingGeo = mergeGeometries(fixed.map((x) => x.index ? x : x), false);
  const wm = new THREE.Mesh(wingGeo, M.wing); wm.name = 'wingFixed';
  g.add(wm);
  // nav light at main tip LE (slightly outboard), strobe there too
  const navPos = (t.wingtip === 'raked' || t.wingtip === 'raked787' || t.wingtip === 'none') ? tipLE.clone() : tip.le.clone().add(V(-tip.chord * 0.05, 0, side * 0.15));
  return { group: g, surfaces, pf, tipLE, tipChord, navPos, wingtipTop: tipLE };
}

// Tail surfaces
function buildTail(t, M, xN, prof, hi) {
  const g = new THREE.Group(); g.name = 'tail';
  const surf = { elevators: [], rudder: null };
  const N = hi ? 22 : 8;
  const vt = t.vtail, ht = t.htail;
  const sV = vt.s * t.L;
  const yRoot = prof(Math.min(sV + vt.root * 0.85, t.L - 0.5)).yT - 0.06;
  const xR = xN - sV;
  const sw = Math.tan(vt.sweep * DEG);
  const finSt = (u) => {
    const h = vt.h * u;
    const chord = lerp(vt.root, vt.tip, u);
    return { le: V(xR - h * sw, yRoot + h, 0), chord, tc: 0.11 - 0.02 * u, roll: Math.PI / 2, twist: 0, v: u };
  };
  const finFixed = [];
  const rudA = 0.04, rudB = t.htail.ttail ? 0.88 : 0.97, xr = 0.68;
  const fu = [0, rudA, rudB, 1];
  for (let i = 0; i < 3; i++) {
    const sts = [finSt(fu[i]), finSt(fu[i + 1])];
    if (i === 1) {
      finFixed.push(loftBand(sts, 0, xr, { N, m: 0 }));
      const geo = loftBand(sts, xr + 0.004, 1, { N, m: 0 });
      const hA = sts[0].le.clone().add(V(-sts[0].chord * xr, 0, 0)), hB = sts[1].le.clone().add(V(-sts[1].chord * xr, 0, 0));
      const hinge = hA.clone().lerp(hB, 0.5);
      const piv = pivotFor(geo, M.tail, hinge); g.add(piv);
      surf.rudder = { piv, axis: new THREE.Vector3().subVectors(hB, hA).normalize() };
    } else finFixed.push(loftBand(sts, 0, 1, { N, m: 0 }));
  }
  // root extension buried in fuselage (down 0.6)
  const r0 = finSt(0); const rb = { ...r0, le: r0.le.clone().add(V(0.2, -0.7, 0)), chord: r0.chord * 1.05, v: 0 };
  finFixed.push(loftBand([rb, r0], 0, 1, { N, m: 0, capEnd: false }));
  // dorsal fin fillet
  if (vt.dorsal) {
    const sD = sV - vt.root * 0.45;
    const yD = prof(sD).yT - 0.05;
    const top = finSt(0.28);
    const b0 = { le: V(xN - sD, yD, 0), chord: vt.root * 0.45 + 0.5, tc: 0.06, roll: Math.PI / 2, twist: 0, v: 0 };
    const b1 = { ...top, chord: top.chord * 0.5, tc: 0.06 };
    finFixed.push(loftBand([b0, b1], 0, 1, { N: 10, m: 0 }));
  }
  const finMesh = new THREE.Mesh(mergeGeometries(finFixed), M.tail); finMesh.name = 'fin'; g.add(finMesh);
  const finTip = finSt(1);
  // horizontal stabilizer
  const hsw = Math.tan(ht.sweep * DEG), hG = ht.dihedral * DEG;
  let hx, hy, hz0;
  if (ht.ttail) { hx = finTip.le.x + 0.05; hy = finTip.le.y - 0.12; hz0 = 0; }
  else {
    const sH = ht.s * t.L; const p = prof(sH + ht.root * 0.5);
    hx = xN - sH; hy = p.yM + (p.yT - p.yM) * ht.z; hz0 = p.hw * 0.55;
  }
  const hsTip = ht.span / 2;
  const stabParts = [];
  for (const side of [1, -1]) {
    const hst = (u) => {
      const z = hz0 + (hsTip - hz0) * u;
      return { le: V(hx - (z - hz0) * hsw, hy + (z - hz0) * Math.tan(hG), z * side), chord: lerp(ht.root, ht.tip, u), tc: 0.1, roll: side * hG, twist: 0, v: u };
    };
    const eA = ht.ttail ? 0.02 : 0.06, eB = 0.97, xe = 0.7;
    const fu2 = [0, eA, eB, 1];
    for (let i = 0; i < 3; i++) {
      const sts = [hst(fu2[i]), hst(fu2[i + 1])];
      if (i === 1) {
        stabParts.push(loftBand(sts, 0, xe, { N, m: -0.01 }));
        const geo = loftBand(sts, xe + 0.004, 1, { N, m: -0.01 });
        const hA = sts[0].le.clone().add(V(-sts[0].chord * xe, 0, 0)), hB = sts[1].le.clone().add(V(-sts[1].chord * xe, 0, 0));
        const hinge = hA.clone().lerp(hB, 0.5);
        const piv = pivotFor(geo, M.wing, hinge); g.add(piv);
        surf.elevators.push({ piv, axis: new THREE.Vector3().subVectors(hB, hA).normalize(), side });
      } else stabParts.push(loftBand(sts, 0, 1, { N, m: -0.01 }));
    }
    if (!ht.ttail) { const r0 = hst(0); stabParts.push(loftBand([{ ...r0, le: r0.le.clone().add(V(0, 0, -side * 0.6)), v: 0 }, r0], 0, 1, { N, m: -0.01, capEnd: false })); }
  }
  const stab = new THREE.Mesh(mergeGeometries(stabParts), M.wing); stab.name = 'stab'; g.add(stab);
  // T-tail bullet fairing
  if (ht.ttail) {
    const bg = new THREE.SphereGeometry(1, 20, 10); bg.scale(finTip.chord * 0.7, 0.32, 0.32);
    bg.translate(finTip.le.x - finTip.chord * 0.45, finTip.le.y + 0.02, 0);
    g.add(new THREE.Mesh(bg, M.tail));
  }
  const logoLightPos = ht.ttail ? null : V(hx - ht.root * 0.25 - 1.2 * hsw, hy + 0.3, 1.2);
  return { group: g, surf, finTip, tailTip: V(xN - t.L, prof(t.L).yM, 0), logoLightPos, finTop: finTip.le.clone().add(V(-finTip.chord * 0.6, 0.05, 0)) };
}

// ---------------------------------------------------------------- engines
function fanBlades(nB, Rf, hubR, swept, hi, bladeScale = 1) {
  const geos = [];
  const nS = hi ? 8 : 4;
  for (let b = 0; b < nB; b++) {
    const th = (b / nB) * Math.PI * 2;
    const rad = V(0, Math.cos(th), Math.sin(th)), tan = V(0, -Math.sin(th), Math.cos(th));
    const pos = [], idx = [];
    const nC = hi ? 8 : 4;
    for (let i = 0; i <= nS; i++) {
      const u = i / nS, r = lerp(hubR, Rf * 0.985, u);
      const chord = Rf * (0.28 + 0.16 * u) * (1 - 0.10 * u * u) *
        (swept ? 1.08 : 1) * bladeScale;
      const beta = lerp(34, swept ? 68 : 62, u) * DEG;
      const sweepOff = -(swept ? 0.16 : 0.055) * Rf * u * u;
      for (let j = 0; j <= nC; j++) {
        const xi = (j / nC - 0.5) * chord;
        const camber = 0.075 * chord * (1 - Math.pow(2 * j / nC - 1, 2));
        const p = rad.clone().multiplyScalar(r);
        p.x += Math.cos(beta) * xi + sweepOff + 0.018 * Rf * Math.sin(u * Math.PI) * (j / nC - 0.5);
        p.addScaledVector(tan, Math.sin(beta) * xi + camber * (swept ? 1.0 : 0.5));
        pos.push(p.x, p.y, p.z);
      }
    }
    const n = nC + 1;
    for (let i = 0; i < nS; i++) for (let j = 0; j < nC; j++) { const a = i * n + j; idx.push(a, a + n, a + 1, a + 1, a + n, a + n + 1); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array((pos.length / 3) * 2).fill(0), 2));
    g.setIndex(idx); g.computeVertexNormals();
    geos.push(g);
  }
  return mergeGeometries(geos);
}

function turbofanDesign(t, e) {
 const m=String(e.model||'').toUpperCase();
 if(/GE90|GE9X/.test(m))return{family:'GE90',intake:1.18,shoulder:.995,bulge:1.045,aft:1.012,lip:.078,fanAt:.185,stators:38,nozzle:.805,inner:.685,swept:true,scale:1.12,composite:true};
 if(/GENX/.test(m))return{family:'GEnx',intake:1.17,shoulder:.99,bulge:1.034,aft:1.005,lip:.074,fanAt:.18,stators:36,nozzle:.80,inner:.68,swept:true,scale:1.08,composite:true,chevrons:true};
 if(/TRENT XWB/.test(m))return{family:'Trent XWB',intake:1.16,shoulder:.99,bulge:1.032,aft:.998,lip:.076,fanAt:.18,stators:34,nozzle:.80,inner:.675,swept:true,scale:1.08,composite:true};
 if(/TRENT 7000|TRENT 700|TRENT 970|TRENT 895|TRENT 772|TRENT 556/.test(m))return{family:'Trent',intake:1.145,shoulder:.985,bulge:1.026,aft:.992,lip:.072,fanAt:.19,stators:32,nozzle:.795,inner:.67,swept:true,scale:1.04};
 if(/LEAP/.test(m))return{family:'LEAP',intake:1.145,shoulder:.985,bulge:1.027,aft:.997,lip:.074,fanAt:.18,stators:32,nozzle:.80,inner:.675,swept:true,scale:1.09,composite:true};
 if(/CFM56/.test(m))return{family:'CFM56',intake:1.12,shoulder:.98,bulge:1.014,aft:.985,lip:.066,fanAt:.205,stators:28,nozzle:.785,inner:.655,scale:.96};
 if(/CF34/.test(m))return{family:'CF34',intake:1.105,shoulder:.975,bulge:1.008,aft:.976,lip:.060,fanAt:.215,stators:24,nozzle:.775,inner:.64,scale:.92};
 if(/AE3007/.test(m))return{family:'AE3007',intake:1.09,shoulder:.975,bulge:1.012,aft:.972,lip:.058,fanAt:.22,stators:24,nozzle:.77,inner:.635,swept:false,scale:.90};
 if(/BR725|PASSPORT 20|PW306|TFE731|PW535/.test(m))return{family:'business jet',intake:1.105,shoulder:.98,bulge:1.018,aft:.978,lip:.062,fanAt:.21,stators:26,nozzle:.775,inner:.64,swept:false,scale:.92};
 if(/RB211|CF6|PW4000|JT8D|BR715/.test(m))return{family:'classic widebody',intake:1.145,shoulder:.985,bulge:1.028,aft:.994,lip:.071,fanAt:.195,stators:30,nozzle:.80,inner:.67,swept:true,scale:1.04};
 if(/PW1|V2500|V2525/.test(m))return{family:'geared / V2500',intake:1.135,shoulder:.982,bulge:1.022,aft:.99,lip:.070,fanAt:.19,stators:30,nozzle:.79,inner:.66,swept:true,scale:1.04,composite:true};
 return{family:'standard',intake:1.13,shoulder:.98,bulge:1.018,aft:.985,lip:.068,fanAt:.20,stators:28,nozzle:.79,inner:.66,scale:1};
}
function buildTurbofan(t, M, hi) {
  const e = t.engines, style = turbofanDesign(t, e);
  const max8 = t.id === 'B38M';
  const Rm = e.nacD / 2, Rf = e.fan / 2, Ln = e.nacL;
  const seg = hi ? 64 : 24;
  const g = new THREE.Group(); g.name = 'engine';
  const cowlMat = M.cowl;
  const flat = (geo) => {
    if (!e.flatBottom && !max8) return geo;
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) { const y = p.getY(i); const lim = -Rf * 1.04; if (y < lim) p.setY(i, lim + (y - lim) * 0.45); }
    geo.computeVertexNormals();
    return geo;
  };
  // lip (polished)
  const lip = []; for (let i = 0; i <= 14; i++) { const a = -Math.PI/2 + Math.PI*i/14; lip.push([Rf*(1.055+Math.sin(a)*style.lip), Rf*(0.12*Math.cos(a)-0.12)]); }
  g.add(new THREE.Mesh(flat(latheX(lip.reverse(), seg)), M.lip));
  // outer cowl (fixed fan cowl)
  const outer = [[Rf*(1.055+style.lip),-.005*Ln],[Rf*style.intake,-.025*Ln],[Rm*style.shoulder,-.075*Ln],[Rm*style.bulge,-.205*Ln],[Rm*(style.bulge-.008),-.34*Ln],[Rm*style.aft,-.465*Ln]];
  g.add(new THREE.Mesh(flat(latheX(outer.reverse(), seg)), cowlMat));
  // translating reverser sleeve
  const rev = new THREE.Group(); rev.name = 'reverser';
  const sl = [[Rm * 0.99, -0.475 * Ln], [Rm * 0.95, -0.62 * Ln], [Rm * 0.86, -0.76 * Ln], [Rm * 0.8, -0.82 * Ln]];
  rev.add(new THREE.Mesh(flat(latheX(sl.reverse(), seg)), cowlMat));
  const slIn = [[Rm * 0.8, -0.82 * Ln], [Rm * 0.83, -0.65 * Ln], [Rm * 0.9, -0.5 * Ln]];
  rev.add(new THREE.Mesh(latheX(slIn, seg), M.liner));
  // cascade (visible when deployed)
  const casc = new THREE.Mesh(latheX([[Rm * 0.97, -0.475 * Ln], [Rm * 0.97, -0.58 * Ln]], seg), M.dark);
  casc.name = 'cascade'; g.add(casc);
  g.add(rev);
  // chevrons
  if (e.chevrons || style.chevrons) {
    const nc = style.family === 'GEnx' ? 18 : 16, cg = [];
    for (let i = 0; i < nc; i++) {
      const a0 = (i / nc) * Math.PI * 2, a1 = ((i + 1) / nc) * Math.PI * 2, am = (a0 + a1) / 2;
      const r = Rm * 0.8, x = -0.82 * Ln;
      const P = (a, rr, xx) => [xx, Math.cos(a) * rr, Math.sin(a) * rr];
      const tri = [...P(a0, r, x), ...P(a1, r, x), ...P(am, r * 0.94, x - Ln * 0.07)];
      const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.Float32BufferAttribute(tri, 3));
      gg.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0.5, 1], 2)); gg.computeVertexNormals(); cg.push(gg);
    }
    const cm = new THREE.Mesh(mergeGeometries(cg), std('chevron', { color: cowlMat.color, metalness: 0.3, roughness: 0.35, side: THREE.DoubleSide }));
    rev.add(cm);
  }
  // Deep acoustic intake liner and fine internal joints.
  g.add(new THREE.Mesh(latheX([[Rf*1.005,-.025*Ln],[Rf*.99,-.075*Ln],[Rf*.955,-.155*Ln],[Rf*.94,-.245*Ln]],seg),M.liner));
  for(const u of [.07,.12,.17,.215]){const q=new THREE.Mesh(new THREE.TorusGeometry(Rf*(.94-(u-.07)*.15),Math.max(.004,Rf*.0045),5,hi?56:28),M.dark);q.rotation.y=Math.PI/2;q.position.x=-u*Ln;g.add(q);}
  // fan (rotating group)
  const fan = new THREE.Group(); fan.name = 'fan';
  fan.position.x = -style.fanAt * Ln;
  const swept = !!style.swept || /LEAP|GEnx|GE90|XWB|PW1/.test(e.model || '');
  const blades = new THREE.Mesh(fanBlades(hi ? e.blades : Math.min(e.blades,12),Rf,Rf*.31,swept,hi,style.scale),style.composite?M.bladeComp:M.bladeTi);
  fan.add(blades);
  const spin = []; const sl0 = Rf * 0.62;
  for (let i = 0; i <= 12; i++) { const u = i / 12; spin.push([Rf * 0.33 * Math.sin((u * Math.PI) / 2) ** 0.8, sl0 * (1 - u)]); }
  spin.push([Rf * 0.34, -Rf * 0.15]);
  fan.add(new THREE.Mesh(latheX(spin.reverse().map(([r, x]) => [r, x]).reverse(), seg), M.spinner));
  g.add(fan);
  const stators = new THREE.Mesh(fanBlades(hi?style.stators:Math.max(12,Math.round(style.stators*.55)),Rf*.77,Rf*.37,true,hi,.44),M.core);
  stators.position.x=-.345*Ln; stators.name='outletGuideVanes'; g.add(stators);
  // dark fan case behind blades (blocks view through)
  g.add(new THREE.Mesh(latheX([[Rf * 0.995, -0.2 * Ln], [Rf * 0.98, -0.3 * Ln], [Rm * 0.9, -0.5 * Ln]], seg), M.dark));
  // OGV ring & core cowl
  g.add(new THREE.Mesh(latheX([[Rf * 0.4, -0.26 * Ln], [Rm * 0.56, -0.46 * Ln], [Rm * 0.54, -0.72 * Ln], [Rm * 0.44, -0.94 * Ln], [Rm * 0.36, -1.02 * Ln]].reverse(), seg), M.core));
  g.add(new THREE.Mesh(latheX([[Rf * 0.34, -0.22 * Ln], [Rf * 0.4, -0.27 * Ln]].reverse(), seg), M.dark));
  // core nozzle + plug
  g.add(new THREE.Mesh(latheX([[Rm * 0.34, -1.0 * Ln], [Rm * 0.3, -1.06 * Ln]], seg), M.exhaust));
  g.add(new THREE.Mesh(latheX([[Rm * 0.29, -0.98 * Ln], [Rm * 0.24, -1.08 * Ln], [Rm * 0.12, -1.18 * Ln], [0.02, -1.24 * Ln]].reverse(), seg), M.exhaust));
  g.add(new THREE.Mesh(latheX([[Rm * 0.3, -0.98 * Ln], [0.02, -0.99 * Ln]], seg), M.dark));
  g.add(new THREE.Mesh(latheX([[Rm*style.nozzle,-.785*Ln],[Rm*(style.nozzle-.018),-.845*Ln],[Rm*style.inner,-.90*Ln]].reverse(),seg),M.exhaust));
  const nozzleLip=new THREE.Mesh(new THREE.TorusGeometry(Rm*style.nozzle,Math.max(.01,Rm*.012),6,hi?64:32),M.exhaust);
  nozzleLip.rotation.y=Math.PI/2;nozzleLip.position.x=-.83*Ln;nozzleLip.name='bypassNozzleLip';g.add(nozzleLip);
  // fan blur disc (opacity driven by N1)
  const blur = new THREE.Mesh(new THREE.RingGeometry(Rf * 0.34, Rf * 0.99, seg), M.blur.clone());
  blur.rotation.y = Math.PI / 2; blur.position.x = -0.2 * Ln + 0.02; blur.name = 'fanBlur'; blur.material.opacity = 0; g.add(blur);
  return { group: g, fan, rev, casc, blur, Rm, Ln, family: style.family };
}

function buildTurboprop(t, M, hi, side) {
  const e = t.engines;
  const Rm = e.nacD / 2, Ln = e.nacL;
  const seg = hi ? 40 : 14;
  const g = new THREE.Group(); g.name = 'engine';
  // nacelle body: front spinner area -> top cowl -> long aft section containing gear
  const k = Ln / 7.4; // nacelle stations scale with nacelle length (Q400 = 7.4 m)
  const model = String(e.model || '').toUpperCase();
  const largeTurboprop = /PW150|AE 2100|CT7/.test(model), compactTurboprop = /PT6|PW127|PT6E/.test(model);
  const prof = [[Rm*.40,-.025*Ln],[Rm*.70,-.055*Ln],[Rm*.91,-.13*Ln],[Rm*1.015,-.25*Ln],[Rm*(largeTurboprop?1.06:1.035),-.43*Ln],[Rm*1.025,-.60*Ln],[Rm*.97,-.77*Ln],[Rm*.78,-.92*Ln],[Rm*.38,-Ln]];
  const nac = latheX(prof.reverse(), seg);
  // make nacelle taller (oval) & intake scoop below
  const p = nac.attributes.position;
  for (let i = 0; i < p.count; i++) { const y=p.getY(i); p.setY(i,y*(compactTurboprop?(y<0?1.20:1.10):(y<0?1.30:1.13))); }
  nac.computeVertexNormals();
  g.add(new THREE.Mesh(nac, M.cowl));
  const scoop = new THREE.SphereGeometry(1, 16, 10); scoop.scale(0.9 * k, 0.22 * Math.min(1, Rm / 0.6), 0.32 * Math.min(1, Rm / 0.6)); scoop.translate(-1.1 * k, -Rm * 1.1, 0);
  const scoopHole = new THREE.CircleGeometry(0.2, 12); scoopHole.rotateY(Math.PI / 2); scoopHole.scale(1, 0.6, 1); scoopHole.scale(Math.min(1, Rm / 0.6), Math.min(1, Rm / 0.6), 1); scoopHole.translate(-0.25 * k, -Rm * 1.1, 0);
  g.add(new THREE.Mesh(scoopHole, M.dark));
  // exhaust stub (outboard side)
  const ex = latheX([[0.18, 0], [0.2, -0.5]], 12); ex.rotateY(side * 0.6); ex.translate(-2.6 * k, Rm * 0.2, side * Rm * 0.9);
  g.add(new THREE.Mesh(ex, M.exhaust));
  // propeller
  const prop = new THREE.Group(); prop.name = 'prop';
  const R = e.propD / 2;
  const blades = [];
  for (let b = 0; b < e.blades; b++) {
    const th = (b / e.blades) * Math.PI * 2;
    const rad = V(0, Math.cos(th), Math.sin(th)), tan = V(0, -Math.sin(th), Math.cos(th));
    const pos = [], idx = []; const nS = 8, nC = 4;
    for (let i = 0; i <= nS; i++) {
      const u = i / nS, r = lerp(Math.min(0.3, R * 0.2), R, u);
      const chord = lerp(0.24, 0.34, Math.sin(u * Math.PI * 0.7)) * (1 - 0.6 * u * u) * clamp(e.propD / 4.11, 0.55, 1.1);
      const beta = lerp(55, 18, u) * DEG;
      const sweepT = 0.25 * u * u * u;
      for (let j = 0; j <= nC; j++) {
        const xi = (j / nC - 0.5) * chord;
        const q = rad.clone().multiplyScalar(r);
        q.x += Math.sin(beta) * xi;
        q.addScaledVector(tan, Math.cos(beta) * xi - sweepT);
        pos.push(q.x, q.y, q.z);
      }
    }
    const n = nC + 1;
    for (let i = 0; i < nS; i++) for (let j = 0; j < nC; j++) { const a = i * n + j; idx.push(a, a + n, a + 1, a + 1, a + n, a + n + 1); }
    const bg = new THREE.BufferGeometry(); bg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    bg.setAttribute('uv', new THREE.Float32BufferAttribute(new Array((pos.length / 3) * 2).fill(0), 2));
    bg.setIndex(idx); bg.computeVertexNormals(); blades.push(bg);
  }
  const bm = new THREE.Mesh(mergeGeometries(blades), M.propBlade); prop.add(bm);
  const sp = []; for (let i = 0; i <= 12; i++) { const u = i / 12; sp.push([0.42 * Rm * Math.sin((u * Math.PI) / 2) ** 0.7, 1.0 - u * 1.25]); }
  prop.add(new THREE.Mesh(latheX(sp, seg), M.cowlGrey));
  const hubRing=new THREE.Mesh(new THREE.TorusGeometry(Rm*.40,Rm*.035,8,seg),M.chrome);hubRing.rotation.y=Math.PI/2;hubRing.position.x=.13;prop.add(hubRing);
  for(let i=0;i<8;i++){const a=i/8*Math.PI*2,bolt=new THREE.Mesh(new THREE.SphereGeometry(Math.max(.012,Rm*.018),6,5),M.dark);bolt.position.set(.035,Math.cos(a)*Rm*.34,Math.sin(a)*Rm*.34);prop.add(bolt);}
  prop.position.x = 0;
  g.add(prop);
  const blur = new THREE.Mesh(new THREE.CircleGeometry(R, 48), M.blur.clone());
  blur.rotation.y = Math.PI / 2; blur.position.x = 0.05; blur.material.opacity = 0; g.add(blur);
  return { group: g, prop, blur, Rm, Ln, bladeMesh: bm };
}

// ---------------------------------------------------------------- landing gear
const WHEEL_BASE_GEOMETRY = new Map();
const WHEEL_HARDWARE_GEOMETRY = new Map();

function wheelGeometryKey(rw, ww, suffix = '') {
  return rw.toFixed(5) + ':' + ww.toFixed(5) + ':' + suffix;
}
function wheelBaseGeometry(rw, ww, hi) {
  const key = wheelGeometryKey(rw, ww, hi ? 'hi' : 'lo');
  if (WHEEL_BASE_GEOMETRY.has(key)) return WHEEL_BASE_GEOMETRY.get(key);
  const tire = tireGeometry(rw, ww, hi ? 32 : 12);
  const hub = new THREE.CylinderGeometry(rw * 0.62, rw * 0.62, ww * 0.82, hi ? 24 : 10);
  hub.rotateX(Math.PI / 2);
  const pack = { tire, hub };
  WHEEL_BASE_GEOMETRY.set(key, pack);
  return pack;
}
function wheelHardwareGeometry(rw, ww) {
  const key = wheelGeometryKey(rw, ww, 'brakes');
  if (WHEEL_HARDWARE_GEOMETRY.has(key)) return WHEEL_HARDWARE_GEOMETRY.get(key);
  const cap = new THREE.CylinderGeometry(rw * 0.22, rw * 0.28, ww * 0.9, 12);
  cap.rotateX(Math.PI / 2);

  // One cached brake pack is shared by every wheel of the same dimensions.
  // Dual-face rotor, cooling-slot, caliper and hub-bolt geometry is merged by
  // material so bogies do not multiply tiny meshes or rebuild identical parts.
  const rotorParts = [], ventParts = [], caliperParts = [], boltParts = [];
  const rotorThickness = Math.max(0.035, ww * 0.12);
  for (const side of [-1, 1]) {
    const rotor = new THREE.CylinderGeometry(rw * 0.82, rw * 0.82, rotorThickness, 32);
    rotor.rotateX(Math.PI / 2);
    rotor.translate(0, 0, side * ww * 0.22);
    rotorParts.push(rotor);

    const lip = new THREE.TorusGeometry(rw * 0.74, Math.max(0.018, rw * 0.024), 7, 32);
    lip.translate(0, 0, side * (ww * 0.22 + rotorThickness * 0.52));
    rotorParts.push(lip);

    for (let i = 0; i < 12; i++) {
      const a = i / 12 * Math.PI * 2;
      const slot = new THREE.BoxGeometry(rw * 0.13, rw * 0.036, Math.max(0.012, rotorThickness * 0.28));
      slot.rotateZ(a);
      slot.translate(Math.cos(a) * rw * 0.67, Math.sin(a) * rw * 0.67, side * ww * 0.22);
      ventParts.push(slot);
    }

    const caliper = new THREE.BoxGeometry(rw * 0.28, rw * 0.44, rotorThickness * 1.9);
    caliper.translate(-rw * 0.55, rw * 0.3, side * ww * 0.22);
    caliperParts.push(caliper);

    for (let i = 0; i < 10; i++) {
      const a = i / 10 * Math.PI * 2;
      const bolt = new THREE.CylinderGeometry(0.02, 0.02, Math.max(0.03, ww * 0.08), 6);
      bolt.rotateX(Math.PI / 2);
      bolt.translate(Math.cos(a) * rw * 0.4, Math.sin(a) * rw * 0.4, side * ww * 0.405);
      boltParts.push(bolt);
    }
  }
  const pack = {
    cap,
    rotors: mergeGeometries(rotorParts),
    vents: mergeGeometries(ventParts),
    calipers: mergeGeometries(caliperParts),
    bolts: mergeGeometries(boltParts),
  };
  WHEEL_HARDWARE_GEOMETRY.set(key, pack);
  return pack;
}

function buildWheel(rw, ww, M, hi) {
  const g = new THREE.Group(); g.name = 'wheel';
  const base = wheelBaseGeometry(rw, ww, hi);
  g.add(new THREE.Mesh(base.tire, M.tire));
  g.add(new THREE.Mesh(base.hub, M.hub));
  if (hi) {
    const detail = wheelHardwareGeometry(rw, ww);
    g.add(new THREE.Mesh(detail.cap, M.chrome));
    const rotors = new THREE.Mesh(detail.rotors, M.chrome);
    rotors.name = 'brakeRotors';
    g.add(rotors);
    const vents = new THREE.Mesh(detail.vents, M.dark);
    vents.name = 'brakeCoolingSlots';
    g.add(vents);
    const calipers = new THREE.Mesh(detail.calipers, M.gear);
    calipers.name = 'brakeCalipers';
    g.add(calipers);
    g.add(new THREE.Mesh(detail.bolts, M.chrome));
  }
  return g;
}

// gear leg: origin at pivot. opts: { len, rw, ww, n (2|4|6), axleHalf, bogieL, nose, side }
function buildGearLeg(o, M, hi) {
  const g = new THREE.Group();
  const s = o.rw; // scale reference
  const rS = Math.max(0.09, s * 0.22);
  const upLen = o.len * 0.62;
  // main strut cylinder
  const strut = new THREE.Mesh(new THREE.CylinderGeometry(rS, rS * 1.1, upLen, 16), M.gear);
  strut.position.y = -upLen / 2; g.add(strut);
  const piston = new THREE.Group(); piston.name = 'piston';
  piston.position.y = -o.len; // axle level (bottom) relative to pivot
  const pLen = o.len * 0.5;
  const pm = new THREE.Mesh(new THREE.CylinderGeometry(rS * 0.72, rS * 0.72, pLen, 14), M.chrome);
  pm.position.y = pLen / 2; piston.add(pm);
  // torque links (scissor)
  if (hi) {
    const a = V(rS * 1.2, o.len - upLen + 0.05 - o.len, 0), mid = V(rS * 3.0, (o.len - upLen - o.len) * 0.5 + 0.0, 0);
    const link1 = new THREE.Mesh(geomBetween(V(rS, pLen * 0.95, 0), V(rS * 2.6, pLen * 0.5, 0), 0.035, 6), M.gear);
    const link2 = new THREE.Mesh(geomBetween(V(rS * 2.6, pLen * 0.5, 0), V(rS, 0.12, 0), 0.035, 6), M.gear);
    void a; void mid;
    piston.add(link1, link2);
  }
  const wheels = [];
  const wheelsG = new THREE.Group(); wheelsG.name = 'wheels'; piston.add(wheelsG);
  const axle = (x, y) => {
    const ag = new THREE.CylinderGeometry(0.06, 0.06, o.axleHalf * 2 + o.ww, 8); ag.rotateX(Math.PI / 2); ag.translate(x, y, 0);
    wheelsG.add(new THREE.Mesh(ag, M.gear));
    for (const zz of [-o.axleHalf, o.axleHalf]) { const w = buildWheel(o.rw, o.ww, M, hi); w.position.set(x, y, zz); wheelsG.add(w); wheels.push(w); }
  };
  let bogie = null;
  if (o.n === 1) { const w = buildWheel(o.rw, o.ww, M, hi); wheelsG.add(w); wheels.push(w); const ag = new THREE.CylinderGeometry(0.035, 0.035, o.ww * 1.2, 8); ag.rotateX(Math.PI / 2); wheelsG.add(new THREE.Mesh(ag, M.gear)); }
  else if (o.n === 2) axle(0, 0);
  else {
    bogie = new THREE.Group(); bogie.name = 'bogie'; wheelsG.add(bogie);
    const beam = new THREE.Mesh(new THREE.BoxGeometry(o.bogieL + 0.4, 0.22, 0.24), M.gear); bogie.add(beam);
    const xs = o.n === 4 ? [o.bogieL / 2, -o.bogieL / 2] : [o.bogieL / 2, 0, -o.bogieL / 2];
    const save = wheelsG;
    for (const x of xs) {
      const ag = new THREE.CylinderGeometry(0.07, 0.07, o.axleHalf * 2 + o.ww, 8); ag.rotateX(Math.PI / 2); ag.translate(x, 0, 0);
      bogie.add(new THREE.Mesh(ag, M.gear));
      for (const zz of [-o.axleHalf, o.axleHalf]) { const w = buildWheel(o.rw, o.ww, M, hi); w.position.set(x, 0, zz); bogie.add(w); wheels.push(w); }
    }
    void save;
  }
  g.add(piston);
  // side/drag brace
  if (!o.nose && hi) {
    const br = new THREE.Mesh(geomBetween(V(0, -upLen * 0.85, 0), V(0, -0.05, -o.side * o.len * 0.55), 0.05, 8), M.gear);
    g.add(br);
  }
  if (o.nose && hi) {
    const br = new THREE.Mesh(geomBetween(V(0, -upLen * 0.8, 0), V(o.len * 0.55, -0.05, 0), 0.045, 8), M.gear);
    g.add(br);
    // steering collar
    const col = new THREE.Mesh(new THREE.CylinderGeometry(rS * 1.5, rS * 1.5, 0.12, 14), M.gear); col.position.y = -upLen * 0.92; g.add(col);
  }
  // gear-leg door (strut-mounted)
  if (!o.nose && !o.noDoor) {
    const dw = o.len * 0.8, dh = Math.max(0.9, o.rw * 2.2);
    const dg = new THREE.BoxGeometry(dh, dw, 0.04); dg.translate(0, -dw / 2 - 0.1, o.side * (o.axleHalf + o.ww * 0.9));
    const dm = new THREE.Mesh(dg, M.belly); g.add(dm);
  }
  return { group: g, piston, wheels, bogie, len: o.len };
}

// ---------------------------------------------------------------- template
const templates = new Map();

// Model-specific external sensor and service-panel locations. These profiles
// intentionally describe fuselage details only; wing planforms and wingtip
// geometry continue to come from the unchanged aircraft type definitions.
const AIRFRAME_DETAIL_PROFILES = Object.freeze({
  A318: { radome: 1.35, ports: [0.19, 0.235, 0.28], antennas: [0.16, 0.54, 0.76], hatches: [0.48, 0.68], wipers: true },
  A319: { radome: 1.4, ports: [0.19, 0.235, 0.28], antennas: [0.16, 0.54, 0.76], hatches: [0.48, 0.68], wipers: true },
  A320: { radome: 1.42, ports: [0.19, 0.235, 0.28], antennas: [0.16, 0.54, 0.76], hatches: [0.48, 0.68], wipers: true },
  A20N: { radome: 1.45, ports: [0.19, 0.235, 0.28], antennas: [0.15, 0.55, 0.77], hatches: [0.48, 0.69], wipers: true },
  A21N: { radome: 1.55, ports: [0.19, 0.235, 0.28], antennas: [0.15, 0.56, 0.78], hatches: [0.5, 0.7], wipers: true },
  A332: { radome: 1.8, ports: [0.16, 0.205, 0.25], antennas: [0.13, 0.48, 0.72, 0.84], hatches: [0.44, 0.67, 0.82], wipers: true },
  A333: { radome: 1.8, ports: [0.16, 0.205, 0.25], antennas: [0.13, 0.48, 0.72, 0.84], hatches: [0.44, 0.67, 0.82], wipers: true },
  A339: { radome: 1.85, ports: [0.16, 0.205, 0.25], antennas: [0.13, 0.49, 0.73, 0.85], hatches: [0.44, 0.68, 0.83], wipers: true },
  A343: { radome: 1.82, ports: [0.16, 0.205, 0.25], antennas: [0.13, 0.47, 0.72, 0.84], hatches: [0.43, 0.66, 0.82], wipers: true },
  A346: { radome: 1.9, ports: [0.16, 0.205, 0.25], antennas: [0.13, 0.47, 0.72, 0.84], hatches: [0.43, 0.66, 0.82], wipers: true },
  A359: { radome: 1.72, ports: [0.17, 0.215, 0.26], antennas: [0.12, 0.48, 0.72, 0.84], hatches: [0.45, 0.68, 0.83], wipers: true },
  A35K: { radome: 1.76, ports: [0.17, 0.215, 0.26], antennas: [0.12, 0.48, 0.72, 0.84], hatches: [0.45, 0.68, 0.83], wipers: true },
  A388: { radome: 2.1, ports: [0.16, 0.21, 0.26], antennas: [0.11, 0.38, 0.59, 0.79, 0.88], hatches: [0.43, 0.65, 0.82], wipers: true },
  B736: { radome: 1.35, ports: [0.2, 0.245, 0.29], antennas: [0.16, 0.52, 0.76], hatches: [0.48, 0.69], wipers: true },
  B737: { radome: 1.4, ports: [0.2, 0.245, 0.29], antennas: [0.16, 0.52, 0.76], hatches: [0.48, 0.69], wipers: true },
  B738: { radome: 1.45, ports: [0.2, 0.245, 0.29], antennas: [0.16, 0.53, 0.77], hatches: [0.48, 0.7], wipers: true },
  B38M: { radome: 1.5, ports: [0.2, 0.245, 0.29], antennas: [0.16, 0.53, 0.77], hatches: [0.48, 0.7], wipers: true },
  B752: { radome: 1.7, ports: [0.17, 0.215, 0.26], antennas: [0.13, 0.49, 0.74, 0.85], hatches: [0.45, 0.68, 0.82], wipers: true },
  B763: { radome: 1.82, ports: [0.17, 0.215, 0.26], antennas: [0.12, 0.48, 0.73, 0.85], hatches: [0.44, 0.68, 0.83], wipers: true },
  B772: { radome: 1.95, ports: [0.17, 0.215, 0.26], antennas: [0.12, 0.48, 0.74, 0.86], hatches: [0.45, 0.68, 0.84], wipers: true },
  B77W: { radome: 2.0, ports: [0.17, 0.215, 0.26], antennas: [0.12, 0.48, 0.74, 0.86], hatches: [0.45, 0.68, 0.84], wipers: true },
  B788: { radome: 1.82, ports: [0.18, 0.225, 0.27], antennas: [0.12, 0.47, 0.72, 0.85], hatches: [0.45, 0.68, 0.83], wipers: true },
  B789: { radome: 1.86, ports: [0.18, 0.225, 0.27], antennas: [0.12, 0.47, 0.72, 0.85], hatches: [0.45, 0.68, 0.83], wipers: true },
  B78X: { radome: 1.9, ports: [0.18, 0.225, 0.27], antennas: [0.12, 0.47, 0.72, 0.85], hatches: [0.45, 0.68, 0.83], wipers: true },
  E175: { radome: 1.18, ports: [0.2, 0.25, 0.3], antennas: [0.15, 0.55, 0.78], hatches: [0.48, 0.7], wipers: true },
  E190: { radome: 1.24, ports: [0.2, 0.25, 0.3], antennas: [0.15, 0.55, 0.78], hatches: [0.48, 0.7], wipers: true },
  E290: { radome: 1.3, ports: [0.2, 0.25, 0.3], antennas: [0.15, 0.56, 0.79], hatches: [0.49, 0.71], wipers: true },
  CRJ9: { radome: 1.15, ports: [0.2, 0.25, 0.3], antennas: [0.16, 0.56, 0.78], hatches: [0.47, 0.7], wipers: true },
  DH8D: { radome: 1.32, ports: [0.18, 0.23, 0.28], antennas: [0.13, 0.48, 0.73], hatches: [0.46, 0.7], wipers: true },
  AT76: { radome: 1.24, ports: [0.18, 0.23, 0.28], antennas: [0.14, 0.48, 0.73], hatches: [0.46, 0.7], wipers: true },
  SF34: { radome: 1.1, ports: [0.18, 0.23, 0.28], antennas: [0.12, 0.5, 0.74], hatches: [0.45, 0.69], wipers: true },
  S2000: { radome: 1.18, ports: [0.18, 0.23, 0.28], antennas: [0.12, 0.5, 0.74], hatches: [0.45, 0.69], wipers: true },
  C172: { radome: null, ports: [0.16, 0.2], antennas: [0.4, 0.78], hatches: [0.55], wipers: false },
  C208: { radome: null, ports: [0.16, 0.2, 0.25], antennas: [0.34, 0.66, 0.82], hatches: [0.5, 0.7], wipers: false },
  PC12: { radome: null, ports: [0.16, 0.21, 0.26], antennas: [0.33, 0.65, 0.82], hatches: [0.5, 0.7], wipers: false },
  SR22: { radome: null, ports: [0.15, 0.2], antennas: [0.42, 0.78], hatches: [0.55], wipers: false },
});

function buildAirframeSensorDetails(type, root, profile, xN, materials) {
  const spec = AIRFRAME_DETAIL_PROFILES[type.id] || {};
  const detail = new THREE.Group();
  detail.name = 'airframe-sensors';

  const makeInstances = (name, geometry, material, entries) => {
    if (!entries.length) { geometry.dispose(); return; }
    const mesh = new THREE.InstancedMesh(geometry, material, entries.length);
    mesh.name = name;
    const object = new THREE.Object3D();
    const up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      object.position.copy(entry.position);
      if (entry.normal) object.quaternion.setFromUnitVectors(up, entry.normal);
      else object.quaternion.identity();
      object.scale.copy(entry.scale || new THREE.Vector3(1, 1, 1));
      object.updateMatrix();
      mesh.setMatrixAt(i, object.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    detail.add(mesh);
  };

  // Elliptical radome seam: the cross-section follows the nose profile for
  // each aircraft's own diameter rather than using a shared round fuselage.
  if (Number.isFinite(spec.radome)) {
    const station = clamp(spec.radome, 0.5, type.nose.len * type.D + 4);
    const section = profile(station);
    const halfH = Math.max(0.16, (section.yT - section.yB) * 0.5);
    const radius = Math.max(0.14, Math.min(section.hw, halfH) * 0.9);
    const seam = new THREE.Mesh(
      new THREE.TorusGeometry(radius, Math.max(0.009, type.D * 0.0022), 5, 40),
      materials.dark
    );
    seam.rotation.y = Math.PI / 2;
    seam.scale.set(section.hw / radius, halfH / radius, 1);
    seam.position.set(xN - station, section.yM, 0);
    seam.name = 'radome-seam';
    detail.add(seam);
  }

  // Paired static pressure ports are set flush with each fuselage side. Their
  // rims catch light while the dark centers remain legible up close.
  const ports = [];
  for (const stationRatio of (spec.ports || [0.2, 0.24])) {
    const station = clamp(type.L * stationRatio, type.D * 0.9, type.L - type.tail.len * type.D - 1);
    for (const side of [-1, 1]) {
      const angle = side > 0 ? Math.PI / 2 : Math.PI * 1.5;
      const position = fusPoint(profile, xN, station, angle, 1.006);
      const normal = new THREE.Vector3(0, Math.cos(angle), Math.sin(angle));
      ports.push({ position, normal, scale: new THREE.Vector3(0.09, 0.055, 0.025) });
    }
  }
  makeInstances('static-pressure-ports', new THREE.SphereGeometry(1, 10, 7), materials.dark, ports);

  // Small service-panel covers along the lower fuselage are instanced as one
  // batch. They are deliberately subtle so the aircraft paint remains dominant.
  const hatches = [];
  for (const stationRatio of (spec.hatches || [0.48, 0.68])) {
    const station = clamp(type.L * stationRatio, type.D * 1.5, type.L - type.tail.len * type.D - 1);
    const position = fusPoint(profile, xN, station, Math.PI, 1.006);
    hatches.push({
      position,
      normal: new THREE.Vector3(0, -1, 0),
      scale: new THREE.Vector3(Math.max(0.12, type.D * 0.045), Math.max(0.12, type.D * 0.03), 0.025),
    });
  }
  makeInstances('lower-service-panel-covers', new THREE.SphereGeometry(1, 10, 6), materials.chrome, hatches);

  // Low-profile antenna fairings on the crown follow individual fuselage lengths.
  const antennas = [];
  for (const stationRatio of (spec.antennas || [0.16, 0.54, 0.76])) {
    const station = clamp(type.L * stationRatio, type.D * 1.6, type.L - type.tail.len * type.D - 1);
    const section = profile(station);
    const position = fusPoint(profile, xN, station, 0, 1.004);
    position.y += 0.055;
    antennas.push({
      position,
      normal: new THREE.Vector3(0, 1, 0),
      scale: new THREE.Vector3(type.D * 0.12, Math.max(0.065, type.D * 0.035), Math.max(0.08, type.D * 0.07)),
    });
    void section;
  }
  makeInstances('antenna-fairings', new THREE.SphereGeometry(1, 12, 8), materials.belly, antennas);

  // Classic twin wipers sit at the windshield lower edge. These are not
  // generated on high-wing/GA aircraft with a different windshield layout.
  if (spec.wipers) {
    const station = clamp(type.D * 0.58, 0.9, type.nose.len * type.D + 2.2);
    const section = profile(station);
    const wiperGeometry = new THREE.BoxGeometry(0.055, 0.035, Math.max(0.42, type.D * 0.24));
    for (const side of [-1, 1]) {
      const wiper = new THREE.Mesh(wiperGeometry, materials.dark);
      wiper.position.set(xN - station - 0.03, section.yT - 0.12, side * Math.max(0.12, section.hw * 0.22));
      wiper.rotation.x = side * 0.12;
      wiper.name = 'windshield-wiper';
      detail.add(wiper);
    }
  }

  root.add(detail);
  return detail;
}

function buildTemplate(typeId, airlineId, hi, wingtipOverride = null) {
  const baseType = TYPES[typeId];
  // The selector uses a friendly alias for the MAX Advanced Technology
  // winglet; geometry is built with the canonical scimitar profile.
  const resolvedWingtip = wingtipOverride === 'maxAT' ? 'scimitar' : wingtipOverride;
  const t = resolvedWingtip
    ? { ...baseType, wingtip: resolvedWingtip, wingtipH: wingtipHeightFor(typeId, resolvedWingtip, baseType) }
    : baseType;
  const al = AIRLINES.find((a) => a.id === airlineId) || AIRLINES[0];
  const M = materials(t, al);
  const root = new THREE.Group(); root.name = typeId;
  const prof = fuselageProfile(t);
  const gr = t.gear;
  const xNG = gr.wb * (t.cat === 'ga' ? 0.8 : 0.92), xN = xNG + gr.noseS, xMG = xNG - gr.wb;
  const R = t.D / 2, Hh = t.H / 2;
  const segA = hi ? 72 : 24;
  const info = { t, al, xN, xNG, xMG, prof, gearH: gr.gearH, lights: [] };

  // --- fuselage (split for 747 visor)
  const noseDoor = t.doors.find((d) => d.kind === 'nose');
  const visorS = 5.6;
  const fusMain = new THREE.Mesh(fuselageGeometry(t, prof, xN, noseDoor ? visorS : 0, t.L, segA), M.fus); fusMain.name = 'fuselage';
  root.add(fusMain);
  let visor = null;
  if (noseDoor) {
    const pv = prof(visorS);
    visor = new THREE.Group(); visor.name = 'visor';
    visor.position.set(xN - visorS, pv.yT - 0.35, 0);
    const vg = fuselageGeometry(t, prof, xN, 0, visorS, segA); vg.translate(-(xN - visorS), -(pv.yT - 0.35), 0);
    visor.add(new THREE.Mesh(vg, M.fus));
    root.add(visor);
    // dark cargo opening behind visor
    const hole = new THREE.Mesh(new THREE.CircleGeometry(1, 32), M.hole); hole.scale.set(pv.hw * 0.92, (pv.yT - pv.yB) * 0.42, 1);
    hole.rotation.y = Math.PI / 2; hole.position.set(xN - visorS - 0.05, pv.yM - 0.4, 0); root.add(hole);
  }
  // belly fairing
  if (!t.highWing) {
    const wingRootS = t.wingS * t.L;
    const bf = new THREE.SphereGeometry(1, hi ? 40 : 14, hi ? 18 : 8);
    bf.scale(t.rootChord * 0.95 + R * 0.4, Hh * 0.36, R * 0.93);
    bf.translate(xN - wingRootS - t.rootChord * 0.45, -Hh * 0.7, 0);
    const bm = new THREE.Mesh(bf, M.belly); bm.name = 'bellyFairing'; root.add(bm);
  } else {
    // dorsal wing fairing & gear sponson-free belly for high wing
    const df = new THREE.SphereGeometry(1, 30, 12); df.scale(t.rootChord * 0.85, 0.45, R * 0.75);
    df.translate(xN - t.wingS * t.L - t.rootChord * 0.45, Hh * 0.88, 0); root.add(new THREE.Mesh(df, M.belly));
  }
  // main gear sponsons (ATR / Twin Otter style) and wing struts
  if (gr.type === 'sponson' && !gr.spring) {
    for (const sd of [-1, 1]) {
      const sp = new THREE.SphereGeometry(1, hi ? 28 : 10, hi ? 12 : 6);
      const sS = xN - (xNG - gr.wb); const pr = prof(sS);
      sp.scale(Math.max(2.2, gr.wheelD * 2.6), Math.max(0.35, Hh * 0.28), Math.max(0.3, gr.track / 2 - pr.hw * 0.7));
      sp.translate(xNG - gr.wb, pr.yB + Hh * 0.22, sd * pr.hw * 0.75);
      root.add(new THREE.Mesh(sp, M.belly));
    }
  }
  // antenna & probes (hi only)
  if (hi) {
    const ant = new THREE.BoxGeometry(0.35, 0.28, 0.04); ant.translate(xN - t.L * 0.3, prof(t.L * 0.3).yT + 0.13, 0); root.add(new THREE.Mesh(ant, M.dark));
    const ant2 = new THREE.BoxGeometry(0.3, 0.22, 0.04); ant2.translate(xN - t.L * 0.55, prof(t.L * 0.55).yB - 0.1, 0); root.add(new THREE.Mesh(ant2, M.dark));
    for (const sd of [1, -1]) {
      const pp = new THREE.CylinderGeometry(0.015, 0.02, 0.22, 6); pp.rotateX(Math.PI / 2 * sd); const ps = t.nose.len * t.D * 0.75; const pr = prof(ps);
      pp.translate(xN - ps, pr.yM + 0.25, sd * (pr.hw + 0.1)); root.add(new THREE.Mesh(pp, M.chrome));
    }
    // APU exhaust
    const apu = new THREE.Mesh(new THREE.CircleGeometry(0.12, 12), M.exhaust); apu.rotation.y = -Math.PI / 2; apu.position.set(xN - t.L + 0.01, prof(t.L).yM, 0); root.add(apu);
    buildAirframeSensorDetails(t, root, prof, xN, M);
  }

  // --- wings
  const wR = buildWing(t, M, xN, 1, hi), wL = buildWing(t, M, xN, -1, hi);
  root.add(wR.group, wL.group);
  info.surfaces = { flaps: [...wR.surfaces.flaps, ...wL.surfaces.flaps], slats: [...wR.surfaces.slats, ...wL.surfaces.slats], ailerons: [...wR.surfaces.ailerons, ...wL.surfaces.ailerons], spoilers: [...wR.surfaces.spoilers, ...wL.surfaces.spoilers] };
  // wing struts (Twin Otter)
  if (t.struts) for (const w of [wL, wR]) {
    const st = w.pf.st(t.struts.eta || 0.42);
    const top = st.le.clone().add(V(-st.chord * 0.35, -st.tc * st.chord * 0.4, 0));
    const sS = t.wingS * t.L + st.chord * 0.35; const pr = prof(sS);
    const bot = V(top.x, pr.yB + (pr.yT - pr.yB) * 0.18, Math.sign(top.z) * pr.hw * 0.92);
    if (gr.type === 'sponson') bot.z = Math.sign(top.z) * (gr.track / 2 - 0.2), bot.y = prof(xN - (xNG - gr.wb)).yB + Hh * 0.3;
    root.add(new THREE.Mesh(geomBetween(bot, top, Math.max(0.05, t.D * 0.035), 8), M.belly));
  }
  // --- tail
  const tl = buildTail(t, M, xN, prof, hi);
  root.add(tl.group);
  info.surfaces.elevators = tl.surf.elevators; info.surfaces.rudder = tl.surf.rudder;
  // tail emissive (logo light) requires per-instance material: flagged
  tl.group.traverse((o) => { if (o.isMesh && o.material === M.tail) o.userData.tailMat = true; });

  // --- engines
  const e = t.engines;
  info.engines = [];
  const pfR = wR.pf;
  const wingY = (z) => { const eta = clamp((Math.abs(z) - pfR.z0) / (pfR.b0 - pfR.z0), 0, 1); const st = pfR.st(eta); return { st, eta }; };
  if (e.single) {
    // single-engine nose propeller (Cessna 172, Caravan, PC-12...): the cowling is the fuselage nose
    const eng = buildTurboprop(t, M, hi, 1);
    eng.group.children.forEach((c) => { if (c !== eng.prop && c !== eng.blur) c.visible = false; });
    eng.group.position.set(xN + 0.02, prof(0.25).yM, 0);
    root.add(eng.group);
    info.engines.push({ ...eng, side: 0, pos: eng.group.position.clone() });
  } else if (e.type === 'turbofan' || e.type === 'turboprop') {
    const posList = [];
    for (const f of e.pos) for (const side of [-1, 1]) posList.push({ f, side });
    posList.sort((a, b) => a.side * a.f - b.side * b.f); // left outboard .. right outboard
    for (const { f, side } of posList) {
      const z = e.type === 'turboprop' && gr.type === 'nacelle' ? gr.track / 2 : f * t.span / 2;
      const { st } = wingY(z);
      const eng = e.type === 'turbofan' ? buildTurbofan(t, M, hi) : buildTurboprop(t, M, hi, side);
      const ycl = e.type === 'turbofan' ? st.le.y - Math.max(e.drop, eng.Rm + 0.05) : st.le.y - e.drop;
      const xf = st.le.x + e.fwd;
      eng.group.position.set(xf, ycl, z * side);
      root.add(eng.group);
      // pylon
      if (e.type === 'turbofan') {
        const b0 = { le: V(xf - eng.Ln * 0.3, ycl + eng.Rm * 0.82, z * side), chord: eng.Ln * 0.95, tc: 0.12, roll: Math.PI / 2, twist: 0, v: 0 };
        const b1 = { le: V(st.le.x + 0.4, st.le.y - st.tc * st.chord * 0.25, z * side), chord: st.chord * 0.85, tc: 0.06, roll: Math.PI / 2, twist: 0, v: 1 };
        const pg = loftBand([b0, b1], 0, 1, { N: hi ? 16 : 6, m: 0 });
        // aft pylon fairing (under wing)
        const af = new THREE.SphereGeometry(1, 14, 8); af.scale(st.chord * 0.35, 0.22, 0.2); af.translate(st.le.x - st.chord * 0.85, st.le.y - st.tc * st.chord * 0.5, z * side);
        root.add(new THREE.Mesh(mergeGeometries([pg, af.index ? af : af]), M.cowlGrey));
      }
      info.engines.push({ ...eng, side, pos: eng.group.position.clone() });
    }
  } else if (e.type === 'rear') {
    for (const side of [-1, 1]) {
      const eng = buildTurbofan(t, M, hi);
      const xc = xN - e.s * t.L;
      eng.group.position.set(xc + eng.Ln * 0.5, -e.drop, side * e.side);
      root.add(eng.group);
      const sp = prof(e.s * t.L);
      const p0 = { le: V(xc + 0.5, -e.drop, side * sp.hw * 0.7), chord: eng.Ln * 0.55, tc: 0.14, roll: 0, twist: 0, v: 0 };
      const p1 = { le: V(xc + 0.4, -e.drop, side * (e.side - eng.Rm * 0.7)), chord: eng.Ln * 0.5, tc: 0.12, roll: 0, twist: 0, v: 1 };
      root.add(new THREE.Mesh(loftBand([p0, p1], 0, 1, { N: hi ? 16 : 6, m: 0 }), M.cowlGrey));
      info.engines.push({ ...eng, side, pos: eng.group.position.clone() });
    }
  }

  // Centerline tail-mounted turbofan for trijets such as the MD-11.
  if (e.tailMounted && e.type === 'turbofan') {
    const eng = buildTurbofan(t, M, hi);
    const station = clamp(Number.isFinite(e.tailS) ? e.tailS : 0.83, 0.72, 0.92) * t.L;
    const crown = prof(station);
    eng.group.position.set(xN - station, crown.yT - eng.Rm * 0.42, 0);
    eng.group.name = 'tailEngine';
    root.add(eng.group);
    info.engines.push({ ...eng, side: 0, pos: eng.group.position.clone() });
  }

  // --- landing gear
  info.gear = { legs: [] };
  const rwM = gr.wheelD / 2, wwM = gr.wheelD * 0.36;
  const rwN = gr.wheelD * 0.34, wwN = rwN * 0.7;
  // nose
  {
    const attachY = prof(gr.noseS).yB + 0.35;
    const len = attachY - (-gr.gearH + rwN);
    const leg = buildGearLeg({ len, rw: rwN, ww: wwN, n: gr.singleWheel ? 1 : 2, axleHalf: wwN * 0.62, nose: true, side: 0 }, M, hi);
    leg.group.position.set(xNG, attachY, 0);
    leg.group.name = 'gearNose';
    root.add(leg.group);
    info.gear.legs.push({ ...leg, kind: 'nose', x: xNG, z: 0, attachY });
    // nose gear bay doors
    const doors = [];
    if (!gr.fixed) for (const sd of [-1, 1]) {
      const dg = new THREE.BoxGeometry(gr.noseS * 0.28 + 1.2, 0.03, R * 0.32); dg.translate(0, 0, sd * R * 0.16);
      const piv = new THREE.Group(); piv.position.set(xNG + 0.2, prof(gr.noseS).yB + 0.03, sd * R * 0.02);
      piv.add(new THREE.Mesh(dg, M.fus)); root.add(piv); doors.push({ piv, side: sd });
    }
    info.gear.noseDoors = doors;
  }
  // mains
  const mainSpecs = [];
  const bogieL = gr.type === 'bogie6' ? gr.wheelD * 2.4 : gr.wheelD * 1.45;
  const nW = gr.singleWheel ? 1 : gr.type === 'bogie6' ? 6 : (gr.type === 'bogie4' || gr.type === 'jumbo') ? 4 : 2;
  for (const side of [-1, 1]) mainSpecs.push({ side, z: gr.track / 2 * side, x: xMG, n: nW });
  if (gr.type === 'jumbo') for (const side of [-1, 1]) mainSpecs.push({ side, z: 1.9 * side, x: xMG - 3.6, n: 4, body: true });
  if (gr.centerBogie) mainSpecs.push({
    side: 0, z: 0, x: xMG - Math.max(1, gr.centerGearAft || 2.8), n: 2, body: true,
  });
  for (const m of mainSpecs) {
    let attachY;
    if (gr.type === 'nacelle') { attachY = info.engines.find((en) => en.side === m.side).pos.y - 0.6; }
    else if (gr.spring) attachY = -gr.gearH + rwM + Math.max(0.18, rwM * 0.8); // short stub at the wheel; the spring leg is drawn below
    else if (gr.type === 'sponson') attachY = prof(xN - m.x).yB + Hh * 0.25;
    else if (m.body) attachY = prof(xN - m.x).yB + 0.6;
    else { const { st } = wingY(Math.abs(m.z)); attachY = st.le.y - st.tc * st.chord * 0.3; }
    const len = attachY - (-gr.gearH + rwM);
    const leg = buildGearLeg({ len, rw: rwM, ww: wwM, n: m.n, axleHalf: m.n === 2 ? wwM * 0.62 : wwM * 0.75, bogieL, nose: false, side: m.side, noDoor: gr.noDoors || gr.fixed || gr.type === 'nacelle' || gr.type === 'sponson' || m.body }, M, hi);
    leg.group.position.set(m.x, attachY, m.z);
    leg.group.name = 'gearMain';
    root.add(leg.group);
    info.gear.legs.push({ ...leg, kind: m.body ? 'body' : 'main', side: m.side, x: m.x, z: m.z, attachY, nacelle: gr.type === 'nacelle' });
    if (gr.spring) {
      // Cessna-style flat spring leg from the lower fuselage out to the wheel
      const pr = prof(xN - m.x);
      const top = V(m.x, pr.yB + 0.12, m.side * pr.hw * 0.55), bot = V(m.x, attachY, m.z);
      root.add(new THREE.Mesh(geomBetween(top, bot, Math.max(0.035, rwM * 0.16), 8), M.gear));
      if (gr.fairings) { const fp = new THREE.SphereGeometry(1, 14, 8); fp.scale(rwM * 1.45, rwM * 1.05, gr.wheelD * 0.32); fp.translate(m.x - rwM * 0.15, -gr.gearH + rwM * 1.05, m.z); root.add(new THREE.Mesh(fp, M.fus)); }
    }
  }
  info.contacts = [
    { name: 'nose', x: xNG, z: 0 },
    { name: 'mainL', x: xMG - (gr.type === 'jumbo' ? 1.8 : 0), z: -gr.track / 2 },
    { name: 'mainR', x: xMG - (gr.type === 'jumbo' ? 1.8 : 0), z: gr.track / 2 },
    ...(gr.centerBogie ? [{ name: 'center', x: xMG - Math.max(1, gr.centerGearAft || 2.8), z: 0 }] : []),
  ];

  // --- doors
  info.doors = {};
  for (const d of t.doors) {
    if (d.kind === 'nose') { info.doors.NOSE = { kind: 'nose', piv: visor, open: 0, target: 0, d }; continue; }
    const dA = (d.h / 2) / R; // radians
    const aC = d.a * DEG;
    const sA = d.s - d.w / 2, sB = d.s + d.w / 2;
    let a0 = aC - dA, a1 = aC + dA;
    if (d.side === 'L') { const b0 = Math.PI * 2 - a1, b1 = Math.PI * 2 - a0; a0 = b0; a1 = b1; }
    const ns = hi ? 6 : 2, na = hi ? 8 : 3;
    const hole = new THREE.Mesh(fusPatch(prof, xN, t.L, sA, sB, a0, a1, 1.004, ns, na), M.hole); hole.visible = false;
    root.add(hole);
    const panel = fusPatch(prof, xN, t.L, sA, sB, a0, a1, 1.009, ns, na);
    // pivot
    const sideSign = d.side === 'L' ? -1 : 1;
    let pivPos;
    const pp = new THREE.Vector3();
    if (d.kind === 'pax') { fusPoint(prof, xN, sA, (a0 + a1) / 2, 1.0, pp); pivPos = pp.clone().add(V(0, 0, sideSign * 0.12)); }
    else { const aTop = d.side === 'L' ? a1 : a0; fusPoint(prof, xN, d.s, aTop, 1.0, pp); pivPos = pp.clone(); }
    const piv = pivotFor(panel, M.fus, pivPos);
    // door inner face (double side look)
    const inner = panel.clone(); inner.translate(-pivPos.x, -pivPos.y, -pivPos.z);
    const im = new THREE.Mesh(inner, std('doorInner', { color: '#cfd2d6', roughness: 0.7, side: THREE.BackSide })); piv.add(im);
    root.add(piv);
    info.doors[d.name] = { kind: d.kind, side: sideSign, piv, hole, open: 0, target: 0, base: pivPos.clone(), d, normal: V(0, 0, sideSign) };
  }

  // --- lights (positions in local frame)
  const L = info.lights;
  const tailP = tl.tailTip.clone().add(V(-0.05, 0, 0));
  L.push({ kind: 'navL', pos: wL.navPos.clone().add(V(0.1, 0, -0.05)), color: [1, 0.08, 0.05], size: 0.55 });
  L.push({ kind: 'navR', pos: wR.navPos.clone().add(V(0.1, 0, 0.05)), color: [0.1, 1, 0.25], size: 0.55 });
  L.push({ kind: 'navT', pos: tailP, color: [1, 1, 1], size: 0.45 });
  L.push({ kind: 'strobe', pos: wL.navPos.clone().add(V(-0.25, 0, -0.08)), color: [1, 1, 1.05], size: 1.4 });
  L.push({ kind: 'strobe', pos: wR.navPos.clone().add(V(-0.25, 0, 0.08)), color: [1, 1, 1.05], size: 1.4 });
  L.push({ kind: 'strobeT', pos: tailP.clone().add(V(-0.1, 0.05, 0)), color: [1, 1, 1.05], size: 1.2 });
  const bTopS = t.L * 0.44, bBotS = t.L * 0.52;
  L.push({ kind: 'beacon', pos: V(xN - bTopS, prof(bTopS).yT + 0.12, 0), color: [1, 0.05, 0.02], size: 0.9 });
  L.push({ kind: 'beacon', pos: V(xN - bBotS, (t.highWing ? prof(bBotS).yB : -Hh * 1.06) - 0.08, 0), color: [1, 0.05, 0.02], size: 0.9 });
  const rootR = wR.pf.st(0.08), rootL = wL.pf.st(0.08);
  L.push({ kind: 'landing', pos: rootL.le.clone().add(V(0.05, -0.15, 0)), color: [1, 0.97, 0.9], size: 1.6, dir: V(1, -0.05, 0) });
  L.push({ kind: 'landing', pos: rootR.le.clone().add(V(0.05, -0.15, 0)), color: [1, 0.97, 0.9], size: 1.6, dir: V(1, -0.05, 0) });
  const noseLeg = info.gear.legs[0];
  L.push({ kind: 'taxi', pos: V(xNG + 0.25, noseLeg.attachY - noseLeg.len * 0.55, 0), color: [1, 0.96, 0.88], size: 1.0, gear: true });
  L.push({ kind: 'turnoff', pos: rootL.le.clone().add(V(0.02, -0.25, 0.2)), color: [1, 0.96, 0.9], size: 0.9 });
  L.push({ kind: 'turnoff', pos: rootR.le.clone().add(V(0.02, -0.25, -0.2)), color: [1, 0.96, 0.9], size: 0.9 });
  if (tl.logoLightPos) { L.push({ kind: 'logo', pos: tl.logoLightPos.clone(), color: [1, 1, 0.95], size: 0.6 }); L.push({ kind: 'logo', pos: tl.logoLightPos.clone().multiply(V(1, 1, -1)), color: [1, 1, 0.95], size: 0.6 }); }
  const wls = t.wingS * t.L - 1.5; const wlp = prof(wls);
  L.push({ kind: 'wing', pos: V(xN - wls, wlp.yM + Hh * 0.25, wlp.hw + 0.03), color: [1, 0.98, 0.9], size: 0.7 });
  L.push({ kind: 'wing', pos: V(xN - wls, wlp.yM + Hh * 0.25, -wlp.hw - 0.03), color: [1, 0.98, 0.9], size: 0.7 });
  info.wingTips = [wL.navPos.clone(), wR.navPos.clone()];
  info.tipLE = [wL.tipLE, wR.tipLE];
  info.pf = wR.pf;
  info.tailTip = tl.tailTip; info.finTop = tl.finTop;

  // --- condensation effects (hi only)
  if (hi) {
    const vapMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, map: vaporTexture() });
    info.vapor = [];
    for (const w of [wL, wR]) {
      const pf = w.pf; const pts = [];
      const sts = [0.05, 0.3, 0.5, 0.7].map((e2) => pf.st(e2));
      const pos = [], uv = [], idx = [];
      sts.forEach((st, i) => {
        for (let j = 0; j <= 4; j++) {
          const xc = 0.08 + 0.5 * (j / 4);
          const p = st.le.clone(); p.x -= xc * st.chord; p.y += (naca(xc, st.tc) + 0.02 + 0.12 * Math.sin((j / 4) * Math.PI)) * st.chord;
          pos.push(p.x, p.y, p.z); uv.push(j / 4, i / 3);
        }
      });
      for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) { const a = i * 5 + j; idx.push(a, a + 5, a + 1, a + 1, a + 5, a + 6); }
      void pts;
      const g2 = new THREE.BufferGeometry(); g2.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g2.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g2.setIndex(idx); g2.computeVertexNormals();
      const vm = new THREE.Mesh(g2, vapMat); vm.name = 'vapor'; vm.renderOrder = 5; root.add(vm); info.vapor.push(vm);
      // wingtip vortex trail
      const cone = new THREE.CylinderGeometry(0.06, 0.35, 30, 10, 1, true); cone.rotateZ(Math.PI / 2); cone.translate(-15, 0, 0);
      const tm = new THREE.Mesh(cone, vapMat); tm.position.copy(w.tipLE).add(V(-w.tipChord, 0, 0)); tm.renderOrder = 5; root.add(tm); info.vapor.push(tm);
    }
  }

  root.traverse((o) => { if (o.isMesh) { o.castShadow = hi; o.receiveShadow = hi; } });
  return { root, info };
}

let vaporTex = null;
function vaporTexture() {
  if (vaporTex) return vaporTex;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 4, 64, 64, 64); g.addColorStop(0, 'rgba(255,255,255,0.9)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 60; i++) { x.fillStyle = `rgba(255,255,255,${Math.random() * 0.15})`; x.beginPath(); x.arc(Math.random() * 128, Math.random() * 128, Math.random() * 10, 0, 7); x.fill(); }
  vaporTex = new THREE.CanvasTexture(c); return vaporTex;
}

function getTemplate(typeId, airlineId, hi, wingtipOverride = null) {
  const key = typeId + '|' + airlineId + '|' + (hi ? 'h' : 'l') + '|' + (wingtipOverride || 'default');
  if (!templates.has(key)) {
    if (hi) templates.set(key, buildTemplate(typeId, airlineId, true, wingtipOverride));
    else templates.set(key, buildLoTemplate(typeId, airlineId, wingtipOverride));
  }
  return templates.get(key);
}

// Low LOD: merge the low-detail template into a handful of meshes (gear separate)
function buildLoTemplate(typeId, airlineId, wingtipOverride = null) {
  const { root, info } = buildTemplate(typeId, airlineId, false, wingtipOverride);
  root.updateMatrixWorld(true);
  const body = new Map(), gear = new Map();
  root.traverse((o) => {
    if (!o.isMesh || o.name === 'vapor' || o.name === 'fanBlur') return;
    if (info.doors && Object.values(info.doors).some((d) => d.hole === o)) return;
    let isGear = false; let p = o; while (p) { if (p.name === 'gearNose' || p.name === 'gearMain') { isGear = true; break; } p = p.parent; }
    const mp = isGear ? gear : body;
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (!g.attributes.normal) g.computeVertexNormals();
    g.applyMatrix4(o.matrixWorld);
    const key = o.material.uuid;
    if (!mp.has(key)) mp.set(key, { mat: o.material, geos: [] });
    mp.get(key).geos.push(g);
  });
  const lo = new THREE.Group();
  const gearG = new THREE.Group(); gearG.name = 'loGear';
  for (const [, v] of body) { const m = new THREE.Mesh(mergeGeometries(v.geos), v.mat); m.userData.tailMat = v.mat.emissiveMap != null; lo.add(m); }
  for (const [, v] of gear) gearG.add(new THREE.Mesh(mergeGeometries(v.geos), v.mat));
  lo.add(gearG);
  lo.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = false; } });
  return { root: lo, info };
}

// ---------------------------------------------------------------- instance
const glowMat = makeGlowPointsMaterial(1.0);
const _q = new THREE.Quaternion();
const approachN = (c, t, s) => c + clamp(t - c, -s, s);

// The same span-wise deformation is applied to the fixed wing and every movable
// control surface, so their hinges remain connected while the wing bends.
// Smooth cantilever-style displacement: zero slope at the wing root, with
// progressively increasing curvature toward the tip (no artificial hinge point).
let WING_CLOUD_TEXTURE = null;
function getWingCloudTexture() {
  if (WING_CLOUD_TEXTURE) return WING_CLOUD_TEXTURE;
  const width = 256, height = 96;
  const pixels = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const u = x / (width - 1) * 2 - 1;
      const v = y / (height - 1) * 2 - 1;
      const edge = Math.max(0, Math.sin((u + 1) * Math.PI * 0.5));
      const bend = 0.11 * Math.sin(u * 5.4) + 0.045 * Math.sin(u * 13.2 + 1.1);
      const a = Math.exp(-Math.pow((v - bend) * 5.2, 2));
      const b = 0.56 * Math.exp(-Math.pow((v + 0.30 + bend * 0.5) * 8.8, 2));
      const c = 0.30 * Math.exp(-Math.pow((v - 0.48 + bend * 0.3) * 11.5, 2));
      const breakup = 0.68 + 0.32 * (0.5 + 0.5 * Math.sin(x * 0.19 + Math.sin(y * 0.17) * 2.4));
      const feather = Math.pow(Math.max(0, 1 - Math.abs(v) * 0.8), 1.6);
      const alpha = clamp((a + b + c) * edge * breakup * feather * 0.82, 0, 0.86);
      const k = (y * width + x) * 4;
      pixels[k] = 255; pixels[k + 1] = 255; pixels[k + 2] = 255;
      pixels[k + 3] = Math.round(alpha * 255);
    }
  }
  WING_CLOUD_TEXTURE = new THREE.DataTexture(pixels, width, height, THREE.RGBAFormat);
  WING_CLOUD_TEXTURE.colorSpace = THREE.NoColorSpace;
  WING_CLOUD_TEXTURE.wrapS = THREE.ClampToEdgeWrapping;
  WING_CLOUD_TEXTURE.wrapT = THREE.ClampToEdgeWrapping;
  WING_CLOUD_TEXTURE.magFilter = THREE.LinearFilter;
  WING_CLOUD_TEXTURE.minFilter = THREE.LinearMipmapLinearFilter;
  WING_CLOUD_TEXTURE.generateMipmaps = true;
  WING_CLOUD_TEXTURE.needsUpdate = true;
  return WING_CLOUD_TEXTURE;
}

function wingFlexWeight(z, halfSpan) {
  const span = clamp(Math.abs(z) / halfSpan, 0, 1);
  const s2 = span * span;
  return (s2 * (6 - 4 * span + s2)) / 3;
}
function wingFlexWeightSlope(z, halfSpan) {
  const span = clamp(Math.abs(z) / halfSpan, 0, 1);
  const s2 = span * span;
  const slope = 4 * span - 4 * s2 + (4 / 3) * s2 * span;
  return (z < 0 ? -1 : 1) * slope / halfSpan;
}
function flexedHingeAxis(surface, flex, halfSpan) {
  const axis = surface.flexAxis;
  axis.copy(surface.axis);
  axis.y += flex * wingFlexWeightSlope(surface.base.z, halfSpan) * axis.z;
  return axis.normalize();
}

function cloneWithMap(src) {
  const map = new Map();
  const dst = src.clone(true);
  const a = [], b = [];
  src.traverse((o) => a.push(o)); dst.traverse((o) => b.push(o));
  for (let i = 0; i < a.length; i++) map.set(a[i], b[i]);
  return { dst, map };
}

export class AircraftVisual {
  constructor(typeId, airlineId, { player = false, lodDist = 1100, wingtip = null } = {}) {
    this.type = TYPES[typeId]; this.typeId = typeId; this.airlineId = airlineId;
    this.player = player; this.lodDist = lodDist;
    this.root = new THREE.Group(); this.root.name = 'aircraft-' + typeId;
    this.wingtip = wingtip;
    // AI aircraft stay on their lightweight mesh until they are close enough
    // to need full detail. Building a high-detail template for every spawned
    // traffic aircraft was a large startup hitch and consumed duplicate GPU memory.
    this.loT = getTemplate(typeId, airlineId, false, wingtip);
    this.hiT = player ? getTemplate(typeId, airlineId, true, wingtip) : null;
    const info = (this.hiT || this.loT).info;
    this.info = info;
    // Render geometry uses the reference-adjusted clone; keep `type` as the immutable source definition.
    this.geometryType = info.t || this.type;
    this.gearH = info.gearH;
    this.contacts = info.contacts;
    this.hi = null; this.lo = null;
    this._ensureLo();
    if (player) this._ensureHi();
    // glow lights
    const n = info.lights.length;
    const pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
    info.lights.forEach((l, i) => { pos[i * 3] = l.pos.x; pos[i * 3 + 1] = l.pos.y; pos[i * 3 + 2] = l.pos.z; });
    const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); gg.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.lightBasePositions = pos.slice();
    this.lightFlexWeights = new Float32Array(n);
    this._lightFlexApplied = 0;
    const lightHalfSpan = Math.max(1, this.geometryType.span * 0.5);
    for (let i = 0; i < n; i++) this.lightFlexWeights[i] = wingFlexWeight(pos[i * 3 + 2], lightHalfSpan);
    this.glow = new THREE.Points(gg, glowMat); this.glow.frustumCulled = false; this.glow.renderOrder = 10;
    this.root.add(this.glow);
    this.state = defaultVisualState(this.type);
    this.strobePhase = Math.random(); this.beaconPhase = Math.random();
    this.spots = [];
    this.player = !!player;
    this._beamDist = Infinity;
    this._beamActive = false;
    this.cabinGlow = null;
    if (this.player) {
      this._attachBeamLights();
      // Only the player aircraft gets a true cabin spill source; AI traffic retains
      // low-cost emissive window points to avoid multiplying dynamic lights by fleet size.
      this.cabinGlow = new THREE.PointLight(0xffdfb5, 0, Math.max(9, this.type.L * 0.32), 1.7);
      this.cabinGlow.position.set(-this.type.L * 0.2, 0.15, 0);
      this.root.add(this.cabinGlow);
    }
  }
  _ensureHi() {
    if (this.hi) return;
    if (!this.hiT) this.hiT = getTemplate(this.typeId, this.airlineId, true, this.wingtip);
    const { dst, map } = cloneWithMap(this.hiT.root);
    this.hi = dst; this.root.add(dst);
    const r = (o) => map.get(o);
    const info = this.hiT.info;
    this.info = info;
    this.geometryType = info.t || this.geometryType || this.type;
    this.contacts = info.contacts;
    this.gearH = info.gearH;
    // per instance tail material (logo light)
    this.tailMat = null;
    dst.traverse((o) => { if (o.isMesh && o.userData.tailMat) { if (!this.tailMat) this.tailMat = o.material.clone(); o.material = this.tailMat; } });
    this.wingFlexMeshes = [];
    this.wingFlexSurfaceMeshes = [];
    const halfSpan = Math.max(1, this.geometryType.span * 0.5);
    this.wingFlexHalfSpan = halfSpan;
    dst.traverse((o) => {
      if (!o.isMesh || o.name !== 'wingFixed' || !o.geometry.attributes.position) return;
      // Each aircraft gets its own deformable wing skin; AI aircraft never mutate the shared template.
      o.geometry = o.geometry.clone();
      const position = o.geometry.attributes.position;
      const original = new Float32Array(position.array);
      const weights = new Float32Array(position.count);
      for (let i = 0; i < position.count; i++) {
        weights[i] = wingFlexWeight(position.getZ(i), halfSpan);
      }
      this.wingFlexMeshes.push({ geometry: o.geometry, original, weights });
    });
    this.wingFlexCurrent = 0;
    this.wingFlexVelocity = 0;
    this.parts = {
      flaps: info.surfaces.flaps.map((s) => ({ ...s, piv: r(s.piv) })),
      slats: info.surfaces.slats.map((s) => ({ ...s, piv: r(s.piv) })),
      ailerons: info.surfaces.ailerons.map((s) => ({ ...s, piv: r(s.piv) })),
      spoilers: info.surfaces.spoilers.map((s) => ({ ...s, piv: r(s.piv) })),
      elevators: info.surfaces.elevators.map((s) => ({ ...s, piv: r(s.piv) })),
      rudder: { ...info.surfaces.rudder, piv: r(info.surfaces.rudder.piv) },
      engines: info.engines.map((e) => ({
        side: e.side, fan: e.fan && r(e.fan), prop: e.prop && r(e.prop),
        rev: e.rev && r(e.rev), blur: e.blur && r(e.blur),
        pylon: e.pylon && r(e.pylon), group: r(e.group), mountAudit: e.mountAudit || null,
      })),
      legs: info.gear.legs.map((l) => ({ ...l, group: r(l.group), piston: r(l.piston), wheels: l.wheels.map(r), bogie: l.bogie && r(l.bogie), baseY: l.piston.position.y })),
      noseDoors: info.gear.noseDoors.map((d) => ({ ...d, piv: r(d.piv) })),
      doors: Object.fromEntries(Object.entries(info.doors).map(([k, d]) => [k, { ...d, piv: d.piv && r(d.piv), hole: d.hole && r(d.hole) }])),
      vapor: (info.vapor || []).map(r),
    };
    // Give each movable wing surface its own geometry buffer. These meshes are
    // normally pivoted for flap/aileron/spoiler animation; deforming their vertices
    // alongside the fixed wing prevents the controls from separating from the skin.
    const wingControls = [
      ...this.parts.flaps, ...this.parts.slats,
      ...this.parts.ailerons, ...this.parts.spoilers,
    ];
    for (const surface of wingControls) {
      if (!surface.base || !surface.axis) continue;
      const mesh = surface.piv.children.find((o) => o.isMesh && o.geometry?.attributes?.position);
      if (!mesh) continue;
      mesh.geometry = mesh.geometry.clone();
      const position = mesh.geometry.attributes.position;
      const original = new Float32Array(position.array);
      const base = surface.base.clone();
      const baseWeight = wingFlexWeight(base.z, halfSpan);
      const deltas = new Float32Array(position.count);
      for (let i = 0; i < position.count; i++) {
        const localZ = original[i * 3 + 2];
        deltas[i] = wingFlexWeight(base.z + localZ, halfSpan) - baseWeight;
      }
      surface.flexAxis = surface.axis.clone();
      this.wingFlexSurfaceMeshes.push({ geometry: mesh.geometry, original, deltas });
    }
    // Engine nacelles and pylons are attached to the flexible wing, not a rigid fuselage frame.
    for (const e of this.parts.engines) {
      e.flexBaseY = e.group.position.y;
      // Rear-fuselage-mounted engines stay with the fuselage; only wing-mounted nacelles flex.
      e.flexWeight = this.geometryType.engines.type === 'rear' ? 0 : wingFlexWeight(e.group.position.z, halfSpan);
    }
    // per-instance blur materials
    for (const e of this.parts.engines) if (e.blur) e.blur.material = e.blur.material.clone();
    if (this.parts.vapor.length) { const vm = this.parts.vapor[0].material.clone(); for (const v of this.parts.vapor) v.material = vm; this.vaporMat = vm; }
    this._buildWingCloudWisps();
  }
  _buildWingCloudWisps() {
    if (this.wingCloudMesh || !this.hi) return;
    const t = this.geometryType, perSide = 12, count = perSide * 2;
    const halfSpan = Math.max(1, (t.span || 30) * 0.5);
    const raked = t.wingtip === 'raked' || t.wingtip === 'raked787';
    const rake = raked
      ? (Number.isFinite(t.referenceGeometry?.rakedSpan) && t.referenceGeometry.rakedSpan > 0.1
        ? t.referenceGeometry.rakedSpan
        : (t.cat === 'regional' ? 1.6 : 3.4))
      : 0;
    const tipExt = (t.wingtip === 'none' || raked) ? 0 : (t.wingtipStub ?? 0.28);
    const z0 = t.highWing ? 0 : (t.D || 3) * 0.375;
    const b0 = Math.max(z0 + 1, halfSpan - rake - tipExt);
    const spanAvail = b0 - z0;
    const rootChord = t.rootChord || 8, kinkChord = t.kinkChord || rootChord * 0.65;
    const tipChord = t.tipChord || rootChord * 0.25;
    const kink = clamp(t.kink || 0.5, 0.08, 0.92);
    const xLE0 = (this.info.xN || 0) - (t.wingS || 0.35) * (t.L || 30);
    const sweepLE = Math.atan(Math.tan((t.sweep || 25) * DEG)
      + 0.25 * (rootChord - tipChord) / Math.max(1, spanAvail));
    const yRoot = t.highWing ? (t.H || 4) * 0.46 : (t.wingZ || -0.58) * (t.H || 4) * 0.5;
    const dihedral = Math.tan((t.dihedral || 0) * DEG);
    const chordAt = (eta) => eta < kink
      ? lerp(rootChord, kinkChord, eta / kink)
      : lerp(kinkChord, tipChord, (eta - kink) / (1 - kink));
    const positionData = new Float32Array(count * 4);
    const instanceData = new Float32Array(count * 4);
    const particles = [];
    for (let i = 0; i < count; i++) {
      const side = i < perSide ? -1 : 1;
      const row = i % perSide;
      const eta = clamp(0.12 + (row + Math.random() * 0.78) / perSide * 0.78, 0.12, 0.92);
      const chord = chordAt(eta);
      particles.push({
        side, eta, u: Math.random() * 0.92 - 0.08,
        chord, travel: chord + 3.6,
        size: 1.5 + Math.random() * 2.7,
        aspect: 3.2 + Math.random() * 3.8,
        opacity: 0.16 + Math.random() * 0.24,
        angle: (Math.random() - 0.5) * 0.22,
        phase: Math.random() * Math.PI * 2,
        lift: 0.78 + Math.random() * 0.85,
        lateral: (Math.random() - 0.5) * 0.55,
      });
    }
    const base = new THREE.PlaneGeometry(1, 1);
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.index = base.index;
    geometry.setAttribute('position', base.attributes.position);
    geometry.setAttribute('uv', base.attributes.uv);
    geometry.setAttribute('iPos', new THREE.InstancedBufferAttribute(positionData, 4).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('iData', new THREE.InstancedBufferAttribute(instanceData, 4).setUsage(THREE.DynamicDrawUsage));
    geometry.instanceCount = count;
    const material = new THREE.ShaderMaterial({
      uniforms: { map: { value: getWingCloudTexture() } },
      vertexShader: `
        attribute vec4 iPos; attribute vec4 iData;
        varying vec2 vUv; varying vec4 vData; varying float vFogDepth;
        #include <common>
        #include <logdepthbuf_pars_vertex>
        void main() {
          vUv = uv; vData = iData;
          float c = cos(iData.y), s = sin(iData.y);
          vec2 p = vec2(position.x * c - position.y * s, position.x * s + position.y * c);
          p.x *= iData.z;
          vec3 localPosition = iPos.xyz + vec3(p.x * iPos.w, 0.0, p.y * iPos.w);
          vec4 mvC = modelViewMatrix * vec4(localPosition, 1.0);
          vFogDepth = -mvC.z;
          gl_Position = projectionMatrix * mvC;
          #include <logdepthbuf_vertex>
        }`,
      fragmentShader: `
        uniform sampler2D map;
        varying vec2 vUv; varying vec4 vData; varying float vFogDepth;
        #include <logdepthbuf_pars_fragment>
        void main() {
          #include <logdepthbuf_fragment>
          float alpha = texture2D(map, vUv).a * vData.x;
          if (alpha < 0.002) discard;
          vec3 cloudColor = mix(vec3(0.68, 0.75, 0.84), vec3(0.98, 0.99, 1.0), vData.w);
          gl_FragColor = vec4(cloudColor, alpha);
        }`,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.NormalBlending,
      side: THREE.DoubleSide,
    });
    this.wingCloudParticles = particles;
    this.wingCloudLayout = { z0, spanAvail, halfSpan, xLE0, sweepLE, yRoot, dihedral, chordAt };
    this.wingCloudMesh = new THREE.Mesh(geometry, material);
    this.wingCloudMesh.name = 'wing-cloud-flythrough';
    this.wingCloudMesh.frustumCulled = false;
    this.wingCloudMesh.renderOrder = 5.7;
    this.wingCloudMesh.visible = false;
    this.hi.add(this.wingCloudMesh);
  }
  _updateWingCloudWisps(dt, time) {
    const mesh = this.wingCloudMesh;
    if (!mesh || !this.wingCloudParticles) return;
    const strength = clamp(this.state.cloudFade || 0, 0, 1);
    const airspeed = Math.max(0, this.state.cloudFlowSpeed || 0);
    if (strength < 0.003 || airspeed < 25) { mesh.visible = false; return; }
    mesh.visible = true;
    const layout = this.wingCloudLayout, particles = this.wingCloudParticles;
    const flow = clamp(airspeed * 0.30, 8, 42);
    const pos = mesh.geometry.attributes.iPos.array;
    const data = mesh.geometry.attributes.iData.array;
    const tick = Math.min(0.12, Math.max(0, dt || 0));
    const clock = time || 0;
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      p.u += flow * tick / Math.max(4, p.travel);
      if (p.u > 1.08) {
        p.u = -0.12 - Math.random() * 0.08;
        p.eta = clamp(0.12 + Math.random() * 0.80, 0.12, 0.92);
        p.chord = layout.chordAt(p.eta);
        p.travel = p.chord + 3.6;
      }
      const zAbs = layout.z0 + p.eta * layout.spanAvail;
      const leX = layout.xLE0 - (zAbs - layout.z0) * Math.tan(layout.sweepLE);
      const x = leX + 1.35 - p.u * p.travel;
      const flexLift = (this.wingFlexCurrent || 0) * wingFlexWeight(p.side * zAbs, layout.halfSpan);
      const y = layout.yRoot + (zAbs - layout.z0) * layout.dihedral + flexLift
        + p.lift + Math.sin(clock * 1.65 + p.phase) * 0.16;
      const z = p.side * zAbs + p.lateral * Math.sin(clock * 1.1 + p.phase);
      const enter = clamp((p.u + 0.14) / 0.20, 0, 1);
      const exit = 1 - clamp((p.u - 0.82) / 0.26, 0, 1);
      const envelope = (enter * enter * (3 - 2 * enter)) * (exit * exit * (3 - 2 * exit));
      const pulse = 0.88 + 0.12 * Math.sin(clock * 2.2 + p.phase);
      const k = i * 4;
      pos[k] = x; pos[k + 1] = y; pos[k + 2] = z; pos[k + 3] = p.size;
      data[k] = strength * p.opacity * envelope * pulse;
      data[k + 1] = p.angle;
      data[k + 2] = p.aspect;
      data[k + 3] = 0.35 + pulse * 0.55;
    }
    mesh.geometry.attributes.iPos.needsUpdate = true;
    mesh.geometry.attributes.iData.needsUpdate = true;
  }
  _ensureLo() {
    if (this.lo) return;
    const lt = this.loT || (this.loT = getTemplate(this.typeId, this.airlineId, false, this.wingtip));
    this.lo = lt.root.clone(true);
    this.loGear = this.lo.getObjectByName('loGear');
    this.root.add(this.lo);
  }
  setShadows(on) { this.root.traverse((o) => { if (o.isMesh) o.castShadow = on; }); }
  door(name, open) { const d = this.state.doors; if (name in d || (this.info.doors[name])) d[name] = open ? 1 : 0; }
  doorNames() { return Object.keys(this.info.doors); }
  doorWorld(name, out = new THREE.Vector3()) {
    const d = this.info.doors[name]; if (!d) return null;
    if (d.kind === 'nose') out.set(this.info.xN, -this.gearH * 0.2, 0);
    else { const dd = d.d; const p = fusPoint(this.info.prof, this.info.xN, dd.s, (dd.side === 'L' ? Math.PI * 2 - dd.a * DEG : dd.a * DEG), 1, new THREE.Vector3()); out.copy(p); }
    return this.root.localToWorld(out);
  }
  doorLocal(name) {
    const d = this.info.doors[name]; if (!d) return null;
    if (d.kind === 'nose') return V(this.info.xN, 0, 0);
    const dd = d.d; const p = fusPoint(this.info.prof, this.info.xN, dd.s, (dd.side === 'L' ? Math.PI * 2 - dd.a * DEG : dd.a * DEG), 1, new THREE.Vector3());
    const pb = fusPoint(this.info.prof, this.info.xN, dd.s, (dd.side === 'L' ? Math.PI * 2 - (dd.a * DEG + (dd.h / 2) / (this.geometryType.D / 2)) : dd.a * DEG + (dd.h / 2) / (this.geometryType.D / 2)), 1, new THREE.Vector3());
    return { center: p, sill: pb, side: dd.side === 'L' ? -1 : 1, kind: dd.kind, w: dd.w, h: dd.h };
  }

  // Apply animation state. st fields documented in defaultVisualState.
  update(dt, camPos, time) {
    const st = this.state;
    const dist = camPos ? camPos.distanceTo(this.root.position) : 0;
    const useHi = this.player || this.forceHi || dist < this.lodDist;
    if (useHi) this._ensureHi();
    if (this.hi) this.hi.visible = useHi;
    this.lo.visible = !useHi;
    if (this.loGear) this.loGear.visible = st.gear > 0.5 || this.geometryType.gear.fixed;
    // doors animate always (state)
    for (const k of Object.keys(st.doors)) {
      const tgt = st.doors[k];
      const cur = st.doorPos[k] ?? 0;
      const d = this.info.doors[k];
      const sp = d && d.kind === 'pax' ? 0.12 : d && d.kind === 'nose' ? 0.06 : 0.09;
      st.doorPos[k] = cur + clamp(tgt - cur, -sp * dt, sp * dt);
    }
    this._lights(dt, time, dist);
    if (!useHi) return;

    // Load-responsive aerodynamic wing bend. Fixed wing skins and movable controls
    // share one flex amount so flaps, slats, spoilers and ailerons stay attached.
    let flexNow = this.wingFlexCurrent || 0;
    if (this.wingFlexMeshes && this.wingFlexMeshes.length) {
      // Analytic critically-damped spring: stable at every sim rate and when
      // an AI visual receives a larger accumulated time step at 4x simulation.
      const maxFlex = Math.max(0.45, this.geometryType.span * 0.07);
      const targetFlex = clamp(st.wingFlex || 0, -maxFlex * 0.45, maxFlex);
      const previousFlex = flexNow;
      const velocity = this.wingFlexVelocity || 0;
      const omega = 3.8;
      const error = previousFlex - targetFlex;
      const decay = Math.exp(-omega * Math.max(0, dt));
      const coupling = velocity + omega * error;
      const nextError = (error + coupling * dt) * decay;
      const nextVelocity = (velocity - omega * coupling * dt) * decay;
      const unconstrained = targetFlex + nextError;
      const nextFlex = clamp(unconstrained, -maxFlex * 0.45, maxFlex);
      this.wingFlexVelocity = nextFlex === unconstrained ? nextVelocity : 0;
      this.wingFlexCurrent = nextFlex;
      flexNow = nextFlex;
      // Avoid touching vertex buffers once the wing has settled at its current load.
      if (Math.abs(nextFlex - previousFlex) > 0.0005) {
        for (const wing of this.wingFlexMeshes) {
          const pos = wing.geometry.attributes.position;
          for (let i = 0; i < pos.count; i++) {
            const k = i * 3;
            pos.setY(i, wing.original[k + 1] + nextFlex * wing.weights[i]);
          }
          pos.needsUpdate = true;
          wing.geometry.computeVertexNormals();
        }
        for (const patch of this.wingFlexSurfaceMeshes || []) {
          const pos = patch.geometry.attributes.position;
          for (let i = 0; i < pos.count; i++) {
            const k = i * 3;
            pos.setY(i, patch.original[k + 1] + nextFlex * patch.deltas[i]);
          }
          pos.needsUpdate = true;
          patch.geometry.computeVertexNormals();
        }
      }
    }

    this._updateWingCloudWisps(dt, time);
    const P = this.parts;
    // Aircraft-specific flap element travel and deflection. Multi-element systems
    // move their fore/aft panels by different amounts to preserve visible slot gaps.
    for (const f of P.flaps) {
      const flap = clamp(st.flaps || 0, 0, 1);
      const ang = flap * (f.angleDeg ?? 34) * DEG;
      _q.setFromAxisAngle(flexedHingeAxis(f, flexNow, this.wingFlexHalfSpan), ang * f.side);
      f.piv.quaternion.copy(_q);
      f.piv.position.copy(f.base).add(V(
        -f.chord * (f.travel ?? 0.15) * flap,
        -f.chord * (f.drop ?? 0.03) * flap + flexNow * wingFlexWeight(f.base.z, this.wingFlexHalfSpan),
        0
      ));
    }
    for (const s of P.slats) {
      _q.setFromAxisAngle(flexedHingeAxis(s, flexNow, this.wingFlexHalfSpan), -s.side * st.slats * (s.angleDeg ?? 22) * DEG);
      s.piv.quaternion.copy(_q);
      s.piv.position.copy(s.base).addScaledVector(s.move, st.slats);
      s.piv.position.y += flexNow * wingFlexWeight(s.base.z, this.wingFlexHalfSpan);
    }
    for (const a of P.ailerons) {
      const v = a.side > 0 ? st.ailR : st.ailL;
      const droop = st.flaps * (a.droopDeg || 0);
      _q.setFromAxisAngle(flexedHingeAxis(a, flexNow, this.wingFlexHalfSpan), v * 22 * DEG * a.side + droop * DEG * a.side);
      a.piv.quaternion.copy(_q);
      a.piv.position.copy(a.base);
      a.piv.position.y += flexNow * wingFlexWeight(a.base.z, this.wingFlexHalfSpan);
    }
    for (const s of P.spoilers) {
      const speedInput = s.flight && s.speed ? clamp(st.speedbrake || 0, 0, 1) : 0;
      const rollUp = s.roll
        ? (s.side > 0 ? Math.max(0, -st.ailR) : Math.max(0, -st.ailL))
        : 0;
      const rollInput = s.roll ? smoothstep(s.rollThreshold ?? 0.18, 0.88, rollUp) : 0;
      const groundInput = s.ground
        ? clamp(typeof st.groundSpoilers === 'number' ? st.groundSpoilers : (st.groundSpoilers ? 1 : 0), 0, 1)
        : 0;
      let targetAngle = speedInput * (s.speedAngleDeg ?? 30);
      targetAngle = Math.max(targetAngle, rollInput * (s.rollAngleDeg ?? 24));
      targetAngle = Math.max(targetAngle, groundInput * (s.groundAngleDeg ?? 48));
      const rate = s.rateDegPerSec ?? 105;
      const current = s.curAngle || 0;
      s.curAngle = current + clamp(targetAngle - current, -dt * rate, dt * rate);
      _q.setFromAxisAngle(flexedHingeAxis(s, flexNow, this.wingFlexHalfSpan), -s.side * s.curAngle * DEG);
      s.piv.quaternion.copy(_q);
      s.piv.position.copy(s.base);
      s.piv.position.y += flexNow * wingFlexWeight(s.base.z, this.wingFlexHalfSpan);
    }
    for (const e of P.elevators) { _q.setFromAxisAngle(e.axis, e.side * st.elev * 25 * DEG); e.piv.quaternion.copy(_q); }
    _q.setFromAxisAngle(P.rudder.axis, st.rudder * 27 * DEG); P.rudder.piv.quaternion.copy(_q);
    // Engines, nacelles and their pylons follow the same elastic wing displacement.
    P.engines.forEach((e) => {
      const flexOffset = flexNow * (e.flexWeight || 0);
      if (Number.isFinite(e.flexBaseY)) e.group.position.y = e.flexBaseY + flexOffset;
      if (e.pylon) e.pylon.position.y = flexOffset;
    });
    // engines
    P.engines.forEach((e, i) => {
      const n1 = st.n1[i] ?? 0;
      if (e.fan) { e.fan.rotation.x += (n1 / 100) * 9 * Math.PI * 2 * dt * (e.side > 0 ? 1 : 1); if (e.blur) e.blur.material.opacity = smoothstep(55, 95, n1) * 0.35; }
      if (e.prop) {
        // Twin turboprops use counter-rotating propellers; retain the original
        // rotation sense for single-engine aircraft.
        const direction = e.side === 0 ? -1 : (e.side > 0 ? -1 : 1);
        e.prop.rotation.x += (n1 / 100) * 6 * Math.PI * 2 * dt * direction;
        if (e.blur) e.blur.material.opacity = smoothstep(30, 80, n1) * 0.3;
      }
      if (e.rev) e.rev.position.x = -(st.rev[i] ?? 0) * 0.6;
    });
    // gear
    const g = this.geometryType.gear.fixed ? 1 : st.gear; // 1 = down & locked
    const ext = smoothstep(0.2, 1, g);
    P.legs.forEach((l, i) => {
      if (l.kind === 'nose' || l.nacelle) l.group.rotation.z = (1 - ext) * (l.nacelle ? 92 : 95) * DEG * (l.nacelle ? 1 : 1);
      else l.group.rotation.x = (1 - ext) * 88 * DEG * (l.kind === 'body' ? (l.side || 1) : l.side);
      const comp = clamp(st.compress[i] ?? 0, 0, l.len * 0.35);
      l.piston.position.y = l.baseY + comp;
      if (l.kind === 'nose') l.piston.rotation.y = st.steer * DEG;
      for (const w of l.wheels) w.rotation.z = -st.wheelRot[l.kind === 'nose' ? 0 : 1];
      if (l.bogie) l.bogie.rotation.z = comp < 0.02 ? 7 * DEG * ext : 0;
    });
    const doorOpen = g < 0.98 && g > 0.02 ? 1 : 0;
    for (const d of P.noseDoors) { d.cur = approachN(d.cur || 0, doorOpen, dt * 1.5); d.piv.rotation.x = d.side * d.cur * 80 * DEG; }
    // body doors
    for (const [k, d] of Object.entries(P.doors)) {
      const o = st.doorPos[k] ?? 0;
      if (d.kind === 'nose') { if (d.piv) d.piv.rotation.z = smoothstep(0, 1, o) * 32 * DEG; continue; }
      d.hole.visible = o > 0.01;
      if (d.kind === 'pax') {
        const out = smoothstep(0, 0.2, o), sw = smoothstep(0.15, 1, o);
        d.piv.position.copy(d.base).addScaledVector(d.normal, out * 0.12).add(V(0, out * 0.04, 0));
        d.piv.rotation.set(0, d.side * sw * 168 * DEG, 0);
      } else {
        d.piv.position.copy(d.base);
        d.piv.rotation.set(-d.side * smoothstep(0, 1, o) * (d.kind === 'maindeck' ? 115 : 105) * DEG, 0, 0);
      }
    }
    // condensation
    if (this.vaporMat) this.vaporMat.opacity = clamp(st.vapor, 0, 0.55);
    // logo light on tail
    if (this.tailMat) this.tailMat.emissiveIntensity = st.lights.logo ? 0.35 * st.night : 0;
  }
  _attachBeamLights() {
    if (this._beamActive || !this.info?.lights) return;
    this.spots = [];
    for (const l of this.info.lights) {
      if (!['landing', 'taxi', 'turnoff'].includes(l.kind)) continue;
      const taxi = l.kind === 'taxi' || l.kind === 'turnoff';
      const s = new THREE.SpotLight(0xfff4e0, 0, taxi ? 320 : 900, l.kind === 'turnoff' ? 0.38 : taxi ? 0.5 : 0.22, 0.55, 1.2);
      s.position.copy(l.pos);
      s.target.position.copy(l.pos).add(V(l.kind === 'turnoff' ? 38 : 60, taxi ? -l.pos.y - this.gearH : -6, 0));
      this.root.add(s, s.target);
      this.spots.push({
        s, kind: l.kind, baseY: l.pos.y, baseTargetY: s.target.position.y,
        flexWeight: wingFlexWeight(l.pos.z, Math.max(1, this.geometryType.span * 0.5)),
      });
    }
    this._beamActive = true;
  }
  _detachBeamLights() {
    if (!this._beamActive) return;
    for (const item of this.spots) {
      this.root.remove(item.s, item.s.target);
      item.s.dispose?.();
    }
    this.spots.length = 0;
    this._beamActive = false;
    if (!this.player) ACTIVE_AI_BEAM_VISUALS.delete(this);
  }
  _updateBeamAccess(dist) {
    const night = this.state.night || 0;
    if (this.player) { this._attachBeamLights(); return; }
    const wants = night > 0.12 && dist < 850;
    if (!wants) { this._detachBeamLights(); return; }
    this._beamDist = dist;
    if (this._beamActive) return;
    if (ACTIVE_AI_BEAM_VISUALS.size >= MAX_AI_BEAM_VISUALS) {
      let far = null, farDist = -1;
      for (const v of ACTIVE_AI_BEAM_VISUALS) if (v._beamDist > farDist) { far = v; farDist = v._beamDist; }
      if (!far || dist >= farDist) return;
      far._detachBeamLights();
    }
    ACTIVE_AI_BEAM_VISUALS.add(this);
    this._attachBeamLights();
  }
  _updateWindowGlow(dist) {
    const st = this.state, cat = this.type.cat;
    const passengerCabin = ['narrow', 'wide', 'jumbo', 'regional', 'bizjet'].includes(cat) && cat !== 'cargo';
    const poweredCabin = passengerCabin && st.lights.cabin && st.night > 0.08 && (this.player || dist < 1700);
    if (!poweredCabin) {
      if (this.windowGlow) {
        this.windowGlow.material.opacity = 0;
        if (!this.player && dist > 2200) {
          this.root.remove(this.windowGlow);
          this.windowGlow.geometry.dispose();
          this.windowGlow.material.dispose();
          this.windowGlow = null;
        }
      }
      return;
    }
    if (!this.windowGlow) {
      const prof = fuselageProfile(this.type);
      const xN = this.info.xN;
      const s0 = this.type.nose.len * this.type.D + Math.max(1.2, this.type.D * 0.28);
      const s1 = this.type.L - this.type.tail.len * this.type.D - 2.0;
      const count = Math.min(36, Math.max(8, Math.floor((s1 - s0) / (cat === 'wide' || cat === 'jumbo' ? 1.15 : 0.95))));
      const positions = [];
      for (let side = -1; side <= 1; side += 2) {
        for (let n = 0; n < count; n++) {
          const along = s0 + (s1 - s0) * (n / Math.max(1, count - 1));
          const p = fusPoint(prof, xN, along, side * 1.12, 1.004);
          positions.push(p.x, p.y, p.z);
        }
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      const material = new THREE.PointsMaterial({
        color: 0xffc98b, size: 2.8, sizeAttenuation: false,
        transparent: true, opacity: 0, depthWrite: false,
      });
      this.windowGlow = new THREE.Points(geometry, material);
      this.windowGlow.name = 'illuminated-passenger-windows';
      this.windowGlow.frustumCulled = false;
      this.windowGlow.renderOrder = 11;
      this.root.add(this.windowGlow);
    }
    const brightness = st.cabinBrightness ?? 0.55;
    this.windowGlow.material.opacity = Math.max(0, Math.min(0.82, brightness * (0.18 + st.night * 0.82) * 0.72));
    this.windowGlow.material.size = dist < 600 ? 3.2 : 2.3;
  }
  _lights(dt, time, dist) {
    const st = this.state, Ls = this.info.lights, col = this.glow.geometry.attributes.color;
    this._updateBeamAccess(dist);
    this._updateWindowGlow(dist);
    const lt = st.lights;
    const strobeT = (time + this.strobePhase) % 1.2;
    const strobeOn = lt.strobe && (strobeT < 0.05 || (strobeT > 0.12 && strobeT < 0.17));
    const beaconT = (time * 1.0 + this.beaconPhase) % 1.0;
    const beaconK = lt.beacon ? Math.max(0, Math.sin(beaconT * Math.PI * 2)) ** 6 : 0;
    const vis = 0.35 + 0.65 * st.night; // lights visible less in daylight
    const lightPosition = this.glow.geometry.attributes.position;
    const flex = this.wingFlexCurrent || 0;
    if (Math.abs(flex - this._lightFlexApplied) > 0.0005) {
      for (let i = 0; i < Ls.length; i++) {
        const k = i * 3;
        lightPosition.setY(i, this.lightBasePositions[k + 1] + flex * (this.lightFlexWeights[i] || 0));
      }
      lightPosition.needsUpdate = true;
      this._lightFlexApplied = flex;
    }
    Ls.forEach((l, i) => {
      let k = 0;
      switch (l.kind) {
        case 'navL': case 'navR': case 'navT': k = lt.nav ? 1 : 0; break;
        case 'strobe': case 'strobeT': k = strobeOn ? 3 : 0; break;
        case 'beacon': k = beaconK * 1.6; break;
        case 'landing': k = lt.landing && st.gear > 0.9 ? 1.6 : 0; break;
        case 'taxi': k = lt.taxi && st.gear > 0.9 ? 1.2 : 0; break;
        case 'turnoff': k = lt.turnoff ? 1.0 : 0; break;
        case 'logo': k = lt.logo ? 0.6 : 0; break;
        case 'wing': k = lt.wing ? 0.6 : 0; break;
      }
      k *= l.kind.startsWith('strobe') ? 1 : vis;
      col.setXYZ(i, l.color[0] * k, l.color[1] * k, l.color[2] * k);
    });
    col.needsUpdate = true;
    for (const s of this.spots) {
      const flexY = (this.wingFlexCurrent || 0) * (s.flexWeight || 0);
      s.s.position.y = s.baseY + flexY;
      s.s.target.position.y = s.baseTargetY + flexY;
      const on = s.kind === 'taxi' ? lt.taxi : s.kind === 'turnoff' ? lt.turnoff : lt.landing;
      const scale = s.kind === 'turnoff' ? 26 : s.kind === 'taxi' ? 60 : 400;
      s.s.intensity = on && st.gear > 0.9 ? scale * (0.15 + st.night * 0.85) : 0;
    }
    if (this.cabinGlow) this.cabinGlow.intensity = this.player && st.lights.cabin ? 1.5 * (st.cabinBrightness ?? 0.55) * (0.22 + st.night * 0.78) : 0;
  }
  dispose() {
    this._detachBeamLights();
    if (this.cabinGlow) { this.root.remove(this.cabinGlow); this.cabinGlow.dispose?.(); this.cabinGlow = null; }
    if (this.windowGlow) { this.root.remove(this.windowGlow); this.windowGlow.geometry.dispose(); this.windowGlow.material.dispose(); this.windowGlow = null; }
    this.root.removeFromParent();
    this.glow.geometry.dispose();
    // Dynamic wing skins and control-surface buffers are unique to this aircraft instance.
    for (const wing of this.wingFlexMeshes || []) wing.geometry.dispose();
    for (const patch of this.wingFlexSurfaceMeshes || []) patch.geometry.dispose();
  }
}

export function defaultVisualState(t) {
  const n = engineCount(t);
  return {
    flaps: 0, slats: 0, ailL: 0, ailR: 0, elev: 0, rudder: 0, speedbrake: 0, groundSpoilers: 0,
    gear: 1, n1: new Array(n).fill(0), rev: new Array(n).fill(0), steer: 0, wheelRot: [0, 0], compress: [0, 0, 0, 0, 0],
    lights: { nav: false, beacon: false, strobe: false, landing: false, taxi: false, turnoff: false, logo: false, wing: false, cabin: false, reading: false },
    cabinBrightness: 0.55,
    doors: {}, doorPos: {}, vapor: 0, wingFlex: 0, night: 0,
  };
}

export function engineCount(t) { return t.engines.single ? 1 : t.engines.type === 'rear' ? 2 : t.engines.pos.length * 2; }
export { TYPES, AIRLINES };
