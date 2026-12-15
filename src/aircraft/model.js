// Aircraft model with full procedural mesh + safe fallback stub
import { TYPES as T, AIRLINES as A } from './types.js';
import * as THREE from 'three';

function makeStub() {
  return {
    TYPES: T,
    AIRLINES: A,
    fuselageProfile(t) {
      return () => ({ yT: 1, yB: -1, hw: 1, yM: 0 });
    },
    engineCount(t) {
      return (t && t.engines && (t.engines.single ? 1 : (t.engines.pos ? t.engines.pos.length * 2 : t.engines.count))) || 2;
    },
    AircraftVisual: class AircraftVisual {
      constructor(typeId, airlineId, { player = false, lodDist = 1100, wingtip = null } = {}) {
        this.typeId = typeId;
        this.airlineId = airlineId;
        this.type = T[typeId] || { L: 35, H: 4, D: 4 };
        this.airline = A[airlineId] || {};
        this.player = player;
        this.root = new THREE.Group();
        this.root.name = 'aircraft-' + typeId;
        const L = this.type.L || 35, H = this.type.H || 4, D = this.type.D || 4;
        const body = new THREE.Mesh(
          new THREE.BoxGeometry(L, H, D),
          new THREE.MeshStandardMaterial({ color: this.airline.fuselage || '#c0c4c8', metalness: 0.2, roughness: 0.5 })
        );
        body.position.x = L * 0.05;
        this.root.add(body);
        const wing = new THREE.Mesh(
          new THREE.BoxGeometry(L * 0.25, H * 0.08, D * 3.2),
          new THREE.MeshStandardMaterial({ color: '#a8adb3', metalness: 0.3, roughness: 0.45 })
        );
        wing.position.set(0, 0, 0);
        this.root.add(wing);
        this.gearH = H * 0.55;
        this.contacts = [];
        this.wingFlex = 0;
        this.engineFlex = 0;
        this.info = { gearH: this.gearH, contacts: [], lights: [] };
      }
      update() {}
      setLights() {}
      setGear() {}
      setFlaps() {}
      setSpoilers() {}
      setThrust() {}
      setCloudFade() {}
      setNight() {}
      dispose() {
        this.root.traverse((o) => {
          if (o.geometry) o.geometry.dispose();
          if (o.material) {
            if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
            else o.material.dispose();
          }
        });
      }
    },
  };
}

const base = new URL('./', import.meta.url);
async function loadFull() {
  const idxs = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  const parts = await Promise.all(
    idxs.map((i) => fetch(new URL('model_src_' + i + '.js.txt', base)).then((r) => {
      if (!r.ok) throw new Error('model_src_' + i + ' HTTP ' + r.status);
      return r.text();
    }))
  );
  let code = parts.join('');
  code = code.replace(
    /(from\s+|import\s+)(['"])(\.\/?[^'"]+)\2/g,
    (m, pref, q, path) => {
      try { return pref + q + new URL(path, base).href + q; }
      catch (e) { return m; }
    }
  );
  return import(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
}

let mod;
try {
  mod = await loadFull();
  if (!mod.AircraftVisual) throw new Error('missing AircraftVisual');
} catch (err) {
  console.warn('[Skyreach] full aircraft model unavailable, using stub:', err && err.message || err);
  mod = makeStub();
}

export const AircraftVisual = mod.AircraftVisual;
export const fuselageProfile = mod.fuselageProfile;
export const engineCount = mod.engineCount;
export const TYPES = mod.TYPES || T;
export const AIRLINES = mod.AIRLINES || A;
