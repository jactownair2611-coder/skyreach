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

  // Dedicated 737-800 pressure-shell profile: independently shaped radome,
  // flight-deck crown and tapered tail, rather than the generic airliner profile.
  if (t.id === 'B738') return (s) => {
    let yT, yB, hw;
    if (s < nl) {
      const u = clamp(s / nl, 0, 1), b = 1 - Math.pow(1 - u, 2);
      const crown = smoothstep(0.34, 0.96, u);
      yT = -d + (Hh + d) * Math.pow(b, 0.54) + 0.035 * Hh * crown;
      yB = -d - (Hh - d) * Math.pow(b, 0.46);
      hw = R * Math.pow(b, 0.52);
    } else if (s > L - tl) {
      const u = clamp((s - (L - tl)) / tl, 0, 1);
      yT = Hh - (Hh - (yEnd + re)) * Math.pow(u, 1.62);
      yB = -Hh + (Hh + yEnd - re) * (1 - Math.pow(1 - u, 1.38));
      hw = re + (R - re) * Math.pow(Math.max(0, (yT - yB) / (2 * Hh)), 0.92);
    } else { yT = Hh; yB = -Hh; hw = R; }
    return { yT, yB, hw, yM: (yT + yB) / 2 };
  };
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
    B38M: { maxAT: 2.52 },
    A20N: { sharklet: 2.43, a320fence: 1.82 },
    A21N: { sharklet: 2.43, a320fence: 1.82 },
    A319: { sharklet: 2.43 }, A320: { sharklet: 2.43 },
    A333: { a330: 1.2 }, A332: { a330: 1.2 }, A343: { a330: 1.2 }, A346: { a330: 1.2 },
    A388: { a330: 1.8 }, A339: { sharklet: 1.85 },
    A359: { a350: 2.3 }, A35K: { a350: 2.3 },
    B737: { blended: 2.44 }, B739: { blended: 2.44 },
    B752: { blended: 2.5 }, B753: { blended: 2.5 },
    B763: { blended: 3.4 }, B763F: { blended: 3.4 },
    E170: { canted: 1.25 }, E175: { canted: 1.65 },
    E190: { canted: 1.35 }, E195: { canted: 1.4 },
    B744: { canted: 1.8 }, BCS3: { canted: 1.75 },
    CRJ2: { crj: 1.1 }, CRJ7: { crj: 1.4 }, CRJ9: { crj: 1.4 }, CRJX: { crj: 1.4 },
    GLF6: { blended: 1.7 }, GL7T: { blended: 1.7 },
    LJ75: { canted: 1.1 }, E55P: { canted: 0.9 }, E145: { canted: 0.75 }, PC12: { canted: 0.55 },
  };
  return heights[typeId]?.[variant] ?? (baseType.wingtipH || 1.5);
}
function rakedWingtipLength(t) {
  if (['B77W', 'B77L'].includes(t.id)) return 1.94;
  if (['B748', 'B748F'].includes(t.id)) return 1.9;
  if (t.id === 'B764') return 1.7;
  if (['B788', 'B789', 'B78X'].includes(t.id)) return 2.45;
  if (t.id === 'E175E2') return 1.95;
  if (t.id === 'E290') return 2.25;
  if (t.id === 'E195E2') return 2.55;
  return t.cat === 'regional' ? 1.8 : 2.1;
}
function wingtipSpec(t, type = t.wingtip) {
  const h = t.wingtipH || wingtipHeightFor(t.id, type, t);
  // Preserve approved custom geometry on the MAX, A350, A330/A340 and A330neo.
  if (type === 'maxAT') {
    return { type, profile: 'maxATUpper', height: 2.15, reach: 0.78, rollDeg: 73,
      tipChord: 0.48, tc: 0.086,
      lower: { profile: 'maxATLower', direction: 'down', height: 0.82, reach: 0.92,
        rollDeg: -18, tipChord: 0.40, tc: 0.070 } };
  }

  if (type === 'a330' && t.id !== 'A388') {
    if (t.id === 'A388') {
      // A380: compact upper/lower wingtip fences, not an A330-sized fin.
      return { type, profile: 'a380Fence', height: 1.34, reach: 0.22, cant: 4,
        sweep: 24, rootChord: 0.72, tipChord: 0.31, tc: 0.080, rootBlend: 0.30,
        trailingEdgeBias: 0.035,
        lower: { profile: 'a380FenceLower', direction: 'down', height: 0.56, reach: 0.26,
          cant: 7, sweep: 20, rootChord: 0.48, tipChord: 0.29, tc: 0.066, rootBlend: 0.24,
          trailingEdgeBias: 0.02 } };
    }
    // A330ceo/A340: a compact, strongly swept single canted winglet.
    // It is not the dual-fence configuration used by the A380.
    return { type, profile: 'a330ClassicWinglet', height: h || 1.2, reach: 0.38,
      rollDeg: 60, tipChord: 0.43, tc: 0.086, rootThickness: 1.02 };
  }

  if (type === 'a350') {
    // A350-900/-1000 use the same integrated swept, upturned wingtip.
    // The -1000 receives only a slight scale adjustment; the shape family
    // and broad rounded tip remain common to both variants.
    const is1000 = t.id === 'A35K';
    return { type, profile: 'a350HybridRaked',
      // Airbus's A350 tip adds about 2.9 m of span per side and rises
      // roughly 2.3 m. Keep both variants on the same wing geometry.
      height: h || 2.30,
      reach: 2.875,
      rollDeg: 72, tipChord: 0.42, tc: 0.082, rootThickness: 1.0,
      rootBlend: 0.42, risePower: 0.92, reachPower: 1.12 };
  }

  if (type === 'sharklet' && t.id === 'A339') {
    return { type, profile: 'a330neoSharklet', height: 1.85, reach: 0.72,
      cant: 13, sweep: 41, rootChord: 0.98, tipChord: 0.29, tc: 0.086,
      rootBlend: 0.40, rollStart: 0.44, risePower: 0.94, reachPower: 1.18,
      edgeSweep: 0.22, trailingEdgeBias: 0.045 };
  }
  if (type === 'none') return { type, height: 0, reach: 0 };
  if (type === 'raked' || type === 'raked787') {
    return { type, rake: rakedWingtipLength(t), upturn: type === 'raked787' ? 0.48 : 0.24 };
  }
  if (type === 'blended') {
    return { type, height: h, cant: 12, radius: 0.35, sweep: 39, rootChord: 0.92, tipChord: 0.13, tc: 0.095 };
  }
  if (type === 'sharklet') {
    return { type, height: h || 2.43, cant: 15, radius: 0.25, sweep: 37, rootChord: 0.9, tipChord: 0.11, tc: 0.09 };
  }
  if (type === 'a320fence') {
    return { type, height: 1.82, cant: 3, radius: 0.08, sweep: 24, rootChord: 0.68, tipChord: 0.12, tc: 0.075,
      lower: { height: 0.76, cant: 5, radius: 0.045, sweep: 18, rootChord: 0.43, tipChord: 0.12, tc: 0.065 } };
  }
  if (type === 'a330') {
    return { type, height: h || 2.74, cant: 4, radius: 0.12, sweep: 31, rootChord: 0.7, tipChord: 0.14, tc: 0.08,
      lower: { height: 0.95, cant: 7, radius: 0.06, sweep: 25, rootChord: 0.48, tipChord: 0.12, tc: 0.07 } };
  }
  if (type === 'a350') {
    return { type, height: h || 4.4, curved: true, reach: 0.92, sweep: 46, rootChord: 0.94, tipChord: 0.045, tc: 0.075 };
  }
  if (type === 'scimitar') {
    return { type, height: 2.44, cant: 12, radius: 0.2, sweep: 50, rootChord: 0.83, tipChord: 0.085, tc: 0.085,
      lower: { height: 1.37, cant: 25, radius: 0.035, sweep: 48, rootChord: 0.48, tipChord: 0.055, tc: 0.07 } };
  }
  if (type === 'maxAT') {
    // 737 MAX Advanced Technology dual-feather device. The two blades use
    // independent planforms and curved root transitions rather than mirrored
    // generic canted winglets. Heights are modeled blade rises, not ground clearances.
    return { type, height: 2.15, reach: 0.78, sweep: 41, rootChord: 0.94, tipChord: 0.15, tc: 0.075,
      lower: { height: 0.78, reach: 0.92, sweep: 34, rootChord: 0.62, tipChord: 0.075, tc: 0.058 } };
  }
  if (type === 'crj') {
    return { type, height: h || 1.4, cant: 16, radius: 0.18, sweep: 36, rootChord: 0.86, tipChord: 0.13, tc: 0.08 };
  }
  // E-Jet / A220 / business-aircraft canted winglets have a narrower blade
  // and aircraft-specific height values supplied by wingtipHeightFor().
  let cant = 22, sweep = 34, radius = 0.2, rootChord = 0.82, tipChord = 0.12;
  if (t.id === 'B744') { cant = 14; sweep = 31; radius = 0.26; rootChord = 0.88; tipChord = 0.2; }
  else if (t.id === 'BCS3') { cant = 21; sweep = 42; radius = 0.24; rootChord = 0.86; tipChord = 0.1; }
  else if (['E170', 'E175', 'E190', 'E195'].includes(t.id)) { cant = 23; sweep = 39; radius = 0.19; rootChord = 0.84; tipChord = 0.11; }
  else if (['LJ75', 'E55P', 'E145', 'PC12'].includes(t.id)) { cant = 27; sweep = 32; radius = 0.13; rootChord = 0.78; tipChord = 0.1; }
  return { type, height: h, cant, radius, sweep, rootChord, tipChord, tc: 0.075 };
}
function wingtipProjectedReach(spec) {
  if (!spec || spec.curved || Number.isFinite(spec.reach)) return spec?.reach || 0;
  const a = (90 - spec.cant) * DEG;
  const r = Math.min(spec.radius, spec.height * 0.24);
  const arcY = r * (1 - Math.cos(a));
  return r * Math.sin(a) + Math.max(0, spec.height - arcY) * Math.cos(a) / Math.max(0.01, Math.sin(a));
}
function wingtipSpanReach(t) {
  const spec = wingtipSpec(t);
  if (!spec || spec.type === 'none' || spec.rake) return 0;
  const top = wingtipProjectedReach(spec);
  const lower = spec.lower ? wingtipProjectedReach(spec.lower) : 0;
  return Math.max(top, lower);
}
function wingPlanform(t, side, xN) {
  const raked = t.wingtip === 'raked' || t.wingtip === 'raked787';
  const rake = raked ? rakedWingtipLength(t) : 0;
  const tipExt = raked ? 0 : wingtipSpanReach(t);
  const b = t.span / 2;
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
  return { st, b0, z0, rake, tipExt, xLE0, sweepLE, yRoot, G, chordAt, side };
}
function cantedWingletStations(tip, side, spec) {
  const out = [];
  const h = spec.height, radius = Math.min(spec.radius, h * 0.28);
  const cant = clamp(spec.cant, 2, 88);
  const psiMax = (90 - cant) * DEG;
  const arcY = radius * (1 - Math.cos(psiMax));
  const arcZ = radius * Math.sin(psiMax);
  const n = 96;
  for (let i = 1; i <= n; i++) {
    const u = i / n;
    // A cubic easing transition gives the root a continuous, sculpted
    // shoulder; the outer blade then follows its designed cant angle.
    const blend = smoothstep(0, 0.30, u);
    const psi = psiMax * Math.min(1, u / 0.30);
    const arcProgress = Math.min(1, u / 0.30);
    const arcAngle = psiMax * arcProgress;
    let y = radius * (1 - Math.cos(arcAngle));
    let z = radius * Math.sin(arcAngle);
    if (u > 0.30) {
      const d = (h - arcY) * ((u - 0.30) / 0.70) / Math.max(0.01, Math.sin(psiMax));
      y = arcY + d * Math.sin(psiMax);
      z = arcZ + d * Math.cos(psiMax);
    }
    const taper = Math.pow(u, 0.82);
    const chordRatio = lerp(spec.rootChord, spec.tipChord, smoothstep(0, 1, taper));
    const chord = tip.chord * chordRatio;
    const le = tip.le.clone();
    const sweep = h * Math.tan(spec.sweep * DEG) * Math.pow(u, 1.16);
    le.x -= sweep + (tip.chord - chord) * 0.30 * u;
    le.y += y;
    le.z += z * side;
    out.push({
      le, chord,
      tc: lerp(tip.tc * 0.94, spec.tc || 0.065, u),
      roll: side * (tip.roll * side + psiMax * blend),
      twist: lerp(tip.twist || 0, -0.35 * DEG, u),
      v: 1
    });
  }
  return out;
}
// Dedicated 737 MAX AT upper feather: a long swept-back blade with a
// broad, smoothly blended root and a fine rounded tip.
function maxATUpperStations(tip, side, spec) {
  // Sculpted MAX AT upper feather: a broad, blended shoulder that sweeps
  // aft and tapers continuously into a short, rounded aerodynamic tip.
  const out = [], n = 192;
  const h = spec.height || 2.15;
  const reach = spec.reach || 0.78;
  const rootLE = tip.le.clone();
  const rootTE = sectionPoint(tip, 1, 0);
  const rootChordVector = rootTE.clone().sub(rootLE);
  const rootChord = rootChordVector.length();
  const rootChordDir = rootChordVector.clone().normalize();

  // The leading edge carries most of the sweep. The trailing edge follows a
  // shallower curve, creating a visibly tapered feather rather than a slab.
  const upperLE = rootLE.clone().add(V(-0.58 * h, 1.00 * h, side * 0.78 * reach));
  const upperTE = upperLE.clone()
    .addScaledVector(rootChordDir, rootChord * 0.25)
    .add(V(-0.025 * h, 0, 0));

  const leP1 = rootLE.clone().add(V(-0.018 * h, 0.12 * h, side * 0.06 * reach));
  const leP2 = upperLE.clone().add(V(0.19 * h, -0.34 * h, -side * 0.22 * reach));
  const teP1 = rootTE.clone().add(V(-0.008 * h, 0.14 * h, side * 0.045 * reach));
  const teP2 = upperTE.clone().add(V(0.075 * h, -0.38 * h, -side * 0.20 * reach));

  const bezier = (p0, p1, p2, p3, u) => {
    const v = 1 - u, v2 = v * v, u2 = u * u;
    return p0.clone().multiplyScalar(v2 * v)
      .addScaledVector(p1, 3 * v2 * u)
      .addScaledVector(p2, 3 * v * u2)
      .addScaledVector(p3, u2 * u);
  };

  for (let i = 1; i <= n; i++) {
    const u = 0.5 - 0.5 * Math.cos(Math.PI * i / n);
    const le = bezier(rootLE, leP1, leP2, upperLE, u);
    const te = bezier(rootTE, teP1, teP2, upperTE, u);
    const chordVec = te.clone().sub(le);
    const chord = Math.max(rootChord * 0.105, chordVec.length());
    const cd = chordVec.normalize();

    // Roll and twist follow the local blade frame so the airfoil does not
    // remain a flat plate as the planform curves upward.
    const rollProgress = smoothstep(0.015, 0.78, u);
    const roll = side * (tip.roll * side + 76 * DEG * rollProgress);
    const twist = lerp(tip.twist || 0, -0.55 * DEG, u);
    const nominalUp = V(0, Math.cos(roll), -Math.sin(roll))
      .multiplyScalar(Math.cos(twist))
      .add(V(1, 0, 0).multiplyScalar(Math.sin(twist)));
    const up = nominalUp.addScaledVector(cd, -nominalUp.dot(cd)).normalize();

    // Preserve a rounded finite tip while reducing thickness and camber
    // progressively toward the end of the feather.
    const taper = smoothstep(0.08, 1, u);
    const thicknessShape = lerp(1.0, 0.68, taper);
    const tc = Math.max(0.038, lerp(tip.tc * 0.94, spec.tc || 0.078, u) * thicknessShape);
    const camber = 0.018 + 0.012 * Math.sin(Math.PI * u);

    out.push({
      le, chord, tc, camber, roll, twist, v: 1,
      _f: { cd, up }
    });
  }
  return out;
}
function maxATLowerStations(tip, side, spec) {
  // Independent lower AT feather with a flatter, outward-running planform.
  return profiledWingletStations(tip, side, { ...spec, profile: 'maxATLower', direction: 'down', rollDeg: -18 });
}
function a350HybridWingtipStations(tip, side, spec) {
  const out = [], n = spec.segments || 144;
  const h = spec.height || 2.3, reach = spec.reach || 0.95;
  const leSweep = (spec.sweep || 43) * DEG;
  const teSweep = (spec.trailingSweep || 29) * DEG;
  const rootBlend = clamp(spec.rootBlend ?? 0.76, 0.2, 0.95);
  for (let i = 1; i <= n; i++) {
    const u = i / n;
    const eased = smoothstep(0, 1, u);
    const rootEase = smoothstep(0, rootBlend, u);
    const rise = h * (0.08 * u + 0.92 * Math.pow(u, spec.risePower || 1.12));
    const span = reach * (0.08 * u + 0.92 * Math.pow(u, spec.reachPower || 1.18));
    const leX = h * Math.tan(leSweep) * Math.pow(u, spec.sweepPower || 1.28);
    const teX = h * Math.tan(teSweep) * Math.pow(u, 1.08);
    const chordRatio = lerp(spec.rootChord || 0.98, spec.tipChord || 0.24,
      Math.pow(smoothstep(0, 1, u), 0.92));
    const chord = tip.chord * Math.max(0.14, chordRatio + (teX - leX) / Math.max(1, tip.chord) * 0.16
      + (spec.trailingEdgeBias || 0) * Math.sin(Math.PI * u) ** 2);
    const le = tip.le.clone();
    le.x -= leX + (tip.chord - chord) * (spec.edgeSweep ?? 0.12) * u;
    le.y += rise;
    le.z += span * side;
    // Curved upturn: starts nearly coplanar with the wing and progressively
    // cants upward, ending at an oblique angle rather than a vertical fence.
    const rollProgress = smoothstep(0.02, 1, u);
    const roll = (spec.rollDeg || 58) * DEG * (0.10 + 0.90 * rollProgress);
    out.push({
      le, chord, tc: lerp(tip.tc * 0.96, spec.tc || 0.078, eased),
      roll: side * (tip.roll * side + roll * rootEase),
      twist: lerp(tip.twist || 0, -0.25 * DEG, u), v: 1
    });
  }
  return out;
}
function wingtipStations(t, tip, side) {
  const spec = wingtipSpec(t);
  if (!spec || spec.type === 'none') return [];
  if (spec.type === 'maxAT') return maxATUpperStations(tip, side, spec);
  if (spec.profile === 'a350HybridRaked') return profiledWingletStations(tip, side, spec);
  if (spec.profile) return profiledWingletStations(tip, side, spec);
  if (spec.rake) {
    const out = [], length = spec.rake, n = 96;
    for (let i = 1; i <= n; i++) {
      const u = i / n;
      const spanShape = 0.06 * u + 0.94 * smoothstep(0, 1, u);
      const dz = length * spanShape;
      const sweep = lerp(t.sweep + 8, t.sweep + 26, smoothstep(0, 1, u));
      // Preserve a real wing-like chord near the root; a raked tip is not a
      // thin vertical blade. Taper it gradually toward the outboard end.
      const chord = tip.chord * lerp(0.98, 0.34, Math.pow(u, 0.88));
      const le = tip.le.clone();
      le.x -= dz * Math.tan(sweep * DEG) + (tip.chord - chord) * 0.18 * u;
      le.y += spec.upturn * Math.pow(u, 1.7);
      le.z += dz * side;
      out.push({ le, chord, tc: lerp(tip.tc, tip.tc * 0.78, u),
        roll: side * (tip.roll * side + 0.045 * u),
        twist: lerp(tip.twist || 0, -0.15 * DEG, u), v: 1 });
    }
    return out;
  }
  if (spec.curved) {
    const out = [], n = 96;
    for (let i = 1; i <= n; i++) {
      const u = i / n;
      const rise = spec.height * u;
      const chord = tip.chord * lerp(spec.rootChord, spec.tipChord, Math.pow(u, 0.9));
      const le = tip.le.clone();
      le.x -= spec.height * Math.tan(spec.sweep * DEG) * Math.pow(u, 1.35) + (tip.chord - chord) * 0.28 * u;
      le.y += rise;
      le.z += spec.reach * Math.pow(u, 1.25) * side;
      out.push({ le, chord, tc: lerp(tip.tc * 0.92, spec.tc, u), roll: side * (tip.roll * side + 0.35 * u), twist: lerp(tip.twist || 0, 0, u), v: 1 });
    }
    return out;
  }
  return cantedWingletStations(tip, side, spec);
}
function wingtipLowerStations(t, tip, side) {
  const spec = wingtipSpec(t);
  if (!spec?.lower) return [];
  const lower = spec.lower;
  if (spec.type === 'maxAT') return maxATLowerStations(tip, side, lower);
  if (lower.profile) return profiledWingletStations(tip, side, lower);
  const out = [], h = lower.height, radius = Math.min(lower.radius, h * 0.22);
  const psiMax = (90 - lower.cant) * DEG;
  const arcY = radius * (1 - Math.cos(psiMax));
  const arcZ = radius * Math.sin(psiMax);
  const n = 64;
  for (let i = 1; i <= n; i++) {
    const u = i / n;
    let down, z, psi;
    if (u <= 0.25) {
      psi = psiMax * u / 0.25;
      down = radius * (1 - Math.cos(psi));
      z = radius * Math.sin(psi);
    } else {
      const d = (h - arcY) * ((u - 0.25) / 0.75) / Math.max(0.01, Math.sin(psiMax));
      down = arcY + d * Math.sin(psiMax);
      z = arcZ + d * Math.cos(psiMax);
      psi = psiMax;
    }
    const chord = tip.chord * lerp(lower.rootChord, lower.tipChord, Math.pow(u, 0.9));
    const le = tip.le.clone();
    le.x -= h * Math.tan(lower.sweep * DEG) * Math.pow(u, 1.15) + (tip.chord - chord) * 0.28 * u;
    le.y -= down;
    le.z += z * side;
    out.push({ le, chord, tc: lerp(tip.tc * 0.8, lower.tc || 0.06, u), roll: side * (tip.roll * side - (psi || 0)), twist: 0, v: 1 });
  }
  return out;
}
// Aircraft-specific loft control nets. The leading and trailing edges are
// independent curves; the chord is derived from the distance between them.
// This avoids the old "thin triangular fin" look and gives each airframe its
// own planform, root shoulder, washout, airfoil thickness and rounded tip.
const WINGLET_CONTROL_PROFILES = {
  'maxATUpper': [
    // Broad-root upper fin, smoothly tapering before a rounded, finite-chord tip.
    [0,0,0,0,0,0,0,1,.020],[.08,.018,.045,.035,.012,.04,.15,1,.023],
    [.20,.075,.16,.12,.045,.18,.30,1.02,.028],[.40,.27,.37,.31,.13,.46,.65,.99,.033],
    [.62,.57,.65,.62,.28,.76,1.05,.92,.035],[.82,.82,.88,.82,.52,.94,1.45,.84,.031],
    [.94,.95,.97,.90,.62,.99,1.85,.77,.026],[1,1,1,.92,.65,1,2.1,.73,.023]
  ],
  'maxATLower': [
    // Lower feather is a swept, outward-running blade rather than a square plate.
    [0,0,0,0,0,0,0,1,.018],[.12,.04,.09,.08,.02,.09,.12,1,.020],
    [.30,.16,.29,.25,.04,.30,.25,.98,.024],[.55,.44,.60,.46,.07,.60,.42,.91,.027],
    [.80,.76,.86,.65,.10,.90,.72,.82,.023],[.94,.93,.98,.77,.11,.98,.92,.75,.019],
    [1,1,1,.82,.12,1,1.05,.71,.016]
  ],
  '737Blended': [
    [0,0,0,0,0,0,0,1.00,0.018],[.05,.005,.025,.003,.012,.025,.1,1.00,.020],
    [.14,.030,.080,.028,.078,.13,.3,1.02,.024],[.29,.12,.20,.12,.17,.35,.7,1.02,.029],
    [.48,.32,.40,.32,.27,.64,1.0,.97,.031],[.68,.60,.65,.61,.42,.86,1.6,.91,.027],
    [.88,.87,.88,.88,.62,.98,2.1,.81,.019],[1,1,1,1.04,.72,1,2.5,.72,.013]
  ],
  '757Blended': [
    [0,0,0,0,0,0,0,1.00,.018],[.06,.006,.02,.004,.014,.02,.1,1,.020],
    [.16,.035,.08,.035,.09,.12,.2,1.04,.024],[.31,.13,.22,.14,.19,.33,.5,1.03,.029],
    [.50,.35,.43,.35,.29,.62,.9,.99,.031],[.71,.64,.68,.64,.45,.86,1.5,.92,.027],
    [.89,.88,.89,.91,.65,.98,2.0,.82,.019],[1,1,1,1.06,.77,1,2.4,.74,.013]
  ],
  '767Blended': [
    [0,0,0,0,0,0,0,1.00,.018],[.05,.004,.02,.003,.012,.02,.1,1,.020],
    [.15,.025,.07,.025,.065,.12,.2,1.05,.024],[.30,.11,.19,.11,.16,.32,.5,1.04,.029],
    [.50,.32,.42,.30,.25,.61,.8,1.00,.031],[.72,.63,.69,.59,.40,.86,1.5,.94,.027],
    [.90,.89,.91,.87,.61,.98,2.0,.85,.019],[1,1,1,1.00,.74,1,2.3,.76,.013]
  ],
  'airbusSharklet': [
    [0,0,0,0,0,0,0,1.00,.018],[.06,.008,.025,.006,.018,.025,.1,1,.020],
    [.16,.045,.09,.040,.095,.14,.3,1.04,.024],[.32,.16,.23,.16,.20,.38,.6,1.02,.029],
    [.52,.40,.46,.39,.30,.68,1.0,.96,.031],[.73,.69,.72,.68,.46,.90,1.5,.88,.026],
    [.90,.91,.93,.94,.66,.99,2.0,.78,.018],[1,1,1,1.10,.74,1,2.4,.70,.013]
  ],
  'a330neoSharklet': [
    // A330neo Sharklet: swept, curved and narrower toward a softly rounded tip.
    [0,0,0,0,0,0,0,1,.020],[.06,.012,.03,.035,.008,.035,.12,1,.022],
    [.16,.06,.10,.12,.025,.15,.32,1.03,.027],[.32,.19,.25,.29,.06,.39,.62,1.0,.033],
    [.52,.43,.48,.50,.12,.70,1.0,.94,.037],[.73,.71,.74,.72,.20,.91,1.5,.86,.033],
    [.90,.92,.94,.90,.27,.99,2.0,.77,.026],[1,1,1,.98,.32,1,2.35,.70,.022]
  ],
  'a330ClassicWinglet': [
    // A330ceo classic canted fin: a compact shoulder, swept curved leading edge,
    // a gentler trailing-edge sweep and a rounded top rather than a broad slab.
    [0,0,0,0,0,0,0,1.00,.020],[.07,.018,.025,.07,.012,.06,.12,1,.023],
    [.18,.085,.09,.22,.025,.20,.30,.98,.029],[.36,.27,.20,.43,.055,.48,.62,.93,.036],
    [.56,.56,.30,.69,.095,.73,1.0,.86,.041],[.76,.80,.38,.88,.13,.91,1.35,.78,.037],
    [.92,.95,.43,1.02,.17,.985,1.75,.71,.031],[1,1,.45,1.08,.20,1,2.0,.68,.027]
  ],
  'a380Fence': [
    [0,0,0,0,0,0,0,1,.018],[.08,.015,.03,.012,.025,.04,.1,1,.020],
    [.22,.09,.11,.07,.09,.22,.2,1.02,.024],[.42,.28,.30,.20,.18,.52,.4,.98,.027],
    [.64,.58,.60,.40,.32,.82,.8,.91,.025],[.84,.84,.86,.82,.28,.97,1.2,.82,.018],
    [1,1,1,.99,.15,1,1.6,.72,.012]
  ],
  'a380FenceLower': [
    [0,0,0,0,0,0,0,1,.016],[.12,.025,.05,.018,.035,.08,.1,1,.018],
    [.30,.13,.18,.09,.12,.32,.2,.98,.021],[.55,.44,.48,.30,.24,.68,.4,.92,.023],
    [.80,.78,.82,.91,.28,.93,.8,.82,.017],[1,1,1,1.20,.16,1,1.1,.72,.011]
  ],
  'a320Fence': [
    [0,0,0,0,0,0,0,1,.018],[.07,.01,.025,.008,.02,.03,.1,1,.020],
    [.19,.06,.10,.05,.09,.18,.2,1.03,.024],[.38,.23,.28,.20,.21,.47,.5,1.0,.028],
    [.61,.57,.63,.47,.36,.80,.9,.92,.026],[.84,.87,.91,.94,.44,.97,1.5,.82,.018],
    [1,1,1,1.15,.50,1,2.0,.72,.012]
  ],
  'airbusFenceLower': [
    [0,0,0,0,0,0,0,1,.016],[.12,.025,.045,.02,.04,.08,.1,1,.018],
    [.30,.14,.17,.11,.12,.32,.2,.98,.021],[.55,.46,.48,.35,.27,.69,.4,.91,.023],
    [.82,.82,.85,1.10,.35,.95,.8,.80,.017],[1,1,1,1.30,.30,1,1.1,.70,.011]
  ],
  '737ScimitarUpper': [
    [0,0,0,0,0,0,0,1,.018],[.06,.006,.02,.005,.015,.025,.1,1,.020],
    [.16,.04,.08,.04,.09,.14,.2,1.03,.024],[.32,.15,.22,.16,.20,.39,.5,1.01,.028],
    [.54,.42,.48,.43,.33,.72,.9,.94,.029],[.76,.72,.77,.75,.50,.94,1.5,.85,.023],
    [.92,.94,.96,.98,.68,.995,2.0,.75,.016],[1,1,1,1.05,.73,1,2.3,.68,.012]
  ],
  '737ScimitarLower': [
    [0,0,0,0,0,0,0,1,.016],[.10,.025,.07,.02,.04,.04,.1,1,.018],
    [.24,.10,.20,.09,.11,.12,.2,.99,.021],[.45,.30,.43,.25,.20,.22,.4,.94,.024],
    [.66,.59,.72,.48,.33,.38,.7,.86,.023],[.86,.86,.93,.70,.46,.60,1.0,.78,.017],
    [1,1,1,.82,.50,.74,1.3,.68,.011]
  ],
  'crj200Winglet': [
    [0,0,0,0,0,0,0,1,.017],[.07,.009,.03,.006,.025,.03,.1,1,.019],
    [.20,.055,.12,.045,.11,.18,.2,1.04,.023],[.40,.24,.32,.19,.22,.48,.4,1.0,.027],
    [.63,.59,.66,.48,.34,.82,.8,.90,.025],[.86,.88,.92,.76,.50,.98,1.3,.79,.017],
    [1,1,1,.84,.54,1,1.7,.70,.011]
  ],
  'crj700900Winglet': [
    [0,0,0,0,0,0,0,1,.018],[.06,.008,.025,.006,.02,.025,.1,1,.020],
    [.17,.04,.09,.035,.09,.15,.2,1.04,.024],[.36,.19,.27,.16,.19,.43,.5,1.01,.028],
    [.60,.53,.62,.44,.32,.79,.9,.91,.026],[.85,.86,.91,.74,.50,.97,1.4,.80,.018],
    [1,1,1,.86,.55,1,1.9,.71,.012]
  ],
  'a220Canted': [
    [0,0,0,0,0,0,0,1,.018],[.07,.009,.03,.008,.025,.03,.1,1,.020],
    [.18,.05,.10,.045,.10,.16,.2,1.04,.024],[.37,.20,.27,.18,.20,.43,.5,1.01,.028],
    [.61,.55,.64,.46,.34,.80,.9,.91,.026],[.86,.87,.92,.76,.52,.98,1.4,.80,.018],
    [1,1,1,.88,.58,1,1.9,.71,.012]
  ],
  'embraerE170': [
    [0,0,0,0,0,0,0,1,.017],[.08,.012,.035,.01,.03,.04,.1,1,.019],
    [.22,.07,.13,.06,.12,.20,.2,1.03,.023],[.43,.27,.34,.23,.24,.52,.4,.99,.026],
    [.66,.61,.69,.52,.36,.84,.8,.90,.024],[.88,.89,.94,.80,.52,.98,1.2,.79,.016],
    [1,1,1,.88,.56,1,1.6,.70,.011]
  ],
  'embraerE175': [
    [0,0,0,0,0,0,0,1,.017],[.07,.01,.03,.008,.026,.035,.1,1,.019],
    [.20,.06,.12,.05,.11,.18,.2,1.04,.023],[.40,.24,.31,.20,.22,.49,.4,1.0,.027],
    [.64,.58,.67,.49,.35,.82,.8,.91,.025],[.87,.88,.93,.78,.52,.98,1.3,.80,.017],
    [1,1,1,.90,.58,1,1.7,.71,.011]
  ],
  'embraerE190': [
    [0,0,0,0,0,0,0,1,.018],[.07,.01,.03,.008,.027,.035,.1,1,.020],
    [.19,.055,.11,.05,.10,.17,.2,1.04,.024],[.39,.23,.30,.20,.22,.48,.4,1.0,.028],
    [.63,.57,.66,.49,.36,.81,.8,.91,.026],[.87,.88,.93,.79,.54,.98,1.4,.80,.018],
    [1,1,1,.92,.60,1,1.8,.71,.012]
  ],
  'embraerE195': [
    [0,0,0,0,0,0,0,1,.018],[.07,.01,.03,.008,.028,.035,.1,1,.020],
    [.19,.055,.11,.05,.11,.17,.2,1.04,.024],[.38,.22,.29,.19,.22,.47,.4,1.0,.028],
    [.62,.56,.65,.48,.36,.80,.8,.91,.026],[.86,.87,.92,.79,.55,.98,1.4,.80,.018],
    [1,1,1,.94,.62,1,1.9,.71,.012]
  ],
  'smallJetCanted': [
    [0,0,0,0,0,0,0,1,.016],[.10,.02,.045,.016,.04,.06,.1,1,.018],
    [.27,.12,.17,.10,.15,.28,.2,1,.022],[.49,.36,.40,.30,.26,.65,.5,.93,.024],
    [.73,.70,.75,.61,.42,.91,.9,.84,.020],[.91,.94,.96,.86,.58,.99,1.4,.74,.014],
    [1,1,1,.94,.62,1,1.7,.66,.010]
  ],
  'pc12Canted': [
    [0,0,0,0,0,0,0,1,.016],[.12,.025,.05,.02,.045,.08,.1,1,.018],
    [.31,.14,.18,.12,.16,.32,.2,.98,.021],[.55,.42,.46,.36,.30,.70,.4,.91,.023],
    [.80,.80,.84,.69,.46,.95,.8,.80,.016],[1,1,1,.96,.64,1,1.3,.68,.010]
  ],
  '747Canted': [
    [0,0,0,0,0,0,0,1,.018],[.07,.009,.03,.008,.026,.03,.1,1,.020],
    [.19,.055,.11,.05,.10,.17,.2,1.04,.024],[.39,.23,.30,.20,.21,.47,.4,1,.028],
    [.63,.57,.66,.49,.35,.81,.8,.91,.026],[.87,.88,.93,.79,.53,.98,1.3,.80,.018],
    [1,1,1,.91,.59,1,1.8,.71,.012]
  ],
  'bizjetBlended': [
    [0,0,0,0,0,0,0,1,.017],[.07,.01,.025,.008,.02,.03,.1,1,.019],
    [.20,.05,.08,.04,.075,.15,.2,1.03,.023],[.40,.22,.25,.18,.17,.42,.4,1,.027],
    [.63,.55,.60,.45,.31,.78,.8,.91,.025],[.87,.87,.91,.74,.48,.97,1.3,.80,.017],
    [1,1,1,.86,.52,1,1.7,.70,.011]
  ],
  'a350HybridRaked': [
    // Broad root that sweeps aft while rising continuously into a tall,
    // near-vertical rounded tip. Independent edge curves keep it airfoil-like.
    [0,0,0,0,0,0,0,1,.018],
    [.06,.008,.045,.018,.025,.018,.05,1,.020],
    [.16,.045,.14,.065,.085,.075,.12,1.015,.023],
    [.30,.14,.29,.17,.20,.21,.24,1.01,.027],
    [.46,.32,.47,.36,.34,.40,.42,.99,.030],
    [.62,.57,.66,.62,.49,.63,.68,.96,.030],
    [.77,.80,.83,.86,.60,.82,.96,.91,.027],
    [.89,.94,.94,1.02,.68,.95,1.24,.86,.023],
    [.97,.99,.99,1.11,.72,.99,1.48,.81,.019],
    [1,1,1,1.18,.76,1,1.62,.78,.016]
  ]
};

