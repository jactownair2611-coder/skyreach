// Skyreach local main (plain ES module, no CDN/base64).
import * as THREE from 'three';
import { DEG, RAD, KT, FT, NM, clamp, lerp, smoothstep, wrap360, headingVec, pad } from './core/math.js';
import { Input } from './core/input.js';
import { Audio } from './core/audio.js';
import { AIRPORTS, CITIES, CONTINENTS, WORLD, airportById, surfaceAt, heightAt, nearestAirport, MAP_HALF, greatCircleDistance, mapEastScaleAt, wrapWorldX } from './world/geography.js';
import { AircraftVisual } from './aircraft/model.js';
import { TYPES, AIRLINES, liveriesFor, fleetForAirline } from './aircraft/types.js';
import { FlightModel, flapDetents } from './sim/flight.js';
import { Systems } from './sim/systems.js';
import { Autopilot } from './sim/autopilot.js';
import { QUALITY, detectTier, gpuName, DynamicResolution } from './core/quality.js';

const $ = (id) => document.getElementById(id);
const q = new URLSearchParams(location.search);
const G = window.G = {
  hours: 9.5, dayOfYear: 172, timeScale: 1, simRate: 1, paused: false, started: false, t: 0,
  view: 'cockpit', gfx: 1, wxMode: 'DYNAMIC', trafficLevel: 2, sceneryDensity: 0.5, msgs: [],
};

G.gpu = gpuName();
G.autoGfx = detectTier(G.gpu);
G.gfx = QUALITY[+q.get('gfx')] ? +q.get('gfx') : G.autoGfx;
G.quality = QUALITY[G.gfx] || QUALITY[1];

const renderer = new THREE.WebGLRenderer({ antialias: G.gfx >= 2, logarithmicDepthBuffer: true, powerPreference: 'high-performance' });
const dynRes = new DynamicResolution(renderer);
dynRes.configure(G.quality);
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = !!G.quality.shadows;
$('app').appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.05, 600000);
scene.add(camera);
G.scene = scene; G.renderer = renderer; G.camera = camera;
function renderScene() { renderer.render(scene, camera); }
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });
const input = new Input();
G.input = input;
G.audio = new Audio();

function say(text, kind = 'atc', who = '') {
  const el = document.createElement('div');
  el.className = 'msg ' + kind;
  el.textContent = (who ? who + ': ' : '') + text;
  const box = $('msgs'); if (box) { box.appendChild(el); setTimeout(() => el.remove(), 15000); }
}
G.say = say;

const loadStep = async (pct, text) => {
  window.__skyStarted = true;
  const bar = $('loadBar'), lt = $('loadText');
  if (bar) bar.style.width = pct + '%';
  if (lt) lt.textContent = text;
  await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
};

function showError(step, e) {
  console.error(step, e);
  const lt = $('loadText');
  if (lt) {
    lt.textContent = 'Error in ' + step + ':\n' + (e && e.message || e) + (e && e.stack ? '\n' + String(e.stack).split('\n').slice(0, 4).join('\n') : '');
    lt.style.whiteSpace = 'pre-wrap';
    lt.style.color = '#ffb4a8';
  }
}

function applyQuality(tier) {
  const Q = QUALITY[tier] || QUALITY[1];
  G.gfx = tier; G.quality = Q;
  dynRes.configure(Q);
  renderer.shadowMap.enabled = !!Q.shadows;
  try { G.veg?.setQuality?.(Q); } catch (_) {}
  try { G.cities?.setQuality?.(Q); } catch (_) {}
  try { G.airports?.setQuality?.(Q); } catch (_) {}
  try { G.weather?.setQuality?.(Q); } catch (_) {}
  if (G.terrain) { G.terrain.detailK = Q.terrainK; G.terrain.range = Q.terrainRange; }
}

async function soft(step, pct, label, fn) {
  await loadStep(pct, label);
  try {
    await fn();
  } catch (e) {
    console.warn('Soft-fail', step, e);
    G._softFails = G._softFails || [];
    G._softFails.push(step + ': ' + (e && e.message || e));
  }
}

async function hard(step, pct, label, fn) {
  await loadStep(pct, label);
  try {
    await fn();
  } catch (e) {
    showError(step, e);
    throw e;
  }
}

