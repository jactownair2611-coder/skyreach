// Skyreach full simulator entry point. Keep simulation data in one shared module graph.
import * as THREE from 'three';
import { DEG, KT, FT, NM, clamp, lerp, pad, headingVec } from './core/math.js';
import { Input } from './core/input.js';
import { Audio } from './core/audio.js';
import {
  AIRPORTS, CITIES, CONTINENTS, airportById, surfaceAt, heightAt,
  mapEastScaleAt, wrapWorldX, inAirportBounds
} from './world/geography.js';
import { SphericalWorld } from './world/sphericalWorld.js';
import { GlobeMap } from './world/globeMap.js';
import { Terrain } from './world/terrain.js';
import { Water } from './world/water.js';
import { SkySystem } from './world/sky.js';
import { Vegetation } from './world/vegetation.js';
import { Cities as CityWorld } from './world/cities.js';
import { Airports as AirportWorld } from './world/airports.js';
import { Weather } from './world/weather.js';
import { AircraftVisual } from './aircraft/model.js';
import { TYPES, AIRLINES, liveriesFor } from './aircraft/types.js';
import { FlightModel } from './sim/flight.js';
import { Systems } from './sim/systems.js';
import { Autopilot } from './sim/autopilot.js';
import { bestRunwayEnd, ilsFor, FIXES } from './sim/nav.js';
import { syncVisual } from './sim/visualSync.js';
import { CDU } from './cockpit/cdu.js';
import { Cockpit } from './cockpit/cockpit.js';
import { GroundOps } from './ground/ground.js';
import { Traffic } from './ai/traffic.js';
import { ATC } from './atc/atc.js';
import { JoystickPanel } from './ui/joystickPanel.js';
import { QUALITY, detectTier, gpuName, DynamicResolution } from './core/quality.js';

const $ = (id) => document.getElementById(id);
const query = new URLSearchParams(location.search);
const G = window.G = {
  hours: 9.5, dayOfYear: 172, timeScale: 1, simRate: 1, paused: false,
  started: false, t: 0, frameNo: 0, view: 'cockpit', msgs: [],
  wxMode: 'DYNAMIC', trafficLevel: 2, sceneryDensity: 0.5,
  lastError: null, menuCam: { ang: 0 }, season: 'summer', winter: 0,
};
window.__skyStarted = false;

G.gpu = gpuName();
G.autoGfx = detectTier(G.gpu);
G.gfx = QUALITY[Number(query.get('gfx'))] ? Number(query.get('gfx')) : Math.min(G.autoGfx, 1);
G.quality = QUALITY[G.gfx];
G.trafficLevel = query.has('traffic') ? clamp(Number(query.get('traffic')) || 0, 0, 3) : 2;
G.hours = query.has('time') ? clamp(Number(query.get('time')) || 0, 0, 24) : 9.5;

const renderer = new THREE.WebGLRenderer({
  antialias: G.gfx >= 2,
  logarithmicDepthBuffer: true,
  powerPreference: 'high-performance',
});
const dynamicResolution = new DynamicResolution(renderer);
dynamicResolution.configure(G.quality);
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = G.quality.shadows;
renderer.setClearColor(0x87a2b8, 1);
const app = $('app');
if (!app) throw new Error('The #app render container is missing from index.html');
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.05, 600000);
camera.position.set(0, 900, 1600);
scene.add(camera);
G.scene = scene;
G.renderer = renderer;
G.camera = camera;

const input = new Input();
G.input = input;
G.joyPanel = new JoystickPanel(input.joy);
G.audio = new Audio();
G.clockVelocity = new THREE.Vector3();
G.world = {
  dT: 0,
  turb: new THREE.Vector3(),
  windAt(x, y, z, out) {
    if (G.weather) return G.weather.windAt(x, y, z, out || new THREE.Vector3());
    return (out || new THREE.Vector3()).set(0, 0, 0);
  },
  groundAt(x, z) {
    const s = surfaceAt(x, z);
    const airport = inAirportBounds(x, z, 35);
    return {
      h: Number.isFinite(s.h) ? s.h : 0,
      water: !!s.water,
      surface: s.water ? 'water' : airport ? 'pavement' : 'grass',
      wet: false,
    };
  },
  eastScaleAt: mapEastScaleAt,
  wrapX: wrapWorldX,
};

// This must exist before terrain, airport and city meshes are created. It provides
// the common tangent frame used by all geographic scenery and the globe renderer.
G.earth = new SphericalWorld(scene);

function say(message, kind = 'pilot', who = '') {
  const box = $('msgs');
  if (!box) return;
  const el = document.createElement('div');
  el.className = 'msg ' + kind;
  el.textContent = (who ? who + ': ' : '') + String(message);
  box.appendChild(el);
  while (box.children.length > 8) box.firstElementChild.remove();
  window.setTimeout(() => el.remove(), 15000);
}
G.say = say;

