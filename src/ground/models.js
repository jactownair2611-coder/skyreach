// Ground equipment and people models: articulated ground crew, pushback tug + towbar,
// baggage tractor + carts, belt loader, catering high-loader, fuel bowser, passenger stairs,
// GPU and a fully articulated apron-drive passenger boarding bridge.
// All models are built from shaped primitives with real-world dimensions (metres).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const M = {};
function mat(name, opts) {
  if (!M[name]) M[name] = new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.1, ...opts });
  return M[name];
}
export function mats() {
  if (M._init) return M;
  M._init = true;
  mat('hivisY', { color: 0xd8f020, roughness: 0.75, emissive: 0x2a3000, emissiveIntensity: 0.25 });
  mat('hivisO', { color: 0xff7a10, roughness: 0.75, emissive: 0x301000, emissiveIntensity: 0.25 });
  mat('reflect', { color: 0xe8e8e8, roughness: 0.25, metalness: 0.6 });
  mat('navy', { color: 0x1c2433, roughness: 0.85 });
  mat('casualA', { color: 0x315b86, roughness: 0.9 });
  mat('casualB', { color: 0x6b5948, roughness: 0.9 });
  mat('casualC', { color: 0x4e665d, roughness: 0.9 });
  mat('trouser', { color: 0x34383d, roughness: 0.95 });
  mat('darkGrey', { color: 0x2c2f33, roughness: 0.8 });
  mat('skin1', { color: 0xc89878, roughness: 0.7 });
  mat('skin2', { color: 0x8a5a3c, roughness: 0.7 });
  mat('skin3', { color: 0xe3b897, roughness: 0.7 });
  mat('boot', { color: 0x1a1612, roughness: 0.6 });
  mat('glove', { color: 0x30302a, roughness: 0.9 });
  mat('earDef', { color: 0xc81e1e, roughness: 0.5 });
  mat('helmetW', { color: 0xf0f0ee, roughness: 0.35 });
  mat('tyre', { color: 0x141414, roughness: 0.92 });
  mat('rim', { color: 0x8c8f93, roughness: 0.35, metalness: 0.8 });
  mat('steel', { color: 0x9aa0a6, roughness: 0.4, metalness: 0.75 });
  mat('steelDark', { color: 0x4a4e53, roughness: 0.5, metalness: 0.6 });
  mat('chrome', { color: 0xd0d4d8, roughness: 0.15, metalness: 1.0 });
  mat('glass', { color: 0x203040, roughness: 0.05, metalness: 0.4, transparent: true, opacity: 0.55 });
  mat('rubber', { color: 0x1d1d1d, roughness: 0.95 });
  mat('yellowGSE', { color: 0xf2b705, roughness: 0.5 });
  mat('whiteGSE', { color: 0xeeeeea, roughness: 0.45 });
  mat('greyGSE', { color: 0x7d8288, roughness: 0.55 });
  mat('blueGSE', { color: 0x1f4fa0, roughness: 0.5 });
  mat('redGSE', { color: 0xb3161c, roughness: 0.5 });
  mat('greenGSE', { color: 0x2f6b3a, roughness: 0.55 });
  mat('belt', { color: 0x222222, roughness: 0.95 });
  mat('beacon', { color: 0xff9000, emissive: 0xff8000, emissiveIntensity: 0.4, roughness: 0.3 });
  mat('lightW', { color: 0xffffff, emissive: 0xfff4d0, emissiveIntensity: 0.6 });
  mat('lightR', { color: 0xff2020, emissive: 0xff0000, emissiveIntensity: 0.6 });
  mat('cone', { color: 0xff5a10, roughness: 0.6 });
  mat('bridgeWall', { color: 0xc9ccd0, roughness: 0.45, metalness: 0.35 });
  mat('bridgeRoof', { color: 0xa9adb2, roughness: 0.55, metalness: 0.3 });
  mat('bridgeFloor', { color: 0x3a3c3f, roughness: 0.9 });
  mat('bellows', { color: 0x2a2a2c, roughness: 0.95 });
  mat('carpet', { color: 0x3b4660, roughness: 1 });
  mat('hose', { color: 0x111111, roughness: 0.8 });
  mat('cable', { color: 0x222222, roughness: 0.7 });
  for (const [n, c] of [['bag0', 0x1b1b1b], ['bag1', 0x6b1e1e], ['bag2', 0x1d3b6b], ['bag3', 0x4b4b4f], ['bag4', 0x2d4d2a], ['bag5', 0x7b5a2a], ['bag6', 0x8a2b6b]]) mat(n, { color: c, roughness: 0.7 });
  return M;
}

// ---------------------------------------------------------------- helpers
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
function mesh(geo, m, x = 0, y = 0, z = 0, parent) {
  const o = new THREE.Mesh(geo, typeof m === 'string' ? M[m] : m);
  o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true;
  if (parent) parent.add(o);
  return o;
}
// rounded box via extrude of a rounded rect profile (XZ footprint), height along Y
const rbCache = new Map();
function roundBox(w, h, d, r = 0.08) {
  const k = `${w}|${h}|${d}|${r}`;
  if (rbCache.has(k)) return rbCache.get(k);
  r = Math.min(r, w / 2 - 0.001, d / 2 - 0.001);
  const s = new THREE.Shape();
  const x0 = -w / 2, z0 = -d / 2;
  s.moveTo(x0 + r, z0); s.lineTo(x0 + w - r, z0); s.quadraticCurveTo(x0 + w, z0, x0 + w, z0 + r);
  s.lineTo(x0 + w, z0 + d - r); s.quadraticCurveTo(x0 + w, z0 + d, x0 + w - r, z0 + d);
  s.lineTo(x0 + r, z0 + d); s.quadraticCurveTo(x0, z0 + d, x0, z0 + d - r);
  s.lineTo(x0, z0 + r); s.quadraticCurveTo(x0, z0, x0 + r, z0);
  const bev = Math.min(r * 0.6, h * 0.2);
  const g = new THREE.ExtrudeGeometry(s, { depth: h - bev * 2, bevelEnabled: true, bevelThickness: bev, bevelSize: bev * 0.8, bevelSegments: 2, curveSegments: 4 });
  g.rotateX(-Math.PI / 2); g.translate(0, -h / 2 + bev, 0);
  g.computeVertexNormals();
  rbCache.set(k, g);
  return g;
}
// wheel: tyre torus-like lathe + rim + hub; axis along Z. Returns group (spin about z)
const wheelCache = new Map();
function wheelGeos(r, w) {
  const k = `${r}|${w}`;
  if (wheelCache.has(k)) return wheelCache.get(k);
  const pts = [];
  const ri = r * 0.62;
  const seg = 10;
  for (let i = 0; i <= seg; i++) {
    const a = -Math.PI / 2 + (i / seg) * Math.PI;
    pts.push(new THREE.Vector2(r - (w * 0.18) * (1 - Math.cos(a)) * 0.9 - (Math.abs(Math.sin(a)) > 0.95 ? 0 : 0), Math.sin(a) * w / 2));
  }
  pts.unshift(new THREE.Vector2(ri, -w / 2)); pts.push(new THREE.Vector2(ri, w / 2));
  const tyre = new THREE.LatheGeometry(pts, 22); tyre.rotateX(Math.PI / 2);
  const rim = new THREE.CylinderGeometry(ri * 1.02, ri * 1.02, w * 0.82, 18); rim.rotateX(Math.PI / 2);
  const hub = new THREE.CylinderGeometry(ri * 0.35, ri * 0.4, w * 0.95, 10); hub.rotateX(Math.PI / 2);
  // lug nuts / tread blocks
  const treads = [];
  for (let i = 0; i < 24; i++) {
    const t = box(w * 0.85, r * 0.07, r * 0.1); t.translate(0, r - r * 0.02, 0); t.rotateY(Math.PI / 2); t.rotateZ((i / 24) * Math.PI * 2);
    treads.push(t);
  }
  const tread = mergeGeometries(treads);
  const out = { tyre, rim, hub, tread };
  wheelCache.set(k, out);
  return out;
}
export function makeWheel(r, w, rimMat = 'rim') {
  const g = wheelGeos(r, w);
  const grp = new THREE.Group();
  const spin = new THREE.Group(); grp.add(spin);
  mesh(g.tyre, 'tyre', 0, 0, 0, spin); mesh(g.rim, rimMat, 0, 0, 0, spin); mesh(g.hub, 'steelDark', 0, 0, 0, spin); mesh(g.tread, 'tyre', 0, 0, 0, spin);
  grp.userData = { spin, r };
  return grp;
}
function cyl(r0, r1, h, seg = 12) { return new THREE.CylinderGeometry(r0, r1, h, seg); }
function tubeBetween(a, b, r, m, parent, seg = 8) {
  const d = new THREE.Vector3().subVectors(b, a); const L = d.length();
  const o = mesh(cyl(r, r, L, seg), m, 0, 0, 0, parent);
  o.position.copy(a).addScaledVector(d, 0.5);
  o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  return o;
}
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
function cabin(parent, w, h, d, x, y, z, bodyMat, opts = {}) {
  // vehicle cab: rounded body with window band and roof
  const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g);
  mesh(roundBox(w, h * 0.5, d, 0.12), bodyMat, 0, h * 0.25, 0, g);
  // glass house
  const gh = h * 0.45;
  const pillar = 0.07;
  mesh(box(w - 0.06, gh, d - 0.06), 'glass', 0, h * 0.5 + gh / 2, 0, g);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) mesh(box(pillar, gh, pillar), bodyMat, sx * (w / 2 - pillar / 2), h * 0.5 + gh / 2, sz * (d / 2 - pillar / 2), g);
  mesh(roundBox(w + 0.04, 0.08, d + 0.04, 0.1), bodyMat, 0, h * 0.5 + gh + 0.04, 0, g);
  if (opts.beacon !== false) { const b = mesh(cyl(0.07, 0.08, 0.13, 10), 'beacon', 0, h * 0.5 + gh + 0.15, 0, g); g.userData.beacon = b; }
  // seat + steering wheel
  mesh(box(0.45, 0.08, 0.45), 'darkGrey', opts.seatX || 0, h * 0.5 - 0.05, opts.seatZ || 0, g);
  mesh(box(0.45, 0.5, 0.08), 'darkGrey', (opts.seatX || 0) - 0.22, h * 0.5 + 0.2, opts.seatZ || 0, g).rotation.z = 0.1;
  const sw = mesh(new THREE.TorusGeometry(0.17, 0.018, 6, 16), 'rubber', (opts.seatX || 0) + 0.42, h * 0.5 + 0.28, opts.seatZ || 0, g); sw.rotation.y = Math.PI / 2; sw.rotation.x = 0.6;
  g.userData.seat = new THREE.Vector3((opts.seatX || 0), h * 0.5 - 0.02, opts.seatZ || 0).add(g.position);
  return g;
}
function addWheels(v, list, r, w, rimMat) {
  v.wheels = v.wheels || [];
  for (const [x, z, front] of list) {
    const wh = makeWheel(r, w, rimMat); wh.position.set(x, r, z); v.group.add(wh);
    v.wheels.push({ g: wh, r, front: !!front });
  }
}
function lights(v, x, y, zs, m = 'lightW') { for (const z of zs) mesh(box(0.05, 0.12, 0.2), m, x, y, z, v.group); }

