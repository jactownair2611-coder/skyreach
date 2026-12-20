// Skyreach Flight Simulator - main entry: world, player aircraft, cameras, input, HUD and game loop.
import * as THREE from 'three';
import { DEG, RAD, KT, FT, NM, clamp, lerp, smoothstep, wrap360, angDiff, headingVec, pad } from './core/math.js';
import { Input } from './core/input.js';
import { Audio } from './core/audio.js';
import { AIRPORTS, CITIES, CONTINENTS, WORLD, airportById, surfaceAt, heightAt, nearestAirport, MAP_HALF, greatCircleDistance, mapEastScaleAt, wrapWorldX } from './world/geography.js';
import { Terrain } from './world/terrain.js';
import { Water } from './world/water.js';
import { SkySystem } from './world/sky.js';
import { Vegetation } from './world/vegetation.js';
import { Cities } from './world/cities.js';
import { Airports } from './world/airports.js';
import { Weather } from './world/weather.js';
import { AircraftVisual } from './aircraft/model.js';
import { TYPES, AIRLINES, liveriesFor } from './aircraft/types.js';
import { FlightModel, flapDetents } from './sim/flight.js';
import { Systems } from './sim/systems.js';
import { Autopilot } from './sim/autopilot.js';
import { bestRunwayEnd, ilsFor, freqsFor, FIXES, routeDistRemaining } from './sim/nav.js';
import { syncVisual } from './sim/visualSync.js';
import { CDU } from './cockpit/cdu.js';
import { Cockpit } from './cockpit/cockpit.js';
import { Copilot } from './cockpit/copilot.js';
import { FlightTablet } from './cockpit/tablet.js';
import { GroundOps } from './ground/ground.js';
import { Traffic } from './ai/traffic.js';
import { FlatMap } from './world/flatMap.js';
import { ATC } from './atc/atc.js';
import { JoystickPanel } from './ui/joystickPanel.js';
import { QUALITY, detectTier, gpuName, DynamicResolution } from './core/quality.js';

const $ = (id) => document.getElementById(id);
const q = new URLSearchParams(location.search);
const G = window.G = {
  hours: 9.5, dayOfYear: clamp(Math.round(Number(q.get('day')) || 172), 1, 365),
  timeScale: 1, simRate: 1, paused: false, started: false, t: 0, view: 'cockpit',
  gfx: 1, wxMode: 'DYNAMIC', trafficLevel: 2, sceneryDensity: 0.5, msgs: [], menuCam: { ang: 0 },
};

// ------------------------------------------------------------------ renderer / scene
G.gpu = gpuName();
G.autoGfx = detectTier(G.gpu);
{ const saved = q.get('gfx');
  G.gfx = saved != null && saved !== '' && QUALITY[+saved] ? +saved : G.autoGfx; }
G.quality = QUALITY[G.gfx];
// MSAA is expensive on integrated GPUs; it is fixed at context creation so decide it from the boot tier
const renderer = new THREE.WebGLRenderer({ antialias: G.gfx >= 2, logarithmicDepthBuffer: true, powerPreference: 'high-performance' });
const dynRes = new DynamicResolution(renderer);
dynRes.configure(G.quality);
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = G.quality.shadows;
renderer.shadowMap.type = G.quality.soft ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
$('app').appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.05, 600000);
scene.add(camera);
G.scene = scene; G.renderer = renderer; G.camera = camera;
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });
const input = new Input();
G.input = input;
const joyPanel = new JoystickPanel(input.joy);
G.joyPanel = joyPanel;
addEventListener('gamepadconnected', (e) => {
  const name = e.gamepad.id.replace(/\s*\(.*?\)\s*/g, ' ').trim();
  if (G.started) say(`Joystick connected: ${name}. Open Menu (Esc) > Joystick setup to check or change the axis assignments.`, 'pilot');
});
const audio = G.audio = new Audio();

// ------------------------------------------------------------------ messages
export function say(text, kind = 'atc', who = '') {
  const el = document.createElement('div');
  el.className = 'msg ' + kind;
  if (who && text.startsWith(who + ':')) text = text.slice(who.length + 1).trim();
  else if (who) { const m = /^([A-Z][a-z]+): /.exec(text); if (m && kind === 'ai') { who = m[1]; text = text.slice(m[0].length); } }
  el.innerHTML = who ? `<b>${who}:</b> ${text}` : text;
  $('msgs').appendChild(el);
  G.msgs.push({ t: G.t, kind, who, text });
  if (G.msgs.length > 60) G.msgs.shift();
  while ($('msgs').children.length > 7) $('msgs').firstChild.remove();
  setTimeout(() => el.remove(), kind === 'ai' ? 12000 : 20000);
}
G.say = say;

// ------------------------------------------------------------------ loading
const loadStep = async (pct, text) => { window.__skyStarted = true; $('loadBar').style.width = pct + '%'; $('loadText').textContent = text; await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0))); };
async function boot() {
  try {
    await loadStep(5, 'Building sky and atmosphere');
    G.sky = new SkySystem(scene, renderer);
    await loadStep(15, 'Generating terrain');
    G.terrain = new Terrain(scene);
    await loadStep(30, 'Filling oceans, rivers and lakes');
    G.water = new Water(scene);
    await loadStep(40, 'Planting forests');
    G.veg = new Vegetation(scene);
    await loadStep(52, 'Preparing nearby city scenery');
    G.cities = new Cities(scene);
    await loadStep(68, `Constructing ${AIRPORTS.length} airports`);
    G.airports = new Airports(scene);
    await loadStep(78, 'Spinning up regional weather');
    G.weather = new Weather(scene, Math.floor(Math.random() * 0x7fffffff)); // new regional weather layout each session
    // Keep every built runway available. Wind, aircraft performance and occupancy
    // determine the preferred runway; the airport no longer randomly closes runways.
    for (const ap of AIRPORTS) ap.activeRunwayIds = ap.runways.map((rw) => rw.id);
    await loadStep(84, 'Ground services and jetbridges');
    G.ground = new GroundOps(G);
    await loadStep(90, 'Air traffic control');
    G.atc = new ATC(G);
    G.traffic = new Traffic(G);
    await loadStep(96, 'Preparing menu');
    applyQuality(G.gfx);
    buildMenu();
    $('loading').classList.add('hidden');
    $('menu').classList.remove('hidden');
    G.menuCam = { ang: 0 };
    if (q.get('autostart')) startFlight();
    return true;
  } catch (e) {
    console.error(e);
    $('loadText').textContent = 'Error: ' + e.message + (e.stack ? '\n' + String(e.stack).split('\n').slice(0, 3).join('\n') : '');
    $('loadText').style.whiteSpace = 'pre-wrap';
    G.lastError = e && (e.stack || e.message) || String(e);
    return false;
  }
}

// ------------------------------------------------------------------ menu
function opt(sel, v, t) { const o = document.createElement('option'); o.value = v; o.textContent = t; sel.appendChild(o); }
function buildMenu() {
  const mType = $('mType'), mAir = $('mAirline'), mDep = $('mDep'), mDest = $('mDest');
  const aircraftGroups = [['Airliners - narrowbody', 'narrow'], ['Airliners - widebody', 'wide'], ['Airliners - jumbo', 'jumbo'], ['Regional jets', 'regional'], ['Turboprops', 'turboprop'], ['Business jets', 'bizjet'], ['General aviation', 'ga']];
  let lastAircraftId = q.get('type') || 'A20N';
  const fillAircraftOptions = (query = '') => {
    const needle = query.trim().toLowerCase();
    // Keep the full aircraft catalogue available, regardless of the selected airline.
    // Airline fleets only determine which liveries are compatible with this aircraft.
    const matches = Object.entries(TYPES).filter(([id, t]) =>
      !needle || [id, t.name, t.maker, t.cat].join(' ').toLowerCase().includes(needle));
    const previous = TYPES[mType.value] ? mType.value : lastAircraftId;
    mType.innerHTML = '';
    for (const [label, cat] of aircraftGroups) {
      const og = document.createElement('optgroup'); og.label = label;
      for (const [id, t] of matches) if (t.cat === cat) opt(og, id, `${t.name}${t.cargo ? ' (cargo)' : ''} — ${id}`);
      if (og.children.length) mType.appendChild(og);
    }
    if (!matches.length) {
      const noMatch = document.createElement('option'); noMatch.value = ''; noMatch.textContent = 'No matching aircraft'; noMatch.disabled = true; noMatch.selected = true;
      mType.appendChild(noMatch); mType.disabled = true; return false;
    }
    mType.disabled = false;
    mType.value = matches.some(([id]) => id === previous) ? previous : matches[0][0];
    lastAircraftId = mType.value;
    return true;
  };
  fillAircraftOptions();
  const mWingtip = $('mWingtip'), mWingtipLabel = $('mWingtipLabel');
  const wingtipChoices = (id) => {
    const variants = {
      B738: [['blended', 'Blended winglets'], ['scimitar', 'Split Scimitar winglets'], ['none', 'No winglets']],
      B38M: [['maxAT', 'Boeing Advanced Technology winglet']],
      A20N: [['sharklet', 'Airbus Sharklets'], ['a320fence', 'Classic Airbus wingtip fence'], ['none', 'No winglets']],
      A21N: [['sharklet', 'Airbus Sharklets'], ['a320fence', 'Classic Airbus wingtip fence'], ['none', 'No winglets']],
      A333: [['a330', 'A330 upper/lower wingtip fence'], ['none', 'No wingtip fence']],
      B763F: [['blended', 'APB blended winglets'], ['none', 'No winglets']],
      E175: [['canted', 'Embraer canted winglets'], ['none', 'Clean wingtip']],
      E170: [['canted', 'Embraer canted winglets'], ['none', 'Clean wingtip']],
      E190: [['canted', 'Embraer canted winglets'], ['none', 'Clean wingtip']],
      E195: [['canted', 'Embraer canted winglets'], ['none', 'Clean wingtip']],
      E290: [['raked', 'Swept-back wingtip (no winglet)']],
      E175E2: [['raked', 'Swept-back wingtip (no winglet)']],
      E195E2: [['raked', 'Swept-back wingtip (no winglet)']],
      S2000: [['none', 'Clean wingtip']],
      SF34: [['none', 'Clean wingtip']],
    };
    return variants[id] || [[TYPES[id]?.wingtip || 'none', 'Factory configuration']];
  };
  const fillWingtip = () => {
    const id = mType.value, choices = wingtipChoices(id);
    mWingtip.innerHTML = '';
    for (const [value, label] of choices) opt(mWingtip, value, label);
    const factory = TYPES[id]?.wingtip || choices[0][0];
    mWingtip.value = choices.some(([v]) => v === factory) ? factory : choices[0][0];
    mWingtip.disabled = choices.length < 2;
    mWingtipLabel.classList.toggle('disabled', choices.length < 2);
    mWingtipLabel.style.display = choices.length > 1 ? '' : 'none';
  };
  const fillAirlines = () => {
    const t = TYPES[mType.value], previous = mAir.value;
    mAir.innerHTML = '';
    for (const a of liveriesFor(t)) opt(mAir, a.id, a.private && a.title === false ? `Private owner (${a.id})` : a.name);
    if (mAir.options.length) {
      mAir.value = [...mAir.options].some((o) => o.value === previous) ? previous : mAir.options[0].value;
    }
  };
  for (const ap of AIRPORTS) { opt(mDep, ap.id, `${ap.id}  ${ap.name}`); opt(mDest, ap.id, `${ap.id}  ${ap.name}`); }
  fillAircraftOptions($('mAircraftSearch')?.value || ''); fillAirlines(); fillWingtip();
  { const g = $('mGfx'); g.value = String(G.gfx);
    for (const o of g.options) if (+o.value === G.autoGfx) o.textContent += ' (recommended)';
    g.onchange = () => applyQuality(+g.value); }
  mDep.value = q.get('dep') || 'SPMI'; mDest.value = q.get('dest') || 'SBWT';
  const fillRunways = (airport, select) => {
    select.innerHTML = '';
    for (const rw of airport.runways) for (const end of rw.ends) {
      const active = airport.activeRunwayIds?.includes(rw.id);
      opt(select, end.name, `${end.name} — Runway ${rw.id}${active ? ' (active)' : ' (manual override)'}`);
    }
    if (select.options.length) select.selectedIndex = 0;
  };
  fillRunways(airportById(mDep.value), $('mDepRwy'));
  fillRunways(airportById(mDest.value), $('mArrRwy'));
  const fillStands = () => {
    const ap = airportById(mDep.value), t = TYPES[mType.value], s = $('mStand'); s.innerHTML = '';
    for (const g of ap.gates) {
      if (t.cargo !== !!g.cargo && ap.gates.some((x) => !!x.cargo === !!t.cargo)) continue;
      opt(s, g.id, `${g.cargo ? 'Cargo stand' : 'Gate'} ${g.id}${g.jetbridge ? '  (jetbridge)' : '  (remote, stairs)'}`);
    }
  };
  fillStands();
  const worldMapCanvas = $('mWorldMap');
  G.worldMap?.destroy?.();
  const worldMap = G.worldMap = new FlatMap(worldMapCanvas, {
    airports: AIRPORTS, continents: CONTINENTS,
    onSelect: (id) => {
      const select = $('mWorldMapTarget').value === 'dest' ? mDest : mDep;
      select.value = id;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    },
  });
  const updateWorldMap = () => worldMap.setRoute(mDep.value, mDest.value);
  $('mWorldMapTarget').onchange = () => worldMap.setTarget($('mWorldMapTarget').value);
  worldMap.setTarget($('mWorldMapTarget').value);
  updateWorldMap();
  mType.onchange = () => {
    if (!TYPES[mType.value]) return;
    lastAircraftId = mType.value;
    fillAirlines();
    fillWingtip(); fillStands(); info();
  };
  mAir.onchange = () => {
    // Changing a livery never filters or changes the aircraft catalogue.
    info();
  };
  $('mAircraftSearch').oninput = () => {
    const before = lastAircraftId;
    const hasMatches = fillAircraftOptions($('mAircraftSearch').value);
    if (hasMatches && mType.value !== before) {
      lastAircraftId = mType.value; fillAirlines(); fillAircraftOptions($('mAircraftSearch').value);
      fillWingtip(); fillStands(); info();
    }
  };
  mDep.onchange = () => { fillStands(); fillRunways(airportById(mDep.value), $('mDepRwy')); info(); updateGlobe(); };
  mDest.onchange = () => { fillRunways(airportById(mDest.value), $('mArrRwy')); info(); updateGlobe(); };
  const mTime = $('mTime');
  mTime.value = q.has('time') ? q.get('time') : 9.5;
  const tv = () => { const h = +mTime.value; $('mTimeV').textContent = `${pad(Math.floor(h), 2)}:${pad(Math.round((h % 1) * 60), 2)}`; G.hours = h; };
  mTime.oninput = tv; tv();
  const mDensity = $('mDensity');
  mDensity.value = String(G.sceneryDensity);
  mDensity.onchange = () => applySceneryDensity(mDensity.value);
  const seasonForDay = (day) => day < 80 || day >= 355 ? 'winter' : day < 172 ? 'spring' : day < 265 ? 'summer' : 'autumn';
  const mSeason = $('mSeason');
  mSeason.value = seasonForDay(G.dayOfYear);
  mSeason.onchange = () => {
    G.dayOfYear = ({ winter: 15, spring: 105, summer: 172, autumn: 265 })[mSeason.value] || 172;
  };
  setTurbulenceIntensity(q.get('turb') || 35);
  $('mTurb').oninput = () => setTurbulenceIntensity($('mTurb').value);
  if (q.get('wx')) $('mWx').value = q.get('wx');
  if (q.get('state')) $('mState').value = q.get('state');
  if (q.get('traffic')) $('mTraffic').value = q.get('traffic');
  $('mWx').onchange = () => { applyWeather($('mWx').value); };
  function info() {
    const t = TYPES[mType.value], a = airportById(mDep.value), b = airportById(mDest.value);
    const d = greatCircleDistance(a.C, b.C) / NM;
    $('mInfo').textContent = `${t.name} - ${t.engines.single ? 1 : t.engines.n || (t.engines.type === 'rear' ? 2 : t.engines.pos.length * 2)} engine${t.engines.single ? '' : 's'}, MTOW ${(t.mass.mtow / 1000).toFixed(0)} t. ${a.name} to ${b.name}, ${d.toFixed(0)} nm direct.`;
  }
  info();
  $('mFly').onclick = () => startFlight();
  $('mSpot').onclick = () => startFlight({ spottingOnly: true });
  $('mHelp').onclick = () => toggleHelp(true);
}
function setTurbulenceIntensity(value) {
  const level = clamp(Math.round(+value || 35), 1, 100);
  if (G.weather) G.weather.turbulenceIntensity = level;
  for (const id of ['mTurb', 'pTurb']) { const el = $(id); if (el && +el.value !== level) el.value = String(level); }
  for (const id of ['mTurbV', 'pTurbV']) { const el = $(id); if (el) el.textContent = level + ' / 100'; }
}
function applyWeather(mode) {
  G.wxMode = mode;
  if (mode === 'DYNAMIC') G.weather.unlock(); else G.weather.setAll(mode);
}

