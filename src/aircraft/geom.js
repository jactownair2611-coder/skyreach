// Geometry helpers for aircraft construction: airfoil lofting, lathe, mirroring, orientation fix.
import * as THREE from 'three';

export function naca(x, tc) {
  x = Math.min(Math.max(x, 0), 1);
  return 5 * tc * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x * x * x - 0.1036 * x * x * x * x);
}
export function camberLine(x, m, p = 0.55) {
  if (m === 0) return 0;
  return x < p ? (m / (p * p)) * (2 * p * x - x * x) : (m / ((1 - p) * (1 - p))) * (1 - 2 * p + 2 * p * x - x * x);
}

// Chord samples (cosine spaced) between x0..x1 inclusive
export function chordSamples(x0, x1, N = 26) {
  const out = [x0];
  for (let i = 1; i < N; i++) {
    const g = 0.5 * (1 - Math.cos((Math.PI * i) / N));
    if (g > x0 + 1e-4 && g < x1 - 1e-4) out.push(g);
  }
  out.push(x1);
  return out;
}

// Supercritical section approximation: flatter upper rear body and aft-loaded camber.
// This is a smooth profile family, not an OEM coordinate-point reproduction.
function airfoilOrdinates(x, tc, m, profile = 'naca') {
  if (profile !== 'supercritical') {
    const c = camberLine(x, m);
    const th = naca(x, tc);
    return { upper: c + th, lower: c - th };
  }
  const aft = smoothStep01((x - 0.28) / 0.70);
  const c = camberLine(x, m * 0.92, 0.43) + 0.0035 * Math.sin(Math.PI * x) * aft;
  const th = naca(x, tc);
  return { upper: c + th * (1 - 0.19 * aft), lower: c - th * (1 + 0.018 * aft) };
}
function smoothStep01(v) {
  const u = Math.max(0, Math.min(1, v));
  return u * u * (3 - 2 * u);
}

// Closed section polygon for a chord band. Returns [{x, y, u}] with y as normal offset / chord.
export function bandSection(x0, x1, tc, m, N = 26, thinTop = null, profile = 'naca') {
  const xs = chordSamples(x0, x1, N);
  const pts = [];
  if (thinTop) {
    // Thin spoilers sit just above the selected airfoil's upper surface.
    for (let i = xs.length - 1; i >= 0; i--) {
      const x = xs[i], shape = airfoilOrdinates(x, tc, m, profile);
      pts.push({ x, y: shape.upper + thinTop[1], u: x * 0.5 });
    }
    for (let i = 0; i < xs.length; i++) {
      const x = xs[i], shape = airfoilOrdinates(x, tc, m, profile);
      pts.push({ x, y: shape.upper + thinTop[0], u: x * 0.5 });
    }
    return pts;
  }
  for (let i = xs.length - 1; i >= 0; i--) {
    const x = xs[i], shape = airfoilOrdinates(x, tc, m, profile);
    pts.push({ x, y: shape.upper, u: x * 0.5 });
  }
  for (let i = 0; i < xs.length; i++) {
    const x = xs[i], shape = airfoilOrdinates(x, tc, m, profile);
    pts.push({ x, y: shape.lower, u: 0.5 + x * 0.5 });
  }
  return pts;
}

const _v = new THREE.Vector3(), _up = new THREE.Vector3(), _cd = new THREE.Vector3();
// Station: { le: Vector3, chord, tc, roll (rad), twist (rad), v (uv span), side (+1 right/-1 for fin etc) }
export function stationFrame(st) {
  const up = new THREE.Vector3(0, Math.cos(st.roll), -Math.sin(st.roll));
  const tw = st.twist || 0;
  const cd = new THREE.Vector3(-1, 0, 0).multiplyScalar(Math.cos(tw)).addScaledVector(up, Math.sin(tw));
  const upT = up.clone().multiplyScalar(Math.cos(tw)).addScaledVector(new THREE.Vector3(1, 0, 0), Math.sin(tw));
  return { cd, up: upT };
}
export function sectionPoint(st, x, y, out = new THREE.Vector3()) {
  const f = st._f || (st._f = stationFrame(st));
  return out.copy(st.le).addScaledVector(f.cd, x * st.chord).addScaledVector(f.up, y * st.chord);
}

