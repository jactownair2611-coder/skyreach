// Spherical render transform for Skyreach's global equirectangular simulation map.
// Flight dynamics and airport procedures stay in their local tangent frames; every
// world-space vertex is projected onto an Earth-sized sphere immediately before drawing.
import * as THREE from 'three';
import { EARTH_RADIUS, mapEastScaleAt } from './geography.js?airport-gate-frame-02';

const HALF_PI = Math.PI * 0.5;
const EARTH_SHADER = `
  uniform vec3 uEarthOrigin;
  uniform vec3 uEarthEast;
  uniform vec3 uEarthUp;
  uniform vec3 uEarthSouth;
  uniform vec3 uEarthCameraRight;
  uniform vec3 uEarthCameraUp;
  uniform vec3 uEarthCameraBack;
  uniform vec3 uEarthLocalAnchor;
  uniform float uEarthHasAnchor;
  uniform float uEarthCompensateLocalX;
  uniform vec3 uEarthAnchorOriginLocal;
  uniform mat3 uEarthAnchorToCamera;
  uniform mat3 uEarthNormalToCamera;

  const float SKY_EARTH_RADIUS = 6371000.0;
  const float SKY_EARTH_HALF_PI = 1.57079632679;

  vec3 skyEarthEcef(vec3 p) {
    float lon = p.x / SKY_EARTH_RADIUS;
    float lat = clamp(-p.z / SKY_EARTH_RADIUS, -SKY_EARTH_HALF_PI, SKY_EARTH_HALF_PI);
    float c = cos(lat);
    float r = SKY_EARTH_RADIUS + p.y;
    return vec3(r * c * sin(lon), r * sin(lat), r * c * cos(lon));
  }

  vec3 skyEarthToLocal(vec3 p) {
    vec3 d = skyEarthEcef(p) - uEarthOrigin;
    return vec3(dot(d, uEarthEast), dot(d, uEarthUp), dot(d, uEarthSouth));
  }

  vec3 skyEarthNormalToLocal(vec3 flatNormal, vec3 at) {
    float lon = at.x / SKY_EARTH_RADIUS;
    float lat = clamp(-at.z / SKY_EARTH_RADIUS, -SKY_EARTH_HALF_PI, SKY_EARTH_HALF_PI);
    float cl = cos(lat), sl = sin(lat), co = cos(lon), so = sin(lon);
    vec3 east = vec3(co, 0.0, -so);
    vec3 up = vec3(cl * so, sl, cl * co);
    vec3 south = vec3(sl * so, -cl, sl * co);
    vec3 ecefNormal = east * flatNormal.x + up * flatNormal.y + south * flatNormal.z;
    return normalize(vec3(dot(ecefNormal, uEarthEast), dot(ecefNormal, uEarthUp), dot(ecefNormal, uEarthSouth)));
  }
`;

function xyz(v) {
  return { x: Number(v?.x) || 0, y: Number(v?.y) || 0, z: Number(v?.z) || 0 };
}

export function flatToEcef(point) {
  const p = xyz(point);
  const lon = p.x / EARTH_RADIUS;
  const lat = Math.max(-HALF_PI, Math.min(HALF_PI, -p.z / EARTH_RADIUS));
  const c = Math.cos(lat), r = EARTH_RADIUS + p.y;
  return { x: r * c * Math.sin(lon), y: r * Math.sin(lat), z: r * c * Math.cos(lon) };
}

export function flatToLocalTangent(point, anchor) {
  const origin = flatToEcef(anchor);
  const p = flatToEcef(point);
  const dx = p.x - origin.x, dy = p.y - origin.y, dz = p.z - origin.z;
  const lon = (Number(anchor?.x) || 0) / EARTH_RADIUS;
  const lat = Math.max(-HALF_PI, Math.min(HALF_PI, -(Number(anchor?.z) || 0) / EARTH_RADIUS));
  const cl = Math.cos(lat), sl = Math.sin(lat), co = Math.cos(lon), so = Math.sin(lon);
  const east = { x: co, y: 0, z: -so };
  const up = { x: cl * so, y: sl, z: cl * co };
  const south = { x: sl * so, y: -cl, z: sl * co };
  return {
    x: dx * east.x + dy * east.y + dz * east.z,
    y: dx * up.x + dy * up.y + dz * up.z,
    z: dx * south.x + dy * south.y + dz * south.z,
  };
}