// ------------------------------------------------------------------ player
function gateOrigin(g, vis) {
  const f = headingVec(g.hdg);
  return { x: g.nose.x - f.x * (vis.info.xN + 1.2), z: g.nose.z - f.z * (vis.info.xN + 1.2) };
}
// Apply a graphics tier to every subsystem (renderer, shadows, trees, cities, airports, clouds, traffic LOD).
function applyQuality(tier) {
  const Q = QUALITY[tier] || QUALITY[1];
  G.gfx = tier; G.quality = Q;
  dynRes.configure(Q);
  const sun = G.sky?.sun;
  if (sun) {
    const type = Q.soft ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    const changed = renderer.shadowMap.type !== type || sun.castShadow !== Q.shadows;
    renderer.shadowMap.enabled = Q.shadows;
    renderer.shadowMap.type = type;
    sun.castShadow = Q.shadows;
    if (sun.shadow.mapSize.x !== Q.shadowMap) {
      sun.shadow.mapSize.set(Q.shadowMap, Q.shadowMap);
      if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
    }
    renderer.shadowMap.autoUpdate = Q.shadowEvery <= 1;
    renderer.shadowMap.needsUpdate = true;
    if (changed) scene.traverse((o) => { if (o.material) for (const m of [].concat(o.material)) m.needsUpdate = true; });
  }
  G.veg?.setQuality(Q);
  G.cities?.setQuality(Q);
  G.veg?.setDensity(G.sceneryDensity ?? 0.5);
  G.cities?.setDensity(G.sceneryDensity ?? 0.5);
  G.airports?.setQuality(Q);
  G.weather?.setQuality(Q);
  if (G.terrain) { G.terrain.detailK = Q.terrainK; G.terrain.range = Q.terrainRange; }
  if (G.traffic) for (const f of G.traffic.flights || []) if (f.vis) f.vis.lodDist = Q.aiLod;
}
G.applyQuality = applyQuality;

// Recover cleanly from GPU resets instead of continuing to render into a lost WebGL context.
renderer.domElement.addEventListener('webglcontextlost', (event) => {
  event.preventDefault();
  G.contextLost = true;
  G.wasPausedBeforeContextLoss = G.paused;
  G.paused = true;
  console.warn('[Skyreach] WebGL context lost; simulation paused while the graphics device recovers.');
});
renderer.domElement.addEventListener('webglcontextrestored', () => {
  G.contextLost = false;
  try {
    applyQuality(0); // Return to the safest graphics tier after a GPU reset.
    G.paused = !!G.wasPausedBeforeContextLoss;
    last = performance.now();
    console.info('[Skyreach] WebGL context restored; running in Performance graphics mode.');
  } catch (error) {
    console.error('[Skyreach] Graphics recovery failed:', error);
    G.paused = true;
  }
});
function applySceneryDensity(value) {
  const density = clamp(Number(value) || 0.5, 0.25, 1);
  G.sceneryDensity = density;
  G.veg?.setDensity(density);
  G.cities?.setDensity(density);
  if ($('mDensity')) $('mDensity').value = String(density);
  if ($('pDensity')) $('pDensity').value = String(density);
}
function startFlight({ spottingOnly = false } = {}) {
  buildViewBar(); cam.headOff.set(0, 0, 0);
  if (!spottingOnly) { G.spotting = null; document.body.classList.remove('spotting-mode'); $('spottingPanel')?.classList.add('hidden'); }
  audio.start();
  const typeId = $('mType').value, airline = $('mAirline').value;
  const dep = airportById($('mDep').value), dest = airportById($('mDest').value);
  const state = spottingOnly ? 'ready' : $('mState').value;
  const selectedType = TYPES[typeId];
  if (!selectedType || !dep || !dest || !liveriesFor(selectedType).some((carrier) => carrier.id === airline)) {
    $('mInfo').textContent = 'Choose an aircraft that belongs to the selected airline fleet.';
    return;
  }
  if (+$('mGfx').value !== G.gfx) applyQuality(+$('mGfx').value);
  applySceneryDensity($('mDensity').value);
  G.trafficLevel = spottingOnly ? Math.max(2, +$('mTraffic').value || 0) : +$('mTraffic').value;
  applyWeather($('mWx').value);
  if (G.player) removePlayer();
  const t = TYPES[typeId];
  const vis = new AircraftVisual(typeId, airline, { player: true, wingtip: $('mWingtip').value || null });
  scene.add(vis.root);
  vis.setShadows(true);
  const fm = new FlightModel(t);
  fm.setContacts(vis.contacts, vis.gearH);
  fm.engPos = vis.info.engines ? vis.info.engines.map((e) => e.pos || { x: 0, y: -2, z: 0 }) : null;
  const sys = new Systems(t, fm);
  const ap = new Autopilot(fm, sys);
  ap.weather = G.weather;
  const al = AIRLINES.find((a) => a.id === airline);
  const callsign = `${al.call} ${100 + Math.floor(Math.random() * 800)}`;
  const lever = { value: 0, v: fm.ctl.thr.map(() => 0), moved: false };
  const P = G.player = { typeId, t, airline, al, callsign, vis, fm, sys, ap, lever, dep, dest, gate: null, towed: false, isPlayer: true, revHeld: false, crashed: false, flightId: 'PLR', aiPilot: false, aiPilotPhase: 'off', aiPilotTakeoffStarted: false };
  const sim = P.sim = {
    fm, sys, ap, t, lever,
    setLever: (v) => { lever.value = clamp(v, -1, 1); lever.moved = true; },
    hours: () => G.hours,
    wind: (apt) => { const s = G.weather.sample(apt.x, apt.z); return { dir: s.windDir, spd: s.windSpd / KT }; },
    gearToggle: () => { if (t.gear.fixed) return; fm.ctl.gearDown = !fm.ctl.gearDown; audio.clunk(); },
    onChime: () => audio.chime(),
    com: () => G.atc?.comState(),
  };
  const cdu = new CDU(sim); sim.cdu = cdu; P.cdu = cdu;
  cdu.orig = dep; cdu.dest = dest; cdu.flt = callsign.split(' ')[0].slice(0, 3) + callsign.split(' ')[1];
  P.copilot = new Copilot(P, (message, kind) => say(message, kind || 'pilot'));
  P.tablet = new FlightTablet({
    container: $('tabletPanel'), aircraft: P, airports: AIRPORTS, cities: CITIES,
    getWeather: (airport) => G.weather.sample(airport.x, airport.z),
    isParkedAtGate: () => !!parkedGateAirport(P),
    onDestinationChange: (id) => {
      fillFlightPlanPanel();
      const select = $('flightPlanDest');
      if (!select) return false;
      select.value = id;
      applyFlightPlanDestination();
      return P.dest?.id === id;
    },
  });
  P.cockpit = new Cockpit(vis, sim);
  const wind = sim.wind(dep);
  // placement
  if (state === 'runway' || state === 'final') {
    sys.readyToFly(state === 'final');
    if (state === 'runway') {
      const selectedEnd = $('mDepRwy').value;
      const r = dep.runways.flatMap((rw) => rw.ends.map((end, endIdx) => ({ rw, end, endIdx }))).find((x) => x.end.name === selectedEnd)
        || bestRunwayEnd(dep, wind.dir, wind.spd);
      const e = r.end, len = r.rw.len, u = { x: (e.far.x - e.thr.x) / len, z: (e.far.z - e.thr.z) / len };
      const x = e.thr.x + u.x * 90, z = e.thr.z + u.z * 90;
      fm.placeOnGround(x, surfaceAt(x, z).h, z, e.hdg);
      fm.ctl.park = false; fm.ctl.flapIdx = Math.min(2, fm.detents.length - 2); fm.ctl.spoilersArmed = true; sys.sw.autobrake = 'RTO';
      Object.assign(sys.sw.lights, { landing: true, strobe: true, taxi: false });
      P.phase = 'lineup';
    } else {
      const selectedEnd = $('mArrRwy').value;
      const arrWind = sim.wind(dest);
      const r = dest.runways.flatMap((rw) => rw.ends.map((end, endIdx) => ({ rw, end, endIdx }))).find((x) => x.end.name === selectedEnd)
        || bestRunwayEnd(dest, arrWind.dir, arrWind.spd);
      const ils = r.end.ils || ilsFor(dest.id, r.end.name);
      const e = r.end, len = r.rw.len, u = { x: (e.far.x - e.thr.x) / len, z: (e.far.z - e.thr.z) / len };
      const d = 10 * NM;
      const x = e.thr.x - u.x * d, z = e.thr.z - u.z * d;
      const y = dest.elev + Math.tan(3 * DEG) * d + 15;
      // start trimmed for the wind: crab into the crosswind so the ground track follows the localizer
      const wv = G.worldIf.windAt ? G.worldIf.windAt(x, y, z, new THREE.Vector3()) : new THREE.Vector3();
      const tasF = (t.vref + 25) * KT, fwd = headingVec(e.hdg);
      const cross = wv.x * fwd.z * -1 + wv.z * fwd.x; // wind component to the right of track (m/s)
      const crab = Math.asin(clamp(-cross / tasF, -0.3, 0.3)) / DEG;
      fm.placeInAir(x, y, z, wrap360(e.hdg + crab), tasF);
      fm.vel.add(wv);
      fm.ctl.flapIdx = fm.detents.length - 3; fm.ctl.gearDown = true; fm.surf.gear = 1; fm.surf.flap = fm.detents[fm.ctl.flapIdx].flap; fm.surf.slat = fm.detents[fm.ctl.flapIdx].slat;
      fm.ctl.spoilersArmed = true; sys.sw.autobrake = 'MED';
      cdu.orig = dep; cdu.dest = dest;
      ap.mcp.alt = Math.round((dest.elev / FT + 3000) / 100) * 100; ap.mcp.spd = t.vref + 15; ap.mcp.hdg = Math.round(e.hdg);
      if (ils) ap.tuneILS(ils);
      ap.engageAP(); ap.engageAT(); ap.setLat('HDG'); ap.setVer('VS'); ap.mcp.vs = -700; ap.setVer('APP');
      for (let i = 0; i < fm.eng.length; i++) { fm.eng[i].n1 = 55; fm.eng[i].n2 = 80; }
      P.phase = 'final';
      G.view = 'cockpit';
      setTimeout(() => say('Autopilot and autothrust are flying the ILS (LOC / GS). Press Z or move the controls to hand-fly.', 'pilot'), 1500);
    }
  } else {
    const gid = $('mStand').value;
    const g = dep.gates.find((x) => x.id === gid) || dep.gates[0];
    P.gate = g; g.occupied = 'PLR';
    const o = gateOrigin(g, vis);
    fm.placeOnGround(o.x, surfaceAt(o.x, o.z).h, o.z, g.hdg);
    fm.ctl.park = true;
    if (state === 'cold') sys.coldAndDark(); else if (state === 'running') sys.readyToFly(false); else sys.atGate();
    P.phase = 'gate';
  }
  if (!spottingOnly && state !== 'final') cdu._build();
  if (!spottingOnly && P.cdu.route && state !== 'final') { ap.route = P.cdu.route; }
  G.started = true; G.paused = false;
  $('menu').classList.add('hidden'); $('hud').classList.remove('hidden');
  G.view = q.get('view') || 'cockpit'; setView(G.view);
  if (spottingOnly) {
    activatePlaneSpotting(dep);
    $('spottingPanel').classList.remove('hidden');
    setView('spotter');
    say('Plane spotting is live at ' + dep.name + '. Choose another airport or track nearby aircraft from the visitor deck.', 'pilot');
  } else {
    G.traffic?.reset(G.trafficLevel, P);
    G.ground?.attachPlayer(P);
    G.atc?.startFlight(P, state);
    say(`${t.name} - ${al.name} as <b>${callsign}</b>. Press <kbd>H</kbd> for controls, <kbd>T</kbd> for ATC, <kbd>Y</kbd> for ground services.`, 'pilot');
  }
  G.terrain.warm && G.terrain.warm(fm.pos, 2500);
}
function removePlayer() {
  const P = G.player; if (!P) return;
  if (P.gate) P.gate.occupied = null;
  G.ground?.detachPlayer(P);
  P.tablet?.destroy();
  $('tabletPanel')?.classList.add('hidden');
  $('flightPlanPanel')?.classList.add('hidden');
  P.vis.dispose(); P.cockpit.group.removeFromParent();
  G.player = null;
}

