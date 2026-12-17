// Ocean, lakes and rivers with an animated normal-mapped PBR water surface.
import * as THREE from 'three';
import { RIVERS, LAKES, inAirportBounds, noiseA as N, noiseB as N2 } from './geography.js?airport-gate-frame-02';

function makeNormalMap(size = 512) {
  const data = new Uint8Array(size * size * 4);
  const hgt = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const a = (x / size) * Math.PI * 2, b = (y / size) * Math.PI * 2;
    const p = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b)];
    let h = 0, amp = 1, f = 1.5;
    for (let o = 0; o < 5; o++) {
      h += amp * N.noise2(p[0] * f + p[2] * f * 0.7 + o * 3.1, p[1] * f + p[3] * f * 1.3);
      amp *= 0.5; f *= 2.1;
    }
    hgt[y * size + x] = h;
  }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const hx = hgt[y * size + ((x + 1) % size)] - hgt[y * size + ((x - 1 + size) % size)];
    const hy = hgt[((y + 1) % size) * size + x] - hgt[((y - 1 + size) % size) * size + x];
    const nx = -hx * 2.2, ny = -hy * 2.2, nz = 1;
    const l = Math.hypot(nx, ny, nz);
    const i = (y * size + x) * 4;
    data[i] = (nx / l * 0.5 + 0.5) * 255; data[i + 1] = (ny / l * 0.5 + 0.5) * 255; data[i + 2] = (nz / l * 0.5 + 0.5) * 255; data[i + 3] = 255;
  }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

export class Water {
  constructor(scene) {
    this.scene = scene;
    this.normal = makeNormalMap();
    this.normal2 = this.normal.clone();
    this.normal2.needsUpdate = true;
    const mk = (color, rep, opacity) => {
      const m = new THREE.MeshStandardMaterial({
        color, roughness: 0.06, metalness: 0.0, normalMap: this.normal, transparent: true, opacity,
        normalScale: new THREE.Vector2(0.55, 0.55), depthWrite: true,
      });
      m.userData.rep = rep;
      m.onBeforeCompile = (sh) => {
        sh.uniforms.uTime = { value: 0 };
        m.userData.shader = sh;
        // second scrolling normal layer + fresnel tint
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform float uTime;')
          .replace('#include <normal_fragment_maps>', `
            vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
            vec3 mapN2 = texture2D( normalMap, vNormalMapUv * 0.37 + vec2(uTime*0.011, -uTime*0.007) ).xyz * 2.0 - 1.0;
            vec3 mapN3 = texture2D( normalMap, vNormalMapUv * 3.1 + vec2(-uTime*0.03, uTime*0.02) ).xyz * 2.0 - 1.0;
            mapN = normalize(mapN + mapN2 + mapN3 * 0.5);
            mapN.xy *= normalScale;
            normal = normalize( tbn * mapN );
          `);
      };
      return m;
    };
    this.oceanMat = mk(0x0b3a55, 1 / 90, 0.93);
    this.lakeMat = mk(0x1d4a4a, 1 / 60, 0.9);
    this.riverMat = mk(0x2b5348, 1 / 40, 0.9);
    this.seasonColors = {
      oceanWarm: new THREE.Color(0x0b3a55), oceanCold: new THREE.Color(0x172f43),
      lakeWarm: new THREE.Color(0x1d4a4a), lakeCold: new THREE.Color(0x91aabd),
      riverWarm: new THREE.Color(0x2b5348), riverCold: new THREE.Color(0x526f81),
    };
    // ocean
    const og = new THREE.PlaneGeometry(700000, 700000, 128, 128);
    og.rotateX(-Math.PI / 2);
    const uv = og.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 700000 / 90, uv.getY(i) * 700000 / 90);
    this.ocean = new THREE.Mesh(og, this.oceanMat);
    this.ocean.position.y = 0;
    this.ocean.name = 'ocean';
    this.ocean.userData.earthGeographicGeometry = true;
    this.ocean.receiveShadow = true;
    this.ocean.renderOrder = -1;
    scene.add(this.ocean);
    // lakes
    for (const lk of LAKES) {
      const r = lk.r * 1.25;
      const g = new THREE.CircleGeometry(r, 96);
      g.rotateX(-Math.PI / 2);
      const u = g.attributes.uv;
      for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * r * 2 / 60, u.getY(i) * r * 2 / 60);
      const m = new THREE.Mesh(g, this.lakeMat);
      m.position.set(lk.x, lk.level, lk.z);
      m.receiveShadow = true;
      scene.add(m);
    }
    // rivers
    for (const rv of RIVERS) {
      const strips = [[]];
      for (let i = 0; i < rv.pts.length; i++) {
        const [x, z] = rv.pts[i];
        if (inAirportBounds(x, z, 200)) { strips.push([]); continue; }
        strips[strips.length - 1].push(i);
      }
      for (const s of strips) {
        if (s.length < 2) continue;
        const pos = [], uvs = [], idx = [];
        let along = 0;
        s.forEach((pi, k) => {
          const [x, z] = rv.pts[pi];
          const nb = rv.pts[Math.min(pi + 1, rv.pts.length - 1)], pb = rv.pts[Math.max(pi - 1, 0)];
          let tx = nb[0] - pb[0], tz = nb[1] - pb[1];
          const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
          const w = (rv.w * (0.6 + 0.4 * (pi / rv.pts.length)) + 30) * 1.25;
          const y = rv.levels[pi] + 0.15;
          if (k > 0) { const [px, pz] = rv.pts[s[k - 1]]; along += Math.hypot(x - px, z - pz); }
          pos.push(x - tz * w, y, z + tx * w, x + tz * w, y, z - tx * w);
          uvs.push(0, along / 40, w * 2 / 40, along / 40);
          if (k > 0) { const b = (k - 1) * 2; idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3); }
        });
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
        g.setIndex(idx);
        g.computeVertexNormals();
        // ensure normals up
        const nrm = g.attributes.normal;
        for (let i = 0; i < nrm.count; i++) nrm.setXYZ(i, 0, 1, 0);
        g.computeTangents?.();
        const m = new THREE.Mesh(g, this.riverMat);
        m.userData.earthGeographicGeometry = true;
        m.material.side = THREE.DoubleSide;
        m.receiveShadow = true;
        scene.add(m);
      }
    }
  }
  setSeason(winter) {
    const k = Math.max(0, Math.min(1, winter));
    this.oceanMat.color.copy(this.seasonColors.oceanWarm).lerp(this.seasonColors.oceanCold, k * 0.76);
    this.lakeMat.color.copy(this.seasonColors.lakeWarm).lerp(this.seasonColors.lakeCold, k * 0.9);
    this.riverMat.color.copy(this.seasonColors.riverWarm).lerp(this.seasonColors.riverCold, k * 0.55);
    this.lakeMat.roughness = 0.06 + k * 0.2;
    this.riverMat.roughness = 0.06 + k * 0.08;
  }
  update(t, camPos, waveK = 1) {
    for (const m of [this.oceanMat, this.lakeMat, this.riverMat]) {
      if (m.userData.shader) m.userData.shader.uniforms.uTime.value = t;
      m.normalScale.set(0.35 + 0.6 * waveK, 0.35 + 0.6 * waveK);
    }
    this.normal.offset.set(t * 0.004, t * 0.006);
    // keep ocean centered under camera for precision
    this.ocean.position.x = Math.round(camPos.x / 90) * 90;
    this.ocean.position.z = Math.round(camPos.z / 90) * 90;
  }
}
