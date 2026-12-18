// Skyreach minimal stable main — no heavy world/aircraft modules at import time.
import * as THREE from 'three';
import { headingVec, pad } from './core/math.js';
import { Input } from './core/input.js';
import { AIRPORTS, airportById, heightAt } from './world/geography.js';

const $ = (id) => document.getElementById(id);
const q = new URLSearchParams(location.search);
const G = window.G = {
  hours: 9.5, paused: false, started: false, t: 0, msgs: [],
};

window.__skyStarted = true;

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
$('app').appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x87b5d9);
scene.fog = new THREE.Fog(0x87b5d9, 800, 25000);
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.5, 80000);
scene.add(camera);
G.scene = scene; G.renderer = renderer; G.camera = camera;

addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
});

const input = new Input();
G.input = input;

function say(text, kind = 'atc') {
  const el = document.createElement('div');
  el.className = 'msg ' + kind;
  el.textContent = text;
  const box = $('msgs');
  if (box) { box.appendChild(el); setTimeout(() => el.remove(), 12000); }
}
G.say = say;

function setLoad(pct, text) {
  const bar = $('loadBar'), lt = $('loadText');
  if (bar) bar.style.width = pct + '%';
  if (lt) { lt.textContent = text; lt.style.color = ''; }
}

function showError(e) {
  console.error(e);
  const lt = $('loadText');
  if (lt) {
    lt.textContent = 'Error: ' + (e && e.message || e);
    lt.style.whiteSpace = 'pre-wrap';
    lt.style.color = '#ffb4a8';
  }
}

function buildSimpleWorld() {
  // lights
  scene.add(new THREE.AmbientLight(0xbfd8ff, 0.55));
  const sun = new THREE.DirectionalLight(0xfff2d6, 1.4);
  sun.position.set(400, 800, 200);
  scene.add(sun);
  G.sun = sun;

  // flat ground disc under Aerisia
  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(120000, 64),
    new THREE.MeshStandardMaterial({ color: 0x4f7d2f, roughness: 0.95 })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = 0;
  scene.add(ground);

  // ocean plane a bit lower
  const ocean = new THREE.Mesh(
    new THREE.CircleGeometry(200000, 48),
    new THREE.MeshStandardMaterial({ color: 0x1a5f8f, roughness: 0.35, metalness: 0.05 })
  );
  ocean.rotation.x = -Math.PI / 2;
  ocean.position.y = -2;
  scene.add(ocean);

  // simple airport pads + runways
  const rwyMat = new THREE.MeshStandardMaterial({ color: 0x3a3b3d, roughness: 0.9 });
  const apronMat = new THREE.MeshStandardMaterial({ color: 0x6a6860, roughness: 0.85 });
  for (const ap of AIRPORTS) {
    const elev = ap.elev || 10;
    const group = new THREE.Group();
    group.position.set(ap.x, elev, ap.z);

    for (const rw of ap.runways || []) {
      const len = rw.len || ap.len || 3000;
      const w = rw.width || 45;
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(len, 0.4, w), rwyMat);
      mesh.position.y = 0.2;
      // runway heading: rotate around Y
      const hdg = (rw.hdg != null ? rw.hdg : ap.hdg) || 0;
      mesh.rotation.y = -hdg * Math.PI / 180;
      group.add(mesh);
    }

    const apron = new THREE.Mesh(new THREE.BoxGeometry(400, 0.3, 220), apronMat);
    apron.position.set(0, 0.15, 180);
    group.add(apron);

    // terminal block
    const term = new THREE.Mesh(
      new THREE.BoxGeometry(220, 18, 40),
      new THREE.MeshStandardMaterial({ color: 0x8a9aaa, roughness: 0.6 })
    );
    term.position.set(0, 9, 260);
    group.add(term);

    scene.add(group);
    ap._mesh = group;
  }
}

function opt(sel, v, t) {
  const o = document.createElement('option');
  o.value = v; o.textContent = t; sel.appendChild(o);
}

