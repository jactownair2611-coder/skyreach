// Optional city-to-airport ground travel mode. Diagnostic rebuild marker 2026-12-27.
// Reuses the streamed city road graph,
// current city traffic, terrain sampling and generated home spawn points.
import * as THREE from 'three';
import { CITIES, AIRPORTS, surfaceAt } from './geography.js';
import { clamp, headingToRotY, headingVec, vecHeading, wrap360 } from '../core/math.js';

const _v3 = new THREE.Vector3();
const DRIVE_KEYS = new Set(['KeyW','KeyA','KeyS','KeyD','KeyE','KeyC','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space']);

function nearestRoad(paths, x, z, cityId) {
  let best = null;
  let bestD = Infinity;
  for (const path of paths || []) {
    if (path.cityId !== cityId || !path.cum || path.cum.length < 2 || !Number.isFinite(path.len)) continue;
    if (Math.hypot(path.cx - x, path.cz - z) > path.rad + 60) continue;
    const pts = path.pts, cum = path.cum;
    for (let i = 0; i < cum.length - 1; i++) {
      const ax = pts[i * 3], az = pts[i * 3 + 2];
      const bx = pts[i * 3 + 3], bz = pts[i * 3 + 5];
      const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
      const t = l2 > 0.01 ? clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1) : 0;
      const px = ax + dx * t, pz = az + dz * t;
      const d = Math.hypot(x - px, z - pz);
      if (d < bestD) {
        const length = Math.sqrt(l2) || 1;
        bestD = d;
        best = {
          path, x: px, z: pz,
          y: pts[i * 3 + 1] + (pts[i * 3 + 4] - pts[i * 3 + 1]) * t,
          hdg: vecHeading(dx, dz),
          grade: (pts[i * 3 + 4] - pts[i * 3 + 1]) / length,
          distance: d,
        };
      }
    }
  }
  return best;
}

function vehicleRideHeight(x, z, road, ground = surfaceAt(x, z)) {
  const terrainY = Number.isFinite(ground?.h) ? ground.h : 0;
  if (ground?.water) return terrainY + 0.08;
  // Road ribbons are lifted slightly above the terrain. Use their actual
  // surface only while the car footprint is on the paved road; curbside
  // home spawns sit on the terrain/drive apron instead.
  if (road && Number.isFinite(road.y)
    && road.distance <= (Number(road.path?.w) || 12) * 0.5 + 0.85) {
    return Math.max(terrainY, road.y) + 0.06;
  }
  return terrainY + 0.08;
}

function insideBox(x, z, box, margin = 0) {
  const dx = x - box.x, dz = z - box.z;
  const a = box.rot || 0, ca = Math.cos(a), sa = Math.sin(a);
  const lx = dx * ca + dz * sa;
  const lz = -dx * sa + dz * ca;
  return Math.abs(lx) < box.w / 2 + margin && Math.abs(lz) < box.d / 2 + margin;
}