function fillSpotAirportSelect(selectedId) {
  const select = $('spotAirportSelect');
  if (!select) return;
  select.innerHTML = '';
  for (const airport of AIRPORTS) opt(select, airport.id, `${airport.id} — ${airport.name}`);
  select.value = selectedId || AIRPORTS[0]?.id || '';
}

function updateSpottingStatus(message) {
  const status = $('spotStatus'), ap = airportById(cam.spotAirportId);
  if (status) status.textContent = message || (ap
    ? `Viewing ${ap.name}. Drag to look around · Scroll to zoom · Select an aircraft to track.`
    : 'Drag to look around · Scroll to zoom.');
  const title = $('spottingAirportTitle');
  if (title) title.textContent = ap ? `${ap.name} · ${ap.id}` : 'Plane spotting';
}

function setSpottingAirport(value, resetTraffic = true) {
  const ap = typeof value === 'string' ? airportById(value) : value;
  const P = G.player;
  if (!P || !ap?.spottingArea?.position) return false;
  if (P.gate?.occupied === 'PLR') P.gate.occupied = null;
  P.gate = null;
  P.dep = ap;
  if (P.dest?.id === ap.id) P.dest = AIRPORTS.find((airport) => airport.id !== ap.id) || P.dest;
  P.phase = 'spotting';
  const point = ap.spottingArea.position;
  P.fm.placeOnGround(point.x, surfaceAt(point.x, point.z).h, point.z, ap.H);
  P.fm.ctl.park = true;
  P.fm.vel?.set?.(0, 0, 0);
  P.vis.root.visible = false;
  if (P.cockpit?.group) P.cockpit.group.visible = false;
  G.camFocus = null;
  G.spotting = { active: true, airportId: ap.id };
  cam.spotAirportId = ap.id;
  cam.spotTrackId = null;
  cam.spotYaw = 0; cam.spotPitch = 0; cam.fov = 46;
  fillSpotAirportSelect(ap.id);
  if (resetTraffic) G.traffic?.reset(Math.max(2, G.trafficLevel || 2), P);
  G.terrain.warm && G.terrain.warm(P.fm.pos, 2500);
  updateSpottingStatus();
  return true;
}

function activatePlaneSpotting(ap) {
  document.body.classList.add('spotting-mode');
  $('spotAirportSelect').onchange = () => setSpottingAirport($('spotAirportSelect').value, true);
  $('spotPrev').onclick = () => cycleSpotAircraft(-1);
  $('spotNext').onclick = () => cycleSpotAircraft(1);
  $('spotRunway').onclick = () => {
    cam.spotTrackId = null; cam.spotYaw = 0; cam.spotPitch = 0;
    updateSpottingStatus();
  };
  $('spotExit').onclick = exitPlaneSpotting;
  return setSpottingAirport(ap, true);
}

function cycleSpotAircraft(step) {
  const ap = airportById(cam.spotAirportId);
  if (!ap || !G.traffic) return;
  const candidates = G.traffic.flights
    .filter((flight) => !flight.dead && Math.hypot(flight.x - ap.C.x, flight.z - ap.C.z) < 115000)
    .sort((a, b) => {
      const parkedA = ['parked', 'parkedWait', 'departureQueue'].includes(a.state) ? 1 : 0;
      const parkedB = ['parked', 'parkedWait', 'departureQueue'].includes(b.state) ? 1 : 0;
      return parkedA - parkedB
        || Math.hypot(a.x - ap.C.x, a.z - ap.C.z) - Math.hypot(b.x - ap.C.x, b.z - ap.C.z);
    });
  if (!candidates.length) {
    cam.spotTrackId = null;
    updateSpottingStatus('No aircraft nearby yet. Keep watching the runway or try a busier airport.');
    return;
  }
  const current = candidates.findIndex((flight) => flight.id === cam.spotTrackId);
  const index = current < 0 ? (step > 0 ? 0 : candidates.length - 1)
    : (current + step + candidates.length) % candidates.length;
  const flight = candidates[index];
  cam.spotTrackId = flight.id;
  cam.spotYaw = 0; cam.spotPitch = 0;
  updateSpottingStatus(`Tracking ${flight.callsign} · ${flight.t.name} · ${flight.state.toUpperCase()}`);
}

function exitPlaneSpotting() {
  if (!G.spotting?.active) return;
  G.spotting = null;
  document.body.classList.remove('spotting-mode');
  $('spottingPanel')?.classList.add('hidden');
  G.camFocus = null; cam.spotTrackId = null;
  G.traffic?.reset(0);
  removePlayer();
  G.started = false; G.paused = false;
  $('hud').classList.add('hidden');
  $('menu').classList.remove('hidden');
}

// True only when the aircraft is stopped, parking-braked and physically aligned
// on its assigned stand. A stale gate reference after pushback is not enough.
function parkedGateAirport(P) {
  const fm = P?.fm, gate = P?.gate;
  if (!P || !gate || !fm || !fm.onGround || !fm.ctl.park || P.towed || (fm.out.gs || 0) > 0.8) return null;
  const ap = AIRPORTS.find((a) => a.gates.includes(gate));
  if (!ap) return null;
  const f = headingVec(gate.hdg);
  const noseX = fm.pos.x + f.x * (P.vis.info.xN + 1.2);
  const noseZ = fm.pos.z + f.z * (P.vis.info.xN + 1.2);
  if (Math.hypot(noseX - gate.nose.x, noseZ - gate.nose.z) > 14) return null;
  if (Math.abs(angDiff(fm.heading, gate.hdg)) > 12) return null;
  return ap;
}

function playerOnDepartureRunway(P) {
  const fm = P?.fm, ap = P?.dep;
  if (!fm || !ap || !fm.onGround) return null;
  for (const rw of ap.runways || []) for (const end of rw.ends || []) {
    const dx = end.far.x - end.thr.x, dz = end.far.z - end.thr.z;
    const len = Math.max(1, Math.hypot(dx, dz));
    const ux = dx / len, uz = dz / len;
    const rx = fm.pos.x - end.thr.x, rz = fm.pos.z - end.thr.z;
    const along = rx * ux + rz * uz;
    const across = Math.abs(rx * -uz + rz * ux);
    // Require the aircraft to be physically on the runway, near its centreline,
    // and already aligned before the AI is allowed to commence the takeoff.
    if (along < 25 || along > len - 25 || across > Math.max(8, (rw.width || 45) * 0.22)) continue;
    if (Math.abs(angDiff(fm.heading, end.hdg)) > 8) continue;
    return { rw, end };
  }
  return null;
}

function prepareAiPilotRoute(P) {
  const ap = P.ap;
  if (P.phase === 'final' && ap.ils) return true;
  if (!ap.route && P.cdu?._build) P.cdu._build();
  const route = ap.route;
  if (!route || !route.legs || route.legs.length < 2) return false;
  route.active = clamp(Math.floor(route.active || 1), 1, route.legs.length - 1);
  const ils = route.ils || ilsFor(P.dest?.id, route.arrRwy);
  if (ils) ap.tuneILS(ils);
  const cruiseFt = route.cruise ? route.cruise / FT : 12000;
  ap.mcp.alt = Math.round(clamp(cruiseFt, 1500, P.t.ceiling || 37000) / 100) * 100;
  return true;
}

function engageAiPilotRoute(P) {
  const fm = P.fm, ap = P.ap;
  if (!prepareAiPilotRoute(P)) return false;
  if (fm.onGround) {
    // Arm route modes on the ground; the flight director/autothrust will
    // sequence them after the takeoff roll and positive climb.
    ap.setLat('LNAV');
    ap.setVer('VNAV');
    if (!ap.mcp.at) ap.engageAT();
    return true;
  }
  if (!ap.mcp.ap && !ap.engageAP()) return false;
  if (!ap.mcp.at) ap.engageAT();
  ap.setLat('LNAV');
  ap.setVer('VNAV');
  P.aiPilotPhase = 'flying';
  P.aiPilotTakeoffStarted = true;
  return true;
}

function beginAiPilotTakeoff(P) {
  const fm = P.fm;
  if (!fm.onGround || fm.ctl.park || P.towed || (fm.out.gs || 0) > 1.8) return false;
  if (!P.sys.ac || !fm.eng.length || fm.eng.some((e) => !e.running)) return false;
  if (!prepareAiPilotRoute(P)) return false;
  P.ap.setLat('LNAV');
  P.ap.setVer('VNAV');
  if (!P.ap.mcp.at) P.ap.engageAT();
  fm.ctl.flapIdx = Math.min(2, Math.max(0, fm.detents.length - 2));
  fm.ctl.gearDown = true;
  fm.ctl.spoilersArmed = true;
  P.sys.sw.autobrake = 'RTO';
  Object.assign(P.sys.sw.lights, { beacon: true, nav: true, strobe: true, landing: true, taxi: false });
  P.aiPilotPhase = 'takeoff';
  P.aiPilotTakeoffStarted = true;
  P._aiPilotTogaPending = true;
  say('AI Pilot: takeoff controls set. Following your programmed route after liftoff.', 'pilot');
  return true;
}

function releaseAiPilot(P, message) {
  if (!P) return;
  const fm = P.fm, ap = P.ap;
  const currentThrottle = fm.ctl.thr.length
    ? fm.ctl.thr.reduce((sum, value) => sum + value, 0) / fm.ctl.thr.length : 0;
  P.lever.value = clamp(currentThrottle, 0, 1);
  P.lever.v.fill(P.lever.value);
  P.lever.moved = false;
  if (ap.mcp.ap) ap.disconnectAP('AI PILOT OFF');
  if (ap.mcp.at) ap.disconnectAT();
  P.aiPilot = false;
  P.aiPilotPhase = 'off';
  P.aiPilotTakeoffStarted = false;
  P._aiPilotTogaPending = false;
  if (message) say(message, 'pilot');
}

function toggleAiPilot() {
  const P = G.player;
  if (!P) return;
  if (P.aiPilot) {
    releaseAiPilot(P, 'AI Pilot disengaged. You have control.');
    return;
  }
  if (P.fm.onGround) {
    if (!prepareAiPilotRoute(P)) { say('AI Pilot unavailable: build a valid flight plan first.', 'warn'); return; }
    P.aiPilot = true;
    P.aiPilotPhase = 'armed';
    const runway = playerOnDepartureRunway(P);
    if (runway && !P.fm.ctl.park && (P.fm.out.gs || 0) < 1.8) {
      if (!beginAiPilotTakeoff(P)) say('AI Pilot armed. Start the engines and release the parking brake when lined up.', 'pilot');
    } else {
      say('AI Pilot armed. Taxi and line up on the departure runway; it will handle takeoff and follow your route.', 'pilot');
    }
  } else {
    P.aiPilot = true;
    if (P.phase === 'final' && P.ap.ils) {
      if (!P.ap.mcp.ap) P.ap.engageAP();
      if (!P.ap.mcp.at) P.ap.engageAT();
      P.ap.setVer('APP');
      P.aiPilotPhase = 'approach';
      P.aiPilotTakeoffStarted = true;
      say('AI Pilot: taking over the ILS approach and landing.', 'pilot');
    } else if (engageAiPilotRoute(P)) {
      say('AI Pilot engaged: following your FMC flight plan.', 'pilot');
    } else {
      releaseAiPilot(P, 'AI Pilot could not engage. Check that a valid route is loaded.');
    }
  }
}