// ---------------------------------------------------------------- vehicle base
// Vehicle convention: local +X forward, +Y up, +Z right. Origin on ground at rear-axle / pivot centre.
function vehicle(kind, wb) { mats(); const g = new THREE.Group(); g.name = kind; return { kind, group: g, wb, wheels: [], seat: null }; }

export function makeTug(heavy = false) {
  const v = vehicle('tug', heavy ? 3.6 : 2.9);
  const L = heavy ? 6.8 : 5.6, W = heavy ? 3.0 : 2.5, H = heavy ? 1.3 : 1.05;
  const r = heavy ? 0.62 : 0.5;
  const g = v.group;
  // low wedge chassis with chamfered nose (extruded side profile)
  const s = new THREE.Shape();
  s.moveTo(-L * 0.42, 0.25); s.lineTo(L * 0.5, 0.25); s.lineTo(L * 0.58, 0.55); s.lineTo(L * 0.56, H * 0.82); s.lineTo(L * 0.42, H); s.lineTo(-L * 0.38, H); s.lineTo(-L * 0.45, H * 0.8); s.lineTo(-L * 0.45, 0.35);
  const body = new THREE.ExtrudeGeometry(s, { depth: W, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelSegments: 1 });
  body.translate(0, 0, -W / 2);
  mesh(body, 'yellowGSE', 0, 0, 0, g);
  // black bumpers + tow pin
  mesh(box(0.25, 0.35, W * 0.9), 'rubber', L * 0.6, 0.45, 0, g);
  mesh(box(0.25, 0.35, W * 0.9), 'rubber', -L * 0.47, 0.45, 0, g);
  mesh(cyl(0.06, 0.06, 0.35), 'steel', L * 0.62, 0.62, 0, g);
  // ballast plates + side steps + engine grille
  for (let i = 0; i < 5; i++) mesh(box(0.08, 0.35, W * 0.7), 'steelDark', -L * 0.3 + i * 0.12, H + 0.17, 0, g);
  for (const sz of [-1, 1]) {
    mesh(box(L * 0.35, 0.06, 0.3), 'steelDark', -L * 0.05, 0.45, sz * (W / 2 + 0.1), g);
    const gr = mesh(box(L * 0.25, 0.3, 0.02), 'darkGrey', L * 0.15, H * 0.62, sz * (W / 2 + 0.03), g);
    gr.userData.grille = true;
  }
  // offset low cab on the left side
  const cab = cabin(g, 1.25, 1.35, 1.1, -L * 0.18, H - 0.25, -W / 2 + 0.6, 'yellowGSE', { seatX: -0.1 });
  v.seat = cab.userData.seat.clone();
  v.beacon = cab.userData.beacon;
  lights(v, L * 0.58, H * 0.7, [-W * 0.38, W * 0.38]);
  lights(v, -L * 0.46, H * 0.6, [-W * 0.38, W * 0.38], 'lightR');
  addWheels(v, [[0, -W / 2 + 0.15], [0, W / 2 - 0.15], [v.wb, -W / 2 + 0.15, 1], [v.wb, W / 2 - 0.15, 1]], r, heavy ? 0.5 : 0.42);
  v.front = L * 0.62; v.back = -L * 0.47; v.width = W;
  return v;
}
// towbar: tube with towing eye, shear-pin head and a pair of small wheels near the aircraft end.
export function makeTowbar(len = 6) {
  mats();
  const g = new THREE.Group();
  const bar = mesh(cyl(0.07, 0.07, len, 10), 'yellowGSE', len / 2, 0.45, 0, g); bar.rotation.z = Math.PI / 2;
  const eye = mesh(new THREE.TorusGeometry(0.12, 0.035, 6, 14), 'steel', 0.05, 0.45, 0, g); eye.rotation.x = Math.PI / 2;
  const head = mesh(box(0.45, 0.25, 0.55), 'steelDark', len + 0.1, 0.45, 0, g);
  mesh(cyl(0.05, 0.05, 0.7), 'steel', len + 0.2, 0.45, 0, g).rotation.x = Math.PI / 2;
  mesh(box(0.12, 0.12, 0.9), 'yellowGSE', len * 0.72, 0.35, 0, g);
  for (const z of [-0.45, 0.45]) { const w = makeWheel(0.22, 0.12); w.position.set(len * 0.72, 0.22, z); g.add(w); }
  // red shear-pin flag
  mesh(box(0.02, 0.3, 0.12), 'redGSE', len * 0.5, 0.65, 0, g);
  g.userData.len = len;
  return g;
}

export function makeBagTractor() {
  const v = vehicle('bagTractor', 1.8);
  const g = v.group;
  mesh(roundBox(2.7, 0.65, 1.35, 0.15), 'blueGSE', 0.9, 0.62, 0, g);
  mesh(roundBox(0.9, 0.45, 1.2, 0.12), 'blueGSE', 1.85, 1.0, 0, g); // engine hood
  // seat + steering column
  mesh(box(0.45, 0.1, 0.5), 'darkGrey', 0.45, 1.05, -0.15, g);
  mesh(box(0.08, 0.5, 0.5), 'darkGrey', 0.2, 1.3, -0.15, g);
  const col = mesh(cyl(0.025, 0.025, 0.6), 'steelDark', 1.1, 1.25, -0.15, g); col.rotation.z = 0.6;
  const sw = mesh(new THREE.TorusGeometry(0.16, 0.018, 6, 16), 'rubber', 0.95, 1.5, -0.15, g); sw.rotation.y = Math.PI / 2; sw.rotation.x = 0.0; sw.rotation.z = 0.5;
  v.seat = new THREE.Vector3(0.45, 1.08, -0.15);
  // canopy roof on four posts
  for (const [x, z] of [[0.05, -0.6], [0.05, 0.6], [1.35, -0.6], [1.35, 0.6]]) mesh(cyl(0.03, 0.03, 1.3), 'steelDark', x, 1.6, z, g);
  mesh(roundBox(1.5, 0.06, 1.35, 0.08), 'blueGSE', 0.7, 2.27, 0, g);
  v.beacon = mesh(cyl(0.06, 0.07, 0.12, 8), 'beacon', 0.7, 2.37, 0, g);
  // tow hitch
  mesh(box(0.35, 0.12, 0.2), 'steelDark', -0.5, 0.45, 0, g);
  lights(v, 2.32, 1.0, [-0.45, 0.45]);
  addWheels(v, [[0, -0.6], [0, 0.6], [v.wb, -0.6, 1], [v.wb, 0.6, 1]], 0.33, 0.24);
  v.front = 2.35; v.back = -0.6; v.width = 1.4;
  v.hitch = new THREE.Vector3(-0.6, 0.45, 0);
  return v;
}
const BAG_SIZES = [[0.7, 0.45, 0.28], [0.55, 0.38, 0.24], [0.8, 0.5, 0.32], [0.5, 0.35, 0.2], [0.65, 0.5, 0.3]];
export function makeBag(i) {
  mats();
  const s = BAG_SIZES[i % BAG_SIZES.length];
  const g = new THREE.Group();
  mesh(roundBox(s[0], s[1], s[2], 0.05), 'bag' + (i % 7), 0, s[1] / 2, 0, g);
  const h = mesh(box(0.16, 0.03, 0.04), 'rubber', 0, s[1] + 0.02, 0, g);
  g.userData.size = s; void h;
  return g;
}
export function makeBagCart(nBags = 14, seed = 0) {
  const v = vehicle('bagCart', 1.9);
  const g = v.group;
  const L = 3.0, W = 1.5;
  mesh(box(L, 0.12, W), 'greyGSE', 0.95, 0.55, 0, g);
  // frame posts + roof + side curtains (rolled up on one side)
  for (const [x, z] of [[-0.55, -0.72], [-0.55, 0.72], [2.45, -0.72], [2.45, 0.72], [0.95, -0.72], [0.95, 0.72]]) mesh(box(0.06, 1.35, 0.06), 'steelDark', x, 1.25, z, g);
  mesh(roundBox(L + 0.1, 0.06, W + 0.1, 0.05), 'greyGSE', 0.95, 1.95, 0, g);
  mesh(box(L, 1.2, 0.02), 'darkGrey', 0.95, 1.28, -0.73, g); // closed curtain side
  const roll = mesh(cyl(0.08, 0.08, L, 10), 'darkGrey', 0.95, 1.85, 0.73, g); roll.rotation.z = Math.PI / 2;
  // end gates
  mesh(box(0.04, 1.2, W), 'steelDark', -0.56, 1.25, 0, g);
  // drawbar
  const db = mesh(box(1.1, 0.07, 0.07), 'steelDark', 2.95, 0.45, 0, g);
  void db;
  v.hitchFront = new THREE.Vector3(3.5, 0.45, 0);
  v.hitch = new THREE.Vector3(-0.65, 0.45, 0);
  // bags
  v.bags = [];
  let k = seed;
  for (let i = 0; i < nBags; i++) {
    const b = makeBag(k++);
    const col = i % 4, row = Math.floor(i / 4) % 2, lay = Math.floor(i / 8);
    b.position.set(-0.2 + col * 0.7, 0.62 + lay * 0.5, -0.35 + row * 0.7);
    b.rotation.y = ((i * 37) % 10) * 0.03;
    g.add(b); v.bags.push(b);
  }
  addWheels(v, [[0, -0.62], [0, 0.62], [v.wb, -0.62, 1], [v.wb, 0.62, 1]], 0.22, 0.14);
  v.front = 3.5; v.back = -0.65; v.width = W;
  return v;
}

