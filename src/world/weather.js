// Regional dynamic weather: independent cells that evolve randomly, interpolated sampling,
// instanced volumetric-style cloud clusters lit by the sun, in-cloud fog & turbulence,
// rain streaks and lightning.
import * as THREE from 'three';
import { WORLD, heightAt } from '../world/geography.js';
import { rng, hash2, clamp, lerp, smoothstep, DEG, makeNoise } from '../core/math.js';
import { isTropicalOcean, hurricaneBandField, rotationalWind, tornadoBirthRate, STRONG_TORNADO_CHANCE } from './severeWeather.js?v=severe-regional-weather-02';
import { advanceSurfaceWetness, advanceSurfaceWaterMm, surfaceWaterDepthMm } from './surfacePhysics.js?v=surface-physics-01';
import { setSurfaceWetnessTexture } from './surfaceConditions.js?v=surface-conditions-01';

const CELL = 20000;
const MAX_CONVECTIVE_SYSTEMS = 18;
const CX = Math.ceil((WORLD.x1 - WORLD.x0) / CELL), CZ = Math.ceil((WORLD.z1 - WORLD.z0) / CELL);
const X0 = WORLD.x0, Z0 = WORLD.z0;
export const WX_TYPES = {
  CLEAR: { cover: 0.0, precip: 0, vis: 60000, base: 1500, thick: 400, turb: 0.05 },
  FEW: { cover: 0.18, precip: 0, vis: 50000, base: 1200, thick: 700, turb: 0.12 },
  SCATTERED: { cover: 0.38, precip: 0, vis: 40000, base: 1000, thick: 1100, turb: 0.2 },
  BROKEN: { cover: 0.65, precip: 0.05, vis: 25000, base: 900, thick: 1500, turb: 0.3 },
  OVERCAST: { cover: 0.92, precip: 0.1, vis: 14000, base: 700, thick: 1400, turb: 0.25 },
  RAIN: { cover: 0.95, precip: 0.65, vis: 6000, base: 500, thick: 2600, turb: 0.45 },
  STORM: { cover: 1.0, precip: 1.0, vis: 2500, base: 450, thick: 7000, turb: 0.95 },
  FOG: { cover: 0.55, precip: 0, vis: 500, base: 0, thick: 160, turb: 0.03 },
};
const NAMES = Object.keys(WX_TYPES);
const TRANS = {
  CLEAR: { CLEAR: 5, FEW: 4, SCATTERED: 1, FOG: 0.6 },
  FEW: { CLEAR: 3, FEW: 4, SCATTERED: 3 },
  SCATTERED: { FEW: 3, SCATTERED: 4, BROKEN: 2.5 },
  BROKEN: { SCATTERED: 2.5, BROKEN: 3, OVERCAST: 2, RAIN: 1 },
  OVERCAST: { BROKEN: 2, OVERCAST: 3, RAIN: 2.5, FOG: 0.4 },
  RAIN: { OVERCAST: 3, RAIN: 3, STORM: 1.2, BROKEN: 1 },
  STORM: { RAIN: 4, STORM: 2 },
  FOG: { FOG: 3, FEW: 2, OVERCAST: 1, CLEAR: 1.5 },
};

function puffTexture() {
  const s = 256;
  const c = document.createElement('canvas'); c.width = c.height = s;
  const x = c.getContext('2d');
  x.clearRect(0, 0, s, s);
  const n = makeNoise(42);
  const img = x.createImageData(s, s);
  for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) {
    const dx = (i - s / 2) / (s / 2), dy = (j - s / 2) / (s / 2);
    const r = Math.hypot(dx, dy);
    const broad = n.fbm(i / 34, j / 34, 5) * 0.5 + 0.5;
    const fine = n.fbm(i / 10, j / 10, 3) * 0.5 + 0.5;
    // Eroded cloud contours create scalloped lobes instead of a smooth disc.
    const contour = 1 - r + (broad - 0.5) * 0.34 + (fine - 0.5) * 0.10;
    let v = Math.pow(smoothstep(-0.16, 0.28, contour), 0.86);
    v *= 0.76 + broad * 0.28;
    v *= smoothstep(0.08, 0.55, broad * 0.68 + fine * 0.32);
    const k = (j * s + i) * 4;
    img.data[k] = 255; img.data[k + 1] = 255; img.data[k + 2] = 255; img.data[k + 3] = clamp(v * 1.4, 0, 1) * 255;
  }
  x.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

function wispTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const noise = makeNoise(9173);
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = (x / (size - 1)) * 2 - 1;
    const v = (y / (size - 1)) * 2 - 1;
    const broad = noise.fbm(x / 28, y / 28, 4) * 0.5 + 0.5;
    const fine = noise.fbm(x / 9, y / 9, 2) * 0.5 + 0.5;
    const radius = Math.sqrt(u * u * 0.94 + v * v * 1.05);
    const contour = 1 - radius + (broad - 0.5) * 0.30 + (fine - 0.5) * 0.12;
    const core = smoothstep(-0.12, 0.30, contour);
    const lobes = 0.72 + broad * 0.30;
    const alpha = clamp(Math.pow(core, 0.82) * lobes * smoothstep(0.06, 0.62, fine * 0.65 + broad * 0.35), 0, 0.88);
    const k = (y * size + x) * 4;
    img.data[k] = 255; img.data[k + 1] = 255; img.data[k + 2] = 255;
    img.data[k + 3] = Math.round(alpha * 255);
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  return tex;
}