function advanceAiPilot(P) {
  if (!P?.aiPilot) return;
  const fm = P.fm, ap = P.ap;
  if (P.aiPilotPhase === 'armed') {
    if (!fm.onGround) {
      if (P.phase === 'final' && ap.ils) {
        if (!ap.mcp.ap) ap.engageAP();
        if (!ap.mcp.at) ap.engageAT();
        ap.setVer('APP');
        P.aiPilotPhase = 'approach';
        P.aiPilotTakeoffStarted = true;
      } else if (engageAiPilotRoute(P)) {
        say('AI Pilot: airborne. LNAV/VNAV engaged on your route.', 'pilot');
      } else releaseAiPilot(P, 'AI Pilot could not engage after liftoff. Manual control restored.');
    } else if (!fm.ctl.park && !P.towed && playerOnDepartureRunway(P) && (fm.out.gs || 0) < 1.8) {
      if (!beginAiPilotTakeoff(P) && P.sys.ac && fm.eng.every((e) => e.running)) {
        releaseAiPilot(P, 'AI Pilot could not arm the takeoff. Manual control restored.');
      }
    }
    return;
  }

  if (P.aiPilotPhase === 'takeoff' && !fm.onGround && (fm.out.agl || 0) > 35) {
    if (engageAiPilotRoute(P)) {
      P.aiPilotPhase = 'flying';
      say('AI Pilot: positive climb. LNAV/VNAV engaged; following the flight plan.', 'pilot');
    } else releaseAiPilot(P, 'AI Pilot could not engage after takeoff. Manual control restored.');
    return;
  }

  if (P.aiPilotPhase === 'flying' || P.aiPilotPhase === 'approach') {
    if (fm.onGround) {
      P.aiPilotPhase = 'landing';
      return;
    }
    if (!ap.mcp.ap) {
      releaseAiPilot(P, 'AI Pilot disconnected (' + (ap.fmaMsg || 'autopilot unavailable') + '). Manual control restored.');
      return;
    }
    let remainingNm = Infinity;
    if (ap.route) remainingNm = routeDistRemaining(ap.route, fm.pos.x, fm.pos.z) / NM;
    else if (ap.ilsDev?.dist != null) remainingNm = ap.ilsDev.dist / NM;
    if (P.aiPilotPhase === 'flying' && remainingNm < 28 && ap.ils) {
      ap.setVer('APP'); // arm localizer and glideslope; LNAV remains until capture
      P.aiPilotPhase = 'approach';
      say('AI Pilot: destination approach armed.', 'pilot');
    }
    const aglFt = Math.max(0, fm.out.agl || 0) / FT;
    const iasKt = Math.max(0, fm.out.ias || 0) / KT;
    if (aglFt > 450) fm.ctl.gearDown = false;
    if (aglFt > 1800 && iasKt > Math.max(150, P.t.vref + 25)) fm.ctl.flapIdx = 0;
    if (P.aiPilotPhase === 'approach') {
      const last = Math.max(0, fm.detents.length - 1);
      if (remainingNm < 17) fm.ctl.flapIdx = Math.max(fm.ctl.flapIdx, Math.min(1, last));
      if (remainingNm < 11) fm.ctl.flapIdx = Math.max(fm.ctl.flapIdx, Math.min(2, last));
      if (remainingNm < 7.5) { fm.ctl.gearDown = true; fm.ctl.flapIdx = last; }
      P.sys.sw.autobrake = 'MED';
      if (aglFt < 10000) P.sys.sw.lights.landing = true;
    }
  }

  if (P.aiPilotPhase === 'landing' && fm.onGround && !ap.mcp.ap && (fm.out.gs || 0) < 2.5) {
    releaseAiPilot(P, 'AI Pilot: landing complete. Taxi to the gate manually.');
  } else if (P.aiPilotPhase === 'landing' && !fm.onGround && !ap.mcp.ap) {
    releaseAiPilot(P, 'AI Pilot disconnected during approach. Manual control restored.');
  }
}

// world interface for the flight model
G.worldIf = {
  groundAt: (x, z) => {
    const s = surfaceAt(x, z);
    return { h: s.h, water: s.water, surface: s.water ? 'water' : 'ground' };
  },
  windAt: (x, y, z, out) => G.weather ? G.weather.windAt(x, y, z, out) : out.set(0, 0, 0),
  eastScaleAt: mapEastScaleAt,
  wrapX: wrapWorldX,
  turb: new THREE.Vector3(),
};