// belt loader: conveyor pivoting at the rear, raised by twin hydraulic rams. Belt top at front.
export function makeBeltLoader() {
  const v = vehicle('beltLoader', 3.8);
  const g = v.group;
  mesh(box(6.6, 0.35, 1.7), 'whiteGSE', 2.2, 0.55, 0, g);
  // low driver cab on the right side mid-way
  const cab = cabin(g, 1.0, 1.25, 0.9, 1.6, 0.6, 0.65, 'whiteGSE', { seatX: -0.05, beacon: true });
  v.seat = cab.userData.seat.clone(); v.beacon = cab.userData.beacon;
  // conveyor boom (pivot near rear)
  const boom = new THREE.Group(); boom.position.set(-0.8, 1.05, -0.2); g.add(boom);
  const BL = 8.3;
  mesh(box(BL, 0.18, 0.75), 'steelDark', BL / 2, 0, 0, boom);
  const belt = mesh(box(BL, 0.03, 0.62), 'belt', BL / 2, 0.11, 0, boom);
  // belt cleats via texture scrolling
  belt.material = new THREE.MeshStandardMaterial({ color: 0x252525, roughness: 0.95, map: canvasTex(64, 256, (x, w, h) => { x.fillStyle = '#262626'; x.fillRect(0, 0, w, h); x.fillStyle = '#121212'; for (let i = 0; i < h; i += 32) x.fillRect(0, i, w, 6); }) });
  belt.material.map.wrapS = belt.material.map.wrapT = THREE.RepeatWrapping; belt.material.map.repeat.set(1, 6);
  belt.material.map.rotation = Math.PI / 2;
  for (const sz of [-1, 1]) {
    mesh(box(BL, 0.25, 0.05), 'whiteGSE', BL / 2, 0.2, sz * 0.4, boom);
    // handrail on posts
    for (let i = 0; i <= 4; i++) mesh(cyl(0.02, 0.02, 0.7), 'steel', 0.8 + i * (BL - 1.4) / 4, 0.55, sz * 0.4, boom);
    const rail = mesh(cyl(0.022, 0.022, BL - 1.4), 'yellowGSE', 0.8 + (BL - 1.4) / 2, 0.9, sz * 0.4, boom); rail.rotation.z = Math.PI / 2;
  }
  // front bumper pad and rollers
  mesh(box(0.15, 0.2, 0.9), 'rubber', BL + 0.05, 0.05, 0, boom);
  for (const x of [0.1, BL - 0.1]) { const rl = mesh(cyl(0.1, 0.1, 0.65, 10), 'steel', x, 0.05, 0, boom); rl.rotation.x = Math.PI / 2; }
  v.boom = boom; v.boomLen = BL; v.beltMesh = belt;
  // hydraulic rams (updated by setBoom)
  v.rams = [];
  for (const x of [3.0, 5.6]) {
    const outer = mesh(cyl(0.08, 0.08, 1, 8), 'steelDark', 0, 0, 0, g);
    const inner = mesh(cyl(0.05, 0.05, 1, 8), 'chrome', 0, 0, 0, g);
    v.rams.push({ base: new THREE.Vector3(x - 0.6, 0.75, -0.2), bx: x - 0.8, outer, inner });
  }
  addWheels(v, [[0, -0.75], [0, 0.75], [v.wb, -0.75, 1], [v.wb, 0.75, 1]], 0.36, 0.25);
  v.front = 7.6; v.back = -1.2; v.width = 1.8;
  v.setBoom = (topH) => {
    // topH = desired height of belt top end above ground
    const a = Math.asin(Math.max(-0.2, Math.min(0.6, (topH - 1.15) / BL)));
    boom.rotation.z = a;
    for (const r of v.rams) {
      const top = new THREE.Vector3(r.bx * Math.cos(a), r.bx * Math.sin(a), 0).add(boom.position).add(new THREE.Vector3(0, -0.1, 0));
      const b = r.base, d = new THREE.Vector3().subVectors(top, b); const L = d.length();
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
      r.outer.scale.set(1, L * 0.55, 1); r.outer.position.copy(b).addScaledVector(d, 0.275); r.outer.quaternion.copy(q);
      r.inner.scale.set(1, L * 0.55, 1); r.inner.position.copy(b).addScaledVector(d, 0.725); r.inner.quaternion.copy(q);
    }
    v.boomAngle = a;
  };
  v.boomPoint = (t, out = new THREE.Vector3()) => { const a = boom.rotation.z; return out.set(boom.position.x + Math.cos(a) * t * BL, boom.position.y + Math.sin(a) * t * BL + 0.2, boom.position.z); };
  v.setBoom(1.3);
  return v;
}

// catering high-loader: truck chassis, box body on scissor lift, front platform w/ rails that extends.
export function makeCateringTruck(airlineColor = 0x1f4fa0) {
  const v = vehicle('catering', 4.6);
  const g = v.group;
  // chassis
  mesh(box(8.6, 0.35, 2.3), 'darkGrey', 2.4, 0.85, 0, g);
  // truck cab at front
  const cab = new THREE.Group(); cab.position.set(6.1, 0.95, 0); g.add(cab);
  mesh(roundBox(1.9, 1.3, 2.4, 0.2), 'whiteGSE', 0, 0.65, 0, cab);
  mesh(roundBox(1.6, 0.9, 2.3, 0.18), 'glass', 0.05, 1.7, 0, cab);
  mesh(roundBox(1.7, 0.12, 2.4, 0.15), 'whiteGSE', 0, 2.18, 0, cab);
  mesh(box(0.1, 0.35, 2.2), 'darkGrey', 0.98, 0.35, 0, cab);
  lights(v, 7.08, 1.35, [-0.9, 0.9]);
  v.seat = new THREE.Vector3(6.0, 1.45, -0.55);
  v.beacon = mesh(cyl(0.08, 0.09, 0.14, 8), 'beacon', 6.1, 3.25, 0, g);
  // scissor lift
  const lift = new THREE.Group(); lift.position.set(2.2, 1.05, 0); g.add(lift); v.lift = lift;
  v.scissor = [];
  for (const sz of [-0.95, 0.95]) for (const sgn of [1, -1]) {
    const arm = mesh(box(5.0, 0.14, 0.1), 'steelDark', 0, 0, sz, lift);
    v.scissor.push({ arm, sgn });
  }
  // body box
  const bodyG = new THREE.Group(); g.add(bodyG); v.body = bodyG;
  const tex = canvasTex(512, 256, (x, w, h) => {
    x.fillStyle = '#f2f2ee'; x.fillRect(0, 0, w, h);
    x.fillStyle = '#' + airlineColor.toString(16).padStart(6, '0'); x.fillRect(0, h * 0.7, w, h * 0.1);
    x.fillStyle = '#333'; x.font = 'bold 54px sans-serif'; x.fillText('SKYCHEF CATERING', 30, h * 0.45);
    x.strokeStyle = '#bbb'; x.lineWidth = 2; for (let i = 0; i < w; i += 64) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, h); x.stroke(); }
  });
  const bm = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5 });
  const B = mesh(box(6.0, 2.6, 2.45), bm, 0, 1.3, 0, bodyG);
  void B;
  mesh(box(6.05, 0.12, 2.5), 'greyGSE', 0, 0.03, 0, bodyG);
  // front platform + rails, slides forward
  const plat = new THREE.Group(); plat.position.set(3.0, 0.05, 0); bodyG.add(plat); v.plat = plat;
  mesh(box(1.6, 0.1, 2.2), 'steel', 0.8, 0, 0, plat);
  for (const sz of [-1, 1]) {
    for (let i = 0; i < 3; i++) mesh(cyl(0.025, 0.025, 1.0), 'yellowGSE', 0.2 + i * 0.6, 0.5, sz * 1.05, plat);
    const r = mesh(cyl(0.03, 0.03, 1.4), 'yellowGSE', 0.8, 1.0, sz * 1.05, plat); r.rotation.z = Math.PI / 2;
  }
  mesh(box(0.12, 0.25, 2.2), 'rubber', 1.65, 0.05, 0, plat);
  addWheels(v, [[0, -1.0], [0, 1.0], [-1.35, -1.0], [-1.35, 1.0], [v.wb + 1.1, -1.0, 1], [v.wb + 1.1, 1.0, 1]], 0.5, 0.35);
  v.wheels.forEach((w) => { if (w.front) w.g.position.x = 5.7; });
  v.front = 7.1; v.back = -2.2; v.width = 2.5;
  v.setLift = (h, ext) => {
    // h = body floor height above chassis top (0..6m), ext = platform extension 0..1
    h = Math.max(0, h);
    const halfL = 2.5;
    const ang = Math.asin(Math.min(0.98, (h * 0.5 + 0.05) / halfL));
    for (const s of v.scissor) { s.arm.rotation.z = s.sgn * ang; s.arm.position.y = h / 2 + 0.05; }
    bodyG.position.set(2.2, 1.12 + h, 0);
    plat.position.x = 3.0 + ext * 1.2 - 1.0 * (1 - ext);
  };
  v.setLift(0, 0);
  return v;
}

