// Temporary stable loader: avoid missing/corrupt b64 halves that caused Failed to fetch.
// Full procedural model restore continues; this keeps the app bootable.
import { TYPES as T, AIRLINES as A } from './types.js';

export const TYPES = T;
export const AIRLINES = A;

export function fuselageProfile(t) {
  return () => ({ yT: 1, yB: -1, hw: 1, yM: 0 });
}
export function engineCount(t) {
  return (t && t.engines && t.engines.count) || 2;
}

// Minimal AircraftVisual so AI + player can still spawn
import * as THREE from 'three';
export class AircraftVisual {
  constructor(type, airline) {
    this.root = new THREE.Group();
    this.type = type;
    this.airline = airline;
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(type?.L || 30, type?.H || 4, type?.D || 4),
      new THREE.MeshStandardMaterial({ color: airline?.fuselage || '#c0c4c8', metalness: 0.2, roughness: 0.5 })
    );
    body.position.x = (type?.L || 30) * 0.1;
    this.root.add(body);
    this.wingFlex = 0;
    this.engineFlex = 0;
  }
  update() {}
  setLights() {}
  setGear() {}
  setFlaps() {}
  setSpoilers() {}
  setThrust() {}
  dispose() {
    this.root.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
        else o.material.dispose();
      }
    });
  }
}
