// Procedural cities: downtown towers with lit windows at night, mid-rise ring, suburban
// homes with pitched roofs, street grid, highways and street lights.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CITIES, AIRPORTS, heightAt, inAirportBounds, surfaceAt } from './geography.js';
import { rng, clamp, smoothstep } from '../core/math.js';
import { CITY_TRAFFIC_FLEET, chooseCityVehicle, cityTrafficDemand, cityTrafficSpeed, buildRoadTurnConnector, buildHighwayInterchangeRamp, isHighwayMergeBlocked, chooseRoadLink, citySignalPhase, citySignalAllows, citySignalStopOffset, cityTrafficTimeFactor, cityBusStopApproachSpeed, classifyRoadTurn, cityLaneFraction } from './roadTraffic.js?v=city-three-lane-turns-stage5-35';
import { createGroundPoolMesh } from './lightPools.js';
import { CityDrive, CityPedestrians } from './cityDrive.js?v=city-civilian-pedestrians-stage5-02';
import { applyWetSurfaceMaterial } from './surfaceConditions.js?v=surface-conditions-01';

const yieldCityFrame = () => new Promise((resolve) => {
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => resolve());
  else setTimeout(resolve, 0);
});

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


// Building material with procedural windows (per-instance size via instanceColor channel tricks)
function makeBuildingMaterial(nightU, winterU) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, metalness: 0.25 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = nightU;
    sh.uniforms.uWinter = winterU;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aInfo; varying vec4 vInfo; varying vec3 vLocal; varying vec3 vNrm; varying vec3 vWinterWorld;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvInfo = aInfo; vLocal = position * vec3(aInfo.x, aInfo.y, aInfo.x * aInfo.w); vNrm = normal;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n' + worldPositionVarying('vWinterWorld', 'skyBuildingWorldPosition'));
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uNight; uniform float uWinter;
        varying vec4 vInfo; varying vec3 vLocal; varying vec3 vNrm; varying vec3 vWinterWorld;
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
        float temperate = 1.0 - smoothstep(76000.0, 102000.0, vWinterWorld.x);
        float snowTop = smoothstep(0.18, 0.82, vNrm.y) * uWinter * temperate * 0.86;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.87, 0.96), snowTop);
      `)
      .replace('#include <common>', '#include <common>\nfloat vWinLit = 0.0;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += vec3(1.0, 0.82, 0.55) * vWinLit * uNight * 1.6;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n');
  };
  return mat;
}

const CIVIC_SIGN_TEXTURES = new Map();
function civicSignTexture(type) {
  if (CIVIC_SIGN_TEXTURES.has(type)) return CIVIC_SIGN_TEXTURES.get(type);
  // Node-based geometry tests have no DOM canvas. A solid labelled-color
  // fallback lets them exercise complete campus creation without browser APIs.
  if (typeof document === 'undefined') {
    const pixel = type === 'hospital'
      ? new Uint8Array([233, 241, 245, 255])
      : new Uint8Array([232, 226, 208, 255]);
    const texture = new THREE.DataTexture(pixel, 1, 1, THREE.RGBAFormat);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.needsUpdate = true;
    CIVIC_SIGN_TEXTURES.set(type, texture);
    return texture;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const hospital = type === 'hospital';
  ctx.fillStyle = hospital ? '#e9f1f5' : '#e8e2d0';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = hospital ? '#24536e' : '#294f74';
  ctx.fillRect(0, 0, canvas.width, 20);
  ctx.fillRect(0, canvas.height - 20, canvas.width, 20);
  if (hospital) {
    ctx.fillStyle = '#c83235';
    ctx.fillRect(44, 36, 20, 56);
    ctx.fillRect(26, 54, 56, 20);
  } else {
    ctx.fillStyle = '#d3a93a';
    ctx.beginPath(); ctx.arc(54, 65, 22, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#294f74';
    ctx.beginPath(); ctx.arc(54, 65, 12, 0, Math.PI * 2); ctx.fill();
  }
  ctx.fillStyle = '#172a38';
  ctx.font = '700 54px Arial, sans-serif';
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillText(hospital ? 'HOSPITAL' : 'SCHOOL', 105, 66);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  CIVIC_SIGN_TEXTURES.set(type, texture);
  return texture;
}

// Distinct, recognizable civic campuses: a school has a low multi-wing block,
// gymnasium and marked sports court; a hospital has a taller windowed ward block,
// emergency wing, ambulance canopy and rooftop helipad.
function makeCivicComplex(spec) {
  const hospital = spec.type === 'hospital';
  const root = new THREE.Group();
  root.name = hospital ? 'city-hospital' : 'city-school';
  root.position.set(spec.x, spec.y, spec.z);
  root.rotation.y = -spec.rot;
  root.userData.earthAnchor = { x: spec.x, y: 0, z: spec.z };
  const nightWindowPoints = [];

  const bodyMat = new THREE.MeshStandardMaterial({
    color: hospital ? 0xd6e0e5 : 0xcfc7ae, roughness: 0.76, metalness: 0.04,
  });
  const wingMat = new THREE.MeshStandardMaterial({
    color: hospital ? 0xb9cbd2 : 0xb7b4a6, roughness: 0.8,
  });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x606b70, roughness: 0.82 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: hospital ? 0x4d7e99 : 0x527d93, roughness: 0.24, metalness: 0.18,
    emissive: 0x10212b, emissiveIntensity: 0.12,
  });
  const groundMat = new THREE.MeshStandardMaterial({
    color: hospital ? 0x64796b : 0x64834e, roughness: 1,
  });
  const asphaltMat = new THREE.MeshStandardMaterial({ color: 0x343a3d, roughness: 0.94 });
  applyWetSurfaceMaterial(asphaltMat, { darken: 0.14, roughness: 0.7, puddles: 0.13 });
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xe7e8df, roughness: 0.8 });
  const accentMat = new THREE.MeshStandardMaterial({
    color: hospital ? 0xc43d3d : 0x3d719a, roughness: 0.62,
  });
  const unitWindow = new THREE.BoxGeometry(1.25, 1.0, 0.14);
  const signMat = new THREE.MeshBasicMaterial({
    map: civicSignTexture(spec.type), side: THREE.DoubleSide, toneMapped: false,
  });
  const box = (x, y, z, w, h, d, material, name = '') => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true; mesh.receiveShadow = true;
    if (name) mesh.name = name;
    root.add(mesh);
    return mesh;
  };
  const block = (x, z, w, h, d, floors, material = bodyMat) => {
    box(x, h / 2, z, w, h, d, material, 'civic-building-wing');
    box(x, h + 0.16, z, w + 0.55, 0.32, d + 0.55, roofMat, 'civic-roof');
    const placements = [];
    const nx = Math.max(3, Math.floor((w - 7) / 4.3));
    const nz = Math.max(2, Math.floor((d - 7) / 4.3));
    for (let floor = 0; floor < floors; floor++) {
      const wy = 2.0 + floor * (Math.max(2, h - 3.2) / Math.max(1, floors));
      for (let i = 0; i < nx; i++) {
        const wx = x - w / 2 + 4 + i * ((w - 8) / Math.max(1, nx - 1));
        placements.push([wx, wy, z + d / 2 + 0.09, 0]);
        placements.push([wx, wy, z - d / 2 - 0.09, Math.PI]);
        nightWindowPoints.push(new THREE.Vector3(wx, wy, z + d / 2 + 0.18));
        nightWindowPoints.push(new THREE.Vector3(wx, wy, z - d / 2 - 0.18));
      }
      for (let i = 0; i < nz; i++) {
        const wz = z - d / 2 + 4 + i * ((d - 8) / Math.max(1, nz - 1));
        placements.push([x + w / 2 + 0.09, wy, wz, Math.PI / 2]);
        placements.push([x - w / 2 - 0.09, wy, wz, -Math.PI / 2]);
        nightWindowPoints.push(new THREE.Vector3(x + w / 2 + 0.18, wy, wz));
        nightWindowPoints.push(new THREE.Vector3(x - w / 2 - 0.18, wy, wz));
      }
    }
    const windows = new THREE.InstancedMesh(unitWindow, glassMat, placements.length);
    const obj = new THREE.Object3D();
    placements.forEach(([wx, wy, wz, angle], i) => {
      obj.position.set(wx, wy, wz); obj.rotation.set(0, angle, 0); obj.scale.set(1, 1, 1);
      obj.updateMatrix(); windows.setMatrixAt(i, obj.matrix);
    });
    windows.instanceMatrix.needsUpdate = true;
    windows.computeBoundingSphere();
    windows.castShadow = false; windows.receiveShadow = false;
    root.add(windows);
    return h;
  };

  // Campus base and clearly defined parking / service access.
  box(0, 0.02, 0, hospital ? 112 : 118, 0.16, hospital ? 92 : 96, groundMat, 'civic-campus');
  box(0, 0.13, hospital ? -52 : -51, 70, 0.14, 17, asphaltMat, 'civic-parking');
  for (let i = -3; i <= 3; i++) {
    box(i * 9, 0.23, hospital ? -52 : -51, 0.18, 0.025, 14, whiteMat, 'parking-line');
  }

  if (hospital) {
    const wardH = 26;
    block(0, 0, 58, wardH, 38, 6, bodyMat);
    block(39, 7, 27, 9, 24, 2, wingMat);
    block(-36, 7, 22, 8, 22, 2, wingMat);
    // Emergency department canopy and marked ambulance approach.
    box(39, 5.2, 21, 22, 0.7, 13, accentMat, 'emergency-canopy');
    box(39, 0.12, 42, 24, 0.14, 25, asphaltMat, 'ambulance-access');
    for (let i = -1; i <= 1; i++) box(39 + i * 7, 0.23, 41, 0.18, 0.025, 18, whiteMat, 'ambulance-bay-line');
    // Rooftop helipad with a clear H marking.
    box(0, wardH + 0.48, -3, 19, 0.25, 19, asphaltMat, 'hospital-helipad');
    box(-2.2, wardH + 0.64, -3, 2.4, 0.04, 9, whiteMat, 'helipad-marking');
    box(2.2, wardH + 0.64, -3, 2.4, 0.04, 9, whiteMat, 'helipad-marking');
    box(0, wardH + 0.64, -3, 8.8, 0.04, 2.3, whiteMat, 'helipad-marking');
    // Roof plant and the red emergency identifier give the building a distinct skyline.
    for (let i = -1; i <= 1; i++) box(i * 11, wardH + 1.2, 13, 5.5, 1.1, 4.5, wingMat, 'hospital-rooftop-plant');
    box(0, 17.5, 19.42, 20.5, 5.6, 0.22, accentMat, 'hospital-sign-back');
    const face = new THREE.Mesh(new THREE.PlaneGeometry(19.7, 4.7), signMat);
    face.position.set(0, 20, 19.56); root.add(face);
    // A compact cross is an additional long-distance visual cue.
    box(-20, 18, 19.3, 1.7, 9, 1.4, accentMat, 'hospital-cross');
    box(-20, 18, 19.3, 8.5, 1.7, 1.4, accentMat, 'hospital-cross');
  } else {
    block(0, 0, 54, 10, 28, 2, bodyMat);
    block(-35, 8, 29, 8, 24, 1, wingMat);
    block(33, 7, 23, 7, 19, 1, wingMat);
    // Covered entrance and a visible gymnasium make the campus read as a school.
    box(0, 4.8, 16.5, 18, 0.55, 7, accentMat, 'school-entrance-canopy');
    block(-27, -28, 30, 8, 24, 1, wingMat);
    // Marked play/sports court on the campus grounds.
    box(0, 0.13, 42, 78, 0.13, 35, asphaltMat, 'school-sports-court');
    box(0, 0.22, 42, 0.25, 0.025, 33, whiteMat, 'sports-center-line');
    box(0, 0.22, 25, 76, 0.025, 0.25, whiteMat, 'sports-boundary');
    box(0, 0.22, 59, 76, 0.025, 0.25, whiteMat, 'sports-boundary');
    for (const x of [-31, 31]) {
      const hoop = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 3.4, 8), accentMat);
      hoop.position.set(x, 1.8, 42); root.add(hoop);
    }
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(17, 4), signMat);
    sign.position.set(0, 8, 14.2); root.add(sign);
    // School flagpole at the main entry.
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.15, 11, 8), roofMat);
    pole.position.set(-44, 5.5, 21); root.add(pole);
    box(-41.8, 9.3, 21, 4.2, 2.1, 0.12, accentMat, 'school-flag');
  }
  root.updateMatrixWorld(true);
  root.userData.nightWindowPoints = nightWindowPoints.map((point) => root.localToWorld(point.clone()));
  root.traverse((object) => {
    if (object.isMesh || object.isInstancedMesh) {
      object.userData.earthAnchor = root.userData.earthAnchor;
    }
  });
  return root;
}

function boxUnit() {
  const g = new THREE.BoxGeometry(1, 1, 1);
  g.translate(0, 0.5, 0);
  return g;
}
function makeHouseSnowMaterial(winterU) {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWinter = winterU;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vSnowFacing; varying vec3 vSnowWorld;')
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvSnowFacing = objectNormal.y;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n' + worldPositionVarying('vSnowWorld', 'skyHouseWorldPosition'));
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vSnowFacing; varying vec3 vSnowWorld; uniform float uWinter;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float temperate = 1.0 - smoothstep(76000.0, 102000.0, vSnowWorld.x);
        float snowTop = smoothstep(0.12, 0.78, vSnowFacing) * uWinter * temperate * 0.88;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.87, 0.96), snowTop);
      `);
  };
  return mat;
}
function addSeasonalRoadSnow(mat, winterU) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWinter = winterU;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRoadWorld;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n' + worldPositionVarying('vRoadWorld', 'skyRoadWorldPosition'));
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRoadWorld; uniform float uWinter;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float temperate = 1.0 - smoothstep(76000.0, 102000.0, vRoadWorld.x);
        float frost = uWinter * temperate * 0.16;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.55, 0.65, 0.77), frost);
      `);
  };
}
function houseGeom() {
  const body = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  // Lower roof pitch keeps the roof proportional on two- and three-storey homes.
  const roof = new THREE.BufferGeometry();
  const h = 0.30, o = 0.06;
  const v = [
    -0.5 - o, 1, -0.5 - o, 0.5 + o, 1, -0.5 - o, 0, 1 + h, -0.5 - o,
    -0.5 - o, 1, 0.5 + o, 0, 1 + h, 0.5 + o, 0.5 + o, 1, 0.5 + o,
    -0.5 - o, 1, -0.5 - o, 0, 1 + h, -0.5 - o, 0, 1 + h, 0.5 + o, -0.5 - o, 1, -0.5 - o, 0, 1 + h, 0.5 + o, -0.5 - o, 1, 0.5 + o,
    0.5 + o, 1, -0.5 - o, 0.5 + o, 1, 0.5 + o, 0, 1 + h, 0.5 + o, 0.5 + o, 1, -0.5 - o, 0, 1 + h, 0.5 + o, 0, 1 + h, -0.5 - o,
  ];
  roof.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  roof.computeVertexNormals();
  const b = body.toNonIndexed(); b.deleteAttribute('uv');
  // Shared facade panes make the instanced house geometry read as occupied, multi-storey housing.
  const panes = [];
  for (const y of [0.27, 0.70]) {
    for (const x of [-0.24, 0.24]) for (const z of [-0.507, 0.507]) {
      const pane = new THREE.BoxGeometry(0.075, 0.12, 0.014).translate(x, y, z).toNonIndexed();
      pane.deleteAttribute('uv'); panes.push(pane);
    }
    for (const x of [-0.507, 0.507]) for (const z of [-0.23, 0.23]) {
      const pane = new THREE.BoxGeometry(0.014, 0.12, 0.075).translate(x, y, z).toNonIndexed();
      pane.deleteAttribute('uv'); panes.push(pane);
    }
  }
  const windows = mergeGeometries(panes);
  const wc = new Float32Array(windows.attributes.position.count * 3);
  for (let i = 0; i < wc.length; i += 3) { wc[i] = 0.12; wc[i + 1] = 0.21; wc[i + 2] = 0.26; }
  windows.setAttribute('color', new THREE.BufferAttribute(wc, 3));
  const cb = new Float32Array(b.attributes.position.count * 3).fill(1);
  const cr = new Float32Array(roof.attributes.position.count * 3);
  for (let i = 0; i < cr.length; i += 3) { cr[i] = 0.42; cr[i + 1] = 0.3; cr[i + 2] = 0.26; }
  b.setAttribute('color', new THREE.BufferAttribute(cb, 3));
  roof.setAttribute('color', new THREE.BufferAttribute(cr, 3));
  // Chimney remains last so the distant LOD builder can omit it cheaply.
  const ch = new THREE.BoxGeometry(0.10, 0.32, 0.10).translate(0.25, 1.18, 0.2).toNonIndexed(); ch.deleteAttribute('uv');
  ch.setAttribute('color', new THREE.BufferAttribute(new Float32Array(ch.attributes.position.count * 3).fill(0.5), 3));
  return mergeGeometries([b, roof, windows, ch]);
}
// cheaper distant house: no chimney, no bottom face
function houseGeomLo() {
  const g = houseGeom();
  const n = g.attributes.position.count - 36; // drop chimney (last 36 verts)
  const out = new THREE.BufferGeometry();
  for (const k of Object.keys(g.attributes)) { const a = g.attributes[k]; out.setAttribute(k, new THREE.BufferAttribute(a.array.slice(0, n * a.itemSize), a.itemSize)); }
  return out;
}

// Obstacle limitation around runways: returns the max building height (m above ground) allowed at x,z,
// or -1 if nothing may be built (approach-light corridor). Approach surface ~1:40 from the threshold,
// transitional surface 1:7 beside the runway.
const RW_ENDS = [];
for (const ap of AIRPORTS) for (const rw of ap.runways) for (const e of rw.ends) {
  const h = e.hdg * Math.PI / 180;
  RW_ENDS.push({ x: e.thr.x, z: e.thr.z, fx: Math.sin(h), fz: -Math.cos(h), len: rw.len });
}
export function obstacleCap(x, z) {
  let cap = Infinity;
  for (const e of RW_ENDS) {
    const dx = x - e.x, dz = z - e.z;
    if (Math.abs(dx) > 16000 || Math.abs(dz) > 16000) continue;
    const along = -(dx * e.fx + dz * e.fz); // >0 before the threshold (approach side)
    const lat = Math.abs(dx * e.fz - dz * e.fx);
    if (along > 0 && along < 15000) {
      if (along < 1000 && lat < 70) return -1;
      const half = 160 + along * 0.15;
      if (lat < half) cap = Math.min(cap, 12 + along * 0.025);
      else if (lat < half + 900) cap = Math.min(cap, 12 + along * 0.025 + (lat - half) / 7);
    } else if (along <= 0 && along > -e.len) {
      cap = Math.min(cap, Math.max(0, lat - 160) / 7 + 6);
    }
  }
  return cap;
}

export class Cities {
  constructor(scene) {
    this.scene = scene;
    this.nightU = { value: 0 };
    this.winterU = { value: 0 };
    this.bmat = makeBuildingMaterial(this.nightU, this.winterU);
    this.group = new THREE.Group();
    scene.add(this.group);
    this.q = { houseHi: 5500, houseLo: 17000, houseShadow: true, towerDist: 45000, towerShadow: true, cars: 300, cityStreamInterval: 1.0, cityMaxGroups: 6 };
    this.density = 0.5;
    this.towerSets = [];
    this.houseCells = [];
    this.paths = [];
    this.lightMeshes = [];
    this.streetLightMaterials = [];
    this.cityObstacles = new Map();
    this.cityObstacleGrid = new Map();
    this.homeSpawns = new Map();
    this.pedestrianSystems = new Map();
    this.cityGroups = new Map();
    this.builtCities = new Set();
    this.buildingCities = new Set();
    this.highwayLinksBuilt = new Map();
    this._streamAcc = 0;
    this._lodTick = -1;
    this.counts = { towers: 0, houses: 0 };
    this.cars = new CityCars(this.group, []);
    this.cars.obstaclesByCity = this.cityObstacleGrid;
    this.drive = new CityDrive(this);
  }
  setSeason(winter) { this.winterU.value = clamp(winter, 0, 1); }
  setQuality(q) {
    this.q = q;
    for (const t of this.towerSets) { t.mesh.castShadow = q.towerShadow; }
    for (const c of this.houseCells) c.hi.castShadow = q.houseShadow;
    this.setDensity(this.density);
  }
  setDensity(value) {
    this.density = clamp(Number(value) || 0.5, 0.25, 1);
    for (const t of this.towerSets || []) {
      t.mesh.count = Math.floor(t.count * this.density);
      if (t.roof) t.roof.count = Math.floor(t.roofCount * this.density);
    }
    for (const c of this.houseCells || []) {
      c.hi.count = Math.floor(c.count * this.density);
      c.lo.count = Math.floor(c.count * this.density);
    }
    if (this.cars && this.q) {
      const trafficScale = 0.65 + 0.7 * this.density; // the normal 0.5 city density keeps the preset's full traffic budget
      this.cars.setLimit(Math.floor(this.q.cars * trafficScale));
    }
    for (const item of this.lightMeshes || []) {
      item.mesh.geometry.setDrawRange(0, Math.floor(item.count * this.density));
    }
    this._lodTick = -1;
  }
  async build(cityIndices = []) {
    const ci = cityIndices.find((id) => Number.isInteger(id) && id >= 0 && id < CITIES.length
      && !this.builtCities.has(id) && !this.buildingCities.has(id));
    if (ci === undefined) return false;
    this.buildingCities.add(ci);
    const c = CITIES[ci];
    const cityGroup = new THREE.Group();
    cityGroup.name = 'city-tile-' + ci;
    const towers = [], houses = [], roads = [], newPaths = [], lightPts = [], civicSites = [];
    const collisionBoxes = [], sidewalkPaths = [], homeCandidates = [], streetLampPoints = [];
    const activeCityId = ci;
    {
      const r = rng(1000 + ci);
      const block = c.tier === 3 ? 130 : c.tier === 2 ? 120 : 110;
      const ext = c.r;
      const rot = r() * Math.PI;
      const ca = Math.cos(rot), sa = Math.sin(rot);
      const toW = (u, v) => ({ x: c.x + u * ca - v * sa, z: c.z + u * sa + v * ca });
      const downtownR = c.r * (c.tier === 3 ? 0.22 : c.airport ? 0.2 : c.tier === 2 ? 0.16 : 0.1);
      const maxH = c.tier === 3 ? 320 : c.airport ? 230 : c.tier === 2 ? 140 : 45;
      // grid streets
      const nb = Math.ceil(ext / block);
      for (let i = -nb; i <= nb; i++) {
        roads.push({ c, a: toW(i * block, -ext), b: toW(i * block, ext), w: i % 5 === 0 ? 20 : 9, ci, axis: 'u', axisU: i * block, rot });
        roads.push({ c, a: toW(-ext, i * block), b: toW(ext, i * block), w: i % 5 === 0 ? 20 : 9, ci, axis: 'v', axisV: i * block, rot });
      }
      for (let bi = -nb; bi < nb; bi++) {
        for (let bj = -nb; bj < nb; bj++) {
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
            const lim = obstacleCap(q.x, q.z); if (lim < 8) continue;
            towers.push({ x: q.x, z: q.z, y: heightAt(q.x, q.z) - 1, w, d: dpt, h: Math.min(hgt, lim), rot, style: r() * 0.4 + 0.6, tone: r(), ci });
            collisionBoxes.push({ x: q.x, z: q.z, w, d: dpt, rot });
          }
        } else if (d < c.r * 0.45) {
          // mid-rise commercial / apartment blocks
          const n = 2 + Math.floor(r() * 3);
          for (let k = 0; k < n; k++) {
            const w = 16 + r() * 20, dpt = 14 + r() * 18;
            const hgt = 13 + r() * (c.tier === 1 ? 18 : 42);
            const ou = (r() - 0.5) * (block - 18 - w), ov = (r() - 0.5) * (block - 18 - dpt);
            const q = toW(cu + ou, cv + ov);
            const lim = obstacleCap(q.x, q.z); if (lim < 8) continue;
            towers.push({ x: q.x, z: q.z, y: heightAt(q.x, q.z) - 1, w, d: dpt, h: Math.min(hgt, lim), rot, style: r() * 0.6, tone: r(), ci });
            collisionBoxes.push({ x: q.x, z: q.z, w, d: dpt, rot });
          }
        } else {
          // Suburban walk-up apartments sit between detached homes and the mid-rise ring.
          if (r() < 0.16) {
            const aw = 18 + r() * 12, ad = 14 + r() * 10;
            const aq = toW(cu + (r() - 0.5) * (block - aw - 18), cv + (r() - 0.5) * (block - ad - 18));
            const aLimit = obstacleCap(aq.x, aq.z);
            if (aLimit >= 12) {
              towers.push({
                x: aq.x, z: aq.z, y: heightAt(aq.x, aq.z) - 1, w: aw, d: ad,
                h: Math.min(12 + r() * 14, aLimit), rot, style: 0.12 + r() * 0.28, tone: r(), ci,
              });
              collisionBoxes.push({ x: aq.x, z: aq.z, w: aw, d: ad, rot });
            }
          }
          // Detached and semi-detached houses with one to three visible storeys.
          const per = 4;
          for (let a = 0; a < per; a++) for (const side of [-1, 1]) {
            if (r() < 0.12) continue;
            const hu = u0 + 14 + a * ((block - 28) / (per - 1));
            const hv = cv + side * (block / 2 - 16);
            const q = toW(hu, hv);
            const sw = 9 + r() * 5, sd = 8 + r() * 5;
            if (obstacleCap(q.x, q.z) < 4) continue;
            const pl = toW(hu, hv + side * (sd / 2 + 1.5)); // porch light on the street side
            const floors = r() < 0.14 ? 3 : r() < 0.78 ? 2 : 1;
            const house = { lx: pl.x, lz: pl.z, x: q.x, z: q.z, y: heightAt(q.x, q.z) - 0.3, w: sw, d: sd, h: floors * (2.9 + r() * 0.25), rot: rot + (side > 0 ? Math.PI : 0), tone: r() };
            houses.push(house);
            collisionBoxes.push({ x: house.x, z: house.z, w: house.w, d: house.d, rot: house.rot });
            homeCandidates.push(house);
          }
        }
        }
        if ((bi + nb) % 4 === 3) await yieldCityFrame();
      }
      // Reserve two dry, airport-clear city-edge parcels for public services.
      // Retry a few neighboring blocks when a candidate lands on water or a runway.
      const serviceOffsets = [
        { type: 'school', u: -ext * 0.46, v: -ext * 0.25 },
        { type: 'hospital', u: ext * 0.43, v: ext * 0.31 },
      ];
      for (const site of serviceOffsets) {
        let chosen = null;
        for (let attempt = 0; attempt < 10; attempt++) {
          const p = toW(site.u + (attempt % 5 - 2) * 165, site.v + (Math.floor(attempt / 5) ? 165 : -165));
          const sf = surfaceAt(p.x, p.z);
          if (!sf.water && sf.h > 1.5 && !inAirportBounds(p.x, p.z, 260)) {
            chosen = { x: p.x, y: sf.h, z: p.z, type: site.type, rot };
            break;
          }
        }
        // If the preferred city-edge parcel is water or inside an airport
        // reserve, search a wider ring so every normally buildable city can
        // still receive its school or hospital.
        if (!chosen) {
          for (let attempt = 0; attempt < 24; attempt++) {
            const angle = attempt / 24 * Math.PI * 2 + (site.type === 'hospital' ? Math.PI / 12 : 0);
            const radius = ext * (0.34 + (attempt % 3) * 0.07);
            const p = toW(Math.cos(angle) * radius, Math.sin(angle) * radius);
            const sf = surfaceAt(p.x, p.z);
            if (!sf.water && sf.h > 1.5 && !inAirportBounds(p.x, p.z, 260)) {
              chosen = { x: p.x, y: sf.h, z: p.z, type: site.type, rot };
              break;
            }
          }
        }
        if (chosen) civicSites.push(chosen);
      }
      await yieldCityFrame();
    }
    // towers instanced, one mesh per city so whole downtowns can be distance culled
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    const col = new THREE.Color();
    const roofG = mergeGeometries([new THREE.BoxGeometry(0.4, 0.06, 0.4).translate(0, 0.03, 0), new THREE.CylinderGeometry(0.01, 0.015, 0.25, 4).translate(0.1, 0.15,  0.025)]);
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x777777, roughness: 0.6, metalness: 0.5 });
    const byCity = new Map();
    for (const t of towers) { let l = byCity.get(t.ci); if (!l) { l = []; byCity.set(t.ci, l); } l.push(t); }
    for (const [ci, list] of byCity) {
      const tg = boxUnit();
      const tmesh = new THREE.InstancedMesh(tg, this.bmat, list.length);
      const info = new Float32Array(list.length * 4);
      for (let i = 0; i < list.length; i++) {
        const t = list[i];
        q.setFromAxisAngle(up, -t.rot);
        m.compose(p.set(t.x, t.y, t.z), q, s.set(t.w, t.h, t.d));
        tmesh.setMatrixAt(i, m);
        col.setHSL(0.08 + t.tone * 0.5, 0.06 + t.tone * 0.08, 0.42 + t.tone * 0.3);
        if (t.style > 0.66) col.setHSL(0.55, 0.15, 0.35 + t.tone * 0.2);
        tmesh.setColorAt(i, col);
        info.set([t.w, t.h, t.style, t.d / t.w], i * 4);
        if (i > 0 && i % 1800 === 0) await yieldCityFrame();
      }
      tg.setAttribute('aInfo', new THREE.InstancedBufferAttribute(info, 4));
      tmesh.computeBoundingSphere();
      tmesh.castShadow = true; tmesh.receiveShadow = true;
      cityGroup.add(tmesh);
      // roof details for tall towers (antennas / mechanical boxes)
      const tall = list.filter((t) => t.h > 80);
      let rmesh = null;
      if (tall.length) {
        rmesh = new THREE.InstancedMesh(roofG, roofMat, tall.length);
        for (let i = 0; i < tall.length; i++) {
          const t = tall[i];
          q.setFromAxisAngle(up, -t.rot);
          m.compose(p.set(t.x, t.y + t.h, t.z), q, s.set(t.w, t.w, t.d));
          rmesh.setMatrixAt(i, m);
          lightPts.push([t.x, t.y + t.h + t.w * 0.25, t.z, 1]); // red obstruction light
          if (i > 0 && i % 2400 === 0) await yieldCityFrame();
        }
        rmesh.computeBoundingSphere();
        cityGroup.add(rmesh);
      }
      const c = CITIES[ci];
      const cityAnchor = { x: c.x, y: 0, z: c.z };
      tmesh.userData.earthAnchor = cityAnchor;
      if (rmesh) rmesh.userData.earthAnchor = cityAnchor;
      this.towerSets.push({ mesh: tmesh, roof: rmesh, count: list.length, roofCount: tall.length, x: c.x, z: c.z, r: c.r, cityId: ci });
    }

    // houses instanced, bucketed into 3 km cells so they can be frustum + distance culled (LOD)
    const hg = houseGeom(), hgLo = houseGeomLo();
    const hmat = makeHouseSnowMaterial(this.winterU);
    const palette = [0xe8dcc4, 0xd9c7a7, 0xf1ede4, 0xc9d3d8, 0xe3c8a4, 0xbfc9b0, 0xdcb9a0];
    const CELL = 3000; const cells = new Map();
    for (let i = 0; i < houses.length; i++) {
      const h = houses[i];
      const k = Math.floor(h.x / CELL) + ',' + Math.floor(h.z / CELL);
      let c = cells.get(k); if (!c) { c = []; cells.set(k, c); } c.push(h);
      if (i % 3 === 0) lightPts.push([h.lx, h.y + 2.2, h.lz, 0]);
      if (i > 0 && i % 3000 === 0) await yieldCityFrame();
    }
    for (const list of cells.values()) {
      const hi = new THREE.InstancedMesh(hg, hmat, list.length), lo = new THREE.InstancedMesh(hgLo, hmat, list.length);
      let cx = 0, cz = 0;
      for (let i = 0; i < list.length; i++) {
        const h = list[i];
        q.setFromAxisAngle(up, -h.rot);
        m.compose(p.set(h.x, h.y, h.z), q, s.set(h.w, h.h, h.d));
        hi.setMatrixAt(i, m); lo.setMatrixAt(i, m);
        col.set(palette[Math.floor(h.tone * palette.length)]);
        hi.setColorAt(i, col); lo.setColorAt(i, col);
        cx += h.x; cz += h.z;
        if (i > 0 && i % 2400 === 0) await yieldCityFrame();
      }
      hi.computeBoundingSphere(); lo.computeBoundingSphere();
      const cellAnchor = { x: cx / list.length, y: 0, z: cz / list.length };
      hi.userData.earthAnchor = cellAnchor;
      lo.userData.earthAnchor = cellAnchor;
      hi.castShadow = true; hi.receiveShadow = true; lo.receiveShadow = true;
      hi.visible = false; lo.visible = false;
      cityGroup.add(hi, lo);
      this.houseCells.push({ hi, lo, count: list.length, x: cellAnchor.x, z: cellAnchor.z, cityId: ci });
      await yieldCityFrame();
    }
    this.counts.towers += towers.length;
    this.counts.houses += houses.length;

    // Roads and walkable sidewalk ribbons are sampled against the same terrain
    // surface, keeping curb height consistent on slopes and uneven city blocks.
    const pos = [], idx = [], sidewalkPos = [], sidewalkIdx = [];
    const highwayMarkPos = [], highwayMarkIdx = [], highwayMedianPos = [], highwayMedianIdx = [];
    const urbanWhitePos = [], urbanWhiteIdx = [], urbanYellowPos = [], urbanYellowIdx = [];
    const highwayBarrierPos = [], highwayBarrierIdx = [];
    const addRibbon = (a, b, w, step = 60, lift = 0.35, cityId = activeCityId, recordPath = true, allowAirportAccess = false) => {
      let path = null;
      let walkPaths = [null, null], previousWalk = [null, null];
      const L = Math.hypot(b.x - a.x, b.z - a.z);
      if (L < 0.5) return;
      const n = Math.max(2, Math.ceil(L / step));
      const tx = (b.x - a.x) / L, tz = (b.z - a.z) / L;
      let started = false;
      const hasSidewalk = recordPath && w <= 20.1;
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
        const sf = surfaceAt(x, z);
        const skip = sf.water || (!allowAirportAccess && inAirportBounds(x, z, 30));
        if (skip) {
          started = false; path = null;
          walkPaths = [null, null]; previousWalk = [null, null];
          continue;
        }
        const y = sf.h + lift;
        if (!path) { path = { pts: [], w, hw: w > 20, cityId }; if (recordPath) newPaths.push(path); }
        path.pts.push(x, y, z);
        const vi = pos.length / 3;
        pos.push(x - tz * w / 2, y, z + tx * w / 2, x + tz * w / 2, y, z - tx * w / 2);
        if (started) idx.push(vi - 2, vi, vi - 1, vi - 1, vi, vi + 1);
        started = true;

        if (recordPath && w >= 8.5 && w <= 20.1 && i === Math.floor(n / 2)) {
          for (const side of [-1, 1]) {
            const nx = -tz * side, nz = tx * side;
            const lx = x + nx * (w / 2 + 7.0);
            const lz = z + nz * (w / 2 + 7.0);
            const lampGround = surfaceAt(lx, lz);
            if (!lampGround.water) {
              const inwardX = -nx, inwardZ = -nz;
              streetLampPoints.push({
                x: lx, y: lampGround.h, z: lz,
                yaw: Math.atan2(-inwardZ, inwardX),
              });
              lightPts.push([lx + inwardX * 1.8, lampGround.h + 7.2, lz + inwardZ * 1.8, 2]);
            }
          }
        }
        if (hasSidewalk) {
          for (let si = 0; si < 2; si++) {
            const side = si === 0 ? -1 : 1;
            const nx = -tz * side, nz = tx * side;
            const innerOffset = w / 2 + 1.5;
            const outerOffset = w / 2 + 4.7;
            const inner = { x: x + nx * innerOffset, y: sf.h + lift + 0.12, z: z + nz * innerOffset };
            const outer = { x: x + nx * outerOffset, y: sf.h + lift + 0.12, z: z + nz * outerOffset };
            if (!walkPaths[si]) {
              walkPaths[si] = { pts: [], cityId };
              sidewalkPaths.push(walkPaths[si]);
            }
            const midOffset = (innerOffset + outerOffset) * 0.5;
            walkPaths[si].pts.push(x + nx * midOffset, sf.h + lift + 0.16, z + nz * midOffset);
            if (previousWalk[si]) {
              const base = sidewalkPos.length / 3;
              const prev = previousWalk[si];
              sidewalkPos.push(
                prev.inner.x, prev.inner.y, prev.inner.z,
                prev.outer.x, prev.outer.y, prev.outer.z,
                inner.x, inner.y, inner.z,
                outer.x, outer.y, outer.z
              );
              sidewalkIdx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
            }
            previousWalk[si] = { inner, outer };
          }
        } else {
          walkPaths = [null, null]; previousWalk = [null, null];
        }
        if (i % 2 === 0 && w > 8 && Math.random() < 0.6) lightPts.push([x + tz * (w / 2 + 1), y + 8, z - tx * (w / 2 + 1), 2]);
      }
    };
    const addHighwayStrip = (positions, indices, a, b, width, yOffset = 0.08) => {
      const dx = b.x - a.x, dz = b.z - a.z;
      const length = Math.hypot(dx, dz);
      if (length < 0.1) return;
      const nx = -dz / length, nz = dx / length;
      const base = positions.length / 3, half = width * 0.5;
      positions.push(
        a.x + nx * half, a.y + yOffset, a.z + nz * half,
        a.x - nx * half, a.y + yOffset, a.z - nz * half,
        b.x + nx * half, b.y + yOffset, b.z + nz * half,
        b.x - nx * half, b.y + yOffset, b.z - nz * half,
      );
      indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
    };
    const addHighwayBarrier = (a, b) => {
      const dx = b.x - a.x, dz = b.z - a.z;
      const length = Math.hypot(dx, dz);
      if (length < 0.1) return;
      const nx = -dz / length, nz = dx / length;
      const half = 0.17, height = 0.72, base = highwayBarrierPos.length / 3;
      highwayBarrierPos.push(
        a.x + nx * half, a.y + 0.06, a.z + nz * half,
        a.x - nx * half, a.y + 0.06, a.z - nz * half,
        a.x + nx * half, a.y + height, a.z + nz * half,
        a.x - nx * half, a.y + height, a.z - nz * half,
        b.x + nx * half, b.y + 0.06, b.z + nz * half,
        b.x - nx * half, b.y + 0.06, b.z - nz * half,
        b.x + nx * half, b.y + height, b.z + nz * half,
        b.x - nx * half, b.y + height, b.z - nz * half,
      );
      highwayBarrierIdx.push(
        base, base + 2, base + 4, base + 2, base + 6, base + 4,
        base + 1, base + 5, base + 3, base + 3, base + 5, base + 7,
        base + 2, base + 3, base + 6, base + 3, base + 7, base + 6,
      );
    };
    const addHighwayMarkings = (points, laneWidth) => {
      if (points.length < 2) return;
      let travelled = 0, nextDash = 28;
      for (let p = 1; p < points.length; p++) {
        const a = points[p - 1], b = points[p];
        const dx = b.x - a.x, dz = b.z - a.z;
        const length = Math.hypot(dx, dz);
        if (length < 0.1) continue;
        const midX = (a.x + b.x) * 0.5, midZ = (a.z + b.z) * 0.5;
        if (inAirportBounds(midX, midZ, 120)) { travelled += length; continue; }
        const nx = -dz / length, nz = dx / length;
        for (const side of [-1, 1]) {
          const offset = side * (laneWidth * 0.5 - 0.22);
          const ea = { x: a.x + nx * offset, y: a.y, z: a.z + nz * offset };
          const eb = { x: b.x + nx * offset, y: b.y, z: b.z + nz * offset };
          addHighwayStrip(highwayMarkPos, highwayMarkIdx, ea, eb, 0.16, 0.11);
        }
        while (nextDash < travelled + length) {
          const startT = (nextDash - travelled) / length;
          const endT = Math.min(1, (nextDash + 6 - travelled) / length);
          const m0 = { x: a.x + dx * startT, y: a.y, z: a.z + dz * startT };
          const m1 = { x: a.x + dx * endT, y: a.y, z: a.z + dz * endT };
          addHighwayStrip(highwayMarkPos, highwayMarkIdx, m0, m1, 0.14, 0.12);
          nextDash += 92;
        }
        travelled += length;
      }
    };
    const addUrbanTurnLaneArrows = (center, road, cross, tx, tz) => {
      if (road.w < 14 || cross.w < 14) return;
      const drawPaint = (a, b, width = 0.42) => {
        const sa = surfaceAt(a.x, a.z), sb = surfaceAt(b.x, b.z);
        if (sa.water || sb.water || inAirportBounds(a.x, a.z, 20) || inAirportBounds(b.x, b.z, 20)) return;
        addHighwayStrip(
          urbanWhitePos, urbanWhiteIdx,
          { x: a.x, y: sa.h + 0.35, z: a.z },
          { x: b.x, y: sb.h + 0.35, z: b.z },
          width, 0.1
        );
      };
      for (const side of [-1, 1]) {
        const dx = tx * side, dz = tz * side;
        const rightX = -dz, rightZ = dx;
        const leftX = dz, leftZ = -dx;
        const approachDistance = cross.w * 0.5 + 23;
        const laneSpecs = road.w >= 19.5
          ? [
              { fraction: 1 / 12, turn: 'left' },
              { fraction: 0.25, turn: 'straight' },
              { fraction: 5 / 12, turn: 'right' },
            ]
          : [
              { fraction: 0.125, turn: 'left' },
              { fraction: 0.375, turn: 'straight' },
            ];
        for (const lane of laneSpecs) {
          const base = {
            x: center.x - dx * approachDistance + rightX * road.w * lane.fraction,
            z: center.z - dz * approachDistance + rightZ * road.w * lane.fraction,
          };
          const vx = lane.turn === 'left' ? leftX : lane.turn === 'right' ? -leftX : dx;
          const vz = lane.turn === 'left' ? leftZ : lane.turn === 'right' ? -leftZ : dz;
          const tip = { x: base.x + vx * 5.2, z: base.z + vz * 5.2 };
          drawPaint(base, tip, 0.46);
          const wingX = -vz, wingZ = vx;
          drawPaint(tip, { x: tip.x - vx * 2.1 + wingX * 1.25, z: tip.z - vz * 2.1 + wingZ * 1.25 });
          drawPaint(tip, { x: tip.x - vx * 2.1 - wingX * 1.25, z: tip.z - vz * 2.1 - wingZ * 1.25 });
        }
      }
    };
    const addUrbanCrosswalks = (center, road, cross, tx, tz) => {
      const nx = -tz, nz = tx;
      const half = Math.max(3.2, road.w * 0.5 - 0.9);
      for (const side of [-1, 1]) {
        // Five broad zebra bars on each approach, followed by a stop line.
        for (let stripe = 0; stripe < 5; stripe++) {
          const along = side * (cross.w * 0.5 + 2.8 + stripe * 1.05);
          const cx = center.x + tx * along, cz = center.z + tz * along;
          const a = { x: cx - nx * half, z: cz - nz * half };
          const b = { x: cx + nx * half, z: cz + nz * half };
          const sa = surfaceAt(a.x, a.z), sb = surfaceAt(b.x, b.z);
          if (sa.water || sb.water || inAirportBounds(a.x, a.z, 20) || inAirportBounds(b.x, b.z, 20)) continue;
          addHighwayStrip(
            urbanWhitePos, urbanWhiteIdx,
            { x: a.x, y: sa.h + 0.35, z: a.z },
            { x: b.x, y: sb.h + 0.35, z: b.z },
            0.62, 0.1
          );
        }
        const stopAlong = side * (cross.w * 0.5 + 9.0);
        const sx = center.x + tx * stopAlong, sz = center.z + tz * stopAlong;
        const a = { x: sx - nx * half, z: sz - nz * half };
        const b = { x: sx + nx * half, z: sz + nz * half };
        const sa = surfaceAt(a.x, a.z), sb = surfaceAt(b.x, b.z);
        if (!sa.water && !sb.water && !inAirportBounds(a.x, a.z, 20) && !inAirportBounds(b.x, b.z, 20)) {
          addHighwayStrip(
            urbanWhitePos, urbanWhiteIdx,
            { x: a.x, y: sa.h + 0.35, z: a.z },
            { x: b.x, y: sb.h + 0.35, z: b.z },
            0.42, 0.1
          );
        }
      }
      addUrbanTurnLaneArrows(center, road, cross, tx, tz);
    };
    const addUrbanAvenueMarkings = (a, b, road) => {
      if (road.w < 14) return;
      // Airport aprons and taxiway systems own their own paint. Never project
      // procedural city-road lane markings across airport pavement.
      const midX = (a.x + b.x) * 0.5, midZ = (a.z + b.z) * 0.5;
      if (inAirportBounds(midX, midZ, 120)) return;
      const dx = b.x - a.x, dz = b.z - a.z;
      const length = Math.hypot(dx, dz);
      if (length < 2) return;
      const tx = dx / length, tz = dz / length;
      const nx = -tz, nz = tx;
      const edgeOffset = road.w * 0.5 - 0.38;
      for (const side of [-1, 1]) {
        const p0 = { x: a.x + nx * side * edgeOffset, z: a.z + nz * side * edgeOffset };
        const p1 = { x: b.x + nx * side * edgeOffset, z: b.z + nz * side * edgeOffset };
        const s0 = surfaceAt(p0.x, p0.z), s1 = surfaceAt(p1.x, p1.z);
        if (!s0.water && !s1.water) addHighwayStrip(
          urbanWhitePos, urbanWhiteIdx,
          { x: p0.x, y: s0.h + 0.35, z: p0.z },
          { x: p1.x, y: s1.h + 0.35, z: p1.z },
          0.16, 0.1
        );
        // Dashed lane divider for the two lanes on each side of the median.
        const laneFractions = road.w >= 19.5 ? [1 / 6, 1 / 3] : [0.25];
        for (const fraction of laneFractions) {
          const laneOffset = side * road.w * fraction;
          for (let d = 18; d < length - 6; d += 26) {
            const start = d, end = Math.min(length - 2, d + 9);
            const q0 = { x: a.x + tx * start + nx * laneOffset, z: a.z + tz * start + nz * laneOffset };
            const q1 = { x: a.x + tx * end + nx * laneOffset, z: a.z + tz * end + nz * laneOffset };
            const t0 = surfaceAt(q0.x, q0.z), t1 = surfaceAt(q1.x, q1.z);
            if (!t0.water && !t1.water) addHighwayStrip(
              urbanWhitePos, urbanWhiteIdx,
              { x: q0.x, y: t0.h + 0.35, z: q0.z },
              { x: q1.x, y: t1.h + 0.35, z: q1.z },
              0.15, 0.1
            );
          }
        }
      }
      // Double-yellow centerline separates opposing traffic.
      for (const side of [-1, 1]) {
        const offset = side * 0.17;
        const p0 = { x: a.x + nx * offset, z: a.z + nz * offset };
        const p1 = { x: b.x + nx * offset, z: b.z + nz * offset };
        const s0 = surfaceAt(p0.x, p0.z), s1 = surfaceAt(p1.x, p1.z);
        if (!s0.water && !s1.water) addHighwayStrip(
          urbanYellowPos, urbanYellowIdx,
          { x: p0.x, y: s0.h + 0.35, z: p0.z },
          { x: p1.x, y: s1.h + 0.35, z: p1.z },
          0.17, 0.1
        );
      }
    };
    let roadBuildCount = 0;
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
      // Mark arterial approaches and pedestrian crossings before splitting
      // the traffic graph. All marking endpoints are terrain-sampled.
      addUrbanAvenueMarkings(a, b, rd);
      const cuts = [0, 1];
      const roadLengthSq = Math.max(1, (b.x - a.x) ** 2 + (b.z - a.z) ** 2);
      const tx = (b.x - a.x) / Math.sqrt(roadLengthSq);
      const tz = (b.z - a.z) / Math.sqrt(roadLengthSq);
      for (const cross of roads) {
        if (cross === rd || cross.ci !== rd.ci || cross.axis === rd.axis) continue;
        const u = rd.axis === 'u' ? rd.axisU : cross.axisU;
        const v = rd.axis === 'v' ? rd.axisV : cross.axisV;
        const p = { x: c.x + u * Math.cos(rd.rot) - v * Math.sin(rd.rot), z: c.z + u * Math.sin(rd.rot) + v * Math.cos(rd.rot) };
        const along = ((p.x - a.x) * (b.x - a.x) + (p.z - a.z) * (b.z - a.z)) / roadLengthSq;
        if (along > 0.015 && along < 0.985) {
          cuts.push(along);
          const sf = surfaceAt(p.x, p.z);
          if (!sf.water && !inAirportBounds(p.x, p.z, 25)) addUrbanCrosswalks(p, rd, cross, tx, tz);
        }
      }
      cuts.sort((x, y) => x - y);
      const uniqueCuts = cuts.filter((value, index) => index === 0 || value - cuts[index - 1] > 0.012);
      for (let j = 0; j < uniqueCuts.length - 1; j++) {
        const t0 = uniqueCuts[j], t1 = uniqueCuts[j + 1];
        addRibbon(
          { x: a.x + (b.x - a.x) * t0, z: a.z + (b.z - a.z) * t0 },
          { x: a.x + (b.x - a.x) * t1, z: a.z + (b.z - a.z) * t1 },
          rd.w, 60, 0.35, rd.ci
        );
      }
      if (++roadBuildCount % 8 === 0) await yieldCityFrame();
    }
    // Airport access roads leave the city grid at its nearest outer street,
    // route around the airport's full protected footprint, and enter only at
    // the terminal's landside frontage. They never use runway or taxiway pavement.
    const roundRoadCorners = (points, radius = 90) => {
      if (points.length < 3) return points;
      const rounded = [points[0]];
      for (let i = 1; i < points.length - 1; i++) {
        const prev = points[i - 1], corner = points[i], next = points[i + 1];
        const ax = prev.x - corner.x, az = prev.z - corner.z;
        const bx = next.x - corner.x, bz = next.z - corner.z;
        const al = Math.hypot(ax, az), bl = Math.hypot(bx, bz);
        const cut = Math.min(radius, al * 0.32, bl * 0.32);
        if (cut < 2) { rounded.push(corner); continue; }
        const p0 = { x: corner.x + ax / al * cut, z: corner.z + az / al * cut };
        const p1 = { x: corner.x + bx / bl * cut, z: corner.z + bz / bl * cut };
        rounded.push(p0);
        for (let j = 1; j <= 6; j++) {
          const t = j / 6, q = 1 - t;
          rounded.push({
            x: q * q * p0.x + 2 * q * t * corner.x + t * t * p1.x,
            z: q * q * p0.z + 2 * q * t * corner.z + t * t * p1.z,
          });
        }
      }
      rounded.push(points[points.length - 1]);
      return rounded;
    };
    for (const ap of AIRPORTS) {
      if (ap.city !== c.name || !ap.terminal || !ap.bounds) continue;
      let start = null, bestD = Infinity;
      for (const road of newPaths) {
        if (road.cityId !== ci || road.w > 16 || road.pts.length < 6) continue;
        for (const index of [0, road.pts.length - 3]) {
          const candidate = { x: road.pts[index], z: road.pts[index + 2] };
          if (inAirportBounds(candidate.x, candidate.z, 0)) continue;
          const d = Math.hypot(candidate.x - ap.C.x, candidate.z - ap.C.z);
          if (d < bestD) { bestD = d; start = candidate; }
        }
      }
      if (!start) continue;

      const local = (point) => {
        const dx = point.x - ap.C.x, dz = point.z - ap.C.z;
        return { u: dx * ap.U.x + dz * ap.U.z, v: dx * ap.V.x + dz * ap.V.z };
      };
      const world = (u, v) => ap.W(u, v);
      const bounds = ap.bounds, margin = 190;
      const left = bounds.umin - margin, right = bounds.umax + margin;
      const bottom = bounds.vmin - margin, top = bounds.vmax + margin;
      const p0 = local(start);
      // Cross the airport reserve beyond the far end of every runway, then
      // approach the terminal along its landside frontage. A straight
      // centreline approach from the perimeter can otherwise cut across a
      // runway or its parallel taxiway.
      const approachU = Math.max(0, ...ap.runways.map((rw) => {
        const angle = (rw.hdg - ap.hdg) * Math.PI / 180;
        return Math.abs(rw.u || 0) + Math.abs(Math.cos(angle)) * rw.len / 2
          + Math.abs(Math.sin(angle)) * rw.width / 2 + 360;
      }));
      const entryV = ap.terminal.v1 + 28;
      const entry = world(0, entryV);
      const controls = [start];
      const addLocal = (u, v) => controls.push(world(u, v));
      if (p0.v > top) {
        addLocal(p0.u, top);
        addLocal(approachU, top);
        addLocal(approachU, entryV);
        addLocal(0, entryV);
      } else if (p0.v < bottom) {
        const side = Math.abs(p0.u - left) <= Math.abs(p0.u - right) ? left : right;
        addLocal(p0.u, bottom);
        addLocal(side, bottom);
        addLocal(side, top);
        addLocal(approachU, top);
        addLocal(approachU, entryV);
        addLocal(0, entryV);
      } else if (p0.u < left) {
        addLocal(left, p0.v);
        addLocal(left, top);
        addLocal(approachU, top);
        addLocal(approachU, entryV);
        addLocal(0, entryV);
      } else if (p0.u > right) {
        addLocal(right, p0.v);
        addLocal(right, top);
        addLocal(approachU, top);
        addLocal(approachU, entryV);
        addLocal(0, entryV);
      } else {
        const distances = [
          { side: 'left', d: p0.u - left },
          { side: 'right', d: right - p0.u },
          { side: 'bottom', d: p0.v - bottom },
          { side: 'top', d: top - p0.v },
        ].sort((a, b) => a.d - b.d);
        const side = distances[0].side;
        if (side === 'left') { addLocal(left, p0.v); addLocal(left, top); }
        else if (side === 'right') { addLocal(right, p0.v); addLocal(right, top); }
        else if (side === 'bottom') {
          const edge = p0.u < 0 ? left : right;
          addLocal(p0.u, bottom); addLocal(edge, bottom); addLocal(edge, top);
        } else addLocal(p0.u, top);
        addLocal(approachU, top);
        addLocal(approachU, entryV);
        addLocal(0, entryV);
      }
      controls.push(entry);

      // Keep every segment outside the airport reserve, except the final
      // centreline approach to the terminal forecourt on its landside (+V).
      const protectedCrossing = (point) => {
        const p = local(point);
        const inside = p.u > bounds.umin && p.u < bounds.umax && p.v > bounds.vmin && p.v < bounds.vmax;
        return inside && !(Math.abs(p.u) < 180 && p.v >= ap.terminal.v1 - 8);
      };
      const route = roundRoadCorners(controls);
      let valid = true;
      for (let i = 0; i < route.length - 1 && valid; i++) {
        const a = route[i], b = route[i + 1];
        const steps = Math.max(2, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 90));
        for (let j = 0; j <= steps; j++) {
          const t = j / steps;
          const point = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
          if (protectedCrossing(point) || surfaceAt(point.x, point.z).water) { valid = false; break; }
        }
      }
      if (!valid) continue;

      const accessPts = [];
      for (let i = 0; i < route.length - 1; i++) {
        const a = route[i], b = route[i + 1];
        const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 34));
        for (let j = 0; j < steps; j++) {
          const t = j / steps, x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
          const sf = surfaceAt(x, z);
          accessPts.push(x, sf.h + 0.48, z);
        }
      }
      const end = route[route.length - 1], endSurface = surfaceAt(end.x, end.z);
      accessPts.push(end.x, endSurface.h + 0.48, end.z);
      if (accessPts.length < 6) continue;

      for (let i = 0; i < route.length - 1; i++) {
        addRibbon(route[i], route[i + 1], 24, 55, 0.48, ci, false, true);
      }
      newPaths.push({
        pts: accessPts, w: 24, hw: true, cityId: ci,
        airportId: ap.id, name: 'airport-access-road',
      });
      await yieldCityFrame();
    }
    // Divided highways use separate one-way carriageways, a raised central
    // barrier, lane markings and curved ramps into each city's outer street grid.
    const links = [[0, 11], [11, 15], [15, 8], [0, 1], [1, 5], [5, 3], [3, 4], [3, 2], [2, 7], [2, 14], [14, 15], [5, 12], [12, 6], [6, 10], [10, 12], [1, 13], [11, 5], [4, 7]];
    const loadedCityIds = new Set([...this.builtCities, ci]);
    const usedRampEnds = [];
    const nearestStreetEndpoint = (cityId, target) => {
      let best = null, bestDistance = Infinity;
      for (const candidate of [...this.cars.paths, ...newPaths]) {
        if (candidate.cityId !== cityId || candidate.hw || candidate.highwayRamp
          || candidate.isConnector || !(candidate.w > 5 && candidate.w <= 17)
          || !candidate.pts || candidate.pts.length < 6) continue;
        const count = candidate.pts.length / 3;
        for (const endpoint of [0, 1]) {
          if (usedRampEnds.some((item) => item.path === candidate && item.end === endpoint)) continue;
          const index = endpoint ? count - 1 : 0;
          const x = candidate.pts[index * 3], z = candidate.pts[index * 3 + 2];
          const distance = Math.hypot(x - target.x, z - target.z);
          if (distance < bestDistance) {
            bestDistance = distance;
            best = { path: candidate, end: endpoint, distance };
          }
        }
      }
      return best;
    };
    const addInterchangeRamp = (laneRecord, cityId, laneEnd) => {
      const path = laneRecord.path, count = path.pts.length / 3;
      if (count < 2) return;
      const index = laneEnd ? count - 1 : 0;
      const target = {
        x: path.pts[index * 3], y: path.pts[index * 3 + 1], z: path.pts[index * 3 + 2],
      };
      const street = nearestStreetEndpoint(cityId, target);
      if (!street || street.distance < 35 || street.distance > 1250) return;
      const ramp = buildHighwayInterchangeRamp(path, laneEnd, street.path, street.end, 28);
      if (!ramp) return;
      const points = [];
      for (let k = 0; k < ramp.pts.length; k += 3) {
        const x = ramp.pts[k], z = ramp.pts[k + 2];
        const sf = surfaceAt(x, z);
        if (sf.water || inAirportBounds(x, z, 25)) return;
        const point = { x, y: sf.h + 0.59, z };
        ramp.pts[k + 1] = point.y;
        points.push(point);
      }
      usedRampEnds.push({ path: street.path, end: street.end });
      // The ramp is a single-lane, one-way connection. Entry and exit paths
      // are separate so traffic cannot drive the wrong way along a ramp.
      ramp.cityId = cityId;
      ramp.name = ramp.rampRole === 'entry'
        ? 'curved-highway-entry-ramp' : 'curved-highway-exit-ramp';
      for (let k = 1; k < points.length; k++) {
        const a = points[k - 1], b = points[k];
        addRibbon(a, b, ramp.w, 24, 0.59, cityId, false);
        const dx = b.x - a.x, dz = b.z - a.z;
        const length = Math.hypot(dx, dz) || 1;
        const nx = -dz / length, nz = dx / length;
        for (const side of [-1, 1]) {
          const offset = side * (ramp.w * 0.5 - 0.24);
          addHighwayStrip(
            highwayMarkPos, highwayMarkIdx,
            { x: a.x + nx * offset, y: a.y, z: a.z + nz * offset },
            { x: b.x + nx * offset, y: b.y, z: b.z + nz * offset },
            0.18, 0.11
          );
        }
      }
      newPaths.push(ramp);
    };

    for (const [i, j] of links) {
      const key = i < j ? i + ':' + j : j + ':' + i;
      if (!loadedCityIds.has(i) || !loadedCityIds.has(j) || this.highwayLinksBuilt.has(key)) continue;
      this.highwayLinksBuilt.set(key, ci);
      const pathOwner = ci;
      const cityA = CITIES[i], cityB = CITIES[j];
      const dx = cityB.x - cityA.x, dz = cityB.z - cityA.z;
      const length = Math.hypot(dx, dz);
      if (length < 100) continue;
      const nx = -dz / length, nz = dx / length;
      const bend = Math.min(2600, length * 0.035) * ((i + j) % 2 ? 1 : -1);
      const trimA = Math.min(0.30, Math.max(0.02, (cityA.r || 2500) * 0.76 / length));
      const trimB = Math.min(0.30, Math.max(0.02, (cityB.r || 2500) * 0.76 / length));
      const tStart = trimA, tEnd = 1 - trimB;
      const sampleCount = Math.max(24, Math.min(1400, Math.ceil(length * (tEnd - tStart) / 320)));
      const centerSamples = [];
      let previousMedian = null;
      for (let sample = 0; sample <= sampleCount; sample++) {
        const t = tStart + (tEnd - tStart) * sample / sampleCount;
        const x = cityA.x + dx * t + nx * bend * Math.sin(Math.PI * t);
        const z = cityA.z + dz * t + nz * bend * Math.sin(Math.PI * t);
        const tangentX = dx + nx * bend * Math.PI * Math.cos(Math.PI * t);
        const tangentZ = dz + nz * bend * Math.PI * Math.cos(Math.PI * t);
        const tangentLength = Math.hypot(tangentX, tangentZ) || 1;
        const normal = { x: -tangentZ / tangentLength, z: tangentX / tangentLength };
        const sf = surfaceAt(x, z);
        if (sf.water || inAirportBounds(x, z, 30)) {
          previousMedian = null;
          centerSamples.push(null);
          continue;
        }
        const point = { x, y: sf.h + 0.57, z, nx: normal.x, nz: normal.z };
        centerSamples.push(point);
        if (previousMedian) {
          addHighwayStrip(highwayMedianPos, highwayMedianIdx, previousMedian, point, 2.5, -0.015);
          addHighwayBarrier(previousMedian, point);
        }
        previousMedian = point;
      }

      const laneRecords = [];
      const laneWidth = 11.2, laneOffset = 7.35;
      for (const side of [1, -1]) {
        const ordered = side === 1 ? centerSamples : centerSamples.slice().reverse();
        let points = [];
        const flushLane = () => {
          if (points.length >= 2) {
            const flat = [];
            for (const point of points) flat.push(point.x, point.y, point.z);
            const lane = {
              pts: flat, w: laneWidth, hw: true, oneWay: true,
              cityId: pathOwner, name: side > 0 ? 'divided-highway-eastbound' : 'divided-highway-westbound',
            };
            newPaths.push(lane);
            laneRecords.push({ path: lane, side });
            addHighwayMarkings(points, laneWidth);
          }
          points = [];
        };
        let previous = null;
        for (const center of ordered) {
          if (!center) {
            flushLane(); previous = null; continue;
          }
          const x = center.x + center.nx * side * laneOffset;
          const z = center.z + center.nz * side * laneOffset;
          const sf = surfaceAt(x, z);
          if (sf.water || inAirportBounds(x, z, 30)) {
            flushLane(); previous = null; continue;
          }
          const point = { x, y: sf.h + 0.62, z };
          if (previous) addRibbon(previous, point, laneWidth, 60, 0.62, pathOwner, false);
          points.push(point);
          previous = point;
        }
        flushLane();
      }

      // Each carriageway gets a curved merge ramp into the nearest outer-grid
      // street endpoint at both ends. These are real traffic paths, not decals.
      for (const lane of laneRecords) {
        const path = lane.path, count = path.pts.length / 3;
        if (count < 2) continue;
        const startPoint = { x: path.pts[0], z: path.pts[2] };
        const endPoint = { x: path.pts[(count - 1) * 3], z: path.pts[(count - 1) * 3 + 2] };
        const dStartA = Math.hypot(startPoint.x - cityA.x, startPoint.z - cityA.z);
        const dStartB = Math.hypot(startPoint.x - cityB.x, startPoint.z - cityB.z);
        const dEndA = Math.hypot(endPoint.x - cityA.x, endPoint.z - cityA.z);
        const dEndB = Math.hypot(endPoint.x - cityB.x, endPoint.z - cityB.z);
        const startCity = dStartA <= dStartB ? i : j;
        const endCity = dEndA <= dEndB ? i : j;
        const startDistance = Math.min(dStartA, dStartB);
        const endDistance = Math.min(dEndA, dEndB);
        if (startDistance < 12000) addInterchangeRamp(lane, startCity, 0);
        if (endDistance < 12000) addInterchangeRamp(lane, endCity, 1);
      }
    }
    // Pick a small set of real residential curbside spawn points. Each is
    // projected to the closest local street so the player never starts inside
    // a house or on a building footprint.
    const cityAirports = AIRPORTS.filter((airport) => airport.city === c.name);
    const destinationAirport = cityAirports.find((airport) =>
      newPaths.some((path) => path.airportId === airport.id
        && path.name === 'airport-access-road')
    ) || null;
    const homeSpawns = [];
    const candidateStep = Math.max(1, Math.floor(homeCandidates.length / 60));
    for (let hi = 0; destinationAirport && hi < homeCandidates.length && homeSpawns.length < 60; hi += candidateStep) {
      const home = homeCandidates[hi];
      let nearest = null, nearestD = Infinity;
      for (const path of newPaths) {
        if (path.cityId !== ci || path.w > 16.1 || !path.pts || path.pts.length < 6) continue;
        for (let i = 0; i < path.pts.length - 3; i += 3) {
          const ax = path.pts[i], az = path.pts[i + 2];
          const bx = path.pts[i + 3], bz = path.pts[i + 5];
          const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
          const t = l2 > 0.01 ? clamp(((home.x - ax) * dx + (home.z - az) * dz) / l2, 0, 1) : 0;
          const px = ax + dx * t, pz = az + dz * t;
          const d = Math.hypot(home.x - px, home.z - pz);
          if (d < nearestD) {
            const length = Math.sqrt(l2) || 1;
            nearestD = d;
            nearest = {
              path, x: px, z: pz,
              y: path.pts[i + 1] + (path.pts[i + 4] - path.pts[i + 1]) * t,
              dx, dz, length,
            };
          }
        }
      }
      if (!nearest || nearestD > 38) continue;
      const nx = -nearest.dz / nearest.length, nz = nearest.dx / nearest.length;
      const side = (home.x - nearest.x) * nx + (home.z - nearest.z) * nz >= 0 ? 1 : -1;
      const curb = nearest.path.w / 2 + 2.35;
      const sx = nearest.x + nx * side * curb;
      const sz = nearest.z + nz * side * curb;
      if (collisionBoxes.some((box) => {
        const dx = sx - box.x, dz = sz - box.z;
        const ca = Math.cos(box.rot || 0), sa = Math.sin(box.rot || 0);
        return Math.abs(dx * ca + dz * sa) < box.w / 2 + 2
          && Math.abs(-dx * sa + dz * ca) < box.d / 2 + 2;
      })) continue;
      homeSpawns.push({
        cityId: ci, cityName: c.name, x: sx, z: sz,
        y: nearest.y - 0.35,
        hdg: Math.atan2(nearest.dx, -nearest.dz) * 180 / Math.PI,
        airportId: destinationAirport?.id || null,
      });
    }

    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    rg.setIndex(idx);
    rg.computeVertexNormals();
    const rn = rg.attributes.normal;
    for (let i = 0; i < rn.count; i++) {
      if (rn.getY(i) < 0) rn.setXYZ(i, -rn.getX(i), -rn.getY(i), -rn.getZ(i));
      if (i > 0 && i % 12000 === 0) await yieldCityFrame();
    }
    const roadMat = new THREE.MeshStandardMaterial({ color: 0x3b3c3e, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, side: THREE.DoubleSide });
    addSeasonalRoadSnow(roadMat, this.winterU);
    applyWetSurfaceMaterial(roadMat, { darken: 0.16, roughness: 0.78, puddles: 0.20 });
    const roadMesh = new THREE.Mesh(rg, roadMat);
    roadMesh.userData.earthGeographicGeometry = true;
    roadMesh.receiveShadow = true;
    cityGroup.add(roadMesh);

    const addRoadDetail = (positions, indices, name, material) => {
      if (positions.length < 12 || indices.length < 6) return;
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geometry.setIndex(indices);
      geometry.computeVertexNormals();
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = name;
      mesh.userData.earthGeographicGeometry = true;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      cityGroup.add(mesh);
    };
    addRoadDetail(
      highwayMedianPos, highwayMedianIdx, 'divided-highway-landscape-median',
      new THREE.MeshStandardMaterial({ color: 0x56634b, roughness: 0.98, side: THREE.DoubleSide })
    );
    addRoadDetail(
      highwayBarrierPos, highwayBarrierIdx, 'divided-highway-central-barriers',
      new THREE.MeshStandardMaterial({ color: 0x92999a, roughness: 0.62, metalness: 0.18, side: THREE.DoubleSide })
    );
    addRoadDetail(
      highwayMarkPos, highwayMarkIdx, 'divided-highway-lane-markings',
      new THREE.MeshBasicMaterial({
        color: 0xe6e7df, side: THREE.DoubleSide,
        polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
      })
    );
    addRoadDetail(
      urbanYellowPos, urbanYellowIdx, 'city-avenue-double-yellow-centerlines',
      new THREE.MeshBasicMaterial({
        color: 0xf0c84b, side: THREE.DoubleSide,
        polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
      })
    );
    addRoadDetail(
      urbanWhitePos, urbanWhiteIdx, 'city-crosswalk-and-avenue-markings',
      new THREE.MeshBasicMaterial({
        color: 0xf0f0e8, side: THREE.DoubleSide,
        polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5,
      })
    );

    if (sidewalkPos.length >= 12 && sidewalkIdx.length >= 6) {
      const sg = new THREE.BufferGeometry();
      sg.setAttribute('position', new THREE.Float32BufferAttribute(sidewalkPos, 3));
      sg.setIndex(sidewalkIdx);
      sg.computeVertexNormals();
      const sidewalkMat = new THREE.MeshStandardMaterial({
        color: 0x888b88, roughness: 0.96,
        polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
        side: THREE.DoubleSide,
      });
      addSeasonalRoadSnow(sidewalkMat, this.winterU);
      const sidewalkMesh = new THREE.Mesh(sg, sidewalkMat);
      sidewalkMesh.name = 'city-sidewalks';
      sidewalkMesh.userData.earthGeographicGeometry = true;
      sidewalkMesh.receiveShadow = true;
      cityGroup.add(sidewalkMesh);
    }
    if (streetLampPoints.length) {
      const pole = new THREE.CylinderGeometry(0.075, 0.12, 7.5, 7).translate(0, 3.75, 0);
      const arm = new THREE.BoxGeometry(1.85, 0.085, 0.085).translate(0.92, 7.12, 0);
      const head = new THREE.BoxGeometry(0.58, 0.16, 0.38).translate(1.93, 7.02, 0);
      const lampGeometry = mergeGeometries([pole, arm, head], false);
      pole.dispose(); arm.dispose(); head.dispose();
      const lampMaterial = new THREE.MeshStandardMaterial({
        color: 0x41474b, roughness: 0.54, metalness: 0.62,
        emissive: 0xffd69a, emissiveIntensity: 0,
      });
      const lamps = new THREE.InstancedMesh(lampGeometry, lampMaterial, streetLampPoints.length);
      const lampDummy = new THREE.Object3D();
      streetLampPoints.forEach((point, index) => {
        lampDummy.position.set(point.x, point.y, point.z);
        lampDummy.rotation.set(0, point.yaw, 0);
        lampDummy.scale.set(1, 1, 1);
        lampDummy.updateMatrix();
        lamps.setMatrixAt(index, lampDummy.matrix);
      });
      lamps.instanceMatrix.needsUpdate = true;
      lamps.computeBoundingSphere();
      lamps.name = 'city-streetlight-poles';
      lamps.castShadow = false; lamps.receiveShadow = true;
      lamps.userData.earthGeographicGeometry = true;
      cityGroup.add(lamps);
      this.streetLightMaterials.push(lampMaterial);
    }
    const pedestrianSystem = new CityPedestrians(
      sidewalkPaths, ci, c.tier === 3 ? 28 : c.tier === 2 ? 18 : 10
    );
    for (const walker of pedestrianSystem.walkers) {
      walker.group.userData.earthGeographicGeometry = true;
    }
    cityGroup.add(pedestrianSystem.group);

    // Civic facilities are modeled as separate campus complexes so the city
    // does not consist only of generic residential and downtown buildings.
    for (const site of civicSites) {
      const campus = makeCivicComplex(site);
      cityGroup.add(campus);
      const addCampusObstacle = (ox, oz, w, d) => {
        const ca = Math.cos(site.rot), sa = Math.sin(site.rot);
        collisionBoxes.push({
          x: site.x + ox * ca - oz * sa,
          z: site.z + ox * sa + oz * ca,
          w, d, rot: site.rot,
        });
      };
      if (site.type === 'hospital') {
        addCampusObstacle(0, 0, 58, 38);
        addCampusObstacle(39, 7, 27, 24);
        addCampusObstacle(-36, 7, 22, 22);
      } else {
        addCampusObstacle(0, 0, 54, 28);
        addCampusObstacle(-35, 8, 29, 24);
        addCampusObstacle(33, 7, 23, 19);
        addCampusObstacle(-27, -28, 30, 24);
      }
      // Campus windows share the city point-light buffer, so they switch on
      // with the normal night cycle without introducing dynamic light objects.
      for (const point of campus.userData.nightWindowPoints || []) {
        lightPts.push([point.x, point.y, point.z, 0]);
      }
      await yieldCityFrame();
    }

    // Spatially index building and civic footprints so player and AI cars
    // only test nearby collision volumes instead of scanning every city block.
    const obstacleCellSize = 160;
    const obstacleGrid = new Map();
    for (const box of collisionBoxes) {
      const radius = Math.hypot(box.w, box.d) * 0.5 + 12;
      const minX = Math.floor((box.x - radius) / obstacleCellSize);
      const maxX = Math.floor((box.x + radius) / obstacleCellSize);
      const minZ = Math.floor((box.z - radius) / obstacleCellSize);
      const maxZ = Math.floor((box.z + radius) / obstacleCellSize);
      for (let gx = minX; gx <= maxX; gx++) for (let gz = minZ; gz <= maxZ; gz++) {
        const key = gx + ':' + gz;
        let cell = obstacleGrid.get(key);
        if (!cell) obstacleGrid.set(key, cell = []);
        cell.push(box);
      }
    }

    // night lights (points with warm glow)
    const lp = new Float32Array(lightPts.length * 3), lc = new Float32Array(lightPts.length * 3);
    for (let i = 0; i < lightPts.length; i++) {
      const [x, y, z, t] = lightPts[i];
      lp.set([x, y, z], i * 3);
      if (t === 1) lc.set([1, 0.1, 0.05], i * 3);
      else if (t === 2) lc.set([1, 0.75, 0.42], i * 3);
      else lc.set([1, 0.85, 0.6], i * 3);
      if (i > 0 && i % 5000 === 0) await yieldCityFrame();
    }
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.BufferAttribute(lp, 3));
    lg.setAttribute('color', new THREE.BufferAttribute(lc, 3));
    const lightMesh = new THREE.Points(lg, makeGlowPointsMaterial(5.0));
    lightMesh.userData.earthGeographicGeometry = true;
    lightMesh.frustumCulled = false;
    cityGroup.add(lightMesh);
    this.lightMeshes.push({ mesh: lightMesh, count: lp.length / 3 });
    this.group.add(cityGroup);
    this.cityGroups.set(ci, cityGroup);
    this.cityObstacles.set(ci, collisionBoxes);
    this.cityObstacleGrid.set(ci, obstacleGrid);
    this.homeSpawns.set(ci, homeSpawns);
    this.pedestrianSystems.set(ci, pedestrianSystem);
    this.builtCities.add(ci);
    this.paths.push(...newPaths);
    this.cars.addPaths(newPaths);
    this.setDensity(this.density);
    this.buildingCities.delete(ci);
    return true;
  }
  removeCity(cityId) {
    if (this.drive?.active && this.drive.cityId === cityId) return false;
    const cityGroup = this.cityGroups.get(cityId);
    if (!cityGroup) return false;
    cityGroup.removeFromParent();
    const geometries = new Set(), materials = new Set();
    const sharedMaterials = new Set(Object.values(this.mats || {}).filter(Boolean));
    cityGroup.traverse((object) => {
      if (object.geometry) geometries.add(object.geometry);
      if (object.material) {
        for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
          if (material && material !== this.bmat && !sharedMaterials.has(material)) materials.add(material);
        }
      }
    });
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
    this.cityGroups.delete(cityId);
    this.builtCities.delete(cityId);
    this.cityObstacles.delete(cityId);
    this.cityObstacleGrid.delete(cityId);
    this.homeSpawns.delete(cityId);
    this.pedestrianSystems.delete(cityId);
    this.towerSets = this.towerSets.filter((item) => item.cityId !== cityId);
    this.houseCells = this.houseCells.filter((item) => item.cityId !== cityId);
    this.lightMeshes = this.lightMeshes.filter((item) => item.mesh.parent !== cityGroup);
    this.streetLightMaterials = this.streetLightMaterials.filter((material) =>
      ![...cityGroup.children].some((object) => object.isInstancedMesh && object.material === material)
    );
    this.paths = this.paths.filter((path) => path.cityId !== cityId);
    this.cars.removePathsForCity(cityId);
    const parkingGroup = this.cars.roadPropGroups.get(cityId);
    if (parkingGroup) {
      parkingGroup.traverse((object) => {
        object.geometry?.dispose?.();
        if (object.material) for (const material of Array.isArray(object.material) ? object.material : [object.material]) material?.dispose?.();
      });
      parkingGroup.removeFromParent();
      this.cars.roadPropGroups.delete(cityId);
    }
    this.cars.rebuildRoadInfrastructure();
    for (const [key, owner] of this.highwayLinksBuilt) {
      if (owner === cityId) this.highwayLinksBuilt.delete(key);
    }
    this.counts = {
      towers: this.towerSets.reduce((sum, item) => sum + item.count, 0),
      houses: this.houseCells.reduce((sum, item) => sum + item.count, 0),
    };
    this._lodTick = -1;
    return true;
  }
  update(night, cam, dt = 0) {
    this.nightU.value = night;
    if (cam) {
      this._streamAcc += Math.max(0, dt || 0);
      const streamInterval = Math.max(0.75, this.q.cityStreamInterval || 1.0);
      if (this._streamAcc >= streamInterval) {
        this._streamAcc = 0;
        // Single-pass nearest/farthest selection avoids allocating and sorting a
        // full-world distance array every streaming tick.
        let wanted = null, wantedDistance = Infinity;
        let farthest = null, farthestDistance = -Infinity;
        const maxGroups = Math.max(3, this.q.cityMaxGroups || 6);
        for (let id = 0; id < CITIES.length; id++) {
          const city = CITIES[id];
          const distance = Math.hypot(city.x - cam.x, city.z - cam.z);
          if (this.cityGroups.has(id)) {
            if (distance > farthestDistance) { farthestDistance = distance; farthest = id; }
          } else if (!this.builtCities.has(id) && !this.buildingCities.has(id)
            && distance < (city.r || 0) + this.q.towerDist + 5000
            && distance < wantedDistance) {
            wanted = id; wantedDistance = distance;
          }
        }
        if (this.cityGroups.size >= maxGroups && farthest != null && farthestDistance > 52000) {
          this.removeCity(farthest);
        }
        if (wanted != null && this.cityGroups.size < maxGroups && this.buildingCities.size === 0) {
          this.build([wanted]).catch((error) => {
            this.buildingCities.delete(wanted);
            console.error('[Skyreach] City tile build failed:', wanted, error);
          });
        }
        // Keep a small nearby cache, but release distant geometry and GPU buffers.
        if (this.cityGroups.size > 3 && farthest != null && farthestDistance > 82000) {
          this.removeCity(farthest);
        }
      }
      this.cars.update(cam, dt, night);
      for (const [cityId, pedestrians] of this.pedestrianSystems) {
        const city = CITIES[cityId];
        const distance = Math.hypot(city.x - cam.x, city.z - cam.z);
        pedestrians.update(Math.min(0.08, Math.max(0, dt || 0)), distance < (this.q.houseLo || 17000) + 1200);
      }
      this.drive?.update(dt, night, cam);
    }
    const lodTick = Math.floor(performance.now() / 220);
    if (cam && this.houseCells && lodTick !== this._lodTick) {
      this._lodTick = lodTick;
      for (const c of this.houseCells) {
        const d = Math.hypot(c.x - cam.x, c.z - cam.z);
        c.hi.visible = d < this.q.houseHi && this.density > 0.25;
        c.lo.visible = d >= this.q.houseHi && d < this.q.houseLo && this.density > 0.25;
      }
      for (const t of this.towerSets) {
        const d = Math.hypot(t.x - cam.x, t.z - cam.z) - t.r;
        t.mesh.visible = d < this.q.towerDist && this.density > 0.25;
        if (t.roof) t.roof.visible = d < Math.min(8000, this.q.towerDist) && this.density >= 0.75;
      }
    }
    for (const item of this.lightMeshes) item.mesh.material.uniforms.uOpacity.value = night;
    for (const material of this.streetLightMaterials) material.emissiveIntensity = night * 1.65;
  }
}

// Points material with distance-aware glow sprites (for city/airport/runway lights)
export function makeGlowPointsMaterial(size = 4, opts = {}) {
  return new THREE.ShaderMaterial({
    uniforms: { uSize: { value: size }, uOpacity: { value: 1 }, uScale: { value: (typeof window !== 'undefined' && Number.isFinite(window.innerHeight) ? window.innerHeight : 1024) / 2 }, uTime: { value: 0 } },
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

// Traffic on city streets and highways: instanced cars that follow the sampled road ribbons in the
// right-hand lane, turning around at the ends. Only roads near the camera are populated.
export class CityCars {
  constructor(group, paths) {
    const R = rng(77);
    this.R = R;
    this.group = group;
    this.paths = [];
    this.intersections = new Map();
    this.signalHeads = [];
    this.signalCapacity = 4096;
    this.max = 1400;
    this.limit = 650;
    this.clock = 0;

    // Each vehicle family is one InstancedMesh: lots of traffic without
    // creating a separate draw call for every individual car.
    const tone = {
      body: [1, 1, 1], glass: [0.12, 0.17, 0.22], trim: [0.055, 0.06, 0.07],
      accent: [0.82, 0.84, 0.84], chrome: [0.58, 0.62, 0.66],
      white: [0.94, 0.94, 0.9], taxiYellow: [1, 0.72, 0.04], busYellow: [1, 0.72, 0.03],
      fireRed: [0.78, 0.035, 0.025], red: [1, 0.025, 0.015],
      blue: [0.015, 0.12, 1], amber: [1, 0.42, 0.015],
    };
    const colorGeometry = (source, shade) => {
      const geo = source.index ? source.toNonIndexed() : source.clone();
      const rgb = tone[shade] || tone.body;
      const colors = new Float32Array(geo.attributes.position.count * 3);
      for (let i = 0; i < geo.attributes.position.count; i++) {
        colors[i * 3] = rgb[0]; colors[i * 3 + 1] = rgb[1]; colors[i * 3 + 2] = rgb[2];
      }
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      geo.deleteAttribute('uv');
      return geo;
    };
    const makePart = (size, at, shade) => colorGeometry(
      new THREE.BoxGeometry(size[0], size[1], size[2]).translate(at[0], at[1], at[2]), shade
    );
    const trafficMaterial = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.meshes = new Map();
    for (const spec of CITY_TRAFFIC_FLEET) {
      const parts = spec.parts.map((p) => makePart(p.size, p.at, p.tone));
      const tire = new THREE.CylinderGeometry(spec.wheelRadius, spec.wheelRadius, 0.24, 10, 1).rotateX(Math.PI / 2);
      const rim = new THREE.CylinderGeometry(spec.wheelRadius * 0.48, spec.wheelRadius * 0.48, 0.075, 9, 1).rotateX(Math.PI / 2);
      for (const x of spec.wheelX) for (const side of [-1, 1]) {
        const z = side * (spec.width / 2 - 0.06);
        parts.push(colorGeometry(tire.clone().translate(x, spec.wheelRadius, z), 'trim'));
        parts.push(colorGeometry(rim.clone().translate(x, spec.wheelRadius, side * (spec.width / 2 + 0.055)), 'chrome'));
      }
      const geo = mergeGeometries(parts, false);
      for (const partGeo of parts) partGeo.dispose();
      tire.dispose(); rim.dispose();
      geo.computeBoundingSphere();
      const mesh = new THREE.InstancedMesh(geo, trafficMaterial, this.max);
      mesh.name = 'city-traffic-' + spec.id;
      mesh.count = 0; mesh.frustumCulled = false;
      mesh.castShadow = false; mesh.receiveShadow = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      group.add(mesh);
      this.meshes.set(spec.id, mesh);
    }

    // Head/tail glow points; emergency vehicles get separate roof strobes.
    this.lp = new Float32Array(this.max * 2 * 3);
    const lightColors = new Float32Array(this.max * 2 * 3);
    for (let i = 0; i < this.max; i++) {
      lightColors.set([1, 0.94, 0.78], i * 6);
      lightColors.set([0.92, 0.045, 0.025], i * 6 + 3);
    }
    const lightGeo = new THREE.BufferGeometry();
    lightGeo.setAttribute('position', new THREE.BufferAttribute(this.lp, 3).setUsage(THREE.DynamicDrawUsage));
    lightGeo.setAttribute('color', new THREE.BufferAttribute(lightColors, 3));
    lightGeo.setDrawRange(0, 0);
    this.lights = new THREE.Points(lightGeo, makeGlowPointsMaterial(1.4));
    this.lights.frustumCulled = false;
    group.add(this.lights);

    this.ep = new Float32Array(this.max * 2 * 3);
    const emergencyColors = new Float32Array(this.max * 2 * 3);
    for (let i = 0; i < this.max; i++) {
      emergencyColors.set([1, 0.025, 0.015], i * 6);
      emergencyColors.set([0.025, 0.18, 1], i * 6 + 3);
    }
    const emergencyGeo = new THREE.BufferGeometry();
    emergencyGeo.setAttribute('position', new THREE.BufferAttribute(this.ep, 3).setUsage(THREE.DynamicDrawUsage));
    emergencyGeo.setAttribute('color', new THREE.BufferAttribute(emergencyColors, 3));
    emergencyGeo.setDrawRange(0, 0);
    this.emergencyLights = new THREE.Points(emergencyGeo, makeGlowPointsMaterial(2.0));
    this.emergencyLights.frustumCulled = false;
    group.add(this.emergencyLights);

    // Instanced, soft-edged light spill on the road: one white pool per headlamp,
    // one dim red pool per tail, plus red/blue flashes for emergency vehicles.
    this.groundLights = createGroundPoolMesh(this.max * 2);
    this.groundLights.name = 'city-traffic-head-tail-ground-light-pools';
    group.add(this.groundLights);
    this.emergencyGroundLights = createGroundPoolMesh(this.max * 2);
    this.emergencyGroundLights.name = 'city-traffic-emergency-ground-light-pools';
    group.add(this.emergencyGroundLights);

    this.cars = [];
    this.near = [];
    this.nearSet = new Set();
    this.spawnFocusS = new Map();
    this.nearT = 99;
    this.nearAt = null;
    this.m = new THREE.Matrix4();
    this.poolDummy = new THREE.Object3D();
    this.poolColor = new THREE.Color();
    this.renderAnchor = { x: 0, y: 0, z: 0 };
    this.signalDummy = new THREE.Object3D();
    const signalCapacity = this.signalCapacity;
    this.signalPoleMesh = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.13, 0.17, 5.8, 7),
      new THREE.MeshStandardMaterial({ color: 0x4a5258, roughness: 0.82 }),
      signalCapacity
    );
    this.signalHousingMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.95, 2.35, 0.58),
      new THREE.MeshStandardMaterial({ color: 0x20262b, roughness: 0.68 }),
      signalCapacity
    );
    const signalLensGeo = new THREE.SphereGeometry(0.235, 10, 8);
    const signalLensMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    this.signalRedMesh = new THREE.InstancedMesh(signalLensGeo, signalLensMat, signalCapacity);
    this.signalYellowMesh = new THREE.InstancedMesh(signalLensGeo, signalLensMat, signalCapacity);
    this.signalGreenMesh = new THREE.InstancedMesh(signalLensGeo, signalLensMat, signalCapacity);
    const pedLensGeo = new THREE.SphereGeometry(0.14, 8, 6);
    this.pedStopMesh = new THREE.InstancedMesh(pedLensGeo, signalLensMat, signalCapacity);
    this.pedWalkMesh = new THREE.InstancedMesh(pedLensGeo, signalLensMat, signalCapacity);
    this.signalMeshes = [
      this.signalPoleMesh, this.signalHousingMesh,
      this.signalRedMesh, this.signalYellowMesh, this.signalGreenMesh,
      this.pedStopMesh, this.pedWalkMesh,
    ];
    for (const mesh of this.signalMeshes) {
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.userData.earthAnchor = this.renderAnchor;
      group.add(mesh);
    }
    this.signalGroundLights = createGroundPoolMesh(this.signalCapacity, 'city-traffic-signal-ground-light-spill');
    this.signalGroundLights.count = 0;
    this.signalGroundLights.userData.earthAnchor = this.renderAnchor;
    group.add(this.signalGroundLights);
    this.busStopCapacity = 2048;
    const shelterMat = new THREE.MeshStandardMaterial({ color: 0x65777c, roughness: 0.78, metalness: 0.1 });
    const shelterSignMat = new THREE.MeshStandardMaterial({ color: 0x1c6281, roughness: 0.65 });
    this.busStopRoofMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(8.5, 0.28, 3.1), shelterMat, this.busStopCapacity);
    this.busStopBenchMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(4.2, 0.55, 0.55), shelterMat, this.busStopCapacity);
    this.busStopPostMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.16, 2.55, 0.16), shelterMat, this.busStopCapacity * 4);
    this.busStopSignMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.72, 1.55, 0.16), shelterSignMat, this.busStopCapacity);
    this.busStopMeshes = [this.busStopRoofMesh, this.busStopBenchMesh, this.busStopPostMesh, this.busStopSignMesh];
    this.busStopCount = 0;
    for (const mesh of this.busStopMeshes) {
      mesh.count = 0; mesh.frustumCulled = false; mesh.userData.earthAnchor = this.renderAnchor; group.add(mesh);
    }
    this.directionSignCapacity = 1024;
    const signCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
    let signTexture = null;
    if (signCanvas) {
      signCanvas.width = 512; signCanvas.height = 128;
      const ctx = signCanvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#17623c'; ctx.fillRect(0, 0, 512, 128);
        ctx.strokeStyle = '#f2f5ee'; ctx.lineWidth = 7; ctx.strokeRect(5, 5, 502, 118);
        ctx.fillStyle = '#ffffff'; ctx.font = 'bold 40px Arial'; ctx.textAlign = 'center';
        ctx.fillText('CITY CENTER  •  AIRPORT', 256, 80);
        signTexture = new THREE.CanvasTexture(signCanvas);
      }
    }
    this.directionSignBoardMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(13.5, 2.0, 0.32),
      new THREE.MeshStandardMaterial({ color: 0xffffff, map: signTexture, roughness: 0.7 }),
      this.directionSignCapacity
    );
    this.directionSignPostMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.18, 5.5, 0.18),
      new THREE.MeshStandardMaterial({ color: 0x596166, roughness: 0.8 }),
      this.directionSignCapacity * 2
    );
    this.directionSignMeshes = [this.directionSignBoardMesh, this.directionSignPostMesh];
    this.directionSignCount = 0;
    for (const mesh of this.directionSignMeshes) {
      mesh.count = 0; mesh.frustumCulled = false; mesh.userData.earthAnchor = this.renderAnchor; group.add(mesh);
    }
    this.roadPropGroups = new Map();
    this.addPaths(paths);
  }
  setLimit(n) {
    this.limit = Math.max(0, Math.min(this.max, Math.floor(Number(n) || 0)));
    if (this.cars.length > this.limit) this.cars.length = this.limit;
  }
  refreshNear(cam) {
    const RAD = 5200;
    this.near = this.paths.filter((p) => Number.isFinite(p.len) && p.len > 1
      && Math.hypot(p.cx - cam.x, p.cz - cam.z) - p.rad < RAD);
    this.nearSet = new Set(this.near);
    this.spawnFocusS = new Map();
    this.nearCum = [];
    let length = 0;
    for (const p of this.near) {
      length += p.len; this.nearCum.push(length);
      let nearest = Infinity, focusS = p.len * 0.5;
      for (let i = 0; i < p.cum.length; i++) {
        const dx = p.pts[i * 3] - cam.x, dz = p.pts[i * 3 + 2] - cam.z;
        const distanceSq = dx * dx + dz * dz;
        if (distanceSq < nearest) { nearest = distanceSq; focusS = p.cum[i]; }
      }
      if (nearest < (RAD + p.rad) * (RAD + p.rad)) this.spawnFocusS.set(p, focusS);
    }
    this.nearLen = length;
    this.nearAt = { x: cam.x, z: cam.z };
    this.nearT = 0;
  }
  addPaths(paths) {
    for (const path of paths || []) {
      if (!path?.pts || path.pts.length < 6 || this.paths.includes(path)) continue;
      const count = path.pts.length / 3, points = path.pts;
      path.cum = new Float32Array(count);
      let length = 0;
      for (let i = 1; i < count; i++) {
        length += Math.hypot(
          points[i * 3] - points[i * 3 - 3],
          points[i * 3 + 2] - points[i * 3 - 1]
        );
        path.cum[i] = length;
      }
      path.len = length;
      path.cx = (points[0] + points[(count - 1) * 3]) / 2;
      path.cz = (points[2] + points[(count - 1) * 3 + 2]) / 2;
      path.rad = length / 2;
      path.speed = path.highwayRamp
        ? (path.rampRole === 'entry' ? 19 + this.R() * 2 : 17 + this.R() * 2)
        : path.hw ? 26 + this.R() * 6
          : path.w > 12 ? 15 + this.R() * 3 : 10 + this.R() * 3;
      if (!path.hw && !path.highwayRamp && !path.isConnector && path.w >= 14 && path.len > 88) {
        const stopHash = Math.abs(Math.round(path.cx / 31) * 17
          + Math.round(path.cz / 47) * 23 + (Number(path.cityId) || 0) * 19);
        path.busStopS = stopHash % 8 === 0 ? path.len * 0.5 : null;
      } else path.busStopS = null;
      if (Number.isFinite(path.len) && path.len > 1) this.paths.push(path);
    }

    const endpoints = new Map();
    for (const path of this.paths) {
      path.links = [[], []];
      path.signalEnds = [null, null];
      const count = path.pts.length / 3;
      for (let end = 0; end < 2; end++) {
        const index = end ? count - 1 : 0;
        const key = `${Math.round(path.pts[index * 3] / 3)}:${Math.round(path.pts[index * 3 + 2] / 3)}`;
        const bucket = endpoints.get(key) || [];
        bucket.push({ path, end, key });
        endpoints.set(key, bucket);
      }
    }

    // Install signals only where two arterial axes meet. Minor local street
    // junctions remain uncontrolled, matching a mixed urban road hierarchy.
    this.intersections.clear();
    this.signalHeads.length = 0;
    for (const mesh of this.signalMeshes || []) mesh.count = 0;
    for (const [key, bucket] of endpoints) {
      if (bucket.length < 4) continue;
      const streetItems = bucket.filter((item) => {
        const path = item.path;
        return !path.hw && !path.highwayRamp && !path.isConnector
          && !path.oneWay && path.w > 5 && path.w <= 16.5;
      });
      if (streetItems.length < 4) continue;
      const reference = streetItems.find((item) => item.path.w >= 14) || streetItems[0];
      const refCount = reference.path.pts.length / 3;
      const refEndIndex = reference.end ? refCount - 1 : 0;
      const refInsideIndex = reference.end ? refCount - 2 : 1;
      const refDx = reference.path.pts[refEndIndex * 3] - reference.path.pts[refInsideIndex * 3];
      const refDz = reference.path.pts[refEndIndex * 3 + 2] - reference.path.pts[refInsideIndex * 3 + 2];
      const refLength = Math.hypot(refDx, refDz) || 1;
      const axisX = refDx / refLength, axisZ = refDz / refLength;
      const majorItems = [], minorItems = [];
      for (const item of streetItems) {
        const count = item.path.pts.length / 3;
        const endIndex = item.end ? count - 1 : 0;
        const insideIndex = item.end ? count - 2 : 1;
        const dx = item.path.pts[endIndex * 3] - item.path.pts[insideIndex * 3];
        const dz = item.path.pts[endIndex * 3 + 2] - item.path.pts[insideIndex * 3 + 2];
        const length = Math.hypot(dx, dz) || 1;
        const alignment = Math.abs((dx * axisX + dz * axisZ) / length);
        (alignment >= 0.72 ? majorItems : minorItems).push({ ...item, dx: dx / length, dz: dz / length });
      }
      if (majorItems.length < 2 || minorItems.length < 2
        || !majorItems.some((item) => item.path.w >= 14)
        || !minorItems.some((item) => item.path.w >= 14)) continue;
      const first = streetItems[0];
      const pointCount = first.path.pts.length / 3;
      const pointIndex = first.end ? pointCount - 1 : 0;
      const x = first.path.pts[pointIndex * 3], y = first.path.pts[pointIndex * 3 + 1];
      const z = first.path.pts[pointIndex * 3 + 2];
      const phaseOffset = Math.abs(
        Math.round(x / 31) * 7 + Math.round(z / 43) * 11 + (Number(first.path.cityId) || 0) * 13
      ) % 69;
      const intersection = { key, x, y, z, axisX, axisZ, phaseOffset, cityId: first.path.cityId };
      this.intersections.set(key, intersection);
      for (const item of [...majorItems, ...minorItems]) {
        const approach = {
          intersection,
          axis: majorItems.includes(item) ? 'major' : 'minor',
          dx: item.dx, dz: item.dz, end: item.end,
        };
        item.path.signalEnds[item.end] = approach;
        this.addSignalHead(approach, item.path, item.end);
      }
    }

    // Connect endpoints through lane-shifted cubic turns. Signal metadata is
    // attached to the connector so one vehicle at a time occupies the box.
    for (const bucket of endpoints.values()) if (bucket.length > 1) {
      for (const item of bucket) {
        if (item.path.oneWay && item.end === 0) continue;
        for (const other of bucket) {
          if (other.path === item.path) continue;
          if (other.path.oneWay && other.end === 1) continue;
          const approach = item.path.signalEnds[item.end];
          const turnKind = classifyRoadTurn(item.path, item.end, other.path, other.end);
          const laneFraction = cityLaneFraction(item.path, turnKind);
          const laneFractionOut = cityLaneFraction(other.path, 'straight');
          const turnPath = buildRoadTurnConnector(
            item.path, item.end, other.path, other.end, laneFraction, 12, laneFractionOut
          );
          if (turnPath) {
            turnPath.junctionKey = approach?.intersection.key || null;
            turnPath.cityId = item.path.cityId ?? other.path.cityId;
            turnPath.turnKind = turnKind;
          }
          item.path.links[item.end].push({
            ...other,
            signal: approach || null,
            junctionKey: approach?.intersection.key || null,
            turnKind,
            laneFraction,
            turnPath,
          });
        }
      }
    }
    for (const mesh of this.signalMeshes) {
      mesh.count = this.signalHeads.length;
      mesh.instanceMatrix.needsUpdate = true;
    }
    this.signalGroundLights.count = this.signalHeads.length;
    this.signalGroundLights.instanceMatrix.needsUpdate = true;
    this.signalGroundLights.instanceColor && (this.signalGroundLights.instanceColor.needsUpdate = true);
    this.updateSignalVisuals();
    this.rebuildRoadInfrastructure();
    this.nearT = 99;
    this.nearAt = null;
  }
  addSignalHead(approach, path, end) {
    const index = this.signalHeads.length;
    if (index >= this.signalCapacity) return;
    const count = path.pts.length / 3;
    const endpointIndex = end ? count - 1 : 0;
    const insideIndex = end ? count - 2 : 1;
    const x = path.pts[endpointIndex * 3], y = path.pts[endpointIndex * 3 + 1];
    const z = path.pts[endpointIndex * 3 + 2];
    const dx = approach.dx, dz = approach.dz;
    const rightX = -dz, rightZ = dx;
    const px = x - dx * 8 + rightX * 5.6;
    const pz = z - dz * 8 + rightZ * 5.6;
    const yaw = Math.atan2(-dx, -dz);
    const dummy = this.signalDummy;
    const set = (mesh, position, scale, rotation = yaw) => {
      dummy.position.set(position.x, position.y, position.z);
      dummy.rotation.set(0, rotation, 0);
      dummy.scale.set(scale.x, scale.y, scale.z);
      dummy.updateMatrix();
      mesh.setMatrixAt(index, dummy.matrix);
    };
    const base = { x: px, y, z: pz };
    set(this.signalPoleMesh, { x: px, y: y + 2.9, z: pz }, { x: 1, y: 1, z: 1 }, 0);
    set(this.signalHousingMesh, { x: px, y: y + 5.05, z: pz }, { x: 1, y: 1, z: 1 });
    const faceX = Math.sin(yaw), faceZ = Math.cos(yaw);
    const lens = (vertical, lateral = 0) => ({
      x: px + faceX * 0.36 + rightX * lateral,
      y: y + vertical,
      z: pz + faceZ * 0.36 + rightZ * lateral,
    });
    set(this.signalRedMesh, lens(5.72), { x: 1, y: 1, z: 1 });
    set(this.signalYellowMesh, lens(5.05), { x: 1, y: 1, z: 1 });
    set(this.signalGreenMesh, lens(4.38), { x: 1, y: 1, z: 1 });
    set(this.pedStopMesh, lens(3.6, -0.62), { x: 0.9, y: 0.9, z: 0.9 });
    set(this.pedWalkMesh, lens(3.6, 0.62), { x: 0.9, y: 0.9, z: 0.9 });
    const stopOffset = citySignalStopOffset({ length: path.w >= 14 ? 5.5 : 4.5 });
    this.signalDummy.position.set(x - dx * stopOffset, y + 0.06, z - dz * stopOffset);
    this.signalDummy.rotation.set(0, Math.atan2(-dx, -dz), 0);
    this.signalDummy.scale.set(5.4, 13, 1);
    this.signalDummy.updateMatrix();
    this.signalGroundLights.setMatrixAt(index, this.signalDummy.matrix);
    this.signalHeads.push({ index, approach, path, end });
  }
  pathSample(path, distance) {
    const points = path.pts, cumulative = path.cum;
    let index = 0;
    while (index < cumulative.length - 2 && cumulative[index + 1] < distance) index++;
    const segment = cumulative[index + 1] - cumulative[index] || 1;
    const t = Math.max(0, Math.min(1, (distance - cumulative[index]) / segment));
    const x0 = points[index * 3], y0 = points[index * 3 + 1], z0 = points[index * 3 + 2];
    const x1 = points[index * 3 + 3], y1 = points[index * 3 + 4], z1 = points[index * 3 + 5];
    const dx = (x1 - x0) / segment, dz = (z1 - z0) / segment;
    return {
      x: x0 + (x1 - x0) * t, y: y0 + (y1 - y0) * t, z: z0 + (z1 - z0) * t,
      dx, dz,
    };
  }
  rebuildRoadInfrastructure() {
    this.busStopCount = 0;
    this.directionSignCount = 0;
    for (const mesh of this.busStopMeshes) mesh.count = 0;
    for (const mesh of this.directionSignMeshes) mesh.count = 0;
    const dummy = this.signalDummy;
    for (const path of this.paths) {
      if (path.busStopS == null || this.busStopCount >= this.busStopCapacity) continue;
      const center = this.pathSample(path, path.busStopS);
      const tangentLength = Math.hypot(center.dx, center.dz) || 1;
      const dx = center.dx / tangentLength, dz = center.dz / tangentLength;
      const rightX = -dz, rightZ = dx;
      const yaw = Math.atan2(-dz, dx);
      for (const side of [-1, 1]) {
        const index = this.busStopCount++;
        const offset = path.w * 0.5 + 5.4;
        const x = center.x + rightX * side * offset;
        const z = center.z + rightZ * side * offset;
        const place = (mesh, y, scale, rotation = yaw, localX = 0, localZ = 0) => {
          dummy.position.set(x + Math.cos(rotation) * localX, center.y + y, z - Math.sin(rotation) * localX + localZ);
          dummy.rotation.set(0, rotation, 0);
          dummy.scale.set(scale.x, scale.y, scale.z);
          dummy.updateMatrix();
          mesh.setMatrixAt(index, dummy.matrix);
        };
        place(this.busStopRoofMesh, 3.0, { x: 1, y: 1, z: 1 });
        place(this.busStopBenchMesh, 0.62, { x: 1, y: 1, z: 1 }, yaw, 0, side * 0.3);
        place(this.busStopSignMesh, 2.2, { x: 1, y: 1, z: 1 }, yaw, 3.8, 0);
        for (let post = 0; post < 2; post++) {
          const postIndex = index * 4 + post * 2;
          for (let pair = 0; pair < 2; pair++) {
            const along = pair ? 1 : -1;
            dummy.position.set(x + Math.cos(yaw) * along * 3.7, center.y + 1.35, z - Math.sin(yaw) * along * 3.7);
            dummy.rotation.set(0, yaw, 0);
            dummy.scale.set(1, 1, 1);
            dummy.updateMatrix();
            this.busStopPostMesh.setMatrixAt(postIndex + pair, dummy.matrix);
          }
        }
      }
    }
    this.busStopRoofMesh.count = this.busStopCount;
    this.busStopBenchMesh.count = this.busStopCount;
    this.busStopSignMesh.count = this.busStopCount;
    this.busStopPostMesh.count = this.busStopCount * 4;
    for (const path of this.paths) {
      if (!path.hw || path.highwayRamp || path.w < 20 || path.len < 180
        || this.directionSignCount >= this.directionSignCapacity) continue;
      const seed = Math.abs(Math.round(path.cx / 37) * 13 + Math.round(path.cz / 53) * 29);
      if (seed % 3 !== 0) continue;
      const center = this.pathSample(path, path.len * 0.5);
      const tangentLength = Math.hypot(center.dx, center.dz) || 1;
      const dx = center.dx / tangentLength, dz = center.dz / tangentLength;
      const rightX = -dz, rightZ = dx;
      const yaw = Math.atan2(-dz, dx);
      const x = center.x + rightX * (path.w * 0.5 + 7.5);
      const z = center.z + rightZ * (path.w * 0.5 + 7.5);
      const index = this.directionSignCount++;
      dummy.position.set(x, center.y + 6.2, z);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      this.directionSignBoardMesh.setMatrixAt(index, dummy.matrix);
      for (let post = 0; post < 2; post++) {
        dummy.position.set(x + Math.cos(yaw) * (post ? 5.8 : -5.8), center.y + 2.7, z - Math.sin(yaw) * (post ? 5.8 : -5.8));
        dummy.rotation.set(0, yaw, 0);
        dummy.updateMatrix();
        this.directionSignPostMesh.setMatrixAt(index * 2 + post, dummy.matrix);
      }
    }
    this.directionSignBoardMesh.count = this.directionSignCount;
    this.directionSignPostMesh.count = this.directionSignCount * 2;
    for (const mesh of [...this.busStopMeshes, ...this.directionSignMeshes]) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.userData.earthAnchor = this.renderAnchor;
    }
    // A small multi-level garage and surface lot give each streamed city tile a
    // recognizable parking destination without adding thousands of individual cars.
    const cityIds = [...new Set(this.paths.map((path) => path.cityId).filter((id) => id != null))];
    for (const group of this.roadPropGroups.values()) {
      group.traverse((object) => {
        object.geometry?.dispose?.();
        if (object.material) for (const material of Array.isArray(object.material) ? object.material : [object.material]) material?.dispose?.();
      });
      group.removeFromParent();
    }
    this.roadPropGroups.clear();
    for (const cityId of cityIds) {
      const candidates = this.paths.filter((path) => path.cityId === cityId && !path.hw
        && !path.highwayRamp && path.w >= 14 && path.len > 85);
      let site = null;
      for (const path of candidates) {
        const sample = this.pathSample(path, path.len * 0.5);
        const n = Math.hypot(sample.dx, sample.dz) || 1;
        const nx = -sample.dz / n, nz = sample.dx / n;
        for (const side of [1, -1]) {
          const x = sample.x + nx * side * (path.w * 0.5 + 44);
          const z = sample.z + nz * side * (path.w * 0.5 + 44);
          const grid = this.obstaclesByCity?.get(cityId);
          const cellX = Math.floor(x / 160), cellZ = Math.floor(z / 160);
          let blocked = false;
          for (let gx = cellX - 1; gx <= cellX + 1 && !blocked; gx++) {
            for (let gz = cellZ - 1; gz <= cellZ + 1 && !blocked; gz++) {
              const boxes = grid?.get(gx + ':' + gz) || [];
              if (boxes.some((box) => Math.abs(box.x - x) < box.w / 2 + 25
                && Math.abs(box.z - z) < box.d / 2 + 23)) blocked = true;
            }
          }
          if (!blocked) { site = { x, z, y: sample.y, yaw: Math.atan2(-sample.dz, sample.dx) }; break; }
        }
        if (site) break;
      }
      if (!site) continue;
      const facility = new THREE.Group();
      facility.name = 'city-multilevel-parking-garage';
      facility.position.set(site.x, site.y, site.z);
      facility.rotation.y = site.yaw;
      facility.userData.earthAnchor = this.renderAnchor;
      const concrete = new THREE.MeshStandardMaterial({ color: 0x858b89, roughness: 0.9 });
      const dark = new THREE.MeshStandardMaterial({ color: 0x30393a, roughness: 0.95 });
      const line = new THREE.MeshBasicMaterial({ color: 0xe9e6d5 });
      const deck = new THREE.BoxGeometry(38, 0.55, 27);
      for (let floor = 0; floor < 4; floor++) {
        const slab = new THREE.Mesh(deck, concrete);
        slab.position.y = 0.28 + floor * 3.25;
        slab.receiveShadow = true;
        facility.add(slab);
      }
      const pillarGeo = new THREE.BoxGeometry(0.7, 3.05, 0.7);
      for (const x of [-17, 0, 17]) for (const z of [-11.5, 0, 11.5]) {
        for (let floor = 0; floor < 3; floor++) {
          const pillar = new THREE.Mesh(pillarGeo, concrete);
          pillar.position.set(x, 1.85 + floor * 3.25, z);
          facility.add(pillar);
        }
      }
      const railGeo = new THREE.BoxGeometry(38, 0.28, 0.28);
      for (let floor = 1; floor < 4; floor++) {
        for (const z of [-13.2, 13.2]) {
          const rail = new THREE.Mesh(railGeo, dark);
          rail.position.set(0, 1.1 + floor * 3.25, z);
          facility.add(rail);
        }
      }
      const lotGeo = new THREE.PlaneGeometry(28, 34);
      lotGeo.rotateX(-Math.PI / 2);
      const lot = new THREE.Mesh(lotGeo, dark);
      lot.position.set(35, 0.12, 0);
      lot.receiveShadow = true;
      facility.add(lot);
      const stallGeo = new THREE.BoxGeometry(0.12, 0.035, 5.4);
      for (let i = 0; i < 5; i++) {
        for (const side of [-1, 1]) {
          const stripe = new THREE.Mesh(stallGeo, line);
          stripe.position.set(25 + i * 4.6, 0.16, side * 13.3);
          facility.add(stripe);
        }
      }
      this.group.add(facility);
      this.roadPropGroups.set(cityId, facility);
    }
  }
  updateSignalVisuals() {
    const setColor = (mesh, index, rgb) => {
      if (!mesh.instanceColor) mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.signalCapacity * 3), 3);
      mesh.setColorAt(index, this.poolColor.setRGB(rgb[0], rgb[1], rgb[2]));
    };
    for (const head of this.signalHeads) {
      const phase = citySignalPhase(this.clock, head.approach.intersection.phaseOffset);
      const green = phase.greenAxis === head.approach.axis;
      const yellow = phase.yellowAxis === head.approach.axis;
      const walk = phase.walkAxis === head.approach.axis;
      const i = head.index;
      setColor(this.signalRedMesh, i, green ? [0.10, 0.025, 0.018] : [1.0, 0.035, 0.018]);
      setColor(this.signalYellowMesh, i, yellow ? [1.0, 0.48, 0.025] : [0.12, 0.055, 0.018]);
      setColor(this.signalGreenMesh, i, green ? [0.025, 1.0, 0.12] : [0.02, 0.12, 0.035]);
      setColor(this.pedStopMesh, i, walk ? [0.10, 0.04, 0.025] : [1.0, 0.025, 0.018]);
      setColor(this.pedWalkMesh, i, walk ? [0.05, 1.0, 0.22] : [0.02, 0.11, 0.035]);
      const spill = green ? [0.02, 0.24, 0.06]
        : yellow ? [0.28, 0.12, 0.015] : [0.24, 0.025, 0.012];
      this.signalGroundLights.setColorAt(i, this.poolColor.setRGB(
        spill[0] * (this.currentNight || 0), spill[1] * (this.currentNight || 0),
        spill[2] * (this.currentNight || 0)
      ));
    }
    for (const mesh of [this.signalRedMesh, this.signalYellowMesh, this.signalGreenMesh, this.pedStopMesh, this.pedWalkMesh, this.signalGroundLights]) {
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }
  removePathsForCity(cityId) {
    this.paths = this.paths.filter((path) => path.cityId !== cityId);
    this.cars = this.cars.filter((car) => car.p?.cityId !== cityId);
    this.addPaths([]);
    this.near = [];
    this.nearSet.clear();
    this.nearCum = new Float64Array(0);
    this.nearLen = 0;
    this.nearT = 99;
    this.nearAt = null;
    this.clearMeshes();
  }
  clearMeshes() {
    for (const mesh of this.meshes.values()) mesh.count = 0;
    this.lights.geometry.setDrawRange(0, 0);
    this.emergencyLights.geometry.setDrawRange(0, 0);
    this.groundLights.count = 0;
    this.emergencyGroundLights.count = 0;
  }
  spawn(car) {
    const cum = this.nearCum;
    if (!car || !this.near.length || !cum?.length || !(this.nearLen > 1)) return false;
    for (let attempt = 0; attempt < 32; attempt++) {
      const pick = this.R() * this.nearLen;
      let lo = 0, hi = cum.length - 1;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] < pick) lo = mid + 1; else hi = mid; }
      const path = this.near[lo];
      if (!path || !Number.isFinite(path.len) || path.len <= 1) return false;
      const type = chooseCityVehicle(path, this.R);
      if (type.bus && type.id !== 'schoolBus' && !path.hw && path.w < 14) continue;
      const focusS = this.spawnFocusS?.get(path);
      const spread = Math.min(path.len, 2200);
      const position = Number.isFinite(focusS)
        ? clamp(focusS + (this.R() - 0.5) * spread, 0, path.len)
        : this.R() * path.len;
      const direction = path.oneWay ? 1 : (this.R() < 0.5 ? 1 : -1);
      const clearance = type.length * 0.5 + 8;
      const occupied = this.cars.some((other) => other !== car && other.p === path
        && other.dir === direction && Math.abs(other.s - position) < clearance + other.type.length * 0.5);
      if (occupied) continue;
      car.p = path; car.type = type; car.s = position; car.dir = direction; car.i = 0;
      car.v = path.speed * type.speed * (0.9 + this.R() * 0.2);
      car.targetV = car.v;
      car.pendingLink = null;
      car.turnKind = 'straight';
      car.laneOffset = path.w * cityLaneFraction(path, 'straight');
      car.busStopPath = null;
      car.busStopUntil = 0;
      car.busStopServedPath = null;
      car.color = new THREE.Color(type.palette[Math.floor(this.R() * type.palette.length)]);
      return true;
    }
    return false;
  }
  update(cam, dt, night) {
    this.updateAcc = (this.updateAcc || 0) + dt;
    if (this.updateAcc < 0.05) return;
    dt = this.updateAcc;
    this.updateAcc = 0;
    this.clock += dt;
    this.renderAnchor.x = cam.x; this.renderAnchor.y = 0; this.renderAnchor.z = cam.z;
    for (const mesh of this.meshes.values()) mesh.userData.earthAnchor = this.renderAnchor;
    this.lights.userData.earthAnchor = this.renderAnchor;
    for (const mesh of this.signalMeshes) mesh.userData.earthAnchor = this.renderAnchor;
    this.emergencyLights.userData.earthAnchor = this.renderAnchor;
    this.groundLights.userData.earthAnchor = this.renderAnchor;
    this.emergencyGroundLights.userData.earthAnchor = this.renderAnchor;

    this.signalMeshes.forEach((mesh) => {
      mesh.userData.earthAnchor = this.renderAnchor;
      mesh.instanceMatrix.needsUpdate = true;
    });
    this.signalGroundLights.userData.earthAnchor = this.renderAnchor;
    this.currentNight = night;
    for (const mesh of [...this.busStopMeshes, ...this.directionSignMeshes]) {
      mesh.userData.earthAnchor = this.renderAnchor;
    }
    for (const group of this.roadPropGroups.values()) group.userData.earthAnchor = this.renderAnchor;
    if ((this.signalVisualAcc = (this.signalVisualAcc || 0) + dt) >= 0.2) {
      this.signalVisualAcc = 0;
      this.updateSignalVisuals();
    }
    const far = cam.y > 4500 || this.limit <= 0;
    for (const mesh of this.meshes.values()) mesh.visible = !far;
    for (const mesh of this.signalMeshes) mesh.visible = !far;
    this.signalGroundLights.visible = !far && night > 0.15;
    for (const mesh of [...this.busStopMeshes, ...this.directionSignMeshes]) mesh.visible = !far;
    for (const group of this.roadPropGroups.values()) group.visible = !far;
    this.lights.visible = !far && night > 0.15;
    this.emergencyLights.visible = !far;
    this.groundLights.visible = !far && night > 0.15;
    this.emergencyGroundLights.visible = !far;
    if (far) return;

    this.nearT += dt;
    if (!this.nearAt || this.nearT > 3 || Math.hypot(cam.x - this.nearAt.x, cam.z - this.nearAt.z) > 1200) {
      this.refreshNear(cam);
      if (!this.near.length || !(this.nearLen > 1) || !this.nearCum.length) {
        this.cars.length = 0;
        this.clearMeshes();
        return;
      }
      for (const car of this.cars) {
        if (!car.p?.isConnector && !this.nearSet.has(car.p) && !this.spawn(car)) {
          this.cars.length = 0;
          this.clearMeshes();
          return;
        }
      }
    }
    if (!this.near.length || !(this.nearLen > 1) || !this.nearCum.length) {
      this.cars.length = 0;
      this.clearMeshes();
      return;
    }

    // Populate roads at a higher but capped density. Vehicle type weights are
    // biased toward buses in town and articulated freight on highways.
    const trafficFactor = cityTrafficTimeFactor(night);
    const wanted = cityTrafficDemand(this.nearLen, this.limit, 28 / trafficFactor);
    while (this.cars.length < wanted) {
      const car = {};
      if (!this.spawn(car)) break;
      this.cars.push(car);
    }
    if (this.cars.length > wanted) this.cars.length = wanted;

    // Follow the vehicle ahead on the same lane to keep traffic flowing without
    // clipping through buses and trucks when the road density is high.
    const lanes = new Map();
    for (const car of this.cars) {
      let paths = lanes.get(car.p);
      if (!paths) { paths = [[], []]; lanes.set(car.p, paths); }
      paths[car.dir > 0 ? 0 : 1].push(car);
    }
    for (const pair of lanes.values()) {
      for (const lane of pair) {
        lane.sort((a, b) => a.s - b.s);
        for (let i = 0; i < lane.length; i++) {
          const car = lane[i];
          const leader = car.dir > 0 ? lane[i + 1] : lane[i - 1];
          const gap = leader ? Math.abs(leader.s - car.s) - (leader.type.length + car.type.length) * 0.5 : Infinity;
          car.targetV = cityTrafficSpeed(car.type, car.p.speed, gap);
        }
      }
    }

    const occupiedJunctions = new Set(
      this.cars.filter((car) => car.p?.isConnector && car.p.junctionKey)
        .map((car) => car.p.junctionKey)
    );
    const emergencyApproaches = new Set();
    for (const car of this.cars) {
      if (!car.type?.emergency || car.p?.isConnector) continue;
      const end = car.dir > 0 ? 1 : 0;
      const approach = car.p?.signalEnds?.[end];
      if (!approach) continue;
      const distance = end ? car.p.len - car.s : car.s;
      if (distance < 85) emergencyApproaches.add(approach.intersection.key);
    }

    const headTail = this.lp, emergency = this.ep;
    const lightOn = night > 0.15;
    const grouped = new Map(CITY_TRAFFIC_FLEET.map((type) => [type.id, []]));
    const poolDummy = this.poolDummy, poolColor = this.poolColor;
    let emergencyCount = 0, trafficIndex = 0, groundPoolCount = 0, emergencyPoolCount = 0;
    for (const car of this.cars) {
      const previousState = {
        p: car.p, s: car.s, dir: car.dir, i: car.i, turnNext: car.turnNext, pendingLink: car.pendingLink,
        busStopPath: car.busStopPath, busStopUntil: car.busStopUntil, busStopServedPath: car.busStopServedPath,
        laneOffset: car.laneOffset, turnKind: car.turnKind,
      };
      let path = car.p;
      const approachEnd = car.dir > 0 ? 1 : 0;
      const approach = path.signalEnds?.[approachEnd];
      let stopForSignal = false;
      let stopOffset = 0;
      if (approach) {
        const distance = approachEnd ? path.len - car.s : car.s;
        const phase = citySignalPhase(this.clock, approach.intersection.phaseOffset);
        const emergencyYield = emergencyApproaches.has(approach.intersection.key) && !car.type?.emergency;
        const junctionBusy = occupiedJunctions.has(approach.intersection.key);
        stopForSignal = !citySignalAllows(approach, phase, car.type) || emergencyYield || junctionBusy;
        if (stopForSignal) {
          stopOffset = citySignalStopOffset(car.type);
          if (distance <= stopOffset + 0.3) {
            car.s = approachEnd ? Math.max(0, path.len - stopOffset) : Math.min(path.len, stopOffset);
            car.v = 0;
            car.targetV = 0;
          } else {
            const freeDistance = Math.max(0, distance - stopOffset);
            car.targetV = Math.min(car.targetV, Math.sqrt(2 * 4.8 * freeDistance));
          }
        }
      }
      // Select the next movement before reaching the stop line. This avoids a
      // last-frame random turn and gives the queued vehicle a stable approach.
      const distanceToEnd = car.dir > 0 ? path.len - car.s : car.s;
      if (!car.pendingLink && distanceToEnd < 70) {
        const end = car.dir > 0 ? 1 : 0;
        const links = path.links?.[end] || [];
        if (links.length) {
          car.pendingLink = chooseRoadLink(path, end, links, car.lastPath, this.R);
          car.turnKind = car.pendingLink?.turnKind || 'straight';
        }
      }
      // Scheduled buses brake and dwell at marked curbside stops on arterial roads.
      if (car.type?.bus && car.type.id !== 'schoolBus' && path.busStopS != null) {
        const busDistance = car.dir > 0 ? path.busStopS - car.s : car.s - path.busStopS;
        if (car.busStopServedPath !== path && car.busStopPath !== path
          && busDistance > -2 && busDistance < 48) {
          car.targetV = Math.min(car.targetV, cityBusStopApproachSpeed(busDistance, car.v));
          if (busDistance <= 1.1) {
            car.s = path.busStopS;
            car.v = 0;
            car.targetV = 0;
            car.busStopPath = path;
            car.busStopUntil = this.clock + 4.2;
          }
        }
        if (car.busStopPath === path && this.clock < (car.busStopUntil || 0)) {
          car.s = path.busStopS;
          car.v = 0;
          car.targetV = 0;
        } else if (car.busStopPath === path) {
          car.busStopServedPath = path;
          car.busStopPath = null;
          car.busStopUntil = 0;
        }
      }
      car.v += clamp(car.targetV - car.v, -5 * dt, 2.2 * dt);
      car.s += car.dir * car.v * dt;
      if (path.isConnector && car.turnNext && car.s >= path.len) {
        // Finish the cubic junction arc, then merge onto the next road's lane.
        const overrun = Math.max(0, car.s - path.len);
        const turn = car.turnNext;
        car.p = turn.path;
        car.dir = turn.end === 0 ? 1 : -1;
        car.s = turn.end === 0
          ? Math.min(car.p.len - 0.02, 0.02 + overrun)
          : Math.max(0.02, car.p.len - 0.02 - overrun);
        car.i = turn.end === 0 ? 0 : car.p.cum.length - 2;
        car.turnNext = null;
      } else if (path.highwayRamp && path.rampRole === 'entry'
        && car.s >= path.len && isHighwayMergeBlocked(path, this.cars, car)) {
        // Hold at the merge nose until traffic clears the receiving carriageway.
        car.s = Math.max(0.02, path.len - 0.02);
        car.v = 0;
        car.targetV = 0;
      } else if (car.s >= path.len || car.s <= 0) {
        const end = car.s >= path.len ? 1 : 0;
        const overrun = end ? Math.max(0, car.s - path.len) : Math.max(0, -car.s);
        const links = path.links?.[end] || [];
        const next = car.pendingLink || chooseRoadLink(path, end, links, car.lastPath, this.R);
        car.pendingLink = null;
        if (next) {
          car.lastPath = path;
          if (next.turnPath && next.turnPath.len > 0.5) {
            // Enter a precomputed cubic connector. Its points are already lane
            // offset, so w=0 prevents a second offset while it is being traversed.
            car.p = next.turnPath;
            car.dir = 1;
            car.s = Math.min(car.p.len - 0.02, overrun);
            car.i = 0;
            car.turnNext = { path: next.path, end: next.end };
            if (next.junctionKey) occupiedJunctions.add(next.junctionKey);
            car.targetV = car.p.speed * car.type.speed;
            car.v = Math.min(car.v, car.targetV);
          } else {
            car.p = next.path;
            car.dir = next.end === 0 ? 1 : -1;
            car.s = next.end === 0 ? 0.02 : car.p.len - 0.02;
            car.i = next.end === 0 ? 0 : car.p.cum.length - 2;
            car.turnNext = null;
          }
          car.busStopPath = null;
          car.busStopUntil = 0;
          car.busStopServedPath = null;
        } else {
          car.s = end ? path.len - 0.01 : 0.01;
          if (path.oneWay) {
            car.v = 0;
            car.targetV = 0;
            if (!Number.isFinite(car.deadEndSince)) car.deadEndSince = this.clock;
            if (this.clock - car.deadEndSince > 3.5) car.removeFromTraffic = true;
          } else {
            car.dir *= -1;
          }
          car.lastPath = null;
        }
      }
      path = car.p;
      const points = path.pts, cumulative = path.cum, n = cumulative.length;

      let i = Math.min(car.i, n - 2);
      while (i < n - 2 && cumulative[i + 1] < car.s) i++;
      while (i > 0 && cumulative[i] > car.s) i--;
      car.i = i;
      const segment = cumulative[i + 1] - cumulative[i] || 1;
      const t = (car.s - cumulative[i]) / segment;
      const x0 = points[i * 3], y0 = points[i * 3 + 1], z0 = points[i * 3 + 2];
      const x1 = points[i * 3 + 3], y1 = points[i * 3 + 4], z1 = points[i * 3 + 5];
      const fx = (x1 - x0) / segment * car.dir;
      const fy = (y1 - y0) / segment * car.dir;
      const fz = (z1 - z0) / segment * car.dir;
      const pitch = Math.atan2(fy, Math.hypot(fx, fz));
      // Keep every vehicle in its own right-hand lane; larger vehicles stay inside
      // road edges with the same lane-centre offset as normal passenger cars.
      const laneFraction = path.isConnector ? 0
        : car.pendingLink?.laneFraction ?? cityLaneFraction(path, 'straight');
      const targetLaneOffset = path.isConnector ? 0 : path.w * laneFraction;
      if (!Number.isFinite(car.laneOffset)) car.laneOffset = targetLaneOffset;
      else car.laneOffset += clamp(targetLaneOffset - car.laneOffset, -0.95 * dt, 0.95 * dt);
      const offset = path.isConnector ? 0 : car.laneOffset;
      const x = x0 + (x1 - x0) * t - fz * offset;
      const y = y0 + (y1 - y0) * t;
      const z = z0 + (z1 - z0) * t + fx * offset;

      // Keep AI vehicles outside generated building and campus collision volumes.
      const grid = this.obstaclesByCity?.get(path.cityId);
      const cellKey = Math.floor(x / 160) + ':' + Math.floor(z / 160);
      const obstacles = grid?.get(cellKey) || [];
      const bodyReach = Math.max(car.type.length, car.type.width) * 0.48 + 0.75;
      const blockedByBuilding = obstacles.some((box) => {
        const dx = x - box.x, dz = z - box.z;
        const ca = Math.cos(box.rot || 0), sa = Math.sin(box.rot || 0);
        const lx = dx * ca + dz * sa;
        const lz = -dx * sa + dz * ca;
        return Math.abs(lx) < box.w / 2 + bodyReach
          && Math.abs(lz) < box.d / 2 + bodyReach;
      });
      if (blockedByBuilding) {
        if (!Number.isFinite(car.blockedSince)) car.blockedSince = this.clock;
        // Keep a blocked vehicle visible at its last valid position. Previously
        // this branch skipped its instance transform while retaining car.world,
        // creating an invisible collision obstacle for the player's road car.
        const hold = car.world || { x: x0 + (x1 - x0) * t, y: y0 + (y1 - y0) * t, z: z0 + (z1 - z0) * t, fx, fz, pitch };
        car.world = hold;
        grouped.get(car.type.id).push({ car, ...hold });
        trafficIndex++;
        if (this.clock - car.blockedSince > 2.2) car.removeFromTraffic = true;
        car.v = 0; car.targetV = 0;
        car.p = previousState.p; car.s = previousState.s;
        car.dir = previousState.dir; car.i = previousState.i;
        car.turnNext = previousState.turnNext;
        car.pendingLink = previousState.pendingLink;
        car.busStopPath = previousState.busStopPath;
        car.busStopUntil = previousState.busStopUntil;
        car.busStopServedPath = previousState.busStopServedPath;
        car.laneOffset = previousState.laneOffset;
        car.turnKind = previousState.turnKind;
        car.v = 0; car.targetV = 0;
        continue;
      }
      car.blockedSince = null;
      car.deadEndSince = null;
      car.world = { x, y, z, fx, fz, pitch };
      grouped.get(car.type.id).push({ car, x, y, z, fx, fz, pitch });

      if (lightOn) {
        const nose = car.type.length * 0.43;
        headTail[trafficIndex * 6] = x + fx * nose;
        headTail[trafficIndex * 6 + 1] = y + 0.76;
        headTail[trafficIndex * 6 + 2] = z + fz * nose;
        headTail[trafficIndex * 6 + 3] = x - fx * nose;
        headTail[trafficIndex * 6 + 4] = y + 0.82;
        headTail[trafficIndex * 6 + 5] = z - fz * nose;

        // Headlights throw a broad, short beam onto the road ahead; tail lamps
        // leave a smaller, dimmer red spill behind the vehicle.
        poolDummy.position.set(x + fx * (nose + 4.5), y + 0.045, z + fz * (nose + 4.5));
        poolDummy.rotation.set(0, Math.atan2(-fx, -fz), 0);
        poolDummy.scale.set(Math.max(2.8, car.type.width * 1.35), Math.max(8, car.type.length * 0.95), 1);
        poolDummy.updateMatrix();
        this.groundLights.setMatrixAt(groundPoolCount, poolDummy.matrix);
        poolColor.setRGB(0.94 * night, 0.88 * night, 0.75 * night);
        this.groundLights.setColorAt(groundPoolCount, poolColor);
        groundPoolCount++;

        poolDummy.position.set(x - fx * (nose + 1.2), y + 0.04, z - fz * (nose + 1.2));
        poolDummy.scale.set(Math.max(2.1, car.type.width * 0.95), Math.max(3.5, car.type.length * 0.32), 1);
        poolDummy.updateMatrix();
        this.groundLights.setMatrixAt(groundPoolCount, poolDummy.matrix);
        poolColor.setRGB(0.72 * night, 0.045 * night, 0.025 * night);
        this.groundLights.setColorAt(groundPoolCount, poolColor);
        groundPoolCount++;
      }
      trafficIndex++;

      if (car.type.emergency) {
        const emergencyIndex = emergencyCount * 6;
        const sideX = -fz * 0.34, sideZ = fx * 0.34;
        const barX = car.type.id === 'fireEngine' ? 1.8 : car.type.id === 'ambulance' ? 0.15 : -0.12;
        emergency[emergencyIndex] = x + fx * barX - sideX;
        emergency[emergencyIndex + 1] = y + car.type.height + 0.08;
        emergency[emergencyIndex + 2] = z + fz * barX - sideZ;
        emergency[emergencyIndex + 3] = x + fx * barX + sideX;
        emergency[emergencyIndex + 4] = y + car.type.height + 0.08;
        emergency[emergencyIndex + 5] = z + fz * barX + sideZ;

        // Roof beacons also tint the pavement immediately beside emergency vehicles.
        const pulse = 0.22 + 0.78 * (0.5 + 0.5 * Math.sin(this.clock * 10.5));
        for (const side of [-1, 1]) {
          poolDummy.position.set(x + fx * barX + sideX * side * 0.85, y + 0.035, z + fz * barX + sideZ * side * 0.85);
          poolDummy.rotation.set(0, Math.atan2(-fx, -fz), 0);
          poolDummy.scale.set(2.8, 4.8, 1);
          poolDummy.updateMatrix();
          this.emergencyGroundLights.setMatrixAt(emergencyPoolCount, poolDummy.matrix);
          const daylightFactor = 0.12 + 0.68 * night;
          if (side < 0) poolColor.setRGB(0.92 * pulse * daylightFactor, 0.035 * pulse * daylightFactor, 0.02 * pulse * daylightFactor);
          else poolColor.setRGB(0.02 * pulse * daylightFactor, 0.12 * pulse * daylightFactor, 0.95 * pulse * daylightFactor);
          this.emergencyGroundLights.setColorAt(emergencyPoolCount, poolColor);
          emergencyPoolCount++;
        }
        emergencyCount++;
      }
    }

    // A route that terminates or remains physically obstructed must not leave
    // a permanently stopped vehicle blocking a live lane. Replenish the pool
    // from valid nearby roads on the next update instead.
    // Recover dead-end / blocked traffic by relocating the same pooled vehicle
    // to another valid nearby road. Do not simply delete it: stale world poses
    // used by player-car collision checks caused invisible road obstacles.
    for (const car of this.cars) {
      if (!car.removeFromTraffic) continue;
      car.removeFromTraffic = false;
      car.blockedSince = null;
      car.deadEndSince = null;
      if (!this.spawn(car)) { car.v = 0; car.targetV = 0; }
      else car.world = null;
    }

    for (const spec of CITY_TRAFFIC_FLEET) {
      const vehicles = grouped.get(spec.id), mesh = this.meshes.get(spec.id);
      mesh.count = vehicles.length;
      for (let i = 0; i < vehicles.length; i++) {
        const item = vehicles[i];
        poolDummy.position.set(item.x, item.y, item.z);
        poolDummy.rotation.order = 'YXZ';
        // The car meshes are authored nose-along-+X. Convert the road
        // tangent to that local-forward convention before applying pitch.
        poolDummy.rotation.set(0, Math.atan2(-item.fz, item.fx), item.pitch);
        poolDummy.scale.set(1, 1, 1);
        poolDummy.updateMatrix();
        mesh.setMatrixAt(i, poolDummy.matrix);
        mesh.setColorAt(i, item.car.color);
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }

    this.groundLights.count = lightOn ? groundPoolCount : 0;
    if (groundPoolCount > 0) {
      this.groundLights.instanceMatrix.needsUpdate = true;
      if (this.groundLights.instanceColor) this.groundLights.instanceColor.needsUpdate = true;
    }
    this.emergencyGroundLights.count = emergencyPoolCount;
    if (emergencyPoolCount > 0) {
      this.emergencyGroundLights.instanceMatrix.needsUpdate = true;
      if (this.emergencyGroundLights.instanceColor) this.emergencyGroundLights.instanceColor.needsUpdate = true;
    }

    this.lights.geometry.attributes.position.needsUpdate = true;
    this.lights.geometry.setDrawRange(0, lightOn ? this.cars.length * 2 : 0);
    if (lightOn) this.lights.material.uniforms.uOpacity.value = night;
    this.emergencyLights.geometry.attributes.position.needsUpdate = true;
    this.emergencyLights.geometry.setDrawRange(0, emergencyCount * 2);
    this.emergencyLights.material.uniforms.uOpacity.value =
      0.38 + 0.55 * (0.5 + 0.5 * Math.sin(this.clock * 10.5));
  }
}
