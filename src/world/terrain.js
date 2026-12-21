// Quadtree LOD terrain with skirts, biome vertex colors and a detail shader.
import * as THREE from 'three';
import { heightAt, MAP_HALF, WORLD, SOLARIA, CONTINENTS, EARTH_RADIUS, inAirportBounds, tileIntersectsAirportTerrain, cityInfluence, noiseA as N, noiseB as N2 } from './geography.js';
import { moisture, aridity, forestDensity } from './biomes.js';
import { clamp, smoothstep, lerp } from '../core/math.js';

const SEG = 32;
const ROOT = 16000;
const MIN_SIZE = 500;
const ROOT_ORIGIN_X = Math.floor(WORLD.x0 / ROOT) * ROOT;
const ROOT_ORIGIN_Z = Math.floor(WORLD.z0 / ROOT) * ROOT;
// A global tile index covers the full equirectangular globe, but only the small
// camera neighbourhood is visited each update; distant continents are not built.
const ROOT_NX = Math.ceil((WORLD.x1 - ROOT_ORIGIN_X) / ROOT);
const ROOT_NZ = Math.ceil((WORLD.z1 - ROOT_ORIGIN_Z) / ROOT);

const C = (hex) => new THREE.Color(hex);
const COL = {
  sandWet: C(0xb8a47c), sand: C(0xe0cfa2), grassLush: C(0x4f7d2f), grassMid: C(0x6b8a3a), grassDry: C(0x9a9550),
  arid: C(0xa8784e), forest: C(0x2d4a22), forestDark: C(0x22381b), rock: C(0x6f675d), rockDark: C(0x4f4a44),
  snow: C(0xf2f5f8), urban: C(0x7d7b74), airportGrass: C(0x6f9447), mud: C(0x6b5a3e), seabed: C(0x8d8060), alpine: C(0x6d7a4a),
};
const tmpC = new THREE.Color();
const tmpOut = {};

