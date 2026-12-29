// Shared wet-surface model for runway, taxiway, apron, city-road and terrain materials.
import * as THREE from 'three';
import { WORLD } from './geography.js';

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

export { advanceSurfaceWetness, advanceSurfaceWaterMm, surfaceWaterDepthMm, calculateSurfaceGrip } from './surfacePhysics.js';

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
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n#ifdef USE_INSTANCING\n  vSkyreachWetWorld = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;\n#else\n  vSkyreachWetWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;\n#endif');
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
