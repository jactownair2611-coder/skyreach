// Plain airport visuals — runways, taxiways, terminals, gates, jet bridges.
// Uses layout data from geography.buildLayout (no base64).
import * as THREE from 'three';
import { AIRPORTS } from './geography.js';

export class Airports {
  constructor(scene, opts = {}) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.name = 'airports';
    this.scene.add(this.group);
    this.meshes = [];
  }

  async build() {
    this.clear();
    const matRwy = new THREE.MeshStandardMaterial({ color: 0x3a3a42, roughness: 0.85, metalness: 0.05 });
    const matTwy = new THREE.MeshStandardMaterial({ color: 0x4a4a52, roughness: 0.8, metalness: 0.05 });
    const matApron = new THREE.MeshStandardMaterial({ color: 0x55555e, roughness: 0.82, metalness: 0.04 });
    const matTerm = new THREE.MeshStandardMaterial({ color: 0xc8ccd4, roughness: 0.55, metalness: 0.15 });
    const matMark = new THREE.MeshStandardMaterial({ color: 0xe8e8f0, roughness: 0.6, metalness: 0.0 });

    for (const ap of AIRPORTS) {
      const g = new THREE.Group();
      g.name = ap.id;
      g.position.set(ap.x, ap.elev || 0, ap.z);
      const lay = ap.layout;
      if (!lay) { this.group.add(g); continue; }

      const H = ap.hdg || 0;
      const rad = (H * Math.PI) / 180;
      g.rotation.y = -rad;

      for (const rw of lay.runways || []) {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(rw.len || 2000, 0.4, rw.width || 45), matRwy);
        mesh.position.set(rw.u || 0, 0.2, rw.v || 0);
        mesh.receiveShadow = true;
        g.add(mesh);
        const marks = new THREE.Mesh(new THREE.BoxGeometry((rw.len || 2000) * 0.9, 0.45, 0.8), matMark);
        marks.position.set(rw.u || 0, 0.35, rw.v || 0);
        g.add(marks);
      }

      const nodes = lay.nodes || [];
      for (const e of lay.edges || []) {
        const a = nodes[e.a], b = nodes[e.b];
        if (!a || !b) continue;
        const dx = b.u - a.u, dz = b.v - a.v;
        const len = Math.hypot(dx, dz) || 1;
        const mesh = new THREE.Mesh(
          new THREE.BoxGeometry(len, 0.25, e.kind === 'stand' ? 12 : 18),
          e.kind === 'apron' || e.kind === 'stand' ? matApron : matTwy
        );
        mesh.position.set((a.u + b.u) / 2, 0.12, (a.v + b.v) / 2);
        mesh.rotation.y = -Math.atan2(dx, dz);
        mesh.receiveShadow = true;
        g.add(mesh);
      }

      const piers = (lay.terminal && lay.terminal.piers) || lay.piers || [];
      for (const p of piers) {
        const wu = Math.abs((p.u1 || 0) - (p.u0 || 0)) || 40;
        const wv = Math.abs((p.v1 || 0) - (p.v0 || 0)) || 20;
        const h = (lay.terminal && lay.terminal.height) || 16;
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(wu, h, wv), matTerm);
        mesh.position.set(((p.u0 || 0) + (p.u1 || 0)) / 2, h / 2, ((p.v0 || 0) + (p.v1 || 0)) / 2);
        mesh.castShadow = true;
        g.add(mesh);
      }

      for (const gate of lay.gates || []) {
        if (!gate.jetbridge && !gate.jetbridges) continue;
        const arm = new THREE.Mesh(new THREE.BoxGeometry(6, 2.2, 28), matTerm);
        arm.position.set(gate.u || 0, 4, ((gate.faceOff || gate.v || 0) + (gate.noseOff || gate.v || 0)) / 2);
        g.add(arm);
      }

      this.group.add(g);
      this.meshes.push(g);
    }
  }

  clear() {
    for (const m of this.meshes) {
      this.group.remove(m);
      m.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) {
          if (Array.isArray(o.material)) o.material.forEach((x) => x.dispose());
          else o.material.dispose();
        }
      });
    }
    this.meshes = [];
  }

  update() {}
}
