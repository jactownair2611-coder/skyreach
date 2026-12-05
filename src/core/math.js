// Core math utilities: seeded RNG, simplex noise, unit conversions, heading helpers.
// World convention: +X = east, -Z = north, +Y = up. Units = meters / seconds.
// Aircraft local convention: +X = nose (forward), +Y = up, +Z = right wing.

export const DEG = Math.PI / 180;
export const RAD = 180 / Math.PI;
export const KT = 0.514444;        // 1 knot in m/s
export const FT = 0.3048;          // 1 foot in meters
export const NM = 1852;            // 1 nautical mile in meters
export const G = 9.80665;

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const wrap360 = (d) => ((d % 360) + 360) % 360;
export const angDiff = (a, b) => { // shortest signed difference b - a in degrees
  let d = wrap360(b) - wrap360(a);
  if (d > 180) d -= 360;
  if (d < -180) d += 360;
  return d;
};
export const approach = (cur, target, rate, dt) => {
  const d = target - cur;
  const m = rate * dt;
  return Math.abs(d) <= m ? target : cur + Math.sign(d) * m;
};

// heading (deg, 0 = north, clockwise) -> world unit vector on the XZ plane
export const headingVec = (hdg) => ({ x: Math.sin(hdg * DEG), z: -Math.cos(hdg * DEG) });
// world direction -> heading degrees
export const vecHeading = (dx, dz) => wrap360(Math.atan2(dx, -dz) * RAD);
// Y-rotation that makes a model built nose-along-+X face a heading
export const headingToRotY = (hdg) => (90 - hdg) * DEG;
export const rotYToHeading = (ry) => wrap360(90 - ry * RAD);

// Mulberry32 seeded RNG
export function rng(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const hash2 = (x, z, s = 0) => {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(z | 0, 668265263) + Math.imul(s | 0, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
};

// ---- Simplex noise 2D (Stefan Gustavson, public domain) ----
const grad3 = new Float32Array([1, 1, -1, 1, 1, -1, -1, -1, 1, 0, -1, 0, 1, 0, -1, 0, 0, 1, 0, -1, 0, 1, 0, -1]);
export function makeNoise(seed = 1) {
  const r = rng(seed);
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) { const j = (r() * (i + 1)) | 0; const t = p[i]; p[i] = p[j]; p[j] = t; }
  const perm = new Uint8Array(512), permMod12 = new Uint8Array(512);
  for (let i = 0; i < 512; i++) { perm[i] = p[i & 255]; permMod12[i] = perm[i] % 12; }
  const F2 = 0.5 * (Math.sqrt(3) - 1), G2 = (3 - Math.sqrt(3)) / 6;
  function noise2(xin, yin) {
    let n0 = 0, n1 = 0, n2 = 0;
    const s = (xin + yin) * F2;
    const i = Math.floor(xin + s), j = Math.floor(yin + s);
    const t = (i + j) * G2;
    const x0 = xin - (i - t), y0 = yin - (j - t);
    let i1, j1;
    if (x0 > y0) { i1 = 1; j1 = 0; } else { i1 = 0; j1 = 1; }
    const x1 = x0 - i1 + G2, y1 = y0 - j1 + G2;
    const x2 = x0 - 1 + 2 * G2, y2 = y0 - 1 + 2 * G2;
    const ii = i & 255, jj = j & 255;
    let t0 = 0.5 - x0 * x0 - y0 * y0;
    if (t0 >= 0) { const gi = permMod12[ii + perm[jj]] * 2; t0 *= t0; n0 = t0 * t0 * (grad3[gi] * x0 + grad3[gi + 1] * y0); }
    let t1 = 0.5 - x1 * x1 - y1 * y1;
    if (t1 >= 0) { const gi = permMod12[ii + i1 + perm[jj + j1]] * 2; t1 *= t1; n1 = t1 * t1 * (grad3[gi] * x1 + grad3[gi + 1] * y1); }
    let t2 = 0.5 - x2 * x2 - y2 * y2;
    if (t2 >= 0) { const gi = permMod12[ii + 1 + perm[jj + 1]] * 2; t2 *= t2; n2 = t2 * t2 * (grad3[gi] * x2 + grad3[gi + 1] * y2); }
    return 70 * (n0 + n1 + n2); // [-1, 1]
  }
  function fbm(x, y, oct = 5, lac = 2.0, gain = 0.5) {
    let a = 1, f = 1, s = 0, n = 0;
    for (let o = 0; o < oct; o++) { s += a * noise2(x * f, y * f); n += a; a *= gain; f *= lac; }
    return s / n;
  }
  function ridged(x, y, oct = 5) {
    let a = 0.5, f = 1, s = 0, w = 1;
    for (let o = 0; o < oct; o++) {
      let n = 1 - Math.abs(noise2(x * f, y * f));
      n *= n; n *= w; w = clamp(n * 2, 0, 1);
      s += n * a; a *= 0.5; f *= 2.05;
    }
    return s;
  }
  return { noise2, fbm, ridged };
}

export function distToSegment(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const l2 = dx * dx + dz * dz;
  let t = l2 > 0 ? ((px - ax) * dx + (pz - az) * dz) / l2 : 0;
  t = clamp(t, 0, 1);
  const cx = ax + dx * t, cz = az + dz * t;
  return { d: Math.hypot(px - cx, pz - cz), t };
}

// ISA atmosphere: returns { rho, T, p, a } at altitude (m), with temperature offset
export function isa(alt, dT = 0) {
  const h = Math.max(-500, alt);
  let T, p;
  if (h < 11000) {
    T = 288.15 - 0.0065 * h;
    p = 101325 * Math.pow(T / 288.15, 5.2559);
  } else {
    T = 216.65;
    p = 22632 * Math.exp(-(h - 11000) / 6341.6);
  }
  T += dT;
  const rho = p / (287.05 * T);
  const a = Math.sqrt(1.4 * 287.05 * T);
  return { rho, T, p, a };
}

export function fmt(n, w = 0) { return n.toFixed(w); }
export function pad(n, l = 3) { return String(Math.round(n)).padStart(l, '0'); }
