import * as THREE from 'three';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const mat = (color, metalness = 0.2, roughness = 0.55) =>
  new THREE.MeshStandardMaterial({ color, metalness, roughness, side: THREE.DoubleSide });

function addMesh(root, geometry, material, name, position = null) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  if (position) mesh.position.copy(position);
  root.add(mesh);
  return mesh;
}

function planformGeometry(hi) {
  // Full blended F-22 planform, drawn as one continuous upper/lower lifting-body shell.
  const outline = [
    [9.45, 0], [6.15, -0.82], [3.65, -2.0], [0.55, -6.78],
    [-3.75, -6.78], [-1.55, -3.0], [-6.95, -1.58], [-9.35, -1.12],
    [-8.55, 0], [-9.35, 1.12], [-6.95, 1.58], [-1.55, 3.0],
    [-3.75, 6.78], [0.55, 6.78], [3.65, 2.0], [6.15, 0.82]
  ];
  const shape = new THREE.Shape();
  outline.forEach(([x, z], i) => {
    const y = -z;
    if (i === 0) shape.moveTo(x, y); else shape.lineTo(x, y);
  });
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: 0.34, bevelEnabled: true, bevelSegments: hi ? 3 : 1,
    steps: 1, bevelSize: hi ? 0.11 : 0.045, bevelThickness: hi ? 0.12 : 0.05,
    curveSegments: hi ? 8 : 3
  });
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, -0.17, 0);
  geometry.computeVertexNormals();
  return geometry;
}

function addFin(root, side, material, hi) {
  const shape = new THREE.Shape();
  shape.moveTo(1.15, 0.0);
  shape.lineTo(0.25, 2.45);
  shape.lineTo(-2.25, 2.05);
  shape.lineTo(-1.05, 0.0);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: hi ? 0.16 : 0.12, bevelEnabled: true,
    bevelSegments: hi ? 2 : 1, bevelSize: 0.035, bevelThickness: 0.035
  });
  // Local shape Y is height; extrusion becomes aircraft Z thickness.
  geo.translate(0, 0, -geo.parameters.options.depth / 2);
  const fin = addMesh(root, geo, material, side < 0 ? 'f22-fin-left' : 'f22-fin-right');
  fin.position.set(-6.35, 0.72, side * 2.15);
  fin.rotation.x = side * -24 * Math.PI / 180;
  fin.rotation.z = -9 * Math.PI / 180;
  return fin;
}

function addGear(root, kind, x, z, side, gearMat, tireMat, hi) {
  const group = new THREE.Group();
  group.name = kind === 'nose' ? 'gearNose' : 'gearMain';
  group.position.set(x, -0.05, z);
  root.add(group);
  const piston = new THREE.Group();
  piston.position.y = -0.12;
  group.add(piston);
  const strut = addMesh(piston, new THREE.CylinderGeometry(0.055, 0.075, 0.78, hi ? 12 : 8), gearMat,
    'f22-gear-strut', V(0, -0.39, 0));
  const wheelGroup = new THREE.Group();
  wheelGroup.position.set(0, -0.86, 0);
  piston.add(wheelGroup);
  const wheels = [];
  const count = kind === 'nose' ? 1 : 2;
  for (let i = 0; i < count; i++) {
    const wheel = addMesh(wheelGroup, new THREE.CylinderGeometry(kind === 'nose' ? 0.23 : 0.31, kind === 'nose' ? 0.23 : 0.31, 0.14, hi ? 24 : 12), tireMat,
      'f22-wheel', V(0, 0, (i - (count - 1) / 2) * 0.19));
    wheel.rotation.x = Math.PI / 2;
    wheels.push(wheel);
  }
  return { kind, side, group, piston, wheels, len: 0.86, baseY: piston.position.y };
}