// Loft a chord band across stations (closed, capped). camber m.
export function loftBand(stations, x0, x1, { m = 0.015, N = 26, thinTop = null, capStart = true, capEnd = true, profile = 'naca' } = {}) {
  const secs = stations.map((st, i) => bandSection(
    x0, x1, st.tc, typeof m === 'function' ? m(st, i) : m, N, thinTop, profile
  ));
  const n = secs[0].length;
  const pos = [], uv = [], idx = [];
  stations.forEach((st, k) => {
    for (const p of secs[k]) {
      sectionPoint(st, p.x, p.y, _v);
      pos.push(_v.x, _v.y, _v.z);
      uv.push(p.u, st.v ?? k / (stations.length - 1));
    }
  });
  for (let k = 0; k < stations.length - 1; k++) for (let i = 0; i < n - 1; i++) {
    const a = k * n + i, b = a + 1, c = a + n, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  // close the polygon seam (last -> first) only if band has a cut (not at TE)
  for (let k = 0; k < stations.length - 1; k++) {
    const a = k * n + n - 1, b = k * n, c = a + n, d = b + n;
    idx.push(a, b, c, b, d, c);
  }
  const cap = (k, flip) => {
    const base = pos.length / 3;
    let cx = 0, cy = 0, cz = 0;
    for (let i = 0; i < n; i++) { const j = (k * n + i) * 3; cx += pos[j]; cy += pos[j + 1]; cz += pos[j + 2]; }
    for (let i = 0; i < n; i++) { const j = (k * n + i) * 3; pos.push(pos[j], pos[j + 1], pos[j + 2]); uv.push(uv[(k * n + i) * 2], uv[(k * n + i) * 2 + 1]); }
    pos.push(cx / n, cy / n, cz / n); uv.push(0.25, stations[k].v ?? 1);
    const c = base + n;
    for (let i = 0; i < n; i++) { const a = base + i, b = base + ((i + 1) % n); flip ? idx.push(c, b, a) : idx.push(c, a, b); }
  };
  if (capStart) cap(0, false);
  if (capEnd) cap(stations.length - 1, true);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  fixOrientation(g);
  g.computeVertexNormals();
  return g;
}

// Ensure outward winding using signed volume
export function signedVolume(g) {
  const p = g.attributes.position.array, ix = g.index.array;
  let v = 0;
  for (let i = 0; i < ix.length; i += 3) {
    const a = ix[i] * 3, b = ix[i + 1] * 3, c = ix[i + 2] * 3;
    v += p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) - p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]);
  }
  return v / 6;
}
export function flipIndex(g) {
  const ix = g.index.array;
  for (let i = 0; i < ix.length; i += 3) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; }
  g.index.needsUpdate = true;
}
export function fixOrientation(g) {
  // translate-invariant signed volume: center first
  g.computeBoundingBox();
  const c = g.boundingBox.getCenter(new THREE.Vector3());
  g.translate(-c.x, -c.y, -c.z);
  const v = signedVolume(g);
  g.translate(c.x, c.y, c.z);
  if (v < 0) flipIndex(g);
}

export function mirrorZ(g) {
  const m = g.clone();
  m.scale(1, 1, -1);
  if (m.index) flipIndex(m);
  m.computeVertexNormals();
  return m;
}

// Lathe around +X axis. profile: [[r, x], ...]
export function latheX(profile, seg = 48, phiStart = 0, phiLen = Math.PI * 2) {
  const pts = profile.map(([r, x]) => new THREE.Vector2(Math.max(r, 0.0001), x));
  const g = new THREE.LatheGeometry(pts, seg, phiStart, phiLen);
  g.rotateZ(-Math.PI / 2);
  return g;
}

// Tire: rounded torus cross-section around Z axle
export function tireGeometry(rOut, width, seg = 32) {
  const rIn = rOut * 0.62;
  const prof = [];
  const w2 = width / 2;
  prof.push(new THREE.Vector2(rIn, -w2 * 0.9));
  const n = 10;
  for (let i = 0; i <= n; i++) {
    const a = -Math.PI / 2 + (Math.PI * i) / n;
    prof.push(new THREE.Vector2(rOut - w2 * 0.35 + Math.cos(a) * w2 * 0.35, Math.sin(a) * w2));
  }
  prof.push(new THREE.Vector2(rIn, w2 * 0.9));
  const g = new THREE.LatheGeometry(prof, seg);
  g.rotateX(Math.PI / 2);
  return g;
}

export function cyl(r0, r1, h, seg = 12) {
  return new THREE.CylinderGeometry(r1, r0, h, seg);
}
// Cylinder between two points
export function cylBetween(a, b, r, seg = 10, mat) {
  const d = new THREE.Vector3().subVectors(b, a);
  const L = d.length();
  const g = new THREE.CylinderGeometry(r, r, L, seg);
  const m = new THREE.Mesh(g, mat);
  m.position.copy(a).addScaledVector(d, 0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  return m;
}
export function geomBetween(a, b, r, seg = 10) {
  const d = new THREE.Vector3().subVectors(b, a);
  const L = d.length();
  const g = new THREE.CylinderGeometry(r, r, L, seg);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
  g.applyQuaternion(q);
  g.translate(a.x + d.x / 2, a.y + d.y / 2, a.z + d.z / 2);
  return g;
}