function earthAnchorForObject(object) {
  let node = object;
  let anchor = null;
  let geographic = false;
  while (node) {
    const data = node.userData || {};
    if (data.skipSphericalRender) return { skip: true, anchor: null, geographic: false };
    if (data.earthGeographicGeometry) { geographic = true; break; }
    if (!anchor && data.earthAnchor) anchor = data.earthAnchor;
    node = node.parent;
  }
  return { skip: false, anchor, geographic };
}

export class SphericalWorld {
  constructor(scene) {
    this.scene = scene;
    scene.userData ||= {};
    scene.userData.sphericalWorld = this;
    this.origin = new THREE.Vector3();
    this.east = new THREE.Vector3(1, 0, 0);
    this.up = new THREE.Vector3(0, 1, 0);
    this.south = new THREE.Vector3(0, 0, 1);
    this.cameraRight = new THREE.Vector3(1, 0, 0);
    this.cameraUp = new THREE.Vector3(0, 1, 0);
    this.cameraBack = new THREE.Vector3(0, 0, 1);
    this.renderCamera = new THREE.PerspectiveCamera(60, 1, 0.05, 600000);
    this.frame = 0;
    this.lastSceneChildCount = -1;
    this.patchedMaterials = new WeakSet();
    this.materialUniforms = new WeakMap();
    this.patchedObjects = new WeakSet();
    this.anchorFrameCache = new WeakMap();
    this.anchorEastScaleCache = new WeakMap();
    this.objectFrameCache = new WeakMap();
    this.renderFrameNo = 0;
    this.lastAnchor = { x: 0, y: 0, z: 0 };

    this.earthGroup = new THREE.Group();
    this.earthGroup.name = 'Spherical Earth reference ocean';
    this.earthGroup.userData.skipSphericalRender = true;
    this.earthGroup.matrixAutoUpdate = false;
    const ocean = new THREE.Mesh(
      new THREE.SphereGeometry(EARTH_RADIUS - 90, 256, 128),
      new THREE.MeshStandardMaterial({ color: 0x17445b, roughness: 0.78, metalness: 0.025 }),
    );
    ocean.name = 'Curved planetary ocean horizon';
    ocean.receiveShadow = true;
    ocean.frustumCulled = false;
    this.earthGroup.add(ocean);
    scene.add(this.earthGroup);

    this.tmpPosition = new THREE.Vector3();
    this.tmpEcef = new THREE.Vector3();
    this.lightRestore = [];
    this.lightRestoreCount = 0;
  }

  updateFrame(anchor) {
    const a = xyz(anchor);
    this.lastAnchor = a;
    const lon = a.x / EARTH_RADIUS;
    const lat = Math.max(-HALF_PI, Math.min(HALF_PI, -a.z / EARTH_RADIUS));
    const cl = Math.cos(lat), sl = Math.sin(lat), co = Math.cos(lon), so = Math.sin(lon);

    this.origin.set(
      (EARTH_RADIUS + a.y) * cl * so,
      (EARTH_RADIUS + a.y) * sl,
      (EARTH_RADIUS + a.y) * cl * co,
    );
    this.east.set(co, 0, -so);
    this.up.set(cl * so, sl, cl * co);
    this.south.set(sl * so, -cl, sl * co);

    const e = this.east, u = this.up, s = this.south, o = this.origin;
    // Row basis converts ECEF coordinates into this camera's local east/up/south frame.
    this.earthGroup.matrix.set(
      e.x, e.y, e.z, -e.dot(o),
      u.x, u.y, u.z, -u.dot(o),
      s.x, s.y, s.z, -s.dot(o),
      0, 0, 0, 1,
    );
    this.earthGroup.matrixWorldNeedsUpdate = true;
    this.earthGroup.updateMatrixWorld(true);
  }