function makeDetailTexture() {
  const s = 256;
  const data = new Uint8Array(s * s * 4);
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    // tileable noise via torus mapping
    const a = (x / s) * Math.PI * 2, b = (y / s) * Math.PI * 2;
    const nx = Math.cos(a) * 3, ny = Math.sin(a) * 3, nz = Math.cos(b) * 3, nw = Math.sin(b) * 3;
    let v = N.noise2(nx + nz * 1.3, ny + nw * 0.7) * 0.5 + N2.noise2(nx * 3 + nw, ny * 3 + nz) * 0.3 + N.noise2(nx * 8 - nz, ny * 8 + nw) * 0.2;
    v = clamp(v * 0.5 + 0.5, 0, 1);
    const g = N2.noise2(nx * 5 + 3, nz * 5 + ny) * 0.5 + 0.5;
    const i = (y * s + x) * 4;
    data[i] = v * 255; data[i + 1] = g * 255; data[i + 2] = 128; data[i + 3] = 255;
  }
  const t = new THREE.DataTexture(data, s, s, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

export function makeTerrainMaterial() {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0 });
  const detail = makeDetailTexture();
  const winterUniform = { value: 0 };
  mat.userData.winterUniform = winterUniform;
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.detailTex = { value: detail };
    sh.uniforms.uWinter = winterUniform;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed,1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nuniform sampler2D detailTex;\nuniform float uWinter;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float dd = length(vWPos - cameraPosition);
        vec4 d1 = texture2D(detailTex, vWPos.xz / 23.0);
        vec4 d2 = texture2D(detailTex, vWPos.xz / 170.0);
        vec4 d3 = texture2D(detailTex, vWPos.xz / 1900.0);
        float nearK = 1.0 - smoothstep(300.0, 2500.0, dd);
        float det = mix(1.0, 0.78 + 0.44 * d1.r, nearK) * (0.84 + 0.32 * d2.r) * (0.9 + 0.2 * d3.g);
        diffuseColor.rgb *= det;
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.06, 1.0, 0.86), d3.r * 0.5);
        // A continuous snow blanket with fine natural mottling. Tropical islands
        // and Solaria retain a warm climate instead of receiving winter snow.
        float latitude = abs(vWPos.z) / 6371000.0;
        float temperate = smoothstep(0.12, 0.82, latitude);
        float snowMottle = texture2D(detailTex, vWPos.xz / 430.0).g;
        float snowCover = clamp(uWinter * temperate * (0.84 + snowMottle * 0.13), 0.0, 0.96);
        vec3 snowColor = vec3(0.76, 0.84, 0.94);
        diffuseColor.rgb = mix(diffuseColor.rgb, snowColor, snowCover);
        diffuseColor.rgb *= 1.0 + snowCover * (snowMottle - 0.5) * 0.06;
      `);
  };
  return mat;
}
export function terrainColor(x, z, h, slope, out, terrainInfo = null) {
  // Tile and far-mesh builders already sampled heightAt for this vertex.
  // Reuse its coast/water/river metadata instead of recalculating height and
  // scanning every city and airport a second time.
  const info = terrainInfo || (heightAt(x, z, tmpOut), tmpOut);
  const coast = info.coast;
  const water = info.water;
  const riverNear = info.riverNear ?? (info.river && info.river.d < info.river.w * 1.6);
  const m = moisture(x, z);
  const ar = aridity(x, z);
  let c = tmpC;
  if (h < -1) {
    c.copy(COL.seabed).lerp(COL.sandWet, smoothstep(-30, -1, h));
  } else if (coast < 500 && h < 9) {
    c.copy(COL.sandWet).lerp(COL.sand, smoothstep(0.3, 3, h));
  } else {
    c.copy(COL.grassMid).lerp(COL.grassLush, m);
    c.lerp(COL.grassDry, clamp(0.6 - m, 0, 0.6));
    c.lerp(COL.arid, ar * 0.8);
    const f = forestDensity(x, z, h, coast);
    c.lerp(f > 0.5 ? COL.forestDark : COL.forest, smoothstep(0.15, 0.6, f) * 0.85);
    // alpine meadow & rock & snow
    c.lerp(COL.alpine, smoothstep(900, 1500, h) * 0.6);
    const rockK = clamp(smoothstep(0.45, 0.85, slope) + smoothstep(1500, 2300, h) * 0.6, 0, 1);
    c.lerp(N2.noise2(x / 300, z / 300) > 0 ? COL.rock : COL.rockDark, rockK);
    const snowLine = 2350 + N.noise2(x / 2000, z / 2000) * 250;
    const snowK = smoothstep(snowLine, snowLine + 200, h) * (1 - smoothstep(0.7, 0.95, slope));
    c.lerp(COL.snow, snowK);
    const ci = cityInfluence(x, z);
    c.lerp(COL.urban, ci * 0.55);
    if (inAirportBounds(x, z, 0)) c.lerp(COL.airportGrass, 0.7);
    if (water || riverNear) c.lerp(COL.mud, 0.6);
  }
  out[0] = c.r; out[1] = c.g; out[2] = c.b;
}

function buildTileGeometry(x0, z0, size) {
  const n = SEG + 1;
  const step = size / SEG;
  // heights with 1-vertex border for normals
  const hb = new Float32Array((n + 2) * (n + 2));
  const coastMeta = new Float32Array(n * n);
  const waterMeta = new Uint8Array(n * n);
  const riverMeta = new Uint8Array(n * n);
  const heightInfo = {};
  for (let j = -1; j <= n; j++) for (let i = -1; i <= n; i++) {
    const x = x0 + i * step, z = z0 + j * step;
    const h = heightAt(x, z, heightInfo);
    hb[(j + 1) * (n + 2) + (i + 1)] = h;
    if (i >= 0 && i < n && j >= 0 && j < n) {
      const mi = j * n + i;
      coastMeta[mi] = heightInfo.coast || 0;
      waterMeta[mi] = heightInfo.water ? 1 : 0;
      riverMeta[mi] = heightInfo.river && heightInfo.river.d < heightInfo.river.w * 1.6 ? 1 : 0;
    }
  }
  const colorInfo = { coast: 0, water: false, riverNear: false };
  const H = (i, j) => hb[(j + 1) * (n + 2) + (i + 1)];
  const vCount = n * n + 4 * n; // + skirt
  const pos = new Float32Array(vCount * 3);
  const nor = new Float32Array(vCount * 3);
  const col = new Float32Array(vCount * 3);
  const rgb = [0, 0, 0];
  let k = 0;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const h = H(i, j);
    const dx = (H(i + 1, j) - H(i - 1, j)) / (2 * step);
    const dz = (H(i, j + 1) - H(i, j - 1)) / (2 * step);
    const nl = Math.hypot(dx, 1, dz);
    const nx = -dx / nl, ny = 1 / nl, nz = -dz / nl;
    pos[k * 3] = i * step; pos[k * 3 + 1] = h; pos[k * 3 + 2] = j * step;
    nor[k * 3] = nx; nor[k * 3 + 1] = ny; nor[k * 3 + 2] = nz;
    const mi = j * n + i;
    colorInfo.coast = coastMeta[mi];
    colorInfo.water = waterMeta[mi] !== 0;
    colorInfo.riverNear = riverMeta[mi] !== 0;
    terrainColor(x0 + i * step, z0 + j * step, h, 1 - ny, rgb, colorInfo);
    col[k * 3] = rgb[0]; col[k * 3 + 1] = rgb[1]; col[k * 3 + 2] = rgb[2];
    k++;
  }
  const idx = [];
  for (let j = 0; j < SEG; j++) for (let i = 0; i < SEG; i++) {
    const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  // skirts
  const skirtDepth = Math.max(8, size * 0.02);
  const edges = [
    Array.from({ length: n }, (_, i) => i),                 // top (j=0)
    Array.from({ length: n }, (_, i) => (n - 1) * n + i),   // bottom
    Array.from({ length: n }, (_, j) => j * n),             // left
    Array.from({ length: n }, (_, j) => j * n + n - 1),     // right
  ];
  edges.forEach((edge, ei) => {
    const base = k;
    for (const vi of edge) {
      pos[k * 3] = pos[vi * 3]; pos[k * 3 + 1] = pos[vi * 3 + 1] - skirtDepth; pos[k * 3 + 2] = pos[vi * 3 + 2];
      nor[k * 3] = nor[vi * 3]; nor[k * 3 + 1] = nor[vi * 3 + 1]; nor[k * 3 + 2] = nor[vi * 3 + 2];
      col[k * 3] = col[vi * 3]; col[k * 3 + 1] = col[vi * 3 + 1]; col[k * 3 + 2] = col[vi * 3 + 2];
      k++;
    }
    for (let i = 0; i < n - 1; i++) {
      const a = edge[i], b = edge[i + 1], c = base + i, d = base + i + 1;
      // winding chosen per edge so the skirt faces outward
      if (ei === 0 || ei === 3) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}

export class Terrain {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.name = 'terrain';
    scene.add(this.group);
    this.mat = makeTerrainMaterial();
    this.cache = new Map(); // key -> {mesh, last}
    this.queue = [];
    this.frame = 0;
    this.detailK = 2.2;
    this.range = 95000;
    this.credit = 0;
    this.pending = 0;
    this.lastUpdateTime = 0;
    this.lastUpdateCam = null;
    this.buildFar();
  }
  setSeason(winter) {
    if (this.mat.userData.winterUniform) this.mat.userData.winterUniform.value = clamp(winter, 0, 1);
  }
  buildFar() {
    // Local-resolution backdrops for the original region plus low-resolution
    // continent silhouettes. Detailed terrain is still streamed around the camera.
    this.far = this._farPlane(0, 0, 260000, 200, (x, z, out) => heightAt(x, z, out));
    this.far2 = this._farPlane(SOLARIA.x, SOLARIA.z, 210000, 150, (x, z, out) => heightAt(x, z, out));
    this.farContinents = CONTINENTS.slice(2).map((continent) => {
      const size = continent.farSize || Math.max(continent.ax, continent.az) * 2.5;
      return this._farPlane(continent.x, continent.z, size, 84, (x, z, out) => heightAt(x, z, out));
    });
  }
  _farPlane(cx, cz, size, seg, hf) {
    const g = new THREE.PlaneGeometry(size, size, seg, seg);
    g.rotateX(-Math.PI / 2);
    g.translate(cx, 0, cz);
    const p = g.attributes.position;
    const col = new Float32Array(p.count * 3);
    const rgb = [0, 0, 0];
    const terrainInfo = {};
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i);
      const h = hf(x, z, terrainInfo);
      p.setY(i, h - 18);
      terrainColor(x, z, h, 0.1, rgb, terrainInfo);
      col[i * 3] = rgb[0]; col[i * 3 + 1] = rgb[1]; col[i * 3 + 2] = rgb[2];
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, this.mat);
    m.name = 'terrain-far';
    m.userData.earthGeographicGeometry = true;
    m.frustumCulled = false;
    this.scene.userData?.sphericalWorld?.patchObject(m);
    m.receiveShadow = false;
    this.scene.add(m);
    return m;
  }
  key(x, z, s) { return `${x}|${z}|${s}`; }
  getTile(x0, z0, size, build) {
    const k = this.key(x0, z0, size);
    let t = this.cache.get(k);
    if (!t && build) {
      const g = buildTileGeometry(x0, z0, size);
      const mesh = new THREE.Mesh(g, this.mat);
      // Detailed terrain follows the same local/globe east-west metric as nearby
      // airports, aircraft and city geometry. The renderer evaluates the scale
      // once per tile anchor and blends it back to geographic scale with distance.
      mesh.userData.earthAnchor = { x: x0 + size / 2, y: 0, z: z0 + size / 2 };
      // Spherical projection happens in the vertex shader, after Three.js frustum
      // culling. The flat-world bounding sphere is therefore invalid here; keeping
      // a newly streamed tile culled can make the ground appear to vanish at range.
      mesh.frustumCulled = false;
      mesh.position.set(x0, 0, z0);
      this.scene.userData?.sphericalWorld?.patchObject(mesh);
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      t = { mesh, last: 0, size };
      this.cache.set(k, t);
    }
    if (t) t.last = this.frame;
    return t;
  }
  // Collect leaves for current camera
  update(cam, budgetMs = 7) {
    const now = performance.now();
    const moved = !this.lastUpdateCam || Math.hypot(cam.x - this.lastUpdateCam.x, cam.z - this.lastUpdateCam.z) > 170;
    const interval = moved ? 90 : (this.pending > 0 ? 130 : 220);
    if (this.lastUpdateTime && now - this.lastUpdateTime < interval) return this.pending || 0;
    this.lastUpdateTime = now;
    this.lastUpdateCam = { x: cam.x, z: cam.z };
    this.frame++;
    const cx = cam.x, cy = cam.y, cz = cam.z;
    const want = [];
    const t0 = performance.now();
    const visit = (x0, z0, size) => {
      const mx = x0 + size / 2, mz = z0 + size / 2;
      const hgt = Math.max(0, cy - 100);
      const dx = Math.max(Math.abs(cx - mx) - size / 2, 0), dz = Math.max(Math.abs(cz - mz) - size / 2, 0);
      const d = Math.hypot(dx, dz, hgt * 0.8);
      if (d > this.range) return;
      // Near an airport, do not leave a coarse terrain tile over the field.
      // A low-resolution triangle can span a whole runway even though heightAt()
      // is flat at its sample points; refine every intersecting tile to MIN_SIZE.
      const airportNear = Math.hypot(cx - mx, cz - mz) < 18000;
      const airportDetail = airportNear && size > MIN_SIZE && tileIntersectsAirportTerrain(x0, z0, size);
      if (size > MIN_SIZE && (d < size * this.detailK || airportDetail)) {
        const h = size / 2;
        // only subdivide if children exist (or can be built) — otherwise keep parent
        const kids = [[x0, z0], [x0 + h, z0], [x0, z0 + h], [x0 + h, z0 + h]];
        let ready = true;
        for (const [kx, kz] of kids) if (!this.cache.has(this.key(kx, kz, h))) { ready = false; this.queue.push([kx, kz, h, d]); }
        if (ready) { for (const [kx, kz] of kids) visit(kx, kz, h); return; }
      }
      want.push([x0, z0, size]);
    };
    this.queue.length = 0;
    const i0 = Math.max(0, Math.floor((cx - 96000 - ROOT_ORIGIN_X) / ROOT)), i1 = Math.min(ROOT_NX - 1, Math.floor((cx + 96000 - ROOT_ORIGIN_X) / ROOT));
    const j0 = Math.max(0, Math.floor((cz - 96000 - ROOT_ORIGIN_Z) / ROOT)), j1 = Math.min(ROOT_NZ - 1, Math.floor((cz + 96000 - ROOT_ORIGIN_Z) / ROOT));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) visit(ROOT_ORIGIN_X + i * ROOT, ROOT_ORIGIN_Z + j * ROOT, ROOT);
    // build queued children nearest-first within budget
    this.queue.sort((a, b) => a[3] - b[3]);
    // time credit carries over between frames so one slow tile does not stall every frame:
    // a tile that takes 20 ms on a 2 ms budget is built roughly every 10th frame instead.
    let built = 0;
    this.credit = Math.min(this.credit + budgetMs, budgetMs * 12);
    for (const [x, z, s] of this.queue) {
      if (this.credit <= 0 || (performance.now() - t0 > budgetMs && built > 0)) break;
      const tb = performance.now();
      this.getTile(x, z, s, true);
      this.credit -= performance.now() - tb;
      built++;
    }
    // root tiles must always exist
    const visible = new Set();
    for (const [x, z, s] of want) {
      const t = this.getTile(x, z, s, true);
      visible.add(t.mesh);
    }
    // sync group
    for (const m of [...this.group.children]) if (!visible.has(m)) this.group.remove(m);
    for (const m of visible) if (m.parent !== this.group) this.group.add(m);
    // eviction
    if (this.cache.size > 900) {
      const arr = [...this.cache.entries()].filter(([, t]) => !visible.has(t.mesh)).sort((a, b) => a[1].last - b[1].last);
      for (let i = 0; i < arr.length - 700 && i < arr.length; i++) { arr[i][1].mesh.geometry.dispose(); this.cache.delete(arr[i][0]); }
    }
    this.pending = this.queue.length - built;
    return this.pending;
  }
  // Make one bounded streamer pass only. update() intentionally throttles work
  // between frames, so a synchronous loop here can spin while waiting for its interval.
  warm(pos, budgetMs = 7) {
    return this.update(pos, clamp(Number(budgetMs) || 7, 1, 12));
  }
}