function setLoad(percent, message) {
  window.__skyStarted = true;
  const bar = $('loadBar');
  const label = $('loadText');
  if (bar) bar.style.width = percent + '%';
  if (label) label.textContent = message;
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

function makeRuntimePanels() {
  let style = $('skyRuntimeStyle');
  if (!style) {
    style = document.createElement('style');
    style.id = 'skyRuntimeStyle';
    style.textContent =
      '#atcPanel,#groundPanel,#helpPanel{position:absolute;right:18px;top:78px;z-index:30;width:min(390px,calc(100vw - 36px));max-height:72vh;overflow:auto;padding:14px;border:1px solid #516476;border-radius:12px;background:rgba(8,16,25,.94);color:#edf4fa;box-shadow:0 12px 36px #0008;font:14px system-ui,sans-serif}' +
      '#atcPanel .panelHead,#groundPanel .panelHead,#helpPanel .panelHead{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:10px}' +
      '#atcPanel button,#groundPanel button,#helpPanel button{display:block;width:100%;margin:6px 0;padding:9px 10px;text-align:left;border:1px solid #43596c;border-radius:7px;background:#162737;color:#f4f7fa}' +
      '#atcPanel button:disabled,#groundPanel button:disabled{opacity:.5}' +
      '#atcFreq{color:#9ed9ed;font-variant-numeric:tabular-nums}' +
      '#skyRuntimeStyle~#atcPanel{}';
    document.head.appendChild(style);
  }
  const overlay = $('overlay') || document.body;
  if (!$('atcPanel')) {
    const el = document.createElement('div');
    el.id = 'atcPanel';
    el.className = 'panel hidden';
    el.innerHTML = '<div class="panelHead"><strong id="atcTitle">COM1</strong><span id="atcFreq"></span><button id="atcClose" type="button" style="width:auto">×</button></div><div id="atcOpts"></div>';
    overlay.appendChild(el);
  }
  if (!$('groundPanel')) {
    const el = document.createElement('div');
    el.id = 'groundPanel';
    el.className = 'panel hidden';
    el.innerHTML = '<div class="panelHead"><strong id="groundTitle">Ground services</strong><button id="groundClose" type="button" style="width:auto">×</button></div><div id="groundOpts"></div>';
    overlay.appendChild(el);
  }
  if (!$('helpPanel')) {
    const el = document.createElement('div');
    el.id = 'helpPanel';
    el.className = 'panel hidden';
    el.innerHTML = '<div class="panelHead"><strong>Flight controls</strong><button id="helpClose" type="button" style="width:auto">×</button></div><p>W / S: pitch · A / D: roll · Q / E: rudder</p><p>G: landing gear · F: flaps · B: parking brake · Space: brakes</p><p>Arrow Up / Down: thrust · R: reversers · Y: TOGA</p><p>T: ATC · K: ground services · C: camera view · Escape: pause</p><p>Use the aircraft cockpit controls for electrical power, APU, engine start, lights and aircraft systems.</p>';
    overlay.appendChild(el);
  }
  $('atcClose').onclick = () => G.atc?.closePanel();
  $('groundClose').onclick = () => G.ground?.closePanel();
  $('helpClose').onclick = () => $('helpPanel').classList.add('hidden');
}

function setSeason(value) {
  G.season = value || 'summer';
  G.winter = G.season === 'winter' ? 1 : G.season === 'fall' ? 0.25 : G.season === 'spring' ? 0.12 : 0;
  G.terrain?.setSeason?.(G.winter);
  G.water?.setSeason?.(G.winter);
  G.veg?.setSeason?.(G.winter);
  G.cities?.setSeason?.(G.winter);
  G.airports?.setSeason?.(G.winter);
}

function setDensity(value) {
  G.sceneryDensity = clamp(Number(value) || 0, 0, 1);
  G.veg?.setDensity?.(G.sceneryDensity);
  G.cities?.setDensity?.(G.sceneryDensity);
}

function applyQuality(tier) {
  const index = clamp(Math.round(Number(tier)), 0, QUALITY.length - 1);
  const quality = QUALITY[index];
  G.gfx = index;
  G.quality = quality;
  dynamicResolution.configure(quality);
  renderer.shadowMap.enabled = quality.shadows;
  if (G.veg) G.veg.setQuality(quality);
  if (G.cities) G.cities.setQuality(quality);
  if (G.airports) G.airports.setQuality(quality);
  if (G.weather) G.weather.setQuality(quality);
  if (G.terrain) {
    G.terrain.detailK = quality.terrainK;
    G.terrain.range = quality.terrainRange;
    G.terrain.buildBudgetMs = quality.terrainBudget;
  }
  setDensity(G.sceneryDensity);
}

function weatherFor(point) {
  return G.weather ? G.weather.sample(point.x, point.z) : {
    cover: 0.2, precip: 0, vis: 40000, base: 5000, windDir: 270, windSpd: 0, turb: 0,
  };
}

async function boot() {
  try {
    makeRuntimePanels();
    await setLoad(4, 'Preparing globe and sky');
    G.sky = new SkySystem(scene, renderer);
    await setLoad(16, 'Building terrain');
    G.terrain = new Terrain(scene);
    G.terrain.detailK = G.quality.terrainK;
    G.terrain.range = G.quality.terrainRange;
    await setLoad(28, 'Building water');
    G.water = new Water(scene);
    await setLoad(40, 'Loading vegetation');
    G.veg = new Vegetation(scene);
    await setLoad(52, 'Building cities and roads');
    G.cities = new CityWorld(scene);
    await setLoad(64, 'Building airport network');
    G.airports = new AirportWorld(scene);
    for (const airport of AIRPORTS) {
      airport.activeRunwayIds = (airport.runways || []).map((runway) => runway.id);
    }
    await setLoad(76, 'Loading weather');
    G.weather = new Weather(scene, 2026);
    await setLoad(84, 'Loading ground services and ATC');
    G.ground = new GroundOps(G);
    G.atc = new ATC(G);
    G.traffic = new Traffic(G);
    G.atc.weather = G.weather;
    applyQuality(G.gfx);
    setSeason($('mSeason')?.value || 'summer');
    setDensity($('mDensity')?.value || G.sceneryDensity);
    await setLoad(94, 'Preparing flight menu');
    buildMenu();
    bindRuntimeUI();
    $('loading')?.classList.add('hidden');
    $('menu')?.classList.remove('hidden');
    setMenuCamera(airportById($('mDep')?.value) || AIRPORTS[0]);
    G.frameNo = 0;
    return true;
  } catch (error) {
    G.lastError = error?.stack || String(error);
    console.error('Skyreach boot failed:', error);
    const label = $('loadText');
    if (label) {
      label.textContent = 'Startup error: ' + (error?.message || String(error));
      label.style.whiteSpace = 'pre-wrap';
    }
    return false;
  }
}

function addOption(select, value, label) {
  if (!select) return;
  const option = document.createElement('option');
  option.value = String(value);
  option.textContent = label;
  select.appendChild(option);
}

function fillRunways(airport, select) {
  if (!select || !airport) return;
  select.innerHTML = '';
  for (const runway of airport.runways || []) {
    for (const end of runway.ends || []) {
      addOption(select, end.name, end.name + '  ·  ' + runway.id);
    }
  }
  if (select.options.length) select.selectedIndex = 0;
}

function selectedRunway(airport, selectId, type, operation) {
  const name = $(selectId)?.value;
  if (name) {
    for (const runway of airport.runways || []) {
      const endIdx = (runway.ends || []).findIndex((end) => end.name === name);
      if (endIdx >= 0) return { rw: runway, end: runway.ends[endIdx], endIdx };
    }
  }
  const wx = weatherFor(airport);
  return bestRunwayEnd(airport, wx.windDir, wx.windSpd, type, { operation });
}

function fillAirlines(type, select) {
  if (!select) return;
  select.innerHTML = '';
  const carriers = liveriesFor(type);
  for (const airline of carriers) addOption(select, airline.id, airline.name || airline.id);
  if (select.options.length) select.selectedIndex = 0;
}

function updateRouteMap() {
  const map = G.globeMap;
  if (!map) return;
  map.setRoute($('mDep')?.value, $('mDest')?.value);
  map.setTarget($('mGlobeTarget')?.value || 'dep');
}

function buildMenu() {
  const typeSelect = $('mType');
  const airlineSelect = $('mAirline');
  const depSelect = $('mDep');
  const destSelect = $('mDest');
  if (!typeSelect || !depSelect || !destSelect) throw new Error('Flight menu is missing its aircraft or route selectors');

  typeSelect.innerHTML = '';
  for (const [id, type] of Object.entries(TYPES)) addOption(typeSelect, id, (type.name || id) + ' · ' + id);
  typeSelect.value = TYPES[query.get('type')] ? query.get('type') : 'A20N';

  const fillStands = () => {
    const airport = airportById(depSelect.value);
    const standSelect = $('mStand');
    if (!standSelect || !airport) return;
    standSelect.innerHTML = '';
    const gates = airport.gates || [];
    for (const gate of gates) addOption(standSelect, gate.id, (gate.cargo ? 'Cargo ' : 'Gate ') + gate.id);
    if (standSelect.options.length) standSelect.selectedIndex = 0;
  };

  fillAirlines(TYPES[typeSelect.value], airlineSelect);
  depSelect.innerHTML = '';
  destSelect.innerHTML = '';
  for (const airport of AIRPORTS) {
    const label = airport.id + '  ' + airport.name;
    addOption(depSelect, airport.id, label);
    addOption(destSelect, airport.id, label);
  }
  depSelect.value = airportById(query.get('dep'))?.id || AIRPORTS[0]?.id || '';
  destSelect.value = airportById(query.get('dest'))?.id || AIRPORTS[1]?.id || AIRPORTS[0]?.id || '';
  fillRunways(airportById(depSelect.value), $('mDepRwy'));
  fillRunways(airportById(destSelect.value), $('mArrRwy'));
  fillStands();

  typeSelect.onchange = () => {
    fillAirlines(TYPES[typeSelect.value], airlineSelect);
    fillStands();
  };
  depSelect.onchange = () => {
    fillStands();
    fillRunways(airportById(depSelect.value), $('mDepRwy'));
    updateRouteMap();
  };
  destSelect.onchange = () => {
    fillRunways(airportById(destSelect.value), $('mArrRwy'));
    updateRouteMap();
  };
  $('mGlobeTarget')?.addEventListener('change', updateRouteMap);

  const time = $('mTime');
  if (time) {
    time.value = String(G.hours);
    const updateTime = () => {
      G.hours = clamp(Number(time.value) || 0, 0, 24);
      const label = $('mTimeV');
      if (label) label.textContent = pad(Math.floor(G.hours), 2) + ':' + pad(Math.round((G.hours % 1) * 60), 2);
    };
    time.addEventListener('input', updateTime);
    updateTime();
  }

  const season = $('mSeason');
  if (season) {
    season.addEventListener('change', () => setSeason(season.value));
    setSeason(season.value);
  }
  const weather = $('mWx');
  if (weather) {
    weather.addEventListener('change', () => setWeather(weather.value));
  }
  const turbulence = $('mTurb');
  if (turbulence) {
    turbulence.addEventListener('input', () => setTurbulence(turbulence.value));
  }
  const traffic = $('mTraffic');
  if (traffic) {
    G.trafficLevel = clamp(Number(traffic.value) || 0, 0, 3);
    traffic.addEventListener('change', () => { G.trafficLevel = clamp(Number(traffic.value) || 0, 0, 3); });
  }
  const graphics = $('mGfx');
  if (graphics) {
    graphics.value = String(G.gfx);
    graphics.addEventListener('change', () => applyQuality(graphics.value));
  }
  const density = $('mDensity');
  if (density) {
    density.value = String(G.sceneryDensity);
    density.addEventListener('change', () => setDensity(density.value));
  }

  G.globeMap = new GlobeMap($('mGlobeMap'), {
    airports: AIRPORTS,
    continents: CONTINENTS,
    onSelect(id) {
      const target = $('mGlobeTarget')?.value || 'dep';
      const select = target === 'dest' ? destSelect : depSelect;
      if (airportById(id)) {
        select.value = id;
        select.dispatchEvent(new Event('change'));
      }
    },
  });
  updateRouteMap();
  const info = $('mInfo');
  if (info) info.textContent = AIRPORTS.length + ' airports · ' + Object.keys(TYPES).length + ' aircraft types · global route map';
}

function setWeather(value) {
  G.wxMode = value || 'DYNAMIC';
  if (!G.weather) return;
  if (G.wxMode === 'DYNAMIC') G.weather.unlock();
  else G.weather.setAll(G.wxMode);
  if ($('pWx')) $('pWx').value = G.wxMode;
}
function setTurbulence(value) {
  const level = clamp(Number(value) || 35, 1, 100);
  if (G.weather) G.weather.turbulenceIntensity = level;
  for (const id of ['mTurbV', 'pTurbV']) {
    const label = $(id);
    if (label) label.textContent = level + ' / 100';
  }
  if ($('mTurb')) $('mTurb').value = String(level);
  if ($('pTurb')) $('pTurb').value = String(level);
}

function bindRuntimeUI() {
  $('mFly')?.addEventListener('click', () => startFlight());
  $('mHelp')?.addEventListener('click', () => $('helpPanel')?.classList.toggle('hidden'));
  $('mJoy')?.addEventListener('click', openJoystickPanel);
  $('pJoy')?.addEventListener('click', openJoystickPanel);
  $('pResume')?.addEventListener('click', () => setPaused(false));
  $('pMenu')?.addEventListener('click', returnToMenu);
  $('pTime')?.addEventListener('input', (event) => {
    G.hours = clamp(Number(event.target.value) || 0, 0, 24);
    const label = $('pTimeV');
    if (label) label.textContent = pad(Math.floor(G.hours), 2) + ':' + pad(Math.round((G.hours % 1) * 60), 2);
  });
  $('pTimeScale')?.addEventListener('change', (event) => { G.timeScale = clamp(Number(event.target.value) || 1, 1, 240); });
  $('pSimRate')?.addEventListener('change', (event) => { G.simRate = clamp(Number(event.target.value) || 1, 1, 4); });
  $('pWx')?.addEventListener('change', (event) => setWeather(event.target.value));
  $('pTurb')?.addEventListener('input', (event) => setTurbulence(event.target.value));
  setTurbulence($('mTurb')?.value || 35);
  $('hudBtns').innerHTML =
    '<button type="button" data-hud="atc">ATC</button>' +
    '<button type="button" data-hud="ground">Ground</button>' +
    '<button type="button" data-hud="view">Camera</button>' +
    '<button type="button" data-hud="pause">Pause</button>';
  $('hudBtns').querySelectorAll('button').forEach((button) => {
    button.addEventListener('click', () => {
      const action = button.dataset.hud;
      if (action === 'atc') G.atc?.togglePanel();
      else if (action === 'ground') G.ground?.togglePanel();
      else if (action === 'view') cycleView();
      else if (action === 'pause') setPaused(!G.paused);
    });
  });
}

function openJoystickPanel() {
  const panel = G.joyPanel;
  if (!panel) return;
  if (typeof panel.open === 'function') panel.open();
  else if (typeof panel.toggle === 'function') panel.toggle();
  else if (typeof panel.show === 'function') panel.show();
  else say('Connect a joystick or gamepad, then assign axes in the joystick setup panel.', 'pilot');
}

function setMenuCamera(airport) {
  if (!airport) return;
  G.menuFocus = new THREE.Vector3(airport.x, airport.elev || 0, airport.z);
  camera.position.set(airport.x + 1450, (airport.elev || 0) + 850, airport.z + 1850);
  camera.up.set(0, 1, 0);
  camera.lookAt(G.menuFocus);
}

function gateOrigin(gate, visual) {
  const forward = headingVec(gate.hdg);
  const noseOffset = visual?.info?.xN || 20;
  return {
    x: gate.nose.x - forward.x * (noseOffset + 1.2),
    z: gate.nose.z - forward.z * (noseOffset + 1.2),
  };
}

function setPlayerCamera(P) {
  if (!P) return;
  const fm = P.fm;
  P.cockpit.group.visible = G.view === 'cockpit';
  if (G.view === 'cockpit') {
    const eye = P.cockpit.eye(0).applyQuaternion(fm.q).add(fm.pos);
    const forward = new THREE.Vector3(1, 0, 0).applyQuaternion(fm.q);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(fm.q);
    camera.up.copy(up);
    camera.position.copy(eye);
    camera.lookAt(eye.clone().add(forward));
  } else {
    const offset = new THREE.Vector3(-48, 19, 0).applyQuaternion(fm.q);
    const forward = new THREE.Vector3(1, 0, 0).applyQuaternion(fm.q);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(fm.q);
    camera.position.copy(fm.pos).add(offset);
    camera.up.copy(up);
    camera.lookAt(fm.pos.clone().addScaledVector(forward, 8));
  }
}

function startFlight() {
  if (G.started) return;
  try {
    G.lastError = null;
    const typeId = $('mType')?.value || 'A20N';
    const type = TYPES[typeId];
    if (!type) throw new Error('The selected aircraft type is not available');

    const carrierOptions = liveriesFor(type);
    const airlineId = carrierOptions.some((a) => a.id === $('mAirline')?.value)
      ? $('mAirline').value
      : carrierOptions[0]?.id;
    const airline = AIRLINES.find((a) => a.id === airlineId) || carrierOptions[0];
    if (!airlineId) throw new Error('No airline livery is available for this aircraft');

    const dep = airportById($('mDep')?.value);
    const dest = airportById($('mDest')?.value);
    if (!dep || !dest) throw new Error('Choose a valid departure and destination airport');
    const gate = (dep.gates || []).find((item) => item.id === $('mStand')?.value) || dep.gates?.[0] || null;
    const state = $('mState')?.value || 'gate';
    if (state === 'gate' && !gate) throw new Error('The selected airport has no available stand');

    const departureRunway = selectedRunway(dep, 'mDepRwy', type, 'departure');
    const arrivalRunway = selectedRunway(dest, 'mArrRwy', type, 'arrival');
    if (!departureRunway || !arrivalRunway) throw new Error('No usable runway end was found for this route');

    const visual = new AircraftVisual(typeId, airlineId, {
      player: true,
      wingtip: $('mWingtip')?.value || null,
    });
    scene.add(visual.root);

    const fm = new FlightModel(type);
    if (visual.contacts && visual.gearH) fm.setContacts(visual.contacts, visual.gearH);
    const sys = new Systems(type, fm);
    const ap = new Autopilot(fm, sys);
    ap.weather = G.weather;

    const P = {
      typeId, airlineId, airline, t: type, type,
      vis: visual, fm, sys, ap,
      dep, dest, gate: state === 'gate' ? gate : null,
      depRw: departureRunway, arrRw: arrivalRunway,
      callsign: airlineId.slice(0, 3).toUpperCase() + '101',
      phase: state === 'gate' ? 'gate' : state === 'runway' ? 'lineup' : 'final',
      lever: { value: state === 'gate' ? 0 : 0.08 },
      rudTrim: 0, stickPitch: 0, stickRoll: 0,
      hours: () => G.hours,
      wind: (airport) => {
        const sample = weatherFor(airport);
        return { dir: sample.windDir, spd: sample.windSpd };
      },
      depRunway: (airport) => airport === dep ? departureRunway : bestRunwayEnd(
        airport, weatherFor(airport).windDir, weatherFor(airport).windSpd, type, { operation: 'departure' },
      ),
      onRoute: (route) => { P.ap.route = route; },
      setLever: (value) => { P.lever.value = clamp(Number(value) || 0, 0, 1); },
      gearToggle: () => { P.fm.ctl.gearDown = !P.fm.ctl.gearDown; },
      onChime: () => G.audio.chime?.(),
      sim: null, cdu: null, cockpit: null,
      comActive: () => '121.500', comStby: () => '121.500',
      comSwap: () => {}, comTune: () => {}, comStbyNum: () => 121.5,
    };
    P.sim = P;

    if (state === 'gate') {
      const origin = gateOrigin(gate, visual);
      const ground = surfaceAt(origin.x, origin.z);
      fm.placeOnGround(origin.x, Number.isFinite(ground.h) ? ground.h : (dep.elev || 0), origin.z, gate.hdg);
      fm.ctl.gearDown = true;
      fm.ctl.park = true;
      sys.atGate();
      gate.occupied = 'PLR';
    } else if (state === 'runway') {
      const end = departureRunway.end;
      const heading = headingVec(end.hdg);
      const x = end.thr.x + heading.x * 380;
      const z = end.thr.z + heading.z * 380;
      const ground = surfaceAt(x, z);
      fm.placeOnGround(x, Number.isFinite(ground.h) ? ground.h : (dep.elev || 0), z, end.hdg);
      fm.ctl.gearDown = true;
      fm.ctl.park = false;
      sys.readyToFly(false);
    } else {
      const end = arrivalRunway.end;
      const heading = headingVec(end.hdg);
      const x = end.thr.x - heading.x * 10 * NM;
      const z = end.thr.z - heading.z * 10 * NM;
      const altitude = (dest.elev || 0) + 3200 * FT;
      fm.placeInAir(x, altitude, z, end.hdg, (type.vref + 25) * KT);
      fm.ctl.gearDown = true;
      fm.ctl.flapIdx = Math.min(2, (fm.detents || []).length - 1);
      fm.ctl.park = false;
      P.lever.value = 0.58;
      sys.readyToFly(true);
    }

    P.cdu = new CDU(P);
    P.cdu.orig = dep;
    P.cdu.dest = dest;
    try { P.cdu._build(); } catch (routeError) { console.warn('FMS route setup:', routeError); }
    const ils = ilsFor(dest.id, arrivalRunway.end.name);
    if (ils) {
      P.ap.tuneILS(ils);
      if (P.ap.route) P.ap.route.ils = ils;
    }
    if (state === 'final') {
      P.ap.armed.loc = true;
      P.ap.armed.gs = true;
    }

    P.cockpit = new Cockpit(visual, P);
    visual.root.position.copy(fm.pos);
    visual.root.quaternion.copy(fm.q);
    visual.root.updateMatrixWorld(true);
    G.player = P;
    G.started = true;
    G.paused = false;
    G.view = 'cockpit';
    $('menu')?.classList.add('hidden');
    $('hud')?.classList.remove('hidden');
    $('pausePanel')?.classList.add('hidden');
    $('atcPanel')?.classList.add('hidden');
    $('groundPanel')?.classList.add('hidden');

    if (state === 'gate') G.ground.attachPlayer(P);
    G.traffic.reset(G.trafficLevel, P);
    G.atc.startFlight(P, state);
    G.atc.flight.depRw = departureRunway;
    if (state === 'final') G.atc.flight.arrRw = arrivalRunway;
    G.audio.start?.();
    syncVisual(visual, fm, sys, {
      night: G.sky.nightFactor, humidity: weatherFor(fm.pos).cover,
      turbulenceY: 0, cloudDensity: G.weather.cloudDensityAt(fm.pos), dt: 0,
    });
    setPlayerCamera(P);
    say('Flight started · ' + dep.id + ' to ' + dest.id + ' · ' + type.name, 'pilot');
    if (state === 'gate') say('At gate ' + gate.id + '. Configure the aircraft and request pushback when ready.', 'ai', 'Ground');
  } catch (error) {
    G.lastError = error?.stack || String(error);
    console.error('Unable to start flight:', error);
    say('Could not start flight: ' + (error?.message || String(error)), 'warn');
    G.started = false;
  }
}

function cycleView() {
  G.view = G.view === 'cockpit' ? 'external' : 'cockpit';
  if (G.player) setPlayerCamera(G.player);
}

function setPaused(value) {
  G.paused = !!value;
  $('pausePanel')?.classList.toggle('hidden', !G.paused);
  if (G.paused) {
    if ($('pTime')) $('pTime').value = String(G.hours);
    if ($('pTimeScale')) $('pTimeScale').value = String(G.timeScale);
    if ($('pSimRate')) $('pSimRate').value = String(G.simRate);
    if ($('pWx')) $('pWx').value = G.wxMode;
    if ($('pTurb')) $('pTurb').value = String(G.weather.turbulenceIntensity);
    const label = $('pTimeV');
    if (label) label.textContent = pad(Math.floor(G.hours), 2) + ':' + pad(Math.round((G.hours % 1) * 60), 2);
  }
}

function returnToMenu() {
  const P = G.player;
  if (P) {
    G.ground?.detachPlayer(P);
    P.vis?.dispose?.();
    if (P.vis?.root?.parent) P.vis.root.parent.remove(P.vis.root);
    P.cockpit?.group?.removeFromParent?.();
    P.gate && (P.gate.occupied = null);
  }
  G.player = null;
  G.traffic?.reset(0, null);
  G.atc?.closePanel();
  G.ground?.closePanel();
  G.started = false;
  G.paused = false;
  G.view = 'cockpit';
  $('hud')?.classList.add('hidden');
  $('pausePanel')?.classList.add('hidden');
  $('menu')?.classList.remove('hidden');
  setMenuCamera(airportById($('mDep')?.value) || AIRPORTS[0]);
}

function updatePlayer(dt) {
  const P = G.player;
  if (!P || G.paused) return;
  const axes = input.update(dt) || {};
  const joy = input.joy?.state || {};
  const fm = P.fm;

  let throttle = P.lever.value;
  let throttleMoved = false;
  if (Number.isFinite(joy.throttle)) {
    const next = clamp(joy.throttle, 0, 1);
    if (Math.abs(next - throttle) > 0.015) throttleMoved = true;
    throttle = next;
  }
  if (input.down('ArrowUp') || input.down('PageUp')) { throttle = clamp(throttle + dt * 0.42, 0, 1); throttleMoved = true; }
  if (input.down('ArrowDown') || input.down('PageDown')) { throttle = clamp(throttle - dt * 0.42, 0, 1); throttleMoved = true; }
  P.lever.value = throttle;

  const controls = {
    pitch: axes.pitch || 0,
    roll: axes.roll || 0,
    yaw: axes.yaw || 0,
    tiller: axes.yaw || 0,
    brakeL: Math.max(Number(joy.brakeL) || 0, input.down('Space') ? 0.85 : 0),
    brakeR: Math.max(Number(joy.brakeR) || 0, input.down('Space') ? 0.85 : 0),
    thr: { moved: throttleMoved, v: fm.eng.map(() => throttle) },
    rev: input.down('KeyR'),
    toga: input.down('KeyY'),
  };

  const simDt = Math.min(0.08, dt * G.simRate);
  G.world.dT = simDt;
  P.sys.update(simDt);
  P.ap.update(simDt, controls);
  if (!P.ap.mcp.at) fm.ctl.thr.fill(throttle);
  fm.step(simDt, G.world);
  if (fm.crashed) {
    const crash = $('crash');
    if (crash) {
      crash.innerHTML = '<strong>Aircraft stopped</strong><p>' + String(fm.crashReason || 'Flight model reports a crash.') + '</p><button id="crashMenu">Return to menu</button>';
      crash.classList.remove('hidden');
      $('crashMenu').onclick = returnToMenu;
    }
  }

  const wx = weatherFor(fm.pos);
  const cloudDensity = G.weather.cloudDensityAt(fm.pos);
  const turbulence = G.weather.turbulenceAt(fm.pos, fm.out.agl || 0);
  if (G.turbulenceTimer == null || G.turbulenceTimer <= 0) {
    G.turbulenceTimer = 0.22 + Math.random() * 0.55;
    G.turbulenceX = (Math.random() - 0.5) * 2;
    G.turbulenceY = (Math.random() - 0.5) * 2;
    G.turbulenceZ = (Math.random() - 0.5) * 2;
  }
  G.turbulenceTimer -= dt;
  const turbulenceScale = turbulence * clamp(G.weather.turbulenceIntensity / 35, 0.04, 2.8);
  G.world.turb.set(
    G.turbulenceX * turbulenceScale * 0.32,
    G.turbulenceY * turbulenceScale * 0.72,
    G.turbulenceZ * turbulenceScale * 0.32,
  );

  syncVisual(P.vis, fm, P.sys, {
    night: G.sky.nightFactor,
    humidity: wx.cover,
    turbulenceY: G.world.turb.y,
    cloudDensity,
    dt: simDt,
  });
  P.vis.update(simDt, camera.position, G.t);
  P.cockpit.update(simDt, {
    fm, ap: P.ap, sys: P.sys, t: P.t,
    fam: P.cockpit.fam, powered: !!(P.sys.ac || P.sys.dc),
    baro: 1013, wind: { dir: wx.windDir, spd: wx.windSpd },
    time: G.hours, route: P.ap.route, cdu: P.cdu,
    weather: G.weather.cells, airports: AIRPORTS, fixes: FIXES,
    traffic: G.traffic.flights, ndMode: 'ARC', ndRange: 40,
    wxRadar: false, flapLabel: 'F' + String(fm.ctl.flapIdx),
    sdPage: 'ENG', doors: P.vis.state.doors, brakeTemp: fm.brakeTemp || [],
  });
  setPlayerCamera(P);
  if (G.audio) {
    const engines = fm.eng || [];
    G.audio.update?.({
      n1: engines[0]?.n1 || 0, n2: engines[1]?.n1 || engines[0]?.n1 || 0,
      prop: engines[0]?.prop || 0, ias: fm.out.ias || 0,
      onGround: fm.onGround, gs: fm.out.gs || 0,
      inside: G.view === 'cockpit', rain: wx.precip,
      dist: G.view === 'cockpit' ? 0 : 45, apu: P.sys.apuN || 0,
    });
  }
}

function updateWorld(dt) {
  G.t += dt;
  G.hours = (G.hours + dt * G.timeScale / 3600) % 24;
  G.weather.update(dt, G.timeScale);

  const P = G.player;
  const focus = P ? P.fm.pos : G.menuFocus || camera.position;
  const camPos = camera.position;
  const wx = weatherFor(focus);
  const cloudDensity = G.weather.cloudDensityAt(focus);
  const belowBase = focus.y <= wx.base;
  const cameraVelocity = P ? P.fm.vel : G.clockVelocity;
  G.sky.update(G.hours, camPos, focus, {
    dayOfYear: G.dayOfYear, cover: wx.cover, vis: wx.vis,
    precip: wx.precip, inCloud: cloudDensity,
  });
  G.terrain.update(camPos, G.quality.terrainBudget);
  G.water.update(G.t, camPos, 1 + wx.windSpd * 0.015);
  G.weather.updateClouds(camPos, G.sky, dt, P ? P.fm.pos : null);
  G.weather.updateRain(camPos, cameraVelocity, wx.precip, dt, belowBase, G.winter);
  G.weather.updateSnow(camPos, cameraVelocity, G.winter, wx.precip, wx.cover, belowBase, dt);

  const wind = { dir: wx.windDir, spd: wx.windSpd };
  G.airports.update(G.t, camPos, G.sky.nightFactor, clamp((10000 - wx.vis) / 10000, 0, 1), wind);
  G.cities.update(G.sky.nightFactor, camPos, dt);
  const agl = P ? P.fm.out.agl || 0 : 10000;
  G.veg.update(camPos, agl);
  G.ground.update(dt);
  if (P && !G.paused) {
    const simDt = Math.min(0.08, dt * G.simRate);
    G.traffic.update(simDt);
    G.atc.update(simDt);
  }
  dynamicResolution.sample(dt);
}

function updateHud() {
  const P = G.player;
  if (!P) return;
  const fm = P.fm;
  const speed = Math.round((fm.out.ias || 0) / KT);
  const altitude = Math.round((fm.pos.y || 0) / FT);
  const heading = pad(Math.round(fm.heading || 0), 3);
  const label = $('hudData');
  if (label) label.textContent = P.callsign + '  ·  ' + speed + ' KIAS  ·  ALT ' + altitude.toLocaleString() + ' FT  ·  HDG ' + heading;
}

function frame(dt) {
  G.frameNo++;
  if (G.player && !G.paused) updatePlayer(dt);
  else if (!G.started) {
    const airport = airportById($('mDep')?.value) || AIRPORTS[0];
    if (airport) {
      G.menuCam.ang += dt * 0.035;
      camera.position.set(
        airport.x + Math.cos(G.menuCam.ang) * 1500,
        (airport.elev || 0) + 850,
        airport.z + Math.sin(G.menuCam.ang) * 1900,
      );
      camera.up.set(0, 1, 0);
      camera.lookAt(airport.x, airport.elev || 0, airport.z);
    }
  }
  updateWorld(dt);
  updateHud();
  G.earth.render(renderer, scene, camera);
}

let lastFrame = performance.now();
let loopStarted = false;
function loop() {
  const now = performance.now();
  const dt = clamp((now - lastFrame) / 1000, 0, 0.05);
  lastFrame = now;
  try {
    frame(dt);
    G.lastError = null;
  } catch (error) {
    G.lastError = error?.stack || String(error);
    console.error('Skyreach frame error:', error);
  }
  requestAnimationFrame(loop);
}
function startLoop() {
  if (loopStarted) return;
  loopStarted = true;
  lastFrame = performance.now();
  requestAnimationFrame(loop);
}

window.addEventListener('keydown', (event) => {
  if (event.repeat) return;
  const code = event.code;
  if (code === 'Escape') {
    if (G.player) setPaused(!G.paused);
  } else if (code === 'KeyT' && G.player) {
    G.atc.togglePanel();
  } else if (code === 'KeyK' && G.player) {
    G.ground.togglePanel();
  } else if (code === 'KeyC' && G.player) {
    cycleView();
  } else if (code === 'KeyG' && G.player) {
    G.player.gearToggle();
  } else if (code === 'KeyF' && G.player) {
    const fm = G.player.fm;
    fm.ctl.flapIdx = (fm.ctl.flapIdx + 1) % Math.max(1, fm.detents.length);
  } else if (code === 'KeyB' && G.player) {
    G.player.fm.ctl.park = !G.player.fm.ctl.park;
  }
});

G.startFlight = startFlight;
G.returnToMenu = returnToMenu;
G.setPaused = setPaused;
G.applyQuality = applyQuality;
G.setDensity = setDensity;
G.setWeather = setWeather;
G.setTurbulence = setTurbulence;

window.addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = Math.max(0.1, innerWidth / Math.max(1, innerHeight));
  camera.updateProjectionMatrix();
  G.globeMap?.draw?.();
});

boot().then((ready) => {
  if (ready) startLoop();
});