function sampleWingletControl(rows, u, column) {
  let i = 0;
  while (i < rows.length - 2 && u > rows[i + 1][0]) i++;
  const a = rows[Math.max(0, i - 1)], b = rows[i], c = rows[i + 1], d = rows[Math.min(rows.length - 1, i + 2)];
  const t = clamp((u - b[0]) / Math.max(1e-5, c[0] - b[0]), 0, 1);
  const t2 = t * t, t3 = t2 * t;
  const value = 0.5 * ((2 * b[column]) + (-a[column] + c[column]) * t
    + (2 * a[column] - 5 * b[column] + 4 * c[column] - d[column]) * t2
    + (-a[column] + 3 * b[column] - 3 * c[column] + d[column]) * t3);
  const lo = Math.min(b[column], c[column]), hi = Math.max(b[column], c[column]);
  return clamp(value, lo - (hi - lo) * 0.08, hi + (hi - lo) * 0.08);
}

// Spline-loft a true airfoil winglet: independently sculpted leading and
// trailing edges, a compound-curved shoulder, changing cant/twist, and
// family-specific thickness/camber. The profile rows are not transformed
// rectangles; they define the actual aerodynamic surface.
function profiledWingletStations(tip, side, spec) {
  const rows = WINGLET_CONTROL_PROFILES[spec.profile] || WINGLET_CONTROL_PROFILES.bizjetBlended;
  const out = [], n = spec.segments || 224;
  const h = spec.height || 0, reach = spec.reach || 0;
  const dir = spec.direction === 'down' ? -1 : 1;
  const defaultRoll = dir * (90 - (spec.cant ?? 12));
  const targetRoll = (spec.rollDeg ?? defaultRoll) * DEG;
  const minChordRatio = Math.max(0.14, spec.tipChord ?? 0.24);
  const baseTc = spec.tc ?? 0.078;
  const rootBlend = clamp(spec.rootBlend ?? 0.38, 0.18, 0.88);
  const risePower = clamp(spec.risePower ?? 1, 0.72, 1.5);
  const reachPower = clamp(spec.reachPower ?? 1, 0.72, 1.5);
  const edgeSweep = spec.edgeSweep ?? 0;
  const trailingEdgeBias = spec.trailingEdgeBias ?? 0;

  for (let i = 1; i <= n; i++) {
    // Cosine spacing provides extra sections at the integrated root and tip.
    const u = 0.5 - 0.5 * Math.cos(Math.PI * i / n);
    const rootEase = smoothstep(0, rootBlend, u);
    const riseRaw = sampleWingletControl(rows, u, 1);
    const spanRaw = sampleWingletControl(rows, u, 2);
    const rise = riseRaw * Math.pow(rootEase, 0.22) * Math.pow(u, risePower - 1) * h;
    const span = spanRaw * Math.pow(rootEase, 0.16) * Math.pow(u, reachPower - 1) * reach;
    const leadShift = sampleWingletControl(rows, u, 3) * h + edgeSweep * h * u * u;
    const tipBias = trailingEdgeBias * h * Math.sin(Math.PI * u);
    const trailShift = sampleWingletControl(rows, u, 4) * h + tipBias;
    const chord = Math.max(tip.chord * minChordRatio,
      tip.chord + trailShift - leadShift);
    const le = tip.le.clone();
    le.x -= leadShift;
    le.y += dir * rise;
    le.z += span * side;
    const rollProgress = sampleWingletControl(rows, u, 5);
    const twistDeg = sampleWingletControl(rows, u, 6);
    const thicknessScale = sampleWingletControl(rows, u, 7);
    const camber = sampleWingletControl(rows, u, 8);
    const eased = smoothstep(0, 1, u);
    out.push({
      le, chord,
      tc: Math.max(0.045, lerp(tip.tc * (spec.rootThickness ?? 0.98), baseTc, eased) * thicknessScale),
      roll: side * (tip.roll * side + targetRoll * rollProgress),
      twist: (tip.twist || 0) + twistDeg * DEG,
      camber,
      v: 1
    });
  }
  return out;
}