// fuel bowser with oval tank, hose reel, deadman handle, walkway with folding handrails.
export function makeFuelTruck() {
  const v = vehicle('fuel', 5.0);
  const g = v.group;
  mesh(box(10.5, 0.35, 2.3), 'darkGrey', 3.2, 0.85, 0, g);
  const cab = new THREE.Group(); cab.position.set(7.6, 0.95, 0); g.add(cab);
  mesh(roundBox(2.0, 1.35, 2.45, 0.2), 'whiteGSE', 0, 0.67, 0, cab);
  mesh(roundBox(1.6, 0.95, 2.35, 0.18), 'glass', 0.1, 1.75, 0, cab);
  mesh(roundBox(1.9, 0.14, 2.45, 0.15), 'whiteGSE', 0, 2.27, 0, cab);
  lights(v, 8.62, 1.35, [-0.95, 0.95]);
  v.seat = new THREE.Vector3(7.5, 1.45, -0.55);
  v.beacon = mesh(cyl(0.08, 0.09, 0.14, 8), 'beacon', 7.4, 3.33, 0, g);
  // tank (elliptical cylinder with domed ends)
  const tank = new THREE.Group(); tank.position.set(2.8, 2.25, 0); g.add(tank);
  const tg = cyl(1.0, 1.0, 7.4, 28); tg.rotateZ(Math.PI / 2); tg.scale(1, 1.0, 1.15);
  const tmat = new THREE.MeshStandardMaterial({ map: canvasTex(512, 128, (x, w, h) => { x.fillStyle = '#e9e9e6'; x.fillRect(0, 0, w, h); x.fillStyle = '#c0161c'; x.fillRect(0, h * 0.62, w, h * 0.1); x.fillStyle = '#1b1b1b'; x.font = 'bold 34px sans-serif'; x.fillText('JET A-1   SKYREACH FUELS', 40, h * 0.45); }), roughness: 0.35, metalness: 0.3 });
  mesh(tg, tmat, 0, 0, 0, tank);
  for (const sx of [-1, 1]) { const d = new THREE.SphereGeometry(1, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2); d.scale(0.35, 1, 1.15); d.rotateZ(-sx * Math.PI / 2); mesh(d, tmat, sx * 3.7, 0, 0, tank); }
  // walkway + rails + manholes
  mesh(box(6.2, 0.05, 0.7), 'steel', 0, 1.02, 0, tank);
  for (let i = 0; i < 3; i++) mesh(cyl(0.25, 0.25, 0.1, 14), 'steelDark', -2 + i * 2, 1.05, 0, tank);
  for (const sz of [-0.38, 0.38]) { const r = mesh(cyl(0.02, 0.02, 6), 'yellowGSE', 0, 1.6, sz, tank); r.rotation.z = Math.PI / 2; for (let i = 0; i < 5; i++) mesh(cyl(0.018, 0.018, 0.58), 'yellowGSE', -2.8 + i * 1.4, 1.32, sz, tank); }
  // rear cabinet + hose reel
  mesh(box(1.4, 1.5, 2.3), 'greyGSE', -1.75, 1.8, 0, g);
  const reel = mesh(cyl(0.6, 0.6, 1.4, 20), 'steelDark', -1.75, 1.8, 0, g); reel.rotation.x = Math.PI / 2;
  const coil = mesh(new THREE.TorusGeometry(0.55, 0.06, 8, 24), 'hose', -1.75, 1.8, 0, g); void coil;
  mesh(box(0.05, 2.2, 0.5), 'steel', -2.46, 1.6, 0.8, g); // ladder
  v.hoseStart = new THREE.Vector3(-1.75, 1.2, 1.15);
  addWheels(v, [[0, -1.0], [0, 1.0], [-1.4, -1.0], [-1.4, 1.0], [v.wb + 2.0, -1.0, 1], [v.wb + 2.0, 1.0, 1]], 0.52, 0.38);
  v.wheels.forEach((w) => { if (w.front) w.g.position.x = 7.2; });
  v.front = 8.65; v.back = -2.5; v.width = 2.5;
  v.hose = null;
  v.setHose = (worldTarget) => {
    if (v.hose) { g.remove(v.hose); v.hose.geometry.dispose(); v.hose = null; }
    if (!worldTarget) return;
    const loc = g.worldToLocal(worldTarget.clone());
    const a = v.hoseStart, mid1 = new THREE.Vector3(a.x - 0.2, 0.15, a.z + 1.2), mid2 = new THREE.Vector3((a.x + loc.x) / 2, 0.12, (a.z + loc.z) / 2 + 0.5), mid3 = new THREE.Vector3(loc.x, Math.max(0.6, loc.y - 1.6), loc.z);
    const curve = new THREE.CatmullRomCurve3([a, mid1, mid2, mid3, loc]);
    v.hose = mesh(new THREE.TubeGeometry(curve, 48, 0.055, 8, false), 'hose', 0, 0, 0, g);
  };
  return v;
}

// self-propelled passenger stairs with canopy and handrails, adjustable height.
export function makeStairs() {
  const v = vehicle('stairs', 3.2);
  const g = v.group;
  mesh(box(6.0, 0.3, 2.0), 'whiteGSE', 1.6, 0.7, 0, g);
  const cab = cabin(g, 1.2, 1.4, 1.7, -0.7, 0.75, 0, 'whiteGSE', { seatX: 0 });
  v.seat = cab.userData.seat.clone(); v.beacon = cab.userData.beacon;
  const fl = new THREE.Group(); g.add(fl); v.flight = fl;
  fl.position.set(0.3, 1.0, 0);
  v.steps = [];
  const N = 18;
  for (let i = 0; i < N; i++) { const s = mesh(box(0.32, 0.04, 1.4), 'steel', 0, 0, 0, fl); v.steps.push(s); }
  v.stringers = [mesh(box(1, 0.22, 0.05), 'whiteGSE', 0, 0, -0.72, fl), mesh(box(1, 0.22, 0.05), 'whiteGSE', 0, 0, 0.72, fl)];
  v.rails = [mesh(cyl(0.025, 0.025, 1), 'chrome', 0, 0, -0.75, fl), mesh(cyl(0.025, 0.025, 1), 'chrome', 0, 0, 0.75, fl)];
  v.posts = [];
  for (let i = 0; i < 6; i++) for (const z of [-0.75, 0.75]) v.posts.push({ m: mesh(cyl(0.02, 0.02, 0.95), 'chrome', 0, 0, z, fl), i: i / 5, z });
  // top platform with canopy
  const top = new THREE.Group(); fl.add(top); v.top = top;
  mesh(box(1.5, 0.08, 1.6), 'steel', 0.75, 0, 0, top);
  for (const z of [-0.8, 0.8]) { mesh(box(1.5, 0.05, 0.04), 'chrome', 0.75, 1.0, z, top); for (const x of [0.05, 1.45]) mesh(cyl(0.025, 0.025, 2.2), 'chrome', x, 1.1, z, top); }
  mesh(roundBox(1.6, 0.08, 1.75, 0.1), 'whiteGSE', 0.75, 2.22, 0, top);
  mesh(box(0.12, 0.2, 1.5), 'rubber', 1.55, 0, 0, top);
  addWheels(v, [[0, -0.85], [0, 0.85], [v.wb, -0.85, 1], [v.wb, 0.85, 1]], 0.38, 0.26);
  v.front = 5.2; v.back = -1.4; v.width = 2.0;
  v.setHeight = (h) => {
    // h = platform floor height above ground
    const rise = Math.max(0.3, h - 1.0), run = 3.2 + rise * 0.15;
    const L = Math.hypot(rise, run), a = Math.atan2(rise, run);
    v.steps.forEach((s, i) => { const t = i / (v.steps.length - 1); s.position.set(t * run, t * rise, 0); });
    for (const s of v.stringers) { s.scale.x = L; s.position.set(run / 2, rise / 2 - 0.08, s.position.z); s.rotation.z = a; }
    for (const r of v.rails) { r.scale.y = L; r.position.set(run / 2, rise / 2 + 0.95, r.position.z); r.rotation.z = -(Math.PI / 2 - a); }
    for (const p of v.posts) p.m.position.set(p.i * run, p.i * rise + 0.47, p.z);
    top.position.set(run, rise, 0);
    v.topFront = run + 1.6 + fl.position.x;
  };
  v.setHeight(2.0);
  return v;
}