// ------------------------------------------------------------------ cameras
const cam = {
  yaw: 0, pitch: -8 * DEG, fov: 62, seat: 0, cabinRow: 8, cabinRows: 24,
  extYaw: 200 * DEG, extPitch: 8 * DEG, extDist: 1.2, flyby: null,
  headOff: new THREE.Vector3(), pos: new THREE.Vector3(), vel: new THREE.Vector3(),
  spotAirportId: null, spotYaw: 0, spotPitch: 0, spotTrackId: null,
  motion: { time: 0, pulse: 0, pulseAge: 0, player: null, lastTouch: null, wasOnGround: null },
};
G.cam = cam;
const VIEWS = ['cockpit', 'chase', 'orbit', 'tower', 'flyby', 'wing', 'spotter'];
const wingYaw = (side) => (side > 0 ? -118 : 118) * DEG; // look out and slightly aft towards the wingtip
// move the cockpit eye point: forward/right are relative to where the pilot is looking (level)
function moveHead(fwd, right, up) {
  const fy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw);
  const h = cam.headOff;
  h.x = clamp(h.x + fwd * fy + right * sy, -1.3, 0.35);
  h.z = clamp(h.z - fwd * sy + right * fy, -0.75, 0.75);
  h.y = clamp(h.y + up, -0.35, 0.3);
}
const VIEW_NAMES = { cockpit: 'Cockpit', chase: 'Chase', orbit: 'Orbit', tower: 'Tower', flyby: 'Flyby', wing: 'Wing', spotter: 'Spotter' };
function buildViewBar() {
  const bar = $('viewBar'); if (!bar) return;
  bar.innerHTML = '';
  VIEWS.forEach((v, i) => {
    const b = document.createElement('button');
    b.dataset.v = v; b.innerHTML = `${VIEW_NAMES[v]} <kbd>${i + 1}</kbd>`;
    b.onclick = () => { setView(v); b.blur(); };
    bar.appendChild(b);
  });
  const rs = document.createElement('button'); rs.id = 'headReset'; rs.innerHTML = 'Reset seat <kbd>X</kbd>'; rs.title = 'Move back to the normal seat position';
  rs.onclick = () => { cam.headOff.set(0, 0, 0); cam.yaw = 0; cam.pitch = -8 * DEG; rs.blur(); };
  bar.appendChild(rs);
  const seat = document.createElement('select'); seat.id = 'cabinSeatSelect'; seat.title = 'Choose passenger window row';
  for (let i = 1; i <= cam.cabinRows; i++) { const o = document.createElement('option'); o.value = String(i); o.textContent = `Window seat row ${i}`; seat.appendChild(o); }
  seat.value = String(cam.cabinRow); seat.onchange = () => { cam.cabinRow = clamp(+seat.value, 1, cam.cabinRows); cam.yaw = wingYaw(cam.wingSide || 1); cam.pitch = -8 * DEG; };
  bar.appendChild(seat);
  markViewBar();
}
function markViewBar() {
  const bar = $('viewBar'); if (!bar) return;
  bar.querySelectorAll('button[data-v]').forEach((b) => b.classList.toggle('on', b.dataset.v === G.view));
  const rs = $('headReset'); if (rs) rs.style.display = G.view === 'cockpit' ? '' : 'none';
  const seat = $('cabinSeatSelect'); if (seat) { seat.style.display = G.view === 'wing' ? '' : 'none'; seat.value = String(cam.cabinRow); }
}
function setView(v) {
  G.view = v;
  setTimeout(markViewBar, 0);
  const P = G.player;
  if (P) {
    const inside = v === 'cockpit';
    P.cockpit.setVisible(inside);
    for (const n of ['fuselage', 'visor', 'bellyFairing', 'cockpitGlass']) { const o = P.vis.hi && P.vis.hi.getObjectByName(n); if (o) o.visible = !inside; }
    P.vis.glow.visible = true;
  }
  if (v === 'cockpit') { cam.fov = 62; cam.yaw = 0; cam.pitch = -8 * DEG; }
  else if (v === 'wing') { cam.wingSide = cam.wingSide || 1; cam.fov = 64; cam.yaw = wingYaw(cam.wingSide); cam.pitch = -10 * DEG; }
  else if (v === 'spotter') {
    const focus = G.camFocus && !G.camFocus.dead ? G.camFocus : P;
    const point = focus?.fm?.pos || focus;
    const ap = point ? nearestAirport(point.x, point.z).ap : (P?.dep || AIRPORTS[0]);
    cam.spotAirportId = ap?.id || AIRPORTS[0]?.id || null;
    cam.spotYaw = 0; cam.spotPitch = 0; cam.spotTrackId = null; cam.fov = 52;
  } else cam.fov = 55;
  if (v === 'flyby') cam.flyby = null;
  $('tip').style.display = 'none';
}
const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _e = new THREE.Euler();
const _cameraShakeOffset = new THREE.Vector3(), _cameraShakeQ = new THREE.Quaternion();
function applyCameraMotion(P, view, dt, watchedAI = null) {
  const ai = watchedAI && !watchedAI.dead ? watchedAI : null;
  const fm = ai ? null : P.fm;
  const target = ai || P;
  const motion = cam.motion;
  const onGround = ai ? !!ai.onGround : !!fm.onGround;
  const gsKt = ai ? Math.max(0, ai.v || 0) / KT : (fm.out.gs || 0) / KT;
  const bank = ai ? (ai.roll || 0) : (fm.bank || 0);
  const agl = ai
    ? Math.max(0, ai.y - surfaceAt(ai.x, ai.z).h)
    : Math.max(0, fm.out.agl || 0);
  const aiTurbulence = ai && G.weather?.turbulenceAt ? G.weather.turbulenceAt(ai, agl) : 0;
  const aiSeed = ai ? (Number.parseInt(String(ai.id).replace(/\D/g, ''), 10) || 1) : 0;
  const aiPhase = (G.t || 0) * 1.7 + aiSeed * 0.43;
  const gust = ai
    ? {
        x: Math.sin(aiPhase) * aiTurbulence * 1.25,
        y: Math.sin(aiPhase * 1.43 + 1.1) * aiTurbulence * 0.7,
        z: Math.cos(aiPhase * 0.81 + 0.5) * aiTurbulence * 1.1,
      }
    : (G.worldIf?.turb || { x: 0, y: 0, z: 0 });
  const gustMagnitude = ai ? aiTurbulence * 3.0 : (gust.length ? gust.length() : Math.hypot(gust.x || 0, gust.y || 0, gust.z || 0));
  const nz = ai
    ? (onGround ? 1 : 1 / Math.max(0.52, Math.cos(Math.min(86, Math.abs(bank)) * DEG)))
    : (fm.out.nz ?? 1);
  const gDeviation = clamp(nz - 1, -0.65, 2.5);
  const angular = ai
    ? { x: 0, y: (ai.yawRate || 0) * DEG, z: 0 }
    : (fm.w || { x: 0, y: 0, z: 0 });
  const angularRate = Math.hypot(angular.x || 0, angular.y || 0, angular.z || 0);
  const verticalSpeed = ai ? (ai.vs || 0) : (fm.out.vs || 0);

  if (motion.target !== target) {
    motion.target = target;
    motion.wasOnGround = onGround;
    motion.lastTouch = ai ? null : (fm.lastTouch || null);
    motion.pulse = 0;
    motion.pulseAge = 0;
    motion.time = 0;
  }
  motion.time += dt;

  // Use the same takeoff/touchdown impulses for watched AI as for the player's aircraft.
  if (motion.wasOnGround && !onGround && gsKt > 38) {
    motion.pulse = Math.max(motion.pulse, 0.038 + clamp(gsKt / 190, 0, 0.018));
    motion.pulseAge = 0;
  }
  if (ai && !motion.wasOnGround && onGround) {
    const sinkFpm = Math.abs(verticalSpeed) / FT * 60;
    const firmness = smoothstep(130, 720, sinkFpm);
    motion.pulse = Math.max(motion.pulse, 0.022 + firmness * 0.052);
    motion.pulseAge = 0;
  }
  motion.wasOnGround = onGround;

  if (!ai && fm.lastTouch && fm.lastTouch !== motion.lastTouch) {
    motion.lastTouch = fm.lastTouch;
    const sinkFpm = Math.abs(fm.lastTouch.vs || 0);
    const firmness = smoothstep(130, 720, sinkFpm);
    motion.pulse = Math.max(motion.pulse, 0.022 + firmness * 0.052);
    motion.pulseAge = 0;
  }
  motion.pulseAge += dt;
  if (motion.pulseAge > 1.35) motion.pulse = 0;

  const runway = onGround ? smoothstep(5, 62, gsKt) : 0;
  const turbulence = onGround ? 0 : clamp(gustMagnitude * 0.0065, 0, 0.028);
  const manoeuvre = onGround ? 0 : clamp(Math.abs(gDeviation) * 0.0045 + angularRate * 0.0012, 0, 0.018);
  const pulse = motion.pulse * Math.exp(-motion.pulseAge * 4.4)
    * Math.sin(motion.pulseAge * Math.PI * 2 * 8.2);
  const amplitude = runway * 0.012 + turbulence + manoeuvre + Math.abs(pulse) * 0.55;

  // AI-follow cameras retain visible motion in orbit/chase instead of almost
  // completely damping the aircraft's turbulence and touchdown feedback.
  const gain = ai
    ? (view === 'cockpit' ? 1 : view === 'wing' ? 0.72 : view === 'chase' ? 0.42
      : view === 'orbit' ? 0.30 : view === 'flyby' ? 0.17 : view === 'tower' ? 0.12 : 0)
    : (view === 'cockpit' ? 1 : view === 'wing' ? 0.72
      : view === 'chase' ? 0.24 : view === 'orbit' ? 0.08 : 0);
  if (gain <= 0) return;

  const t = motion.time;
  const lateralG = Math.sin(bank * DEG) * Math.max(0.2, nz);
  const headX = clamp(-lateralG * 0.014 - (gust?.x || 0) * 0.0018, -0.035, 0.035);
  const headY = clamp(-gDeviation * 0.009 - (gust?.y || 0) * 0.0015, -0.035, 0.035);
  const headZ = clamp((gust?.z || 0) * 0.0014, -0.018, 0.018);
  const px = headX + Math.sin(t * 15.1) * amplitude * 0.52
    + Math.sin(t * 24.7 + 1.2) * amplitude * 0.19;
  const py = headY + Math.sin(t * 18.3 + 0.8) * amplitude * 0.32 + pulse * 0.28;
  const pz = headZ + Math.sin(t * 11.6 + 2.1) * amplitude * 0.38;
  _cameraShakeOffset.set(px * gain, py * gain, pz * gain).applyQuaternion(camera.quaternion);
  camera.position.add(_cameraShakeOffset);

  const rotAmp = clamp(amplitude * 0.15 + Math.abs(pulse) * 0.16, 0, 0.012);
  const rx = Math.sin(t * 13.8 + 0.3) * rotAmp * 0.7 + (angular.x || 0) * 0.00045;
  const ry = Math.sin(t * 9.7 + 1.4) * rotAmp * 0.32 + (angular.y || 0) * 0.00022;
  const rz = Math.sin(t * 16.4 + 2.2) * rotAmp * 0.85 + lateralG * 0.002;
  _cameraShakeQ.setFromEuler(_e.set(rx * gain, ry * gain, rz * gain, 'XYZ'));
  camera.quaternion.multiply(_cameraShakeQ).normalize();
}
function updateCamera(dt) {
  G.menuCam ||= { ang: 0 };
  const P = G.player;
  const prev = _v2.copy(camera.position);
  if (!P) {
    // menu: slow orbit over departure airport
    const ap = airportById($('mDep').value) || AIRPORTS[0];
    G.menuCam.ang += dt * 0.02;
    const r = 2600;
    camera.position.set(ap.x + Math.cos(G.menuCam.ang) * r, ap.elev + 520, ap.z + Math.sin(G.menuCam.ang) * r);
    camera.lookAt(ap.x, ap.elev + 30, ap.z);
    camera.fov = 50; camera.updateProjectionMatrix();
    return;
  }
  // joystick hat / buttons: look around
  const JH = input.joy.held;
  const lx = (JH.lookR ? 1 : 0) - (JH.lookL ? 1 : 0), ly = (JH.lookU ? 1 : 0) - (JH.lookD ? 1 : 0);
  if (lx || ly) {
    if (G.view === 'cockpit' || G.view === 'wing') { cam.yaw = clamp(cam.yaw - lx * 1.6 * dt, -178 * DEG, 178 * DEG); cam.pitch = clamp(cam.pitch + ly * 1.0 * dt, -70 * DEG, 75 * DEG); }
    else { cam.extYaw -= lx * 1.4 * dt; cam.extPitch = clamp(cam.extPitch + ly * 0.9 * dt, -0.2, 1.45); }
  }
  // cockpit: move the pilot's head around the flight deck (Shift + arrows, Shift + PageUp/PageDown, X resets)
  input.headMode = G.view === 'cockpit' && !G.camFocus;
  if (input.headMode && input.down('ShiftLeft', 'ShiftRight')) {
    const sp = 0.9 * dt;
    const f = (input.down('ArrowUp') ? 1 : 0) - (input.down('ArrowDown') ? 1 : 0);
    const r = (input.down('ArrowRight') ? 1 : 0) - (input.down('ArrowLeft') ? 1 : 0);
    const u = (input.down('PageUp') ? 1 : 0) - (input.down('PageDown') ? 1 : 0);
    if (f || r || u) moveHead(f * sp, r * sp, u * sp * 0.6);
  }
  const foc = G.camFocus && !G.camFocus.dead && G.traffic && G.traffic.flights.includes(G.camFocus) ? G.camFocus : (G.camFocus = null);
  const root = foc ? foc.vis.root : P.vis.root; root.updateMatrixWorld();
  const L = foc ? foc.t.L : P.t.L;
  const VW = foc && G.view === 'cockpit' ? 'orbit' : G.view;
  if (VW === 'cockpit') {
    const eye = P.cockpit.eye(cam.seat).add(cam.headOff);
    // head movement from g-loads/turbulence
    const o = P.fm.out;
    eye.y += clamp(((o.nz ?? 1) - 1) * -0.025, -0.05, 0.05) + G.worldIf.turb.y * 0.004;
    camera.position.copy(root.localToWorld(eye));
    _q1.copy(root.quaternion);
    _q2.setFromEuler(_e.set(0, cam.yaw - Math.PI / 2, 0, 'YXZ'));
    const qp = new THREE.Quaternion().setFromAxisAngle(_v1.set(1, 0, 0), cam.pitch);
    camera.quaternion.copy(_q1).multiply(_q2).multiply(qp);
  } else if (VW === 'wing') {
    // passenger window view: just outside the skin at a window row behind the wing root
    const vis = foc ? foc.vis : P.vis, t = vis.type, info = vis.info;
    const side = cam.wingSide || 1;
    // Selectable passenger window rows run from just behind the flight deck
    // through the aft cabin. The side selector chooses the left or right window.
    const rowT = (cam.cabinRow - 1) / Math.max(1, cam.cabinRows - 1);
    const s = clamp(t.L * (0.22 + rowT * 0.52), t.L * 0.18, t.L * 0.78);
    const pr = info.prof(s);
    const a = (t.windows.a || 76) * DEG, hh = (pr.yT - pr.yB) / 2;
    // low-wing types: keep the eye well above the wing (upper half of the cabin) so the whole wing is in view
    let ey = hh * Math.cos(a);
    if (!t.highWing) ey = Math.max(ey, hh * 0.3);
    const ez = pr.hw * Math.sqrt(Math.max(0.05, 1 - (ey / Math.max(0.01, hh)) ** 2)) + 0.22;
    const eye = _v1.set(info.xN - s, pr.yM + ey, side * (ez + 0.08));
    camera.position.copy(root.localToWorld(eye));
    _q2.setFromEuler(_e.set(0, cam.yaw - Math.PI / 2, 0, 'YXZ'));
    const qp = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), cam.pitch);
    camera.quaternion.copy(root.quaternion).multiply(_q2).multiply(qp);
  } else if (VW === 'chase') {
    const fwd = _v1.set(1, 0, 0).applyQuaternion(root.quaternion); fwd.y *= 0.3; fwd.normalize();
    const d = L * 1.25 * cam.extDist;
    const tgt = root.position.clone().addScaledVector(fwd, -d).add(new THREE.Vector3(0, L * 0.22 + 2, 0));
    const ya = cam.extYaw - 200 * DEG;
    if (Math.abs(ya) > 1e-3) { tgt.sub(root.position).applyAxisAngle(new THREE.Vector3(0, 1, 0), ya).add(root.position); }
    if (!cam.chaseInit) { cam.pos.copy(tgt); cam.chaseInit = true; }
    cam.pos.lerp(tgt, 1 - Math.exp(-dt * 4));
    camera.position.copy(cam.pos);
    camera.lookAt(root.position.clone().add(new THREE.Vector3(0, L * 0.06, 0)).addScaledVector(fwd, L * 0.2));
  } else if (VW === 'orbit') {
    const d = L * 1.1 * cam.extDist;
    const hdg = (foc ? foc.hdg : P.fm.heading) * DEG;
    const a = cam.extYaw + hdg * 0;
    camera.position.set(root.position.x + Math.sin(a) * Math.cos(cam.extPitch) * d, root.position.y + Math.sin(cam.extPitch) * d + 1, root.position.z + Math.cos(a) * Math.cos(cam.extPitch) * d);
    camera.lookAt(root.position.x, root.position.y + 1, root.position.z);
  } else if (VW === 'spotter') {
    const ap = airportById(cam.spotAirportId) || nearestAirport(root.position.x, root.position.z).ap;
    const area = ap.spottingArea;
    if (area?.position && area?.target) {
      camera.position.set(area.position.x, ap.elev + 5.4, area.position.z);
      const track = G.spotting?.active && cam.spotTrackId
        ? G.traffic?.flights.find((flight) => flight.id === cam.spotTrackId && !flight.dead)
        : null;
      if (cam.spotTrackId && !track) cam.spotTrackId = null;
      const target = track ? { x: track.x, y: track.y + 3, z: track.z } : area.target;
      const dx = target.x - area.position.x, dz = target.z - area.position.z;
      const baseYaw = Math.atan2(dx, dz);
      const basePitch = track
        ? Math.atan2(target.y - camera.position.y, Math.max(1, Math.hypot(dx, dz)))
        : Math.atan2(-2.2, Math.max(1, Math.hypot(dx, dz)));
      const yaw = baseYaw + cam.spotYaw;
      const pitch = clamp(basePitch + cam.spotPitch, -0.8, 0.55);
      const direction = new THREE.Vector3(
        Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch),
      );
      camera.lookAt(camera.position.clone().add(direction));
    } else {
      camera.position.set(ap.tower.x, ap.elev + 18, ap.tower.z);
      camera.lookAt(ap.C.x, ap.elev + 4, ap.C.z);
    }
    cam.fov = clamp(cam.fov, 25, 78);
  } else if (VW === 'tower') {
    const ap = nearestAirport(root.position.x, root.position.z).ap;
    const th = (ap.size === 'hub' ? 70 : ap.size === 'regional' ? 42 : 22) + 8.5;
    const tdx = root.position.x - ap.tower.x, tdz = root.position.z - ap.tower.z, tdl = Math.hypot(tdx, tdz) || 1;
    camera.position.set(ap.tower.x + (tdx / tdl) * 11.5, ap.elev + th, ap.tower.z + (tdz / tdl) * 11.5);
    camera.lookAt(root.position);
    const dist = camera.position.distanceTo(root.position);
    cam.fov = clamp(2 * Math.atan((L * 2.2) / dist) * RAD, 2, 60);
  } else if (VW === 'flyby') {
    const v = foc
      ? new THREE.Vector3(Math.sin(foc.hdg * DEG) * foc.v, foc.vs, -Math.cos(foc.hdg * DEG) * foc.v)
      : P.fm.vel;
    if (!cam.flyby || cam.flyby.distanceTo(root.position) > Math.max(900, v.length() * 9) || (cam.flyby && _v1.copy(cam.flyby).sub(root.position).dot(v) < -v.length() * 160)) {
      const f = v.length() > 5 ? v.clone().normalize() : new THREE.Vector3(1, 0, 0).applyQuaternion(root.quaternion);
      const side = new THREE.Vector3(-f.z, 0, f.x).normalize();
      cam.flyby = root.position.clone().addScaledVector(f, Math.max(120, v.length() * 5)).addScaledVector(side, L * 1.1).add(new THREE.Vector3(0, 4, 0));
    }
    camera.position.copy(cam.flyby);
    camera.lookAt(root.position);
  }
  // Motion feedback is applied after the camera has been placed on the aircraft,
  // so it remains local to cockpit / passenger views and does not alter flight physics.
  applyCameraMotion(P, VW, dt, foc);
  // keep external cameras above ground
  if (G.view !== 'cockpit' && VW !== 'wing') {
    const gh = surfaceAt(camera.position.x, camera.position.z).h + 1.6;
    if (camera.position.y < gh) camera.position.y = gh;
  }
  camera.fov += (cam.fov - camera.fov) * Math.min(1, dt * 8);
  camera.near = VW === 'cockpit' ? 0.03 : VW === 'wing' ? 0.08 : 0.3;
  camera.updateProjectionMatrix();
  cam.vel.copy(camera.position).sub(prev).divideScalar(Math.max(dt, 1e-3));
}

