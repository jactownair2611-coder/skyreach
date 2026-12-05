// Procedural cities: downtown towers with lit windows at night, mid-rise ring, suburban
// homes with pitched roofs, street grid, highways and street lights.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CITIES, heightAt, inAirportBounds, surfaceAt } from './geography.js';
import { rng, clamp, smoothstep } from '../core/math.js';

// Building material with procedural windows (per-instance size via instanceColor channel tricks)
function makeBuildingMaterial(nightU) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, metalness: 0.25 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = nightU;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aInfo; varying vec4 vInfo; varying vec3 vLocal; varying vec3 vNrm;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvInfo = aInfo; vLocal = position * vec3(aInfo.x, aInfo.y, aInfo.x * aInfo.w); vNrm = normal;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uNight; varying vec4 vInfo; varying vec3 vLocal; varying vec3 vNrm;
        float hsh(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float isWall = 1.0 - step(0.9, abs(vNrm.y));
        float style = vInfo.z;
        vec2 wuv = abs(vNrm.x) > 0.5 ? vLocal.zy : vLocal.xy;
        float fw = style > 0.66 ? 1.6 : 3.2; // window module width
        float fh = 3.6;
        vec2 cell = floor(wuv / vec2(fw, fh));
        vec2 f = fract(wuv / vec2(fw, fh));
        float win = step(0.12, f.x) * step(f.x, 0.88) * step(0.22, f.y) * step(f.y, 0.85);
        if (style > 0.66) win = step(0.06, f.x) * step(0.1, f.y) * step(f.y, 0.92); // curtain wall
        win *= isWall * step(3.0, vLocal.y);
        vec3 glass = mix(vec3(0.16,0.2,0.26), vec3(0.32,0.42,0.52), hsh(cell + vInfo.xy));
        diffuseColor.rgb = mix(diffuseColor.rgb, glass, win * 0.9);
        float lit = step(0.55, hsh(cell * 1.7 + vInfo.yx)) * win;
        vWinLit = lit;
      `)
      .replace('#include <common>', '#include <common>\nfloat vWinLit = 0.0;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += vec3(1.0, 0.82, 0.55) * vWinLit * uNight * 1.6;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n');
  };
  return mat;
}

function boxUnit() {
  const g = new THREE.BoxGeometry(1, 1, 1);
  g.translate(0, 0.5, 0);
  return g;
}
function houseGeom() {
  const body = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  // gable roof prism
  const roof = new THREE.BufferGeometry();
  const h = 0.55, o = 0.08;
  const v = [
    -0.5 - o, 1, -0.5 - o, 0.5 + o, 1, -0.5 - o, 0, 1 + h, -0.5 - o,
    -0.5 - o, 1, 0.5 + o, 0, 1 + h, 0.5 + o, 0.5 + o, 1, 0.5 + o,
    -0.5 - o, 1, -0.5 - o, 0, 1 + h, -0.5 - o, 0, 1 + h, 0.5 + o, -0.5 - o, 1, -0.5 - o, 0, 1 + h, 0.5 + o, -0.5 - o, 1, 0.5 + o,
    0.5 + o, 1, -0.5 - o, 0.5 + o, 1, 0.5 + o, 0, 1 + h, 0.5 + o, 0.5 + o, 1, -0.5 - o, 0, 1 + h, 0.5 + o, 0, 1 + h, -0.5 - o,
  ];
  roof.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  roof.computeVertexNormals();
  const b = body.toNonIndexed(); b.deleteAttribute('uv');
  // color body vs roof
  const cb = new Float32Array(b.attributes.position.count * 3).fill(1);
  const cr = new Float32Array(roof.attributes.position.count * 3);
  for (let i = 0; i < cr.length; i += 3) { cr[i] = 0.42; cr[i + 1] = 0.3; cr[i + 2] = 0.26; }
  b.setAttribute('color', new THREE.BufferAttribute(cb, 3));
  roof.setAttribute('color', new THREE.BufferAttribute(cr, 3));
  // chimney
  const ch = new THREE.BoxGeometry(0.12, 0.5, 0.12).translate(0.25, 1.35, 0.2).toNonIndexed(); ch.deleteAttribute('uv');
  ch.setAttribute('color', new THREE.BufferAttribute(new Float32Array(ch.attributes.position.count * 3).fill(0.5), 3));
  return mergeGeometries([b, roof, ch]);
}
// cheaper distant house: no chimney, no bottom face
function houseGeomLo() {
  const g = houseGeom();
  const n = g.attributes.position.count - 36; // drop chimney (last 36 verts)
  const out = new THREE.BufferGeometry();
  for (const k of Object.keys(g.attributes)) { const a = g.attributes[k]; out.setAttribute(k, new THREE.BufferAttribute(a.array.slice(0, n * a.itemSize), a.itemSize)); }
  return out;
}

export class Cities {
  constructor(scene) {
    this.scene = scene;
    this.nightU = { value: 0 };
    this.bmat = makeBuildingMaterial(this.nightU);
    this.group = new THREE.Group();
    scene.add(this.group);
    this.lightPts = [];
    this.build();
  }
  build() {
    const towers = [], houses = [], roads = [];
    for (const [ci, c] of CITIES.entries()) {
      const r = rng(1000 + ci);
      const block = 110;
      const ext = c.r;
      const rot = r() * Math.PI;
      const ca = Math.cos(rot), sa = Math.sin(rot);
      const toW = (u, v) => ({ x: c.x + u * ca - v * sa, z: c.z + u * sa + v * ca });
      const downtownR = c.r * (c.tier === 3 ? 0.22 : c.tier === 2 ? 0.16 : 0.1);
      const maxH = c.tier === 3 ? 320 : c.tier === 2 ? 140 : 45;
      // grid streets
      const nb = Math.ceil(ext / block);
      for (let i = -nb; i <= nb; i++) {
        roads.push({ c, a: toW(i * block, -ext), b: toW(i * block, ext), w: i % 5 === 0 ? 16 : 9, ci, axisU: i * block, rot });
        roads.push({ c, a: toW(-ext, i * block), b: toW(ext, i * block), w: i % 5 === 0 ? 16 : 9, ci, rot });
      }
      for (let bi = -nb; bi < nb; bi++) for (let bj = -nb; bj < nb; bj++) {
        const u0 = bi * block, v0 = bj * block;
        const cu = u0 + block / 2, cv = v0 + block / 2;
        const d = Math.hypot(cu, cv) * (1 + 0.25 * Math.sin(Math.atan2(cv, cu) * 3 + ci));
        if (d > ext) continue;
        const p = toW(cu, cv);
        const s = surfaceAt(p.x, p.z);
        if (s.water || s.h < 1.5) continue;
        if (inAirportBounds(p.x, p.z, 150)) continue;
        if (d < downtownR) {
          // downtown: 1-4 towers per block
          const n = 1 + Math.floor(r() * 3);
          for (let k = 0; k < n; k++) {
            const w = 18 + r() * 26, dpt = 18 + r() * 26;
            const t = 1 - d / downtownR;
            const hgt = 30 + Math.pow(r(), 1.6) * maxH * (0.35 + 0.65 * t);
            const ou = (r() - 0.5) * (block - 20 - w) * 0.9, ov = (r() - 0.5) * (block - 20 - dpt) * 0.9;
            const q = toW(cu + ou, cv + ov);
            towers.push({ x: q.x, z: q.z, y: heightAt(q.x, q.z) - 1, w, d: dpt, h: hgt, rot, style: r() * 0.4 + 0.6, tone: r() });
          }
        } else if (d < c.r * 0.45) {
          // mid-rise commercial / apartment blocks
          const n = 2 + Math.floor(r() * 3);
          for (let k = 0; k < n; k++) {
            const w = 16 + r() * 20, dpt = 14 + r() * 18;
            const hgt = 9 + r() * (c.tier === 1 ? 14 : 38);
            const ou = (r() - 0.5) * (block - 18 - w), ov = (r() - 0.5) * (block - 18 - dpt);
            const q = toW(cu + ou, cv + ov);
            towers.push({ x: q.x, z: q.z, y: heightAt(q.x, q.z) - 1, w, d: dpt, h: hgt, rot, style: r() * 0.6, tone: r() });
          }
        } else {
          // suburbs: homes around block perimeter
          const per = 5;
          for (let a = 0; a < per; a++) for (const side of [-1, 1]) {
            if (r() < 0.12) continue;
            const hu = u0 + 14 + a * ((block - 28) / (per - 1));
            const hv = cv + side * (block / 2 - 16);
            const q = toW(hu, hv);
            const sw = 9 + r() * 5, sd = 8 + r() * 5;
            houses.push({ x: q.x, z: q.z, y: heightAt(q.x, q.z) - 0.3, w: sw, d: sd, h: 3 + (r() < 0.35 ? 3 : 0), rot: rot + (side > 0 ? Math.PI : 0), tone: r() });
          }
        }
      }
    }
    // towers instanced
    const tg = boxUnit();
    const tmesh = new THREE.InstancedMesh(tg, this.bmat, towers.length);
    const info = new Float32Array(towers.length * 4);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    const col = new THREE.Color();
    towers.forEach((t, i) => {
      q.setFromAxisAngle(up, -t.rot);
      m.compose(p.set(t.x, t.y, t.z), q, s.set(t.w, t.h, t.d));
      tmesh.setMatrixAt(i, m);
      col.setHSL(0.08 + t.tone * 0.5, 0.06 + t.tone * 0.08, 0.42 + t.tone * 0.3);
      if (t.style > 0.66) col.setHSL(0.55, 0.15, 0.35 + t.tone * 0.2);
      tmesh.setColorAt(i, col);
      info.set([t.w, t.h, t.style, t.d / t.w], i * 4);
    });
    tg.setAttribute('aInfo', new THREE.InstancedBufferAttribute(info, 4));
    tmesh.castShadow = true; tmesh.receiveShadow = true;
    this.group.add(tmesh);
    // roof details for tall towers (antennas / mechanical boxes)
    const tall = towers.filter((t) => t.h > 80);
    const roofG = mergeGeometries([new THREE.BoxGeometry(0.4, 0.06, 0.4).translate(0, 0.03, 0), new THREE.CylinderGeometry(0.01, 0.015, 0.25, 4).translate(0.1, 0.15, 0.1)]);
    const rmesh = new THREE.InstancedMesh(roofG, new THREE.MeshStandardMaterial({ color: 0x777777, roughness: 0.6, metalness: 0.5 }), tall.length);
    tall.forEach((t, i) => {
      q.setFromAxisAngle(up, -t.rot);
      m.compose(p.set(t.x, t.y + t.h, t.z), q, s.set(t.w, t.w, t.d));
      rmesh.setMatrixAt(i, m);
      this.lightPts.push([t.x, t.y + t.h + t.w * 0.25, t.z, 1]); // red obstruction light
    });
    this.group.add(rmesh);

    // houses instanced, bucketed into 3 km cells so they can be frustum + distance culled (LOD)
    const hg = houseGeom(), hgLo = houseGeomLo();
    const hmat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
    const palette = [0xe8dcc4, 0xd9c7a7, 0xf1ede4, 0xc9d3d8, 0xe3c8a4, 0xbfc9b0, 0xdcb9a0];
    const CELL = 3000; const cells = new Map();
    houses.forEach((h, i) => {
      const k = Math.floor(h.x / CELL) + ',' + Math.floor(h.z / CELL);
      let c = cells.get(k); if (!c) { c = []; cells.set(k, c); } c.push(h);
      if (i % 3 === 0) this.lightPts.push([h.x, h.y + 2, h.z, 0]);
    });
    this.houseCells = [];
    for (const list of cells.values()) {
      const hi = new THREE.InstancedMesh(hg, hmat, list.length), lo = new THREE.InstancedMesh(hgLo, hmat, list.length);
      let cx = 0, cz = 0;
      list.forEach((h, i) => {
        q.setFromAxisAngle(up, -h.rot);
        m.compose(p.set(h.x, h.y, h.z), q, s.set(h.w, h.h, h.d));
        hi.setMatrixAt(i, m); lo.setMatrixAt(i, m);
        col.set(palette[Math.floor(h.tone * palette.length)]);
        hi.setColorAt(i, col); lo.setColorAt(i, col);
        cx += h.x; cz += h.z;
      });
      hi.computeBoundingSphere(); lo.computeBoundingSphere();
      hi.castShadow = true; hi.receiveShadow = true; lo.receiveShadow = true;
      hi.visible = false; lo.visible = false;
      this.group.add(hi, lo);
      this.houseCells.push({ hi, lo, x: cx / list.length, z: cz / list.length });
    }
    this.counts = { towers: towers.length, houses: houses.length };

    // roads as ribbons sampled across terrain
    const pos = [], idx = [];
    const addRibbon = (a, b, w, step = 60, lift = 0.35) => {
      const L = Math.hypot(b.x - a.x, b.z - a.z);
      const n = Math.max(2, Math.ceil(L / step));
      const tx = (b.x - a.x) / L, tz = (b.z - a.z) / L;
      let base = pos.length / 3;
      let started = false;
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
        const sf = surfaceAt(x, z);
        const skip = sf.water || inAirportBounds(x, z, 30);
        if (skip) { started = false; continue; }
        const y = sf.h + lift;
        const vi = pos.length / 3;
        pos.push(x - tz * w / 2, y, z + tx * w / 2, x + tz * w / 2, y, z - tx * w / 2);
        if (started) idx.push(vi - 2, vi, vi - 1, vi - 1, vi, vi + 1);
        started = true;
        if (i % 2 === 0 && w > 8 && Math.random() < 0.6) this.lightPts.push([x + tz * (w / 2 + 1), y + 8, z - tx * (w / 2 + 1), 2]);
      }
    };
    for (const rd of roads) {
      // clip to city radius
      const c = rd.c;
      const mid = { x: (rd.a.x + rd.b.x) / 2, z: (rd.a.z + rd.b.z) / 2 };
      const dmid = Math.hypot(mid.x - c.x, mid.z - c.z);
      const half = Math.hypot(rd.b.x - rd.a.x, rd.b.z - rd.a.z) / 2;
      const lim = Math.sqrt(Math.max(0, c.r * c.r * 0.95 - dmid * dmid));
      if (lim < 50) continue;
      const k = Math.min(1, lim / half);
      const a = { x: mid.x + (rd.a.x - mid.x) * k, z: mid.z + (rd.a.z - mid.z) * k };
      const b = { x: mid.x + (rd.b.x - mid.x) * k, z: mid.z + (rd.b.z - mid.z) * k };
      addRibbon(a, b, rd.w);
    }
    // highways between neighboring cities
    const links = [[0, 11], [11, 15], [15, 8], [0, 1], [1, 5], [5, 3], [3, 4], [3, 2], [2, 7], [2, 14], [14, 15], [5, 12], [12, 6], [6, 10], [10, 12], [1, 13], [11, 5], [4, 7]];
    for (const [i, j] of links) {
      const a = CITIES[i], b = CITIES[j];
      // gentle curve with 6 sub-segments
      let prev = { x: a.x, z: a.z };
      for (let s2 = 1; s2 <= 6; s2++) {
        const t = s2 / 6;
        const off = Math.sin(t * Math.PI) * 2500 * ((i + j) % 2 ? 1 : -1);
        const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz);
        const nx = -dz / L, nz = dx / L;
        const cur = { x: a.x + dx * t + nx * off, z: a.z + dz * t + nz * off };
        addRibbon(prev, cur, 22, 80, 0.6);
        prev = cur;
      }
    }
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    rg.setIndex(idx);
    rg.computeVertexNormals();
    const rn = rg.attributes.normal;
    for (let i = 0; i < rn.count; i++) if (rn.getY(i) < 0) rn.setXYZ(i, -rn.getX(i), -rn.getY(i), -rn.getZ(i));
    const roadMat = new THREE.MeshStandardMaterial({ color: 0x3b3c3e, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, side: THREE.DoubleSide });
    this.roads = new THREE.Mesh(rg, roadMat);
    this.roads.receiveShadow = true;
    this.group.add(this.roads);

    // night lights (points with warm glow)
    const lp = new Float32Array(this.lightPts.length * 3), lc = new Float32Array(this.lightPts.length * 3);
    this.lightPts.forEach(([x, y, z, t], i) => {
      lp.set([x, y, z], i * 3);
      if (t === 1) lc.set([1, 0.1, 0.05], i * 3);
      else if (t === 2) lc.set([1, 0.75, 0.42], i * 3);
      else lc.set([1, 0.85, 0.6], i * 3);
    });
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.BufferAttribute(lp, 3));
    lg.setAttribute('color', new THREE.BufferAttribute(lc, 3));
    this.lights = new THREE.Points(lg, makeGlowPointsMaterial(5.0));
    this.lights.frustumCulled = false;
    this.group.add(this.lights);
  }
  update(night, cam) {
    this.nightU.value = night;
    if (cam && this.houseCells) {
      for (const c of this.houseCells) {
        const d = Math.hypot(c.x - cam.x, c.z - cam.z);
        c.hi.visible = d < 5500; c.lo.visible = d >= 5500 && d < 17000;
      }
    }
    this.lights.material.uniforms.uOpacity.value = night;
  }
}

// Points material with distance-aware glow sprites (for city/airport/runway lights)
export function makeGlowPointsMaterial(size = 4, opts = {}) {
  return new THREE.ShaderMaterial({
    uniforms: { uSize: { value: size }, uOpacity: { value: 1 }, uScale: { value: window.innerHeight / 2 }, uTime: { value: 0 } },
    vertexShader: `
      attribute vec3 color; varying vec3 vC; varying float vA;
      uniform float uSize; uniform float uScale;
      #include <common>
      #include <logdepthbuf_pars_vertex>
      void main(){
        vC = color;
        vec4 mv = modelViewMatrix * vec4(position,1.0);
        float d = -mv.z;
        gl_PointSize = clamp(uSize * uScale / max(d, 1.0) * 2.0, 1.5, 28.0);
        vA = clamp(1.4 - d / 60000.0, 0.0, 1.0);
        gl_Position = projectionMatrix * mv;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `
      varying vec3 vC; varying float vA; uniform float uOpacity;
      #include <logdepthbuf_pars_fragment>
      void main(){
        #include <logdepthbuf_fragment>
        vec2 p = gl_PointCoord - 0.5; float r = length(p) * 2.0;
        float a = smoothstep(1.0, 0.0, r); a = a * a;
        float core = smoothstep(0.35, 0.0, r);
        gl_FragColor = vec4(vC * (a + core * 1.5), a * uOpacity * vA);
        if (gl_FragColor.a < 0.01) discard;
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, ...opts,
  });
}
