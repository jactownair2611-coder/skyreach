// Stable aircraft visual: plane-shaped meshes + full API used by the sim.
// (Full procedural mesh restore is separate; this must not 404 or crash startFlight.)
import { TYPES as T, AIRLINES as A } from './types.js';
import * as THREE from 'three';

export const TYPES = T;
export const AIRLINES = A;

export function fuselageProfile(t) {
  const Hh = (t && t.H ? t.H : 4) / 2;
  const R = (t && t.D ? t.D : 4) / 2;
  return () => ({ yT: Hh * 0.9, yB: -Hh * 0.9, hw: R, yM: 0 });
}

export function engineCount(t) {
  if (!t || !t.engines) return 2;
  if (t.engines.single) return 1;
  if (t.engines.type === 'rear') return 2;
  if (t.engines.pos && t.engines.pos.length) return t.engines.pos.length * 2;
  return t.engines.count || 2;
}

function mat(c, metal = 0.25, rough = 0.45) {
  return new THREE.MeshStandardMaterial({ color: c, metalness: metal, roughness: rough });
}

export class AircraftVisual {
  constructor(typeId, airlineId, { player = false, lodDist = 1100, wingtip = null } = {}) {
    this.typeId = typeId;
    this.airlineId = airlineId;
    this.type = T[typeId] || { L: 35, H: 4, D: 4, span: 34, engines: { pos: [{ z: 8 }, { z: -8 }] } };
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

    const body = new THREE.Mesh(
      new THREE.CapsuleGeometry(D * 0.48, Math.max(0.1, L * 0.72), 6, 12),
      mat(col, 0.2, 0.4)
    );
    body.rotation.z = Math.PI / 2;
    body.position.x = L * 0.02;
    body.castShadow = true;
    body.receiveShadow = true;
    this.root.add(body);

    const nose = new THREE.Mesh(new THREE.ConeGeometry(D * 0.42, L * 0.14, 10), mat(col, 0.2, 0.4));
    nose.rotation.z = -Math.PI / 2;
    nose.position.x = L * 0.42;
    nose.castShadow = true;
    this.root.add(nose);

    const wing = new THREE.Mesh(new THREE.BoxGeometry(L * 0.22, H * 0.06, span), mat(wingCol, 0.35, 0.42));
    wing.position.set(-L * 0.02, -H * 0.05, 0);
    wing.castShadow = true;
    this.root.add(wing);

    const fin = new THREE.Mesh(new THREE.BoxGeometry(L * 0.12, H * 0.7, H * 0.06), mat(col, 0.2, 0.4));
    fin.position.set(-L * 0.38, H * 0.35, 0);
    fin.castShadow = true;
    this.root.add(fin);

    const stab = new THREE.Mesh(new THREE.BoxGeometry(L * 0.1, H * 0.04, span * 0.35), mat(wingCol, 0.3, 0.45));
    stab.position.set(-L * 0.38, H * 0.15, 0);
    this.root.add(stab);

    const engPositions = [];
    const engSrc = (this.type.engines && this.type.engines.pos) ? this.type.engines.pos : [{ z: span * 0.28 }, { z: -span * 0.28 }];
    engSrc.forEach((ep, i) => {
      const z = typeof ep.z === 'number' ? ep.z : (i === 0 ? span * 0.28 : -span * 0.28);
      const eng = new THREE.Mesh(
        new THREE.CylinderGeometry(D * 0.18, D * 0.2, L * 0.16, 10),
        mat('#9aa0a6', 0.4, 0.35)
      );
      eng.rotation.z = Math.PI / 2;
      eng.position.set(L * 0.02, -H * 0.25, z);
      eng.castShadow = true;
      this.root.add(eng);
      engPositions.push({ pos: { x: L * 0.02, y: -H * 0.25, z }, radius: D * 0.2 });
    });

    this.gearH = H * 0.55;
    this.contacts = [
      { x: L * 0.28, y: -this.gearH, z: 0, name: 'nose' },
      { x: -L * 0.05, y: -this.gearH, z: span * 0.18, name: 'mainL' },
      { x: -L * 0.05, y: -this.gearH, z: -span * 0.18, name: 'mainR' },
    ];

    this.info = {
      xN: L * 0.48,
      gearH: this.gearH,
      contacts: this.contacts,
      engines: engPositions,
      lights: [
        { pos: { x: L * 0.4, y: 0, z: 0 }, role: 'landing' },
        { pos: { x: 0, y: 0, z: span * 0.48 }, role: 'nav' },
        { pos: { x: 0, y: 0, z: -span * 0.48 }, role: 'nav' },
        { pos: { x: -L * 0.38, y: H * 0.5, z: 0 }, role: 'beacon' },
      ],
      doors: {
        paxL: { kind: 'side', x: L * 0.15, y: 0, z: D * 0.5 },
        paxR: { kind: 'side', x: L * 0.15, y: 0, z: -D * 0.5 },
      },
    };

    this.hi = this.root;
    this.lo = this.root;
    this.wingFlex = 0;
    this.engineFlex = 0;
    this.glow = null;

    const nEng = engineCount(this.type);
    this.state = {
      flaps: 0, slats: 0, ailL: 0, ailR: 0, elev: 0, rudder: 0, speedbrake: 0, groundSpoilers: 0,
      gear: 1, n1: new Array(nEng).fill(0), rev: new Array(nEng).fill(0), steer: 0, wheelRot: [0, 0],
      compress: [0, 0, 0, 0, 0],
      lights: { nav: false, beacon: false, strobe: false, landing: false, taxi: false, turnoff: false, logo: false, wing: false },
      doors: {}, doorPos: {}, vapor: 0, wingFlex: 0, cloudFade: 0, night: 0,
    };
  }

  setShadows(on) {
    this.root.traverse((o) => { if (o.isMesh) o.castShadow = !!on; });
  }
  door(name, open) {
    if (!this.state.doors) this.state.doors = {};
    this.state.doors[name] = open ? 1 : 0;
  }
  doorNames() { return Object.keys(this.info.doors || {}); }
  doorLocal() { return null; }
  doorWorld() { return null; }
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
}
