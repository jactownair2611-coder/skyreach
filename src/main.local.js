// Skyreach local main — core systems only for stable load.
import * as THREE from 'three';
import { clamp, headingVec, pad } from './core/math.js';
import { Input } from './core/input.js';
import { Audio } from './core/audio.js';
import { AIRPORTS, airportById } from './world/geography.js';
import { AircraftVisual } from './aircraft/model.js';
import { TYPES, AIRLINES, liveriesFor } from './aircraft/types.js';
import { FlightModel } from './sim/flight.js';
import { Systems } from './sim/systems.js';
import { Autopilot } from './sim/autopilot.js';
import { QUALITY, detectTier, gpuName, DynamicResolution } from './core/quality.js';

const $ = (id) => document.getElementById(id);
const q = new URLSearchParams(location.search);
const G = window.G = {
  hours: 9.5, dayOfYear: 172, timeScale: 1, simRate: 1, paused: false, started: false, t: 0,
  view: 'cockpit', gfx: 1, wxMode: 'CLEAR', trafficLevel: 0, sceneryDensity: 0.35, msgs: [],
};

G.gpu = gpuName();
G.autoGfx = detectTier(G.gpu);
G.gfx = QUALITY[+q.get('gfx')] ? +q.get('gfx') : Math.min(G.autoGfx, 1);
G.quality = QUALITY[G.gfx] || QUALITY[0];

const renderer = new THREE.WebGLRenderer({ antialias: false, logarithmicDepthBuffer: true, powerPreference: 'high-performance' });
const dynRes = new DynamicResolution(renderer);
dynRes.configure(G.quality);
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = false;
$('app').appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.05, 200000);
scene.add(camera);
G.scene = scene; G.renderer = renderer; G.camera = camera;
function renderScene() { renderer.render(scene, camera); }
addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
});
const input = new Input();
G.input = input;
G.audio = new Audio();

function say(text, kind = 'atc') {
  const el = document.createElement('div');
  el.className = 'msg ' + kind;
  el.textContent = text;
  const box = $('msgs');
  if (box) { box.appendChild(el); setTimeout(() => el.remove(), 12000); }
}
G.say = say;

const loadStep = async (pct, text) => {
  window.__skyStarted = true;
  const bar = $('loadBar'), lt = $('loadText');
  if (bar) bar.style.width = pct + '%';
  if (lt) { lt.textContent = text; lt.style.color = ''; }
  await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
};

function showError(step, e) {
  console.error(step, e);
  const lt = $('loadText');
  if (lt) {
    lt.textContent = 'Error in ' + step + ':\n' + (e && e.message || e);
    lt.style.whiteSpace = 'pre-wrap';
    lt.style.color = '#ffb4a8';
  }
}

async function boot() {
  try {
    await loadStep(8, 'Sky');
    const { SkySystem } = await import('./world/sky.js');
    G.sky = new SkySystem(scene, renderer);

    await loadStep(25, 'Terrain');
    const { Terrain } = await import('./world/terrain.js');
    G.terrain = new Terrain(scene);

    await loadStep(45, 'Water');
    const { Water } = await import('./world/water.js');
    G.water = new Water(scene);

    await loadStep(70, 'Airports');
    const { Airports } = await import('./world/airports.js');
    G.airports = new Airports(scene);

    for (const ap of AIRPORTS) {
      ap.activeRunwayIds = (ap.runways || []).map((rw) => rw.id);
    }

    await loadStep(92, 'Menu');
    buildMenu();
    $('loading')?.classList.add('hidden');
    $('menu')?.classList.remove('hidden');
    return true;
  } catch (e) {
    showError('Boot', e);
    return false;
  }
}

function opt(sel, v, t) {
  const o = document.createElement('option');
  o.value = v; o.textContent = t; sel.appendChild(o);
}