  anchorFrameFor(anchor, geographic) {
    let cached = this.anchorFrameCache.get(anchor);
    if (!cached) {
      cached = {
        frame: -1,
        geographic: null,
        origin: new THREE.Vector3(),
        position: new THREE.Matrix3(),
        normal: new THREE.Matrix3(),
      };
      this.anchorFrameCache.set(anchor, cached);
    }
    if (cached.frame === this.renderFrameNo && cached.geographic === geographic) return cached;

    const a = xyz(anchor);
    const lon = a.x / EARTH_RADIUS;
    const lat = Math.max(-HALF_PI, Math.min(HALF_PI, -a.z / EARTH_RADIUS));
    const cl = Math.cos(lat), sl = Math.sin(lat), co = Math.cos(lon), so = Math.sin(lon);
    // Match the same local-to-global east/west metric used by navigation.
    // Around airports this remains a true local tangent distance; farther away
    // it smoothly approaches the equirectangular globe's cos(latitude) scale.
    let xScale = cl;
    if (!geographic) {
      let scale = this.anchorEastScaleCache.get(anchor);
      if (!scale || Math.hypot(a.x - scale.x, a.z - scale.z) > 250) {
        scale = { x: a.x, z: a.z, value: 1 / mapEastScaleAt(a.x, a.z) };
        this.anchorEastScaleCache.set(anchor, scale);
      }
      xScale = scale.value;
    }

    // Unit tangent axes at this object's geographic anchor, expressed in ECEF.
    const ex = { x: co * xScale, y: 0, z: -so * xScale };
    const ey = { x: cl * so, y: sl, z: cl * co };
    const ez = { x: sl * so, y: -cl, z: sl * co };
    const ce = this.east, cu = this.up, cs = this.south;
    const dot = (v, b) => v.x * b.x + v.y * b.y + v.z * b.z;

    const position = cached.position;
    position.set(
      dot(ex, ce), dot(ey, ce), dot(ez, ce),
      dot(ex, cu), dot(ey, cu), dot(ez, cu),
      dot(ex, cs), dot(ey, cs), dot(ez, cs),
    );
    // The normal matrix is the inverse-transpose of the position basis.
    cached.normal.copy(position).invert().transpose();
    const origin = flatToLocalTangent(a, this.lastAnchor);
    cached.origin.set(origin.x, origin.y, origin.z);
    cached.frame = this.renderFrameNo;
    cached.geographic = geographic;
    return cached;
  }

  uniformsFor(material) {
    // Keep renderer-only uniform wrappers outside material.userData. Three.js
    // material.clone() JSON-clones userData and would turn Vector3 values into
    // plain {x,y,z} objects without Vector3.set().
    let uniforms = this.materialUniforms.get(material);
    if (!uniforms) {
      uniforms = {
        uEarthOrigin: { value: this.origin },
        uEarthEast: { value: this.east },
        uEarthUp: { value: this.up },
        uEarthSouth: { value: this.south },
        uEarthCameraRight: { value: this.cameraRight },
        uEarthCameraUp: { value: this.cameraUp },
        uEarthCameraBack: { value: this.cameraBack },
        uEarthLocalAnchor: { value: new THREE.Vector3() },
        uEarthHasAnchor: { value: 0 },
        uEarthCompensateLocalX: { value: 1 },
        uEarthAnchorOriginLocal: { value: new THREE.Vector3() },
        uEarthAnchorToCamera: { value: new THREE.Matrix3() },
        uEarthNormalToCamera: { value: new THREE.Matrix3() },
      };
      this.materialUniforms.set(material, uniforms);
    }
    return uniforms;
  }