export class Weather {
  constructor(scene, seed = 2026) {
    this.scene = scene;
    this.r = rng(seed);
    this.cells = [];
    const n = makeNoise(seed);
    for (let j = 0; j < CZ; j++) for (let i = 0; i < CX; i++) {
      // seed with spatially coherent initial weather
      const v = n.fbm(i / 4, j / 4, 2) * 0.5 + 0.5;
      const type = v < 0.25 ? 'CLEAR' : v < 0.42 ? 'FEW' : v < 0.58 ? 'SCATTERED' : v < 0.7 ? 'BROKEN' : v < 0.8 ? 'OVERCAST' : v < 0.9 ? 'RAIN' : 'SCATTERED';
      const p = { ...WX_TYPES[type] };
      this.cells.push({ i, j, type, target: type, cur: p, timer: 600 + this.r() * 2400, windDir: 200 + n.noise2(i / 3, j / 3) * 70, windSpd: 4 + this.r() * 8, flash: 0, convective: null, surfaceWetness: 0, surfaceWaterMm: 0 });
    }
    this.globalWindDir = 220;
    this.lockGlobal = null;
    this.time = 0;
    this.turbulenceIntensity = 35; // user scale: 1 (barely noticeable) to 100 (extreme)
    this.lightning = 0;
    this.lightningLife = 0;
    this.lightningDuration = 0.42;
    this.rainWind = new THREE.Vector3();
    this.cloudWind = new THREE.Vector3();
    this.cloudDrift = new THREE.Vector2();
    this.convectiveCells = [];
    this.tornadoes = [];
    this.hurricanes = [];
    this.severeVisualTimer = 0;
    this.cloudShadowTimer = 0;
    this.puffLimit = 14000;
    this.cloudClusterCount = 70;
    this.cloudPuffBase = 14;
    this.rainLimit = 9000;
    this.wispLimit = 560;
    this.surfaceWetnessData = new Uint8Array(CX * CZ * 4);
    for (let i = 3; i < this.surfaceWetnessData.length; i += 4) this.surfaceWetnessData[i] = 255;
    this.surfaceWetnessTexture = new THREE.DataTexture(this.surfaceWetnessData, CX, CZ, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.surfaceWetnessTexture.colorSpace = THREE.NoColorSpace;
    this.surfaceWetnessTexture.magFilter = THREE.LinearFilter;
    this.surfaceWetnessTexture.minFilter = THREE.LinearFilter;
    this.surfaceWetnessTexture.wrapS = THREE.ClampToEdgeWrapping;
    this.surfaceWetnessTexture.wrapT = THREE.ClampToEdgeWrapping;
    this.surfaceWetnessTexture.flipY = false;
    this.surfaceWetnessTexture.needsUpdate = true;
    setSurfaceWetnessTexture(this.surfaceWetnessTexture);
    this.surfaceTextureTimer = 0;
    this.buildClouds();
    this.buildCloudShadows();
    this.buildFlyThroughClouds();
    this.buildSevereWeatherVisuals();
    this.buildRain();
    this.buildLightning();
    if (typeof window !== 'undefined') window.__skyreachWeatherSystem = this;
  }
  setQuality(q) {
    const oldClusters = this.cloudClusterCount;
    this.puffLimit = Math.min(this.maxPuffs || 14000, q.clouds || 14000);
    this.cloudClusterCount = q.cloudClusters || 70;
    this.cloudPuffBase = q.cloudPuffs || 14;
    this.rainLimit = clamp(q.rain || 9000, 500, 9000);
    this.wispLimit = clamp(q.wisps || 560, 80, 560);
    if (oldClusters !== this.cloudClusterCount && this.clusterCache) this.clusterCache.clear();
  }
  setAll(type) {
    for (const c of this.cells) { c.type = c.target = type; c.cur = { ...WX_TYPES[type] }; c.timer = 3600; }
    if (type !== 'STORM') {
      for (const c of this.cells) { c.convective = null; c.convectiveCooldown = 0; }
      this.convectiveCells.length = 0;
      this.tornadoes.length = 0;
      this.hurricanes.length = 0;
    }
    this.lockGlobal = type;
  }
  unlock() { this.lockGlobal = null; }
  cellAt(x, z) {
    const i = clamp(Math.floor((x - X0) / CELL), 0, CX - 1), j = clamp(Math.floor((z - Z0) / CELL), 0, CZ - 1);
    return this.cells[j * CX + i];
  }
  surfaceConditionsAt(x, z) {
    const cell = this.cellAt(x, z);
    const wetness = clamp(cell.surfaceWetness || 0, 0, 1);
    const precipitation = clamp(cell.cur.precip || 0, 0, 1);
    return { wetness, precipitation, waterDepthMm: surfaceWaterDepthMm(wetness, precipitation, cell.surfaceWaterMm || 0) };
  }
  // bilinear sample of weather properties
  sample(x, z) {
    const fx = clamp((x - X0) / CELL - 0.5, 0, CX - 1.001), fz = clamp((z - Z0) / CELL - 0.5, 0, CZ - 1.001);
    const i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j;
    const c00 = this.cells[j * CX + i].cur, c10 = this.cells[j * CX + i + 1].cur, c01 = this.cells[(j + 1) * CX + i].cur, c11 = this.cells[(j + 1) * CX + i + 1].cur;
    const bl = (k) => lerp(lerp(c00[k], c10[k], tx), lerp(c01[k], c11[k], tx), tz);
    const cell = this.cellAt(x, z);
    let cover = bl('cover'), precip = bl('precip'), vis = bl('vis');
    let base = bl('base'), thick = bl('thick'), turb = bl('turb');
    const sw00 = this.cells[j * CX + i].surfaceWetness || 0, sw10 = this.cells[j * CX + i + 1].surfaceWetness || 0, sw01 = this.cells[(j + 1) * CX + i].surfaceWetness || 0, sw11 = this.cells[(j + 1) * CX + i + 1].surfaceWetness || 0;
    const wetness = clamp(lerp(lerp(sw00, sw10, tx), lerp(sw01, sw11, tx), tz), 0, 1);
    const q00 = this.cells[j * CX + i].surfaceWaterMm || 0, q10 = this.cells[j * CX + i + 1].surfaceWaterMm || 0;
    const q01 = this.cells[(j + 1) * CX + i].surfaceWaterMm || 0, q11 = this.cells[(j + 1) * CX + i + 1].surfaceWaterMm || 0;
    const pooledWater = lerp(lerp(q00, q10, tx), lerp(q01, q11, tx), tz);
    const waterDepthMm = surfaceWaterDepthMm(wetness, precip, pooledWater);
    let severe = null, severeStrength = 0;
    // Convective cells are finite-lived, moving weather systems, not fixed
    // decorative storm meshes. Their footprint changes the local met conditions.
    for (const storm of this.convectiveCells) {
      const distance = Math.hypot(x - storm.x, z - storm.z);
      if (distance > 19000) continue;
      const influence = (1 - distance / 19000) * storm.fade;
      if (influence <= 0.01) continue;
      cover = Math.max(cover, 0.72 + influence * 0.27);
      precip = Math.max(precip, 0.24 + influence * 0.66);
      vis = Math.min(vis, lerp(15000, 2600, influence));
      turb = Math.max(turb, 0.48 + influence * 0.48);
      severe = 'SUPERCELL'; severeStrength = Math.max(severeStrength, influence);
    }
    // Tropical cyclones have spiral rain bands, an eyewall and a calmer eye.
    for (const hurricane of this.hurricanes) {
      const field = hurricaneBandField(x - hurricane.x, z - hurricane.z, hurricane.radius, hurricane.phase);
      if (field.radius > 1.34 || hurricane.fade <= 0.01) continue;
      const influence = smoothstep(1.34, 0.82, field.radius) * hurricane.fade;
      const targetCover = lerp(0.08, 0.98, field.coverage);
      const targetRain = 0.02 + field.coverage * 0.82;
      cover = lerp(cover, targetCover, influence * 0.94);
      precip = lerp(precip, targetRain, influence * 0.94);
      vis = Math.min(vis, lerp(26000, 4200, field.coverage) * (1 - influence * 0.18));
      base = lerp(base, 850 + field.coverage * 520, influence * 0.7);
      thick = Math.max(thick, 3200 + field.coverage * 5200);
      turb = Math.max(turb, 0.22 + field.eyewall * 0.42 + field.coverage * 0.28);
      severe = 'HURRICANE';
      severeStrength = Math.max(severeStrength, influence * hurricane.intensity);
    }
    // wind: interpolate the background field as a vector
    const wv = (c) => [Math.sin(c.windDir * DEG) * c.windSpd, Math.cos(c.windDir * DEG) * c.windSpd];
    const w00 = wv(this.cells[j * CX + i]), w10 = wv(this.cells[j * CX + i + 1]), w01 = wv(this.cells[(j + 1) * CX + i]), w11 = wv(this.cells[(j + 1) * CX + i + 1]);
    const wx = lerp(lerp(w00[0], w10[0], tx), lerp(w01[0], w11[0], tx), tz), wz = lerp(lerp(w00[1], w10[1], tx), lerp(w01[1], w11[1], tx), tz);
    let dir = Math.atan2(wx, wz) / DEG; if (dir < 0) dir += 360;
    return { cover, precip, vis, base, thick, turb, wetness, waterDepthMm, type: cell.type, severe, severeStrength, windDir: dir, windSpd: Math.hypot(wx, wz) };
  }
  // wind vector (m/s, direction wind is blowing TOWARD) at position/alt
  windAt(x, y, z, out = new THREE.Vector3()) {
    const s = this.sample(x, z);
    const agl = Math.max(1, y - heightAt(x, z));
    const spd = s.windSpd * Math.pow(clamp(agl / 10, 0.3, 300), 0.143) * (1 + y / 9000);
    const toDir = (s.windDir + 180 + y / 600) * DEG; // veer with height
    const gustScale = clamp(this.turbulenceIntensity || 35, 1, 100) / 35;
    const gustAmp = (0.35 + s.turb * 2.4) * gustScale;
    const phase = this.time * 0.82 + x * 0.00017 + z * 0.00013 + y * 0.00031;
    const gustX = Math.sin(phase) * gustAmp + Math.sin(phase * 1.73 + 1.4) * gustAmp * 0.32;
    const gustZ = Math.cos(phase * 0.91 + 0.7) * gustAmp + Math.sin(phase * 1.37) * gustAmp * 0.28;
    out.set(Math.sin(toDir) * spd + gustX, 0, -Math.cos(toDir) * spd + gustZ);
    // Add finite-radius rotating winds from active convective and tropical systems.
    for (const storm of this.convectiveCells) {
      const vortex = rotationalWind(x - storm.x, z - storm.z, 2300, 18500, 0.62 * storm.fade, 21, storm.rotation);
      out.x += vortex.x; out.z += vortex.z;
    }
    for (const tornado of this.tornadoes) {
      const vortex = rotationalWind(x - tornado.x, z - tornado.z, tornado.radius * 0.28,
        tornado.radius * 1.9, tornado.intensity, tornado.maxWind, tornado.rotation);
      out.x += vortex.x; out.z += vortex.z;
    }
    for (const hurricane of this.hurricanes) {
      const vortex = rotationalWind(x - hurricane.x, z - hurricane.z, hurricane.radius * 0.24,
        hurricane.radius * 1.32, hurricane.intensity * hurricane.fade, 48, hurricane.rotation);
      out.x += vortex.x; out.z += vortex.z;
    }
    return out;
  }
  windShearAt(x, y, z) {
    const low = this.windAt(x, y, z, new THREE.Vector3());
    const high = this.windAt(x, y + 300, z, new THREE.Vector3());
    return Math.hypot(high.x - low.x, high.z - low.z);
  }

  _createConvectiveCell(cell) {
    const x = X0 + (cell.i + 0.5) * CELL;
    const z = Z0 + (cell.j + 0.5) * CELL;
    const ground = heightAt(x, z);
    const measuredShear = this.windShearAt(x, ground + 900, z);
    const shear = Math.max(measuredShear, cell.windSpd * 0.15 + cell.cur.turb * 2.3);
    const puffs = Array.from({ length: 46 }, () => {
      const height = this.r();
      const angle = this.r() * Math.PI * 2;
      const radius = height > 0.82
        ? 4200 + this.r() * 4700
        : 350 + height * 4100;
      return {
        x: Math.cos(angle) * radius,
        z: Math.sin(angle) * radius,
        h: height,
        size: height > 0.82 ? 1700 + this.r() * 1800 : 820 + this.r() * 1500,
        rot: this.r() * Math.PI * 2,
      };
    });
    const storm = {
      cell, x, z, age: 0, life: 1500 + this.r() * 1200,
      heading: (cell.windDir + 180) * DEG,
      speed: 5 + cell.windSpd * 0.42,
      rotation: this.r() < 0.5 ? -1 : 1,
      shear, fade: 1, tornadoCheck: 0, tornadoAttempted: false,
      puffs,
    };
    cell.convective = storm;
    cell.convectiveCooldown = 0;
    this.convectiveCells.push(storm);
    return storm;
  }

  _maybeCreateHurricane(cell) {
    if (this.hurricanes.length || cell.cur.precip < 0.55) return;
    const x = X0 + (cell.i + 0.5) * CELL, z = Z0 + (cell.j + 0.5) * CELL;
    const ground = heightAt(x, z);
    if (!isTropicalOcean(x, z, ground) || this.r() > 0.00072) return;
    this.hurricanes.push({
      kind: 'HURRICANE', x, z, age: 0,
      life: 12000 + this.r() * 9000,
      heading: (cell.windDir + 180) * DEG,
      speed: 2.5 + this.r() * 3.2,
      rotation: this.r() < 0.5 ? -1 : 1,
      phase: this.r() * Math.PI * 2,
      intensity: 0.28, radius: 18000, fade: 1, landDecay: 1,
    });
  }

  _updateSevereSystems(sdt) {
    for (const cell of this.cells) {
      if (cell.convectiveCooldown > 0) cell.convectiveCooldown = Math.max(0, cell.convectiveCooldown - sdt);
      if (cell.type === 'STORM' && !cell.convective && cell.convectiveCooldown <= 0 && this.convectiveCells.length < MAX_CONVECTIVE_SYSTEMS) {
        this._createConvectiveCell(cell);
      }
      if (cell.type !== 'STORM' && cell.convective) {
        cell.convective.fade = Math.max(0, cell.convective.fade - sdt / 150);
      }
      if (cell.convective) {
        const storm = cell.convective;
        storm.age += sdt;
        storm.x += Math.sin(storm.heading) * storm.speed * sdt * 0.52;
        storm.z -= Math.cos(storm.heading) * storm.speed * sdt * 0.52;
        storm.heading += Math.sin(storm.age * 0.00023 + cell.i) * sdt * 0.000012;
        if (storm.age > storm.life) storm.fade = Math.max(0, storm.fade - sdt / 180);
        if (storm.fade <= 0) {
          cell.convective = null;
          cell.convectiveCooldown = 420 + this.r() * 480;
        } else if (!storm.tornadoAttempted && storm.age > 260 && storm.age < storm.life * 0.86) {
          storm.tornadoCheck += sdt;
          if (storm.tornadoCheck >= 30) {
            storm.tornadoCheck = 0;
            const rate = tornadoBirthRate(storm.shear);
            if (this.tornadoes.length === 0 && rate > 0 && this.r() < 1 - Math.exp(-rate * 30)) {
              const strong = this.r() < STRONG_TORNADO_CHANCE;
              const intensity = strong ? 0.92 + this.r() * 0.22 : 0.38 + this.r() * 0.30;
              this.tornadoes.push({
                kind: 'TORNADO',
                x: storm.x + (this.r() - 0.5) * 1700,
                z: storm.z + (this.r() - 0.5) * 1700,
                age: 0, life: strong ? 105 + this.r() * 100 : 145 + this.r() * 150,
                radius: strong ? 950 + this.r() * 650 : 420 + this.r() * 520,
                intensity, maxWind: strong ? 104 : 72,
                heading: storm.heading + (this.r() - 0.5) * 0.9,
                speed: 8 + this.r() * 12,
                rotation: storm.rotation,
                strong,
              });
              storm.tornadoAttempted = true;
            }
          }
        }
      }
    }
    this.convectiveCells = this.convectiveCells.filter((storm) => storm.fade > 0 && storm.cell.convective === storm);
    for (const tornado of this.tornadoes) {
      tornado.age += sdt;
      tornado.x += Math.sin(tornado.heading) * tornado.speed * sdt;
      tornado.z -= Math.cos(tornado.heading) * tornado.speed * sdt;
    }
    this.tornadoes = this.tornadoes.filter((tornado) => tornado.age < tornado.life);

    for (const hurricane of this.hurricanes) {
      hurricane.age += sdt;
      hurricane.x += Math.sin(hurricane.heading) * hurricane.speed * sdt;
      hurricane.z -= Math.cos(hurricane.heading) * hurricane.speed * sdt;
      hurricane.phase += sdt * 0.0011;
      const development = smoothstep(180, 3600, hurricane.age);
      const overLand = heightAt(hurricane.x, hurricane.z) > 2;
      if (overLand) hurricane.landDecay *= Math.exp(-sdt / 1800);
      hurricane.intensity = Math.max(0.12, (0.30 + development * 0.62) * hurricane.landDecay);
      hurricane.radius = lerp(18000, 44000, development);
      hurricane.fade = hurricane.age > hurricane.life
        ? Math.max(0, 1 - (hurricane.age - hurricane.life) / 1800)
        : 1;
    }
    this.hurricanes = this.hurricanes.filter((hurricane) => hurricane.fade > 0.015);
  }

  update(dt, timeScale = 1) {
    this.time += dt;
    const sdt = dt * timeScale;
    for (const c of this.cells) {
      c.timer -= sdt;
      if (c.timer <= 0 && !this.lockGlobal) {
        const previousType = c.type;
        const opts = TRANS[c.type];
        let tot = 0; for (const k in opts) tot += opts[k];
        let r = this.r() * tot;
        for (const k in opts) { r -= opts[k]; if (r <= 0) { c.target = k; break; } }
        c.type = c.target;
        c.timer = 900 + this.r() * 3600;
        c.windSpd = clamp(c.windSpd + (this.r() - 0.5) * 4 + (c.type === 'STORM' ? 6 : 0), 1, 22);
        c.windDir = (c.windDir + (this.r() - 0.5) * 40 + 360) % 360;
        if (c.type === 'STORM' && previousType !== 'STORM') this._maybeCreateHurricane(c);
      }
      const tgt = WX_TYPES[c.type];
      const k = 1 - Math.exp(-sdt / 400);
      for (const p in tgt) c.cur[p] = lerp(c.cur[p], tgt[p], k);
      c.surfaceWetness = advanceSurfaceWetness(c.surfaceWetness, c.cur.precip, c.windSpd, sdt);
      c.surfaceWaterMm = advanceSurfaceWaterMm(c.surfaceWaterMm, c.cur.precip, c.windSpd, sdt);
    }
    this.surfaceTextureTimer += dt;
    if (this.surfaceTextureTimer >= 0.5) {
      this.surfaceTextureTimer = 0;
      for (const cell of this.cells) {
        const k = (cell.j * CX + cell.i) * 4;
        this.surfaceWetnessData[k] = Math.round(clamp(cell.surfaceWetness, 0, 1) * 255);
        this.surfaceWetnessData[k + 1] = Math.round(clamp((cell.surfaceWaterMm || 0) / 6.5, 0, 1) * 255);
      }
      this.surfaceWetnessTexture.needsUpdate = true;
    }
    this._updateSevereSystems(sdt);
    // A short, uneven flash lights the cloud shader and the surrounding scene.
    this.lightningLife = Math.max(0, this.lightningLife - dt);
    const flashFade = this.lightningLife > 0
      ? clamp(this.lightningLife / this.lightningDuration, 0, 1)
      : 0;
    const flicker = flashFade > 0.55 ? 1 : (0.35 + 0.65 * Math.max(0, Math.sin(this.time * 58)));
    this.lightning = flashFade * flicker;
    if (this.lightningBoltMaterial) this.lightningBoltMaterial.opacity = flashFade;
    if (this.lightningAmbient) this.lightningAmbient.intensity = this.lightning * 1.35;
    if (this.lightningPoint) this.lightningPoint.intensity = this.lightning * 180000;
    if (this.lightningBoltGroup) this.lightningBoltGroup.visible = flashFade > 0;
  }

  // ------------- Clouds -------------
  buildClouds() {
    this.puffTex = puffTexture();
    this.maxPuffs = 14000;
    const g = new THREE.InstancedBufferGeometry();
    const base = new THREE.PlaneGeometry(1, 1);
    g.index = base.index;
    g.setAttribute('position', base.attributes.position);
    g.setAttribute('uv', base.attributes.uv);
    this.iPos = new Float32Array(this.maxPuffs * 4); // xyz, size
    this.iData = new Float32Array(this.maxPuffs * 4); // opacity, shade(height in cluster), rot, darkness
    g.setAttribute('iPos', new THREE.InstancedBufferAttribute(this.iPos, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('iData', new THREE.InstancedBufferAttribute(this.iData, 4).setUsage(THREE.DynamicDrawUsage));
    g.instanceCount = 0;
    this.cloudU = {
      map: { value: this.puffTex }, sunDir: { value: new THREE.Vector3(0, 1, 0) }, sunColor: { value: new THREE.Color(1, 1, 1) },
      ambient: { value: new THREE.Color(0.6, 0.65, 0.7) }, fogColor: { value: new THREE.Color() }, fogDensity: { value: 0.00002 },
      flash: { value: 0 },
    };
    this.cloudMat = new THREE.ShaderMaterial({
      uniforms: this.cloudU,
      vertexShader: `
        attribute vec4 iPos; attribute vec4 iData;
        varying vec2 vUv; varying vec4 vData; varying float vFogDepth; varying vec3 vWorld; varying vec3 vView;
        #include <common>
        #include <logdepthbuf_pars_vertex>
        void main(){
          vUv = uv; vData = iData;
          vec4 mvC = modelViewMatrix * vec4(iPos.xyz, 1.0);
          float c = cos(iData.z), s = sin(iData.z);
          vec2 p = vec2(position.x * c - position.y * s, position.x * s + position.y * c) * iPos.w;
          mvC.xy += p;
          vWorld = iPos.xyz;
          vView = normalize(iPos.xyz - cameraPosition);
          vFogDepth = -mvC.z;
          gl_Position = projectionMatrix * mvC;
          #include <logdepthbuf_vertex>
        }`,
      fragmentShader: `
        uniform sampler2D map; uniform vec3 sunDir; uniform vec3 sunColor; uniform vec3 ambient; uniform vec3 fogColor; uniform float fogDensity; uniform float flash;
        varying vec2 vUv; varying vec4 vData; varying float vFogDepth; varying vec3 vWorld; varying vec3 vView;
        #include <logdepthbuf_pars_fragment>
        void main(){
          #include <logdepthbuf_fragment>
          vec4 t = texture2D(map, vUv);
          float a = t.a * vData.x;
          // Fade every billboard to zero alpha before its quad boundary. The
          // texture's noisy lobes must never leave a visible rectangular edge.
          vec2 q = vUv - 0.5;
          float radial = length(q) * 2.0;
          a *= 1.0 - smoothstep(0.76, 0.995, radial);
          // soften near camera to avoid hard sprite edges when flying through
          a *= smoothstep(8.0, 120.0, vFogDepth);
          if (a < 0.004) discard;
          float h = vData.y; // 0 bottom .. 1 top of cluster
          float edge = 1.0 - smoothstep(0.48, 1.0, radial);
          float sunUp = clamp(sunDir.y * 2.0 + 0.2, 0.0, 1.0);
          float fwd = pow(clamp(dot(vView, sunDir), 0.0, 1.0), 6.0);
          float lit = clamp(0.28 + h * 0.82 + q.y * 0.30, 0.0, 1.0);
          float underside = 1.0 - smoothstep(0.12, 0.88, h);
          float rim = pow(clamp(1.0 - abs(radial - 0.68) * 2.0, 0.0, 1.0), 2.0);
          vec3 shadowC = ambient * mix(0.42, 0.82, h) * (1.0 - vData.w * 0.62);
          vec3 col = mix(shadowC, sunColor * 1.08 + ambient * 0.24, lit * sunUp * (1.0 - vData.w * 0.66));
          col *= mix(0.82, 1.0, edge);
          col += sunColor * fwd * (1.0 - t.a) * 1.65 * sunUp;
          col += sunColor * rim * fwd * 0.42 * sunUp;
          col *= 1.0 - underside * vData.w * 0.12;
          col += vec3(0.8, 0.85, 1.0) * flash * (1.0 - h * 0.5);
          float fogF = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
          col = mix(col, fogColor, clamp(fogF, 0.0, 1.0));
          gl_FragColor = vec4(col * a, a);
        }`,
      transparent: true, depthWrite: false, blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    this.clouds = new THREE.Mesh(g, this.cloudMat);
    this.clouds.frustumCulled = false;
    this.clouds.renderOrder = 5;
    this.scene.add(this.clouds);
    this.clusterCache = new Map();
    this.activeClusters = [];
    this.cloudCenter = null;
    this.sortTimer = 0;
  }

  // One batched decal layer projects soft, wind-shifted cloud shadows onto nearby
  // terrain. It is visual-only and never allocates per-cloud shadow lights.
  buildCloudShadows() {
    const size = 96, data = new Uint8Array(size * size * 4);
    const noise = makeNoise(12041);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const u = (x + 0.5 - size * 0.5) / (size * 0.5);
      const v = (y + 0.5 - size * 0.5) / (size * 0.5);
      const radius = Math.sqrt(u * u + v * v);
      const breakup = noise.fbm(x / 17, y / 17, 3) * 0.5 + 0.5;
      const edge = smoothstep(1.16, 0.54, radius + (breakup - 0.5) * 0.18);
      const alpha = clamp(edge * (0.68 + breakup * 0.26), 0, 1);
      const k = (y * size + x) * 4;
      data[k] = data[k + 1] = data[k + 2] = 255;
      data[k + 3] = Math.round(alpha * 255);
    }
    this.cloudShadowTexture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    this.cloudShadowTexture.colorSpace = THREE.NoColorSpace;
    this.cloudShadowTexture.magFilter = THREE.LinearFilter;
    this.cloudShadowTexture.minFilter = THREE.LinearMipmapLinearFilter;
    this.cloudShadowTexture.generateMipmaps = true;
    this.cloudShadowTexture.needsUpdate = true;
    const geometry = new THREE.PlaneGeometry(1, 1);
    geometry.rotateX(-Math.PI / 2);
    const material = new THREE.MeshBasicMaterial({
      color: 0xffffff, map: this.cloudShadowTexture, transparent: true,
      opacity: 0.34, depthWrite: false, depthTest: true,
      blending: THREE.MultiplyBlending, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    });
    this.shadowLimit = 128;
    this.cloudShadowMesh = new THREE.InstancedMesh(geometry, material, this.shadowLimit);
    this.cloudShadowMesh.name = 'Regional Cloud Shadows';
    this.cloudShadowMesh.count = 0;
    this.cloudShadowMesh.frustumCulled = false;
    this.cloudShadowMesh.renderOrder = 2.7;
    this.cloudShadowMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scene.add(this.cloudShadowMesh);
    this.shadowDummy = new THREE.Object3D();
    this.shadowColor = new THREE.Color();
  }

  buildSevereWeatherVisuals() {
    this.tornadoVisual = new THREE.Group();
    this.tornadoVisual.name = 'Regional Tornado Funnel';
    const outer = new THREE.Mesh(
      new THREE.CylinderGeometry(310, 46, 2350, 22, 18, true),
      new THREE.MeshBasicMaterial({ color: 0x77818a, transparent: true, opacity: 0.38, depthWrite: false, side: THREE.DoubleSide })
    );
    outer.position.y = 1175;
    const inner = new THREE.Mesh(
      new THREE.CylinderGeometry(178, 18, 2050, 18, 16, true),
      new THREE.MeshBasicMaterial({ color: 0x39434d, transparent: true, opacity: 0.24, depthWrite: false, side: THREE.DoubleSide })
    );
    inner.position.y = 1060;
    const dust = new THREE.Mesh(
      new THREE.TorusGeometry(190, 42, 8, 34),
      new THREE.MeshBasicMaterial({ color: 0x817b70, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide })
    );
    dust.rotation.x = Math.PI / 2; dust.position.y = 55;
    this.tornadoVisual.add(outer, inner, dust);
    this.tornadoVisual.visible = false;
    this.tornadoVisual.renderOrder = 5.8;
    this.scene.add(this.tornadoVisual);
  }

  _updateCloudShadows(camPos, sky, dt) {
    if (!this.cloudShadowMesh) return;
    this.cloudShadowTimer -= Math.max(0, dt || 0);
    if (this.cloudShadowTimer > 0) return;
    this.cloudShadowTimer = 0.48;
    const sun = sky?.sunDir;
    if (!sun || sun.y < 0.14 || (sky.sun?.intensity || 0) < 0.08 || !this.nearClusters?.length) {
      this.cloudShadowMesh.count = 0;
      this.cloudShadowMesh.visible = false;
      return;
    }
    const candidates = [];
    for (const cloud of this.nearClusters) {
      const ground = Math.max(0, heightAt(cloud.x, cloud.z));
      const altitude = (cloud.y0 + cloud.y1) * 0.5 - ground;
      if (altitude < 180 || altitude > 8200) continue;
      const shade = clamp((cloud.dark || 0) * 0.72 + (1 - cloud.vis) * 0.12, 0, 0.42);
      if (shade < 0.055) continue;
      const x = cloud.x - (sun.x / Math.max(0.14, sun.y)) * altitude * 0.88;
      const z = cloud.z - (sun.z / Math.max(0.14, sun.y)) * altitude * 0.88;
      const distance = Math.hypot(x - camPos.x, z - camPos.z);
      if (distance > 59000) continue;
      candidates.push({ x, z, shade, sx: cloud.sx, sz: cloud.sz, score: shade / (1 + distance / 24000) });
    }
    candidates.sort((a, b) => b.score - a.score);
    const count = Math.min(this.shadowLimit, candidates.length);
    const dummy = this.shadowDummy, color = this.shadowColor;
    for (let i = 0; i < count; i++) {
      const cloud = candidates[i];
      const ground = Math.max(0, heightAt(cloud.x, cloud.z));
      dummy.position.set(cloud.x, ground + 2.2, cloud.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(cloud.sx * 2.05, cloud.sz * 2.05, 1);
      dummy.updateMatrix();
      this.cloudShadowMesh.setMatrixAt(i, dummy.matrix);
      const darken = clamp(cloud.shade * 0.58, 0.025, 0.24);
      color.setRGB(1 - darken, 1 - darken * 0.92, 1 - darken * 0.78);
      this.cloudShadowMesh.setColorAt(i, color);
    }
    this.cloudShadowMesh.count = count;
    this.cloudShadowMesh.visible = count > 0;
    if (count) {
      this.cloudShadowMesh.instanceMatrix.needsUpdate = true;
      if (this.cloudShadowMesh.instanceColor) this.cloudShadowMesh.instanceColor.needsUpdate = true;
    }
  }

  _updateTornadoVisual(camPos, dt) {
    const tornado = this.tornadoes.length
      ? this.tornadoes.reduce((best, item) =>
        Math.hypot(item.x - camPos.x, item.z - camPos.z) <
        Math.hypot(best.x - camPos.x, best.z - camPos.z) ? item : best, this.tornadoes[0])
      : null;
    if (!tornado) { this.tornadoVisual.visible = false; return; }
    const distance = Math.hypot(tornado.x - camPos.x, tornado.z - camPos.z);
    if (distance > 105000) { this.tornadoVisual.visible = false; return; }
    const ground = Math.max(0, heightAt(tornado.x, tornado.z));
    this.tornadoVisual.position.set(tornado.x, ground, tornado.z);
    this.tornadoVisual.rotation.y = tornado.age * (tornado.rotation || 1) * 0.42;
    const size = 0.62 + tornado.intensity * 0.58;
    this.tornadoVisual.scale.set(size, 0.82 + tornado.intensity * 0.34, size);
    const fade = 1 - smoothstep(72000, 105000, distance);
    this.tornadoVisual.children[0].material.opacity = (0.22 + tornado.intensity * 0.23) * fade;
    this.tornadoVisual.children[1].material.opacity = (0.12 + tornado.intensity * 0.16) * fade;
    this.tornadoVisual.children[2].material.opacity = (0.16 + tornado.intensity * 0.2) * fade;
    this.tornadoVisual.visible = fade > 0.01;
  }

  // Close-range wisps are separate from the distant cloud billboards. They are
  // real world-space particles advected by wind, so the aircraft naturally flies
  // through them instead of carrying a white overlay attached to the camera.
  buildFlyThroughClouds() {
    const count = 560;
    const base = new THREE.PlaneGeometry(1, 1);
    const g = new THREE.InstancedBufferGeometry();
    g.index = base.index;
    g.setAttribute('position', base.attributes.position);
    g.setAttribute('uv', base.attributes.uv);
    this.wispPos = new Float32Array(count * 4);
    this.wispData = new Float32Array(count * 4);
    g.setAttribute('iPos', new THREE.InstancedBufferAttribute(this.wispPos, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('iData', new THREE.InstancedBufferAttribute(this.wispData, 4).setUsage(THREE.DynamicDrawUsage));
    g.instanceCount = 0;
    this.wispUniforms = {
      map: { value: wispTexture() },
      fogColor: { value: new THREE.Color(0x9aa8b8) },
      fogDensity: { value: 0.00002 },
      sunColor: { value: new THREE.Color(1, 1, 1) },
      flash: { value: 0 },
    };
    this.wispMaterial = new THREE.ShaderMaterial({
      uniforms: this.wispUniforms,
      vertexShader: `
        attribute vec4 iPos; attribute vec4 iData;
        varying vec2 vUv; varying vec4 vData; varying float vFogDepth;
        #include <common>
        #include <logdepthbuf_pars_vertex>
        void main() {
          vUv = uv; vData = iData;
          vec4 mvC = modelViewMatrix * vec4(iPos.xyz, 1.0);
          float c = cos(iData.y), s = sin(iData.y);
          vec2 p = vec2(position.x * c - position.y * s, position.x * s + position.y * c);
          p.x *= iData.z;
          mvC.xy += p * iPos.w;
          vFogDepth = -mvC.z;
          gl_Position = projectionMatrix * mvC;
          #include <logdepthbuf_vertex>
        }`,
      fragmentShader: `
        uniform sampler2D map; uniform vec3 fogColor; uniform vec3 sunColor;
        uniform float fogDensity; uniform float flash;
        varying vec2 vUv; varying vec4 vData; varying float vFogDepth;
        #include <logdepthbuf_pars_fragment>
        void main() {
          #include <logdepthbuf_fragment>
          float tex = texture2D(map, vUv).a;
          float a = tex * vData.x;
          a *= smoothstep(2.0, 10.0, vFogDepth);
          if (a < 0.003) discard;
          vec3 col = mix(vec3(0.66, 0.73, 0.82), vec3(0.96, 0.98, 1.0), 0.24 + vData.w * 0.32);
          col = mix(col, sunColor, 0.08 + flash * 0.22);
          float fogF = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
          col = mix(col, fogColor, clamp(fogF * 0.62, 0.0, 0.72));
          gl_FragColor = vec4(col * a, a);
        }`,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      side: THREE.DoubleSide,
    });
    this.wispMesh = new THREE.Mesh(g, this.wispMaterial);
    this.wispMesh.name = 'Cloud Fly-Through Wisps';
    this.wispMesh.frustumCulled = false;
    this.wispMesh.renderOrder = 5.5;
    this.scene.add(this.wispMesh);
    this.wispWind = new THREE.Vector3();
    this.wispStrength = 0;
    this.wispParticles = Array.from({ length: count }, () => ({
      pos: new THREE.Vector3(), age: 99, life: 3, size: 15, aspect: 1.5,
      rotation: 0, opacity: 0.4, driftY: 0, initialized: false,
    }));
  }
  respawnCloudWisp(p, center) {
    const angle = this.r() * Math.PI * 2;
    const radius = 24 + this.r() * 155;
    p.pos.set(
      center.x + Math.cos(angle) * radius,
      center.y + (this.r() - 0.5) * 84,
      center.z + Math.sin(angle) * radius,
    );
    p.life = 2.6 + this.r() * 3.8;
    p.age = this.r() * p.life * 0.24;
    p.size = 9 + this.r() * 22;
    p.aspect = 1.0 + this.r() * 1.8;
    p.rotation = this.r() * Math.PI * 2;
    p.opacity = 0.28 + this.r() * 0.46;
    p.driftY = (this.r() - 0.5) * 1.3;
    p.initialized = true;
  }
  updateFlyThroughClouds(center, cameraPos, sky, dt) {
    const density = this.cloudDensityAt(center);
    const target = smoothstep(0.035, 0.58, density);
    const fadeRate = target > this.wispStrength ? 2.8 : 0.95;
    this.wispStrength += (target - this.wispStrength) * (1 - Math.exp(-dt * fadeRate));
    this.wispUniforms.fogColor.value.copy(this.scene.fog.color);
    this.wispUniforms.fogDensity.value = this.scene.fog.density * 0.72;
    this.wispUniforms.sunColor.value.copy(sky.sun.color).multiplyScalar(lerp(0.12, 1.0, sky.dayFactor));
    this.wispUniforms.flash.value = this.lightning;
    const particles = this.wispParticles;
    const n = Math.min(particles.length, this.wispLimit || particles.length);
    if (this.wispStrength < 0.004 && density < 0.004) {
      this.wispMesh.geometry.instanceCount = 0;
      return;
    }
    this.windAt(center.x, center.y, center.z, this.wispWind);
    const maxRangeSq = 230 * 230;
    for (let i = 0; i < n; i++) {
      const p = particles[i];
      let distSq = p.initialized ? p.pos.distanceToSquared(center) : Infinity;
      if (!p.initialized || p.age >= p.life || distSq > maxRangeSq) {
        this.respawnCloudWisp(p, center);
        distSq = p.pos.distanceToSquared(center);
      } else {
        p.age += dt;
        // Wind moves the suspended droplets; aircraft motion through this field
        // produces the fast backward flow seen along the wing and windows.
        p.pos.addScaledVector(this.wispWind, dt);
        p.pos.y += p.driftY * dt;
        distSq = p.pos.distanceToSquared(center);
        if (distSq > maxRangeSq) {
          this.respawnCloudWisp(p, center);
          distSq = p.pos.distanceToSquared(center);
        }
      }
      const k = i * 4;
      const rangeFade = smoothstep(230, 90, Math.sqrt(distSq));
      const fadeIn = smoothstep(0, 0.38, p.age);
      const fadeOut = smoothstep(p.life, p.life - 0.72, p.age);
      const alpha = this.wispStrength * p.opacity * rangeFade * fadeIn * fadeOut;
      this.wispPos[k] = p.pos.x;
      this.wispPos[k + 1] = p.pos.y;
      this.wispPos[k + 2] = p.pos.z;
      this.wispPos[k + 3] = p.size;
      this.wispData[k] = alpha;
      this.wispData[k + 1] = p.rotation;
      this.wispData[k + 2] = p.aspect;
      this.wispData[k + 3] = clamp(0.35 + sky.dayFactor * 0.5 + this.lightning * 0.2, 0, 1);
    }
    const geometry = this.wispMesh.geometry;
    geometry.instanceCount = n;
    geometry.attributes.iPos.needsUpdate = true;
    geometry.attributes.iData.needsUpdate = true;
  }

  // clusters per cell are deterministic slots; their visibility depends on cell cover
  cellClusters(ci, cj) {
    const key = ci + ',' + cj;
    if (this.clusterCache.has(key)) return this.clusterCache.get(key);
    const list = [];
    const R = rng(ci * 7919 + cj * 104729 + 13);
    const n = this.cloudClusterCount || 70;
    for (let k = 0; k < n; k++) {
      const x = X0 + (ci + R()) * CELL, z = Z0 + (cj + R()) * CELL;
      const rank = R();
      const sx = 500 + R() * 1400, sz = 500 + R() * 1400;
      const puffs = [];
      const np = (this.cloudPuffBase || 14) + Math.floor(R() * 7);
      for (let p = 0; p < np; p++) {
        const a = R() * Math.PI * 2, rr = Math.sqrt(R());
        const px = Math.cos(a) * rr, pz = Math.sin(a) * rr;
        const py = R(); // vertical fraction, domed shape
        const dome = 1 - (px * px + pz * pz) * 0.75;
        puffs.push({ px, pz, py: py * dome, size: 0.55 + R() * 0.6, rot: R() * 6.28 });
      }
      list.push({ x, z, rank, sx, sz, puffs, seed: R() });
    }
    this.clusterCache.set(key, list);
    return list;
  }
  updateClouds(camPos, sky, dt, aircraftPos = null) {
    const U = this.cloudU;
    const day = sky.dayFactor;
    const localWeather = this.sample(camPos.x, camPos.z);
    const directSun = clamp((sky.sun?.intensity || 0) / 3.6, 0, 1);
    const diffuseSky = clamp((sky.hemi?.intensity || 0) / 1.24, 0, 1);
    U.sunDir.value.copy(sky.sunDir);
    // Cloud tops receive the same cloud-attenuated direct light as the terrain;
    // diffuse sky fill remains soft so overcast decks are shaded, not black.
    U.sunColor.value.copy(sky.sun.color).multiplyScalar(Math.max(0.025, directSun));
    U.ambient.value.setRGB(0.58, 0.64, 0.72)
      .multiplyScalar(lerp(0.035, 0.78, day) * lerp(1, 0.84, localWeather.cover) * lerp(0.72, 1, diffuseSky));
    if (sky.state.golden > 0) U.sunColor.value.lerp(new THREE.Color(1.0, 0.55, 0.3), sky.state.golden * 0.6);
    U.fogColor.value.copy(this.scene.fog.color);
    U.fogDensity.value = this.scene.fog.density * 0.55;
    U.flash.value = this.lightning;
    this.updateFlyThroughClouds(aircraftPos || camPos, camPos, sky, dt);
    // Advect the regional cloud field with the wind at cloud-base altitude.
    const terrainY = heightAt(camPos.x, camPos.z);
    const cloudLevel = terrainY + Math.max(1400, localWeather.base + 850);
    this.windAt(camPos.x, cloudLevel, camPos.z, this.cloudWind);
    this.cloudDrift.x += this.cloudWind.x * dt * 0.55;
    this.cloudDrift.y += this.cloudWind.z * dt * 0.55;
    const wrapWorld = (value, min, span) => ((value - min) % span + span) % span + min;
    // rebuild instance buffer every so often
    this.sortTimer -= dt;
    if (this.sortTimer > 0) {
      this._updateCloudShadows(camPos, sky, dt);
      this._updateTornadoVisual(camPos, dt);
      return;
    }
    this.sortTimer = 0.25;
    const R = 45000;
    const items = [];
    const ci0 = Math.floor((camPos.x - R - X0) / CELL), ci1 = Math.floor((camPos.x + R - X0) / CELL);
    const cj0 = Math.floor((camPos.z - R - Z0) / CELL), cj1 = Math.floor((camPos.z + R - Z0) / CELL);
    this.nearClusters = [];
    for (let cj = Math.max(0, cj0); cj <= Math.min(CZ - 1, cj1); cj++) for (let ci = Math.max(0, ci0); ci <= Math.min(CX - 1, ci1); ci++) {
      for (const cl of this.cellClusters(ci, cj)) {
        const cx = wrapWorld(cl.x + this.cloudDrift.x, X0, WORLD.x1 - WORLD.x0);
        const cz = wrapWorld(cl.z + this.cloudDrift.y, Z0, WORLD.z1 - WORLD.z0);
        const d = Math.hypot(cx - camPos.x, cz - camPos.z);
        if (d > R) continue;
        const s = this.sample(cx, cz);
        // fade in clusters by rank vs cover
        const vis = smoothstep(cl.rank, cl.rank + 0.12, s.cover * 1.08);
        if (vis <= 0.01) continue;
        const ground = Math.max(0, heightAt(cx, cz));
        const fog = s.type === 'FOG' || s.base < 80;
        const base = ground + (fog ? 15 : s.base);
        const thick = s.thick * (0.55 + cl.seed * 0.7);
        const stratus = s.cover > 0.8 || fog;
        const sx = stratus ? cl.sx * 1.9 : cl.sx, sz = stratus ? cl.sz * 1.9 : cl.sz;
        const th = stratus ? Math.min(thick, fog ? 140 : 700) : thick;
        const dark = clamp(s.precip * 0.9 + (s.cover - 0.6) * 0.6, 0, 1);
        // Independent low, mid and high altitude decks add depth to the sky.
        const layers = fog ? [{ y: 0, cover: 0, alpha: 0.75, scale: 1 }]
          : [{ y: 0, cover: 0, alpha: 0.92, scale: 1, thickness: 1 },
            { y: 2800 + cl.seed * 1100, cover: 0.18, alpha: 0.64, scale: 1.30, thickness: 0.82 },
            { y: 6500 + cl.seed * 1800, cover: 0.40, alpha: 0.43, scale: 1.68, thickness: 0.58 },
            { y: 9800 + cl.seed * 1400, cover: 0.68, alpha: 0.22, scale: 2.05, thickness: 0.30 }];
        for (let li = 0; li < layers.length; li++) {
          const layer = layers[li], layerVis = li === 0 ? vis : smoothstep(cl.rank + layer.cover, cl.rank + layer.cover + 0.16, s.cover * 1.12);
          if (layerVis <= 0.015) continue;
          const lx = cx + (li ? Math.sin(cl.seed * 19 + li) * 620 * li : 0);
          const lz = cz + (li ? Math.cos(cl.seed * 23 + li) * 620 * li : 0);
          const layerBase = base + layer.y, lsx = sx * layer.scale, lsz = sz * layer.scale;
          const layerThick = Math.max(180, th * (layer.thickness ?? 1));
          this.nearClusters.push({ x: lx, z: lz, y0: layerBase, y1: layerBase + layerThick, sx: lsx, sz: lsz, vis: layerVis, dark });
          for (const p of cl.puffs) {
            const px = lx + p.px * lsx, pz = lz + p.pz * lsz, py = layerBase + p.py * layerThick + layerThick * 0.1;
            const size = p.size * (stratus ? Math.max(lsx, lsz) * 0.75 : Math.min(layerThick * 1.1, Math.max(lsx, lsz) * 0.9) + 250);
            const dd = Math.hypot(px - camPos.x, py - camPos.y, pz - camPos.z);
            items.push([dd, px, py, pz, size, layerVis * layer.alpha * (fog ? 0.75 : 0.9), p.py, p.rot + li * 0.37, dark]);
          }
        }
      }
    }

    // Mature supercells build a tall, irregular cumulonimbus tower and spreading
    // anvil. These puffs are tied to each moving weather cell and share the same
    // capped instance buffer as ordinary clouds.
    for (const storm of this.convectiveCells) {
      const distance = Math.hypot(storm.x - camPos.x, storm.z - camPos.z);
      if (distance > R + 11000 || storm.fade < 0.02) continue;
      const ground = Math.max(0, heightAt(storm.x, storm.z));
      const wx = this.sample(storm.x, storm.z);
      const base = ground + Math.max(420, wx.base);
      this.nearClusters.push({
        x: storm.x, z: storm.z, y0: base, y1: base + 14200,
        sx: 6800, sz: 6800, vis: 0.9 * storm.fade, dark: 0.48,
      });
      for (const puff of storm.puffs) {
        const px = storm.x + puff.x, pz = storm.z + puff.z;
        const py = base + 900 + puff.h * 13200;
        const dd = Math.hypot(px - camPos.x, py - camPos.y, pz - camPos.z);
        items.push([
          dd, px, py, pz, puff.size,
          (puff.h > 0.82 ? 0.42 : 0.62) * storm.fade,
          puff.h, puff.rot, 0.48,
        ]);
      }
    }

    // Spiral high cloud bands orbit a rare tropical cyclone. The sample field
    // below the sprites simultaneously creates its rain bands and comparatively
    // clear central eye, so this is a visual expression of a real weather system.
    for (const hurricane of this.hurricanes) {
      const distance = Math.hypot(hurricane.x - camPos.x, hurricane.z - camPos.z);
      if (distance > R + hurricane.radius || hurricane.fade < 0.02) continue;
      const ground = Math.max(0, heightAt(hurricane.x, hurricane.z));
      this.nearClusters.push({
        x: hurricane.x, z: hurricane.z, y0: ground + 4200, y1: ground + 13200,
        sx: hurricane.radius * 1.12, sz: hurricane.radius * 1.12,
        vis: 0.88 * hurricane.fade, dark: 0.42,
      });
      const bands = 56;
      for (let i = 0; i < bands; i++) {
        const t = i / (bands - 1);
        const radius = hurricane.radius * (0.18 + t * 0.82);
        const angle = hurricane.phase + t * Math.PI * 5.4 + Math.sin(t * 8) * 0.12;
        const px = hurricane.x + Math.cos(angle) * radius;
        const pz = hurricane.z + Math.sin(angle) * radius;
        const py = ground + 7300 + Math.sin(angle * 1.6) * 620;
        const dd = Math.hypot(px - camPos.x, py - camPos.y, pz - camPos.z);
        items.push([
          dd, px, py, pz, 2600 + (1 - t) * 1000,
          (0.17 + hurricane.intensity * 0.16) * hurricane.fade,
          0.74, angle, 0.45,
        ]);
      }
    }

    // Drop procedural cluster data outside the nearby weather window so memory
    // cannot accumulate for every region visited during the session.
    const keepI0 = Math.max(0, ci0 - 1), keepI1 = Math.min(CX - 1, ci1 + 1);
    const keepJ0 = Math.max(0, cj0 - 1), keepJ1 = Math.min(CZ - 1, cj1 + 1);
    for (const key of this.clusterCache.keys()) {
      const [ci, cj] = key.split(',').map(Number);
      if (ci < keepI0 || ci > keepI1 || cj < keepJ0 || cj > keepJ1) this.clusterCache.delete(key);
    }
    items.sort((a, b) => b[0] - a[0]);
    const n = Math.min(items.length, this.puffLimit || this.maxPuffs);
    const off = items.length - n;
    for (let k = 0; k < n; k++) {
      const it = items[k + off];
      this.iPos[k * 4] = it[1]; this.iPos[k * 4 + 1] = it[2]; this.iPos[k * 4 + 2] = it[3]; this.iPos[k * 4 + 3] = it[4];
      this.iData[k * 4] = it[5]; this.iData[k * 4 + 1] = it[6]; this.iData[k * 4 + 2] = it[7]; this.iData[k * 4 + 3] = it[8];
    }
    const g = this.clouds.geometry;
    g.instanceCount = n;
    g.attributes.iPos.needsUpdate = true;
    g.attributes.iData.needsUpdate = true;
    this.puffCount = n;
    this._updateCloudShadows(camPos, sky, dt);
    this._updateTornadoVisual(camPos, dt);
  }
  // Density 0..1 of cloud at a point (for fog/visibility/turbulence)
  cloudDensityAt(p) {
    if (!this.nearClusters) return 0;
    let d = 0;
    for (const c of this.nearClusters) {
      if (p.y < c.y0 - 50 || p.y > c.y1 + 80) continue;
      const nx = (p.x - c.x) / c.sx, nz = (p.z - c.z) / c.sz;
      const r = nx * nx + nz * nz;
      if (r > 1.1) continue;
      const hy = (p.y - c.y0) / Math.max(1, c.y1 - c.y0);
      const dome = 1 - r * 0.75;
      if (hy > dome + 0.1) continue;
      d = Math.max(d, smoothstep(1.1, 0.5, r) * c.vis * smoothstep(-0.15, 0.1, hy) * smoothstep(dome + 0.15, dome - 0.1, hy));
    }
    return d;
  }
  turbulenceAt(p, agl) {
    const s = this.sample(p.x, p.z);
    const inCloud = this.cloudDensityAt(p);
    const insideWeatherLayer = p.y >= s.base && p.y <= s.base + s.thick;
    // Clear air retains gentle thermal bumps; windier low levels add a little chop.
    let t = 0.12 + s.turb * (agl < 900 ? 0.6 + s.windSpd / 25 : 0.4);
    // Cloud interiors add irregular vertical movement, strongest in broken convective layers.
    t += inCloud * (0.48 + s.turb * 0.85);
    // Rain bands are bumpier than smooth overcast; thunderstorms remain the strongest region.
    if (insideWeatherLayer && s.precip > 0.2) t += s.precip * 0.16;
    if (s.type === 'STORM' && insideWeatherLayer) t += 0.72;
    for (const storm of this.convectiveCells) {
      const d = Math.hypot(p.x - storm.x, p.z - storm.z);
      if (d < 19000) t += (0.22 + (1 - d / 19000) * 0.46) * storm.fade;
    }
    for (const tornado of this.tornadoes) {
      const d = Math.hypot(p.x - tornado.x, p.z - tornado.z);
      if (d < tornado.radius * 3.2) t += tornado.intensity * (1 - d / (tornado.radius * 3.2)) * 1.1;
    }
    if (s.severe === 'HURRICANE') t += s.severeStrength * 0.54;
    // Shared scale feeds player flight dynamics, autopilot sensing and AI traffic.
    return clamp(t * (clamp(this.turbulenceIntensity || 35, 1, 100) / 35), 0, 3.0);
  }

  // ------------- Rain -------------
  buildRain() {
    const N = 9000;
    const pos = new Float32Array(N * 6);
    this.rainSeeds = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) { this.rainSeeds[i * 3] = Math.random(); this.rainSeeds[i * 3 + 1] = Math.random(); this.rainSeeds[i * 3 + 2] = Math.random(); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.rain = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xaab4c0, transparent: true, opacity: 0.0, depthWrite: false }));
    this.rain.frustumCulled = false;
    this.rain.renderOrder = 6;
    this.scene.add(this.rain);
    this.rainT = 0;
  }
  updateRain(camPos, camVel, precip, dt, belowBase) {
    const intensity = clamp(precip, 0, 1);
    const on = intensity > 0.1 && belowBase;
    this.rain.material.opacity = on ? 0.08 + intensity * 0.42 : 0;
    if (!on) { this.rain.geometry.setDrawRange(0, 0); return; }

    this.rainT += dt;
    const N = this.rainSeeds.length / 3;
    const box = 110;
    const fall = lerp(7.5, 11.5, intensity);
    const p = this.rain.geometry.attributes.position.array;
    const cnt = Math.min(this.rainLimit || N, Math.floor(N * clamp((intensity - 0.06) / 0.94, 0, 1)));
    const wind = this.windAt(camPos.x, camPos.y, camPos.z, this.rainWind);
    // Wind and camera motion both affect the streak direction when viewed from the aircraft.
    const vx = -((camVel?.x || 0) * 0.025 + wind.x * 0.14);
    const vy = -fall * 0.06 - (camVel?.y || 0) * 0.04;
    const vz = -((camVel?.z || 0) * 0.025 + wind.z * 0.14);

    for (let i = 0; i < N; i++) {
      const k = i * 6;
      const sx = this.rainSeeds[i * 3], sy = this.rainSeeds[i * 3 + 1], sz = this.rainSeeds[i * 3 + 2];
      const y = ((sy * box - this.rainT * fall * (0.8 + sx * 0.4)) % box + box) % box - box / 2;
      const x = camPos.x + (sx - 0.5) * box;
      const z = camPos.z + (sz - 0.5) * box;
      p[k] = x; p[k + 1] = camPos.y + y; p[k + 2] = z;
      p[k + 3] = x + vx * 2;
      p[k + 4] = camPos.y + y + vy * 8 - 0.9;
      p[k + 5] = z + vz * 2;
    }
    this.rain.geometry.setDrawRange(0, cnt * 2);
    this.rain.geometry.attributes.position.needsUpdate = true;
  }
  buildLightning() {
    this.lightningBoltGroup = new THREE.Group();
    this.lightningBoltGroup.name = 'Weather Lightning';
    this.lightningBoltGroup.visible = false;
    this.scene.add(this.lightningBoltGroup);

    this.lightningBoltMaterial = new THREE.LineBasicMaterial({
      color: 0xdcecff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    this.lightningAmbient = new THREE.AmbientLight(0xaacbff, 0);
    this.lightningPoint = new THREE.PointLight(0xc5dcff, 0, 16000, 1.4);
    this.scene.add(this.lightningAmbient, this.lightningPoint);
  }
  createLightning(camPos) {
    // Dispose the previous strike's geometry before replacing it.
    for (const child of [...this.lightningBoltGroup.children]) {
      if (child.geometry) child.geometry.dispose();
      this.lightningBoltGroup.remove(child);
    }

    const x0 = camPos.x + (this.r() - 0.5) * 5200;
    const z0 = camPos.z + (this.r() - 0.5) * 5200;
    const ground = heightAt(x0, z0);
    const wx = this.sample(x0, z0);
    const cloudBase = ground + Math.max(650, wx.base);
    const top = Math.max(cloudBase + Math.max(1000, wx.thick), camPos.y + 1400);
    const bottom = ground + 8 + this.r() * 24;
    const points = [new THREE.Vector3(x0, top, z0)];
    let x = x0, z = z0;
    const steps = 18;

    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      x += (this.r() - 0.5) * 180;
      z += (this.r() - 0.5) * 150;
      const y = lerp(top, bottom, t);
      points.push(new THREE.Vector3(x, y, z));
    }

    this.lightningBoltGroup.add(new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(points),
      this.lightningBoltMaterial
    ));

    // Short, irregular branches break up the main channel silhouette.
    for (let i = 3; i < points.length - 2; i += 3) {
      if (this.r() < 0.35) continue;
      const end = points[i].clone().add(new THREE.Vector3(
        (this.r() - 0.5) * 520,
        -100 - this.r() * 260,
        (this.r() - 0.5) * 420
      ));
      this.lightningBoltGroup.add(new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([points[i], end]),
        this.lightningBoltMaterial
      ));
    }

    this.lightningBoltGroup.visible = true;
    this.lightningPoint.position.set(x, (top + bottom) * 0.48, z);
    this.lightningLife = this.lightningDuration;
    this.lightning = 1;
  }
  maybeLightning(camPos, dt) {
    const s = this.sample(camPos.x, camPos.z);
    if ((s.type === 'STORM' || s.severe === 'SUPERCELL') && Math.random() < dt * 0.13) {
      this.createLightning(camPos);
      return true;
    }
    return false;
  }
}
