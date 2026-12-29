// Airport rendering: runways with full markings, taxiways, aprons, terminals, towers,
// hangars, lighting systems (edge, centerline, approach w/ sequenced flashers, PAPI), windsocks.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { AIRPORTS, surfaceAt, heightAt } from './geography.js';
import { headingVec, DEG, rng, clamp, wrap360 } from '../core/math.js';
import { applyWetSurfaceMaterial } from './surfaceConditions.js?v=surface-conditions-01';

const yieldAirportFrame = () => new Promise((resolve) => {
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => resolve());
  else setTimeout(resolve, 0);
});

import { makeGlowPointsMaterial } from './cities.js';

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


function canvasTex(w, h, draw, rep = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d'); draw(x, w, h);
  const t = new THREE.CanvasTexture(c);
  if (rep) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  t.anisotropy = 8;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function noiseFill(x, w, h, base, amp, n = 9000) {
  x.fillStyle = base; x.fillRect(0, 0, w, h);
  for (let i = 0; i < n; i++) {
    const v = Math.random() * amp - amp / 2;
    x.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v})`;
    x.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 1 + Math.random() * 2);
  }
}
const TEX = {};
function textures() {
  if (TEX.asphalt) return TEX;
  TEX.asphalt = canvasTex(512, 512, (x, w, h) => {
    noiseFill(x, w, h, '#3d3e40', 0.18, 26000);
    for (let i = 0; i < 6; i++) { x.strokeStyle = 'rgba(20,20,20,0.25)'; x.lineWidth = 1; x.beginPath(); x.moveTo(Math.random() * w, 0); x.bezierCurveTo(Math.random() * w, h / 3, Math.random() * w, h * 2 / 3, Math.random() * w, h); x.stroke(); }
  });
  TEX.concrete = canvasTex(512, 512, (x, w, h) => {
    noiseFill(x, w, h, '#9a9890', 0.12, 20000);
    x.strokeStyle = 'rgba(40,40,40,0.55)'; x.lineWidth = 2;
    for (let i = 0; i <= 4; i++) { x.beginPath(); x.moveTo(i * w / 4, 0); x.lineTo(i * w / 4, h); x.stroke(); x.beginPath(); x.moveTo(0, i * h / 4); x.lineTo(w, i * h / 4); x.stroke(); }
    for (let i = 0; i < 30; i++) { x.fillStyle = `rgba(60,55,45,${Math.random() * 0.12})`; x.beginPath(); x.ellipse(Math.random() * w, Math.random() * h, 10 + Math.random() * 40, 5 + Math.random() * 20, Math.random() * 3, 0, 7); x.fill(); }
  });
  TEX.facade = canvasTex(512, 256, (x, w, h) => {
    const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#5f7d93'); g.addColorStop(1, '#2f4656');
    x.fillStyle = g; x.fillRect(0, 0, w, h);
    x.fillStyle = 'rgba(255,255,255,0.12)'; x.fillRect(0, 0, w, h * 0.12);
    x.fillStyle = '#cfd4d8';
    for (let i = 0; i <= 16; i++) x.fillRect(i * w / 16 - 2, 0, 4, h);
    x.fillRect(0, h * 0.48, w, 5); x.fillRect(0, 0, w, 8); x.fillRect(0, h - 10, w, 10);
  });
  TEX.facadeNight = canvasTex(512, 256, (x, w, h) => {
    x.fillStyle = '#000'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 16; i++) for (let j = 0; j < 2; j++) {
      if (Math.random() < 0.85) { x.fillStyle = `rgba(255,${210 + Math.random() * 40},${150 + Math.random() * 60},${0.6 + Math.random() * 0.4})`; x.fillRect(i * w / 16 + 3, j * h * 0.5 + 10, w / 16 - 6, h * 0.5 - 18); }
    }
  });
  TEX.hangar = canvasTex(256, 256, (x, w, h) => {
    x.fillStyle = '#b9bcbf'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < w; i += 8) { x.fillStyle = i % 16 ? '#a9acaf' : '#c5c8cb'; x.fillRect(i, 0, 4, h); }
  });
  return TEX;
}
const numCache = new Map();
function numberTex(txt) {
  if (numCache.has(txt)) return numCache.get(txt);
  const t = canvasTex(256, 512, (x, w, h) => {
    x.clearRect(0, 0, w, h);
    x.fillStyle = '#fff';
    const num = txt.replace(/[LRC]/, ''), suf = txt.replace(/[0-9]/g, '');
    x.font = 'bold 230px "Barlow Condensed", "Arial Narrow", sans-serif';
    x.textAlign = 'center'; x.textBaseline = 'middle';
    x.save(); x.scale(0.55, 1.35);
    x.fillText(num, w / 2 / 0.55, (suf ? h * 0.62 : h * 0.5) / 1.35);
    if (suf) x.fillText(suf, w / 2 / 0.55, h * 0.2 / 1.35);
    x.restore();
  }, false);
  numCache.set(txt, t);
  return t;
}

// Quad builder in heading frame
class QuadBatch {
  constructor() { this.pos = []; this.uv = []; this.idx = []; this.hasDraped = false; }
  quad(cx, cz, y, hdg, along, across, uvScale = null) {
    const U = headingVec(hdg), V = headingVec(hdg + 90);
    const a2 = along / 2, c2 = across / 2;
    const b = this.pos.length / 3;
    const P = (sa, sc) => [cx + U.x * sa * a2 + V.x * sc * c2, y, cz + U.z * sa * a2 + V.z * sc * c2];
    this.pos.push(...P(-1, -1), ...P(-1, 1), ...P(1, -1), ...P(1, 1));
    if (uvScale) this.uv.push(0, 0, across / uvScale, 0, 0, along / uvScale, across / uvScale, along / uvScale);
    else this.uv.push(0, 0, 1, 0, 0, 1, 1, 1);
    this.idx.push(b, b + 1, b + 2, b + 2, b + 1, b + 3);
  }
  drapedQuad(cx, cz, hdg, along, across, yAt, step = 35, uvScale = 40) {
    const U = headingVec(hdg), V = headingVec(hdg + 90);
    const na = Math.max(1, Math.ceil(along / step));
    const nc = Math.max(1, Math.ceil(across / Math.max(step, 12)));
    const a2 = along / 2, c2 = across / 2;
    const base = this.pos.length / 3, cols = nc + 1;
    for (let i = 0; i <= na; i++) {
      const sa = -a2 + along * i / na;
      for (let j = 0; j <= nc; j++) {
        const sc = -c2 + across * j / nc;
        const x = cx + U.x * sa + V.x * sc;
        const z = cz + U.z * sa + V.z * sc;
        this.pos.push(x, yAt(x, z), z);
        this.uv.push((sc + c2) / uvScale, (sa + a2) / uvScale);
      }
    }
    for (let i = 0; i < na; i++) for (let j = 0; j < nc; j++) {
      const a = base + i * cols + j, b = a + cols;
      this.idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
    this.hasDraped = true;
  }
  drapedSegment(ax, az, bx, bz, yAt, w, step = 35, uvScale = 40) {
    const L = Math.hypot(bx - ax, bz - az);
    if (L < 0.01) return;
    const hdg = wrap360(Math.atan2(bx - ax, -(bz - az)) / DEG);
    this.drapedQuad((ax + bx) / 2, (az + bz) / 2, hdg, L, w, yAt, step, uvScale);
  }
  disc(cx, cz, y, r, uvScale = 30, seg = 20) {
    const b = this.pos.length / 3;
    this.pos.push(cx, y, cz); this.uv.push(cx / uvScale, cz / uvScale);
    for (let i = 0; i <= seg; i++) { const a = (i / seg) * Math.PI * 2; const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r; this.pos.push(x, y, z); this.uv.push(x / uvScale, z / uvScale); }
    for (let i = 0; i < seg; i++) this.idx.push(b, b + 2 + i, b + 1 + i);
  }
  segment(ax, az, bx, bz, y, w, uvScale = 30) {
    const L = Math.hypot(bx - ax, bz - az);
    if (L < 0.01) return;
    const hdg = wrap360(Math.atan2(bx - ax, -(bz - az)) / DEG);
    this.quad((ax + bx) / 2, (az + bz) / 2, y, hdg, L, w, uvScale);
  }
  mesh(mat) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    if (this.hasDraped) g.computeVertexNormals();
    else {
      const n = new Float32Array(this.pos.length);
      for (let i = 1; i < n.length; i += 3) n[i] = 1;
      g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
    }
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat);
    m.receiveShadow = true;
    return m;
  }
}

class LightBatch {
  constructor() { this.p = []; this.c = []; this.f = []; }
  add(x, y, z, c, flash = 0) {
    const idx = this.p.length / 3;
    this.p.push(x, y, z); this.c.push(...c); this.f.push(flash);
    return idx;
  }
  points(mat) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('aFlash', new THREE.Float32BufferAttribute(this.f, 1));
    const pts = new THREE.Points(g, mat);
    pts.frustumCulled = false;
    return pts;
  }
}

// Ground light pools: additive radial decals that make lit pavement readable at night
class PoolBatch {
  constructor() { this.pos = []; this.uv = []; this.col = []; this.idx = []; }
  add(x, y, z, r, c, k = 1, stretch = 1, hdg = 0) {
    const U = headingVec(hdg), V = headingVec(hdg + 90);
    const b = this.pos.length / 3, ra = r * stretch;
    for (const [sa, sc] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) { this.pos.push(x + U.x * sa * ra + V.x * sc * r, y, z + U.z * sa * ra + V.z * sc * r); this.col.push(c[0] * k, c[1] * k, c[2] * k); }
    this.uv.push(0, 0, 1, 0, 0, 1, 1, 1);
    this.idx.push(b, b + 1, b + 2, b + 2, b + 1, b + 3);
  }
  mesh(mat) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx); g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat); m.renderOrder = 2; m.name = 'lightPools';
    return m;
  }
}
let poolTex = null;
function poolTexture() {
  if (poolTex) return poolTex;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d');
  const gr = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.75)'); gr.addColorStop(0.6, 'rgba(255,255,255,0.25)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 128, 128);
  poolTex = new THREE.CanvasTexture(c); return poolTex;
}
const SODIUM = [1, 0.78, 0.48], LED = [0.92, 0.95, 1];

const WHITE = [1, 0.95, 0.85], YEL = [1, 0.75, 0.2], GRN = [0.2, 1, 0.4], RED = [1, 0.1, 0.06], BLU = [0.2, 0.4, 1], TGRN = [0.1, 0.9, 0.3];

function addSeasonalSnow(mat, strength) {
  const winter = { value: 0 }, amount = { value: strength };
  mat.userData.seasonSnow = { winter, amount };
  mat.customProgramCacheKey = () => `skyreach-season-snow-${strength}`;
  const previous = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    if (previous) previous.call(mat, shader, renderer);
    shader.uniforms.uWinter = winter;
    shader.uniforms.uSnowAmount = amount;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSeasonWorld;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n' + worldPositionVarying('vSeasonWorld', 'skyAirportWorldPosition'));
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSeasonWorld; uniform float uWinter; uniform float uSnowAmount;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float climateCold = 1.0 - smoothstep(76000.0, 102000.0, vSeasonWorld.x);
        float frostNoise = 0.5 + 0.5 * sin(vSeasonWorld.x * 0.018 + sin(vSeasonWorld.z * 0.014) * 2.0);
        float snowCover = clamp(uWinter * uSnowAmount * climateCold * (0.84 + frostNoise * 0.16), 0.0, 0.96);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.75, 0.84, 0.94), snowCover);
      `);
  };
}
export class Airports {
  constructor(scene) {
    this.scene = scene;
    const T = textures();
    this.mats = {
      asphalt: new THREE.MeshStandardMaterial({ map: T.asphalt, roughness: 0.85, color: 0xffffff }),
      taxi: new THREE.MeshStandardMaterial({ map: T.asphalt, roughness: 0.85, color: 0xcfcfcf }),
      concrete: new THREE.MeshStandardMaterial({ map: T.concrete, roughness: 0.9 }),
      white: new THREE.MeshStandardMaterial({ color: 0xf4f4f0, roughness: 0.7 }),
      yellow: new THREE.MeshStandardMaterial({ color: 0xe8b81e, roughness: 0.7 }),
      rubber: new THREE.MeshStandardMaterial({ color: 0x111111, transparent: true, opacity: 0.35, roughness: 0.6, depthWrite: false }),
      facade: new THREE.MeshStandardMaterial({ map: T.facade, emissiveMap: T.facadeNight, emissive: 0x000000, roughness: 0.15, metalness: 0.6 }),
      roof: new THREE.MeshStandardMaterial({ color: 0xb8bcc0, roughness: 0.8, metalness: 0.2 }),
      wall: new THREE.MeshStandardMaterial({ color: 0xd8d6cf, roughness: 0.8 }),
      hangar: new THREE.MeshStandardMaterial({ map: T.hangar, roughness: 0.6, metalness: 0.4 }),
      dark: new THREE.MeshStandardMaterial({ color: 0x2a2d30, roughness: 0.5, metalness: 0.5 }),
      glass: new THREE.MeshPhysicalMaterial({ color: 0x3a6a7a, roughness: 0.05, metalness: 0.2, transmission: 0, transparent: true, opacity: 0.75, emissive: 0x000000 }),
      metal: new THREE.MeshStandardMaterial({ color: 0x8c9095, roughness: 0.4, metalness: 0.8 }),
      red: new THREE.MeshStandardMaterial({ color: 0xc0281e, roughness: 0.6 }),
      orange: new THREE.MeshStandardMaterial({ color: 0xff6a10, roughness: 0.7, side: THREE.DoubleSide }),
      mastLamp: new THREE.MeshStandardMaterial({
        color: 0xffe7c0, emissive: 0xffb85c, emissiveIntensity: 0, roughness: 0.35,
      }),
    };
    // Runways stay mostly plowed; terminal aprons and roofs receive a deeper frost layer.
    for (const [key, strength] of Object.entries({
      asphalt: 0.055, taxi: 0.16, concrete: 0.34, roof: 0.82,
      hangar: 0.24, wall: 0.075, metal: 0.045,
    })) addSeasonalSnow(this.mats[key], strength);
    applyWetSurfaceMaterial(this.mats.asphalt, { darken: 0.18, roughness: 0.84, puddles: 0.24 });
    applyWetSurfaceMaterial(this.mats.taxi, { darken: 0.16, roughness: 0.82, puddles: 0.22 });
    applyWetSurfaceMaterial(this.mats.concrete, { darken: 0.12, roughness: 0.72, puddles: 0.19 });
    this.lightMat = makeGlowPointsMaterial(1.75);
    this.lightMat.vertexShader = this.lightMat.vertexShader.replace('attribute vec3 color;', 'attribute vec3 color; attribute float aFlash; varying float vF;').replace('vC = color;', 'vC = color; vF = aFlash;');
    this.lightMat.fragmentShader = this.lightMat.fragmentShader
      .replace('varying vec3 vC;', 'varying vec3 vC; varying float vF; uniform float uTime;')
      .replace('gl_FragColor = vec4(', 'float fl = vF > 0.0 ? step(fract(uTime * 2.0 - vF), 0.06) * 3.0 : 1.0;\n gl_FragColor = vec4(fl * ')
      .replace('a * uOpacity * vA);', 'a * uOpacity * vA * (vF > 0.0 ? step(fract(uTime * 2.0 - vF), 0.06) : 1.0));');
    this.poolMat = new THREE.MeshBasicMaterial({ map: poolTexture(), vertexColors: true, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, fog: true });
    this.papis = [];
    this.windsocks = [];
    this.beacons = [];
    this.groups = new Map();
    // Three live floodlights are re-positioned over the nearest airport only.
    // This keeps genuine apron illumination without adding hundreds of lights.
    this.floodSpots = Array.from({ length: 3 }, () => {
      const spot = new THREE.SpotLight(0xffe4bf, 0, 360, 0.78, 0.72, 1.45);
      spot.castShadow = false;
      spot.visible = true;
      this.scene.add(spot, spot.target);
      return spot;
    });
    this.stopBars = new Map();
    // Airport geometry is expensive. Build only fields near the camera as they are approached,
    // rather than allocating every airport's runway, terminal, markings and lights at startup.
    this._nextAirportBuild = 0;
    this._airportBuildRange = 75000;
    this._buildingAirports = new Set();
    this._airportBuildInFlight = false;
  }