  patchBuiltinMaterial(material) {
    if (!material || this.patchedMaterials.has(material) || material.isShaderMaterial || material.isRawShaderMaterial) return;
    this.patchedMaterials.add(material);
    const uniforms = this.uniformsFor(material);
    const priorCompile = material.onBeforeCompile;
    material.onBeforeCompile = function (shader, renderer) {
      if (typeof priorCompile === 'function') priorCompile.call(this, shader, renderer);
      Object.assign(shader.uniforms, uniforms);
      if (!shader.vertexShader.includes('#include <common>')) return;
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\n' + EARTH_SHADER + '\nvarying vec3 vSkyEarthLocalPosition;');
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vSkyEarthLocalPosition;');

      // Shader chunks are expanded after onBeforeCompile. Patch the include
      // boundaries, not statements that are hidden inside those chunks.
      const normalChunk = '#include <defaultnormal_vertex>';
      if (shader.vertexShader.includes(normalChunk)) {
        const normalTransform = `
          vec3 skyFlatNormal = normalize(uEarthCameraRight * transformedNormal.x
            + uEarthCameraUp * transformedNormal.y + uEarthCameraBack * transformedNormal.z);
          vec3 skyLocalNormal;
          if (uEarthHasAnchor > 0.5) {
            // Local airport, aircraft, vegetation and city batches use a CPU-built
            // tangent frame. Transforming normals with this matrix avoids per-vertex
            // longitude/latitude trigonometry while preserving curved-world lighting.
            skyLocalNormal = normalize(uEarthNormalToCamera * skyFlatNormal);
          } else {
            vec4 skyNormalFlatPosition = modelMatrix * vec4(position, 1.0);
            #ifdef USE_BATCHING
              skyNormalFlatPosition = modelMatrix * batchingMatrix * vec4(position, 1.0);
            #endif
            #ifdef USE_INSTANCING
              skyNormalFlatPosition = modelMatrix * instanceMatrix * vec4(position, 1.0);
            #endif
            vec3 skyNormalAnchor = modelMatrix[3].xyz;
            #ifdef USE_BATCHING
              skyNormalAnchor = (modelMatrix * batchingMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
            #endif
            #ifdef USE_INSTANCING
              skyNormalAnchor = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
            #endif
            vec3 skyNormalAt = skyNormalFlatPosition.xyz;
            if (uEarthCompensateLocalX > 0.5) {
              float skyNormalLat = clamp(-skyNormalAnchor.z / SKY_EARTH_RADIUS, -SKY_EARTH_HALF_PI, SKY_EARTH_HALF_PI);
              skyNormalFlatPosition.x = skyNormalAnchor.x
                + (skyNormalFlatPosition.x - skyNormalAnchor.x) / max(cos(skyNormalLat), 0.22);
              skyNormalAt = skyNormalAnchor;
            }
            skyLocalNormal = skyEarthNormalToLocal(skyFlatNormal, skyNormalAt);
          }
          transformedNormal = vec3(dot(skyLocalNormal, uEarthCameraRight),
            dot(skyLocalNormal, uEarthCameraUp), dot(skyLocalNormal, uEarthCameraBack));
        `;
        shader.vertexShader = shader.vertexShader.replace(
          normalChunk,
          normalChunk + '\n' + normalTransform,
        );
      }

      const projectChunk = '#include <project_vertex>';
      if (shader.vertexShader.includes(projectChunk)) {
        const projectTransform = `
          vec4 mvPosition = vec4(transformed, 1.0);
          #ifdef USE_BATCHING
            mvPosition = batchingMatrix * mvPosition;
          #endif
          #ifdef USE_INSTANCING
            mvPosition = instanceMatrix * mvPosition;
          #endif
          vec4 skyEarthFlatPosition = modelMatrix * mvPosition;
          vec3 skyEarthLocalPosition;
          if (uEarthHasAnchor > 0.5) {
            // Anchored objects are small local groups. Project their world-space
            // vertices through a precomputed tangent frame, then add the second-order
            // sagitta so their pavement/aircraft still follows the spherical surface.
            vec3 skyAnchorDelta = skyEarthFlatPosition.xyz - uEarthLocalAnchor;
            vec3 skyAnchorLinear = uEarthAnchorOriginLocal
              + uEarthAnchorToCamera * skyAnchorDelta;
            float skyAnchorCurve = dot(skyAnchorLinear.xz, skyAnchorLinear.xz)
              / (2.0 * SKY_EARTH_RADIUS);
            skyEarthLocalPosition = vec3(
              skyAnchorLinear.x,
              skyAnchorLinear.y - skyAnchorCurve,
              skyAnchorLinear.z
            );
          } else {
            vec3 skyEarthAnchor = modelMatrix[3].xyz;
            #ifdef USE_BATCHING
              skyEarthAnchor = (modelMatrix * batchingMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
            #endif
            #ifdef USE_INSTANCING
              skyEarthAnchor = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
            #endif
            if (uEarthCompensateLocalX > 0.5) {
              float skyEarthAnchorLat = clamp(-skyEarthAnchor.z / SKY_EARTH_RADIUS, -SKY_EARTH_HALF_PI, SKY_EARTH_HALF_PI);
              skyEarthFlatPosition.x = skyEarthAnchor.x
                + (skyEarthFlatPosition.x - skyEarthAnchor.x) / max(cos(skyEarthAnchorLat), 0.22);
            }
            skyEarthLocalPosition = skyEarthToLocal(skyEarthFlatPosition.xyz);
          }
          vSkyEarthLocalPosition = skyEarthLocalPosition;
          mvPosition = viewMatrix * vec4(skyEarthLocalPosition, 1.0);
          gl_Position = projectionMatrix * mvPosition;
        `;
        shader.vertexShader = shader.vertexShader.replace(projectChunk, projectTransform);
      }
    };
    const priorKey = material.customProgramCacheKey?.bind(material);
    material.customProgramCacheKey = () => (priorKey ? priorKey() : '') + '|skyreach-spherical-earth-v1';
    material.needsUpdate = true;
  }