export class CityPedestrians {
  constructor(paths, cityId, count = 18) {
    this.group = new THREE.Group();
    this.group.name = 'city-pedestrians-' + cityId;
    this.group.userData.earthGeographicGeometry = true;
    this.walkers = [];
    this.clock = 0;
    const valid = (paths || []).filter((p) => p?.pts?.length >= 12);
    for (const path of valid) {
      const n = path.pts.length / 3;
      if (!path.cum || path.cum.length !== n) {
        path.cum = new Float32Array(n);
        let length = 0;
        for (let i = 1; i < n; i++) {
          length += Math.hypot(
            path.pts[i * 3] - path.pts[i * 3 - 3],
            path.pts[i * 3 + 2] - path.pts[i * 3 - 1]
          );
          path.cum[i] = length;
        }
        path.len = length;
      }
    }
    const walkable = valid.filter((p) => p.len > 20);
    if (!walkable.length) return;
    const rand = (seed) => {
      let x = (seed + 1) >>> 0;
      return () => {
        x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
        return x / 4294967296;
      };
    };
    const R = rand(9173 + cityId * 101);
    const skin = [0xb77752, 0x9b684d, 0xe0b58e, 0x704c3e, 0xc58e70].map((color) =>
      new THREE.MeshStandardMaterial({ color, roughness: 0.92 })
    );
    const clothing = [0x334c70,0x69734c,0x8b3b35,0x51465e,0x9b875e,0x41484d,0xc4c7c3].map((color) =>
      new THREE.MeshStandardMaterial({ color, roughness: 0.94 })
    );
    const headGeo = new THREE.SphereGeometry(0.13, 8, 6);
    const bodyGeo = new THREE.CapsuleGeometry(0.16, 0.48, 3, 6);
    const limbGeo = new THREE.CapsuleGeometry(0.055, 0.34, 2, 5);
    for (let i = 0; i < Math.min(count, valid.length * 2); i++) {
      const path = walkable[Math.floor(R() * walkable.length)];
      const walker = new THREE.Group();
      walker.name = 'sidewalk-pedestrian';
      const body = new THREE.Mesh(bodyGeo, clothing[Math.floor(R() * clothing.length)]);
      body.position.y = 0.82; walker.add(body);
      const head = new THREE.Mesh(headGeo, skin[Math.floor(R() * skin.length)]);
      head.position.set(0, 1.23, 0); walker.add(head);
      const arms = [], legs = [];
      for (const side of [-1, 1]) {
        const arm = new THREE.Mesh(limbGeo, body.material);
        arm.position.set(side * 0.22, 0.87, 0); walker.add(arm); arms.push(arm);
        const leg = new THREE.Mesh(limbGeo, clothing[Math.floor(R() * clothing.length)]);
        leg.position.set(side * 0.105, 0.36, 0); walker.add(leg); legs.push(leg);
      }
      const n = path.cum.length;
      const distance = R() * Math.max(1, path.len - 8);
      this.walkers.push({
        group: walker, path, s: distance, dir: R() < 0.5 ? 1 : -1,
        speed: 0.8 + R() * 0.65, phase: R() * Math.PI * 2, arms, legs,
      });
      walker.traverse((object) => {
        if (object.isMesh) { object.castShadow = false; object.receiveShadow = false; }
      });
      this.group.add(walker);
    }
  }
  update(dt, near = true) {
    if (!near) { this.group.visible = false; return; }
    this.group.visible = true;
    this.clock += dt;
    for (const walker of this.walkers) {
      const p = walker.path;
      walker.s += walker.dir * walker.speed * dt;
      if (walker.s > p.len - 1) { walker.s = p.len - 1; walker.dir = -1; }
      if (walker.s < 1) { walker.s = 1; walker.dir = 1; }
      let i = 0;
      while (i < p.cum.length - 2 && p.cum[i + 1] < walker.s) i++;
      const span = Math.max(0.01, p.cum[i + 1] - p.cum[i]);
      const t = clamp((walker.s - p.cum[i]) / span, 0, 1);
      const pts = p.pts;
      const x = pts[i * 3] + (pts[i * 3 + 3] - pts[i * 3]) * t;
      const y = pts[i * 3 + 1] + (pts[i * 3 + 4] - pts[i * 3 + 1]) * t;
      const z = pts[i * 3 + 2] + (pts[i * 3 + 5] - pts[i * 3 + 2]) * t;
      const dx = (pts[i * 3 + 3] - pts[i * 3]) * walker.dir;
      const dz = (pts[i * 3 + 5] - pts[i * 3 + 2]) * walker.dir;
      walker.group.position.set(x, y + 0.05, z);
      walker.group.rotation.y = headingToRotY(vecHeading(dx, dz));
      walker.phase += dt * (2.8 + walker.speed);
      const swing = Math.sin(walker.phase) * 0.38;
      walker.legs[0].rotation.z = swing;
      walker.legs[1].rotation.z = -swing;
      walker.arms[0].rotation.z = -swing * 0.72;
      walker.arms[1].rotation.z = swing * 0.72;
    }
  }
}

