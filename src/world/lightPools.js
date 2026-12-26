// Shared, inexpensive ground-light pools for aircraft and road traffic.
import * as THREE from 'three';

let poolTexture = null;
let poolGeometry = null;
let poolMaterial = null;

function getPoolTexture() {
  if (poolTexture) return poolTexture;
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x + 0.5 - size * 0.5) / (size * 0.5);
      const dy = (y + 0.5 - size * 0.5) / (size * 0.5);
      const radius = Math.sqrt(dx * dx + dy * dy);
      const edge = Math.max(0, Math.min(1, (1 - radius) / 0.34));
      const fade = edge * edge * (3 - 2 * edge);
      const core = Math.exp(-radius * radius * 8) * 0.2;
      const alpha = Math.round(210 * Math.max(fade * 0.78, core));
      const i = (y * size + x) * 4;
      data[i] = 255; data[i + 1] = 255; data[i + 2] = 255; data[i + 3] = alpha;
    }
  }
  poolTexture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  poolTexture.magFilter = THREE.LinearFilter;
  poolTexture.minFilter = THREE.LinearMipmapLinearFilter;
  poolTexture.generateMipmaps = true;
  poolTexture.needsUpdate = true;
  return poolTexture;
}

function getPoolGeometry() {
  if (poolGeometry) return poolGeometry;
  poolGeometry = new THREE.PlaneGeometry(1, 1);
  poolGeometry.rotateX(-Math.PI / 2);
  return poolGeometry;
}

function getPoolMaterial() {
  if (poolMaterial) return poolMaterial;
  poolMaterial = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    map: getPoolTexture(),
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    toneMapped: false,
  });
  return poolMaterial;
}

/** Make a reusable, batched horizontal light-pool mesh. Colors/intensity are per instance. */
export function createGroundPoolMesh(maxInstances, name = 'ground-light-pools') {
  const mesh = new THREE.InstancedMesh(getPoolGeometry(), getPoolMaterial(), Math.max(1, Math.floor(maxInstances)));
  mesh.name = name;
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.renderOrder = 3;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  return mesh;
}