  patchCustomShader(material) {
    if (!material?.isShaderMaterial || this.patchedMaterials.has(material)) return;
    const vertex = material.vertexShader || '';
    const cloudBillboard = 'modelViewMatrix * vec4(iPos.xyz, 1.0)';
    const pointVertex = /modelViewMatrix\s*\*\s*vec4\(position,\s*1\.0\)/;
    if (!vertex.includes(cloudBillboard) && !pointVertex.test(vertex)) return;
    if (!vertex.includes('#include <common>')) return;

    this.patchedMaterials.add(material);
    material.uniforms ||= {};
    Object.assign(material.uniforms, {
      uEarthOrigin: { value: this.origin },
      uEarthEast: { value: this.east },
      uEarthUp: { value: this.up },
      uEarthSouth: { value: this.south },
      uEarthCameraRight: { value: this.cameraRight },
      uEarthCameraUp: { value: this.cameraUp },
      uEarthCameraBack: { value: this.cameraBack },
      uEarthLocalAnchor: { value: new THREE.Vector3() },
      uEarthHasAnchor: { value: 0 },
      uEarthCompensateLocalX: { value: 1 },
      uEarthAnchorOriginLocal: { value: new THREE.Vector3() },
      uEarthAnchorToCamera: { value: new THREE.Matrix3() },
      uEarthNormalToCamera: { value: new THREE.Matrix3() },
    });
    material.vertexShader = vertex.replace('#include <common>', '#include <common>\n' + EARTH_SHADER);
    if (material.vertexShader.includes(cloudBillboard)) {
      material.vertexShader = material.vertexShader.replace(
        cloudBillboard,
        'viewMatrix * vec4(skyEarthToLocal(iPos.xyz), 1.0)',
      );
      material.vertexShader = material.vertexShader.replace(
        'vView = normalize(iPos.xyz - cameraPosition);',
        'vView = normalize(skyEarthToLocal(iPos.xyz));',
      );
    } else {
      material.vertexShader = material.vertexShader.replace(
        pointVertex,
        `viewMatrix * vec4(uEarthHasAnchor > 0.5
          ? (uEarthAnchorOriginLocal + uEarthAnchorToCamera * ((modelMatrix * vec4(position, 1.0)).xyz - uEarthLocalAnchor)
              - vec3(0.0, dot((uEarthAnchorOriginLocal + uEarthAnchorToCamera * ((modelMatrix * vec4(position, 1.0)).xyz - uEarthLocalAnchor)).xz,
                (uEarthAnchorOriginLocal + uEarthAnchorToCamera * ((modelMatrix * vec4(position, 1.0)).xyz - uEarthLocalAnchor)).xz) / (2.0 * SKY_EARTH_RADIUS), 0.0))
          : skyEarthToLocal((modelMatrix * vec4(position, 1.0)).xyz), 1.0)`,
      );
    }
    material.needsUpdate = true;
  }