export function makeGPU() {
  const v = vehicle('gpu', 1.6);
  const g = v.group;
  mesh(box(2.4, 0.15, 1.3), 'darkGrey', 0.8, 0.45, 0, g);
  mesh(roundBox(2.1, 1.15, 1.2, 0.08), 'yellowGSE', 0.8, 1.1, 0, g);
  for (let i = 0; i < 6; i++) mesh(box(0.05, 0.6, 1.22), 'darkGrey', 0.1 + i * 0.12, 1.15, 0, g);
  mesh(box(0.4, 0.3, 0.02), 'steel', 1.5, 1.2, 0.61, g); // control panel
  const db = mesh(box(1.2, 0.06, 0.06), 'steelDark', 2.4, 0.4, 0, g); void db;
  addWheels(v, [[0, -0.55], [0, 0.55], [v.wb, -0.55, 1], [v.wb, 0.55, 1]], 0.25, 0.16);
  v.front = 3.0; v.back = -0.4; v.width = 1.3;
  v.cableStart = new THREE.Vector3(1.9, 1.0, 0.5);
  v.setCable = (worldTarget) => {
    if (v.cable) { g.remove(v.cable); v.cable.geometry.dispose(); v.cable = null; }
    if (!worldTarget) return;
    const loc = g.worldToLocal(worldTarget.clone());
    const a = v.cableStart;
    const curve = new THREE.CatmullRomCurve3([a, new THREE.Vector3(a.x + 0.4, 0.1, a.z + 0.3), new THREE.Vector3((a.x + loc.x) / 2, 0.08, (a.z + loc.z) / 2), new THREE.Vector3(loc.x, loc.y * 0.4, loc.z), loc]);
    v.cable = mesh(new THREE.TubeGeometry(curve, 40, 0.035, 6, false), 'cable', 0, 0, 0, g);
  };
  return v;
}

// main-deck / lower-deck container loader (K-loader) with two scissor platforms
export function makeCargoLoader() {
  const v = vehicle('loader', 4.0);
  const g = v.group;
  mesh(box(8.0, 0.35, 3.2), 'yellowGSE', 2.0, 0.6, 0, g);
  const cab = cabin(g, 1.1, 1.4, 1.1, -1.5, 0.75, -1.0, 'yellowGSE', {});
  v.seat = cab.userData.seat.clone(); v.beacon = cab.userData.beacon;
  const plat = new THREE.Group(); g.add(plat); v.plat = plat;
  mesh(box(4.0, 0.18, 3.2), 'steelDark', 0, 0, 0, plat);
  for (let i = 0; i < 12; i++) { const rl = mesh(cyl(0.05, 0.05, 3.0, 8), 'steel', -1.8 + i * 0.33, 0.12, 0, plat); rl.rotation.x = Math.PI / 2; }
  mesh(box(0.1, 0.8, 3.2), 'yellowGSE', -2.0, 0.4, 0, plat);
  const bridge = mesh(box(1.4, 0.15, 3.0), 'steel', 2.7, 0, 0, plat); void bridge;
  v.sc = [];
  for (const z of [-1.4, 1.4]) for (const s of [1, -1]) v.sc.push({ m: mesh(box(4.0, 0.14, 0.12), 'steelDark', 0, 0, z, g), s });
  // container on platform
  const ct = new THREE.Group(); plat.add(ct); v.container = ct;
  mesh(new THREE.BoxGeometry(1.53, 1.6, 2.0), 'steel', 0, 0.9, 0, ct);
  mesh(box(1.55, 0.06, 2.02), 'steelDark', 0, 0.1, 0, ct);
  addWheels(v, [[0, -1.3], [0, 1.3], [v.wb, -1.3, 1], [v.wb, 1.3, 1]], 0.4, 0.3);
  v.front = 6.2; v.back = -2.1; v.width = 3.2;
  v.setLift = (h) => {
    h = Math.max(0.8, h);
    plat.position.set(3.4, h, 0);
    const a = Math.asin(Math.min(0.98, (h - 0.8) / 4.0));
    for (const s of v.sc) { s.m.rotation.z = s.s * a; s.m.position.set(3.4, 0.8 + (h - 0.8) / 2, s.m.position.z); }
  };
  v.setLift(1.0);
  return v;
}

export function makeCone() {
  mats();
  const g = new THREE.Group();
  mesh(cyl(0.03, 0.17, 0.72, 14), 'cone', 0, 0.39, 0, g);
  mesh(cyl(0.11, 0.135, 0.12, 14), 'reflect', 0, 0.46, 0, g);
  mesh(box(0.4, 0.04, 0.4), 'cone', 0, 0.02, 0, g);
  return g;
}
export function makeChock() {
  mats();
  const s = new THREE.Shape(); s.moveTo(-0.25, 0); s.lineTo(0.25, 0); s.lineTo(0.12, 0.2); s.lineTo(-0.12, 0.2);
  const ge = new THREE.ExtrudeGeometry(s, { depth: 0.45, bevelEnabled: false }); ge.translate(0, 0, -0.225);
  const g = new THREE.Group();
  mesh(ge, 'yellowGSE', 0, 0, 0, g);
  const rope = mesh(cyl(0.012, 0.012, 0.7), 'rubber', 0, 0.12, 0, g); rope.rotation.x = Math.PI / 2;
  return g;
}

// ---------------------------------------------------------------- ground crew
// Articulated human (≈1.78m): pelvis → spine → chest → neck → head; shoulders → upper arm → forearm → hand;
// hips → thigh → shin → boot. Hi-vis vest with retro-reflective bands, ear defenders, gloves, boots.
export function makeWorker(seed = 0, role = 'ramp') {
  mats();
  const skins = ['skin1', 'skin2', 'skin3'];
  const skin = skins[seed % 3];
  const passenger = role === 'passenger';
  const vest = passenger ? ['casualA', 'casualB', 'casualC'][seed % 3] : (role === 'marshal' || seed % 2 ? 'hivisO' : 'hivisY');
  const root = new THREE.Group(); root.name = 'worker';
  const J = {};
  const cap = (r, l, m, parent, y) => { const o = mesh(new THREE.CapsuleGeometry(r, l, 3, 10), m, 0, y, 0, parent); return o; };
  const hips = new THREE.Group(); hips.position.y = 0.96; root.add(hips); J.hips = hips;
  // pelvis
  const pel = mesh(new THREE.SphereGeometry(0.17, 14, 10), 'navy', 0, 0, 0, hips); pel.scale.set(1.05, 0.7, 0.75);
  const spine = new THREE.Group(); spine.position.y = 0.06; hips.add(spine); J.spine = spine;
  const torso = cap(0.16, 0.26, vest, spine, 0.24); torso.scale.set(1.05, 1, 0.68);
  // under-shirt at waist & collar
  const waist = cap(0.15, 0.06, passenger ? 'trouser' : 'navy', spine, 0.06); waist.scale.set(1.05, 1, 0.7);
  // reflective bands around torso
  if (!passenger) {
    for (const y of [0.16, 0.32]) { const b = mesh(cyl(0.167, 0.167, 0.04, 16, 1, true), 'reflect', 0, y, 0, spine); b.scale.set(1.06, 1, 0.7); }
    // braces (vertical reflective strips)
    for (const sx of [-0.07, 0.07]) mesh(box(0.035, 0.3, 0.24), 'reflect', sx, 0.3, 0, spine);
  }
  const chest = new THREE.Group(); chest.position.y = 0.42; spine.add(chest); J.chest = chest;
  const neck = new THREE.Group(); neck.position.y = 0.06; chest.add(neck); J.neck = neck;
  mesh(cyl(0.05, 0.055, 0.1, 10), skin, 0, 0.03, 0, neck);
  const head = new THREE.Group(); head.position.y = 0.1; neck.add(head); J.head = head;
  const skull = mesh(new THREE.SphereGeometry(0.105, 16, 12), skin, 0, 0.1, 0, head); skull.scale.set(0.92, 1.08, 1.0);
  // face: nose, brow, jaw
  const nose = mesh(new THREE.ConeGeometry(0.018, 0.045, 6), skin, 0.1, 0.09, 0, head); nose.rotation.z = -Math.PI / 2;
  mesh(new THREE.SphereGeometry(0.075, 10, 8), skin, 0.03, 0.04, 0, head).scale.set(1, 0.8, 1.05);
  for (const sz of [-0.035, 0.035]) mesh(new THREE.SphereGeometry(0.011, 6, 5), 'boot', 0.095, 0.12, sz, head);
  // cap / helmet
  if (role === 'inspector') { const h = mesh(new THREE.SphereGeometry(0.12, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), 'helmetW', 0, 0.15, 0, head); h.scale.set(1.05, 0.9, 1.0); mesh(cyl(0.15, 0.15, 0.015, 16), 'helmetW', 0.02, 0.15, 0, head); }
  else if (passenger) { const hair = mesh(new THREE.SphereGeometry(0.11, 14, 9, 0, Math.PI * 2, 0, Math.PI / 2), 'darkGrey', 0, 0.15, 0, head); hair.scale.set(1.03, 0.9, 1.02); }
  else { const h = mesh(new THREE.SphereGeometry(0.112, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), 'navy', 0, 0.15, 0, head); h.scale.set(1, 0.75, 1); const brim = mesh(cyl(0.08, 0.08, 0.012, 12, 1, false, -Math.PI / 2, Math.PI), 'navy', 0.08, 0.15, 0, head); void brim; }
  // Ramp crew use hearing protection; passengers retain ordinary civilian silhouettes.
  if (!passenger) {
    const band = mesh(new THREE.TorusGeometry(0.115, 0.012, 6, 16, Math.PI), 'darkGrey', 0, 0.1, 0, head); band.rotation.y = Math.PI / 2;
    for (const sz of [-1, 1]) { const c = mesh(cyl(0.045, 0.045, 0.045, 12), 'earDef', 0, 0.1, sz * 0.11, head); c.rotation.x = Math.PI / 2; }
  }
  // arms
  for (const s of ['L', 'R']) {
    const sz = s === 'L' ? -1 : 1;
    const sh = new THREE.Group(); sh.position.set(0, -0.02, sz * 0.2); chest.add(sh); J['sh' + s] = sh;
    mesh(new THREE.SphereGeometry(0.065, 10, 8), vest, 0, 0, 0, sh);
    const ua = cap(0.05, 0.22, vest, sh, -0.15); void ua;
    if (!passenger) { const rb = mesh(cyl(0.054, 0.054, 0.035, 10, 1, true), 'reflect', 0, -0.2, 0, sh); void rb; }
    const el = new THREE.Group(); el.position.y = -0.3; sh.add(el); J['el' + s] = el;
    cap(0.042, 0.2, 'navy', el, -0.13);
    const hand = new THREE.Group(); hand.position.y = -0.28; el.add(hand); J['hand' + s] = hand;
    const palm = mesh(new THREE.SphereGeometry(0.045, 10, 8), 'glove', 0, -0.04, 0, hand); palm.scale.set(0.7, 1.15, 0.45);
    const th = mesh(new THREE.CapsuleGeometry(0.014, 0.04, 2, 6), 'glove', 0.03, -0.02, -sz * 0.02, hand); th.rotation.z = 0.6;
  }
  // legs
  for (const s of ['L', 'R']) {
    const sz = s === 'L' ? -1 : 1;
    const hp = new THREE.Group(); hp.position.set(0, -0.05, sz * 0.095); hips.add(hp); J['hip' + s] = hp;
    const th = cap(0.075, 0.32, 'navy', hp, -0.22); th.scale.set(1, 1, 0.95);
    const kn = new THREE.Group(); kn.position.y = -0.45; hp.add(kn); J['kn' + s] = kn;
    cap(0.058, 0.32, 'navy', kn, -0.2);
    for (const y of [-0.2, -0.27]) mesh(cyl(0.062, 0.062, 0.03, 10, 1, true), 'reflect', 0, y, 0, kn);
    const an = new THREE.Group(); an.position.y = -0.42; kn.add(an); J['an' + s] = an;
    const boot = mesh(roundBox(0.27, 0.1, 0.11, 0.04), 'boot', 0.05, -0.04, 0, an); void boot;
    mesh(box(0.28, 0.025, 0.115), 'rubber', 0.05, -0.085, 0, an);
  }
  // equipment by role
  if (role === 'marshal' || role === 'wingwalker') {
    for (const s of ['L', 'R']) { const w = mesh(cyl(0.025, 0.03, 0.42, 8), 'cone', 0, -0.25, 0, J['hand' + s]); w.material = M.beacon; J['wand' + s] = w; }
  }
  if (role === 'inspector') { const fl = mesh(cyl(0.02, 0.025, 0.2, 8), 'darkGrey', 0.05, -0.08, 0, J.handR); fl.rotation.z = -Math.PI / 2; J.torch = fl; }
  if (role === 'headset') { const cable = mesh(cyl(0.006, 0.006, 1.2, 4), 'cable', 0, -0.5, 0.1, J.head); void cable; }
  root.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = false; } });
  return { root, J, role, phase: Math.random() * 10, anim: 'idle', blend: 0 };
}

