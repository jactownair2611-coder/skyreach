// Physically based sky, sun & moon, stars, day/night lighting, PMREM environment and fog.
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { DEG, clamp, smoothstep, lerp } from '../core/math.js';

const LAT = 27.5 * DEG;

export function sunPosition(hours, dayOfYear = 172) {
  const decl = -23.44 * DEG * Math.cos((2 * Math.PI / 365) * (dayOfYear + 10));
  const ha = (hours - 12) * 15 * DEG;
  const alt = Math.asin(Math.sin(LAT) * Math.sin(decl) + Math.cos(LAT) * Math.cos(decl) * Math.cos(ha));
  let az = Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(LAT) - Math.tan(decl) * Math.cos(LAT)); // from south, west positive
  az = az + Math.PI; // from north, clockwise
  return { alt, az };
}
export function dirFromAltAz(alt, az, out = new THREE.Vector3()) {
  // world: x east, -z north
  return out.set(Math.sin(az) * Math.cos(alt), Math.sin(alt), -Math.cos(az) * Math.cos(alt));
}

// Approximate synodic cycle for the simulator's day-of-year clock.
export function lunarPhase(dayOfYear = 172) {
  const cycle = 29.530588;
  const age = ((Number(dayOfYear) % cycle) + cycle) % cycle;
  return age / cycle; // 0=new, .25=first quarter, .5=full, .75=last quarter
}

function paintMoonPhase(canvas, phase) {
  const ctx = canvas.getContext('2d');
  const size = canvas.width;
  const image = ctx.createImageData(size, size);
  const angle = phase * Math.PI * 2;
  const sx = Math.sin(angle), sz = -Math.cos(angle);
  const half = size * 0.5;
  for (let py = 0; py < size; py++) for (let px = 0; px < size; px++) {
    const nx = (px + 0.5 - half) / half;
    const ny = (py + 0.5 - half) / half;
    const r2 = nx * nx + ny * ny;
    if (r2 > 1) continue;
    const nz = Math.sqrt(Math.max(0, 1 - r2));
    const lit = nx * sx + nz * sz;
    const illumination = smoothstep(-0.035, 0.035, lit);
    // Subtle fixed surface variation gives the lit disc texture without
    // changing randomly when the lunar phase is refreshed.
    const crater = 0.94 + 0.035 * Math.sin(nx * 17 + ny * 9) * Math.cos(ny * 21 - nx * 5);
    const earthshine = 0.055;
    const brightness = (earthshine + illumination * 0.945) * crater;
    const edge = clamp((1 - Math.sqrt(r2)) * size * 0.7, 0, 1);
    const k = (py * size + px) * 4;
    image.data[k] = Math.round(20 + 220 * brightness);
    image.data[k + 1] = Math.round(24 + 213 * brightness);
    image.data[k + 2] = Math.round(34 + 192 * brightness);
    image.data[k + 3] = Math.round(255 * edge);
  }
  ctx.putImageData(image, 0, 0);
}

export class SkySystem {
  constructor(scene, renderer) {
    this.scene = scene;
    this.renderer = renderer;
    this.sky = new Sky();
    this.sky.userData.skipSphericalRender = true;
    this.sky.scale.setScalar(450000);
    this.sky.material.depthWrite = false;
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    scene.add(this.sky);
    const u = this.sky.material.uniforms;
    u.turbidity.value = 4; u.rayleigh.value = 1.6; u.mieCoefficient.value = 0.004; u.mieDirectionalG.value = 0.82;

    // overcast dome
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(440000, 32, 16), new THREE.MeshBasicMaterial({ color: 0x9aa3ad, side: THREE.BackSide, transparent: true, opacity: 0, depthWrite: false, fog: false }));
    this.dome.renderOrder = -9; this.dome.frustumCulled = false;
    this.dome.userData.skipSphericalRender = true;
    scene.add(this.dome);