  setDrawUniforms(material, object) {
    if (!material) return;
    if (material.isShaderMaterial) {
      // Custom global-space effects use the same camera tangent transform.
      const uniforms = material.uniforms || {};
      if (uniforms.uEarthOrigin) uniforms.uEarthOrigin.value = this.origin;
      if (uniforms.uEarthEast) uniforms.uEarthEast.value = this.east;
      if (uniforms.uEarthUp) uniforms.uEarthUp.value = this.up;
      if (uniforms.uEarthSouth) uniforms.uEarthSouth.value = this.south;
      if (uniforms.uEarthCameraRight) uniforms.uEarthCameraRight.value = this.cameraRight;
      if (uniforms.uEarthCameraUp) uniforms.uEarthCameraUp.value = this.cameraUp;
      if (uniforms.uEarthCameraBack) uniforms.uEarthCameraBack.value = this.cameraBack;
      const frame = earthAnchorForObject(object);
      if (uniforms.uEarthLocalAnchor) uniforms.uEarthLocalAnchor.value.set(
        frame.anchor?.x || 0, frame.anchor?.y || 0, frame.anchor?.z || 0,
      );
      if (uniforms.uEarthHasAnchor) uniforms.uEarthHasAnchor.value = frame.anchor ? 1 : 0;
      if (uniforms.uEarthCompensateLocalX) uniforms.uEarthCompensateLocalX.value = frame.geographic ? 0 : 1;
      if (frame.anchor) {
        const tangent = this.anchorFrameFor(frame.anchor, frame.geographic);
        if (uniforms.uEarthAnchorOriginLocal) uniforms.uEarthAnchorOriginLocal.value.copy(tangent.origin);
        if (uniforms.uEarthAnchorToCamera) uniforms.uEarthAnchorToCamera.value.copy(tangent.position);
        if (uniforms.uEarthNormalToCamera) uniforms.uEarthNormalToCamera.value.copy(tangent.normal);
      }
      return;
    }
    const u = this.materialUniforms.get(material);
    if (!u) return;
    let frame = this.objectFrameCache.get(object);
    if (!frame) {
      frame = earthAnchorForObject(object);
      this.objectFrameCache.set(object, frame);
    }
    if (frame.skip) return;
    u.uEarthLocalAnchor.value.set(
      frame.anchor?.x || 0,
      frame.anchor?.y || 0,
      frame.anchor?.z || 0,
    );
    u.uEarthHasAnchor.value = frame.anchor ? 1 : 0;
    u.uEarthCompensateLocalX.value = frame.geographic ? 0 : 1;
    if (frame.anchor) {
      const tangent = this.anchorFrameFor(frame.anchor, frame.geographic);
      u.uEarthAnchorOriginLocal.value.copy(tangent.origin);
      u.uEarthAnchorToCamera.value.copy(tangent.position);
      u.uEarthNormalToCamera.value.copy(tangent.normal);
    }
  }