// ------------------------------------------------------------------ mouse
const ray = new THREE.Raycaster();
const mouse = { down: false, btn: 0, x: 0, y: 0, moved: 0, ctl: null };
const ndc = new THREE.Vector2();
function pickAt(x, y) {
  const P = G.player; if (!P || G.view !== 'cockpit') return null;
  ndc.set((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1);
  camera.updateMatrixWorld();
  ray.setFromCamera(ndc, camera);
  ray.far = 3;
  return P.cockpit.pick(ray);
}
const cv = renderer.domElement;
cv.addEventListener('contextmenu', (e) => e.preventDefault());
cv.addEventListener('mousedown', (e) => { audio.start(); mouse.down = true; mouse.btn = e.button; mouse.x = e.clientX; mouse.y = e.clientY; mouse.moved = 0; mouse.ctl = pickAt(e.clientX, e.clientY); });
addEventListener('mouseup', (e) => {
  if (mouse.down && mouse.moved < 5 && mouse.ctl) { mouse.ctl.act(mouse.btn === 2 ? 'rclick' : 'click', 1); audio.click(); }
  mouse.down = false; mouse.ctl = null;
});
addEventListener('mousemove', (e) => {
  const dx = e.clientX - mouse.x, dy = e.clientY - mouse.y;
  if (mouse.down) {
    mouse.moved += Math.abs(dx) + Math.abs(dy);
    if (mouse.moved >= 5 || !mouse.ctl) {
      if (G.view === 'cockpit' && mouse.btn === 2 && !mouse.ctl) moveHead(-dy * 0.004, dx * 0.004, 0);
      else if (G.view === 'cockpit') { cam.yaw -= dx * 0.0042 * (cam.fov / 62); cam.pitch = clamp(cam.pitch - dy * 0.0042 * (cam.fov / 62), -70 * DEG, 75 * DEG); cam.yaw = clamp(cam.yaw, -165 * DEG, 165 * DEG); }
      else if (G.view === 'wing') { cam.yaw -= dx * 0.0042 * (cam.fov / 62); cam.pitch = clamp(cam.pitch - dy * 0.0042 * (cam.fov / 62), -60 * DEG, 45 * DEG); const c0 = wingYaw(cam.wingSide || 1); cam.yaw = clamp(cam.yaw, c0 - 80 * DEG, c0 + 80 * DEG); }
      else if (G.view === 'spotter') {
        cam.spotYaw = clamp(cam.spotYaw - dx * 0.0042, -Math.PI * 0.92, Math.PI * 0.92);
        cam.spotPitch = clamp(cam.spotPitch - dy * 0.0042, -0.75, 0.55);
      } else { cam.extYaw -= dx * 0.006; cam.extPitch = clamp(cam.extPitch + dy * 0.004, -0.2, 1.45); }
    }
  } else if (G.view === 'cockpit' && G.player) {
    const c = pickAt(e.clientX, e.clientY);
    const tip = $('tip');
    if (c && c.tip) { tip.textContent = c.tip; tip.style.display = 'block'; cv.style.cursor = 'pointer'; } else { tip.style.display = 'none'; cv.style.cursor = 'default'; }
  }
  mouse.x = e.clientX; mouse.y = e.clientY;
});
cv.addEventListener('wheel', (e) => {
  e.preventDefault();
  const d = e.deltaY > 0 ? -1 : 1;
  if (G.view === 'cockpit') {
    const c = pickAt(e.clientX, e.clientY);
    if (c) { c.act('wheel', d); audio.click(); return; }
    cam.fov = clamp(cam.fov - d * 4, 20, 90);
  } else if (G.view === 'wing') cam.fov = clamp(cam.fov - d * 3.2, 28, 82);
  else if (G.view === 'tower') cam.fov = clamp(cam.fov * (d > 0 ? 0.85 : 1.15), 1, 70);
  else if (G.view === 'spotter') cam.fov = clamp(cam.fov - d * 3.2, 25, 78);
  else cam.extDist = clamp(cam.extDist * (d > 0 ? 0.9 : 1.1), 0.25, 8);
}, { passive: false });

// ------------------------------------------------------------------ keyboard commands
function handleKeys(P) {
  if (G.spotting?.active) { input.joy.events.length = 0; input.takePressed(); return; }
  for (const a of input.joy.events) {
    const P2 = G.player; if (!P2 || G.paused || !G.started) break;
    const fm = P2.fm, ap = P2.ap;
    switch (a) {
      case 'apDisc': if (ap.mcp.ap) { ap.disconnectAP(); audio.click(); } break;
      case 'apToggle': ap.mcp.ap ? ap.disconnectAP() : ap.engageAP(); audio.click(); break;
      case 'atToggle': ap.mcp.at ? ap.disconnectAT() : ap.engageAT(); audio.click(); break;
      case 'toga': P2._joyToga = true; break;
      case 'park': fm.ctl.park = !fm.ctl.park; break;
      case 'gear': fm.ctl.gearDown = !fm.ctl.gearDown; audio.clunk(); break;
      case 'flapsDn': fm.ctl.flapIdx = Math.min(fm.detents.length - 1, fm.ctl.flapIdx + 1); audio.clunk(); break;
      case 'flapsUp': fm.ctl.flapIdx = Math.max(0, fm.ctl.flapIdx - 1); audio.clunk(); break;
      case 'spdbrk': fm.ctl.speedbrake = fm.ctl.speedbrake > 0 ? 0 : 1; break;
      case 'armSpl': fm.ctl.spoilersArmed = !fm.ctl.spoilersArmed; break;
      case 'view': setView(VIEWS[(VIEWS.indexOf(G.view) + 1) % VIEWS.length]); break;
      case 'atc': G.atc?.togglePanel(); G.ground?.closePanel(); break;
    }
  }
  for (const k of input.takePressed()) {
    const c = k.code;
    if (c === 'Escape') { togglePause(); continue; }
    if (c === 'KeyH' || c === 'F1') { toggleHelp(); continue; }
    if (!P || G.paused) continue;
    const fm = P.fm, ap = P.ap, sys = P.sys;
    if (G.atc && G.atc.panelOpen && /^Digit[0-9]$/.test(c)) { G.atc.choose(+c.slice(5)); continue; }
    if (G.ground && G.ground.panelOpen && /^Digit[0-9]$/.test(c)) { G.ground.choose(+c.slice(5)); continue; }
    if (/^Digit[1-7]$/.test(c)) { setView(VIEWS[+c.slice(5) - 1]); continue; }
    switch (c) {
      case 'KeyX': if (G.view === 'cockpit') { cam.headOff.set(0, 0, 0); cam.yaw = 0; cam.pitch = -8 * DEG; } break;
      case 'KeyC': setView(VIEWS[(VIEWS.indexOf(G.view) + 1) % VIEWS.length]); break;
      case 'KeyG': fm.ctl.gearDown = !fm.ctl.gearDown; audio.clunk(); break;
      case 'BracketRight': if (G.view === 'wing') { cam.cabinRow = Math.min(cam.cabinRows, cam.cabinRow + 1); markViewBar(); } else { fm.ctl.flapIdx = Math.min(fm.detents.length - 1, fm.ctl.flapIdx + 1); audio.clunk(); } break;
      case 'BracketLeft': if (G.view === 'wing') { cam.cabinRow = Math.max(1, cam.cabinRow - 1); markViewBar(); } else { fm.ctl.flapIdx = Math.max(0, fm.ctl.flapIdx - 1); audio.clunk(); } break;
      case 'Slash': if (k.shift) fm.ctl.spoilersArmed = !fm.ctl.spoilersArmed; else fm.ctl.speedbrake = fm.ctl.speedbrake > 0 ? 0 : 1; break;
      case 'KeyP': fm.ctl.park = !fm.ctl.park; break;
      case 'KeyZ': if (k.shift) { ap.mcp.at ? ap.disconnectAT() : ap.engageAT(); } else { ap.mcp.ap ? ap.disconnectAP() : ap.engageAP(); } audio.click(); break;
      case 'Home': if (k.shift) P.lever.value = 1; break;
      case 'KeyT': G.atc?.togglePanel(); G.ground?.closePanel(); break;
      case 'KeyY': G.ground?.togglePanel(); G.atc?.closePanel(); break;
      case 'KeyL': { const L = sys.sw.lights; const on = !L.landing; L.landing = on; L.turnoff = on; } break;
      case 'KeyO': { const L = sys.sw.lights; L.strobe = !L.strobe; } break;
      case 'KeyN': { const L = sys.sw.lights; L.nav = !L.nav; L.logo = L.nav; } break;
      case 'KeyJ': { const L = sys.sw.lights; L.beacon = !L.beacon; } break;
      case 'KeyI': { const L = sys.sw.lights; L.taxi = !L.taxi; } break;
      case 'KeyE': if (k.shift) quickStart(P); break;
      case 'KeyV': if (G.view === 'wing') { cam.wingSide = -(cam.wingSide || 1); cam.yaw = wingYaw(cam.wingSide); } else cam.seat = 1 - cam.seat; break;
      case 'KeyK': G.ground?.toggleDoors(P); break;
      case 'KeyB': {
        // B cycles through the complete AI fleet, then returns to the player.
        // Shift+B always returns immediately, even when there are many AI aircraft.
        const list = (G.traffic?.flights || []).filter((f) => !f.dead).slice().sort((a, b) =>
          Math.hypot(a.x - P.fm.pos.x, a.z - P.fm.pos.z) - Math.hypot(b.x - P.fm.pos.x, b.z - P.fm.pos.z));
        const i = G.camFocus ? list.indexOf(G.camFocus) : -1;
        const returnToPlayer = () => {
          G.camFocus = null;
          const view = G._focusReturnView || 'cockpit';
          G._focusReturnView = null;
          if (G.view !== view) setView(view);
        };
        if (k.shift && G.camFocus) {
          returnToPlayer();
        } else if (G.camFocus && (i < 0 || i >= list.length - 1)) {
          returnToPlayer();
        } else if (list.length) {
          if (!G.camFocus) G._focusReturnView = G.view;
          G.camFocus = list[i + 1];
          if (G.camFocus && G.view === 'cockpit') setView('orbit');
        } else {
          returnToPlayer();
        }
        say(G.camFocus ? `Watching ${G.camFocus.callsign} (${G.camFocus.t.name}) - ${G.camFocus.state}` : 'Camera back on your aircraft', 'pilot');
        break;
      }
    }
  }
}
// Shift+E: automatic engine start sequence (for players who don't want the full procedure)
function quickStart(P) {
  P.copilot?.command('Start the ' + P.t.name);
}
function autoStartTick(P, dt) {
  P.copilot?.update(dt);
}

// ------------------------------------------------------------------ player simulation
const inp = { pitch: 0, roll: 0, yaw: 0, tiller: 0, thr: null, brakeL: 0, brakeR: 0, toga: false, rev: false };
let gustT = 0;
let turbulenceMemory = 0;
let gustResponse = 2.4;
const gust = new THREE.Vector3(), gustTgt = new THREE.Vector3();
function simPlayer(dt) {
  const P = G.player; if (!P || P.crashed) return;
  const fm = P.fm, ap = P.ap, sys = P.sys, lv = P.lever;
  advanceAiPilot(P);
  const aiOwnsControls = !!(P.aiPilot && ['takeoff', 'flying', 'approach', 'landing'].includes(P.aiPilotPhase));
  const ax = input.axes;
  // throttle keys
  const thrRate = 0.45 * dt;
  let mv = false;
  const headMv = input.headMode && input.down('ShiftLeft', 'ShiftRight');
  if (headMv ? input.down('Equal', 'NumpadAdd', 'F3') : input.down('ArrowUp', 'PageUp', 'Equal', 'NumpadAdd', 'F3')) { lv.value = Math.min(1, Math.max(0, lv.value) + thrRate); mv = true; }
  if (headMv ? input.down('Minus', 'NumpadSubtract', 'F2') : input.down('ArrowDown', 'PageDown', 'Minus', 'NumpadSubtract', 'F2')) { lv.value = Math.max(0, lv.value - thrRate); mv = true; }
  if (input.down('F1', 'End')) { lv.value = 0; mv = true; }
  const J = input.joy.state, JH = input.joy.held;
  if (J.throttle !== undefined) { const tv = J.throttle; if (P._gpThr === undefined || Math.abs(tv - P._gpThr) > 0.01) { lv.value = tv; mv = true; P._gpThr = tv; } }
  const revKey = (input.down('KeyR', 'F2') || JH.reverse) && lv.value <= 0.02;
  if (mv) lv.moved = true;
  const isAirbus = P.t.cockpit === 'airbus';
  for (let i = 0; i < lv.v.length; i++) lv.v[i] = Math.max(0, lv.value);
  inp.thr = { v: lv.v, moved: !aiOwnsControls && !!(lv.moved && (!isAirbus || lv.value <= 0.02)) };
  if (isAirbus && ap.mcp.at && lv.value > 0.02) inp.thr.moved = false;
  lv.moved = false;
  inp.rev = aiOwnsControls ? false : (revKey || lv.value < -0.05);
  inp.pitch = aiOwnsControls ? 0 : ax.pitch; inp.roll = aiOwnsControls ? 0 : ax.roll; inp.yaw = aiOwnsControls ? 0 : ax.yaw;
  if (fm.onGround && !aiOwnsControls) {
    // on the ground A/D also steer (nose wheel at taxi speed, rudder at speed) so the aircraft turns with the keys
    const steer = clamp(ax.yaw + ax.roll, -1, 1);
    inp.yaw = steer;
    inp.tiller = fm.out.gs < 25 ? (J.tiller !== undefined && Math.abs(J.tiller) > 0.02 ? J.tiller : steer) : 0;
  } else inp.tiller = 0;
  if (aiOwnsControls && P.aiPilotPhase === 'takeoff' && fm.onGround) {
    const runway = playerOnDepartureRunway(P);
    if (runway) {
      const headingError = angDiff(fm.heading, runway.end.hdg);
      inp.yaw = clamp(headingError * 0.035, -0.28, 0.28);
      inp.tiller = fm.out.gs < 25 ? inp.yaw * 0.35 : 0;
    }
  }
  const brk = input.down('Period', 'NumpadDecimal', 'Space') ? 1 : 0;
  const jb = JH.brakes ? 1 : 0;
  inp.brakeL = aiOwnsControls ? 0 : Math.max(brk, jb, input.down('Comma') ? 1 : 0, J.brakeL || 0); inp.brakeR = aiOwnsControls ? 0 : Math.max(brk, jb, J.brakeR || 0);
  // ATC hold-short instructions add a ground-only braking demand near runway crossings.
  if (!aiOwnsControls) G.atc?.applyTaxiHold?.(inp);
  if (JH.trimUp) fm.ctl.trim = clamp(fm.ctl.trim + dt * 0.4, -2.5, 2.5);
  if (JH.trimDn) fm.ctl.trim = clamp(fm.ctl.trim - dt * 0.4, -2.5, 2.5);
  inp.toga = !!P._aiPilotTogaPending;
  P._aiPilotTogaPending = false;
  if (!aiOwnsControls) {
    if (P._joyToga) { P._joyToga = false; inp.toga = true; lv.value = 1; }
    if (input.down('Home') && !P._togaLatch) { inp.toga = true; P._togaLatch = true; lv.value = 1; }
    if (!input.down('Home')) P._togaLatch = false;
  }
  P.sim.stickPitch = aiOwnsControls ? 0 : ax.pitch; P.sim.stickRoll = aiOwnsControls ? 0 : ax.roll;
  // Turbulence follows the local weather field, with gradual transitions between regions.
  const agl = fm.out.agl ?? 0;
  const localWx = G.weather.sample(fm.pos.x, fm.pos.z);
  const cloudDensity = G.weather.cloudDensityAt(fm.pos);
  const baseTb = G.weather.turbulenceAt(fm.pos, agl);
  const response = P.t.cat === 'ga' ? 1.7 : P.t.cat === 'turboprop' ? 1.3 : P.t.cat === 'regional' ? 1.12 : P.t.cat === 'wide' ? 0.78 : P.t.mass?.mtow > 180000 ? 0.68 : 0.95;
  const massDamping = clamp(Math.sqrt(78000 / Math.max(900, P.t.mass?.mtow || 78000)), 0.55, 1.8);
  const shear = G.weather.windShearAt ? G.weather.windShearAt(fm.pos.x, fm.pos.y, fm.pos.z) : 0;
  const regionalTb = clamp(baseTb * response * massDamping + clamp(shear / 12, 0, 1.5) * 0.35, 0, 3.0);
  const transitionRate = regionalTb > turbulenceMemory ? 1.15 : 0.62;
  turbulenceMemory += (regionalTb - turbulenceMemory) * (1 - Math.exp(-dt * transitionRate));
  const tb = turbulenceMemory;

  // Short, irregular impulses create continuous light bumps; stronger gusts are occasional
  // and become more likely in cloud, rain and storm regions. Amplitude is bounded for stability.
  gustT -= dt;
  if (gustT <= 0) {
    const activity = clamp(tb / 1.35, 0, 1.5);
    const stormFactor = localWx.type === 'STORM' ? 0.075 : localWx.type === 'RAIN' ? 0.025 : 0;
    const strong = Math.random() < clamp(0.045 + activity * 0.075 + cloudDensity * 0.035 + stormFactor, 0.045, 0.24);
    gustT = 0.24 + Math.random() * 0.72;
    const amplitude = clamp(tb * (strong ? 5.5 + Math.random() * 2.8 : 2.2 + Math.random() * 2.0), 0, 7.2);
    gustTgt.set(
      (Math.random() - 0.5) * amplitude * (strong ? 1.25 : 1.0),
      (Math.random() - 0.5) * amplitude * (strong ? 1.9 : 1.2),
      (Math.random() - 0.5) * amplitude * (strong ? 1.25 : 1.0)
    );
    gustResponse = strong ? 1.2 + Math.random() * 0.55 : 2.0 + Math.random() * 1.2;
  }
  gust.lerp(gustTgt, 1 - Math.exp(-dt * gustResponse));
  G.worldIf.turb.copy(gust);
  fm.ice = Math.max(0, (fm.ice || 0) + dt * ((G.weather.cloudDensityAt(fm.pos) > 0.3 && fm.out.oat < 2 && !sys.sw.wingAI ? 0.004 : -0.01)));
  autoStartTick(P, dt);
  sys.update(dt);
  ap.update(dt, inp);
  for (const en of fm.eng) en.update(dt, fm.ctl.thr[en.idx], { ...fm.env }, sys.bleed, en._fuelAvail ?? true, sys.starterPower);
  if (P.towed) { fm.out.agl = fm.gearH - 0.18; }
  else fm.step(dt, G.worldIf);
  if (fm.crashed && !P.crashed) {
    P.crashed = fm.crashed;
    $('crash').innerHTML = `<div class="ptitle">${fm.crashed}</div><div>Press Esc for the menu or click to restart.</div><div class="row" style="justify-content:center"><button id="crRestart" class="primary">Restart</button></div>`;
    $('crash').classList.remove('hidden');
    $('crRestart').onclick = () => { $('crash').classList.add('hidden'); startFlight(); };
  }
}

// ------------------------------------------------------------------ HUD
let hudT = 0;
function updateHud(dt) {
  const P = G.player; if (!P || G.spotting?.active) return;
  hudT -= dt; if (hudT > 0) return;
  const fm = P.fm, o = fm.out, ap = P.ap;
  const f = ap.fma ? ap.fma() : {};
  const pilotButton = $('aiPilotToggle');
  if (pilotButton) {
    const pilotLabel = P.aiPilot ? (P.aiPilotPhase === 'armed' ? 'AI Pilot ARMED' : 'AI Pilot ON') : 'AI Pilot OFF';
    pilotButton.textContent = pilotLabel;
    pilotButton.classList.toggle('on', !!P.aiPilot);
  }
  const wx = G.weather.sample(fm.pos.x, fm.pos.z);
  const h = G.hours;
  const fl = fm.detents[fm.ctl.flapIdx].name;
  const n1 = fm.eng.map((e) => e.n1.toFixed(0)).join('/');
  const freq = G.atc ? G.atc.freqLabel() : '';
  $('hudData').textContent =
    `${P.callsign}  ${P.t.icao}   ${pad(Math.floor(h), 2)}:${pad(Math.floor((h % 1) * 60), 2)} local\n` +
    `IAS ${String(Math.round((o.ias || 0) / KT)).padStart(3)} kt  GS ${String(Math.round((o.gs || 0) / KT)).padStart(3)}  M${(o.mach || 0).toFixed(2)}\n` +
    `ALT ${String(Math.round(fm.pos.y / FT)).padStart(5)} ft  AGL ${String(Math.round((o.agl || 0) / FT)).padStart(5)}  VS ${String(Math.round((o.vs || 0) / FT * 60)).padStart(5)}\n` +
    `HDG ${pad(Math.round(fm.heading) % 360, 3)}  N1 ${n1}  THR ${(Math.max(0, P.lever.value) * 100).toFixed(0)}%\n` +
    `FLAPS ${fl}  GEAR ${fm.ctl.gearDown ? 'DN' : 'UP'}  ${fm.ctl.park ? 'PARK BRK  ' : ''}${fm.ctl.speedbrake ? 'SPDBRK  ' : ''}${fm.ctl.spoilersArmed ? 'GND SPLR ARM' : ''}\n` +
    `AP ${ap.mcp.ap ? 'ON ' : 'OFF'} A/T ${ap.mcp.at ? 'ON ' : 'OFF'}  ${f.thr || ''} | ${f.lat || ''} | ${f.ver || ''}\n` +
    `WX ${wx.type}  wind ${pad(Math.round(wx.windDir), 3)}/${Math.round(wx.windSpd / KT)}kt  vis ${(wx.vis / 1609).toFixed(1)}mi\n` +
    `TURBULENCE ${Math.round(G.weather.turbulenceIntensity || 35)} / 100\n` +
    `${freq}`;
}

function toggleFlightPlanPanel() {
  const panel = $('flightPlanPanel');
  if (!panel) return;
  const opening = panel.classList.contains('hidden');
  if (!opening) { panel.classList.add('hidden'); return; }
  G.atc?.closePanel(); G.ground?.closePanel();
  fillFlightPlanPanel();
  panel.classList.remove('hidden');
}
function fillFlightPlanPanel() {
  const P = G.player, select = $('flightPlanDest');
  if (!P || !select) return;
  const parkedAt = parkedGateAirport(P);
  const currentOrigin = parkedAt || P.dep;
  select.innerHTML = '';
  for (const ap of AIRPORTS) {
    if (ap.id === currentOrigin?.id) continue;
    opt(select, ap.id, `${ap.id} — ${ap.name}`);
  }
  select.value = P.dest?.id || '';
  const enabled = !!parkedAt;
  select.disabled = !enabled;
  $('flightPlanApply').disabled = !enabled;
  $('flightPlanStatus').textContent = enabled
    ? `Parked at ${parkedAt.id}. Choose a new destination and update your route.`
    : 'Destination changes are available only when parked on a gate with the parking brake set.';
}
function applyFlightPlanDestination() {
  const P = G.player;
  const origin = parkedGateAirport(P);
  if (!P || !origin) {
    $('flightPlanStatus').textContent = 'Not parked at a gate. Set the parking brake on a stand first.';
    fillFlightPlanPanel();
    return;
  }
  const dest = airportById($('flightPlanDest').value);
  if (!dest || dest.id === origin.id) {
    $('flightPlanStatus').textContent = 'Choose a different destination airport.';
    return;
  }
  const oldDep = P.dep, oldDest = P.dest;
  try {
    P.dep = origin;
    P.dest = dest;
    P.cdu.orig = origin;
    P.cdu.dest = dest;
    P.cdu.cruiseFL = null;
    P.cdu._build();
    if (!P.ap.route || !P.ap.route.legs?.length) throw new Error('Route could not be built');
    P.ap.route.active = 1;
    P.ap.mcp.alt = Math.round(P.ap.route.cruise / FT / 100) * 100;
    P.ap.armed.lnav = false; P.ap.armed.vnav = false;
    P.ap.armed.loc = false; P.ap.armed.gs = false;
    if (P.ap.mcp.ap) P.ap.disconnectAP('ROUTE CHANGED');
    if (P.ap.mcp.at) P.ap.disconnectAT();
    P.aiPilotPhase = P.aiPilot ? 'armed' : 'off';
    P.aiPilotTakeoffStarted = false;
    P._aiPilotTogaPending = false;
    P.phase = 'gate';
    G.atc?.startFlight(P, 'gate');
    $('flightPlanStatus').textContent = `Route updated: ${origin.id} → ${dest.id} (${Math.round(P.ap.route.total / NM)} nm).`;
    say(`Flight plan updated: ${origin.id} to ${dest.id}. AI Pilot ${P.aiPilot ? 'armed for the next departure' : 'available when ready'}.`, 'pilot');
    fillFlightPlanPanel();
    $('flightPlanPanel').classList.add('hidden');
  } catch (error) {
    P.dep = oldDep; P.dest = oldDest;
    P.cdu.orig = oldDep; P.cdu.dest = oldDest;
    try { P.cdu._build(); } catch (restoreError) { console.warn('Flight plan restore failed', restoreError); }
    $('flightPlanStatus').textContent = 'Could not update route: ' + error.message;
  }
}
$('flightPlanApply').onclick = applyFlightPlanDestination;
$('flightPlanClose').onclick = () => $('flightPlanPanel').classList.add('hidden');

// ------------------------------------------------------------------ pause / help
function togglePause(force) {
  if (!G.started) return;
  G.paused = force ?? !G.paused;
  $('pausePanel').classList.toggle('hidden', !G.paused);
  if (G.paused) {
    $('pTime').value = G.hours; $('pTimeV').textContent = `${pad(Math.floor(G.hours), 2)}:${pad(Math.round((G.hours % 1) * 60), 2)}`;
    $('pWx').value = G.wxMode; $('pTimeScale').value = G.timeScale; $('pSimRate').value = G.simRate;
    $('pDensity').value = String(G.sceneryDensity);
    $('pTurb').value = String(G.weather.turbulenceIntensity || 35); $('pTurbV').textContent = $('pTurb').value + ' / 100';
  }
}
$('pTime').oninput = () => { G.hours = +$('pTime').value; $('pTimeV').textContent = `${pad(Math.floor(G.hours), 2)}:${pad(Math.round((G.hours % 1) * 60), 2)}`; };
$('pTimeScale').onchange = () => { G.timeScale = +$('pTimeScale').value; };
$('pSimRate').onchange = () => { G.simRate = +$('pSimRate').value; };
$('pWx').onchange = () => applyWeather($('pWx').value);
$('pDensity').onchange = () => applySceneryDensity($('pDensity').value);
$('pTurb').oninput = () => setTurbulenceIntensity($('pTurb').value);
$('pResume').onclick = () => togglePause(false);
$('pJoy').onclick = () => joyPanel.toggle(true);
$('mJoy').onclick = () => joyPanel.toggle(true);
$('pMenu').onclick = () => { togglePause(false); removePlayer(); G.started = false; G.traffic?.reset(0); $('hud').classList.add('hidden'); $('menu').classList.remove('hidden'); };
document.querySelectorAll('#hudBtns button').forEach((b) => b.onclick = () => {
  const k = b.dataset.k;
  if (k === 'atc') { G.atc?.togglePanel(); G.ground?.closePanel(); $('flightPlanPanel')?.classList.add('hidden'); }
  if (k === 'ground') { G.ground?.togglePanel(); G.atc?.closePanel(); $('flightPlanPanel')?.classList.add('hidden'); }
  if (k === 'view') setView(VIEWS[(VIEWS.indexOf(G.view) + 1) % VIEWS.length]);
  if (k === 'help') toggleHelp();
  if (k === 'pause') togglePause();
  if (k === 'aiPilot') toggleAiPilot();
  if (k === 'flightPlan') toggleFlightPlanPanel();
  if (k === 'tablet') G.player?.tablet?.show('MAP');
  if (k === 'copilot') G.player?.tablet?.show('COPILOT');
});
const HELP = [
  ['Flight controls', [['W / S', 'Pitch: nose down / nose up'], ['A / D', 'Roll left / right (also steers on the ground)'], ['Q / E  or  Left / Right arrows', 'Rudder and nose-wheel steering'], ['Up / Down arrows  (or PageUp / PageDown)', 'Thrust levers'], ['End', 'Thrust idle'], ['R (hold, levers idle)', 'Reverse thrust'], ['Home', 'TOGA'], ['Period / Space (hold)', 'Brakes'], ['P', 'Parking brake'], ['[ / ]', 'Flaps up / down'], ['G', 'Landing gear'], ['/  (Shift+/ arm)', 'Speedbrake / arm ground spoilers'], ['Joystick / HOTAS', 'Fully supported: Menu (Esc) or main menu > Joystick setup to assign axes and buttons (each axis activates once you move it)']]],
  ['Autoflight', [['Z', 'Autopilot on/off'], ['Shift+Z', 'Autothrottle on/off'], ['Cockpit FCU / MCP', 'Click buttons, mouse wheel on knobs; push (left click) / pull (right click)'], ['CDU / MCDU', 'Click keys. INIT: FROM/TO (e.g. SPMI/SBWT) builds the LNAV/VNAV route']]],
  ['Views', [['1-6 or camera bar', 'Jump straight to cockpit, chase, orbit, tower, flyby or wing view (C cycles)'], ['Shift + arrows', 'Cockpit: move your head forward / back / left / right'], ['Shift + PageUp / PageDown', 'Cockpit: move your head up / down'], ['Right mouse drag', 'Cockpit: slide your head around the flight deck'], ['X', 'Cockpit: reset to the normal seat position'], ['Mouse drag', 'Look around / orbit'], ['Mouse wheel', 'Zoom (or turn a knob under the cursor)'], ['V', 'Swap captain / first officer seat (wing view: swap left / right window)'], ['[ / ]', 'Choose passenger window row in wing view'], ['Mouse wheel', 'Zoom passenger window view in / out'], ['B', 'Cycle through AI aircraft, then return to yours; Shift+B returns immediately'], ['Click switches', 'Every cockpit switch is interactive; hover for a tooltip']]],
  ['Lights and systems', [['L', 'Landing + runway turnoff lights'], ['O', 'Strobes'], ['N', 'Nav + logo'], ['J', 'Beacon'], ['I', 'Taxi light'], ['Shift+E', 'AI copilot assisted startup']]],
  ['ATC and ground', [['T', 'ATC menu (digits pick options)'], ['Y', 'Ground services: jetbridge, stairs, catering, fuel, baggage, pushback'], ['K', 'Open / close passenger doors']]],
  ['Sim', [['Esc', 'Pause menu: time of day, time speed, sim rate, weather'], ['H', 'This help']]],
];
function toggleHelp(force) {
  const el = $('helpPanel');
  if (!el.innerHTML) el.innerHTML = HELP.map(([h, rows]) => `<h4>${h}</h4>` + rows.map(([k, d]) => `<div><kbd>${k}</kbd> ${d}</div>`).join('')).join('') + '<div class="row"><button id="hClose" class="primary">Close</button></div>';
  const show = force ?? el.classList.contains('hidden');
  if ($('hud').classList.contains('hidden')) $('hud').classList.remove('hidden');
  el.classList.toggle('hidden', !show);
  const c = $('hClose'); if (c) c.onclick = () => { el.classList.add('hidden'); if (!G.started) $('hud').classList.add('hidden'); };
}

// ------------------------------------------------------------------ world update
let worldAcc = 0, trafficAcc = 0, groundAcc = 0, cockpitAcc = 0;
const WORLD_TICK = 1 / 30;
const TRAFFIC_TICK = 1 / 30;
const COCKPIT_TICK = 1 / 20;
function updateWorld(dt) {
  const P = G.player;
  const cp = camera.position;
  const focus = P ? P.fm.pos : cp;
  const wx = G.weather.sample(cp.x, cp.z);
  const inCloud = G.weather.cloudDensityAt(cp);
  G.inCloud = lerp(G.inCloud || 0, inCloud, 1 - Math.exp(-dt * 3));
  const vis = Math.min(wx.vis, lerp(wx.vis, 45, smoothstep(0, 0.8, G.inCloud)));
  const st = G.sky.update(G.hours, cp, focus, {
    dayOfYear: G.dayOfYear, cover: wx.cover, vis, precip: wx.precip, inCloud: G.inCloud,
  });
  G.night = st.night; G.day = st.day;
  if (G._winterApplied == null || Math.abs(G._winterApplied - st.winter) > 0.001) {
    G._winterApplied = st.winter;
    G.terrain.setSeason(st.winter);
    G.veg.setSeason(st.winter);
    G.cities.setSeason(st.winter);
    G.airports.setSeason(st.winter);
    G.water.setSeason(st.winter);
  }
  G.weather.update(dt, G.timeScale);
  G.weather.updateClouds(cp, G.sky, dt, P ? P.fm.pos : null);
  const belowCloudBase = cp.y < wx.base;
  G.weather.updateSnow(cp, cam.vel, st.winter, wx.precip, wx.cover, belowCloudBase, dt);
  G.weather.updateRain(cp, cam.vel, wx.precip, dt, belowCloudBase, st.winter);
  if (G.weather.maybeLightning(cp, dt)) setTimeout(() => audio.beep(40, 1.2, 'sawtooth', 0.15), 600 + Math.random() * 2500);
  G.terrain.update(cp, G.quality.terrainBudget);
  G.water.update(G.t, cp, 0.6 + wx.windSpd / 12);
  const agl = cp.y - surfaceAt(cp.x, cp.z).h;
  G.veg.update(cp, agl);
  G.cities.update(G.night, cp, dt);
  G.airports.update(G.t, cp, G.night, 1 - smoothstep(800, 5000, vis), { dir: wx.windDir, spd: wx.windSpd });
  G.wx = wx;
  G.shadowFocus = focus;
}

// ------------------------------------------------------------------ main loop
let last = performance.now();
function frame(dt) {
  G.t += dt;
  input.update(dt);
  const P = G.player;
  handleKeys(P);
  const spottingOnly = !!G.spotting?.active;
  if (G.started && !G.paused) {
    const advancedHours = G.hours + dt * G.timeScale / 3600;
    const daysAdvanced = Math.floor(advancedHours / 24);
    if (daysAdvanced > 0) {
      G.dayOfYear = ((G.dayOfYear - 1 + daysAdvanced) % 365) + 1;
      const seasonControl = $('mSeason');
      if (seasonControl) seasonControl.value = G.dayOfYear < 80 || G.dayOfYear >= 355 ? 'winter'
        : G.dayOfYear < 172 ? 'spring' : G.dayOfYear < 265 ? 'summer' : 'autumn';
    }
    G.hours = ((advancedHours % 24) + 24) % 24;
    const n = Math.max(1, Math.round(G.simRate * Math.ceil(dt / (1 / 60))));
    const sdt = (dt * G.simRate) / n;
    if (!spottingOnly && P) for (let i = 0; i < n; i++) simPlayer(sdt);
    // AI, ground operations and ATC do not need to run at display refresh rate.
    // Accumulate elapsed simulation time and update at a stable 30 Hz cadence.
    trafficAcc += dt * G.simRate;
    if (trafficAcc >= TRAFFIC_TICK) {
      const step = Math.min(trafficAcc, 0.16);
      trafficAcc = 0;
      G.traffic?.update(step);
    }
    if (!spottingOnly) {
      groundAcc += dt * G.simRate;
      if (groundAcc >= TRAFFIC_TICK) {
        const step = Math.min(groundAcc, 0.16);
        groundAcc = 0;
        G.ground?.update(step); G.atc?.update(step);
      }
    }
  } else if (!G.started) {
    G.hours = +$('mTime').value || G.hours;
  }
  if (P && !spottingOnly) {
    syncVisual(P.vis, P.fm, P.sys, {
      night: G.night || 0,
      humidity: G.wx ? 0.4 + G.wx.cover * 0.5 + G.wx.precip * 0.3 : 0.5,
      turbulenceY: G.worldIf?.turb?.y || 0,
      cloudDensity: G.weather?.cloudDensityAt ? G.weather.cloudDensityAt(P.fm.pos) : 0,
      dt,
    });
    P.vis.update(dt, camera.position, G.t);
  }
  updateCamera(dt);
  // World streaming, weather particles and scenery LOD are CPU-heavy; 30 Hz is
  // visually smooth while freeing time for flight physics and rendering.
  worldAcc += dt;
  if (worldAcc >= WORLD_TICK) {
    const step = Math.min(worldAcc, 0.12);
    worldAcc = 0;
    updateWorld(step);
  }
  if (P && !spottingOnly) {
    const flapLabel = P.fm.detents[P.fm.ctl.flapIdx].name;
    const wx = G.weather.sample(P.fm.pos.x, P.fm.pos.z);
    cockpitAcc += dt;
    if (cockpitAcc >= COCKPIT_TICK) {
      const cockpitDt = Math.min(cockpitAcc, 0.15);
      cockpitAcc = 0;
      P.cockpit.update(cockpitDt, {
        fm: P.fm, ap: P.ap, sys: P.sys, t: P.t, fam: P.cockpit.fam, wind: { dir: wx.windDir, spd: wx.windSpd / KT }, time: G.hours, hours: G.hours,
        airports: AIRPORTS, fixes: FIXES, traffic: G.traffic ? G.traffic.tcas(P) : [], weather: G.weather, cdu: P.cdu, flapLabel, doors: P.vis.state.doors, baro: 1013,
      });
      P.tablet?.update(cockpitDt);
    }
    const focus = G.camFocus && !G.camFocus.dead && G.traffic?.flights.includes(G.camFocus) ? G.camFocus : null;
    const e0 = P.fm.eng[0];
    const soundWx = focus ? G.weather.sample(focus.x, focus.z) : wx;
    audio.update({
      n1: focus ? focus.n1 : (e0 ? e0.n1 : 0),
      n2: focus ? focus.n1 * 0.94 : (e0 ? e0.n2 : 0),
      prop: focus ? focus.t.engines.type === 'turboprop' : P.t.engines.type === 'turboprop',
      ias: focus ? focus.v / KT : (P.fm.out.ias || 0) / KT,
      onGround: focus ? focus.onGround : P.fm.onGround,
      gs: focus ? focus.v : (P.fm.out.gs || 0),
      inside: !focus && (G.view === 'cockpit' || G.view === 'wing'),
      rain: soundWx?.precip || 0,
      dist: focus ? camera.position.distanceTo(focus.vis.root.position) : camera.position.distanceTo(P.fm.pos),
      apu: focus ? 0 : P.sys.apuN / 100,
    });
    if (P.ap.apDiscAlert && !P._cav) { audio.cavalry(); P._cav = true; } if (!P.ap.apDiscAlert) P._cav = false;
  }
  updateHud(dt);
  if (!G.manualTime) dynRes.sample(dt);
  G.frameNo = (G.frameNo || 0) + 1;
  if (!renderer.shadowMap.autoUpdate && G.frameNo % G.quality.shadowEvery === 0) renderer.shadowMap.needsUpdate = true;
  if (!G.noRender) renderer.render(scene, camera);
}
function loop() {
  if (G.contextLost) { requestAnimationFrame(loop); return; }
  const now = performance.now();
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (!G.manualTime) { try { frame(dt); } catch (e) { console.error(e); G.lastError = e.stack; } }
  requestAnimationFrame(loop);
}

// deterministic stepping hooks for automated testing
window.advanceTime = (ms) => {
  G.manualTime = true;
  const steps = Math.max(1, Math.round(ms / (1000 / 60)));
  for (let i = 0; i < steps; i++) frame(1 / 60);
  if (!G.noRender) renderer.render(scene, camera);
  return G.t;
};
window.render_game_to_text = () => {
  const P = G.player;
  const base = { mode: G.started ? (G.paused ? 'paused' : 'flying') : 'menu', view: G.view, time: G.hours.toFixed(2), coords: 'x east, z south, y up (metres); heading 0 = north (-z)' };
  if (!P) return JSON.stringify(base);
  const fm = P.fm, o = fm.out, f = P.ap.fma();
  return JSON.stringify({
    ...base, callsign: P.callsign, type: P.typeId, crashed: P.crashed || null,
    pos: { x: +fm.pos.x.toFixed(1), y: +fm.pos.y.toFixed(1), z: +fm.pos.z.toFixed(1) }, hdg: +fm.heading.toFixed(1), pitch: +fm.pitch.toFixed(1), bank: +fm.bank.toFixed(1),
    ias: +((o.ias || 0) / KT).toFixed(1), gs: +((o.gs || 0) / KT).toFixed(1), altFt: Math.round(fm.pos.y / FT), aglFt: Math.round((o.agl || 0) / FT), vsFpm: Math.round((o.vs || 0) / FT * 60),
    onGround: fm.onGround, gear: fm.ctl.gearDown, flaps: fm.detents[fm.ctl.flapIdx].name, park: fm.ctl.park, lever: +P.lever.value.toFixed(2),
    n1: fm.eng.map((e) => +e.n1.toFixed(1)), ap: P.ap.mcp.ap, at: P.ap.mcp.at, fma: f,
    atc: G.atc ? G.atc.textState() : null, ground: G.ground ? G.ground.textState(P) : null,
    traffic: G.traffic ? G.traffic.textState() : null, weather: G.wx ? { type: G.wx.type, wind: Math.round(G.wx.windDir) + '/' + Math.round(G.wx.windSpd / KT) } : null,
    lastMsgs: G.msgs.slice(-4).map((m) => `${m.who}: ${m.text}`.replace(/<[^>]+>/g, '')),
    error: G.lastError || null,
  });
};
boot().then((ready) => { last = performance.now(); if (ready) loop(); });