  async build(ap) {
    if (!ap || this.groups.has(ap.id) || this._buildingAirports.has(ap.id) || this._airportBuildInFlight) return false;
    this._buildingAirports.add(ap.id);
    this._airportBuildInFlight = true;
    const g = new THREE.Group();
    g.name = 'airport-' + ap.id;
    const E = ap.elev;
    const asphalt = new QuadBatch(), taxi = new QuadBatch(), conc = new QuadBatch(), white = new QuadBatch(), yellow = new QuadBatch(), rubber = new QuadBatch();
    const bridgeRoad = new QuadBatch();
    const lights = new LightBatch();
    const stopBarEntries = [];
    const pools = new PoolBatch(); this._pools = pools;
    const W = ap.W;
    const hub = ap.size === 'hub';
    const bridgeRw = ap.runways.find((rw) => rw.overRoad) || null;
    const bridgeSurfaceY = (x, z) => surfaceAt(x, z).h;
    const bridgeDeckAt = (x, z) => {
      if (!bridgeRw) return E;
      const dx = x - bridgeRw.center.x, dz = z - bridgeRw.center.z;
      const RU = headingVec(bridgeRw.hdg), RV = headingVec(bridgeRw.hdg + 90);
      const along = Math.abs(dx * RU.x + dz * RU.z - bridgeRw.bridgeCrossU);
      const across = Math.abs(dx * RV.x + dz * RV.z);
      if (along >= bridgeRw.bridgeRampHalfLength || across >= bridgeRw.bridgeFadeWidth) return E;
      const smooth = (a, b, v) => {
        const t = clamp((v - a) / (b - a), 0, 1);
        return t * t * (3 - 2 * t);
      };
      const alongK = along <= bridgeRw.bridgeDeckHalfLength
        ? 1
        : 1 - smooth(bridgeRw.bridgeDeckHalfLength, bridgeRw.bridgeRampHalfLength, along);
      const acrossK = across <= bridgeRw.bridgeFullWidth
        ? 1
        : 1 - smooth(bridgeRw.bridgeFullWidth, bridgeRw.bridgeFadeWidth, across);
      return E + bridgeRw.bridgeRise * alongK * acrossK;
    };
    const runwayQuad = (batch, rw, p, hdg, along, across, offset = 0.16, uvScale = 40) => {
      if (rw.overRoad) {
        batch.drapedQuad(p.x, p.z, hdg, along, across,
          (x, z) => bridgeSurfaceY(x, z) + offset,
          Math.min(32, Math.max(8, along / 3)), uvScale);
      } else {
        batch.quad(p.x, p.z, E + offset, hdg, along, across, uvScale);
      }
    };
    const runwayY = (rw, p, offset = 0.5) =>
      (rw.overRoad ? bridgeSurfaceY(p.x, p.z) : E) + offset;
    const onOtherRunway = (x, z, runway) => {
      if (!['intersecting', 'four-intersecting', 'midway'].includes(ap.runwayLayout)) return false;
      for (const other of ap.runways) {
        if (other === runway) continue;
        const dx = x - other.center.x, dz = z - other.center.z;
        const OU = headingVec(other.hdg), OV = headingVec(other.hdg + 90);
        const along = dx * OU.x + dz * OU.z;
        const across = dx * OV.x + dz * OV.z;
        if (Math.abs(along) <= other.len / 2 + 60 && Math.abs(across) <= other.width / 2 + 5) return true;
      }
      return false;
    };

    for (const rw of ap.runways) {
      const c = rw.center;
      const P = rw.point || ((u, v) => W(u, rw.v + v));
      const L = rw.len, Wd = rw.width;
      if (rw.overRoad) {
        asphalt.drapedQuad(c.x, c.z, rw.hdg, L + 120, Wd + 10,
          (x, z) => bridgeSurfaceY(x, z) + 0.12, 32, 40);
      } else {
        asphalt.quad(c.x, c.z, E + 0.12, rw.hdg, L + 120, Wd + 10, 40);
      }
      // Edge markings stop at an intersecting runway's paved area, so
      // the crossing remains one clean, continuous pavement surface.
      for (const s of [-1, 1]) {
        if (['intersecting', 'four-intersecting', 'midway'].includes(ap.runwayLayout)) {
          for (let du = -L / 2; du < L / 2; du += 20) {
            const p = P(du + 10, s * (Wd / 2 - 1.2));
            if (!onOtherRunway(p.x, p.z, rw)) runwayQuad(white, rw, p, rw.hdg, 20.2, 0.9);
          }
        } else {
          const p = P(0, s * (Wd / 2 - 1.2));
          runwayQuad(white, rw, p, rw.hdg, L, 0.9);
        }
      }
      // per end markings
      rw.ends.forEach((end, ei) => {
        const dir = ei === 0 ? 1 : -1; // +u for end 0
        const uT = end.u; // threshold u
        const at = (du, dv) => P(uT + dir * du, dir * dv);
        // threshold piano keys
        const nStripes = Wd >= 60 ? 16 : Wd >= 45 ? 12 : 8;
        const span = Wd - 6;
        for (let i = 0; i < nStripes; i++) {
          const dv = -span / 2 + (i + 0.5) * (span / nStripes) + (i >= nStripes / 2 ? 1.5 : -1.5);
          const p = at(6 + 15, dv * 0.92);
          runwayQuad(white, rw, p, end.hdg, 30, 1.8);
        }
        // threshold bar
        { const p = at(2, 0); runwayQuad(white, rw, p, end.hdg, 1.8, Wd - 2); }
        // designation
        { const p = at(62, 0); const m = new THREE.Mesh(new THREE.PlaneGeometry(9, 18).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: numberTex(end.name), transparent: true, roughness: 0.7, depthWrite: false })); m.rotation.y = -end.hdg * DEG; m.position.set(p.x, runwayY(rw, p, 0.17), p.z); m.receiveShadow = true; g.add(m); }
        // aiming point
        for (const s of [-1, 1]) { const p = at(400, s * (Wd >= 45 ? 10 : 7)); runwayQuad(white, rw, p, end.hdg, 50, Wd >= 45 ? 9 : 6); }
        // touchdown zone bars
        const tdz = [[150, 3], [300, 2], [450, 2], [600, 1], [750, 1], [900, 1]];
        for (const [du, n] of tdz) {
          if (du === 450 && L < 2400) continue;
          for (const s of [-1, 1]) for (let k = 0; k < n; k++) {
            const p = at(du, s * (Wd >= 45 ? 9 + k * 3 : 6 + k * 2.4));
            runwayQuad(white, rw, p, end.hdg, 22, 1.8);
          }
        }
        // rubber deposits in touchdown zone
        for (let k = 0; k < 14; k++) { const p = at(260 + k * 32 + Math.random() * 20, (Math.random() - 0.5) * 10); runwayQuad(rubber, rw, p, end.hdg, 30 + Math.random() * 40, 3 + Math.random() * 6, 0.14); }
        // Standard approach-light system.
        const appLen = hub ? 900 : ap.size === 'regional' ? 720 : 420;
        for (let d = 30; d <= appLen; d += 30) {
          const p = at(-d, 0);
          const bar = d % 300 === 0 ? 5 : 2;
          for (let b = -bar; b <= bar; b++) { const q = at(-d, b * 1.2); lights.add(q.x, runwayY(rw, q, 1.5 + d * 0.004), q.z, WHITE); }
          if (d > 300 && hub) lights.add(p.x, runwayY(rw, p, 2 + d * 0.004), p.z, WHITE, (appLen - d) / appLen * 0.95 + 0.02);
        }

        // Airport-specific approach environments get an extended, terrain-following
        // light gantry line: offshore structures for coasts/islands, and low approach
        // gantries for urban, valley, forest and mountain corridors. Terrain stays untouched.
        const specialApproaches = new Set([
          'beach', 'lagoon', 'harbor', 'reef', 'atoll', 'bay', 'coast', 'coastal',
          'lake', 'cliff', 'mountain', 'mesa', 'valley', 'forest', 'jungle', 'urban',
        ]);
        const scenicLength = ap.approachLength || 0;
        if (ei === (ap.approachEnd ?? 0) && specialApproaches.has(ap.approachFeature) && scenicLength > appLen + 120) {
          const stationDs = [];
          for (let d = appLen + 120; d <= scenicLength; d += 160) stationDs.push(d);
          if (stationDs.length) {
            const postGeo = new THREE.CylinderGeometry(0.2, 0.28, 4.6, 6);
            const barGeo = new THREE.BoxGeometry(ap.approachFeature === 'harbor' ? 28 : 24, 0.35, 1.2);
            const posts = new THREE.InstancedMesh(postGeo, this.mats.metal, stationDs.length * 2);
            const bars = new THREE.InstancedMesh(barGeo, this.mats.concrete, stationDs.length);
            const transform = new THREE.Object3D();
            let postIndex = 0;
            stationDs.forEach((d) => {
              const p = at(-d, 0);
              const baseY = Math.max(0, heightAt(p.x, p.z));
              for (const side of [-1, 1]) {
                const q = at(-d, side * 8);
                const legBase = Math.max(0, heightAt(q.x, q.z));
                transform.position.set(q.x, legBase + 2.3, q.z);
                transform.rotation.set(0, 0, 0);
                transform.scale.set(1, 1, 1);
                transform.updateMatrix();
                posts.setMatrixAt(postIndex++, transform.matrix);
              }
              transform.position.set(p.x, baseY + 4.35, p.z);
              transform.rotation.set(0, -end.hdg * DEG, 0);
              transform.scale.set(1, 1, 1);
              transform.updateMatrix();
              bars.setMatrixAt(stationDs.indexOf(d), transform.matrix);
              for (const lateral of [-10, 0, 10]) {
                const q = at(-d, lateral);
                const color = ap.approachFeature === 'harbor' && lateral === 0 ? YEL : WHITE;
                lights.add(q.x, baseY + 4.85, q.z, color);
              }
            });
            posts.instanceMatrix.needsUpdate = true;
            bars.instanceMatrix.needsUpdate = true;
            posts.computeBoundingSphere();
            bars.computeBoundingSphere();
            posts.castShadow = true;
            posts.receiveShadow = true;
            g.add(posts, bars);
          }
        }
        // crossbar at 300m
        for (let b = -14; b <= 14; b++) { const q = at(-300, b * 1.5); lights.add(q.x, runwayY(rw, q, 2.6), q.z, WHITE); }
        // threshold lights green, end red
        for (let b = -Wd / 2; b <= Wd / 2; b += 3) {
          const q = at(-1, b); lights.add(q.x, runwayY(rw, q, 0.5), q.z, GRN);
        }
        // PAPI on left side, 300m from threshold
        const papi = [];
        for (let k = 0; k < 4; k++) {
          const p = at(320, -(Wd / 2 + 15 + k * 9));
          const box = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.9, 1.6), this.mats.dark);
          box.position.set(p.x, runwayY(rw, p, 0.45), p.z); box.rotation.y = -end.hdg * DEG; g.add(box);
          papi.push({ x: p.x, y: runwayY(rw, p, 1.1), z: p.z, idx: lights.p.length / 3 });
          lights.add(p.x, runwayY(rw, p, 1.1), p.z, WHITE);
        }
        this.papis.push({ ap, end, lights: papi, angles: [3.5, 3.17, 2.83, 2.5], thr: end.thr, elev: E });
      });
      // runway end red lights (opposite thresholds)
      rw.ends.forEach((end) => {
        const dirU = headingVec(end.hdg), dirV = headingVec(end.hdg + 90);
        for (let b = -Wd / 2; b <= Wd / 2; b += 3) lights.add(end.far.x + dirU.x * 1 + dirV.x * b, runwayY(rw, end.far, 0.5), end.far.z + dirU.z * 1 + dirV.z * b, RED);
      });
      // Soft runway wash; do not place a second runway's light pools
      // over the crossing runway pavement.
      for (let du = -L / 2 + 40; du <= L / 2 - 40; du += 80) {
        const p = P(du, 0);
        if (!onOtherRunway(p.x, p.z, rw)) pools.add(p.x, runwayY(rw, p, 0.22), p.z, Wd * 0.55, LED, 0.16, 1.6, rw.hdg);
      }
      // threshold / end bars glow
      for (const end of rw.ends) { pools.add(end.thr.x, runwayY(rw, end.thr, 0.22), end.thr.z, Wd * 0.6, GRN, 0.35, 0.5, end.hdg); }
      // Centerline dashes are interrupted inside the crossing runway's
      // paved footprint instead of drawing two sets of paint over each other.
      for (let du = -L / 2 + 120; du < L / 2 - 120; du += 60) {
        const p = P(du + 18, 0);
        if (!onOtherRunway(p.x, p.z, rw)) runwayQuad(white, rw, p, rw.hdg, 36, 0.9);
      }
      for (let du = -L / 2 + 8; du <= L / 2 - 8; du += hub ? 15 : 60) {
        const p = P(du, 0);
        // edge lights every 60m, last 600 yellow
        if (Math.abs(Math.round(du) % 60) < 15.1) {
          for (const s of [-1, 1]) {
            const q = P(du, s * (Wd / 2 + 2));
            const nearEnd = Math.min(du + L / 2, L / 2 - du) < 600;
            if (!onOtherRunway(q.x, q.z, rw)) lights.add(q.x, runwayY(rw, q, 0.6), q.z, nearEnd ? YEL : WHITE);
            const qp = P(du, s * (Wd / 2 - 3));
            if (!onOtherRunway(qp.x, qp.z, rw)) pools.add(qp.x, runwayY(rw, qp, 0.22), qp.z, 9, nearEnd ? YEL : WHITE, 0.55, 2.2, rw.hdg);
          }
        }
        if (hub) {
          const toEnd = Math.min(du + L / 2, L / 2 - du);
          const col = toEnd < 300 ? RED : toEnd < 900 ? ((Math.round(du / 15) % 2) ? RED : WHITE) : WHITE;
          lights.add(p.x, runwayY(rw, p, 0.25), p.z, col);
        }
      }
    }

    const twyW = (hub || ap.superHeavyCapable) ? 25 : 18;
    // Westhaven's dedicated road passes beneath the raised secondary runway
    // and its parallel taxi lane, then curves around the end of the main runway.
    if (bridgeRw) {
      const bridgeTaxiLocalV = bridgeRw.width / 2 + 165;
      const roadControls = [
        [bridgeRw.bridgeCrossU, -3600],
        [bridgeRw.bridgeCrossU, -2050],
        [bridgeRw.bridgeCrossU, bridgeRw.v - 100],
        [bridgeRw.bridgeCrossU, bridgeRw.v],
        [bridgeRw.bridgeCrossU, bridgeRw.v + 80],
        [bridgeRw.bridgeCrossU, bridgeRw.v + bridgeTaxiLocalV],
        [bridgeRw.bridgeCrossU, -1450],
        [bridgeRw.bridgeCrossU, -1380],
        [-360, -1000], [-900, -570], [-1500, -300],
        [-1810, 80], [-1900, 700], [-1900, 1750],
      ].map(([u, v]) => {
        const p = W(u, v);
        return new THREE.Vector3(p.x, heightAt(p.x, p.z) + 0.18, p.z);
      });
      const roadCurve = new THREE.CatmullRomCurve3(roadControls, false, 'centripetal');
      const roadPts = roadCurve.getPoints(320);
      for (let i = 0; i < roadPts.length - 1; i++) {
        const a = roadPts[i], b = roadPts[i + 1];
        bridgeRoad.drapedSegment(a.x, a.z, b.x, b.z, (x, z) => heightAt(x, z) + 0.18, 18, 28, 42);
        const tangent = new THREE.Vector2(b.x - a.x, b.z - a.z).normalize();
        const nx = -tangent.y, nz = tangent.x;
        for (const side of [-1, 1]) {
          white.drapedSegment(
            a.x + nx * side * 8.35, a.z + nz * side * 8.35,
            b.x + nx * side * 8.35, b.z + nz * side * 8.35,
            (x, z) => heightAt(x, z) + 0.22, 0.32, 22, 30
          );
        }
      }
      // Broken double-yellow centerline follows the curved road by arc length.
      const roadLength = roadCurve.getLength();
      for (let d = 10; d < roadLength - 8; d += 25) {
        const p0 = roadCurve.getPointAt(d / roadLength);
        const p1 = roadCurve.getPointAt(Math.min(1, (d + 9) / roadLength));
        const tangent = new THREE.Vector2(p1.x - p0.x, p1.z - p0.z).normalize();
        const nx = -tangent.y, nz = tangent.x;
        for (const side of [-1, 1]) yellow.drapedSegment(
          p0.x + nx * side * 0.45, p0.z + nz * side * 0.45,
          p1.x + nx * side * 0.45, p1.z + nz * side * 0.45,
          (x, z) => heightAt(x, z) + 0.23, 0.22, 8, 18
        );
      }

      // Short concrete spans carry the runway and parallel taxiway over the road.
      // Piers sit outside the 18 m carriageway, preserving a clear vehicle lane.
      const addRoadBridgeSpan = (vCenter, spanV) => {
        const center = bridgeRw.point(bridgeRw.bridgeCrossU, vCenter);
        const beam = new THREE.Mesh(
          new THREE.BoxGeometry(spanV, 1.3, 32),
          this.mats.concrete
        );
        const deckTop = surfaceAt(center.x, center.z).h;
        beam.position.set(center.x, deckTop - 0.65, center.z);
        beam.rotation.y = -ap.H * DEG;
        beam.castShadow = true; beam.receiveShadow = true; g.add(beam);
        const pierH = Math.max(1, deckTop - E - 1.45);
        for (const u of [-14, 14]) for (const vSide of [-1, 1]) {
          const p = bridgeRw.point(bridgeRw.bridgeCrossU + u, vCenter + vSide * (spanV / 2 + 4));
          const pier = new THREE.Mesh(
            new THREE.BoxGeometry(7, pierH, 7),
            this.mats.concrete
          );
          pier.position.set(p.x, E + 0.15 + pierH / 2, p.z);
          pier.castShadow = true; pier.receiveShadow = true; g.add(pier);
        }
      };
      const bridgeTaxiMainV = bridgeRw.v + bridgeTaxiLocalV;
      addRoadBridgeSpan(0, bridgeRw.width + 16);
      addRoadBridgeSpan(bridgeTaxiLocalV, twyW + 16);

      // Concrete portal walls contain the raised embankment on either side
      // of the lower road. They run parallel to the road and leave its full
      // 18 m carriageway unobstructed.
      const portalParts = [];
      for (const side of [-1, 1]) {
        for (let across = -bridgeRw.bridgeFadeWidth + 20; across <= bridgeRw.bridgeFadeWidth - 20; across += 40) {
          const p = bridgeRw.point(bridgeRw.bridgeCrossU + side * 24, across);
          const top = bridgeDeckAt(p.x, p.z);
          const h = top - E;
          if (h > 0.65) portalParts.push({ p, h });
        }
      }
      if (portalParts.length) {
        const portalMesh = new THREE.InstancedMesh(
          new THREE.BoxGeometry(42, 1, 1),
          this.mats.concrete,
          portalParts.length
        );
        const portalTransform = new THREE.Object3D();
        portalParts.forEach(({ p, h }, i) => {
          portalTransform.position.set(p.x, E + h / 2, p.z);
          portalTransform.rotation.set(0, -bridgeRw.hdg * DEG, 0);
          portalTransform.scale.set(1, h, 1);
          portalTransform.updateMatrix();
          portalMesh.setMatrixAt(i, portalTransform.matrix);
        });
        portalMesh.instanceMatrix.needsUpdate = true;
        portalMesh.castShadow = true; portalMesh.receiveShadow = true;
        g.add(portalMesh);
      }

      // Retaining walls follow the same height profile along the raised
      // runway and taxiway. An opening around the road crossing leaves the portal clear.
      const wallParts = [];
      const collectRampWalls = (vCenter, halfWidth) => {
        for (const side of [-1, 1]) {
          const v = vCenter + side * (halfWidth + 3);
          for (let u = bridgeRw.bridgeCrossU - bridgeRw.bridgeRampHalfLength + 40; u <= bridgeRw.bridgeCrossU + bridgeRw.bridgeRampHalfLength - 40; u += 40) {
            if (Math.abs(u - bridgeRw.bridgeCrossU) < 40) continue;
            const p = W(u, v);
            const h = bridgeDeckAt(p.x, p.z) - E;
            if (h > 0.65) wallParts.push({ p, h });
          }
        }
      };
      collectRampWalls(bridgeRw.v, bridgeRw.width / 2 + 5);
      collectRampWalls(bridgeTaxiMainV, twyW / 2 + 5);
      if (wallParts.length) {
        const wallMesh = new THREE.InstancedMesh(
          new THREE.BoxGeometry(1, 1, 1),
          this.mats.concrete,
          wallParts.length
        );
        const wallTransform = new THREE.Object3D();
        wallParts.forEach(({ p, h }, i) => {
          wallTransform.position.set(p.x, E + h / 2, p.z);
          wallTransform.rotation.set(0, -ap.H * DEG, 0);
          wallTransform.scale.set(2, h, 42);
          wallTransform.updateMatrix();
          wallMesh.setMatrixAt(i, wallTransform.matrix);
        });
        wallMesh.instanceMatrix.needsUpdate = true;
        wallMesh.castShadow = true; wallMesh.receiveShadow = true;
        g.add(wallMesh);
      }

      // Give every raised runway-to-hold and hold-to-taxi connector a visible
      // concrete support bent. Multiple bents under the longer taxi links prevent
      // the exits from appearing to float between the runway and parallel taxiway.
      const supportPoints = [];
      const supportBeams = [];
      for (const edge of ap.edges) {
        if (edge.kind !== 'conn' || edge.bridgeTransition) continue;
        const a = ap.nodes[edge.a], b = ap.nodes[edge.b];
        if (a.rwy !== bridgeRw.id || b.rwy !== bridgeRw.id) continue;
        if (!((a.kind === 'runway' && b.kind === 'hold') ||
              (b.kind === 'runway' && a.kind === 'hold') ||
              (a.kind === 'hold' && b.kind === 'twy') ||
              (b.kind === 'hold' && a.kind === 'twy'))) continue;

        const length = Math.hypot(b.x - a.x, b.z - a.z) || 1;
        const tx = (b.x - a.x) / length, tz = (b.z - a.z) / length;
        const nx = -tz, nz = tx;
        const beamAngle = Math.atan2(-nz, nx);
        for (let d = 24; d < length - 8; d += 42) {
          const t = d / length;
          const x = a.x + (b.x - a.x) * t;
          const z = a.z + (b.z - a.z) * t;
          const deckTop = surfaceAt(x, z).h;
          const pierH = deckTop - E - 1.5;
          if (pierH < 1.4) continue;
          supportBeams.push({ x, z, y: deckTop - 0.7, angle: beamAngle });
          for (const side of [-1, 1]) supportPoints.push({
            x: x + nx * side * 12,
            z: z + nz * side * 12,
            h: pierH,
          });
        }
      }
      if (supportBeams.length) {
        const beamMesh = new THREE.InstancedMesh(
          new THREE.BoxGeometry(34, 1.4, 8), this.mats.concrete, supportBeams.length
        );
        const transform = new THREE.Object3D();
        supportBeams.forEach((item, i) => {
          transform.position.set(item.x, item.y, item.z);
          transform.rotation.set(0, item.angle, 0);
          transform.scale.set(1, 1, 1);
          transform.updateMatrix();
          beamMesh.setMatrixAt(i, transform.matrix);
        });
        beamMesh.instanceMatrix.needsUpdate = true;
        beamMesh.computeBoundingSphere();
        beamMesh.castShadow = true; beamMesh.receiveShadow = true;
        g.add(beamMesh);

        const pierMesh = new THREE.InstancedMesh(
          new THREE.BoxGeometry(5.5, 1, 5.5), this.mats.concrete, supportPoints.length
        );
        supportPoints.forEach((item, i) => {
          transform.position.set(item.x, E + 0.15 + item.h / 2, item.z);
          transform.rotation.set(0, 0, 0);
          transform.scale.set(1, item.h, 1);
          transform.updateMatrix();
          pierMesh.setMatrixAt(i, transform.matrix);
        });
        pierMesh.instanceMatrix.needsUpdate = true;
        pierMesh.computeBoundingSphere();
        pierMesh.castShadow = true; pierMesh.receiveShadow = true;
        g.add(pierMesh);
      }
    }

    // taxiways from graph edges. Bridge-runway connectors and their parallel
    // taxi lane are draped over the same shallow profile as the runway.
    let edgeBuildCount = 0;
    for (const e of ap.edges) {
      if (e.kind === 'runway') continue;
      const a = ap.nodes[e.a], b = ap.nodes[e.b];
      const w = e.kind === 'stand' ? 0 : Math.max(twyW, Number(e.width) || 0);
      const bridgeEdge = !!bridgeRw && (
        (a.rwy === bridgeRw.id && b.rwy === bridgeRw.id) || e.bridgeTransition
      );
      const edgeY = (x, z) => bridgeEdge ? surfaceAt(x, z).h : E;
      if (w > 0) {
        if (bridgeEdge) taxi.drapedSegment(a.x, a.z, b.x, b.z, (x, z) => edgeY(x, z) + 0.1, w, 28, 40);
        else taxi.segment(a.x, a.z, b.x, b.z, E + 0.1, w, 40);
      }
      // yellow centerline
      if (bridgeEdge) yellow.drapedSegment(a.x, a.z, b.x, b.z, (x, z) => edgeY(x, z) + 0.15, 0.35, 24);
      else yellow.segment(a.x, a.z, b.x, b.z, E + 0.15, 0.35);
      // centerline lights green
      const L = Math.hypot(b.x - a.x, b.z - a.z);
      if (e.kind !== 'stand') for (let d = 15; d < L - 10; d += 30) {
        const t = d / L, x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
        lights.add(x, edgeY(x, z) + 0.25, z, TGRN);
        pools.add(x, edgeY(x, z) + 0.21, z, 5, TGRN, 0.4);
      }
      if (w > 0) {
        const hd = wrap360(Math.atan2(b.x - a.x, -(b.z - a.z)) / DEG);
        for (let d = 0; d < L; d += 40) {
          const t = (d + 20) / L; if (t > 1) break;
          const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
          pools.add(x, edgeY(x, z) + 0.2, z, w * 0.62, SODIUM, 0.2, 1.3, hd);
        }
      }
      // edge lights blue
      if (w > 0) {
        const tx = (b.x - a.x) / L, tz = (b.z - a.z) / L;
        for (let d = 20; d < L - 15; d += 50) for (const s of [-1, 1]) {
          const t = d / L;
          const lx = a.x + (b.x - a.x) * t - tz * s * (w / 2 + 1);
          const lz = a.z + (b.z - a.z) * t + tx * s * (w / 2 + 1);
          lights.add(lx, edgeY(lx, lz) + 0.4, lz, BLU);
          const px = a.x + (b.x - a.x) * t - tz * s * (w / 2 - 0.5);
          const pz = a.z + (b.z - a.z) * t + tx * s * (w / 2 - 0.5);
          pools.add(px, edgeY(px, pz) + 0.21, pz, 4.5, BLU, 0.5);
        }
      }
      if (++edgeBuildCount % 4 === 0) await yieldAirportFrame();
    }
    await yieldAirportFrame();
    let nodeBuildCount = 0;
    for (const n of ap.nodes) {
      const nodeOnBridge = !!bridgeRw && n.rwy === bridgeRw.id;
      const nodeY = nodeOnBridge ? surfaceAt(n.x, n.z).h : E;
      if (n.kind === 'twy' || n.kind === 'hold' || n.kind === 'lane')
        taxi.disc(n.x, n.z, nodeY + 0.1, twyW / 2 + (n.kind === 'lane' ? 1.5 : 7), 40);
      if (n.kind === 'hold') {
        // hold-short bars (2 solid + 2 dashed) and stop bar lights
        const rw = ap.runways.find((r) => r.id === n.rwy);
        const toRw = -1;
        for (let k = 0; k < 4; k++) {
          const p = rw.point ? rw.point(n.u, n.v + toRw * (k * 0.9 - 1.5)) : W(n.u, n.v + toRw * (k * 0.9 - 1.5));
          if (k < 2) {
            if (rw.overRoad) yellow.drapedQuad(p.x, p.z, rw.hdg, twyW, 0.3, (x, z) => surfaceAt(x, z).h + 0.16, 8, 40);
            else yellow.quad(p.x, p.z, E + 0.16, rw.hdg, twyW, 0.3);
          } else for (let s = -twyW / 2; s < twyW / 2; s += 2.6) {
            const q = rw.point ? rw.point(n.u + s + 0.7, n.v + toRw * (k * 0.9 - 1.5)) : W(n.u + s + 0.7, n.v + toRw * (k * 0.9 - 1.5));
            if (rw.overRoad) yellow.drapedQuad(q.x, q.z, rw.hdg, 1.4, 0.3, (x, z) => surfaceAt(x, z).h + 0.16, 8, 40);
            else yellow.quad(q.x, q.z, E + 0.16, rw.hdg, 1.4, 0.3);
          }
        }
        const stopBarIndices = [];
        for (let s = -twyW / 2; s <= twyW / 2; s += 3) {
          const q = rw.point ? rw.point(n.u + s, n.v - toRw * 2.5) : W(n.u + s, n.v - toRw * 2.5);
          stopBarIndices.push(lights.add(q.x, (rw.overRoad ? surfaceAt(q.x, q.z).h : E) + 0.3, q.z, RED));
        }
        stopBarEntries.push({ nodeId: n.id, indices: stopBarIndices });
      }
      if (++nodeBuildCount % 28 === 0) await yieldAirportFrame();
    }

    // Separate concrete aprons for passenger gates, remote stands and the freight ramp.
    const zones = ap.apronZones || [{ kind: 'terminal', gates: ap.gates, laneOff: ap.laneOff, noseOff: ap.noseOff, faceOff: ap.faceOff }];
    for (const zone of zones) {
      if (!zone.gates.length) continue;
      if (zone.fingerPier) {
        const centerU = zone.pierCenterU;
        const halfWidth = zone.pierWidth / 2;
        const maxSideOffset = Math.max(...zone.gates.map((gt) => Math.abs((gt.laneOff ?? gt.u) - centerU))) + 32;
        const v0 = Number.isFinite(zone.v0) ? zone.v0 : ap.twyOff + 14;
        const v1 = zone.pierBackV + 72;
        const p = W(centerU, (v0 + v1) / 2);
        conc.quad(p.x, p.z, E + 0.09, ap.H, halfWidth * 2 + maxSideOffset * 2, v1 - v0, 20);
        // Longitudinal lead-in and service markings run parallel to both pier sides.
        for (const side of [-1, 1]) {
          const laneU = centerU + side * (halfWidth + (hub ? 58 + 44 + 72 : 48 + 32 + 58));
          const q = W(laneU, (v0 + v1) / 2);
          white.quad(q.x, q.z, E + 0.15, ap.H, 0.28, v1 - v0);
          const edge = W(centerU + side * (halfWidth + 8), (v0 + v1) / 2);
          white.quad(edge.x, edge.z, E + 0.15, ap.H, 0.22, v1 - v0);
          for (const gate of zone.gates.filter((gt) => gt.concourseSide === side)) {
            const stand = W(gate.u, gate.v);
            white.quad(stand.x, stand.z, E + 0.16, ap.H + 90, 0.35, 22);
          }
        }
        for (let v = v0 + 35; v <= v1 - 35; v += 90) {
          const pm = W(centerU, v);
          pools.add(pm.x, E + 0.2, pm.z, 62, SODIUM, 0.3, 1.0, ap.H);
        }
        await yieldAirportFrame();
        continue;
      }
      const uValues = zone.gates.map((gt) => gt.u);
      const umin = Math.min(...uValues) - (zone.kind === 'cargo' ? 70 : 55);
      const umax = Math.max(...uValues) + (zone.kind === 'cargo' ? 70 : 55);
      const v0 = Number.isFinite(zone.v0) ? zone.v0 : ap.twyOff + 14;
      const v1 = zone.faceOff + 2;
      const p = W((umin + umax) / 2, (v0 + v1) / 2);
      conc.quad(p.x, p.z, E + 0.09, ap.H, umax - umin, v1 - v0, 20);
      for (let k = -1; k <= 1; k += 2) {
        const q = W((umin + umax) / 2, zone.faceOff - 6 + k * 4);
        white.quad(q.x, q.z, E + 0.15, ap.H, umax - umin, 0.25);
      }
      for (let u = umin + 40; u <= umax - 40; u += zone.kind === 'terminal' && hub ? 120 : 100) {
        const pm = W(u, (zone.laneOff + zone.faceOff) / 2);
        pools.add(pm.x, E + 0.2, pm.z, 62, SODIUM, 0.3, 1.0, ap.H);
      }
      await yieldAirportFrame();
    }
    // Terminal frontage glow follows the actual pier wall, not the old row-gate frame.
    for (const gt of ap.gates.filter((gate) => gate.apron === 'terminal')) {
      const p = gt.concourseSide != null
        ? W(gt.pierCenterU + gt.concourseSide * gt.pierWidth / 2, gt.v)
        : W(gt.u, (gt.faceOff ?? ap.faceOff) - 10);
      pools.add(p.x, E + 0.2, p.z, 34, [1, 0.88, 0.66], 0.4, 1.0, ap.H);
    }
    // stand markings
    let gateBuildCount = 0;
    for (const gt of ap.gates) {
      const ln = ap.nodes[gt.laneNode];
      if (gt.concourseSide != null) {
        // Finger-pier gates use U for the aircraft's nose-in axis and V for
        // the gate's position along the pier. Draw the lead-in on that frame.
        const laneU = gt.laneOff;
        const stopU = gt.u;
        const side = gt.concourseSide;
        const lead = W((laneU + stopU) / 2, gt.v);
        yellow.quad(lead.x, lead.z, E + 0.16, gt.hdg, Math.abs(stopU - laneU), 0.35);
        const stop = W(stopU, gt.v);
        yellow.quad(stop.x, stop.z, E + 0.16, gt.hdg, 0.4, 5.5);
        const half = (gt.maxSpan || 44) / 2;
        for (const s of [-1, 1]) {
          const edge = W(stopU - side * 5, gt.v + s * half);
          white.quad(edge.x, edge.z, E + 0.15, gt.hdg, 12, 0.25);
        }
        const mast = W(stopU - side * 8, gt.v + half + 4);
        this.addMast(g, mast.x, E, mast.z, lights);
        const pc = W((laneU + stopU) / 2, gt.v);
        pools.add(pc.x, E + 0.2, pc.z, half * 1.25, LED, 0.42, 1.0, gt.hdg);
        const pl = W(laneU, gt.v);
        pools.add(pl.x, E + 0.2, pl.z, half * 1.1, SODIUM, 0.26, 1.0, gt.hdg);
        const wallU = gt.pierCenterU + side * gt.pierWidth / 2;
        const signPos = W(wallU, gt.v);
        const sign = new THREE.Mesh(new THREE.PlaneGeometry(4, 2), new THREE.MeshBasicMaterial({ map: numberTexSign(gt.id), toneMapped: false }));
        sign.position.set(signPos.x, E + 9, signPos.z);
        sign.rotation.y = -gt.hdg * DEG;
        g.add(sign);
        if (++gateBuildCount % 14 === 0) await yieldAirportFrame();
        continue;
      }
      const laneV = gt.laneOff ?? ap.laneOff;
      const stopV = gt.noseOff ?? ap.noseOff;
      const faceV = gt.faceOff ?? ap.faceOff;
      const lead = W(gt.u, (laneV + stopV) / 2);
      yellow.quad(lead.x, lead.z, E + 0.16, gt.hdg, stopV - laneV, 0.35);
      // stop bars for several types
      for (const [dv, w] of [[0, 4], [-4, 3], [-8, 3]]) { const p = W(gt.u, stopV + dv); yellow.quad(p.x, p.z, E + 0.16, gt.hdg, 0.4, w); }
      // stand safety lines follow the stand's own apron depth.
      const half = (gt.maxSpan || (hub || gt.cargo ? 76 : ap.size === 'regional' ? 56 : 46)) / 2;
      for (const s of [-1, 1]) { const p = W(gt.u + s * half, (laneV + 30 + faceV) / 2); white.quad(p.x, p.z, E + 0.15, gt.hdg, faceV - laneV - 30, 0.25); }
      // stand flood lights (masts) between stands
      const mast = W(gt.u + half, faceV - 3);
      this.addMast(g, mast.x, E, mast.z, lights);
      const pc = W(gt.u, (laneV + faceV) / 2);
      pools.add(pc.x, E + 0.2, pc.z, half * 1.25, LED, 0.42, 1.0, gt.hdg);
      const pl = W(gt.u + half * 0.5, laneV + 4);
      pools.add(pl.x, E + 0.2, pl.z, half * 1.1, SODIUM, 0.26, 1.0, gt.hdg);
      // stand number sign
      const sp = W(gt.u, faceV + 0.2);
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(4, 2), new THREE.MeshBasicMaterial({ map: numberTexSign(gt.id), toneMapped: false }));
      sign.position.set(sp.x, E + 9, sp.z); sign.rotation.y = -gt.hdg * DEG; g.add(sign);

      // A remote-stand pad is placed directly beneath the AI parking origin and full aircraft
      // footprint. The main apron slab remains, but this dedicated pad guarantees coverage even
      // at the outermost bus stands where the taxi-lane apron is far from the aircraft CG.
      if (gt.remote) {
        const padCenter = W(gt.u, stopV - 48);
        const padGeo = new THREE.PlaneGeometry(136, (gt.maxSpan || 76) + 32);
        padGeo.rotateX(-Math.PI / 2);
        const pad = new THREE.Mesh(padGeo, this.mats.concrete);
        pad.position.set(padCenter.x, E + 0.12, padCenter.z);
        pad.rotation.y = -ap.H * DEG;
        pad.receiveShadow = true;
        pad.renderOrder = 1;
        g.add(pad);
      }
      if (++gateBuildCount % 8 === 0) await yieldAirportFrame();
    }

    const mats = this.mats;
    const mA = asphalt.mesh(mats.asphalt), mT = taxi.mesh(mats.taxi), mC = conc.mesh(mats.concrete), mW = white.mesh(mats.white), mY = yellow.mesh(mats.yellow), mR = rubber.mesh(mats.rubber);
    const mBR = bridgeRw ? bridgeRoad.mesh(mats.asphalt) : null;
    mR.renderOrder = 1;
    g.add(mA, mT, mC, mW, mY, mR);
    if (mBR) g.add(mBR);

    // terminal building
    const t = ap.terminal;
    this.addBuilding(g, ap, t.u0, t.u1, t.v0, t.v1, t.height, 'terminal');
    if (ap.remoteBldg) this.addRemoteShelter(g, ap, ap.remoteBldg);
    if (ap.cargoBldg) this.addBuilding(g, ap, ap.cargoBldg.u0, ap.cargoBldg.u1, ap.cargoBldg.v0, ap.cargoBldg.v1, ap.cargoBldg.height, 'cargo');
    // maintenance hangars near runway end
    const hgU = ap.bounds.umin + 260;
    // Keep Sarlo's maintenance buildings on the far side, clear of remote stands.
    const serviceSideV = ap.id === 'SARL' ? -ap.faceOff - 150 : ap.faceOff + 30;
    for (let k = 0; k < (hub ? 3 : 1); k++) this.addHangar(g, ap, hgU + k * 95, serviceSideV, hub ? 85 : 55);
    // control tower
    this.addTower(g, ap.tower.x, E, ap.tower.z, hub ? 70 : ap.size === 'regional' ? 42 : 22, ap.H);
    this.addSpottingArea(g, ap);
    // fuel farm
    for (let k = 0; k < (hub ? 4 : 2); k++) {
      const fuelV = ap.id === 'SARL' ? -ap.faceOff - 90 - Math.floor(k / 2) * 30 : ap.faceOff + 60 + Math.floor(k / 2) * 30;
      const p = W(hgU - 140 + (k % 2) * 30, fuelV);
      const tank = new THREE.Mesh(new THREE.CylinderGeometry(11, 11, 12, 28), mats.wall);
      tank.position.set(p.x, E + 6, p.z); tank.castShadow = true; g.add(tank);
    }
    // windsocks near both thresholds
    for (const end of ap.runways[0].ends) {
      const U = headingVec(end.hdg), V = headingVec(end.hdg + 90);
      const x = end.thr.x + U.x * 300 + V.x * (ap.runways[0].width / 2 + 60), z = end.thr.z + U.z * 300 + V.z * (ap.runways[0].width / 2 + 60);
      this.addWindsock(g, x, E, z);
    }
    const poolMesh = pools.mesh(this.poolMat), lightPts = lights.points(this.lightMat);
    for (const bar of stopBarEntries) this.stopBars.set(`${ap.id}:${bar.nodeId}`, { points: lightPts, indices: bar.indices });
    // split into always-visible surfaces/lights and a detail group (buildings, hangars, props) that is distance culled
    const core = new Set([mA, mT, mC, mW, mY, mR, mBR].filter(Boolean));
    const detail = new THREE.Group(); detail.name = 'detail';
    for (const ch of [...g.children]) if (!core.has(ch)) detail.add(ch);
    g.add(detail, poolMesh, lightPts);
    g.userData = { ap, detail, lights: lightPts, earthAnchor: { x: ap.C.x, y: ap.elev, z: ap.C.z } };
    this.scene.add(g);
    this.groups.set(ap.id, g);
    this._buildingAirports.delete(ap.id);
    this._airportBuildInFlight = false;
    return true;
  }

  addSpottingArea(g, ap) {
    const area = ap.spottingArea;
    if (!area?.position) return;
    const root = new THREE.Group();
    root.name = 'spotting-area-' + ap.id;
    root.position.set(area.position.x, ap.elev, area.position.z);
    root.rotation.y = -ap.H * DEG;
    const length = area.length || 72, depth = area.depth || 34;
    const deck = new THREE.Mesh(new THREE.BoxGeometry(depth, 0.48, length), this.mats.concrete);
    deck.position.y = 0.24; deck.receiveShadow = true; root.add(deck);

    // Three-sided guardrail keeps the runway-facing edge open.
    const addRail = (x1, z1, x2, z2, y) => {
      const dx = x2 - x1, dz = z2 - z1;
      const rail = new THREE.Mesh(new THREE.BoxGeometry(Math.hypot(dx, dz), 0.09, 0.09), this.mats.metal);
      rail.position.set((x1 + x2) / 2, y, (z1 + z2) / 2);
      rail.rotation.y = -Math.atan2(dz, dx); root.add(rail);
    };
    const backX = -depth / 2 + 0.7;
    for (const y of [0.72, 1.32]) {
      addRail(backX, -length / 2, backX, length / 2, y);
      addRail(backX, -length / 2, depth / 2 - 8, -length / 2, y);
      addRail(backX, length / 2, depth / 2 - 8, length / 2, y);
    }
    const postGeo = new THREE.BoxGeometry(0.16, 1.35, 0.16);
    const addPost = (x, z) => {
      const post = new THREE.Mesh(postGeo, this.mats.metal);
      post.position.set(x, 0.92, z); root.add(post);
    };
    for (let z = -length / 2; z <= length / 2 + 0.1; z += 9) addPost(backX, z);
    for (const z of [-length / 2, length / 2]) {
      for (let x = backX; x <= depth / 2 - 8; x += 8) addPost(x, z);
    }

    // Seating and a modest covered rest point.
    const benchGeo = new THREE.BoxGeometry(3.2, 0.34, 13);
    const backGeo = new THREE.BoxGeometry(0.24, 1.0, 13);
    for (const z of [-length * 0.22, length * 0.22]) {
      const seat = new THREE.Mesh(benchGeo, this.mats.dark);
      seat.position.set(-depth * 0.12, 0.85, z); root.add(seat);
      const back = new THREE.Mesh(backGeo, this.mats.dark);
      back.position.set(-depth * 0.12, 1.35, z - 1.35); root.add(back);
    }
    const shelterX = -depth * 0.32;
    const roof = new THREE.Mesh(new THREE.BoxGeometry(9, 0.38, 24), this.mats.dark);
    roof.position.set(shelterX, 3.25, 0); root.add(roof);
    for (const x of [shelterX - 3.8, shelterX + 3.8]) {
      for (const z of [-10.5, 10.5]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.2, 3.1, 0.2), this.mats.metal);
        post.position.set(x, 1.8, z); root.add(post);
      }
    }
    if (!this._spottingSignMaterial) {
      this._spottingSignMaterial = new THREE.MeshBasicMaterial({
        map: signTex('AIRCRAFT VIEWING'), transparent: true,
        toneMapped: false, side: THREE.DoubleSide,
      });
    }
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(18, 2.8), this._spottingSignMaterial);
    sign.position.set(backX + 0.35, 3.9, -length / 2 + 12);
    sign.rotation.y = Math.PI / 2; root.add(sign);
    root.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    g.add(root);
  }

  addRemoteShelter(g, ap, b) {
    const E = ap.elev;
    const len = b.u1 - b.u0, dep = b.v1 - b.v0, h = b.height;
    const c = ap.W((b.u0 + b.u1) / 2, (b.v0 + b.v1) / 2);
    const grp = new THREE.Group();
    grp.position.set(c.x, E, c.z);
    grp.rotation.y = -ap.H * DEG;
    const base = new THREE.Mesh(new THREE.BoxGeometry(dep + 5, 0.8, len + 5), this.mats.concrete);
    base.position.y = 0.4; grp.add(base);
    const glass = new THREE.Mesh(new THREE.BoxGeometry(dep, h - 1.5, len), this.mats.glass);
    glass.position.y = (h - 1.5) / 2 + 0.8; grp.add(glass);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(dep + 10, 1.2, len + 10), this.mats.dark);
    roof.position.y = h; grp.add(roof);
    for (const x of [-dep / 2 - 1, dep / 2 + 1]) {
      for (const z of [-len / 2 + 4, len / 2 - 4]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.8, h, 0.8), this.mats.metal);
        post.position.set(x, h / 2, z); grp.add(post);
      }
    }
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(Math.min(len * 0.8, 70), 5),
      new THREE.MeshBasicMaterial({ map: signTex('REMOTE GATES'), transparent: true, toneMapped: false })
    );
    sign.position.set(-dep / 2 - 0.4, h + 3.5, 0);
    sign.rotation.y = -Math.PI / 2; grp.add(sign);
    const benchMat = this.mats.dark;
    for (const z of [-len * 0.22, len * 0.22]) {
      const bench = new THREE.Mesh(new THREE.BoxGeometry(3, 1, 14), benchMat);
      bench.position.set(dep * 0.12, 1.4, z); grp.add(bench);
    }
    grp.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    g.add(grp);
  }

  addHubTerminal(g, ap, bounds) {
    const E = ap.elev;
    const H = ap.H;
    const shape = ap.terminalShape || bounds.shape || 'pier';
    const gates = ap.gates.filter((gate) => gate.apron === 'terminal');
    const sections = new Map();
    for (const gate of gates) {
      const key = gate.terminalSection >= 0 ? gate.terminalSection : 0;
      if (!sections.has(key)) sections.set(key, []);
      sections.get(key).push(gate);
    }
    const terminalCenterU = Number.isFinite(bounds.centerU) ? bounds.centerU : 0;
    const root = new THREE.Group();
    root.name = `hub-terminal-${ap.id}-${shape}`;
    root.position.set(ap.C.x, E, ap.C.z);
    root.rotation.y = -H * DEG;
    const h = bounds.height || 24;
    const depth = shape === 'cube' ? 190 : shape === 'midway' ? 148 : shape === 'pier' ? 152 : shape === 'cross' ? 132 : shape === 'satellite' ? 124 : 112;
    const wallMats = [this.mats.wall, this.mats.wall, this.mats.roof, this.mats.roof, this.mats.wall, this.mats.wall];

    // Local X points landside (+V); the -X edge is kept clear for jetbridges.
    const addBlock = (uCenter, frontV, dep, width, height, name, options = {}) => {
      const x = frontV + dep / 2;
      const z = -uCenter;
      const body = new THREE.Mesh(new THREE.BoxGeometry(dep, height, width), wallMats);
      body.position.set(x, height / 2, z);
      body.name = name;
      body.castShadow = true; body.receiveShadow = true;
      root.add(body);

      const roof = new THREE.Mesh(
        new THREE.BoxGeometry(dep + (options.overhang || 10), 1.4, width + (options.overhang || 10)),
        options.roofMaterial || this.mats.roof
      );
      roof.position.set(x, height + 0.7, z);
      roof.castShadow = true; roof.receiveShadow = true;
      root.add(roof);

      const facade = this.mats.facade.clone();
      facade.map = this.mats.facade.map.clone();
      facade.map.needsUpdate = true;
      facade.map.repeat.set(Math.max(1, width / 44), Math.max(1, height / 18));
      facade.emissiveMap = this.mats.facade.emissiveMap.clone();
      facade.emissiveMap.needsUpdate = true;
      facade.emissiveMap.repeat.set(Math.max(1, width / 44), Math.max(1, height / 18));
      this.facades = this.facades || [];
      this.facades.push(facade);
      const glass = new THREE.Mesh(new THREE.PlaneGeometry(width - 8, height * 0.74), facade);
      glass.rotation.y = -Math.PI / 2;
      glass.position.set(frontV - 0.08, height * 0.46, z);
      glass.receiveShadow = true;
      root.add(glass);

      const skylight = new THREE.Mesh(
        new THREE.BoxGeometry(Math.max(10, dep * 0.26), 1.0, width * 0.72),
        this.mats.glass
      );
      skylight.position.set(frontV + dep * 0.57, height + 1.55, z);
      root.add(skylight);
      return { backV: frontV + dep, centerU: uCenter, width, depth: dep };
    };

    const modules = [];
    const orderedSections = [...sections.entries()].sort((a, b) => a[0] - b[0]);
    for (const [sectionId, group] of orderedSections) {
      group.sort((a, b) => (a.v ?? 0) - (b.v ?? 0));
      const centerU = group[0].pierCenterU ?? ((Math.min(...group.map((gate) => gate.u)) + Math.max(...group.map((gate) => gate.u))) / 2);
      const frontV = group[0].pierFrontV ?? group.reduce((sum, gate) => sum + gate.faceOff, 0) / group.length;
      const isFingerPier = group[0].pierWidth != null && group[0].pierLength != null;
      let module;
      if (isFingerPier) {
        const pierWidth = group[0].pierWidth;
        const pierLength = group[0].pierLength;
        const pier = new THREE.Mesh(
          new THREE.BoxGeometry(pierLength, h, pierWidth),
          wallMats
        );
        pier.position.set(frontV + pierLength / 2, h / 2, -centerU);
        pier.name = `terminal-${ap.id}-concourse-${sectionId + 1}`;
        pier.castShadow = true; pier.receiveShadow = true;
        root.add(pier);
        const roof = new THREE.Mesh(
          new THREE.BoxGeometry(pierLength + 12, 1.4, pierWidth + 12),
          this.mats.roof
        );
        roof.position.set(frontV + pierLength / 2, h + 0.7, -centerU);
        root.add(roof);
        const sideFacade = this.mats.facade.clone();
        sideFacade.map = this.mats.facade.map.clone();
        sideFacade.map.needsUpdate = true;
        sideFacade.map.repeat.set(Math.max(1, pierLength / 44), Math.max(1, h / 18));
        sideFacade.emissiveMap = this.mats.facade.emissiveMap.clone();
        sideFacade.emissiveMap.needsUpdate = true;
        sideFacade.emissiveMap.repeat.set(Math.max(1, pierLength / 44), Math.max(1, h / 18));
        this.facades = this.facades || [];
        this.facades.push(sideFacade);
        for (const side of [-1, 1]) {
          const windows = new THREE.Mesh(
            new THREE.PlaneGeometry(pierLength - 12, h * 0.68),
            sideFacade
          );
          windows.position.set(frontV + pierLength / 2, h * 0.48, -centerU + side * (pierWidth / 2 + 0.04));
          if (side < 0) windows.rotation.y = Math.PI;
          root.add(windows);
        }
        module = { backV: frontV + pierLength, centerU, width: pierLength, depth: pierWidth };
      } else {
        const minU = group[0].u, maxU = group[group.length - 1].u;
        const legacyWidth = Math.max(78, maxU - minU + 70);
        module = addBlock(centerU, frontV, depth, legacyWidth, h, `terminal-${ap.id}-concourse-${sectionId + 1}`, {
          overhang: shape === 'arc' ? 2 : 10,
        });
      }
      modules.push({ ...module, frontV, sectionId });

      if (shape !== 'midway' || isFingerPier) {
        const concourseSign = new THREE.Mesh(
          new THREE.PlaneGeometry(32, 5),
          new THREE.MeshBasicMaterial({
            map: signTex(`CONCOURSE ${String.fromCharCode(65 + sectionId)}`),
            transparent: true,
            toneMapped: false,
          })
        );
        concourseSign.position.set(frontV - 0.28, h + 5.0, -centerU);
        concourseSign.rotation.y = -Math.PI / 2;
        root.add(concourseSign);
      }

      if (!isFingerPier && shape === 'midway') {
        // Midway's three passenger concourses read as separate gate piers,
        // with a raised glass clerestory and a clear A/B/C identity from above.
        const clerestory = new THREE.Mesh(
          new THREE.BoxGeometry(depth * 0.62, 2.4, width * 0.58),
          this.mats.glass
        );
        clerestory.position.set(frontV + depth * 0.55, h + 2.0, -centerU);
        root.add(clerestory);
        const canopy = new THREE.Mesh(
          new THREE.BoxGeometry(depth + 18, 1.0, width + 14),
          this.mats.roof
        );
        canopy.position.set(frontV + depth * 0.55, h + 3.7, -centerU);
        root.add(canopy);
        const concourseSign = new THREE.Mesh(
          new THREE.PlaneGeometry(34, 5),
          new THREE.MeshBasicMaterial({
            map: signTex(`CONCOURSE ${String.fromCharCode(65 + sectionId)}`),
            transparent: true,
            toneMapped: false,
          })
        );
        concourseSign.position.set(frontV - 0.28, h + 5.0, -centerU);
        concourseSign.rotation.y = -Math.PI / 2;
        root.add(concourseSign);
      } else if (!isFingerPier && shape === 'satellite') {
        const cap = new THREE.Mesh(new THREE.BoxGeometry(depth * 0.74, 1.2, 26), this.mats.dark);
        cap.position.set(frontV + depth * 0.52, h + 2.1, -centerU);
        root.add(cap);
      } else if (!isFingerPier && shape === 'pier') {
        const finger = new THREE.Mesh(new THREE.BoxGeometry(depth + 34, 1.0, 14), this.mats.metal);
        finger.position.set(frontV + depth * 0.58, h + 2.0, -centerU);
        root.add(finger);
      } else if (!isFingerPier && shape === 'arc') {
        const crown = new THREE.Mesh(new THREE.BoxGeometry(depth + 18, 1.2, width + 10), this.mats.roof);
        crown.position.set(frontV + depth * 0.55, h + 2.0, -centerU);
        root.add(crown);
      }
    }

    const maxBack = Math.max(...modules.map((module) => module.backV));
    const terminalLength = bounds.u1 - bounds.u0;
    const coreWidth = shape === 'cube' ? 260 : shape === 'midway' ? 236
      : shape === 'cross' ? 270 : shape === 'satellite' ? 210 : shape === 'ring' ? 250
        : shape === 'multi-block' ? 220 : 190;
    const coreDepth = shape === 'cube' ? 190 : shape === 'midway' ? 132
      : shape === 'cross' ? 112 : shape === 'satellite' ? 96 : shape === 'ring' ? 112 : 96;
    const detachedPlan = shape === 'satellite' || shape === 'multi-block';
    const spineFront = detachedPlan ? maxBack + 285 : maxBack + 20;
    const spineDepth = 26;
    const spineHeight = Math.max(12, h * 0.72);
    // A satellite airport keeps the main terminal separate from its gate
    // satellites; a mega-hub gets multiple independent terminal blocks.
    // Neither layout receives the continuous comb-shaped landside spine.
    if (!detachedPlan) {
      addBlock(terminalCenterU, spineFront, spineDepth, terminalLength, spineHeight,
        `terminal-${ap.id}-landside-spine`, { overhang: 6 });
    }
    const coreFront = detachedPlan ? spineFront : spineFront + spineDepth + 22;

    if (shape === 'satellite') {
      // Each gate pier is a separate satellite. A narrow elevated people-mover
      // connector crosses the open apron to the central landside terminal.
      for (const module of modules) {
        const rearLinkV = module.backV + 5;
        const connectorDepth = Math.max(12, coreFront - rearLinkV);
        const connector = new THREE.Mesh(
          new THREE.BoxGeometry(connectorDepth, 5.2, 12),
          this.mats.glass
        );
        connector.position.set(rearLinkV + connectorDepth / 2, 11.5, -module.centerU);
        connector.name = `terminal-${ap.id}-satellite-transit-${module.sectionId + 1}`;
        root.add(connector);
        const roof = new THREE.Mesh(
          new THREE.BoxGeometry(connectorDepth + 3, 0.8, 15),
          this.mats.roof
        );
        roof.position.set(rearLinkV + connectorDepth / 2, 14.4, -module.centerU);
        root.add(roof);
      }
      addBlock(terminalCenterU, coreFront, coreDepth, coreWidth, h + 6,
        `terminal-${ap.id}-central-terminal`, { overhang: 18 });
    } else if (shape === 'multi-block') {
      // Two or more detached landside terminal buildings serve separate
      // concourse groups. This creates a real multi-terminal footprint rather
      // than attaching every concourse to one long block.
      const groups = [];
      for (let i = 0; i < modules.length; i += 2) groups.push(modules.slice(i, i + 2));
      for (let i = 0; i < groups.length; i++) {
        const group = groups[i];
        const centerU = group.reduce((sum, module) => sum + module.centerU, 0) / group.length;
        const spanU = Math.max(...group.map((module) => module.centerU)) - Math.min(...group.map((module) => module.centerU));
        const width = Math.max(190, spanU + group.reduce((sum, module) => sum + module.width, 0) + 90);
        addBlock(centerU, coreFront, coreDepth + 28, width, h + 5,
          `terminal-${ap.id}-terminal-block-${i + 1}`, { overhang: 18 });
        for (const module of group) {
          const rearLinkV = module.backV + 4;
          const connectorDepth = Math.max(10, coreFront - rearLinkV);
          const connector = new THREE.Mesh(
            new THREE.BoxGeometry(connectorDepth, 5.4, 14),
            this.mats.glass
          );
          connector.position.set(rearLinkV + connectorDepth / 2, 9.5, -module.centerU);
          connector.name = `terminal-${ap.id}-block-link-${module.sectionId + 1}`;
          root.add(connector);
          const roof = new THREE.Mesh(
            new THREE.BoxGeometry(connectorDepth + 3, 0.8, 17),
            this.mats.roof
          );
          roof.position.set(rearLinkV + connectorDepth / 2, 12.4, -module.centerU);
          root.add(roof);
        }
      }
    } else {
      // Conventional linear and Midway-like piers retain a short spine.
      for (const module of modules) {
        const rearLinkV = module.backV + 2;
        const connectorDepth = Math.max(8, spineFront - rearLinkV);
        const connector = new THREE.Mesh(
          new THREE.BoxGeometry(connectorDepth, 6.2, 20),
          this.mats.glass
        );
        connector.position.set(rearLinkV + connectorDepth / 2, 7.2, -module.centerU);
        connector.name = `terminal-${ap.id}-concourse-link-${module.sectionId + 1}`;
        root.add(connector);
        const connectorRoof = new THREE.Mesh(
          new THREE.BoxGeometry(connectorDepth + 3, 0.8, 23),
          this.mats.roof
        );
        connectorRoof.position.set(rearLinkV + connectorDepth / 2, 10.6, -module.centerU);
        root.add(connectorRoof);
      }
      addBlock(terminalCenterU, coreFront, coreDepth, coreWidth, h + 4,
        `terminal-${ap.id}-central-hall`, { overhang: 16 });
    }

    if (shape === 'ring') {
      // A Miami-inspired ring of distinct terminal wings around a central
      // landscaped/atrium courtyard, with open breaks between each block.
      const sideOffset = coreWidth / 2 + 58;
      addBlock(terminalCenterU - sideOffset, coreFront + 8, 142, 96, h + 2,
        `terminal-${ap.id}-ring-west`, { overhang: 12 });
      addBlock(terminalCenterU + sideOffset, coreFront + 8, 142, 96, h + 2,
        `terminal-${ap.id}-ring-east`, { overhang: 12 });
      addBlock(terminalCenterU, coreFront - 118, 72, coreWidth + 130, h + 2,
        `terminal-${ap.id}-ring-north`, { overhang: 12 });
      addBlock(terminalCenterU, coreFront + 148, 72, coreWidth + 130, h + 2,
        `terminal-${ap.id}-ring-south`, { overhang: 12 });
    }
    const coreLink = new THREE.Mesh(new THREE.BoxGeometry(24, 7, 26), this.mats.glass);
    coreLink.position.set(coreFront - 12, 7.5, -terminalCenterU);
    root.add(coreLink);

    if (shape === 'midway') {
      // A taller glazed atrium distinguishes the central terminal from the
      // three gate piers and gives the landside hall a recognizable focal mass.
      const atrium = new THREE.Mesh(
        new THREE.BoxGeometry(coreDepth * 0.66, h * 0.42, coreWidth * 0.68),
        this.mats.glass
      );
      atrium.position.set(coreFront + coreDepth * 0.52, h + 4 + h * 0.21, -terminalCenterU);
      root.add(atrium);
      const atriumRoof = new THREE.Mesh(
        new THREE.BoxGeometry(coreDepth * 0.72, 1.4, coreWidth * 0.74),
        this.mats.roof
      );
      atriumRoof.position.set(coreFront + coreDepth * 0.52, h + 4 + h * 0.42 + 0.7, -terminalCenterU);
      root.add(atriumRoof);
      const frontCanopy = new THREE.Mesh(
        new THREE.BoxGeometry(22, 1.0, coreWidth * 0.84),
        this.mats.roof
      );
      frontCanopy.position.set(coreFront + coreDepth + 8, 8.5, -terminalCenterU);
      root.add(frontCanopy);
    }

    if (shape === 'cross') {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(64, h * 0.8, 235), this.mats.wall);
      wing.position.set(coreFront + coreDepth - 12, h * 0.4, -terminalCenterU);
      wing.castShadow = true; wing.receiveShadow = true;
      root.add(wing);
      const wingRoof = new THREE.Mesh(new THREE.BoxGeometry(72, 1.4, 245), this.mats.roof);
      wingRoof.position.set(coreFront + coreDepth - 12, h * 0.8 + 0.7, -terminalCenterU);
      root.add(wingRoof);
    }

    const landsideCanopy = new THREE.Mesh(new THREE.BoxGeometry(18, 0.9, terminalLength * 0.48), this.mats.roof);
    landsideCanopy.position.set(coreFront + coreDepth + 10, 7, -terminalCenterU);
    root.add(landsideCanopy);
    const entranceColumns = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.45, 0.45, 7, 8), this.mats.metal, 8);
    const transform = new THREE.Object3D();
    for (let i = 0; i < 8; i++) {
      transform.position.set(coreFront + coreDepth + 18, 3.5, -terminalCenterU - terminalLength * 0.24 + i * terminalLength * 0.48 / 7);
      transform.updateMatrix();
      entranceColumns.setMatrixAt(i, transform.matrix);
    }
    entranceColumns.instanceMatrix.needsUpdate = true;
    root.add(entranceColumns);

    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(Math.min(150, terminalLength * 0.24), 8),
      new THREE.MeshBasicMaterial({ map: signTex(ap.name), transparent: true, toneMapped: false })
    );
    sign.position.set(coreFront + coreDepth + 18, h + 8, -terminalCenterU);
    sign.rotation.y = Math.PI / 2;
    root.add(sign);

    root.traverse((object) => {
      if (object.isMesh) { object.castShadow = true; object.receiveShadow = true; }
    });
    g.add(root);
 
  }
  addBuilding(g, ap, u0, u1, v0, v1, h, kind) {
    if (kind === 'terminal' && ap.gates?.length
      && (ap.size === 'hub' || ap.terminal?.fingerPiers || (ap.terminal?.sectionCount || 0) > 1)) {
      this.addHubTerminal(g, ap, { ...ap.terminal, height: h });
      return;
    }
    const E = ap.elev;
    const len = u1 - u0, dep = v1 - v0;
    const c = ap.W((u0 + u1) / 2, (v0 + v1) / 2);
    const grp = new THREE.Group();
    grp.position.set(c.x, E, c.z);
    grp.rotation.y = -ap.H * DEG; // local: -Z along runway heading, +X = toward +v
    // Build in local frame where X = v (depth), Z = -u (length)
    if (kind === 'terminal') {
      const fac = this.mats.facade.clone();
      fac.map = this.mats.facade.map.clone(); fac.map.needsUpdate = true; fac.map.repeat.set(len / 40, 1);
      fac.emissiveMap = this.mats.facade.emissiveMap.clone(); fac.emissiveMap.needsUpdate = true; fac.emissiveMap.repeat.set(len / 40, 1);
      this.facades = this.facades || []; this.facades.push(fac);
      const body = new THREE.Mesh(new THREE.BoxGeometry(dep, h, len), [this.mats.wall, this.mats.wall, this.mats.roof, this.mats.roof, this.mats.wall, this.mats.wall]);
      body.position.y = h / 2; grp.add(body);
      // glass airside facade (faces -X in local = toward apron)
      const glass = new THREE.Mesh(new THREE.PlaneGeometry(len, h * 0.8), fac);
      glass.rotation.y = -Math.PI / 2; glass.position.set(-dep / 2 - 0.05, h * 0.45, 0); grp.add(glass);
      const glass2 = glass.clone(); glass2.rotation.y = Math.PI / 2; glass2.position.x = dep / 2 + 0.05; grp.add(glass2);
      // Airport-specific rooflines keep hubs, regional fields and island terminals distinct.
      const style = ap.terminalStyle || t.style || 'regional';
      if (style === 'hub') {
        const roof = new THREE.Mesh(
          new THREE.CylinderGeometry(dep * 1.2, dep * 1.2, len + 8, 40, 1, true, Math.PI - 0.42, 0.84).rotateX(Math.PI / 2),
          new THREE.MeshStandardMaterial({ color: 0xdfe3e6, metalness: 0.7, roughness: 0.3, side: THREE.DoubleSide })
        );
        roof.position.y = h - dep * 1.2 * Math.cos(0.42) + 2.5;
        grp.add(roof);
        // Two raised concourse wings on the landside give major hubs a layered terminal silhouette.
        for (const side of [-1, 1]) {
          const wing = new THREE.Mesh(new THREE.BoxGeometry(dep * 0.62, h * 0.42, len * 0.18), this.mats.wall);
          wing.position.set(dep * 0.43, h * 0.7, side * len * 0.26);
          grp.add(wing);
          const cap = new THREE.Mesh(new THREE.BoxGeometry(dep * 0.68, 1.1, len * 0.19), this.mats.roof);
          cap.position.set(dep * 0.43, h * 0.93, side * len * 0.26);
          grp.add(cap);
        }
      } else {
        const islandStyle = style === 'island' || style === 'tropical';
        const roof = new THREE.Mesh(
          new THREE.BoxGeometry(dep + (islandStyle ? 14 : 6), islandStyle ? 1.2 : 1.5, len + (islandStyle ? 16 : 8)),
          this.mats.roof
        );
        roof.position.y = h + (islandStyle ? 1.2 : 1.5);
        grp.add(roof);
        if (islandStyle) {
          // Deep shaded verandas and slender columns suit the island and tropical airports.
          const postMat = this.mats.metal;
          const postCount = Math.max(4, Math.floor(len / 30));
          for (let k = 0; k <= postCount; k++) {
            const z = -len / 2 + (k / postCount) * len;
            // Keep the airside frontage open for jetbridge approaches.
            const post = new THREE.Mesh(new THREE.BoxGeometry(0.55, h * 0.72, 0.55), postMat);
            post.position.set(dep / 2 + 4.5, h * 0.36, z);
            grp.add(post);
          }
        } else if (style === 'cargo') {
          const loadingCanopy = new THREE.Mesh(new THREE.BoxGeometry(dep + 12, 0.8, len * 0.58), this.mats.dark);
          loadingCanopy.position.set(dep / 2 + 2, h * 0.86, 0);
          grp.add(loadingCanopy);
        }
      }
      // Airport-specific concourses add visibly different footprints from above.
      // Every extension grows landside (+X / +V); the gate-facing airside facade
      // at local -X stays straight, clear and aligned with every jetbridge.
      const shape = ap.terminalShape || t.shape || 'linear';
      const addWing = (uOffset, depth, width, yaw = 0, startX = dep / 2 - 2) => {
        const wing = new THREE.Group();
        wing.position.set(startX, 0, -uOffset);
        wing.rotation.y = yaw;
        const body = new THREE.Mesh(
          new THREE.BoxGeometry(depth, h * 0.78, width),
          [this.mats.wall, this.mats.wall, this.mats.roof, this.mats.roof, this.mats.wall, this.mats.wall]
        );
        body.position.set(depth / 2, h * 0.39, 0);
        wing.add(body);
        const roof = new THREE.Mesh(new THREE.BoxGeometry(depth + 5, 1.1, width + 5), this.mats.roof);
        roof.position.set(depth / 2, h * 0.8 + 0.55, 0);
        wing.add(roof);
        const glassBand = new THREE.Mesh(new THREE.BoxGeometry(depth * 0.88, h * 0.22, 0.35), fac);
        glassBand.position.set(depth * 0.53, h * 0.47, width / 2 + 0.18);
        wing.add(glassBand);
        grp.add(wing);
      };
      const addConnector = (uOffset, length, width = 13) => {
        const link = new THREE.Mesh(new THREE.BoxGeometry(length, 5.2, width), this.mats.glass);
        link.position.set(dep / 2 + length / 2 - 2, h * 0.33, -uOffset);
        grp.add(link);
        const linkRoof = new THREE.Mesh(new THREE.BoxGeometry(length + 2, 0.8, width + 2), this.mats.roof);
        linkRoof.position.set(dep / 2 + length / 2 - 2, h * 0.33 + 2.9, -uOffset);
        grp.add(linkRoof);
      };
      if (shape === 'satellite') {
        for (const u of [-len * 0.23, len * 0.23]) {
          addConnector(u, 104, 14);
          addWing(u, 58, 54, 0, dep / 2 + 100);
        }
      } else if (shape === 'pier' || shape === 'island') {
        const depth = shape === 'island' ? 62 : 88;
        const width = shape === 'island' ? 28 : 34;
        for (const u of [-len * 0.23, len * 0.23]) addWing(u, depth, width);
      } else if (shape === 'cross') {
        addWing(0, 96, 38);
        for (const u of [-len * 0.24, len * 0.24]) addWing(u, 58, 24);
      } else if (shape === 'arc') {
        addWing(-len * 0.22, 78, 30, 0.2);
        addWing(len * 0.22, 78, 30, -0.2);
      } else if (shape === 'compact') {
        addWing(0, 54, 28);
      } else if (shape === 'industrial') {
        for (const u of [-len * 0.2, len * 0.2]) addWing(u, 66, 46);
      } else if (shape === 'linear') {
        // Long linear terminal with a shallow central landside concourse.
        addWing(0, 48, 24);
      }
      // HVAC units on roof
      for (let k = 0; k < len / 50; k++) { const b = new THREE.Mesh(new THREE.BoxGeometry(6, 2.5, 8), this.mats.metal); b.position.set(dep * 0.25, h + 2.6, -len / 2 + 25 + k * 50); grp.add(b); }
      // landside canopy / road
      const can = new THREE.Mesh(new THREE.BoxGeometry(14, 0.6, len * 0.8), this.mats.roof); can.position.set(dep / 2 + 7, 7, 0); grp.add(can);
      for (let k = 0; k < 10; k++) { const col = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 7, 8), this.mats.metal); col.position.set(dep / 2 + 12, 3.5, -len * 0.4 + k * len * 0.8 / 9); grp.add(col); }
      // name sign
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(len * 0.6, 120), 7), new THREE.MeshBasicMaterial({ map: signTex(ap.name), transparent: true, toneMapped: false }));
      sign.position.set(-dep / 2 - 0.3, h + 4.5, 0); sign.rotation.y = -Math.PI / 2; grp.add(sign);
      const sign2 = sign.clone(); sign2.position.x = dep / 2 + 0.3; sign2.rotation.y = Math.PI / 2; grp.add(sign2);
    } else if (kind === 'cargo') {
      const mat = this.mats.hangar.clone();
      mat.map = this.mats.hangar.map.clone(); mat.map.needsUpdate = true; mat.map.repeat.set(len / 24, h / 18);
      const body = new THREE.Mesh(new THREE.BoxGeometry(dep, h, len), mat);
      body.position.y = h / 2; grp.add(body);
      const canopy = new THREE.Mesh(new THREE.BoxGeometry(18, 1.2, len * 0.82), this.mats.dark);
      canopy.position.set(-dep / 2 - 8, h * 0.72, 0); grp.add(canopy);
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(len * 0.55, 150), 8), new THREE.MeshBasicMaterial({ map: signTex(ap.id + ' CARGO TERMINAL'), transparent: true, toneMapped: false }));
      sign.position.set(-dep / 2 - 0.35, h + 3, 0); sign.rotation.y = -Math.PI / 2; grp.add(sign);
      // Repeated freight-bay doors and dock bumpers make the separate cargo facility readable.
      for (let k = 0; k < Math.floor(len / 48); k++) {
        const z = -len / 2 + 24 + k * 48;
        const door = new THREE.Mesh(new THREE.BoxGeometry(0.45, h * 0.58, 18), this.mats.dark);
        door.position.set(-dep / 2 - 0.25, h * 0.38, z); grp.add(door);
        const bumper = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.2, 20), this.mats.orange);
        bumper.position.set(-dep / 2 - 1.2, 1.2, z); grp.add(bumper);
      }
    } else {
      const mat = this.mats.hangar.clone(); mat.map = this.mats.hangar.map.clone(); mat.map.needsUpdate = true; mat.map.repeat.set(len / 20, h / 20);
      const body = new THREE.Mesh(new THREE.BoxGeometry(dep, h, len), mat); body.position.y = h / 2; grp.add(body);
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(50, 6), new THREE.MeshBasicMaterial({ map: signTex(ap.id + ' HANGAR'), transparent: true, toneMapped: false }));
      sign.position.set(-dep / 2 - 0.3, h - 4, 0); sign.rotation.y = -Math.PI / 2; grp.add(sign);
    }
    grp.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    g.add(grp);
  }
  addHangar(g, ap, u, v, w) {
    const c = ap.W(u, v + w * 0.45);
    const grp = new THREE.Group(); grp.position.set(c.x, ap.elev, c.z); grp.rotation.y = -ap.H * DEG;
    const mat = this.mats.hangar.clone(); mat.map = this.mats.hangar.map.clone(); mat.map.needsUpdate = true; mat.map.repeat.set(6, 2);
    const arch = new THREE.Mesh(new THREE.CylinderGeometry(w / 2, w / 2, w * 0.9, 32, 1, false, 0, Math.PI).rotateZ(Math.PI / 2), mat);
    arch.scale.set(1, 0.55, 1); arch.position.y = 0; grp.add(arch);
    const door = new THREE.Mesh(new THREE.CircleGeometry(w / 2, 32, 0, Math.PI), this.mats.dark);
    door.scale.set(1, 0.55, 1); door.rotation.y = -Math.PI / 2; door.position.x = -w * 0.45 - 0.1; grp.add(door);
    grp.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    g.add(grp);
  }
  addTower(g, x, E, z, h, hdg) {
    const grp = new THREE.Group(); grp.position.set(x, E, z);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 4.5, h, 20), this.mats.wall); shaft.position.y = h / 2; grp.add(shaft);
    const base = new THREE.Mesh(new THREE.BoxGeometry(22, 8, 16), this.mats.wall); base.position.y = 4; grp.add(base);
    const under = new THREE.Mesh(new THREE.CylinderGeometry(8.5, 4, 4, 8), this.mats.wall); under.position.y = h + 2; grp.add(under);
    const cab = new THREE.Mesh(new THREE.CylinderGeometry(9.5, 8.5, 6, 8, 1, true), this.mats.glass); cab.position.y = h + 7; grp.add(cab);
    for (let k = 0; k < 8; k++) { const m = new THREE.Mesh(new THREE.BoxGeometry(0.4, 6, 0.4), this.mats.dark); const a = (k / 8) * Math.PI * 2 + Math.PI / 8; m.position.set(Math.cos(a) * 9.1, h + 7, Math.sin(a) * 9.1); grp.add(m); }
    const roof = new THREE.Mesh(new THREE.CylinderGeometry(10.5, 10, 1.2, 8), this.mats.dark); roof.position.y = h + 10.6; grp.add(roof);
    const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.25, 9, 6), this.mats.metal); ant.position.y = h + 15.5; grp.add(ant);
    const radar = new THREE.Mesh(new THREE.BoxGeometry(6, 1.2, 0.4), this.mats.metal); radar.position.y = h + 13; grp.add(radar);
    this.beacons.push({ obj: radar, kind: 'radar' });
    grp.traverse((o) => { if (o.isMesh) { o.castShadow = true; } });
    g.add(grp);
  }
  addMast(g, x, E, z, lights, h = 22) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.35, h, 6), this.mats.metal);
    m.position.set(x, E + h / 2, z); g.add(m);
    const head = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.6, 1.2), this.mats.dark);
    head.position.set(x, E + h, z); g.add(head);
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.28, 0.95), this.mats.mastLamp);
    lamp.position.set(x, E + h - 0.18, z);
    g.add(lamp);
    for (const o of [-0.8, 0, 0.8]) lights.add(x + o, E + h - 0.4, z, [1, 0.92, 0.75]);
  }
  addWindsock(g, x, E, z) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 7, 6), this.mats.metal); pole.position.set(x, E + 3.5, z); g.add(pole);
    const pivot = new THREE.Group(); pivot.position.set(x, E + 6.8, z); g.add(pivot);
    const segs = [];
    for (let k = 0; k < 5; k++) {
      const s = new THREE.Mesh(new THREE.CylinderGeometry(0.5 - k * 0.06, 0.5 - (k + 1) * 0.06, 0.9, 12, 1, true).rotateZ(Math.PI / 2), k % 2 ? new THREE.MeshStandardMaterial({ color: 0xffffff, side: THREE.DoubleSide }) : this.mats.orange);
      s.position.x = 0.45 + k * 0.9; pivot.add(s); segs.push(s);
    }
    this.windsocks.push({ pivot, segs });
  }

  setQuality(q) { this.q = q; this._cullT = 99; }
  setSeason(winter) {
    const value = clamp(winter, 0, 1);
    for (const mat of Object.values(this.mats)) {
      if (mat.userData.seasonSnow) mat.userData.seasonSnow.winter.value = value;
    }
  }
  setStopBar(ap, nodeId, active) {
    const apId = typeof ap === 'string' ? ap : ap?.id;
    if (!apId || nodeId == null) return;
    const bar = this.stopBars.get(`${apId}:${nodeId}`);
    if (!bar) return;
    const color = bar.points.geometry.attributes.color;
    for (const i of bar.indices) color.setXYZ(i, active ? 1 : 0.015, active ? 0.08 : 0.015, active ? 0.035 : 0.015);
    color.needsUpdate = true;
  }
  update(t, camPos, night, lowVis, wind) {
    // Stream one nearby airport into the scene at a time. Airport data (runways/gates)
    // remains globally available to ATC and AI; only its heavy visual meshes are lazy-built.
    if (t >= this._nextAirportBuild) {
      let nearest = null, nearestD = Infinity;
      for (const ap of AIRPORTS) {
        if (this.groups.has(ap.id) || this._buildingAirports.has(ap.id)) continue;
        const d = Math.hypot(ap.C.x - camPos.x, ap.C.z - camPos.z);
        if (d < nearestD) { nearest = ap; nearestD = d; }
      }
      if (nearest && nearestD <= this._airportBuildRange) {
        this.build(nearest).catch((error) => {
          this._buildingAirports.delete(nearest.id);
          this._airportBuildInFlight = false;
          console.error('[Skyreach] Airport tile build failed:', nearest.id, error);
        });
        this._nextAirportBuild = t + 1.1;
      } else this._nextAirportBuild = t + 4;
    }
    this.lightMat.uniforms.uTime.value = t;
    const visualTick = Math.floor(t * 8);
    const refreshDetails = visualTick !== this._visualTick;
    if (refreshDetails) this._visualTick = visualTick;
    this.lightMat.uniforms.uOpacity.value = Math.max(Math.min(1, night * 1.4), lowVis * 0.9, 0.12);
    if (refreshDetails) {
      // Distance culling of airport detail (terminals, hangars, props).
      if (this.q) for (const g of this.groups.values()) {
        const ap = g.userData.ap; if (!ap) continue;
        const d = Math.hypot(ap.C.x - camPos.x, ap.C.z - camPos.z);
        g.visible = d < this.q.apFar;
        g.userData.detail.visible = d < this.q.apDetail;
      }
      const floodLevel = clamp(Math.max(night * 1.08, lowVis * 0.92), 0, 1);
      if (this.facades) for (const f of this.facades) f.emissive.setScalar(night * 1.7 + lowVis * 0.35);
      this.poolMat.opacity = clamp(Math.max(night * 1.15, lowVis * 0.88), 0, 1);
      this.mats.glass.emissive.setRGB(0.35 * night + lowVis * 0.12, 0.42 * night + lowVis * 0.16, 0.4 * night + lowVis * 0.18);
      this.mats.mastLamp.emissiveIntensity = floodLevel * 3.8;

      // Pick the three stands closest to the camera and aim real spotlights
      // from the flood masts down across their lead-in lanes.
      let nearestAp = null, nearestDistance = Infinity;
      for (const airportGroup of this.groups.values()) {
        const candidate = airportGroup.userData.ap;
        if (!candidate) continue;
        const distance = Math.hypot(candidate.C.x - camPos.x, candidate.C.z - camPos.z);
        if (distance < nearestDistance) { nearestDistance = distance; nearestAp = candidate; }
      }
      if (nearestAp && nearestDistance < 4300 && floodLevel > 0.025) {
        const dx = camPos.x - nearestAp.C.x, dz = camPos.z - nearestAp.C.z;
        const cameraU = dx * nearestAp.U.x + dz * nearestAp.U.z;
        const candidateGates = nearestAp.gates.filter((gate) => !gate.cargo);
        candidateGates.sort((a, b) => Math.abs(a.u - cameraU) - Math.abs(b.u - cameraU));
        const selected = candidateGates.slice(0, 3);
        for (let i = 0; i < this.floodSpots.length; i++) {
          const spot = this.floodSpots[i], gate = selected[i];
          if (!gate) { spot.intensity = 0; continue; }
          const source = gate.nose || nearestAp.W(gate.u, gate.v ?? gate.faceOff);
          const target = nearestAp.W(gate.laneOff ?? nearestAp.laneOff, gate.v ?? gate.faceOff);
          spot.position.set(source.x, nearestAp.elev + 22, source.z);
          spot.target.position.set(target.x, nearestAp.elev + 0.2, target.z);
          spot.distance = 360;
          spot.angle = 0.78;
          spot.penumbra = 0.72;
          spot.intensity = floodLevel * clamp((4600 - nearestDistance) / 900, 0.15, 1) * 18000;
        }
      } else {
        for (const spot of this.floodSpots) spot.intensity = 0;
      }
      // PAPI colors are camera-dependent; 8 Hz is ample for approach guidance.
      for (const p of this.papis) {
        const dx = camPos.x - p.thr.x, dz = camPos.z - p.thr.z;
        const d = Math.hypot(dx, dz);
        if (d > 25000) continue;
        const g = this.groups.get(p.ap.id);
        // PAPI entries are created with airport geometry and can outlive an
        // airport tile while scenery streams in. Skip until its light batch
        // has been attached instead of dereferencing a missing group.
        const pts = g?.userData?.lights;
        const col = pts?.geometry?.attributes?.color;
        if (!col || !p.lights?.length) continue;
        const ang = Math.atan2(camPos.y - p.elev, Math.max(1, d - 320)) / DEG;
        p.lights.forEach((l, i) => {
          const white = ang > p.angles[i];
          col.setXYZ(l.idx, 1, white ? 0.95 : 0.08, white ? 0.85 : 0.05);
        });
        col.needsUpdate = true;
      }
      if (wind) {
        const ws = wind.spd;
        for (const w of this.windsocks) {
          const toHdg = wind.dir + 180;
          w.pivot.rotation.y = (90 - toHdg) * DEG;
          const droop = clamp(1 - ws / 15, 0, 1);
          w.segs.forEach((seg, k) => {
            seg.rotation.z = -droop * 0.9 * (k + 1) / 5 + Math.sin(t * 6 + k) * 0.04;
            seg.position.y = -droop * 0.35 * k;
          });
        }
      }
    }
    const beaconTick = Math.floor(t * 12);
    if (beaconTick !== this._beaconTick) {
      this._beaconTick = beaconTick;
      for (const b of this.beacons) b.obj.rotation.y = t * 2.5;
    }
  }
}

function signTex(text) {
  return canvasTex(1024, 64, (x, w, h) => {
    x.clearRect(0, 0, w, h);
    x.fillStyle = '#f2f2f2';
    x.font = '600 46px "Barlow", "Arial", sans-serif';
    x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(text.toUpperCase(), w / 2, h / 2 + 2);
  }, false);
}
const signCache = new Map();
function numberTexSign(id) {
  if (signCache.has(id)) return signCache.get(id);
  const t = canvasTex(128, 64, (x, w, h) => {
    x.fillStyle = '#ffcc00'; x.fillRect(0, 0, w, h);
    x.fillStyle = '#111'; x.font = 'bold 44px "Barlow", sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(id, w / 2, h / 2 + 2);
  }, false);
  signCache.set(id, t);
  return t;
}