    // stars
    const sg = new THREE.BufferGeometry();
    const N = 6000, p = new Float32Array(N * 3), c = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      const v = new THREE.Vector3().randomDirection();
      if (v.y < -0.1) v.y = -v.y;
      v.multiplyScalar(400000);
      p.set([v.x, v.y, v.z], i * 3);
      const b = 0.5 + Math.random() * 0.5, t = Math.random();
      c.set([b * (0.85 + t * 0.15), b * 0.9, b * (1 - t * 0.2 + 0.2)], i * 3);
    }
    sg.setAttribute('position', new THREE.BufferAttribute(p, 3));
    sg.setAttribute('color', new THREE.BufferAttribute(c, 3));
    this.stars = new THREE.Points(sg, new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, vertexColors: true, transparent: true, opacity: 0, depthWrite: false, fog: false }));
    this.stars.frustumCulled = false; this.stars.renderOrder = -8;
    this.stars.userData.skipSphericalRender = true;
    scene.add(this.stars);

    // Phase-aware lunar sprite. The image is repainted only when the
    // day-of-year phase changes enough to be visible, never on every frame.
    this.moonCanvas = document.createElement('canvas');
    this.moonCanvas.width = this.moonCanvas.height = 128;
    this.moonTexture = new THREE.CanvasTexture(this.moonCanvas);
    this.moonTexture.colorSpace = THREE.SRGBColorSpace;
    this.lastMoonPhase = NaN;
    paintMoonPhase(this.moonCanvas, 0);
    this.moonTexture.needsUpdate = true;
    this.moon = new THREE.Sprite(new THREE.SpriteMaterial({
      map: this.moonTexture, transparent: true, depthWrite: false, fog: false,
      color: 0xffffff,
    }));
    // 0.5-degree apparent diameter at the 380 km celestial-shell distance.
    this.moon.scale.setScalar(3600); this.moon.renderOrder = -7;
    this.moon.userData.skipSphericalRender = true;
    scene.add(this.moon);

    // lights
    this.sun = new THREE.DirectionalLight(0xffffff, 3);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(4096, 4096);
    const sc = this.sun.shadow.camera;
    sc.left = -140; sc.right = 140; sc.top = 140; sc.bottom = -140; sc.near = 10; sc.far = 3000;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.6;
    scene.add(this.sun); scene.add(this.sun.target);
    this.hemi = new THREE.HemisphereLight(0xbfd8ff, 0x4a4535, 1.0);
    scene.add(this.hemi);
    this.ambient = new THREE.AmbientLight(0x223355, 0.05);
    scene.add(this.ambient);

    scene.fog = new THREE.FogExp2(0xa9c2d8, 0.00002);
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.envScene = new THREE.Scene();
    this.envSky = new Sky();
    this.envSky.scale.setScalar(1000);
    this.envScene.add(this.envSky);
    this.envDome = new THREE.Mesh(new THREE.SphereGeometry(900, 16, 8), new THREE.MeshBasicMaterial({ color: 0x9aa3ad, side: THREE.BackSide, transparent: true, opacity: 0 }));
    this.envScene.add(this.envDome);
    this.envGround = new THREE.Mesh(new THREE.CircleGeometry(800, 16).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x3a3a30 }));
    this.envGround.position.y = -50;
    this.envScene.add(this.envGround);
    this.lastEnv = -999; this.lastEnvCover = -1;
    this.sunDir = new THREE.Vector3(0, 1, 0);
    this.dayFactor = 1;
    this.nightFactor = 0;
    this.fogColor = new THREE.Color();
    this.horizonTint = new THREE.Color(0xf3a3a4);
    this.coldTint = new THREE.Color(0x627895);
    this.state = {};
  }

  // hours: 0..24, cover: 0..1 local cloud cover, vis: visibility meters, precip 0..1
  update(hours, camPos, focus, { dayOfYear = 172, cover = 0.2, vis = 40000, precip = 0, inCloud = 0 } = {}) {
    const { alt, az } = sunPosition(hours, dayOfYear);
    dirFromAltAz(alt, az, this.sunDir);
    const phase = lunarPhase(dayOfYear);
    if (!Number.isFinite(this.lastMoonPhase) || Math.abs(phase - this.lastMoonPhase) > 0.006) {
      paintMoonPhase(this.moonCanvas, phase);
      this.moonTexture.needsUpdate = true;
      this.lastMoonPhase = phase;
    }
    const elev = alt / DEG;
    const day = smoothstep(-6, 8, elev);
    const golden = smoothstep(18, 2, elev) * smoothstep(-6, 2, elev);
    const horizonGlow = Math.exp(-Math.pow((elev + 0.7) / 7.4, 2));
    const dawn = this.sunDir.x > 0 ? 1 : 0;
    const dusk = this.sunDir.x <= 0 ? 1 : 0;
    // A cold blue-grey stage comes first while the sun is still well below
    // the horizon. Warm colour is deliberately delayed until the final part
    // of twilight, then fades from pink into amber as the sun climbs.
    const blueHour = Math.exp(-Math.pow((elev + 7.0) / 5.4, 2));
    const dawnWarm = smoothstep(-3.0, -0.3, elev) * (1 - smoothstep(1.0, 6.0, elev)) * dawn;
    const duskWarm = smoothstep(-3.0, -0.3, elev) * (1 - smoothstep(1.0, 7.5, elev)) * dusk;
    const warmFactor = clamp(Math.max(dawnWarm, duskWarm), 0, 1);
    const winter = Math.max(smoothstep(300, 350, dayOfYear), 1 - smoothstep(35, 90, dayOfYear));
    const coldFactor = blueHour * (1 - warmFactor * 0.42) * (1 - day);
    this.dayFactor = day;
    this.nightFactor = 1 - smoothstep(-12, -2, elev);
    const u = this.sky.material.uniforms;
    u.sunPosition.value.copy(this.sunDir);
    // Aerosols and Mie scattering build a visible atmospheric veil near the horizon,
    // while Rayleigh scattering intensifies the pink/orange transition at dawn and dusk.
    u.turbidity.value = lerp(3.0, 11, cover) + precip * 1.3 + horizonGlow * 0.8;
    u.rayleigh.value = lerp(1.7, 0.6, cover) + golden * 0.9 + horizonGlow * 1.1;
    u.mieCoefficient.value = 0.0035 + horizonGlow * 0.0018 + precip * 0.001;
    u.mieDirectionalG.value = 0.82 + horizonGlow * 0.07;
    // The spherical renderer uses a camera-local tangent frame with the camera at the origin.
    this.sky.position.set(0, 0, 0); this.dome.position.set(0, 0, 0); this.stars.position.set(0, 0, 0);
    this.stars.material.opacity = this.nightFactor * (1 - cover * 0.9);
    // Celestial sphere rotation follows the full local sidereal day rather than a slow drift.
    this.stars.rotation.y = hours * 15 * DEG;

    // moon roughly opposite the sun, offset
    const malt = -alt * 0.9 + 0.25, maz = az + Math.PI * 0.92;
    const md = dirFromAltAz(malt, maz, new THREE.Vector3());
    // Celestial sprites live in the camera-local sky, not on the Earth's curved surface.
    this.moon.position.copy(md).multiplyScalar(380000);
    this.moon.material.opacity = smoothstep(-0.05, 0.1, malt) * (1 - cover * 0.85) * (0.3 + 0.7 * this.nightFactor);

    // overcast dome
    const overcast = smoothstep(0.45, 1.0, cover);
    this.dome.material.opacity = overcast * 0.92 + inCloud * 0.08;
    const domeC = new THREE.Color(0x9aa3ad).multiplyScalar(lerp(0.05, 1, day) * lerp(1, 0.6, precip));
    domeC.lerp(this.coldTint, coldFactor * lerp(0.46, 0.72, winter) * (0.55 + overcast * 0.45));
    domeC.lerp(new THREE.Color(0xd18b91), dawnWarm * 0.36 * (1 - cover * 0.25));
    domeC.lerp(new THREE.Color(0xd78a68), duskWarm * 0.32 * (1 - cover * 0.25));
    this.dome.material.color.copy(domeC);

    // sun / moon light
    const sunVisible = elev > -3;
    const shade = 1 - cover * 0.78 - precip * 0.1 - inCloud * 0.3;
    if (sunVisible) {
      const warm = new THREE.Color().setHSL(
        lerp(0.025, 0.12, smoothstep(0, 26, elev)),
        lerp(0.95, 0.25, smoothstep(0, 30, elev)),
        lerp(0.54, 0.62, smoothstep(0, 18, elev))
      );
      this.sun.color.copy(warm);
      this.sun.intensity = 3.4 * smoothstep(-3, 10, elev) * Math.max(0.1, shade);
      this.sun.position.copy(focus).addScaledVector(this.sunDir, 1500);
    } else {
      this.sun.color.set(0x8fa6d8);
      this.sun.intensity = 0.25 * this.moon.material.opacity;
      this.sun.position.copy(focus).addScaledVector(md, 1500);
    }
    this.sun.target.position.copy(focus);
    this.sun.target.updateMatrixWorld();
    // hemisphere
    const skyCol = new THREE.Color().setHSL(0.58, lerp(0.15, 0.55, day * (1 - cover)), lerp(0.04, 0.65, day));
    const grd = new THREE.Color(0x4a4535).multiplyScalar(lerp(0.08, 1, day));
    this.hemi.color.copy(skyCol); this.hemi.groundColor.copy(grd);
    this.hemi.intensity = lerp(0.25, 1.15, day) * (1 + cover * 0.35);
    this.ambient.intensity = 0.15 + this.nightFactor * 0.42;

    // fog color: horizon tint
    const fc = this.fogColor;
    const dayFog = new THREE.Color(0xaec6dc).lerp(new THREE.Color(0xb4b9bf), cover);
    const dawnFog = new THREE.Color(0xe99ba8);
    const sunsetFog = new THREE.Color(0xf18b62);
    const nightFog = new THREE.Color(0x0b1220);
    fc.copy(nightFog).lerp(dayFog, day);
    // Winter blue hour remains cool and muted before the warm horizon glow.
    fc.lerp(this.coldTint, coldFactor * lerp(0.52, 0.82, winter) * (0.5 + cover * 0.5));
    fc.lerp(dawnFog, dawnWarm * 0.72 * (1 - cover * 0.18));
    fc.lerp(sunsetFog, duskWarm * 0.76 * (1 - cover * 0.18));
    fc.lerp(new THREE.Color(0x9d627d), golden * 0.18);
    if (precip > 0) fc.lerp(new THREE.Color(0x6c7278).multiplyScalar(lerp(0.1, 1, day)), precip * 0.6);
    this.scene.fog.color.copy(fc);
    const haze = 1 + horizonGlow * 0.55 + precip * 0.3 + inCloud * 1.2;
    this.scene.fog.density = (3.0 * haze) / Math.max(80, vis);
    this.renderer.toneMappingExposure = lerp(0.54, 0.66, day)
      + this.nightFactor * 0.25 + horizonGlow * 0.045 + coldFactor * winter * 0.025;

    // environment map (reflections)
    const key = Math.round(elev * 2) + Math.round(cover * 10) * 1000
      + Math.round(winter * 100) * 10000 + Math.round(warmFactor * 100) * 100000;
    // PMREM generation is a costly GPU operation. Refresh the reflection probe
    // on a time budget instead of regenerating it for every tiny solar-angle change.
    // Direct sun, sky colour, fog and all scene lights still update continuously.
    const envRefreshReady = performance.now() - (this.lastEnvRefresh ?? -12000) >= 12000;
    if (key !== this.lastEnv && envRefreshReady) {
      this.lastEnv = key;
      this.lastEnvRefresh = performance.now();
      const eu = this.envSky.material.uniforms;
      eu.sunPosition.value.copy(this.sunDir);
      eu.turbidity.value = u.turbidity.value; eu.rayleigh.value = u.rayleigh.value;
      eu.mieCoefficient.value = u.mieCoefficient.value; eu.mieDirectionalG.value = u.mieDirectionalG.value;
      this.envDome.material.opacity = overcast * 0.9;
      this.envDome.material.color.copy(domeC);
      this.envGround.material.color.copy(grd).multiplyScalar(0.6);
      const nextEnvRT = this.pmrem.fromScene(this.envScene, 0, 0.1, 2000);
      const previousEnvRT = this.envRT;
      this.envRT = nextEnvRT;
      this.scene.environment = nextEnvRT.texture;
      if (previousEnvRT) previousEnvRT.dispose();
    }
    this.scene.environmentIntensity = lerp(0.08, 1.0, day) * (1 - cover * 0.4);
    this.horizonTint.copy(dawnWarm >= duskWarm ? new THREE.Color(0xf2a1af) : new THREE.Color(0xf0a078));
    this.horizonTint.lerp(new THREE.Color(0xf4c17c), golden * 0.55);
    this.state = { elev, day, night: this.nightFactor, golden, horizonGlow, dawn, dusk,
      blueHour, coldFactor, warmFactor, dawnWarm, duskWarm, winter };
    return this.state;
  }
}