function buildMenu() {
  const mType = $('mType'), mAir = $('mAirline'), mDep = $('mDep'), mDest = $('mDest');
  if (!mType || !mDep) return;

  // Minimal type list without loading types.js
  const types = [
    ['A20N', 'Airbus A320neo'],
    ['B738', 'Boeing 737-800'],
    ['A359', 'Airbus A350-900'],
    ['B77W', 'Boeing 777-300ER'],
    ['E190', 'Embraer E190'],
  ];
  for (const [id, name] of types) opt(mType, id, name + ' — ' + id);
  mType.value = q.get('type') || 'A20N';

  if (mAir) {
    mAir.innerHTML = '';
    opt(mAir, 'AAL', 'American Airlines');
    opt(mAir, 'DAL', 'Delta Air Lines');
    opt(mAir, 'UAL', 'United Airlines');
    opt(mAir, 'BAW', 'British Airways');
  }

  for (const ap of AIRPORTS || []) {
    opt(mDep, ap.id, ap.id + '  ' + (ap.name || ''));
    opt(mDest, ap.id, ap.id + '  ' + (ap.name || ''));
  }
  mDep.value = q.get('dep') || AIRPORTS[0]?.id || '';
  mDest.value = q.get('dest') || AIRPORTS[1]?.id || AIRPORTS[0]?.id || '';

  const fillRunways = (airport, select) => {
    if (!select || !airport) return;
    select.innerHTML = '';
    for (const rw of airport.runways || [])
      for (const end of rw.ends || [])
        opt(select, end.name || end.id, (end.name || end.id) + ' — ' + rw.id);
    if (select.options.length) select.selectedIndex = 0;
  };
  fillRunways(airportById(mDep.value), $('mDepRwy'));
  fillRunways(airportById(mDest.value), $('mArrRwy'));

  const fillStands = () => {
    const ap = airportById(mDep.value), s = $('mStand');
    if (!s || !ap) return;
    s.innerHTML = '';
    for (const g of ap.gates || []) opt(s, g.id, (g.cargo ? 'Cargo ' : 'Gate ') + g.id);
  };
  fillStands();

  mDep.onchange = () => {
    fillStands();
    fillRunways(airportById(mDep.value), $('mDepRwy'));
  };
  mDest.onchange = () => fillRunways(airportById(mDest.value), $('mArrRwy'));

  const mTime = $('mTime');
  if (mTime) {
    mTime.value = q.get('time') || 9.5;
    const tv = () => {
      const h = +mTime.value;
      const el = $('mTimeV');
      if (el) el.textContent = pad(Math.floor(h), 2) + ':' + pad(Math.round((h % 1) * 60), 2);
      G.hours = h;
    };
    mTime.oninput = tv; tv();
  }

  const mFly = $('mFly');
  if (mFly) mFly.onclick = () => startFlight();
}

function makeSimpleAircraft() {
  const root = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(1.6, 1.6, 28, 12),
    new THREE.MeshStandardMaterial({ color: 0xe8eef5, metalness: 0.2, roughness: 0.4 })
  );
  body.rotation.z = Math.PI / 2;
  body.position.y = 2;
  root.add(body);
  const wing = new THREE.Mesh(
    new THREE.BoxGeometry(6, 0.25, 28),
    new THREE.MeshStandardMaterial({ color: 0xcfd6de, metalness: 0.25, roughness: 0.45 })
  );
  wing.position.set(-2, 2, 0);
  root.add(wing);
  const tail = new THREE.Mesh(
    new THREE.BoxGeometry(0.3, 5, 4),
    new THREE.MeshStandardMaterial({ color: 0x1a4a8a })
  );
  tail.position.set(-12, 4.5, 0);
  root.add(tail);
  root.userData.info = { xN: 18 };
  return root;
}