export function buildF22(t, airline, hi) {
  const root = new THREE.Group();
  root.name = 'F22';
  const skin = mat(0x59616a, 0.58, 0.48);
  const upper = mat(0x68717a, 0.62, 0.42);
  const underside = mat(0x3c444d, 0.52, 0.55);
  const dark = mat(0x171d23, 0.42, 0.62);
  const canopyMat = new THREE.MeshPhysicalMaterial({
    color: 0x6f9aa8, metalness: 0.48, roughness: 0.12,
    transparent: true, opacity: 0.62, clearcoat: 1, clearcoatRoughness: 0.08
  });
  const metal = mat(0x9aa1a7, 0.88, 0.28);
  const tire = mat(0x111315, 0.02, 0.94);

  addMesh(root, planformGeometry(hi), skin, 'f22-integrated-planform');
  // Subtle upper spine and broad lifting-body shoulders.
  const spine = new THREE.SphereGeometry(1, hi ? 40 : 18, hi ? 22 : 10);
  spine.scale(6.0, 0.52, 1.72);
  spine.translate(0.15, 0.20, 0);
  addMesh(root, spine, upper, 'f22-dorsal-spine');
  const belly = new THREE.SphereGeometry(1, hi ? 36 : 16, hi ? 18 : 8);
  belly.scale(5.0, 0.34, 1.55);
  belly.translate(-0.25, -0.22, 0);
  addMesh(root, belly, underside, 'f22-belly-blend');

  // Forward cockpit canopy and dark windscreen surround.
  const canopyFrame = new THREE.SphereGeometry(1, hi ? 36 : 18, hi ? 24 : 12);
  canopyFrame.scale(2.05, 0.77, 0.91);
  canopyFrame.translate(4.65, 0.91, 0);
  addMesh(root, canopyFrame, dark, 'f22-canopy-frame');
  const canopy = new THREE.SphereGeometry(1, hi ? 48 : 20, hi ? 28 : 12, 0, Math.PI * 2, 0, Math.PI * 0.53);
  canopy.scale(1.94, 0.74, 0.84);
  canopy.translate(4.68, 0.98, 0);
  addMesh(root, canopy, canopyMat, 'f22-canopy-glass');

  // Faceted side inlets, recessed dark intake mouths and splitter shoulders.
  for (const side of [-1, 1]) {
    const inlet = new THREE.BoxGeometry(2.5, 0.72, 0.22, hi ? 3 : 1, 1, 1);
    const im = addMesh(root, inlet, dark, 'f22-inlet-mouth', V(1.1, -0.04, side * 2.12));
    im.rotation.y = side * -0.18;
    const shoulder = new THREE.BoxGeometry(3.25, 0.22, 1.35, hi ? 4 : 1, 1, 2);
    const sm = addMesh(root, shoulder, upper, 'f22-inlet-shoulder', V(0.35, 0.02, side * 2.3));
    sm.rotation.y = side * -0.17;
    // Small inlet splitter lip.
    const lip = new THREE.BoxGeometry(2.35, 0.10, 0.12);
    const lm = addMesh(root, lip, metal, 'f22-inlet-lip', V(1.05, 0.31, side * 2.18));
    lm.rotation.y = side * -0.18;
  }

  // Twin outward-canted all-moving vertical tails.
  addFin(root, -1, upper, hi);
  addFin(root, 1, upper, hi);
  // Twin engine fairings and faceted, petalled exhaust nozzles.
  const engines = [];
  for (const side of [-1, 1]) {
    const nacelle = new THREE.SphereGeometry(1, hi ? 28 : 14, hi ? 16 : 8);
    nacelle.scale(2.65, 0.56, 0.72);
    nacelle.translate(-5.55, -0.02, side * 1.13);
    addMesh(root, nacelle, underside, 'f22-engine-fairing');
    const nozzleGroup = new THREE.Group();
    nozzleGroup.position.set(-8.0, 0.02, side * 1.18);
    root.add(nozzleGroup);
    const nozzle = new THREE.CylinderGeometry(0.49, 0.56, 1.15, hi ? 20 : 12, 1, true);
    nozzle.rotateZ(Math.PI / 2);
    addMesh(nozzleGroup, nozzle, metal, 'f22-nozzle-shell');
    const inner = new THREE.CylinderGeometry(0.39, 0.44, 0.92, hi ? 20 : 12, 1, true);
    inner.rotateZ(Math.PI / 2);
    addMesh(nozzleGroup, inner, dark, 'f22-nozzle-inner', V(-0.03, 0, 0));
    const aperture = new THREE.CircleGeometry(0.39, hi ? 32 : 16);
    aperture.rotateY(-Math.PI / 2);
    addMesh(nozzleGroup, aperture, dark, 'f22-nozzle-aperture', V(-0.59, 0, 0));
    for (let p = 0; p < (hi ? 16 : 8); p++) {
      const a = p / (hi ? 16 : 8) * Math.PI * 2;
      const petal = new THREE.BoxGeometry(0.48, 0.09, 0.035);
      const pm = addMesh(nozzleGroup, petal, metal, 'f22-nozzle-petal');
      pm.position.set(-0.48, Math.cos(a) * 0.48, Math.sin(a) * 0.48);
      pm.rotation.x = a;
    }
    engines.push({ side, group: nozzleGroup, fan: null, rev: null, blur: null, pos: nozzleGroup.position.clone() });
  }

  // Retractable tricycle landing gear; visual animation follows the common gear state.
  const legs = [
    addGear(root, 'nose', 6.0, 0, 0, metal, tire, hi),
    addGear(root, 'main', -1.6, -2.05, -1, metal, tire, hi),
    addGear(root, 'main', -1.6, 2.05, 1, metal, tire, hi)
  ];
  const gearH = 1.55;
  for (const leg of legs) leg.group.visible = false;

  // Fighter-specific control surfaces: elevons and rudders are modelled as distinct panels.
  const elevators = [];
  for (const side of [-1, 1]) {
    const elevon = addMesh(root, new THREE.BoxGeometry(2.7, 0.075, 2.0), dark, 'f22-elevon', V(-5.05, 0.03, side * 4.85));
    elevon.rotation.y = side * -0.08;
    const axis = V(0, 0, 1);
    elevators.push({ piv: elevon, axis, side });
  }
  const rudderPiv = new THREE.Group();
  rudderPiv.position.set(-7.0, 1.1, 0);
  root.add(rudderPiv);
  const rudderMesh = addMesh(rudderPiv, new THREE.BoxGeometry(0.65, 1.3, 0.12), dark, 'f22-rudder', V(-0.15, 0.55, 0));
  const rudder = { piv: rudderPiv, axis: V(0, 1, 0) };

  const info = {
    t, al: airline, xN: 9.45, xNG: 6.0, xMG: -1.6,
    prof: (s) => ({ yT: 0.95, yB: -0.95, yM: 0, hw: 1.45 }),
    gearH, contacts: [
      { name: 'nose', x: 6.0, z: 0 },
      { name: 'mainL', x: -1.6, z: -2.05 },
      { name: 'mainR', x: -1.6, z: 2.05 }
    ],
    lights: [
      { kind: 'navL', pos: V(-1.7, 0.12, -6.55), color: [1, 0.08, 0.05], size: 0.55 },
      { kind: 'navR', pos: V(-1.7, 0.12, 6.55), color: [0.1, 1, 0.25], size: 0.55 },
      { kind: 'navT', pos: V(-8.8, 0.25, 0), color: [1, 1, 1], size: 0.45 },
      { kind: 'strobe', pos: V(-1.7, 0.2, -6.55), color: [1, 1, 1.05], size: 1.2 },
      { kind: 'strobe', pos: V(-1.7, 0.2, 6.55), color: [1, 1, 1.05], size: 1.2 },
      { kind: 'beacon', pos: V(-1.0, 0.52, 0), color: [1, 0.05, 0.02], size: 0.9 },
      { kind: 'landing', pos: V(6.4, -0.05, -0.7), color: [1, 0.97, 0.9], size: 1.2, dir: V(1, -0.12, 0) },
      { kind: 'landing', pos: V(6.4, -0.05, 0.7), color: [1, 0.97, 0.9], size: 1.2, dir: V(1, -0.12, 0) },
      { kind: 'taxi', pos: V(6.1, -0.1, 0), color: [1, 0.96, 0.88], size: 0.9, gear: true }
    ],
    surfaces: { flaps: [], slats: [], spoilers: [], ailerons: [], elevators, rudder },
    engines,
    gear: { legs, noseDoors: [] },
    doors: {}, vapor: [], wingTips: [V(-1.7, 0.12, -6.55), V(-1.7, 0.12, 6.55)],
    tipLE: [V(-1.7, 0.1, -6.55), V(-1.7, 0.1, 6.55)],
    tailTip: V(-9.1, 0.2, 0), finTop: V(-7.2, 3.1, 0),
    pf: { st: () => ({ le: V(0, 0, 0), chord: 1, tc: 0.1 }) }
  };
  root.traverse((object) => {
    if (object.isMesh) {
      object.castShadow = !!hi;
      object.receiveShadow = !!hi;
    }
  });
  return { root, info };
}
