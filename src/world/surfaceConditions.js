// Shared wet-surface model for runway, taxiway, apron, city-road and terrain materials.
import * as THREE from 'three';
import { WORLD } from './geography.js';
import { clamp, smoothstep, lerp } from '../core/math.js';

const neutralPixels = new Uint8Array([0, 0, 0, 255]);
const neutralTexture = new THREE.DataTexture(neutralPixels, 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
neutralTexture.colorSpace = THREE.NoColorSpace;
neutralTexture.magFilter = THREE.LinearFilter;
neutralTexture.minFilter = THREE.LinearFilter;
neutralTexture.needsUpdate = true;

let activeWetnessTexture = neutralTexture;
const wetnessUniforms = new Set();

export function setSurfaceWetnessTexture(texture) {
  activeWetnessTexture = texture || neutralTexture;
  for (const uniform of wetnessUniforms) uniform.value = activeWetnessTexture;
}

// Rain adds moisture gradually; wind and daylight dry exposed surfaces slowly.
// dt is simulated seconds, so accelerated simulation time remains consistent.
export function advanceSurfaceWetness(previous, precipitation, windSpeed, dt, sunFactor = 0.55) {
  const wet = clamp(previous || 0, 0, 1);
  const rain = clamp(precipitation || 0, 0, 1);
  const wind = clamp(windSpeed || 0, 0, 30);
  const seconds = clamp(dt || 0, 0, 120);
  const gain = rain * (0.00072 + rain * 0.00155);
  const evaporation = 0.000012 + wind * 0.00000105 + clamp(sunFactor, 0, 1) * 0.000035;
  return clamp(wet + (gain - evaporation) * seconds, 0, 1);
}

export function advanceSurfaceWaterMm(previous, precipitation, windSpeed, dt, sunFactor = 0.55) {
  const depth = clamp(previous || 0, 0, 6.5);
  const rain = clamp(precipitation || 0, 0, 1);
  const wind = clamp(windSpeed || 0, 0, 30);
  const seconds = clamp(dt || 0, 0, 120);
  const inflow = rain * 0.018;
  const drainage = 0.00030 + wind * 0.000025 + clamp(sunFactor, 0, 1) * 0.00008;
  return clamp(depth + (inflow - drainage) * seconds, 0, 6.5);
}

export function surfaceWaterDepthMm(wetness, precipitation = 0, standingWaterMm = null) {
  if (Number.isFinite(standingWaterMm)) return clamp(standingWaterMm, 0, 6.5);
  const wet = clamp(wetness || 0, 0, 1);
  const rain = clamp(precipitation || 0, 0, 1);
  const pooled = smoothstep(0.70, 0.98, wet);
  return clamp(pooled * (0.7 + rain * 5.4), 0, 6.5);
}

// Approximate tire friction, including a speed-and-water-depth aquaplaning penalty.
// The model intentionally keeps ordinary rain less severe than standing water.
export function calculateSurfaceGrip(surface, wetness, waterDepthMm, speedMps, legacyWet = false) {
  const wet = clamp(Math.max(wetness || 0, legacyWet ? 0.88 : 0), 0, 1);
  const depth = clamp(waterDepthMm || 0, 0, 10);
  const speedKt = Math.max(0, speedMps || 0) * 1.943844;
  const grass = surface === 'grass' || surface === 'dirt' || surface === 'soil';
  const dryMu = grass ? 0.46 : 0.80;
  const wetMu = grass ? 0.32 : 0.53;
  let mu = lerp(dryMu, wetMu, Math.pow(wet, 0.88));
  const aquaplaning = smoothstep(55, 98, speedKt) * smoothstep(2.2, 6.2, depth);
  mu *= 1 - aquaplaning * 0.57;
  return { mu: clamp(mu, grass ? 0.22 : 0.27, dryMu), aquaplaning };
}

export function applyWetSurfaceMaterial(material, {
  darken = 0.15,
  roughness = 0.78,
  puddles = 0.18,
} = {}) {
  if (!material?.isMeshStandardMaterial || material.userData?.skyreachWetSurface) return material;
  material.userData.skyreachWetSurface = true;
  const previousCompile = material.onBeforeCompile;
  const previousKey = material.customProgramCacheKey?.bind(material);
  const bounds = {
    x0: WORLD.x0, xSpan: WORLD.x1 - WORLD.x0,
    z0: WORLD.z0, zSpan: WORLD.z1 - WORLD.z0,
  };
  const mapUniform = { value: activeWetnessTexture };
  wetnessUniforms.add(mapUniform);
  material.onBeforeCompile = function (shader, renderer) {
    if (previousCompile) previousCompile.call(this, shader, renderer);
    shader.uniforms.skyreachSurfaceWetnessMap = mapUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSkyreachWetWorld;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvSkyreachWetWorld = worldPosition.xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSkyreachWetWorld;\nuniform sampler2D skyreachSurfaceWetnessMap;')
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        vec2 skyWetUv = vec2(
          clamp((vSkyreachWetWorld.x - ${bounds.x0.toFixed(1)}) / ${bounds.xSpan.toFixed(1)}, 0.001, 0.999),
          clamp((vSkyreachWetWorld.z - ${bounds.z0.toFixed(1)}) / ${bounds.zSpan.toFixed(1)}, 0.001, 0.999)
        );
        float skyWetBase = texture2D(skyreachSurfaceWetnessMap, skyWetUv).r;
        float skyStandingWater = texture2D(skyreachSurfaceWetnessMap, skyWetUv).g;
        float skyPuddleNoise = 0.5 + 0.25 * sin(vSkyreachWetWorld.x * 0.047 + sin(vSkyreachWetWorld.z * 0.019) * 2.1)
          + 0.25 * sin(vSkyreachWetWorld.z * 0.061 + vSkyreachWetWorld.x * 0.009);
        float skyPuddle = smoothstep(0.60, 0.94, skyPuddleNoise)
          * max(smoothstep(0.30, 0.88, skyWetBase) * 0.34, smoothstep(0.08, 0.88, skyStandingWater))
          * ${puddles.toFixed(3)};
        float skyWet = clamp(max(skyWetBase, skyStandingWater * 0.92) + skyPuddle, 0.0, 1.0);
        diffuseColor.rgb *= 1.0 - skyWet * ${darken.toFixed(3)};
        roughnessFactor = mix(roughnessFactor, 0.12, clamp(skyWet * 0.66 + skyStandingWater * 0.35, 0.0, 1.0) * ${roughness.toFixed(3)});
      `)
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = max(metalnessFactor, skyWet * 0.075 + skyStandingWater * 0.12);');
  };
  material.customProgramCacheKey = () => `${previousKey ? previousKey() : ''}|skyreach-wet-surface-v1-${darken}-${roughness}-${puddles}`;
  material.needsUpdate = true;
  return material;
}