// Aircraft-specific high-lift and spoiler layouts. Span stations are normalized
// from root (0) to tip (1); panel count and actuator limits vary by airframe.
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
    const sts = [pf.st(ea), pf.st(eb)];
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
      const hinge = sts[0].le.clone().lerp(sts[1].le, 0.5);
      const piv = pivotFor(geo, M.wing, hinge); g.add(piv);
      const axis = new THREE.Vector3().subVectors(sts[1].le, sts[0].le).normalize();
      const cm = (sts[0].chord + sts[1].chord) * 0.5;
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
    const sts = [pf.st(ea), pf.st(eb)], eta = (ea + eb) * 0.5;
    const elements = layout.flapElementsInboard && eta < (layout.flapSplitEta ?? 0.5)
      ? layout.flapElementsInboard
      : (layout.flapElementsOutboard || layout.flapElements);
    for (let j = 0; j < elements.length; j++) {
      const element = elements[j];
      const geo = loftBand(sts, element.x0, element.x1, { N, m: 0.018 });
      const hA = hingeAt(sts[0], element.x0), hB = hingeAt(sts[1], element.x0);
      const hinge = hA.clone().lerp(hB, 0.5);
      const piv = pivotFor(geo, M.wing, hinge); g.add(piv);
      const axis = new THREE.Vector3().subVectors(hB, hA).normalize();
      surfaces.flaps.push({
        piv, axis, side, base: hinge.clone(),
        chord: (sts[0].chord + sts[1].chord) * 0.5, eta,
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
    const sts = [pf.st(ail.a), pf.st(ail.b)], x0 = layout.aileronStart;
    const geo = loftBand(sts, x0, 1, { N, m: 0.016 });
    const hA = hingeAt(sts[0], x0), hB = hingeAt(sts[1], x0);
    const hinge = hA.clone().lerp(hB, 0.5);
    const piv = pivotFor(geo, M.wing, hinge); g.add(piv);
    const axis = new THREE.Vector3().subVectors(hB, hA).normalize();
    surfaces.ailerons.push({
      piv, axis, side, base: hinge.clone(),
      chord: (sts[0].chord + sts[1].chord) * 0.5,
      eta: (ail.a + ail.b) * 0.5, droopDeg: ail.droopDeg || 0
    });
  }

  // Each spoiler's operating roles and travel limits live on the panel itself.
  for (const panel of layout.spoilerPanels) {
    const sts = [pf.st(panel.a), pf.st(panel.b)];
    const geo = loftBand(sts, panel.x0, panel.x1, {
      N: hi ? 20 : 8, m: 0.018, thinTop: [0.0015, 0.0055]
    });
    const hA = hingeAt(sts[0], panel.x0), hB = hingeAt(sts[1], panel.x0);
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
  if (wl.length) {
    fixed.push(loftBand([tip, ...wl], 0, 1, { N: hi ? 72 : 48, m: (st) => st.camber ?? 0.018, capStart: false }));
    const last = wl[wl.length - 1]; tipLE = last.le.clone(); tipChord = last.chord;
  }
  const lowerTip = wingtipLowerStations(t, tip, side);
  if (lowerTip.length) fixed.push(loftBand([tip, ...lowerTip], 0, 1, { N: hi ? 64 : 42, m: (st) => st.camber ?? 0.016, capStart: true }));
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
  const b738 = t.id === 'B738' || t.id === 'B38M';
  const Rm = e.nacD / 2 * (t.id === 'B738' ? 1.035 : 1), Rf = e.fan / 2 * (t.id === 'B738' ? 1.025 : 1), Ln = e.nacL;
  const seg = hi ? 64 : 24;
  const g = new THREE.Group(); g.name = 'engine';
  const cowlMat = M.cowl;
  const flat = (geo) => {
    if (!e.flatBottom && !b738) return geo;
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
function buildWheel(rw, ww, M, hi) {
  const g = new THREE.Group(); g.name = 'wheel';
  g.add(new THREE.Mesh(tireGeometry(rw, ww, hi ? 32 : 12), M.tire));
  const hubG = new THREE.CylinderGeometry(rw * 0.62, rw * 0.62, ww * 0.82, hi ? 24 : 10); hubG.rotateX(Math.PI / 2);
  g.add(new THREE.Mesh(hubG, M.hub));
  if (hi) {
    const cap = new THREE.CylinderGeometry(rw * 0.22, rw * 0.28, ww * 0.9, 12); cap.rotateX(Math.PI / 2); g.add(new THREE.Mesh(cap, M.chrome));
    // bolts ring hint
    const bolts = [];
    for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; const b = new THREE.CylinderGeometry(0.02, 0.02, ww * 0.86, 6); b.rotateX(Math.PI / 2); b.translate(Math.cos(a) * rw * 0.4, Math.sin(a) * rw * 0.4, 0); bolts.push(b); }
    g.add(new THREE.Mesh(mergeGeometries(bolts), M.chrome));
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

// Boeing 737-800 model-specific exterior details. Kept isolated from other types.
function addB738Exterior(root, t, M, xN, prof, wings, hi) {
  if (t.id !== 'B738' || !hi) return;
  const add = (geo, mat, name, pos = null) => {
    const mesh = new THREE.Mesh(geo, mat); mesh.name = name;
    if (pos) mesh.position.copy(pos);
    root.add(mesh); return mesh;
  };
  // Radome break line and nose hardware.
  const noseS = 2.65, nose = prof(noseS);
  const seam = new THREE.Mesh(new THREE.TorusGeometry(nose.hw * 0.985, 0.012, 5, 64), M.chrome);
  seam.rotation.y = Math.PI / 2;
  seam.position.set(xN - noseS, nose.yM, 0);
  seam.name = 'b738RadomeSeam'; root.add(seam);
  for (const side of [-1, 1]) {
    const s = 4.1, p = prof(s);
    const probeStart = V(xN - s, p.yM + 0.12, side * (p.hw * 0.92));
    const probeEnd = probeStart.clone().add(V(-0.12, 0.02, side * 0.52));
    add(geomBetween(probeStart, probeEnd, 0.025, 8), M.chrome, 'b738AirDataProbe');
    const port = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), M.dark);
    port.position.set(xN - 6.4, prof(6.4).yM + 0.12, side * (prof(6.4).hw * 0.99));
    port.scale.set(1, 0.72, 0.35); port.name = 'b738StaticPort'; root.add(port);
  }
  // Low-profile dorsal antennas and small blade aerials.
  for (const s of [10.8, 21.4, 30.2]) {
    const p = prof(s);
    const base = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 8), M.belly);
    base.scale.set(0.62, 0.2, 0.42); base.position.set(xN - s, p.yT + 0.035, 0); root.add(base);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.16, 0.075), M.dark);
    blade.position.set(xN - s - 0.06, p.yT + 0.13, 0); blade.rotation.z = -0.08; root.add(blade);
  }
  // Winglet leading-edge highlight and static-discharge wicks.
  for (const w of wings) {
    const tip = w.tipLE.clone();
    const wickA = tip.clone().add(V(-0.22, 0.015, Math.sign(tip.z) * 0.12));
    const wickB = wickA.clone().add(V(-0.32, 0.02, Math.sign(tip.z) * 0.18));
    add(geomBetween(wickA, wickB, 0.018, 6), M.chrome, 'b738WingtipDischarger');
    const nav = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 8), M.glassLens);
    nav.position.copy(w.navPos); nav.name = 'b738WingtipLens'; root.add(nav);
  }
  // Fine panel rings around each CFM56 nacelle, plus a polished intake lip accent.
  for (const en of root.children.filter((o) => o.name === 'engine')) {
    const engineR = t.engines.nacD * 0.49;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(engineR * 0.985, 0.012, 5, 48), M.chrome);
    ring.rotation.y = Math.PI / 2; ring.position.set(en.position.x - t.engines.nacL * 0.46, en.position.y, en.position.z);
    ring.name = 'b738NacellePanelRing'; root.add(ring);
    const strake = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.035, 0.045), M.belly);
    strake.position.set(en.position.x - 1.95, en.position.y - engineR * 0.82, en.position.z);
    strake.rotation.z = -0.08; strake.name = 'b738NacelleStrake'; root.add(strake);
  }
  // Sculpted wing-root glove fairings for the 737-800 shoulder transition.
  for (const side of [-1, 1]) {
    const w = wings.find((q) => Math.sign(q.tipLE.z) === side);
    const st = w.pf.st(0.12);
    const glove = new THREE.SphereGeometry(1, 28, 14);
    glove.scale.set(4.15, 0.31, 0.78);
    glove.position.set(st.le.x - 1.15, st.le.y - 0.23, side * (t.D * 0.42));
    glove.rotation.z = -0.055;
    const gm = new THREE.Mesh(glove, M.belly); gm.name = 'b738WingRootGlove'; root.add(gm);
  }
  // Separate flap-track canoe fairings leave all animated control surfaces clear.
  for (const side of [-1, 1]) {
    const w = wings.find((q) => Math.sign(q.tipLE.z) === side);
    for (const eta of [0.27, 0.49, 0.68]) {
      const st = w.pf.st(eta), canoe = new THREE.SphereGeometry(1, 18, 10);
      canoe.scale.set(1.35 - eta * 0.45, 0.13, 0.19);
      canoe.position.set(st.le.x - st.chord * 0.82, st.le.y - 0.19, st.le.z);
      canoe.rotation.z = -0.035;
      const cm = new THREE.Mesh(canoe, M.cowlGrey); cm.name = 'b738FlapTrackCanoe'; root.add(cm);
    }
  }
  // Small access-panel fastener hints near the nose gear bay.
  for (const side of [-1, 1]) {
    const p = prof(12.4);
    const panel = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.012, 0.46), M.belly);
    panel.position.set(xN - 12.4, p.yB - 0.018, side * 0.72);
    panel.name = 'b738BellyAccessPanel'; root.add(panel);
  }
}