function buildMenu() {
  const mType = $('mType'), mAir = $('mAirline'), mDep = $('mDep'), mDest = $('mDest');
  if (!mType || !mDep) return;
  for (const [id, t] of Object.entries(TYPES || {})) opt(mType, id, (t.name || id) + ' — ' + id);
  mType.value = q.get('type') || 'A20N';
  const fillAirlines = () => {
    if (!mAir) return;
    mAir.innerHTML = '';
    try {
      for (const a of liveriesFor(TYPES[mType.value]) || []) opt(mAir, a.id, a.name || a.id);
    } catch (_) {}
    if (mAir.options.length) mAir.selectedIndex = 0;
  };
  fillAirlines();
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
  mType.onchange = () => { fillAirlines(); fillStands(); };
  mDep.onchange = () => { fillStands(); fillRunways(airportById(mDep.value), $('mDepRwy')); };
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
  const mGfx = $('mGfx');
  if (mGfx) mGfx.value = String(G.gfx);
  const mFly = $('mFly');
  if (mFly) mFly.onclick = () => startFlight();
}

function gateOrigin(g, vis) {
  const f = headingVec(g.hdg || 0);
  const xn = (vis && vis.info && vis.info.xN) || 20;
  const nose = g.nose || { x: 0, z: 0 };
  return { x: nose.x - f.x * (xn + 1.2), z: nose.z - f.z * (xn + 1.2) };
}

function startFlight() {
  try {
    const typeId = $('mType')?.value || 'A20N';
    const airlineId = $('mAirline')?.value || (AIRLINES && AIRLINES[0] && AIRLINES[0].id) || 'AAL';
    const dep = airportById($('mDep')?.value);
    if (!dep) throw new Error('No departure airport');
    const gates = dep.gates || [];
    const gate = gates.find((g) => g.id === $('mStand')?.value) || gates[0];
    if (!gate) throw new Error('No gate');
    const type = TYPES[typeId];
    if (!type) throw new Error('Unknown aircraft');
    const vis = new AircraftVisual(typeId, airlineId, { player: true });
    scene.add(vis.root);
    const o = gateOrigin(gate, vis);
    const fm = new FlightModel(type, { x: o.x, y: (dep.elev || 0) + 5, z: o.z, hdg: gate.hdg || 0 });
    fm.onGround = true;
    const sys = new Systems(type);
    const ap = new Autopilot(fm, sys);
    G.player = { typeId, airlineId, vis, fm, sys, ap, callsign: 'SKY1', lever: { value: 0 }, phase: 'gate' };
    G.started = true;
    $('menu')?.classList.add('hidden');
    $('hud')?.classList.remove('hidden');
    say('Flight started at ' + dep.id, 'pilot');
  } catch (e) {
    console.error(e);
    say('Could not start: ' + (e.message || e), 'warn');
  }
}

function frame(dt) {
  G.t += dt;
  try { G.sky?.update?.(G.hours, dt); } catch (_) {}
  try { G.terrain?.update?.(camera.position); } catch (_) {}
  try { G.water?.update?.(dt, camera.position); } catch (_) {}
  const P = G.player;
  if (P && !G.paused) {
    try { input.update?.(dt); } catch (_) {}
    try { P.fm.step?.(dt, input, G); } catch (_) {}
    try {
      if (P.vis && P.fm) {
        P.vis.root.position.copy(P.fm.pos);
        if (P.fm.q) P.vis.root.quaternion.copy(P.fm.q);
      }
    } catch (_) {}
    camera.position.set(P.fm.pos.x, P.fm.pos.y + 4, P.fm.pos.z + 14);
    camera.lookAt(P.fm.pos.x, P.fm.pos.y + 2, P.fm.pos.z);
  } else if (!G.started) {
    const ap = AIRPORTS[0];
    if (ap) {
      G.menuCam = G.menuCam || { ang: 0 };
      G.menuCam.ang += dt * 0.05;
      camera.position.set(ap.x + Math.cos(G.menuCam.ang) * 800, 200, ap.z + Math.sin(G.menuCam.ang) * 800);
      camera.lookAt(ap.x, 0, ap.z);
    }
  }
  renderScene();
}

let last = performance.now();
function loop() {
  const now = performance.now();
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  try { frame(dt); } catch (e) { console.error(e); }
  requestAnimationFrame(loop);
}

boot().then((ready) => { last = performance.now(); if (ready) loop(); });