  patchObject(object) {
    if (this.patchedObjects.has(object)) return;
    if (!(object.isMesh || object.isPoints || object.isLine || object.isSprite)) return;
    object.frustumCulled = false;
    this.patchedObjects.add(object);

    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      if (!material) continue;
      if (material.isShaderMaterial || material.isRawShaderMaterial) this.patchCustomShader(material);
      else this.patchBuiltinMaterial(material);
    }

    const previousRender = object.onBeforeRender;
    object.onBeforeRender = (...args) => {
      if (typeof previousRender === 'function') previousRender.apply(object, args);
      this.setDrawUniforms(args[4] || object.material, object);
    };

    const previousShadow = object.onBeforeShadow;
    object.onBeforeShadow = (...args) => {
      if (typeof previousShadow === 'function') previousShadow.apply(object, args);
      const depthMaterial = args[5] || object.customDepthMaterial;
      if (depthMaterial) {
        this.patchBuiltinMaterial(depthMaterial);
        this.setDrawUniforms(depthMaterial, object);
      }
    };
  }

  patchScene(scene) {
    this.frame++;
    const shouldScan = scene !== this._scene
      || scene.children.length !== this.lastSceneChildCount
      || this.frame % 90 === 1;
    if (!shouldScan) return;
    this._scene = scene;
    this.lastSceneChildCount = scene.children.length;
    const visit = (object, skip = false) => {
      const blocked = skip || !!object.userData?.skipSphericalRender;
      if (blocked) return;
      this.patchObject(object);
      for (const child of object.children) visit(child, false);
    };
    for (const child of scene.children) visit(child, false);
  }

  transformLights(scene, anchor) {
    this.lightRestoreCount = 0;
    // Only direct scene children are transformed; traversing every airport,
    // aircraft and instanced world node here was wasting CPU every render frame.
    const remember = (object) => {
      let entry = this.lightRestore[this.lightRestoreCount];
      if (!entry) {
        entry = { object: null, position: new THREE.Vector3() };
        this.lightRestore[this.lightRestoreCount] = entry;
      }
      entry.object = object;
      entry.position.copy(object.position);
      this.lightRestoreCount++;
    };
    for (const object of scene.children) {
      if (!(object.isDirectionalLight || object.isPointLight || object.isSpotLight)) continue;
      remember(object);
      object.position.copy(flatToLocalTangent(object.position, anchor));
      if (object.target && object.target.parent === scene) {
        remember(object.target);
        object.target.position.copy(flatToLocalTangent(object.target.position, anchor));
        object.target.updateMatrixWorld(true);
      }
      object.updateMatrixWorld(true);
    }
  }

  restoreLights() {
    for (let i = 0; i < this.lightRestoreCount; i++) {
      const entry = this.lightRestore[i];
      entry.object.position.copy(entry.position);
      entry.object.updateMatrixWorld(true);
    }
    this.lightRestoreCount = 0;
  }

  render(renderer, scene, logicalCamera) {
    const anchor = logicalCamera.position;
    this.renderFrameNo++;
    this.updateFrame(anchor);
    this.cameraRight.set(1, 0, 0).applyQuaternion(logicalCamera.quaternion).normalize();
    this.cameraUp.set(0, 1, 0).applyQuaternion(logicalCamera.quaternion).normalize();
    this.cameraBack.set(0, 0, 1).applyQuaternion(logicalCamera.quaternion).normalize();
    this.patchScene(scene);

    this.renderCamera.copy(logicalCamera, false);
    this.renderCamera.parent = null;
    this.renderCamera.position.set(0, 0, 0);
    this.renderCamera.quaternion.copy(logicalCamera.quaternion);
    this.renderCamera.scale.set(1, 1, 1);
    this.renderCamera.updateMatrixWorld(true);

    this.transformLights(scene, anchor);
    try {
      renderer.render(scene, this.renderCamera);
    } finally {
      this.restoreLights();
    }
  }
}
