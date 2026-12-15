// Aircraft model — improved stub (correct API) + optional full model loader
import { TYPES as T, AIRLINES as A } from './types.js';
import * as THREE from 'three';

function makeStub() {
  return {
    TYPES: T,
    AIRLINES: A,
    fuselageProfile(t) {
      const Hh = (t && t.H ? t.H : 4) / 2;
      const R = (t && t.D ? t.D : 4) / 2;
      return () => ({ yT: Hh * 0.9, yB: -Hh * 0.9, hw: R, yM: 0 });
    },
    engineCount(t) {
      if (!t || !t.engines) return 2;
      if (t.engines.single) return 1;
      if (t.engines.type === 'rear') return 2;
      if (t.engines.pos) return t.engines.pos.length * 2;
      return t.engines.count || 2;
    },
    AircraftVisual: class AircraftVisual {
      constructor(typeId, airlineId, { player = false, lodDist = 1100, wingtip = null } = {}) {
        this.typeId = typeId;
        this.airlineId = airlineId;
        this.type = T[typeId] || { L: 35, H: 4, D: 4, span: 34 };
        this.airline = A[airlineId] || {};
        this.player = player;
        this.lodDist = lodDist;
        this.wingtip = wingtip;
        this.root = new THREE.Group();
        this.root.name = 'aircraft-' + typeId;

        const L = this.type.L || 35;
        const H = this.type.H || 4;
        const D = this.type.D || 4;
        const span = this.type.span || L * 0.95;
        const col = this.airline.fuselage || this.airline.color || '#c0c4c8';
        const wingCol = '#a8adb3';
        const mat = (c, metal = 0.25, rough = 0.45) =>
          new THREE.MeshStandardMaterial({ color: c, metalness: metal, roughness: rough });

        const body = new THREE.Mesh(new THREE.CapsuleGeometry(D * 0.48, Math.max(0.1, L * 0.72), 6, 12), mat(col, 0.2, 0.4));
        body.rotation.z = Math.PI / 2;
        body.position.x = L * 0.02;
        this.root.add(body);

        const nose = new THREE.Mesh(new THREE.ConeGeometry(D * 0.42, L * 0.14, 10), mat(col, 0.2, 0.4));
        nose.rotation.z = -Math.PI / 2;
        nose.position.x = L * 0.42;
        this.root.add(nose);

        const wing = new THREE.Mesh(
          new THREE.BoxGeometry(L * 0.22, H * 0.06, span),
          mat(wingCol, 0.35, 0.42)
        );
        wing.position.set(-L * 0.02, -H * 0.05, 0);
        this.root.add(wing);

        const fin = new THREE.Mesh(new THREE.BoxGeometry(L * 0.12, H * 0.7, H * 0.06), mat(col, 0.2, 0.4));
        fin.position.set(-L * 0.38, H * 0.35, 0);
        this.root.add(fin);

        const stab = new THREE.Mesh(new THREE.BoxGeometry(L * 0.1, H * 0.04, span * 0.35), mat(wingCol, 0.3, 0.45));
        stab.position.set(-L * 0.38, H * 0.15, 0);
        this.root.add(stab);

        const engCount = (this.type.engines && this.type.engines.pos) ? this.type.engines.pos.length : 1;
        for (let i = 0; i < engCount; i++) {
          const side = i === 0 ? 1 : -1;
          const eng = new THREE.Mesh(
            new THREE.CylinderGeometry(D * 0.18, D * 0.2, L * 0.16, 10),
            mat('#9aa0a6', 0.4, 0.35)
          );
          eng.rotation.z = Math.PI / 2;
          eng.position.set(L * 0.02, -H * 0.25, side * span * 0.28);
          this.root.add(eng);
        }

        this.gearH = H * 0.55;
        this.contacts = [];
        this.wingFlex = 0;
        this.engineFlex = 0;
        this.info = { gearH: this.gearH, contacts: [], lights: [] };
        this.hi = this.root;
        this.lo = this.root;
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
  const idxs = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23];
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
  if (!mod || !mod.AircraftVisual) throw new Error('missing AircraftVisual');
} catch (err) {
  console.warn('[Skyreach] full aircraft model unavailable, using improved stub:', err && err.message || err);
  mod = makeStub();
}

export const AircraftVisual = mod.AircraftVisual;
export const fuselageProfile = mod.fuselageProfile;
export const engineCount = mod.engineCount;
export const TYPES = mod.TYPES || T;
export const AIRLINES = mod.AIRLINES || A;