// pose a worker. kinds: idle, walk, carry, lift, sit, inspect, marshal, kneel, wave, push, look
export function poseWorker(w, kind, t, speed = 1.4) {
  const J = w.J;
  const z = (o, v) => { o.rotation.z = v; }, x = (o, v) => { o.rotation.x = v; };
  // reset
  for (const k in J) if (J[k].isObject3D && J[k] !== J.hips) J[k].rotation.set(0, 0, 0);
  J.hips.position.y = 0.96; J.hips.rotation.set(0, 0, 0);
  const s = Math.sin, c = Math.cos;
  // rotation.z positive = swing forward (+X) for limbs hanging -Y
  if (kind === 'walk' || kind === 'carry' || kind === 'push') {
    const f = t * speed * 4.2; const amp = Math.min(0.55, 0.3 + speed * 0.12);
    z(J.hipL, s(f) * amp); z(J.hipR, -s(f) * amp);
    z(J.knL, -Math.max(0, -c(f)) * 0.9 - 0.08); z(J.knR, -Math.max(0, c(f)) * 0.9 - 0.08);
    z(J.anL, Math.max(0, s(f)) * 0.25); z(J.anR, Math.max(0, -s(f)) * 0.25);
    J.hips.position.y = 0.96 - Math.abs(s(f)) * 0.03 + 0.015;
    J.hips.rotation.y = s(f) * 0.08; J.spine.rotation.y = -s(f) * 0.12;
    if (kind === 'walk') { z(J.shL, -s(f) * amp * 0.8); z(J.shR, s(f) * amp * 0.8); z(J.elL, 0.25 + Math.max(0, -s(f)) * 0.3); z(J.elR, 0.25 + Math.max(0, s(f)) * 0.3); }
    else if (kind === 'carry') { z(J.shL, 0.55); z(J.shR, 0.55); z(J.elL, 1.0); z(J.elR, 1.0); J.shL.rotation.x = 0.25; J.shR.rotation.x = -0.25; }
    else { z(J.shL, 1.2); z(J.shR, 1.2); z(J.elL, 0.3); z(J.elR, 0.3); z(J.spine, -0.25); }
  } else if (kind === 'lift') {
    // bend, grab, lift and swing a bag (period 2.4s)
    const p = (t % 2.4) / 2.4; const bend = p < 0.5 ? Math.sin(p * Math.PI * 2) : 0;
    z(J.spine, -bend * 0.8); z(J.hipL, bend * 0.6); z(J.hipR, bend * 0.6); z(J.knL, -bend * 0.9); z(J.knR, -bend * 0.9);
    J.hips.position.y = 0.96 - bend * 0.18;
    const arm = p < 0.5 ? 0.3 + bend * 0.8 : 0.9 + Math.sin((p - 0.5) * Math.PI * 2) * 0.7;
    z(J.shL, arm); z(J.shR, arm); z(J.elL, 0.6); z(J.elR, 0.6);
    J.spine.rotation.y = p > 0.5 ? Math.sin((p - 0.5) * Math.PI * 2) * 0.6 : 0;
  } else if (kind === 'sit') {
    z(J.hipL, 1.45); z(J.hipR, 1.45); z(J.knL, -1.45); z(J.knR, -1.45); z(J.anL, 0.1); z(J.anR, 0.1);
    z(J.shL, 0.75); z(J.shR, 0.75); z(J.elL, 0.7); z(J.elR, 0.7);
    J.hips.position.y = 0.0;
  } else if (kind === 'inspect') {
    // look up at aircraft, sweep torch
    J.neck.rotation.z = 0.35 + s(t * 0.7) * 0.1; J.head.rotation.y = s(t * 0.5) * 0.5;
    z(J.shR, 1.9 + s(t * 0.8) * 0.2); z(J.elR, 0.2); J.shR.rotation.x = -0.1;
    z(J.shL, 0.15); z(J.elL, 0.2);
    z(J.hipL, 0.05); z(J.hipR, -0.05);
  } else if (kind === 'marshal' || kind === 'wave') {
    const a = s(t * 3.0);
    z(J.shL, 0); z(J.shR, 0);
    J.shL.rotation.x = -(2.6 + a * 0.35); J.shR.rotation.x = 2.6 + a * 0.35;
    z(J.elL, 0.5); z(J.elR, 0.5);
    if (kind === 'wave') { J.shL.rotation.x = -0.1; z(J.shR, 2.8); J.shR.rotation.x = 0.3 + a * 0.4; }
  } else if (kind === 'wingwalk') {
    const f = t * speed * 4.2;
    z(J.hipL, s(f) * 0.35); z(J.hipR, -s(f) * 0.35); z(J.knL, -Math.max(0, -c(f)) * 0.7); z(J.knR, -Math.max(0, c(f)) * 0.7);
    J.shR.rotation.x = 1.55; z(J.elR, 0.2); J.shL.rotation.x = -0.2;
  } else if (kind === 'kneel') {
    z(J.hipL, 1.4); z(J.knL, -1.5); z(J.hipR, -0.1); z(J.knR, -1.6); J.hips.position.y = 0.5;
    z(J.spine, -0.4); z(J.shL, 1.0); z(J.shR, 1.0); z(J.elL, 0.4); z(J.elR, 0.4);
  } else if (kind === 'talk') {
    J.neck.rotation.z = 0.25; z(J.shL, 0.2); J.shR.rotation.x = 0; z(J.shR, 0.3); z(J.elR, 1.9); J.head.rotation.y = s(t * 0.4) * 0.2;
  } else {
    // idle: breathe, weight shift
    J.spine.rotation.z = s(t * 1.3) * 0.015; J.head.rotation.y = s(t * 0.23 + w.phase) * 0.4;
    z(J.shL, 0.05); z(J.shR, 0.05); z(J.elL, 0.15); z(J.elR, 0.15);
    J.shL.rotation.x = -0.12; J.shR.rotation.x = 0.12;
    z(J.hipL, 0.03); z(J.hipR, -0.04);
  }
}

