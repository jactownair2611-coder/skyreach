// Instanced vegetation: 8 species with hi/lo LOD, deterministic per-cell placement.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { heightAt, inAirportBounds, cityInfluence } from './geography.js';
import { forestDensity, speciesAt, moisture } from './biomes.js';
import { hash2, rng, clamp } from '../core/math.js';

function worldPositionVarying(varyingName, localName) {
  return [
    'vec4 ' + localName + ' = vec4(transformed, 1.0);',
    '#ifdef USE_BATCHING',
    '  ' + localName + ' = batchingMatrix * ' + localName + ';',
    '#endif',
    '#ifdef USE_INSTANCING',
    '  ' + localName + ' = instanceMatrix * ' + localName + ';',
    '#endif',
    localName + ' = modelMatrix * ' + localName + ';',
    varyingName + ' = ' + localName + '.xyz;',
  ].join('\n');
}


function colorize(g, hex, jitter = 0.08, seed = 1) {
  g = g.index ? g.toNonIndexed() : g;
  const c = new THREE.Color(hex);
  const n = g.attributes.position.count;
  const col = new Float32Array(n * 3);
  const r = rng(seed);
  for (let i = 0; i < n; i += 3) {
    const k = 1 - jitter + r() * jitter * 2;
    for (let j = 0; j < 3; j++) { col[(i + j) * 3] = c.r * k; col[(i + j) * 3 + 1] = c.g * k; col[(i + j) * 3 + 2] = c.b * k; }
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (g.attributes.uv) g.deleteAttribute('uv');
  return g;
}
function blob(r, detail, sx, sy, sz, x, y, z, seed) {
  const g = new THREE.IcosahedronGeometry(r, detail);
  const p = g.attributes.position;
  const rr = rng(seed);
  for (let i = 0; i < p.count; i++) {
    const k = 0.82 + rr() * 0.3;
    p.setXYZ(i, p.getX(i) * sx * k, p.getY(i) * sy * k, p.getZ(i) * sz * k);
  }
  g.translate(x, y, z);
  return g;
}
const trunk = (h, r0, r1, seg = 7, color = 0x5a4030) => colorize(new THREE.CylinderGeometry(r1, r0, h, seg, 3).translate(0, h / 2, 0), color, 0.1);

function makeSpecies(lo) {
  const S = {};
  const seg = lo ? 5 : 9;
  // Pine (Scots-like): bare lower trunk, flattened irregular crown layers
  {
    const parts = [trunk(9, 0.32, 0.18, lo ? 4 : 7, 0x6b4a32)];
    const layers = lo ? 3 : 5;
    for (let i = 0; i < layers; i++) {
      const y = 6 + i * 1.6, r = 2.8 - i * 0.45;
      parts.push(colorize(new THREE.ConeGeometry(r, 2.6, seg, 1).translate(0, y + 1.3, 0), i % 2 ? 0x2f4a26 : 0x355428, 0.12, i + 3));
    }
    S.pine = mergeGeometries(parts);
  }
  // Spruce: tall, dense conical tiers
  {
    const parts = [trunk(3, 0.3, 0.2, lo ? 4 : 6, 0x4d3727)];
    const tiers = lo ? 4 : 9;
    for (let i = 0; i < tiers; i++) {
      const t = i / tiers;
      const r = 3.2 * (1 - t) + 0.3, y = 1.5 + t * 15;
      parts.push(colorize(new THREE.ConeGeometry(r, 4.2 - t * 1.5, seg, 1, true).translate(0, y + 2, 0), 0x1f3a22, 0.12, i + 11));
    }
    parts.push(colorize(new THREE.ConeGeometry(0.5, 2, 5).translate(0, 18.5, 0), 0x22402a));
    S.spruce = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)));
  }
  // Oak: thick trunk with branches and lumpy broad crown
  {
    const parts = [trunk(4.5, 0.6, 0.42, lo ? 5 : 8, 0x4e3b2a)];
    if (!lo) {
      for (let i = 0; i < 4; i++) {
        const b = new THREE.CylinderGeometry(0.12, 0.25, 4, 5).translate(0, 2, 0);
        b.rotateZ(0.8); b.rotateY(i * Math.PI / 2 + 0.4); b.translate(0, 4, 0);
        parts.push(colorize(b, 0x4e3b2a));
      }
    }
    const n = lo ? 2 : 7;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const rr = i === 0 ? 0 : 2.6;
      parts.push(colorize(blob(lo ? 4.2 : 2.9, lo ? 0 : 1, 1, 0.8, 1, Math.cos(a) * rr, 7.5 + (i % 3) * 0.8, Math.sin(a) * rr, i + 20), i % 2 ? 0x3f6a2c : 0x4a7531, 0.1, i));
    }
    if (!lo) parts.push(colorize(blob(2.8, 1, 1, 0.8, 1, 0, 9.6, 0, 99), 0x527d35));
    S.oak = mergeGeometries(parts);
  }
  // Birch: slim white trunk with dark lenticels, airy light crown
  {
    const tg = new THREE.CylinderGeometry(0.14, 0.24, 11, lo ? 4 : 7, lo ? 2 : 12).translate(0, 5.5, 0).toNonIndexed();
    const n = tg.attributes.position.count; const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i += 3) { const dark = hash2(i, 7) < 0.22; const v = dark ? 0.18 : 0.86; for (let j = 0; j < 3; j++) col.set([v, v, v * 0.97], (i + j) * 3); }
    tg.setAttribute('color', new THREE.BufferAttribute(col, 3)); tg.deleteAttribute('uv');
    const parts = [tg];
    const k = lo ? 2 : 5;
    for (let i = 0; i < k; i++) parts.push(colorize(blob(lo ? 2.4 : 1.7, lo ? 0 : 1, 0.9, 1.4, 0.9, Math.sin(i * 2.4) * 1.2, 8.5 + i * 0.7, Math.cos(i * 2.4) * 1.2, 40 + i), 0x7aa045, 0.12, i));
    S.birch = mergeGeometries(parts);
  }
  // Palm: curved segmented trunk, drooping pinnate fronds, coconuts
  {
    const parts = [];
    const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.6, 6, 0), new THREE.Vector3(2.0, 11, 0));
    const tube = new THREE.TubeGeometry(curve, lo ? 4 : 14, 0.26, lo ? 4 : 7, false);
    parts.push(colorize(tube, 0x8a7458, 0.18, 5));
    const top = curve.getPoint(1);
    const fronds = lo ? 5 : 11;
    for (let i = 0; i < fronds; i++) {
      const a = (i / fronds) * Math.PI * 2 + 0.2;
      const len = 5.2;
      const segs = lo ? 2 : 6;
      const pos = [];
      for (let s = 0; s < segs; s++) {
        const t0 = s / segs, t1 = (s + 1) / segs;
        const P = (t) => new THREE.Vector3(Math.cos(a) * len * t, 0.9 * t - 3.2 * t * t, Math.sin(a) * len * t);
        const w0 = 0.9 * Math.sin(Math.PI * Math.max(t0, 0.08)), w1 = 0.9 * Math.sin(Math.PI * t1);
        const side = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a));
        const p0 = P(t0), p1 = P(t1);
        const a0 = p0.clone().addScaledVector(side, w0), b0 = p0.clone().addScaledVector(side, -w0);
        const a1 = p1.clone().addScaledVector(side, w1), b1 = p1.clone().addScaledVector(side, -w1);
        a0.y -= w0 * 0.35; b0.y -= w0 * 0.35; a1.y -= w1 * 0.35; b1.y -= w1 * 0.35;
        pos.push(...p0.toArray(), ...a0.toArray(), ...p1.toArray(), ...a0.toArray(), ...a1.toArray(), ...p1.toArray());
        pos.push(...p0.toArray(), ...p1.toArray(), ...b0.toArray(), ...b0.toArray(), ...p1.toArray(), ...b1.toArray());
      }
      const fg = new THREE.BufferGeometry();
      fg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      fg.computeVertexNormals();
      fg.translate(top.x, top.y, top.z);
      parts.push(colorize(fg, i % 2 ? 0x4f7a2a : 0x5d8a30, 0.12, i));
    }
    if (!lo) for (let i = 0; i < 4; i++) parts.push(colorize(new THREE.SphereGeometry(0.22, 6, 4).translate(top.x + Math.cos(i * 1.6) * 0.35, top.y - 0.35, Math.sin(i * 1.6) * 0.35), 0x5a4a20));
    S.palm = mergeGeometries(parts.map((g) => { if (!g.attributes.normal) g.computeVertexNormals(); return g; }));
  }
  // Maple: rounded dense crown, autumn tint via instance color
  {
    const parts = [trunk(4, 0.4, 0.3, lo ? 4 : 7, 0x54402e)];
    const n = lo ? 1 : 5;
    for (let i = 0; i < n; i++) parts.push(colorize(blob(lo ? 4 : 2.6, lo ? 0 : 1, 1.1, 1, 1.1, i === 0 ? 0 : Math.cos(i * 1.6) * 1.9, 6.5 + (i ? 0.4 : 1.4), i === 0 ? 0 : Math.sin(i * 1.6) * 1.9, 70 + i), 0x5c8a33, 0.12, i));
    S.maple = mergeGeometries(parts);
  }
  // Cypress: tall columnar
  {
    const parts = [trunk(1.5, 0.25, 0.2, 5, 0x4b3a2a)];
    parts.push(colorize(blob(1.0, lo ? 0 : 1, 1.3, 7, 1.3, 0, 7.5, 0, 90), 0x2c4a2a, 0.12));
    S.cypress = mergeGeometries(parts);
  }
  // Bush / shrub
  {
    const parts = [];
    const n = lo ? 1 : 4;
    for (let i = 0; i < n; i++) parts.push(colorize(blob(lo ? 1.4 : 0.9, lo ? 0 : 1, 1.2, 0.8, 1.2, Math.cos(i * 2) * 0.6, 0.6, Math.sin(i * 2) * 0.6, 120 + i), 0x47652c, 0.15));
    S.bush = mergeGeometries(parts);
  }
  return S;
}