function startFlight() {
  try {
    const dep = airportById($('mDep')?.value);
    if (!dep) throw new Error('No departure airport');
    const gates = dep.gates || [];
    const gate = gates.find((g) => g.id === $('mStand')?.value) || gates[0];
    if (!gate) throw new Error('No gate at departure');

    const vis = makeSimpleAircraft();
    scene.add(vis);

    const f = headingVec(gate.hdg || dep.hdg || 0);
    const nose = gate.nose || { x: dep.x, z: dep.z };
    const x = nose.x - f.x * 22;
    const z = nose.z - f.z * 22;
    const y = (dep.elev || 10) + 4;
    vis.position.set(x, y, z);
    vis.rotation.y = -(gate.hdg || 0) * Math.PI / 180;

    G.player = {
      vis,
      pos: { x, y, z },
      vel: { x: 0, y: 0, z: 0 },
      hdg: gate.hdg || 0,
      throttle: 0,
      onGround: true,
    };
    G.started = true;
    $('menu')?.classList.add('hidden');
    $('hud')?.classList.remove('hidden');
    say('Flight started at ' + dep.id + ' (simple aircraft). WASD to look around / move later.', 'pilot');
  } catch (e) {
    console.error(e);
    say('Could not start: ' + (e.message || e), 'warn');
  }
}

function frame(dt) {
  G.t += dt;
  // simple day color shift
  const h = G.hours || 9.5;
  const day = Math.max(0, Math.sin(((h - 6) / 12) * Math.PI));
  scene.background.setRGB(0.45 + day * 0.2, 0.6 + day * 0.2, 0.75 + day * 0.1);

  const P = G.player;
  if (P && !G.paused) {
    // basic throttle with Shift / Ctrl placeholders via keys if available
    try { input.update?.(dt); } catch (_) {}
    const keys = input.keys || new Set();
    if (keys.has?.('KeyW') || keys.has?.('ArrowUp')) P.throttle = Math.min(1, P.throttle + dt * 0.3);
    if (keys.has?.('KeyS') || keys.has?.('ArrowDown')) P.throttle = Math.max(0, P.throttle - dt * 0.4);
    if (keys.has?.('KeyA') || keys.has?.('ArrowLeft')) P.hdg -= 30 * dt;
    if (keys.has?.('KeyD') || keys.has?.('ArrowRight')) P.hdg += 30 * dt;

    const spd = P.throttle * 60; // m/s roughly taxi/run
    const rad = P.hdg * Math.PI / 180;
    P.pos.x += Math.sin(rad) * spd * dt;
    P.pos.z -= Math.cos(rad) * spd * dt;
    // stay near ground for now
    let gy = 10;
    try { gy = heightAt(P.pos.x, P.pos.z) + 4; } catch (_) {}
    if (P.onGround) P.pos.y = gy;

    P.vis.position.set(P.pos.x, P.pos.y, P.pos.z);
    P.vis.rotation.y = -P.hdg * Math.PI / 180;

    camera.position.set(P.pos.x - Math.sin(rad) * 40, P.pos.y + 12, P.pos.z + Math.cos(rad) * 40);
    camera.lookAt(P.pos.x, P.pos.y + 2, P.pos.z);
  } else if (!G.started) {
    const ap = AIRPORTS[0];
    if (ap) {
      G.menuCam = G.menuCam || { ang: 0 };
      G.menuCam.ang += dt * 0.08;
      camera.position.set(
        ap.x + Math.cos(G.menuCam.ang) * 900,
        220,
        ap.z + Math.sin(G.menuCam.ang) * 900
      );
      camera.lookAt(ap.x, 20, ap.z);
    }
  }
  renderer.render(scene, camera);
}

async function boot() {
  try {
    setLoad(20, 'Building world');
    await new Promise((r) => setTimeout(r, 0));
    buildSimpleWorld();
    setLoad(70, 'Menu');
    await new Promise((r) => setTimeout(r, 0));
    buildMenu();
    setLoad(100, 'Ready');
    $('loading')?.classList.add('hidden');
    $('menu')?.classList.remove('hidden');
    return true;
  } catch (e) {
    showError(e);
    return false;
  }
}

let last = performance.now();
function loop() {
  const now = performance.now();
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  try { frame(dt); } catch (e) { console.error(e); }
  requestAnimationFrame(loop);
}

boot().then((ok) => {
  last = performance.now();
  if (ok) loop();
});