export class CityDrive {
  constructor(cities) {
    this.cities = cities;
    this.scene = cities.scene;
    this.group = new THREE.Group();
    this.group.name = 'city-drive-player';
    cities.group.add(this.group);
    this.active = false;
    this.keys = new Set();
    this.speed = 0;
    this.heading = 0;
    this.x = 0; this.y = 0; this.z = 0;
    this.cityId = null;
    this.destination = null;
    this.arrivalReady = false;
    this.camera = null; // Aircraft camera, retained only for cockpit handoff.
    this.driveCamera = new THREE.PerspectiveCamera(65,
      typeof window !== 'undefined' ? window.innerWidth / Math.max(1, window.innerHeight) : 1,
      0.1, 30000);
    this.driveCamera.name = 'skyreach-independent-city-driving-camera';
    this.driveCamera.up.set(0, 1, 0);
    this.driveCamera.userData.cityDriveCamera = true;
    this.scene.add(this.driveCamera);
    this.car = null;
    this.lastCam = null;
    this.clock = 0;
    this._uiTimer = 0;
    this._onKeyDown = (event) => {
      if (!this.active || !DRIVE_KEYS.has(event.code)) return;
      if (!event.target || !/INPUT|TEXTAREA|SELECT/.test(event.target.tagName || '')) event.preventDefault();
      if (event.code === 'KeyE') {
        this.requestAircraftTransfer();
        return;
      }
      this.keys.add(event.code);
    };
    this._onKeyUp = (event) => this.keys.delete(event.code);
    this._onBlur = () => this.keys.clear();
    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', this._onKeyDown, { passive: false });
      window.addEventListener('keyup', this._onKeyUp);
      window.addEventListener('blur', this._onBlur);
      window.__skyreachCityDrive = this;
    }
    this.buildCar();
    this.createUI();
  }
  buildCar() {
    const template = this.cities.cars?.meshes?.get('sedan');
    if (!template) return;
    this.car = new THREE.Mesh(template.geometry, template.material);
    this.car.name = 'player-city-sedan';
    this.car.rotation.order = 'YXZ';
    this.car.userData.earthGeographicGeometry = true;
    this.car.visible = false;
    this.car.castShadow = true;
    this.group.add(this.car);
  }
  createUI() {
    if (typeof document === 'undefined') return;
    // Reuse an existing panel but always bind it to this live CityDrive instance.
    // The city manager can be rebuilt during a session; an old listener must not
    // keep calling a disposed controller while the renderer follows the new one.
    let panel = document.getElementById('skyreach-city-drive-ui');
    if (!panel) {
      panel = document.createElement('div');
      panel.id = 'skyreach-city-drive-ui';
      panel.style.cssText = 'position:fixed;left:18px;bottom:18px;z-index:10020;display:flex;flex-direction:column;gap:8px;max-width:300px;padding:12px 14px;border:1px solid #8a9aaa66;border-radius:12px;background:#101b27eF;color:#edf3f7;font:13px/1.4 system-ui,sans-serif;box-shadow:0 8px 30px #0008;pointer-events:auto;';
      panel.innerHTML = '<div style="font-weight:700;letter-spacing:.04em">CITY GROUND TRAVEL</div><div data-drive-status>Nearby home spawn will appear when a city finishes loading.</div><div style="opacity:.78">W / S accelerate and brake · A / D steer · Space handbrake · E request arrival</div><div style="display:flex;gap:7px;flex-wrap:wrap"><button data-drive-start style="padding:7px 10px;border-radius:7px;border:0;background:#4c789d;color:white;font-weight:700;cursor:pointer">Start at home</button><button data-drive-exit style="padding:7px 10px;border-radius:7px;border:1px solid #66798c;background:#263747;color:white;cursor:pointer">Exit car</button><button data-drive-arrive style="padding:7px 10px;border-radius:7px;border:0;background:#3b896d;color:white;font-weight:700;cursor:pointer;display:none">Request cockpit transfer</button></div>';
      document.body.appendChild(panel);
    }
    this.panel = panel;
    this.status = panel.querySelector('[data-drive-status]');
    const start = panel.querySelector('[data-drive-start]');
    const exit = panel.querySelector('[data-drive-exit]');
    const arrive = panel.querySelector('[data-drive-arrive]');
    if (start) start.onclick = () => this.start();
    if (exit) exit.onclick = () => this.stop();
    if (arrive) arrive.onclick = () => this.requestAircraftTransfer();
    panel.dataset.controller = 'active';
    this.updateUI('Load a city near an airport, then start from one of its homes.');
  }
  updateUI(message) {
    if (!this.status) return;
    this.status.textContent = message;
  }
  findCamera() {
    if (this.camera) return this.camera;
    const active = typeof window !== 'undefined' ? window.__skyreachCamera : null;
    if (active?.isCamera) this.camera = active;
    else {
      const candidate = this.scene?.getObjectByProperty?.('isCamera', true);
      if (candidate?.isCamera) this.camera = candidate;
    }
    if (this.camera && typeof window !== 'undefined') window.__skyreachCamera = this.camera;
    return this.camera;
  }
  activateDrivingCamera() {
    if (!this.driveCamera) return;
    if (typeof window !== 'undefined') {
      window.__skyreachCityDrivingCamera = this.driveCamera;
      window.__skyreachCityCameraActive = true;
    }
    this.updateDrivingCamera(0, true);
  }
  deactivateDrivingCamera() {
    if (typeof window !== 'undefined') {
      if (window.__skyreachCityDrivingCamera === this.driveCamera) {
        window.__skyreachCityDrivingCamera = null;
      }
      window.__skyreachCityCameraActive = false;
    }
  }
  updateDrivingCamera(dt = 0, snap = false) {
    const camera = this.driveCamera;
    if (!camera || !this.car) return;
    const aspect = typeof window !== 'undefined'
      ? window.innerWidth / Math.max(1, window.innerHeight) : camera.aspect;
    if (Number.isFinite(aspect) && aspect > 0 && Math.abs(camera.aspect - aspect) > 0.001) {
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
    }
    const forward = headingVec(this.heading);
    const target = new THREE.Vector3(this.x + forward.x * 3.2, this.y + 1.45, this.z + forward.z * 3.2);
    const desired = new THREE.Vector3(
      this.x - forward.x * 13.5,
      this.y + 6.2,
      this.z - forward.z * 13.5
    );
    if (snap || !this._driveCameraReady) {
      camera.position.copy(desired);
      this._driveCameraReady = true;
    } else {
      camera.position.lerp(desired, 1 - Math.exp(-Math.max(0, dt) * 7.5));
    }
    camera.up.set(0, 1, 0);
    camera.lookAt(target);
    camera.updateMatrixWorld(true);
  }
  getDriveReference() {
    const runtime = typeof window !== 'undefined' ? window : null;
    const fmPosition = runtime?.__skyreachFlightModel?.pos;
    if (Number.isFinite(fmPosition?.x) && Number.isFinite(fmPosition?.z)) {
      return { x: fmPosition.x, z: fmPosition.z };
    }
    const visualPosition = runtime?.__skyreachAircraftVisual?.root?.position;
    if (Number.isFinite(visualPosition?.x) && Number.isFinite(visualPosition?.z)) {
      return { x: visualPosition.x, z: visualPosition.z };
    }
    const cam = this.lastCam;
    const x = Number.isFinite(cam?.x) ? cam.x : Number(cam?.position?.x);
    const z = Number.isFinite(cam?.z) ? cam.z : Number(cam?.position?.z);
    return Number.isFinite(x) && Number.isFinite(z) ? { x, z } : null;
  }
  nearestCityIndex() {
    const reference = this.getDriveReference();
    if (!reference) return null;
    let bestIndex = null, bestDistance = Infinity;
    for (let i = 0; i < CITIES.length; i++) {
      const city = CITIES[i];
      const distance = Math.hypot(city.x - reference.x, city.z - reference.z);
      if (distance < bestDistance) { bestDistance = distance; bestIndex = i; }
    }
    return bestIndex;
  }
  chooseSpawn() {
    const reference = this.getDriveReference();
    const all = [...(this.cities.homeSpawns?.values?.() || [])].flat();
    if (!all.length) return null;
    all.sort((a, b) => {
      const da = reference ? Math.hypot(a.x - reference.x, a.z - reference.z) : 0;
      const db = reference ? Math.hypot(b.x - reference.x, b.z - reference.z) : 0;
      return da - db;
    });
    if (!reference) return all[0];
    return all.find((spawn) => Math.hypot(spawn.x - reference.x, spawn.z - reference.z) <= 42000) || null;
  }
  findNearbyRoadSpawn() {
    const reference = this.getDriveReference();
    if (!reference) return null;
    const localPaths = this.cities.cars?.paths?.filter((path) =>
      Number.isInteger(path?.cityId) && Number(path.w) <= 16.1
      && !path.hw && path.pts?.length >= 6 && path.cum?.length >= 2
    ) || [];
    let best = null;
    for (const path of localPaths) {
      const road = nearestRoad([path], reference.x, reference.z, path.cityId);
      if (!road || road.distance > 30000) continue;
      if (!best || road.distance < best.road.distance) best = { cityId: path.cityId, road };
    }
    if (!best) return null;
    const { cityId, road } = best;
    const forward = headingVec(road.hdg);
    const nx = -forward.z, nz = forward.x;
    const side = (reference.x - road.x) * nx + (reference.z - road.z) * nz >= 0 ? 1 : -1;
    const laneOffset = Math.min(2.6, Math.max(1.0, (Number(road.path.w) || 9) * 0.18));
    let sx = road.x + nx * side * laneOffset;
    let sz = road.z + nz * side * laneOffset;
    if (surfaceAt(sx, sz)?.water) {
      sx = road.x - nx * side * laneOffset;
      sz = road.z - nz * side * laneOffset;
      if (surfaceAt(sx, sz)?.water) { sx = road.x; sz = road.z; }
    }
    return { cityId, cityName: 'nearby street', x: sx, z: sz, hdg: road.hdg,
      airportId: road.path.airportId || null };
  }
  start(spawnOverride = null) {
    if (!this.car) this.buildCar();
    if (!this.car) {
      this.updateUI('Car model unavailable: the city traffic sedan mesh has not been built.');
      return false;
    }
    const spawn = spawnOverride || this.chooseSpawn() || this.findNearbyRoadSpawn();
    if (!spawn) {
      this.pendingStart = true;
      this.pendingStartDeadline = (typeof performance !== 'undefined' ? performance.now() : Date.now()) + 45000;
      const cityIndex = this.nearestCityIndex();
      if (cityIndex != null && this.pendingCityBuild !== cityIndex
        && !this.cities.builtCities?.has(cityIndex) && !this.cities.buildingCities?.has(cityIndex)) {
        this.pendingCityBuild = cityIndex;
        this.updateUI('Preparing nearby streets… building the closest city road network.');
        Promise.resolve(this.cities.build([cityIndex])).catch((error) => {
          console.error('[Skyreach] Could not build nearby driving streets:', error);
          this.updateUI('Could not prepare nearby roads: ' + (error?.message || 'city build failed') + '.');
        }).finally(() => { this.pendingCityBuild = null; });
      } else {
        this.updateUI('Waiting for nearby city roads… (' + (this.cities.cars?.paths?.length || 0) + ' road paths loaded).');
      }
      return false;
    }
    this.pendingStart = false;
    this.cityId = spawn.cityId;
    this.destination = AIRPORTS.find((airport) => airport.id === spawn.airportId) || null;
    this.x = spawn.x; this.z = spawn.z; this.heading = spawn.hdg;
    this.speed = 0;
    const playerVisual = typeof window !== 'undefined' ? window.__skyreachAircraftVisual : null;
    this.savedAircraftVisible = playerVisual?.root ? playerVisual.root.visible : null;
    if (playerVisual?.root) playerVisual.root.visible = false;
    const road = nearestRoad(this.cities.cars.paths, this.x, this.z, this.cityId);
    const ground = surfaceAt(this.x, this.z);
    this.y = vehicleRideHeight(this.x, this.z, road, ground);
    this.car.position.set(this.x, this.y, this.z);
    this.car.rotation.set(0, headingToRotY(this.heading), 0);
    this.car.visible = true;
    this.car.updateMatrixWorld(true);
    this.group.visible = true;
    this.active = true;
    this.inCockpit = false;
    this.activateDrivingCamera();
    if (typeof window !== 'undefined') {
      window.__skyreachCityDriving = true;
      window.__skyreachCityDriveSpawn = { x: this.x, y: this.y, z: this.z, cityId: this.cityId };
      window.__skyreachCityDriveStartCount = (window.__skyreachCityDriveStartCount || 0) + 1;
    }
    this.arrivalReady = false;
    this.keys.clear();
    this.updateUI('Driving from ' + (spawn.cityName || 'nearby street')
      + ' · Car spawned on the road. W/S accelerate · A/D steer.');
    const arrive = this.panel?.querySelector('[data-drive-arrive]');
    if (arrive) arrive.style.display = 'none';
    return true;
  }
  stop() {
    this.active = false; this.speed = 0; this.keys.clear();
    this.deactivateDrivingCamera();
    if (typeof window !== 'undefined') {
      window.__skyreachCityDriving = false;
    }
    if (this.car) this.car.visible = false;
    if (!this.inCockpit && typeof window !== 'undefined') {
      const visual = window.__skyreachAircraftVisual;
      if (visual?.root && this.savedAircraftVisible !== null) {
        visual.root.visible = this.savedAircraftVisible;
      }
      this.savedAircraftVisible = null;
    }
    this.updateUI('Parked. Flight simulation controls are available again.');
    const arrive = this.panel?.querySelector('[data-drive-arrive]');
    if (arrive) arrive.style.display = 'none';
  }
  collisions(nx, nz) {
    const grid = this.cities.cityObstacleGrid?.get(this.cityId);
    const boxes = grid?.get(Math.floor(nx / 160) + ':' + Math.floor(nz / 160)) || [];
    for (const box of boxes) if (insideBox(nx, nz, box, 1.55)) return true;
    for (const other of this.cities.cars?.cars || []) {
      const p = other.world;
      if (p && Math.hypot(nx - p.x, nz - p.z) < 3.5 + (other.type?.length || 4.5) * 0.22) return true;
    }
    const walkers = this.cities.pedestrianSystems?.get(this.cityId)?.walkers || [];
    for (const walker of walkers) {
      const p = walker.group.position;
      if (Math.hypot(nx - p.x, nz - p.z) < 2.2) return true;
    }
    return false;
  }
  airportAccessEnd() {
    if (!this.destination) return null;
    let best = null, bestD = Infinity;
    for (const path of this.cities.cars.paths) {
      if (path.airportId !== this.destination.id || !path.pts?.length) continue;
      const i = path.pts.length - 3;
      const x = path.pts[i], z = path.pts[i + 2];
      const d = Math.hypot(this.x - x, this.z - z);
      if (d < bestD) { bestD = d; best = { x, z, d }; }
    }
    return best;
  }
  requestAircraftTransfer() {
    if (!this.active || !this.arrivalReady || !this.destination) return false;
    const runtime = typeof window !== 'undefined' ? window : null;
    const fm = runtime?.__skyreachFlightModel;
    const visual = runtime?.__skyreachAircraftVisual;
    const cockpit = runtime?.__skyreachCockpit;
    const camera = this.findCamera();
    if (!fm?.placeOnGround || !visual?.root || !cockpit?.eye || !camera) {
      this.updateUI('The player aircraft or cockpit camera is not ready yet. Flight mode has not been changed.');
      return false;
    }

    const aircraftLength = Number(fm.t?.L) || 0;
    const aircraftSpan = Number(fm.t?.span) || 0;
    const airportGates = (this.destination.gates || []).filter((gate) =>
      !gate.cargo && !gate.remote && gate.nose
    );
    const compatible = airportGates.filter((gate) =>
      (!gate.maxSpan || gate.maxSpan >= aircraftSpan + 1.5)
      && (!gate.maxAircraftSpan || gate.maxAircraftSpan >= aircraftSpan)
      && (!gate.maxAircraftLength || gate.maxAircraftLength >= aircraftLength)
    );
    const available = compatible.filter((gate) => !gate.occupied);
    const candidates = available.length ? available : compatible;
    const gate = candidates.find((item) => item.jetbridge) || candidates[0];
    if (!gate) {
      this.updateUI('No compatible passenger stand is available for this aircraft at ' + this.destination.name + '.');
      return false;
    }

    const standGround = surfaceAt(gate.nose.x, gate.nose.z);
    if (standGround.water) {
      this.updateUI('The selected stand is not on a valid ground surface. Try another airport gate.');
      return false;
    }
    fm.placeOnGround(gate.nose.x, standGround.h, gate.nose.z, gate.hdg);
    fm.ctl.park = true;
    fm.ctl.gearDown = true;
    fm.ctl.brakeL = 1;
    fm.ctl.brakeR = 1;
    fm.ctl.thr.fill(0);
    fm.ctl.rev.fill(false);
    fm.ctl.speedbrake = 0;
    fm.env.onGround = true;

    // The actual renderer camera is re-parented to the player's aircraft root.
    // It then follows the aircraft quaternion and the selected captain eye point.
    visual.root.visible = true;
    this.savedAircraftVisible = null;
    visual.root.position.copy(fm.pos);
    visual.root.quaternion.copy(fm.q);
    visual.root.updateMatrixWorld(true);
    cockpit.group.visible = true;
    visual.root.add(camera);
    camera.userData.cityDriveCamera = false;
    camera.position.copy(cockpit.eye(0));
    camera.rotation.order = 'YXZ';
    camera.rotation.set(0, -Math.PI / 2, 0);
    camera.up.set(0, 1, 0);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
    runtime.__skyreachCamera = camera;
    runtime.__skyreachCockpitViewActive = true;
    this.savedCameraState = null;
    this.savedAircraftVisible = null;

    const detail = {
      airportId: this.destination.id,
      airportName: this.destination.name,
      gateId: gate.id,
      concourse: gate.concourseName || null,
      vehiclePosition: { x: this.x, y: this.y, z: this.z },
      aircraftPosition: { x: fm.pos.x, y: fm.pos.y, z: fm.pos.z },
      source: 'city-drive',
    };
    runtime.__skyreachAirportArrival = detail;
    runtime.dispatchEvent(new CustomEvent('skyreach:airport-arrival', { detail }));
    if (typeof runtime.__skyreachAirportHandoff === 'function') {
      runtime.__skyreachAirportHandoff(detail);
    }

    this.active = false;
    this.inCockpit = true;
    this.speed = 0;
    this.keys.clear();
    this.car.visible = false;
    runtime.__skyreachCityDriving = false;
    this.deactivateDrivingCamera();
    const arrive = this.panel?.querySelector('[data-drive-arrive]');
    const start = this.panel?.querySelector('[data-drive-start]');
    const exit = this.panel?.querySelector('[data-drive-exit]');
    if (arrive) arrive.style.display = 'none';
    if (start) start.style.display = 'none';
    if (exit) exit.style.display = 'none';
    this.updateUI('Arrived at ' + this.destination.name + ' · Gate ' + gate.id
      + (gate.concourseName ? ' · Concourse ' + gate.concourseName : '')
      + ' · Cockpit view active.');
    return true;
  }
  update(dt, night, cam) {
    if (cam) this.lastCam = cam;
    if (this.pendingStart) {
      if (!this.car) this.buildCar();
      const spawn = this.chooseSpawn() || this.findNearbyRoadSpawn();
      if (spawn && this.car) {
        this.pendingStart = false;
        this.start(spawn);
        return;
      }
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (now >= (this.pendingStartDeadline || 0)) {
        this.pendingStart = false;
        this.updateUI('No nearby road spawn became available. Loaded road paths: '
          + (this.cities.cars?.paths?.length || 0) + '.');
      }
      return;
    }
    if (!this.active || !this.car) return;
    dt = clamp(dt || 0, 0, 0.08);
    this.clock += dt;
    const throttle = this.keys.has('KeyW') || this.keys.has('ArrowUp');
    const brake = this.keys.has('KeyS') || this.keys.has('ArrowDown');
    const steer = (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0)
      - (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);
    const handbrake = this.keys.has('Space');
    const currentRoad = nearestRoad(this.cities.cars.paths, this.x, this.z, this.cityId);
    const forward = headingVec(this.heading);
    const pathForward = currentRoad ? headingVec(currentRoad.hdg) : forward;
    const headingAlongRoad = Math.sign(
      forward.x * pathForward.x + forward.z * pathForward.z
    ) || 1;
    const gradeAlongDrive = clamp(
      (currentRoad?.grade || 0) * headingAlongRoad * Math.sign(this.speed || 1),
      -0.42, 0.42
    );
    const gravityAlongRoad = -9.81 * gradeAlongDrive;
    if (throttle) this.speed += (5.2 + gravityAlongRoad) * dt;
    else if (brake) {
      this.speed += gravityAlongRoad * dt;
      this.speed -= (this.speed > 0.5 ? 11.5 : 3.4) * dt;
    } else {
      this.speed += gravityAlongRoad * dt;
      this.speed *= Math.exp(-0.42 * dt);
    }
    this.speed = clamp(this.speed, -4.5, 31);
    if (handbrake) this.speed *= Math.exp(-3.2 * dt);
    const steerFactor = clamp(Math.abs(this.speed) / 5, 0, 1);
    const yawRate = steer * (0.16 + 0.66 * steerFactor) * Math.sign(this.speed || 1);
    this.heading = wrap360(this.heading + yawRate * dt * 57.2958);
    const f = headingVec(this.heading);
    const nx = this.x + f.x * this.speed * dt;
    const nz = this.z + f.z * this.speed * dt;
    const road = nearestRoad(this.cities.cars.paths, nx, nz, this.cityId);
    const roadLimit = road ? road.path.w / 2 + 7 : 0;
    const offRoad = !road || road.distance > roadLimit;
    const ground = surfaceAt(nx, nz);
    const slope = road?.grade ?? 0;
    // Allow realistic mountain-road gradients while rejecting cliff faces or
    // broken terrain samples that are too steep to be a drivable road.
    if (ground.water || Math.abs(slope) > 0.44 || offRoad || this.collisions(nx, nz)) {
      this.speed = 0;
    } else {
      this.x = nx; this.z = nz;
      this.y = vehicleRideHeight(nx, nz, road, ground);
    }
    if (road && road.distance < roadLimit + 3) {
      const roadForward = headingVec(road.hdg);
      const travelForward = headingVec(this.heading);
      const direction = Math.sign(roadForward.x * travelForward.x + roadForward.z * travelForward.z) || 1;
      const roadPitch = Math.atan(clamp(road.grade * direction, -0.42, 0.42));
      this.car.rotation.set(0, headingToRotY(this.heading), roadPitch);
      this.car.position.set(this.x, this.y, this.z);
    } else {
      this.car.rotation.set(0, headingToRotY(this.heading), 0);
      this.car.position.set(this.x, this.y, this.z);
    }
    this.car.updateMatrixWorld(true);
    this.updateDrivingCamera(dt);
    const endpoint = this.airportAccessEnd();
    this.arrivalReady = !!endpoint && endpoint.d < 110;
    const arrive = this.panel?.querySelector('[data-drive-arrive]');
    if (arrive) arrive.style.display = this.arrivalReady ? 'inline-block' : 'none';
    this._uiTimer -= dt;
    if (this._uiTimer <= 0) {
      this._uiTimer = 0.35;
      const mph = Math.round(Math.abs(this.speed) * 2.23694);
      const destination = this.destination ? this.destination.name : 'nearby road network';
      this.updateUI(mph + ' mph · ' + destination + (this.arrivalReady ? ' · Airport forecourt reached.' : ''));
    }
  }
  dispose() {
    this.stop();
    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', this._onKeyDown);
      window.removeEventListener('keyup', this._onKeyUp);
      window.removeEventListener('blur', this._onBlur);
      if (window.__skyreachCityDrive === this) delete window.__skyreachCityDrive;
      delete window.__skyreachAirportArrival;
    }
    this.panel?.remove();
    this.group.removeFromParent();
    this.driveCamera?.removeFromParent();
    this.driveCamera = null;
    this.car = null;
  }
}