// ---------------------------------------------------------------- passenger boarding bridge
// Apron-drive bridge: fixed link → rotunda (rotating) → three telescoping tunnels → drive column with
// hydraulic lift legs and steerable twin-wheel bogie → rotating cab with bellows canopy, bumper and
// auto-leveller. Origin at the rotunda centre on the ground. Exposed parameters (set via pose()):
// yaw (rad, world-relative to bridge root +X), length (m, rotunda pivot to cab pivot), floorH (m at cab),
// cabYaw (rad relative to tunnel), canopy 0..1.
function windowTex(w, h, rows = 1) {
  return canvasTex(512, 128, (x, W, H) => {
    x.fillStyle = '#c7cacd'; x.fillRect(0, 0, W, H);
    // corrugation
    for (let i = 0; i < W; i += 6) { x.fillStyle = i % 12 ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.08)'; x.fillRect(i, 0, 3, H); }
    // glazing band
    x.fillStyle = '#26323d'; x.fillRect(0, H * 0.28, W, H * 0.36);
    x.fillStyle = 'rgba(255,255,255,0.18)'; x.fillRect(0, H * 0.3, W, H * 0.05);
    x.fillStyle = '#9fa4a9'; for (let i = 0; i < W; i += W / 8) x.fillRect(i, H * 0.28, 5, H * 0.36);
    x.fillStyle = '#9da2a7'; x.fillRect(0, H - 6, W, 6); x.fillRect(0, 0, W, 4);
    void rows;
  });
}
export function makeJetbridge(opts = {}) {
  mats();
  const root = new THREE.Group(); root.name = 'jetbridge';
  const floorR = opts.floorH || 4.6; // rotunda floor height
  const P = { root, floorR };
  if (!M.bridgeSide) { const t = windowTex(); t.wrapS = THREE.RepeatWrapping; M.bridgeSide = new THREE.MeshStandardMaterial({ map: t, roughness: 0.45, metalness: 0.3 }); }
  // fixed link to terminal (along -X from rotunda toward terminal face), length opts.link
  const link = opts.link || 4;
  const fl = new THREE.Group(); root.add(fl);
  mesh(box(link, 2.9, 2.7), M.bridgeSide, -link / 2 - 1.5, floorR + 1.45, 0, fl);
  mesh(box(link, 0.15, 2.9), 'bridgeRoof', -link / 2 - 1.5, floorR + 2.95, 0, fl);
  for (const s of [-1, 1]) mesh(box(0.35, floorR, 0.35), 'bridgeRoof', -link - 1.2, floorR / 2, s * 1.1, fl);
  // rotunda column + drum
  mesh(cyl(0.55, 0.65, floorR, 16), 'bridgeRoof', 0, floorR / 2, 0, root);
  mesh(cyl(1.4, 1.4, 0.3, 20), 'steelDark', 0, 0.15, 0, root); // foundation
  const rot = new THREE.Group(); rot.position.y = floorR; root.add(rot); P.rot = rot;
  mesh(cyl(2.3, 2.3, 3.0, 28), 'bridgeWall', 0, 1.5, 0, rot);
  mesh(cyl(2.36, 2.36, 0.9, 28, 1, true), 'glass', 0, 1.6, 0, rot);
  mesh(cyl(2.45, 2.45, 0.2, 28), 'bridgeRoof', 0, 3.05, 0, rot);
  mesh(cyl(2.2, 2.2, 0.15, 28), 'bridgeFloor', 0, -0.05, 0, rot);
  // gate sign on rotunda
  if (opts.label) {
    const t = canvasTex(256, 96, (x, w, h) => { x.fillStyle = '#1a2533'; x.fillRect(0, 0, w, h); x.fillStyle = '#ffd200'; x.font = 'bold 64px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(opts.label, w / 2, h / 2 + 4); });
    const sgn = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.6), new THREE.MeshBasicMaterial({ map: t, toneMapped: false }));
    sgn.position.set(0, floorR + 3.5, 0); root.add(sgn); P.sign = sgn;
  }
  // tunnels (pivot at rotunda edge, x from 0 = rotunda center)
  const tun = new THREE.Group(); tun.position.y = floorR; root.add(tun); P.tun = tun;
  const pitchG = new THREE.Group(); tun.add(pitchG); P.pitch = pitchG;
  const mkTunnel = (len, w, h, name) => {
    const g = new THREE.Group(); g.name = name; pitchG.add(g);
    // side walls (with window band texture), roof (ribbed), floor; open ends
    for (const s of [-1, 1]) { const sw = mesh(box(len, h, 0.08), M.bridgeSide, len / 2, h / 2, s * w / 2, g); void sw; }
    mesh(box(len, 0.12, w + 0.12), 'bridgeRoof', len / 2, h + 0.06, 0, g);
    const ribs = []; for (let i = 0; i <= Math.floor(len / 1.5); i++) { const r = box(0.08, 0.08, w + 0.16); r.translate(i * 1.5 + 0.1, h + 0.14, 0); ribs.push(r); }
    mesh(mergeGeometries(ribs), 'steelDark', 0, 0, 0, g);
    mesh(box(len, 0.2, w), 'bridgeFloor', len / 2, 0.0, 0, g);
    mesh(box(len, 0.03, w - 0.3), 'carpet', len / 2, 0.11, 0, g);
    // underside beams
    for (const s of [-1, 1]) mesh(box(len, 0.25, 0.12), 'steelDark', len / 2, -0.2, s * (w / 2 - 0.1), g);
    // interior lights strip
    mesh(box(len * 0.9, 0.03, 0.15), 'lightW', len / 2, h - 0.05, 0, g);
    return g;
  };
  P.tA = mkTunnel(13.0, 3.1, 3.0, 'A');
  P.tB = mkTunnel(13.5, 2.86, 2.8, 'B');
  P.tC = mkTunnel(12.0, 2.62, 2.6, 'C');
  P.tA.position.x = 1.8;
  // drive column attached under tunnel C (position updated each pose)
  const drive = new THREE.Group(); root.add(drive); P.drive = drive;
  const yoke = mesh(box(0.6, 0.5, 3.4), 'steelDark', 0, 0, 0, drive); P.yoke = yoke;
  P.legs = [];
  for (const s of [-1, 1]) {
    const outer = mesh(box(0.42, 1, 0.42), 'bridgeRoof', 0, 0, s * 1.45, drive);
    const inner = mesh(box(0.3, 1, 0.3), 'chrome', 0, 0, s * 1.45, drive);
    P.legs.push({ outer, inner, s });
  }
  const bogie = new THREE.Group(); drive.add(bogie); P.bogie = bogie;
  mesh(box(1.0, 0.45, 3.4), 'bridgeRoof', 0, 0.75, 0, bogie);
  mesh(box(0.6, 0.6, 0.9), 'steelDark', 0.3, 1.05, 0, bogie); // drive motor housing
  P.bwheels = [];
  for (const s of [-1, 1]) { const w = makeWheel(0.52, 0.42, 'steel'); w.position.set(0, 0.52, s * 1.35); bogie.add(w); P.bwheels.push(w); }
  // cab
  const cab = new THREE.Group(); pitchG.add(cab); P.cab = cab;
  const cabLevel = new THREE.Group(); cab.add(cabLevel); P.cabLevel = cabLevel;
  const CW = 3.4, CL = 3.0, CH = 2.7;
  mesh(box(CL, 0.22, CW), 'bridgeFloor', CL / 2, 0, 0, cabLevel);
  for (const s of [-1, 1]) mesh(box(CL, CH, 0.08), M.bridgeSide, CL / 2, CH / 2, s * CW / 2, cabLevel);
  mesh(box(CL + 0.2, 0.14, CW + 0.2), 'bridgeRoof', CL / 2, CH + 0.07, 0, cabLevel);
  mesh(box(0.1, CH * 0.4, CW * 0.8), 'glass', CL - 0.05, CH * 0.7, 0, cabLevel);
  // operator console with joystick + screen
  const con = mesh(box(0.6, 1.0, 0.8), 'darkGrey', CL - 0.5, 0.6, CW / 2 - 0.55, cabLevel); void con;
  mesh(box(0.02, 0.25, 0.35), 'glass', CL - 0.79, 1.15, CW / 2 - 0.55, cabLevel);
  mesh(cyl(0.02, 0.02, 0.2), 'rubber', CL - 0.55, 1.2, CW / 2 - 0.4, cabLevel);
  // bellows canopy (accordion frames) + bumper + auto-leveller wheel
  const canopy = new THREE.Group(); canopy.position.x = CL; cabLevel.add(canopy); P.canopy = canopy;
  P.folds = [];
  for (let i = 0; i < 7; i++) {
    const f = new THREE.Group(); canopy.add(f);
    mesh(box(0.06, 0.08, CW * 0.86), 'bellows', 0, CH - 0.05, 0, f);
    for (const s of [-1, 1]) mesh(box(0.06, CH * 0.95, 0.08), 'bellows', 0, CH * 0.5, s * CW * 0.43, f);
    P.folds.push(f);
  }
  P.canopyCloth = mesh(box(1, CH * 0.96, CW * 0.86), 'bellows', 0.5, CH * 0.5, 0, canopy); P.canopyCloth.material = new THREE.MeshStandardMaterial({ color: 0x232325, roughness: 1, transparent: true, opacity: 0.92 });
  P.bumper = mesh(box(0.18, 0.18, CW * 0.7), 'rubber', 0, 0.12, 0, canopy);
  const lev = makeWheel(0.13, 0.08); lev.position.set(0.2, -0.05, CW * 0.3); canopy.add(lev);
  // cab service stair (down to apron, attached to cab side)
  const st = new THREE.Group(); cabLevel.add(st); P.stair = st;
  // rotating beacon on cab roof
  P.lamp = mesh(cyl(0.12, 0.12, 0.2, 10), 'beacon', CL * 0.3, CH + 0.25, 0, cabLevel);
  P.CL = CL; P.CW = CW;
  // state
  P.state = { yaw: opts.parkYaw || 0, length: 17, floorH: floorR - 0.4, cabYaw: 0, canopy: 0 };
  P._lastBogie = null;
  P.pose = (s) => poseBridge(P, s);
  P.pose(P.state);
  root.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return P;
}
const _v = new THREE.Vector3();
function poseBridge(P, s) {
  const L = Math.max(16, Math.min(36, s.length));
  const dy = s.floorH - P.floorR;
  const pitch = Math.atan2(dy, L);
  P.tun.rotation.y = -s.yaw; // root-local yaw (positive = toward -Z... we use -yaw so +yaw rotates toward +Z)
  P.rot.rotation.y = -s.yaw;
  P.pitch.rotation.z = pitch;
  const along = L / Math.cos(pitch);
  // telescoping sections
  const centerB = (13 + along - 12) / 2 + 1.8 * 0.5;
  P.tB.position.set(Math.max(2.0, centerB - 6.75), 0.1, 0);
  P.tC.position.set(along - 12.0, 0.2, 0);
  // cab at end, level floor, rotated by cabYaw
  P.cab.position.set(along, 0.2, 0);
  P.cab.rotation.set(0, -s.cabYaw, 0);
  P.cabLevel.rotation.z = -pitch;
  // canopy extension
  const ext = s.canopy;
  P.folds.forEach((f, i) => { f.position.x = (i / (P.folds.length - 1)) * (0.25 + ext * 0.85); });
  P.canopyCloth.scale.x = 0.25 + ext * 0.85; P.canopyCloth.position.x = (0.25 + ext * 0.85) / 2;
  P.bumper.position.x = 0.25 + ext * 0.85;
  // drive column under tunnel C, 3.5m behind tunnel end
  const dx = along - 4.0;
  const local = _v.set(dx * Math.cos(pitch), P.floorR + dx * Math.sin(pitch) - 0.35, 0);
  local.applyAxisAngle(new THREE.Vector3(0, 1, 0), -s.yaw);
  P.drive.position.set(local.x, 0, local.z);
  P.drive.rotation.y = -s.yaw;
  const topY = local.y;
  P.yoke.position.y = topY;
  const bogieTop = 1.0;
  for (const l of P.legs) {
    const outerLen = Math.min(2.2, topY - bogieTop - 0.3);
    l.outer.scale.y = Math.max(0.3, outerLen); l.outer.position.y = topY - outerLen / 2;
    const innerLen = Math.max(0.3, topY - bogieTop - outerLen * 0.6);
    l.inner.scale.y = innerLen; l.inner.position.y = bogieTop + innerLen / 2;
  }
  // bogie steering + wheel roll from displacement of drive point (in root frame)
  const pNow = new THREE.Vector2(local.x, local.z);
  if (P._lastBogie) {
    const d = pNow.clone().sub(P._lastBogie); const dist = d.length();
    if (dist > 0.002) {
      const ang = Math.atan2(-d.y, d.x); // root-frame yaw of motion
      let rel = ang - (-P.drive.rotation.y);
      while (rel > Math.PI / 2) rel -= Math.PI; while (rel < -Math.PI / 2) rel += Math.PI;
      P.bogie.rotation.y = rel;
      for (const w of P.bwheels) w.userData.spin.rotation.z -= dist / 0.52 * Math.sign(Math.cos(ang - (-P.drive.rotation.y) - rel) || 1);
    }
  }
  P._lastBogie = pNow;
  P.state = { ...s, length: L };
}