const SPECIES = ['pine', 'spruce', 'oak', 'birch', 'palm', 'maple', 'cypress', 'bush'];
const CELL = 400;

function makeSnowCapMaterial(material, winterUniform, strength) {
  const amount = { value: strength };
  material.userData.winterSnow = { winter: winterUniform, amount };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWinter = winterUniform;
    shader.uniforms.uSnowStrength = amount;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vSnowFacing; varying vec3 vSnowWorld;')
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvSnowFacing = objectNormal.y;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n' + worldPositionVarying('vSnowWorld', 'skyVegetationWorldPosition'));
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vSnowFacing; varying vec3 vSnowWorld; uniform float uWinter; uniform float uSnowStrength;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float temperate = 1.0 - smoothstep(76000.0, 102000.0, vSnowWorld.x);
        float snowTop = smoothstep(0.18, 0.76, vSnowFacing) * uWinter * temperate * uSnowStrength;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.77, 0.86, 0.96), snowTop);
      `);
  };
  return material;
}
export class Vegetation {
  constructor(scene) {
    this.scene = scene;
    this.hi = makeSpecies(false);
    this.lo = makeSpecies(true);
    this.winterU = { value: 0 };
    this.mat = makeSnowCapMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0, flatShading: false }), this.winterU, 0.78);
    this.matLo = makeSnowCapMaterial(new THREE.MeshLambertMaterial({ vertexColors: true }), this.winterU, 0.72);
    this.cells = new Map();
    this.meshes = {};
    this.cap = { hi: 26000, lo: 50000 };
    this.density = 0.5;
    this.baseQuality = null;
    for (const sp of SPECIES) {
      const mh = new THREE.InstancedMesh(this.hi[sp], this.mat, this.cap.hi);
      const ml = new THREE.InstancedMesh(this.lo[sp], this.matLo, this.cap.lo);
      for (const m of [mh, ml]) {
        m.count = 0; m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        m.setColorAt(0, new THREE.Color(1, 1, 1));
        scene.add(m);
      }
      mh.castShadow = true; mh.receiveShadow = true;
      this.meshes[sp] = { hi: mh, lo: ml };
    }
    this.center = null;
    this.radius = 4200;
    this.hiRadius = 1300;
    this.pendingCells = [];
    this.buildBudgetMs = 8;
  }
  setSeason(winter) { this.winterU.value = clamp(winter, 0, 1); }
  /** Apply a graphics quality tier (see core/quality.js). */
  setQuality(q) {
    this.baseQuality = q;
    for (const sp of SPECIES) { this.meshes[sp].hi.castShadow = q.treeShadow; }
    this.applyDensity();
  }
  setDensity(value) {
    this.density = clamp(Number(value) || 0.5, 0.25, 1);
    this.applyDensity();
  }
  applyDensity() {
    const q = this.baseQuality;
    if (!q) { this.center = null; return; }
    const radiusScale = Math.sqrt(this.density);
    this.radius = Math.round(q.treeR * radiusScale);
    this.hiRadius = Math.round(q.treeHi * radiusScale);
    this.cap = {
      hi: Math.floor(Math.min(26000, q.treeCap.hi) * this.density),
      lo: Math.floor(Math.min(50000, q.treeCap.lo) * this.density),
    };
    this.buildBudgetMs = Math.max(1, (q.treeBuildBudgetMs || 8) * radiusScale);
    this.center = null;
  }
  genCell(cx, cz) {
    const key = cx + ',' + cz;
    if (this.cells.has(key)) return this.cells.get(key);
    const out = [];
    const step = 15;
    const x0 = cx * CELL, z0 = cz * CELL;
    if (inAirportBounds(x0 + CELL / 2, z0 + CELL / 2, 700) && inAirportBounds(x0, z0, 0) && inAirportBounds(x0 + CELL, z0 + CELL, 0)) { this.cells.set(key, out); return out; }
    const tmp = {};
    for (let j = 0; j < CELL / step; j++) for (let i = 0; i < CELL / step; i++) {
      const r1 = hash2(cx * 1000 + i, cz * 1000 + j, 1), r2 = hash2(cx * 1000 + i, cz * 1000 + j, 2), r3 = hash2(cx * 1000 + i, cz * 1000 + j, 3);
      const x = x0 + (i + r1) * step, z = z0 + (j + r2) * step;
      const h = heightAt(x, z, tmp);
      if (tmp.water || h < 1.2) continue;
      if (tmp.river && tmp.river.d < tmp.river.w * 1.5) continue;
      const ci = cityInfluence(x, z);
      let dens = forestDensity(x, z, h, tmp.coast);
      const sp = speciesAt(x, z, h, tmp.coast);
      // suburban street trees & beach palms
      if (ci > 0.15 && ci < 0.75) dens = Math.max(dens * 0.4, 0.09);
      if (ci >= 0.75) dens = 0.02;
      if (tmp.coast < 700 && sp.tropical > 0.3) dens = Math.max(dens, 0.12);
      dens = Math.max(dens, 0.012 + moisture(x, z) * 0.02); // lone trees in fields
      if (r3 > dens) continue;
      if (inAirportBounds(x, z, 60)) continue;
      let s;
      const pick = hash2(i, j, cx * 31 + cz);
      if (sp.alpine > 0.5) s = pick < 0.6 ? 'spruce' : pick < 0.85 ? 'pine' : 'birch';
      else if (tmp.coast < 900 && sp.tropical > 0.3) s = pick < 0.75 ? 'palm' : 'bush';
      else if (sp.tropical > 0.6) s = pick < 0.4 ? 'palm' : pick < 0.6 ? 'oak' : pick < 0.8 ? 'cypress' : 'bush';
      else if (ci > 0.15) s = pick < 0.35 ? 'maple' : pick < 0.6 ? 'oak' : pick < 0.75 ? 'birch' : pick < 0.9 ? 'cypress' : 'bush';
      else s = sp.r < 0.35 ? (pick < 0.7 ? 'pine' : 'spruce') : sp.r < 0.65 ? (pick < 0.5 ? 'oak' : pick < 0.75 ? 'maple' : 'birch') : (pick < 0.4 ? 'birch' : pick < 0.7 ? 'oak' : pick < 0.85 ? 'bush' : 'pine');
      const scale = 0.7 + hash2(i, j, 77 + cx) * 0.65;
      out.push({ x, y: h - 0.2, z, s, scale, rot: r1 * Math.PI * 2, tint: hash2(i, j, 5 + cz) });
    }
    this.cells.set(key, out);
    return out;
  }
  update(camPos, agl, force = false) {
    const radius = agl > 3500 ? 0 : agl > 1500 ? Math.min(2500, this.radius) : this.radius;
    const moved = !this.center || Math.hypot(camPos.x - this.center.x, camPos.z - this.center.z) > 1100 || this.lastRadius !== radius;
    if (!moved && !force) return;
    const now = performance.now();
    // Avoid repeatedly rebuilding thousands of tree instances while a long cell
    // generation is still pending. Keep the previous tree buffers visible between
    // bounded rebuild attempts instead of hammering the CPU every world tick.
    if (!force && now - (this.lastBuildAt || 0) < 700) return;
    this.lastBuildAt = now;
    this.center = { x: camPos.x, z: camPos.z };
    this.lastRadius = radius;
    const renderAnchor = { x: camPos.x, y: 0, z: camPos.z };
    for (const sp of SPECIES) {
      this.meshes[sp].hi.userData.earthAnchor = renderAnchor;
      this.meshes[sp].lo.userData.earthAnchor = renderAnchor;
    }
    const counts = {};
    for (const sp of SPECIES) counts[sp] = { hi: 0, lo: 0 };
    if (radius > 0) {
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3();
      const col = new THREE.Color();
      const c0x = Math.floor((camPos.x - radius) / CELL), c1x = Math.floor((camPos.x + radius) / CELL);
      const c0z = Math.floor((camPos.z - radius) / CELL), c1z = Math.floor((camPos.z + radius) / CELL);
      const t0 = performance.now();
      const up = new THREE.Vector3(0, 1, 0);
      for (let cz = c0z; cz <= c1z; cz++) for (let cx = c0x; cx <= c1x; cx++) {
        const mx = (cx + 0.5) * CELL - camPos.x, mz = (cz + 0.5) * CELL - camPos.z;
        const dc = Math.hypot(mx, mz);
        if (dc > radius + CELL) continue;
        if (!this.cells.has(cx + ',' + cz) && performance.now() - t0 > this.buildBudgetMs && !force) { this.center = null; continue; }
        const trees = this.genCell(cx, cz);
        for (const t of trees) {
          const d = Math.hypot(t.x - camPos.x, t.z - camPos.z);
          if (d > radius) continue;
          const lod = d < this.hiRadius ? 'hi' : 'lo';
          const c = counts[t.s];
          if (c[lod] >= this.cap[lod]) continue;
          q.setFromAxisAngle(up, t.rot);
          p.set(t.x, t.y, t.z);
          sc.setScalar(t.scale);
          m.compose(p, q, sc);
          const mesh = this.meshes[t.s][lod];
          mesh.setMatrixAt(c[lod], m);
          if (t.s === 'maple') col.setHSL(0.25 - t.tint * 0.2, 0.55, 0.5 + t.tint * 0.1).multiplyScalar(1.9);
          else col.setRGB(0.85 + t.tint * 0.3, 0.9 + t.tint * 0.2, 0.85 + (1 - t.tint) * 0.2);
          mesh.setColorAt(c[lod], col);
          c[lod]++;
        }
      }
    }
    for (const sp of SPECIES) for (const lod of ['hi', 'lo']) {
      const mesh = this.meshes[sp][lod];
      mesh.count = counts[sp][lod];
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    this.total = Object.values(counts).reduce((a, c) => a + c.hi + c.lo, 0);
    // evict far cells
    if (this.cells.size > 1600) {
      for (const k of this.cells.keys()) {
        const [cx, cz] = k.split(',').map(Number);
        if (Math.hypot((cx + 0.5) * CELL - camPos.x, (cz + 0.5) * CELL - camPos.z) > 12000) this.cells.delete(k);
      }
    }
  }
}
