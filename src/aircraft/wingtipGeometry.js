// High-fidelity wingtip device loft stations for procedural aircraft models.
import * as THREE from 'three';
import { DEG, lerp } from '../core/math.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

export function wingtipHeightFor(typeId, variant, baseType) {
  // Prefer explicit height on the resolved type; fall back to family default.
  if (Number.isFinite(baseType.wingtipH) && baseType.wingtipH > 0) return baseType.wingtipH;
  const defaults = {
    sharklet: 2.4, blended: 2.4, splitScimitar: 2.55, scimitar: 2.45,
    a350: 4.4, a330: 1.2, canted: 1.5, crj: 1.35, a320fence: 0.75, a380fence: 1.8,
  };
  return defaults[variant] || defaults[baseType.wingtip] || 1.5;
}

export function hasDualWingtip(type) {
  return type === 'scimitar' || type === 'splitScimitar' || type === 'a320fence';
}