async function boot() {
  try {
    await hard('Sky', 5, 'Building sky', async () => {
      const { SkySystem } = await import('./world/sky.js');
      G.sky = new SkySystem(scene, renderer);
    });
    await hard('Terrain', 18, 'Terrain', async () => {
      const { Terrain } = await import('./world/terrain.js');
      G.terrain = new Terrain(scene);
    });
    await hard('Water', 30, 'Water', async () => {
      const { Water } = await import('./world/water.js');
      G.water = new Water(scene);
    });
    await soft('Vegetation', 42, 'Vegetation', async () => {
      const { Vegetation } = await import('./world/vegetation.js');
      G.veg = new Vegetation(scene);
    });
    await soft('Cities', 55, 'Cities', async () => {
      const { Cities } = await import('./world/cities.js');
      G.cities = new Cities(scene);
    });
    await hard('Airports', 70, 'Airports', async () => {
      const { Airports } = await import('./world/airports.js');
      G.airports = new Airports(scene);
    });
    await soft('Weather', 80, 'Weather', async () => {
      const { Weather } = await import('./world/weather.js');
      G.weather = new Weather(scene, 1);
    });
    for (const ap of AIRPORTS) {
      ap.activeRunwayIds = (ap.runways || []).map((rw) => rw.id);
    }
    await soft('Ground', 88, 'Ground services', async () => {
      const { GroundOps } = await import('./ground/ground.js');
      G.ground = new GroundOps(G);
    });
    await soft('ATC', 90, 'ATC', async () => {
      const { ATC } = await import('./atc/atc.js');
      G.atc = new ATC(G);
    });
    await soft('Traffic', 92, 'AI traffic', async () => {
      const { Traffic } = await import('./ai/traffic.js');
      G.traffic = new Traffic(G);
    });
    await soft('Joystick', 94, 'Joystick panel', async () => {
      const { JoystickPanel } = await import('./ui/joystickPanel.js');
      G.joyPanel = new JoystickPanel(input.joy);
    });
    await loadStep(96, 'Menu');
    applyQuality(G.gfx);
    buildMenu();
    $('loading')?.classList.add('hidden');
    $('menu')?.classList.remove('hidden');
    if (G._softFails?.length) {
      console.warn('Some systems failed to load:', G._softFails);
      say('Some scenery systems failed: ' + G._softFails.join('; '), 'warn');
    }
    return true;
  } catch (e) {
    // hard() already showed the step
    if (!($('loadText')?.textContent || '').startsWith('Error in')) showError('Boot', e);
    return false;
  }
}

function opt(sel, v, t) { const o = document.createElement('option'); o.value = v; o.textContent = t; sel.appendChild(o); }

function buildMenu() {
  const mType = $('mType'), mAir = $('mAirline'), mDep = $('mDep'), mDest = $('mDest');
  if (!mType || !mDep) return;
  for (const [id, t] of Object.entries(TYPES || {})) opt(mType, id, (t.name || id) + ' — ' + id);
  mType.value = q.get('type') || 'A20N';
  const fillAirlines = () => {
    if (!mAir) return;
    mAir.innerHTML = '';
    const t = TYPES[mType.value];
    try {
      for (const a of liveriesFor(t) || []) opt(mAir, a.id, a.name || a.id);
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
    for (const rw of airport.runways || []) for (const end of rw.ends || []) opt(select, end.name || end.id, (end.name || end.id) + ' — ' + rw.id);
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
  if (mGfx) { mGfx.value = String(G.gfx); mGfx.onchange = () => applyQuality(+mGfx.value); }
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
    const standId = $('mStand')?.value;
    const gate = gates.find((g) => g.id === standId) || gates[0];
    if (!gate) throw new Error('No gate at departure');
    const type = TYPES[typeId];
    if (!type) throw new Error('Unknown aircraft ' + typeId);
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
    say('Flight started at ' + dep.id + ' gate ' + gate.id, 'pilot');
  } catch (e) {
    console.error(e);
    say('Could not start: ' + (e.message || e), 'warn');
  }
}

function frame(dt) {
  G.t += dt;
  try { G.sky?.update?.(G.hours, dt); } catch (_) {}
  try { G.terrain?.update?.(camera.position); } catch (_) {}
  try { G.water?.update?.(dt); } catch (_) {}
  try { G.weather?.update?.(dt, camera.position); } catch (_) {}
  const P = G.player;
  if (P && !G.paused) {
    try { input.update?.(dt); } catch (_) {}
    try { P.fm.step?.(dt, input, G); } catch (_) {}
    try { P.sys?.update?.(dt, P.fm); } catch (_) {}
    try { P.ap?.update?.(dt); } catch (_) {}
    try {
      if (P.vis && P.fm) {
        P.vis.root.position.copy(P.fm.pos);
        if (P.fm.q) P.vis.root.quaternion.copy(P.fm.q);
      }
    } catch (_) {}
    camera.position.set(P.fm.pos.x, P.fm.pos.y + 3, P.fm.pos.z + 12);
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
