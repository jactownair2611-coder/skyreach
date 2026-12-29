// Physically based sky, sun & moon, stars, day/night lighting, PMREM environment and fog.
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { DEG, clamp, smoothstep, lerp } from '../core/math.js';
import { cloudSunTransmission, cloudDiffuseTransmission, lunarPhase, lunarIllumination, utcDayOfYear } from './lighting.js?v=moon-phase-atmosphere-03';

const LAT = 27.5 * DEG;


export function sunPosition(hours, dayOfYear = utcDayOfYear()) {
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
function wrapAngle(angle) { return Math.atan2(Math.sin(angle), Math.cos(angle)); }

function eclipticToEquatorial(longitude, latitude = 0) {
  const obliquity = 23.439291 * DEG;
  const ra = Math.atan2(
    Math.sin(longitude) * Math.cos(obliquity) - Math.tan(latitude) * Math.sin(obliquity),
    Math.cos(longitude)
  );
  const dec = Math.asin(clamp(
    Math.sin(latitude) * Math.cos(obliquity) +
    Math.cos(latitude) * Math.sin(obliquity) * Math.sin(longitude),
    -1, 1
  ));
  return { ra, dec };
}

// Date-driven low-order lunar orbit. The synodic phase controls elongation
// from the sun; the inclined orbit gives the moon a changing declination.
export function moonPosition(hours, dayOfYear = utcDayOfYear(), year = new Date().getUTCFullYear()) {
  const phase = lunarPhase(dayOfYear, year);
  const solarLongitude = ((dayOfYear - 80) / 365.2422) * Math.PI * 2;
  const lunarLongitude = solarLongitude + phase * Math.PI * 2;
  const absoluteDay = Date.UTC(year, 0, 1) / 86400000 + dayOfYear - 1;
  const epochDay = Date.UTC(2000, 0, 1) / 86400000;
  const ascendingNode = (125.08 - 0.0529538 * (absoluteDay - epochDay)) * DEG;
  const lunarLatitude = Math.asin(Math.sin(5.145 * DEG) * Math.sin(lunarLongitude - ascendingNode));
  const sunEq = eclipticToEquatorial(solarLongitude);
  const moonEq = eclipticToEquatorial(lunarLongitude, lunarLatitude);
  const localSidereal = sunEq.ra + (hours - 12) * 15 * DEG;
  const hourAngle = wrapAngle(localSidereal - moonEq.ra);
  const sinAlt = Math.sin(LAT) * Math.sin(moonEq.dec) +
    Math.cos(LAT) * Math.cos(moonEq.dec) * Math.cos(hourAngle);
  const alt = Math.asin(clamp(sinAlt, -1, 1));
  const az = Math.atan2(
    Math.sin(hourAngle),
    Math.cos(hourAngle) * Math.sin(LAT) - Math.tan(moonEq.dec) * Math.cos(LAT)
  ) + Math.PI;
  return { alt, az, phase, illumination: lunarIllumination(phase), waxing: phase < 0.5 };
}


export class SkySystem {
  constructor(scene, renderer) {
    this.scene = scene;
    this.renderer = renderer;
    this.sky = new Sky();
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
    scene.add(this.stars);

    // Textured moon disc; the illuminated hemisphere is redrawn only when
    // the simulated lunar phase changes appreciably (not every render frame).
    this.moonCanvas = document.createElement('canvas');
    this.moonCanvas.width = this.moonCanvas.height = 128;
    this.moonContext = this.moonCanvas.getContext('2d');
    this.moonTexture = new THREE.CanvasTexture(this.moonCanvas);
    this.moonTexture.colorSpace = THREE.SRGBColorSpace;
    this.moonTexture.anisotropy = 4;
    this.moonMaterial = new THREE.SpriteMaterial({ map: this.moonTexture, transparent: true, depthWrite: false, fog: false });
    this.moon = new THREE.Sprite(this.moonMaterial);
    this.moon.scale.setScalar(9000); this.moon.renderOrder = -7;
    this.lastMoonPhase = -1;
    this.moonCraters = Array.from({ length: 18 }, () => ({
      x: 24 + Math.random() * 80, y: 24 + Math.random() * 80,
      r: 2 + Math.random() * 7, a: 0.08 + Math.random() * 0.16
    }));
    this._paintMoonPhase(0.5);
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
    // A separate low-power moon source keeps night lighting directional and subtle.
    this.moonLight = new THREE.DirectionalLight(0xa9c5eb, 0);
    this.moonLight.castShadow = false;
    scene.add(this.moonLight); scene.add(this.moonLight.target);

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
    this.state = {};
  }


  _paintMoonPhase(phase) {
    const p = ((phase % 1) + 1) % 1;
    if (this.lastMoonPhase >= 0 && Math.abs(p - this.lastMoonPhase) < 0.0012 &&
        Math.abs(p - this.lastMoonPhase) < 1 - Math.abs(p - this.lastMoonPhase)) return;
    const ctx = this.moonContext, cx = 64, cy = 64, r = 59;
    ctx.clearRect(0, 0, 128, 128);
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
    const shade = ctx.createRadialGradient(48, 43, 4, cx, cy, r);
    shade.addColorStop(0, '#555b62'); shade.addColorStop(0.78, '#303740'); shade.addColorStop(1, '#171d27');
    ctx.fillStyle = shade; ctx.fillRect(0, 0, 128, 128);

    const waxing = p < 0.5;
    const terminator = waxing ? Math.cos(p * Math.PI * 2) : -Math.cos(p * Math.PI * 2);
    const litPath = () => {
      ctx.beginPath();
      ctx.moveTo(cx, cy - r);
      for (let i = 0; i <= 40; i++) {
        const y = cy - r + (2 * r * i) / 40;
        const ny = (y - cy) / r;
        const x = cx + r * terminator * Math.sqrt(Math.max(0, 1 - ny * ny));
        ctx.lineTo(x, y);
      }
      if (waxing) ctx.arc(cx, cy, r, Math.PI / 2, -Math.PI / 2, true);
      else ctx.arc(cx, cy, r, Math.PI / 2, Math.PI * 1.5, false);
      ctx.closePath();
    };
    litPath();
    const light = ctx.createRadialGradient(48, 42, 5, cx, cy, r);
    light.addColorStop(0, '#fffdf1'); light.addColorStop(0.72, '#e6e2d4'); light.addColorStop(1, '#aaa99e');
    ctx.fillStyle = light; ctx.fill();

    ctx.save(); litPath(); ctx.clip();
    for (const crater of this.moonCraters) {
      ctx.fillStyle = `rgba(112,112,105,${crater.a})`;
      ctx.beginPath(); ctx.arc(crater.x, crater.y, crater.r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,245,0.10)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(crater.x - 0.7, crater.y - 0.7, crater.r * 0.72, 0.15, 2.5); ctx.stroke();
    }
    ctx.restore();
    ctx.restore();
    this.moonTexture.needsUpdate = true;
    this.lastMoonPhase = p;
  }

  // hours: 0..24, cover: 0..1 local cloud cover, vis: visibility meters, precip 0..1
  update(hours, camPos, focus, { cover = 0.2, vis = 40000, precip = 0, inCloud = 0, dayOfYear = utcDayOfYear(), year = new Date().getUTCFullYear() } = {}) {
    const { alt, az } = sunPosition(hours, dayOfYear);
    dirFromAltAz(alt, az, this.sunDir);
    const elev = alt / DEG;
    const day = smoothstep(-6, 8, elev);
    const golden = smoothstep(18, 2, elev) * smoothstep(-6, 2, elev);
    const horizonGlow = Math.exp(-Math.pow((elev - 0.5) / 7.5, 2));
    const dawn = horizonGlow * (this.sunDir.x > 0 ? 1 : 0);
    const dusk = horizonGlow * (this.sunDir.x <= 0 ? 1 : 0);
    const blueHour = Math.exp(-Math.pow((elev + 4.2) / 5.5, 2));
    this.dayFactor = day;
    this.nightFactor = 1 - smoothstep(-12, -2, elev);
    const sunTransmission = cloudSunTransmission(cover, precip, inCloud);
    const cloudShadow = 1 - sunTransmission;
    const overcastDiffuse = cloudDiffuseTransmission(cover);
    const u = this.sky.material.uniforms;
    u.sunPosition.value.copy(this.sunDir);
    // Aerosols and Mie scattering build a visible atmospheric veil near the horizon,
    // while Rayleigh scattering intensifies the pink/orange transition at dawn and dusk.
    u.turbidity.value = lerp(3.0, 11, cover) + precip * 1.3 + horizonGlow * 0.8;
    u.rayleigh.value = lerp(1.7, 0.6, cover) + golden * 0.9 + horizonGlow * 1.1;
    u.mieCoefficient.value = 0.0035 + horizonGlow * 0.0018 + precip * 0.001;
    u.mieDirectionalG.value = 0.82 + horizonGlow * 0.07;
    this.sky.position.copy(camPos); this.dome.position.copy(camPos); this.stars.position.copy(camPos);
    this.stars.material.opacity = this.nightFactor * (1 - cover * 0.9);
    this.stars.rotation.y = hours * 15 * DEG * 0.2;

    // Date-based lunar orbit and illumination: the moon rises/sets at the
    // appropriate time and its visible disc and night contribution follow phase.
    const moon = moonPosition(hours, dayOfYear, year);
    const malt = moon.alt, md = dirFromAltAz(moon.alt, moon.az, new THREE.Vector3());
    this._paintMoonPhase(moon.phase);
    const moonVisibility = smoothstep(-0.05, 0.1, malt) * (1 - cover * 0.82) * (1 - precip * 0.55);
    this.moon.position.copy(camPos).addScaledVector(md, 380000);
    this.moon.material.opacity = moonVisibility * (0.12 + 0.88 * this.nightFactor) * Math.sqrt(moon.illumination);
    this.moonLight.intensity = 0.20 * moonVisibility * this.nightFactor * moon.illumination;
    this.moonLight.position.copy(focus).addScaledVector(md, 1200);
    this.moonLight.target.position.copy(focus);
    this.moonLight.target.updateMatrixWorld();

    // overcast dome
    const overcast = smoothstep(0.45, 1.0, cover);
    this.dome.material.opacity = overcast * 0.92 + inCloud * 0.08;
    const domeC = new THREE.Color(0x9aa3ad).multiplyScalar(lerp(0.05, 1, day) * lerp(1, 0.6, precip));
    this.dome.material.color.copy(domeC);

    // sun / moon light
    const sunVisible = elev > -3;
    const shade = 1 - cloudShadow;
    if (sunVisible) {
      const warm = new THREE.Color().setHSL(
        lerp(0.025, 0.12, smoothstep(0, 26, elev)),
        lerp(0.95, 0.25, smoothstep(0, 30, elev)),
        lerp(0.54, 0.62, smoothstep(0, 18, elev))
      );
      this.sun.color.copy(warm);
      this.sun.intensity = 3.6 * smoothstep(-4, 9, elev) * (0.96 + 0.04 * smoothstep(4, 48, elev)) * Math.max(0.035, shade);
      this.sun.position.copy(focus).addScaledVector(this.sunDir, 1500);
    } else {
      this.sun.color.set(0x8fa6d8);
      this.sun.intensity = 0;
      this.sun.position.copy(focus).addScaledVector(md, 1500);
    }
    this.sun.target.position.copy(focus);
    this.sun.target.updateMatrixWorld();
    // hemisphere
    const skyCol = new THREE.Color().setHSL(0.58, lerp(0.15, 0.55, day * (1 - cover)), lerp(0.04, 0.65, day));
    const grd = new THREE.Color(0x4a4535).multiplyScalar(lerp(0.08, 1, day));
    this.hemi.color.copy(skyCol); this.hemi.groundColor.copy(grd);
    this.hemi.intensity = lerp(0.10, 1.24, day) * overcastDiffuse * (1 - inCloud * 0.34);
    this.ambient.intensity = 0.05 + this.nightFactor * 0.13 + day * (0.025 + cover * 0.025) + inCloud * 0.012;

    // fog color: horizon tint
    const fc = this.fogColor;
    const dayFog = new THREE.Color(0xaec6dc).lerp(new THREE.Color(0xb4b9bf), cover);
    const dawnFog = new THREE.Color(0xe98b91);
    const sunsetFog = new THREE.Color(0xf07855);
    const twilightFog = new THREE.Color(0x4e527e);
    const nightFog = new THREE.Color(0x0b1220);
    fc.copy(nightFog).lerp(dayFog, day);
    fc.lerp(twilightFog, blueHour * (1 - day) * 0.72);
    fc.lerp(dawnFog, dawn * 0.66 * (1 - cover * 0.45));
    fc.lerp(sunsetFog, dusk * 0.74 * (1 - cover * 0.45));
    fc.lerp(new THREE.Color(0x9d627d), golden * 0.22);
    if (precip > 0) fc.lerp(new THREE.Color(0x6c7278).multiplyScalar(lerp(0.1, 1, day)), precip * 0.6);
    this.scene.fog.color.copy(fc);
    const haze = 1 + horizonGlow * 0.55 + precip * 0.3 + inCloud * 1.2;
    this.scene.fog.density = (3.0 * haze) / Math.max(80, vis);
    this.renderer.toneMappingExposure = lerp(0.57, 0.76, day) + this.nightFactor * 0.07 + horizonGlow * 0.05 - precip * 0.035 - (1 - overcastDiffuse) * 0.055 - inCloud * 0.035;

    // environment map (reflections)
    const key = Math.round(elev * 2) + Math.round(cover * 10) * 1000 + Math.round(moon.illumination * 10) * 10000;
    if (key !== this.lastEnv) {
      this.lastEnv = key;
      const eu = this.envSky.material.uniforms;
      eu.sunPosition.value.copy(this.sunDir);
      eu.turbidity.value = u.turbidity.value; eu.rayleigh.value = u.rayleigh.value;
      eu.mieCoefficient.value = u.mieCoefficient.value; eu.mieDirectionalG.value = u.mieDirectionalG.value;
      this.envDome.material.opacity = overcast * 0.9;
      this.envDome.material.color.copy(domeC);
      this.envGround.material.color.copy(grd).multiplyScalar(0.6);
      if (this.envRT) this.envRT.dispose();
      this.envRT = this.pmrem.fromScene(this.envScene, 0, 0.1, 2000);
      this.scene.environment = this.envRT.texture;
    }
    this.scene.environmentIntensity = clamp(lerp(0.045, 1.05, day) * (1 - cover * 0.68 - precip * 0.18 - inCloud * 0.18) + this.moonLight.intensity * 0.35, 0.025, 1.2);
    this.state = { elev, day, night: this.nightFactor, golden, horizonGlow, dawn, dusk, blueHour, cloudShadow, sunTransmission, cover, precip, inCloud, moon: this.moonLight.intensity, moonPhase: moon.phase, moonIllumination: moon.illumination, waxing: moon.waxing };
    return this.state;
  }
}