// ---------------------------------------------------------------- template
const templates = new Map();

function buildTemplate(typeId, airlineId, hi, wingtipOverride = null) {
  const baseType = TYPES[typeId];
  const t = wingtipOverride
    ? { ...baseType, wingtip: wingtipOverride, wingtipH: wingtipHeightFor(typeId, wingtipOverride, baseType) }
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

  addB738Exterior(root, t, M, xN, prof, [wL, wR], hi);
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
  for (const m of mainSpecs) {
    let attachY;
    if (gr.type === 'nacelle') { attachY = info.engines.find((en) => en.side === m.side).pos.y - 0.6; }
    else if (gr.spring) attachY = -gr.gearH + rwM + Math.max(0.18, rwM * 0.8); // short stub at the wheel; the spring leg is drawn below
    else if (gr.type === 'sponson') attachY = prof(xN - m.x).yB + Hh * 0.25;
    else if (m.body) attachY = prof(t.L * 0.5).yB + 0.6;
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
function wingFlexWeight(z, halfSpan) {
  const span = clamp(Math.abs(z) / halfSpan, 0, 1);
  const w = smoothstep(0.12, 0.98, span);
  return w * w;
}
function wingFlexWeightSlope(z, halfSpan) {
  const span = Math.abs(z) / halfSpan;
  if (span <= 0.12 || span >= 0.98) return 0;
  const t = (span - 0.12) / (0.98 - 0.12);
  const w = t * t * (3 - 2 * t);
  const dw = 6 * t * (1 - t) / (0.98 - 0.12);
  return (z < 0 ? -1 : 1) * 2 * w * dw / halfSpan;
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
    this.hiT = getTemplate(typeId, airlineId, true, wingtip);
    const info = this.hiT.info;
    this.info = info;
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
    this.glow = new THREE.Points(gg, glowMat); this.glow.frustumCulled = false; this.glow.renderOrder = 10;
    this.root.add(this.glow);
    this.state = defaultVisualState(this.type);
    this.strobePhase = Math.random(); this.beaconPhase = Math.random();
    this.spots = [];
    if (player) {
      for (const l of info.lights) if (l.kind === 'landing' || l.kind === 'taxi') {
        const s = new THREE.SpotLight(0xfff4e0, 0, l.kind === 'taxi' ? 260 : 900, l.kind === 'taxi' ? 0.5 : 0.22, 0.5, 1.2);
        s.position.copy(l.pos); s.target.position.copy(l.pos).add(V(60, l.kind === 'taxi' ? -l.pos.y - this.gearH : -6, 0));
        this.root.add(s, s.target); this.spots.push({ s, kind: l.kind, base: l.kind === 'taxi' ? 60 : 900 });
      }
    }
  }
  _ensureHi() {
    if (this.hi) return;
    const { dst, map } = cloneWithMap(this.hiT.root);
    this.hi = dst; this.root.add(dst);
    const r = (o) => map.get(o);
    const info = this.hiT.info;
    // per instance tail material (logo light)
    this.tailMat = null;
    dst.traverse((o) => { if (o.isMesh && o.userData.tailMat) { if (!this.tailMat) this.tailMat = o.material.clone(); o.material = this.tailMat; } });
    this.wingFlexMeshes = [];
    this.wingFlexSurfaceMeshes = [];
    const halfSpan = Math.max(1, this.type.span * 0.5);
    this.wingFlexHalfSpan = halfSpan;
    dst.traverse((o) => {
      if (!o.isMesh || o.name !== 'wingFixed' || !o.geometry.attributes.position) return;
      // Each aircraft gets its own deformable wing skin; AI aircraft never mutate the shared template.
      o.geometry = o.geometry.clone();
      const position = o.geometry.attributes.position;
      const original = new Float32Array(position.array);
      const weights = new Float32Array(position.count);
      for (let i = 0; i < position.count; i++) {
        const span = clamp(Math.abs(position.getZ(i)) / halfSpan, 0, 1);
        const w = smoothstep(0.12, 0.98, span);
        weights[i] = w * w;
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
      engines: info.engines.map((e) => ({ side: e.side, fan: e.fan && r(e.fan), prop: e.prop && r(e.prop), rev: e.rev && r(e.rev), blur: e.blur && r(e.blur), group: r(e.group) })),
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
    // per-instance blur materials
    for (const e of this.parts.engines) if (e.blur) e.blur.material = e.blur.material.clone();
    if (this.parts.vapor.length) { const vm = this.parts.vapor[0].material.clone(); for (const v of this.parts.vapor) v.material = vm; this.vaporMat = vm; }
  }
  _ensureLo() {
    if (this.lo) return;
    const lt = getTemplate(this.typeId, this.airlineId, false, this.wingtip);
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
    const pb = fusPoint(this.info.prof, this.info.xN, dd.s, (dd.side === 'L' ? Math.PI * 2 - (dd.a * DEG + (dd.h / 2) / (this.type.D / 2)) : dd.a * DEG + (dd.h / 2) / (this.type.D / 2)), 1, new THREE.Vector3());
    return { center: p, sill: pb, side: dd.side === 'L' ? -1 : 1, kind: dd.kind, w: dd.w, h: dd.h };
  }

  // Apply animation state. st fields documented in defaultVisualState.
  update(dt, camPos, time) {
    const st = this.state;
    const dist = camPos ? camPos.distanceTo(this.root.position) : 0;
    const useHi = this.player || dist < this.lodDist;
    if (useHi) this._ensureHi();
    if (this.hi) this.hi.visible = useHi;
    this.lo.visible = !useHi;
    if (this.loGear) this.loGear.visible = st.gear > 0.5 || this.type.gear.fixed;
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
      // A damped structural response lets the wing lag and settle under changing
      // lift loads, rather than snapping directly to a new bend target.
      const maxFlex = Math.max(0.45, this.type.span * 0.07);
      const targetFlex = clamp(st.wingFlex || 0, -maxFlex * 0.45, maxFlex);
      const previousFlex = flexNow;
      const velocity = this.wingFlexVelocity || 0;
      const acceleration = (targetFlex - previousFlex) * 34 - velocity * 11.5;
      this.wingFlexVelocity = clamp(velocity + acceleration * dt, -this.type.span * 0.22, this.type.span * 0.22);
      const nextFlex = clamp(previousFlex + this.wingFlexVelocity * dt, -maxFlex * 0.45, maxFlex);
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
    // engines
    P.engines.forEach((e, i) => {
      const n1 = st.n1[i] ?? 0;
      if (e.fan) { e.fan.rotation.x += (n1 / 100) * 9 * Math.PI * 2 * dt * (e.side > 0 ? 1 : 1); if (e.blur) e.blur.material.opacity = smoothstep(55, 95, n1) * 0.35; }
      if (e.prop) { e.prop.rotation.x -= (n1 / 100) * 6 * Math.PI * 2 * dt; if (e.blur) e.blur.material.opacity = smoothstep(30, 80, n1) * 0.3; }
      if (e.rev) e.rev.position.x = -(st.rev[i] ?? 0) * 0.6;
    });
    // gear
    const g = this.type.gear.fixed ? 1 : st.gear; // 1 = down & locked
    const ext = smoothstep(0.2, 1, g);
    P.legs.forEach((l, i) => {
      if (l.kind === 'nose' || l.nacelle) l.group.rotation.z = (1 - ext) * (l.nacelle ? 92 : 95) * DEG * (l.nacelle ? 1 : 1);
      else l.group.rotation.x = (1 - ext) * 88 * DEG * l.side * (l.kind === 'body' ? 1 : 1) * -1 * -1;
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
  _lights(dt, time, dist) {
    const st = this.state, Ls = this.info.lights, col = this.glow.geometry.attributes.color;
    const lt = st.lights;
    const strobeT = (time + this.strobePhase) % 1.2;
    const strobeOn = lt.strobe && (strobeT < 0.05 || (strobeT > 0.12 && strobeT < 0.17));
    const beaconT = (time * 1.0 + this.beaconPhase) % 1.0;
    const beaconK = lt.beacon ? Math.max(0, Math.sin(beaconT * Math.PI * 2)) ** 6 : 0;
    const vis = 0.35 + 0.65 * st.night; // lights visible less in daylight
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
      const on = s.kind === 'taxi' ? lt.taxi : lt.landing;
      s.s.intensity = on && st.gear > 0.9 ? (s.kind === 'taxi' ? 60 : 400) * (0.3 + st.night) : 0;
    }
  }
  dispose() {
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
    lights: { nav: false, beacon: false, strobe: false, landing: false, taxi: false, turnoff: false, logo: false, wing: false },
    doors: {}, doorPos: {}, vapor: 0, wingFlex: 0, night: 0,
  };
}

export function engineCount(t) { return t.engines.single ? 1 : t.engines.type === 'rear' ? 2 : t.engines.pos.length * 2; }
export { TYPES, AIRLINES };