// Airport shuttle bus: articulated passenger-door side, panoramic glazing, destination sign and working apron lights.
export function makePassengerBus() {
  const v = vehicle('passengerBus', 5.1);
  const g = v.group;
  const L = 11.8, W = 2.85, H = 3.25;
  mesh(box(L, 0.24, W), 'darkGrey', 0, 0.5, 0, g);
  mesh(roundBox(L - 0.65, H - 0.45, W, 0.32), 'whiteGSE', 0, 2.0, 0, g);
  mesh(box(L - 0.9, 0.28, W + 0.035), 'blueGSE', -0.05, 1.32, 0, g);
  mesh(box(L - 1.15, 0.08, W + 0.045), 'whiteGSE', -0.08, 1.06, 0, g);
  // Panoramic, separated passenger windows along both sides.
  for (const side of [-1, 1]) {
    for (let i = 0; i < 8; i++) {
      const x = -4.45 + i * 1.08;
      mesh(roundBox(0.78, 0.92, 0.035, 0.06), 'glass', x, 2.2, side * (W / 2 + 0.012), g);
      mesh(box(0.025, 0.98, 0.04), 'steelDark', x + 0.42, 2.2, side * (W / 2 + 0.02), g);
    }
    // passenger doors at the forward quarter
    mesh(box(0.9, 1.9, 0.045), 'glass', 3.55, 1.65, side * (W / 2 + 0.025), g);
    mesh(box(0.035, 1.95, 0.06), 'steel', 3.08, 1.65, side * (W / 2 + 0.04), g);
    for (let k = 0; k < 3; k++) mesh(box(0.08, 0.035, 0.08), 'yellowGSE', 3.18 + k * 0.26, 0.58, side * (W / 2 + 0.05), g);
  }
  // Windscreen, destination display, mirrors and roof equipment.
  mesh(roundBox(1.65, 1.0, 0.08, 0.08), 'glass', 5.92, 2.25, 0, g);
  mesh(box(1.35, 0.22, 0.08), 'darkGrey', 5.75, 2.9, 0, g);
  mesh(box(1.2, 0.07, 0.035), 'yellowGSE', 5.72, 2.91, 0.055, g);
  mesh(box(0.9, 0.12, 1.15), 'whiteGSE', -4.9, 3.28, 0, g);
  for (const side of [-1, 1]) {
    const mirror = mesh(box(0.32, 0.08, 0.055), 'darkGrey', 5.3, 2.45, side * 1.62, g);
    mirror.rotation.y = side * 0.12;
  }
  lights(v, 5.95, 1.2, [-0.92, 0.92]);
  lights(v, -5.95, 1.35, [-0.92, 0.92], 'lightR');
  v.seat = new THREE.Vector3(4.7, 2.25, -0.55);
  v.beacon = mesh(cyl(0.08, 0.08, 0.12, 10), 'beacon', -4.95, 3.38, 0, g);
  addWheels(v, [[-3.4, -1.12], [-3.4, 1.12], [4.0, -1.12, 1], [4.0, 1.12, 1]], 0.55, 0.28);
  v.front = L / 2 + 0.2; v.back = -L / 2 - 0.2; v.width = W;
  return v;
}

// Elevated de-icing truck with insulated fluid tank, stabilised base and articulated spray boom.
export function makeDeiceTruck() {
  const v = vehicle('deice', 4.8);
  const g = v.group;
  mesh(box(8.6, 0.35, 2.45), 'darkGrey', 1.7, 0.75, 0, g);
  const cab = new THREE.Group(); cab.position.set(4.7, 0.85, 0); g.add(cab);
  mesh(roundBox(2.0, 1.42, 2.35, 0.18), 'yellowGSE', 0.15, 0.72, 0, cab);
  mesh(roundBox(1.7, 0.92, 2.25, 0.12), 'glass', 0.2, 1.65, 0, cab);
  mesh(box(1.75, 0.12, 2.4), 'yellowGSE', 0.12, 2.18, 0, cab);
  lights(v, 5.7, 1.35, [-0.9, 0.9]);
  v.seat = new THREE.Vector3(4.5, 1.5, -0.45);
  v.beacon = mesh(cyl(0.09, 0.09, 0.15, 10), 'beacon', 4.6, 3.05, 0, g);
  // Twin insulated tanks and visible rear pump cabinets.
  for (const z of [-0.65, 0.65]) {
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.78, 0.78, 4.2, 24), new THREE.MeshStandardMaterial({ color: z < 0 ? 0x2b8d65 : 0xc68b24, roughness: 0.48, metalness: 0.18 }));
    tank.rotation.z = Math.PI / 2; tank.position.set(0.65, 1.72, z); tank.scale.y = 1.05; g.add(tank);
    mesh(cyl(0.79, 0.79, 0.12, 20), 'steel', -1.48, 1.72, z, g).rotation.z = Math.PI / 2;
    mesh(cyl(0.79, 0.79, 0.12, 20), 'steel', 2.78, 1.72, z, g).rotation.z = Math.PI / 2;
  }
  mesh(roundBox(1.2, 1.45, 2.3, 0.12), 'greyGSE', -3.0, 1.15, 0, g);
  for (let i = 0; i < 5; i++) mesh(box(0.035, 0.72, 0.08), 'steelDark', -3.48, 0.9 + i * 0.14, -0.72, g);
  // Insulated telescopic boom: pivot, lower arm, upper arm and spray head.
  const boom = new THREE.Group(); boom.position.set(-2.1, 2.05, 0); g.add(boom); v.boom = boom;
  const baseArm = mesh(box(0.2, 4.0, 0.2), 'yellowGSE', -0.25, 1.7, 0, boom); baseArm.rotation.z = -0.72;
  const upper = new THREE.Group(); upper.position.set(-1.55, 2.98, 0); boom.add(upper); v.boomUpper = upper;
  const arm2 = mesh(box(0.15, 3.2, 0.15), 'yellowGSE', -0.25, 1.38, 0, upper); arm2.rotation.z = -0.72;
  const basket = new THREE.Group(); basket.position.set(-1.35, 2.85, 0); upper.add(basket); v.basket = basket;
  mesh(box(1.1, 0.12, 1.0), 'steel', 0, 0, 0, basket);
  for (const x of [-0.5, 0.5]) for (const z of [-0.45, 0.45]) mesh(box(0.04, 0.7, 0.04), 'yellowGSE', x, 0.35, z, basket);
  v.nozzle = mesh(cyl(0.07, 0.04, 0.45, 10), 'steelDark', -0.55, 0.4, 0, basket);
  v.nozzle.rotation.z = Math.PI / 2;
  v.sprayOrigin = new THREE.Vector3(-0.8, 0.55, 0);
  addWheels(v, [[-2.4, -1.0], [-2.4, 1.0], [3.0, -1.0, 1], [3.0, 1.0, 1]], 0.48, 0.34);
  v.front = 5.8; v.back = -4.5; v.width = 2.6;
  return v;
}
