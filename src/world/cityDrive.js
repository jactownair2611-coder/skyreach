// Optional city-to-airport ground travel mode. Diagnostic rebuild marker 2026-12-27.
// Reuses the streamed city road graph,
// current city traffic, terrain sampling and generated home spawn points.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CITIES, AIRPORTS, surfaceAt } from './geography.js';
import { clamp, headingToRotY, headingVec, vecHeading, wrap360 } from '../core/math.js';

const _v3 = new THREE.Vector3();
const DRIVE_KEYS = new Set(['KeyW','KeyA','KeyS','KeyD','KeyE','KeyC','KeyM','KeyX','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space']);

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

function nearestRoadProjection(paths, x, z, cityId) {
  let best = null, bestDistance = Infinity;
  for (const path of paths || []) {
    if (path.cityId !== cityId || !path.cum || path.cum.length < 2 || !(path.len > 1)) continue;
    if (Math.hypot(path.cx - x, path.cz - z) > path.rad + 100) continue;
    const pts = path.pts;
    for (let i = 0; i < path.cum.length - 1; i++) {
      const ax = pts[i * 3], az = pts[i * 3 + 2];
      const bx = pts[i * 3 + 3], bz = pts[i * 3 + 5];
      const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
      const t = l2 > 0.01 ? clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1) : 0;
      const px = ax + dx * t, pz = az + dz * t;
      const distance = Math.hypot(x - px, z - pz);
      if (distance < bestDistance) {
        const segmentLength = Math.sqrt(l2);
        bestDistance = distance;
        best = { path, segment: i, t, along: path.cum[i] + segmentLength * t,
          x: px, z: pz, distance };
      }
    }
  }
  return best;
}

function buildAirportRoadRoute(paths, x, z, cityId, airport) {
  if (!airport || !Array.isArray(paths) || !paths.length) return null;
  const network = paths.filter((path) => path.cityId === cityId
    && path?.pts?.length >= 6 && path.cum?.length >= 2
    && Number.isFinite(path.len) && path.len > 1);
  if (!network.length) return null;
  const projection = nearestRoadProjection(network, x, z, cityId);
  if (!projection || projection.distance > 260) return null;
  const goalPath = network.find((path) => path.name === 'airport-access-road'
    && path.airportId === airport.id);
  if (!goalPath) return null;

  const indexes = new Map(network.map((path, index) => [path, index]));
  const goalIndex = indexes.get(goalPath);
  const terminalTarget = airport.W && airport.terminal
    ? airport.W(0, airport.terminal.v1 + 28) : airport.C;
  const endpointDistance = (path, end) => {
    const index = end ? path.pts.length / 3 - 1 : 0;
    return Math.hypot(path.pts[index * 3] - terminalTarget.x, path.pts[index * 3 + 2] - terminalTarget.z);
  };
  const goalEnd = endpointDistance(goalPath, 0) <= endpointDistance(goalPath, 1) ? 0 : 1;
  const stateCount = network.length * 2;
  const distances = new Float64Array(stateCount); distances.fill(Infinity);
  const previous = new Int32Array(stateCount); previous.fill(-1);
  const startStates = new Set();
  const heap = [];
  const push = (item) => {
    heap.push(item);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p].cost <= item.cost) break;
      heap[i] = heap[p]; i = p;
    }
    heap[i] = item;
  };
  const pop = () => {
    if (!heap.length) return null;
    const root = heap[0], tail = heap.pop();
    if (heap.length) {
      let i = 0;
      while (true) {
        let child = i * 2 + 1;
        if (child >= heap.length) break;
        if (child + 1 < heap.length && heap[child + 1].cost < heap[child].cost) child++;
        if (heap[child].cost >= tail.cost) break;
        heap[i] = heap[child]; i = child;
      }
      heap[i] = tail;
    }
    return root;
  };
  const startIndex = indexes.get(projection.path);
  const initial = [
    { state: startIndex * 2, cost: projection.along },
    { state: startIndex * 2 + 1, cost: projection.path.len - projection.along },
  ];
  for (const item of initial) {
    distances[item.state] = item.cost;
    startStates.add(item.state);
    push(item);
  }

  let goalState = -1;
  while (heap.length) {
    const current = pop();
    if (current.cost !== distances[current.state]) continue;
    const pathIndex = current.state >> 1, end = current.state & 1;
    const path = network[pathIndex];
    if (pathIndex === goalIndex && end === goalEnd) { goalState = current.state; break; }

    const relax = (nextState, cost) => {
      const nextCost = current.cost + Math.max(0, cost);
      if (nextCost >= distances[nextState]) return;
      distances[nextState] = nextCost;
      previous[nextState] = current.state;
      push({ state: nextState, cost: nextCost });
    };
    relax(pathIndex * 2 + (1 - end), path.len);
    for (const link of path.links?.[end] || []) {
      const nextIndex = indexes.get(link.path);
      if (nextIndex == null) continue;
      relax(nextIndex * 2 + (link.end ? 1 : 0), link.turnPath?.len || 0.5);
    }
  }
  if (goalState < 0) return null;

  const chain = [];
  for (let state = goalState; state >= 0; state = previous[state]) {
    chain.push(state);
    if (startStates.has(state)) break;
  }
  chain.reverse();
  if (!chain.length || !startStates.has(chain[0])) return null;

  const points = [];
  const append = (px, pz) => {
    if (!Number.isFinite(px) || !Number.isFinite(pz)) return;
    const last = points[points.length - 1];
    if (!last || Math.hypot(last.x - px, last.z - pz) > 0.75) points.push({ x: px, z: pz });
  };
  const appendFullPath = (path, fromEnd, toEnd) => {
    const count = path.pts.length / 3;
    if (fromEnd === 0 && toEnd === 1) {
      for (let i = 0; i < count; i++) append(path.pts[i * 3], path.pts[i * 3 + 2]);
    } else {
      for (let i = count - 1; i >= 0; i--) append(path.pts[i * 3], path.pts[i * 3 + 2]);
    }
  };
  const firstState = chain[0], firstPath = network[firstState >> 1], firstEnd = firstState & 1;
  append(x, z); append(projection.x, projection.z);
  const count = firstPath.pts.length / 3;
  if (firstEnd === 0) {
    for (let i = projection.segment; i >= 0; i--) append(firstPath.pts[i * 3], firstPath.pts[i * 3 + 2]);
  } else {
    for (let i = projection.segment + 1; i < count; i++) append(firstPath.pts[i * 3], firstPath.pts[i * 3 + 2]);
  }
  for (let j = 1; j < chain.length; j++) {
    const fromState = chain[j - 1], toState = chain[j];
    const fromIndex = fromState >> 1, fromEnd = fromState & 1;
    const toIndex = toState >> 1, toEnd = toState & 1;
    const fromPath = network[fromIndex], toPath = network[toIndex];
    if (fromIndex === toIndex) {
      appendFullPath(fromPath, fromEnd, toEnd);
    } else {
      const link = (fromPath.links?.[fromEnd] || []).find((entry) =>
        entry.path === toPath && (entry.end ? 1 : 0) === toEnd);
      const connector = link?.turnPath;
      if (connector?.pts?.length >= 6) {
        for (let i = 0; i < connector.pts.length / 3; i++) append(connector.pts[i * 3], connector.pts[i * 3 + 2]);
      }
    }
  }
  const finalPath = network[goalState >> 1];
  const finalEnd = goalState & 1;
  const finalIndex = finalEnd ? finalPath.pts.length / 3 - 1 : 0;
  append(finalPath.pts[finalIndex * 3], finalPath.pts[finalIndex * 3 + 2]);
  if (points.length < 2) return null;
  return { points, distance: distances[goalState] + projection.distance,
    airportId: airport.id, cityId, terminal: points[points.length - 1] };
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
    const skin = [0xb77752, 0x9b684d, 0xe0b58e, 0x704c3e, 0xc58e70];
    const tops = [0x334c70, 0x69734c, 0x8b3b35, 0x51465e, 0x9b875e, 0x41484d, 0xc4c7c3, 0x385f63, 0x8e644e];
    const trousers = [0x252d3a, 0x303d52, 0x55483c, 0x6b706e, 0x394b3c, 0x786b58];
    const hair = [0x211b18, 0x493027, 0x80583b, 0x2f3031, 0x9a7650];
    const shoes = [0x202326, 0x3e3029, 0x5a5148];
    const bags = [0x263d50, 0x6b4933, 0x4b5744, 0x5b5364];
    const hats = [0x344452, 0x66513d, 0x8a3d34];
    const civilianMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff, roughness: 0.93, vertexColors: true
    });
    // Geometry is merged by body section: one static torso/head mesh and one
    // mesh for each animated arm and leg, keeping civilian detail inexpensive.
    const civilianGeo = {
      torso: new THREE.CapsuleGeometry(0.165, 0.36, 3, 8),
      pelvis: new THREE.CapsuleGeometry(0.145, 0.13, 3, 7),
      neck: new THREE.CylinderGeometry(0.065, 0.075, 0.13, 8),
      head: new THREE.SphereGeometry(0.14, 10, 8),
      hairCap: new THREE.SphereGeometry(0.148, 10, 7, 0, Math.PI * 2, 0, Math.PI * 0.56),
      upperArm: new THREE.CapsuleGeometry(0.061, 0.22, 2, 7),
      forearm: new THREE.CapsuleGeometry(0.052, 0.2, 2, 7),
      hand: new THREE.SphereGeometry(0.054, 7, 6),
      thigh: new THREE.CapsuleGeometry(0.076, 0.22, 2, 7),
      shin: new THREE.CapsuleGeometry(0.061, 0.23, 2, 7),
      shoe: new THREE.BoxGeometry(0.14, 0.09, 0.25),
      eye: new THREE.SphereGeometry(0.018, 6, 5),
      bag: new THREE.BoxGeometry(0.29, 0.34, 0.13),
      strap: new THREE.BoxGeometry(0.055, 0.42, 0.045),
      cap: new THREE.CylinderGeometry(0.145, 0.15, 0.08, 10),
      capBrim: new THREE.BoxGeometry(0.22, 0.025, 0.13),
      shirtSeam: new THREE.BoxGeometry(0.018, 0.34, 0.012),
      waistband: new THREE.BoxGeometry(0.31, 0.045, 0.025),
    };
    const mergedParts = (parts) => {
      const geometries = parts.map((part) => {
        const geometry = part.geometry.clone();
        if (part.scale) geometry.scale(part.scale[0], part.scale[1], part.scale[2]);
        geometry.translate(part.position[0], part.position[1], part.position[2]);
        const color = new THREE.Color(part.color);
        const values = new Float32Array(geometry.attributes.position.count * 3);
        for (let i = 0; i < geometry.attributes.position.count; i++) {
          values[i * 3] = color.r;
          values[i * 3 + 1] = color.g;
          values[i * 3 + 2] = color.b;
        }
        geometry.setAttribute('color', new THREE.Float32BufferAttribute(values, 3));
        return geometry;
      });
      const merged = mergeGeometries(geometries, false);
      for (const geometry of geometries) geometry.dispose();
      if (!merged) throw new Error('Could not merge civilian pedestrian geometry');
      merged.computeBoundingBox();
      merged.computeBoundingSphere();
      return merged;
    };
    const addMerged = (parent, parts) => {
      const mesh = new THREE.Mesh(mergedParts(parts), civilianMaterial);
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      parent.add(mesh);
      return mesh;
    };
    for (let i = 0; i < Math.min(count, valid.length * 2); i++) {
      const path = walkable[Math.floor(R() * walkable.length)];
      const walker = new THREE.Group();
      walker.name = 'city-civilian-pedestrian';
      walker.userData.civilianPedestrian = true;
      const topColor = tops[Math.floor(R() * tops.length)];
      const pantsColor = trousers[Math.floor(R() * trousers.length)];
      const skinColor = skin[Math.floor(R() * skin.length)];
      const shoeColor = shoes[Math.floor(R() * shoes.length)];
      const hairColor = hair[Math.floor(R() * hair.length)];
      const bodyParts = [
        { geometry: civilianGeo.pelvis, color: pantsColor, position: [0, 0.79, 0], scale: [1.05, 1, 0.92] },
        { geometry: civilianGeo.torso, color: topColor, position: [0, 1.08, 0], scale: [1, 1.05, 0.9] },
        { geometry: civilianGeo.neck, color: skinColor, position: [0, 1.37, 0] },
        { geometry: civilianGeo.head, color: skinColor, position: [0, 1.53, 0], scale: [0.94, 1.08, 0.94] },
        { geometry: civilianGeo.hairCap, color: hairColor, position: [0, 1.61, -0.005] },
        { geometry: civilianGeo.eye, color: 0x171717, position: [-0.045, 1.55, 0.126] },
        { geometry: civilianGeo.eye, color: 0x171717, position: [0.045, 1.55, 0.126] },
        { geometry: civilianGeo.shirtSeam, color: 0x22272b, position: [0, 1.08, 0.151] },
        { geometry: civilianGeo.waistband, color: 0x272b30, position: [0, 0.88, 0.126] },
      ];
      if (R() < 0.22) {
        const hatColor = hats[Math.floor(R() * hats.length)];
        bodyParts.push(
          { geometry: civilianGeo.cap, color: hatColor, position: [0, 1.68, 0.01] },
          { geometry: civilianGeo.capBrim, color: hatColor, position: [0, 1.65, 0.11] }
        );
      }
      // Everyday bags and simple casual clothing distinguish civilians from
      // apron staff; no headset, reflective vest, gloves or airside PPE.
      if (R() < 0.34) {
        const bagColor = bags[Math.floor(R() * bags.length)];
        bodyParts.push(
          { geometry: civilianGeo.bag, color: bagColor, position: [0, 1.04, -0.155] },
          { geometry: civilianGeo.strap, color: bagColor, position: [-0.17, 1.13, -0.1] },
          { geometry: civilianGeo.strap, color: bagColor, position: [0.17, 1.13, -0.1] }
        );
      } else if (R() < 0.16) {
        bodyParts.push({
          geometry: civilianGeo.bag, color: bags[Math.floor(R() * bags.length)],
          position: [0.23, 0.76, 0.08], scale: [0.78, 0.82, 0.7]
        });
      }
      addMerged(walker, bodyParts);

      const arms = [], legs = [];
      for (const side of [-1, 1]) {
        const arm = new THREE.Group();
        arm.position.set(side * 0.205, 1.23, 0);
        addMerged(arm, [
          { geometry: civilianGeo.upperArm, color: topColor, position: [0, -0.145, 0] },
          { geometry: civilianGeo.forearm, color: topColor, position: [0, -0.4, 0] },
          { geometry: civilianGeo.hand, color: skinColor, position: [0, -0.53, 0.008] },
        ]);
        walker.add(arm);
        arms.push(arm);

        const leg = new THREE.Group();
        leg.position.set(side * 0.095, 0.69, 0);
        addMerged(leg, [
          { geometry: civilianGeo.thigh, color: pantsColor, position: [0, -0.14, 0] },
          { geometry: civilianGeo.shin, color: pantsColor, position: [0, -0.42, 0] },
          { geometry: civilianGeo.shoe, color: shoeColor, position: [0, -0.59, 0.055] },
        ]);
        walker.add(leg);
        legs.push(leg);
      }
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
      walker.phase += dt * (2.8 + walker.speed);
      walker.group.position.set(x, y + 0.05 + Math.abs(Math.sin(walker.phase)) * 0.014, z);
      walker.group.rotation.y = headingToRotY(vecHeading(dx, dz));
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
    this.cameraStateBeforeDrive = null;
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
    this.uiExpanded = true;
    this.roadRoute = null;
    this._roadRouteAge = 0;
    this._roadRouteAt = null;
    this._mapDrawAcc = 0;
    this._driveCameraYaw = 0;
    this._driveCameraPitch = 24;
    this._lookDragging = false;
    this._lookPointerId = null;
    this._lookLast = { x: 0, y: 0 };
    this._onKeyDown = (event) => {
      if (!this.active || !DRIVE_KEYS.has(event.code)) return;
      if (!event.target || !/INPUT|TEXTAREA|SELECT/.test(event.target.tagName || '')) event.preventDefault();
      if (event.code === 'KeyE') {
        this.requestAircraftTransfer();
        return;
      }
      if (event.code === 'KeyX') {
        this.resetDrivingView();
        return;
      }
      if (event.code === 'KeyC') { this.toggleDrivingCamera(); return; }
      if (event.code === 'KeyM' || event.code === 'KeyN') {
        const flightMap = window.__skyreachFlightMap;
        if (flightMap) flightMap.setVisible(!flightMap.visible);
        else console.warn('[Skyreach] Flight map is not initialized yet.');
        return;
      }
      this.keys.add(event.code);
    };
    this._onKeyUp = (event) => this.keys.delete(event.code);
    this._onBlur = () => { this.keys.clear(); this._lookDragging = false; this._lookPointerId = null; };
    this._onPointerDown = (event) => {
      if (!this.active || event.button !== 0 || this.panel?.contains(event.target)) return;
      if (String(event.target?.tagName || '').toUpperCase() !== 'CANVAS') return;
      this._lookDragging = true;
      this._lookPointerId = event.pointerId;
      this._lookLast = { x: event.clientX, y: event.clientY };
      try { event.target.setPointerCapture?.(event.pointerId); } catch { /* pointer capture is optional */ }
      if (event.cancelable) event.preventDefault();
    };
    this._onPointerMove = (event) => {
      if (!this.active || !this._lookDragging || event.pointerId !== this._lookPointerId) return;
      const dx = event.clientX - this._lookLast.x;
      const dy = event.clientY - this._lookLast.y;
      this._lookLast = { x: event.clientX, y: event.clientY };
      this._driveCameraYaw = ((this._driveCameraYaw + dx * 0.24) % 360 + 360) % 360;
      this._driveCameraPitch = clamp(this._driveCameraPitch + dy * 0.18, -12, 72);
      if (event.cancelable) event.preventDefault();
    };
    this._onPointerUp = (event) => {
      if (event.pointerId !== this._lookPointerId) return;
      this._lookDragging = false;
      this._lookPointerId = null;
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', this._onKeyDown, { passive: false, capture: true });
      window.addEventListener('keyup', this._onKeyUp);
      window.addEventListener('blur', this._onBlur);
      window.addEventListener('pointerdown', this._onPointerDown, { passive: false });
      window.addEventListener('pointermove', this._onPointerMove, { passive: false });
      window.addEventListener('pointerup', this._onPointerUp);
      window.addEventListener('pointercancel', this._onPointerUp);
      window.__skyreachCityDrive = this;
    }
    this.buildCar();
    this.createUI();
  }
  buildCar() {
    const template = this.cities.cars?.meshes?.get('sedan');
    if (!template) return;
    this.car = new THREE.Group();
    this.car.name = 'player-city-sedan';
    this.car.rotation.order = 'YXZ';
    this.car.userData.earthGeographicGeometry = true;
    this.car.visible = false;
    const body = new THREE.Mesh(template.geometry, template.material);
    body.castShadow = true;
    body.receiveShadow = true;
    this.car.add(body);
    this.headlights = [];
    this.headlightTargets = [];
    const lampMaterial = new THREE.MeshBasicMaterial({ color: 0xfff1cf, toneMapped: false });
    for (const side of [-1, 1]) {
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), lampMaterial);
      // City vehicle meshes are authored nose-along-local +X. Keep both
      // lamp housings and their beam targets on that forward axis so the
      // player headlights illuminate the road ahead after heading rotation.
      lamp.position.set(2.05, 0.38, side * 0.72);
      this.car.add(lamp);
      const target = new THREE.Object3D();
      target.position.set(34, 0.1, side * 0.85);
      this.car.add(target);
      const beam = new THREE.SpotLight(0xffedc5, 125, 82, Math.PI / 8, 0.62, 1.25);
      beam.position.copy(lamp.position);
      beam.target = target;
      beam.castShadow = false;
      this.car.add(beam);
      this.headlights.push({ lamp, beam });
      this.headlightTargets.push(target);
    }
    this.group.add(this.car);
  }
  createUI() {
    if (typeof document === 'undefined') return;
    let panel = document.getElementById('skyreach-city-drive-ui');
    if (!panel) {
      panel = document.createElement('div');
      panel.id = 'skyreach-city-drive-ui';
      document.body.appendChild(panel);
    }
    panel.style.cssText = 'position:fixed;left:16px;top:110px;right:auto;bottom:auto;z-index:10020;display:flex;flex-direction:column;gap:8px;width:min(310px,calc(100vw - 28px));max-width:310px;padding:11px 12px;border:1px solid #8a9aaa77;border-radius:12px;background:#101b27ef;color:#edf3f7;font:13px/1.4 system-ui,sans-serif;box-shadow:0 8px 30px #0008;pointer-events:auto;max-height:calc(100vh - 112px);overflow:auto;';
    panel.innerHTML = `
      <div style="display:flex;align-items:center;gap:8px">
        <div style="font-weight:800;letter-spacing:.05em;flex:1">CITY GROUND TRAVEL</div>
        <button type="button" data-drive-collapse style="padding:5px 9px;border-radius:7px;border:1px solid #66798c;background:#263747;color:white;cursor:pointer">Hide</button>
      </div>
      <div data-drive-body style="display:flex;flex-direction:column;gap:8px">
        <div data-drive-status>Nearby home spawn will appear when a city finishes loading.</div>
        <canvas data-drive-map width="440" height="235" style="display:block;width:100%;height:auto;border:1px solid #455d70;border-radius:8px;background:#0b1c2a"></canvas>
        <div data-drive-route-status style="font-size:12px;line-height:1.35;color:#b9d5e4">Airport road route will appear after spawning.</div>
        <div style="opacity:.78;font-size:12px">W / S accelerate and brake · A / D steer · Drag to look · C switch external / driver camera · X reset view · M flight map · Space handbrake · E request arrival</div>
        <div style="display:flex;gap:7px;flex-wrap:wrap">
          <button data-drive-camera style="padding:7px 10px;border-radius:7px;border:1px solid #66798c;background:#263747;color:white;cursor:pointer">Driver view</button>
          <button data-drive-map style="padding:7px 10px;border-radius:7px;border:1px solid #66798c;background:#263747;color:white;cursor:pointer">Flight map</button>
          <button data-drive-start style="padding:7px 10px;border-radius:7px;border:0;background:#4c789d;color:white;font-weight:700;cursor:pointer">Start at home</button>
          <button data-drive-exit style="padding:7px 10px;border-radius:7px;border:1px solid #66798c;background:#263747;color:white;cursor:pointer">Exit car</button>
          <button data-drive-arrive style="padding:7px 10px;border-radius:7px;border:0;background:#3b896d;color:white;font-weight:700;cursor:pointer;display:none">Request cockpit transfer</button>
        </div>
      </div>`;
    this.panel = panel;
    this.status = panel.querySelector('[data-drive-status]');
    this.routeStatus = panel.querySelector('[data-drive-route-status]');
    this.mapCanvas = panel.querySelector('[data-drive-map]');
    this.mapContext = this.mapCanvas?.getContext('2d') || null;
    const start = panel.querySelector('[data-drive-start]');
    const exit = panel.querySelector('[data-drive-exit]');
    const arrive = panel.querySelector('[data-drive-arrive]');
    const collapse = panel.querySelector('[data-drive-collapse]');
    const cameraMode = panel.querySelector('[data-drive-camera]');
    const mapButton = panel.querySelector('[data-drive-map]');
    if (cameraMode) cameraMode.onclick = () => this.toggleDrivingCamera();
    if (mapButton) mapButton.onclick = () => {
      const flightMap = window.__skyreachFlightMap;
      if (!flightMap) { this.updateUI('Flight tracker is still loading. Please try again in a moment.'); return; }
      flightMap.setVisible(true);
      flightMap.root?.style.setProperty('z-index', '12050');
    };
    if (start) start.onclick = () => this.start();
    if (exit) exit.onclick = () => this.stop();
    if (arrive) arrive.onclick = () => this.requestAircraftTransfer();
    if (collapse) collapse.onclick = () => this.setUIExpanded(!this.uiExpanded);
    this.setUIExpanded(this.uiExpanded);
    panel.dataset.controller = 'active';
    this.updateUI('Load a city near an airport, then start from one of its homes.');
  }
  setUIExpanded(expanded) {
    this.uiExpanded = !!expanded;
    const body = this.panel?.querySelector('[data-drive-body]');
    const button = this.panel?.querySelector('[data-drive-collapse]');
    if (body) body.style.display = this.uiExpanded ? 'flex' : 'none';
    if (button) button.textContent = this.uiExpanded ? 'Hide' : 'Show drive';
    if (this.panel) {
      this.panel.style.width = this.uiExpanded ? 'min(310px,calc(100vw - 28px))' : '112px';
      this.panel.style.padding = this.uiExpanded ? '11px 12px' : '7px 9px';
      this.panel.style.overflow = 'hidden';
    }
  }
  updateUI(message) {
    if (!this.status) return;
    this.status.textContent = message;
  }
  findCamera() {
    const runtime = typeof window !== 'undefined' ? window : null;
    const isAircraftCamera = (candidate) => !!candidate?.isCamera
      && candidate !== this.driveCamera
      && candidate.userData?.cityDriveCamera !== true;
    const active = runtime?.__skyreachCamera;
    if (isAircraftCamera(active)) {
      this.camera = active;
      return active;
    }

    // The city-drive chase camera is a real THREE.Camera too, but it must
    // never be handed to the aircraft. Prefer a camera already attached to
    // the player aircraft, then search the scene while excluding our camera.
    let candidate = null;
    const aircraftRoot = runtime?.__skyreachAircraftVisual?.root;
    aircraftRoot?.traverse?.((object) => {
      if (!candidate && isAircraftCamera(object)) candidate = object;
    });
    if (!candidate) {
      this.scene?.traverse?.((object) => {
        if (!candidate && isAircraftCamera(object)) candidate = object;
      });
    }
    this.camera = candidate;
    if (candidate && runtime) runtime.__skyreachCamera = candidate;
    return candidate || null;
  }
  captureAircraftCameraState() {
    const camera = this.findCamera();
    if (!camera || this.cameraStateBeforeDrive) return false;
    this.cameraStateBeforeDrive = {
      camera,
      parent: camera.parent,
      position: camera.position.clone(),
      quaternion: camera.quaternion.clone(),
      scale: camera.scale.clone(),
      up: camera.up.clone(),
      rotationOrder: camera.rotation.order,
      aspect: camera.aspect,
      fov: camera.fov,
      near: camera.near,
      far: camera.far,
      zoom: camera.zoom,
    };
    return true;
  }
  restoreAircraftCameraState() {
    const state = this.cameraStateBeforeDrive;
    const runtime = typeof window !== 'undefined' ? window : null;
    const camera = state?.camera?.isCamera ? state.camera : this.findCamera();
    if (!camera) return false;
    const fallbackParent = runtime?.__skyreachAircraftVisual?.root;
    const parent = state?.parent?.isObject3D ? state.parent : fallbackParent;
    if (parent?.isObject3D && camera.parent !== parent) parent.add(camera);
    if (state?.position) camera.position.copy(state.position);
    if (state?.quaternion) camera.quaternion.copy(state.quaternion);
    if (state?.scale) camera.scale.copy(state.scale);
    if (state?.up) camera.up.copy(state.up);
    if (state?.rotationOrder) camera.rotation.order = state.rotationOrder;
    if (Number.isFinite(state?.aspect) && state.aspect > 0) camera.aspect = state.aspect;
    if (Number.isFinite(state?.fov)) camera.fov = state.fov;
    if (Number.isFinite(state?.near)) camera.near = state.near;
    if (Number.isFinite(state?.far)) camera.far = state.far;
    if (Number.isFinite(state?.zoom)) camera.zoom = state.zoom;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
    if (runtime) {
      runtime.__skyreachCamera = camera;
      runtime.__skyreachCityDriving = false;
      runtime.__skyreachCityCameraActive = false;
    }
    this.camera = camera;
    this.cameraStateBeforeDrive = null;
    return true;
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
  toggleDrivingCamera() {
    this._driveCameraMode = this._driveCameraMode === 'driver' ? 'external' : 'driver';
    this._driveCameraYaw = 0;
    this._driveCameraPitch = 0;
    this.updateDrivingCamera(0, true);
    const button = this.panel?.querySelector('[data-drive-camera]');
    if (button) button.textContent = this._driveCameraMode === 'driver' ? 'External view' : 'Driver view';
    return this._driveCameraMode;
  }
  resetDrivingView() {
    this._driveCameraMode = 'external';
    const button = this.panel?.querySelector('[data-drive-camera]');
    if (button) button.textContent = 'Driver view';
    this._driveCameraYaw = 0;
    this._driveCameraPitch = 24;
    this._lookDragging = false;
    this._lookPointerId = null;
    this.updateDrivingCamera(0, true);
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
    const lookHeading = this.heading + this._driveCameraYaw;
    const forward = headingVec(lookHeading);
    if (this._driveCameraMode === 'driver') {
      const headPitch = this._driveCameraPitch * Math.PI / 180;
      const horizontalLook = Math.cos(headPitch) * 42;
      camera.position.set(this.x + forward.x * 0.62, this.y + 1.32, this.z + forward.z * 0.62);
      camera.up.set(0, 1, 0);
      camera.lookAt(this.x + forward.x * horizontalLook, this.y + 1.32 + Math.sin(headPitch) * 42, this.z + forward.z * horizontalLook);
      camera.updateMatrixWorld(true);
      return;
    }
    const pitch = this._driveCameraPitch * Math.PI / 180;
    const target = new THREE.Vector3(this.x + forward.x * 3.2, this.y + 1.45, this.z + forward.z * 3.2);
    const orbitRadius = 13.5;
    const horizontal = orbitRadius * Math.cos(pitch);
    const desired = new THREE.Vector3(
      this.x - forward.x * horizontal,
      this.y + 1.45 + orbitRadius * Math.sin(pitch),
      this.z - forward.z * horizontal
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
    const cityId = this.nearestCityIndex();
    const all = [...(this.cities.homeSpawns?.values?.() || [])].flat()
      .filter((spawn) => spawn && (cityId == null || spawn.cityId === cityId));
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
    const targetCityId = this.nearestCityIndex();
    const localPaths = this.cities.cars?.paths?.filter((path) =>
      Number.isInteger(path?.cityId) && (targetCityId == null || path.cityId === targetCityId)
      && Number(path.w) <= 16.1 && !path.hw
      && path.pts?.length >= 6 && path.cum?.length >= 2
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
    const cityName = CITIES[cityId]?.name || '';
    const sameCityAirports = AIRPORTS.filter((airport) => airport.city === cityName);
    const nearestAirport = sameCityAirports.sort((a, b) =>
      Math.hypot(a.C.x - sx, a.C.z - sz) - Math.hypot(b.C.x - sx, b.C.z - sz))[0] || null;
    return { cityId, cityName: 'nearby street', x: sx, z: sz, hdg: road.hdg,
      airportId: road.path.airportId || nearestAirport?.id || null };
  }
  findAirportAccessSpawn() {
    const reference = this.getDriveReference();
    const cityId = this.nearestCityIndex();
    const city = cityId == null ? null : CITIES[cityId];
    if (!reference || !city) return null;

    const airports = AIRPORTS.filter((airport) => airport.city === city.name)
      .sort((a, b) =>
        Math.hypot(a.C.x - reference.x, a.C.z - reference.z)
        - Math.hypot(b.C.x - reference.x, b.C.z - reference.z));
    const paths = this.cities.cars?.paths || [];
    const obstacleGrid = this.cities.cityObstacleGrid?.get(cityId);
    const traffic = this.cities.cars?.cars || [];
    const walkers = this.cities.pedestrianSystems?.get(cityId)?.walkers || [];
    const candidates = [];

    for (const airport of airports) {
      if (Math.hypot(airport.C.x - reference.x, airport.C.z - reference.z) > 45000) continue;
      const access = paths.find((path) => path.cityId === cityId
        && path.airportId === airport.id && path.name === 'airport-access-road'
        && path.pts?.length >= 9);
      if (!access) continue;

      // The path is generated from the outer city road to the terminal's
      // landside forecourt. Sample its terminal-side approach so a missing
      // residential spawn list does not strand the player at this airport.
      const count = Math.floor(access.pts.length / 3);
      const firstIndex = Math.max(0, count - 9);
      for (let i = count - 2; i >= firstIndex; i--) {
        const ax = access.pts[i * 3], az = access.pts[i * 3 + 2];
        const bx = access.pts[(i + 1) * 3], bz = access.pts[(i + 1) * 3 + 2];
        const dx = bx - ax, dz = bz - az, length = Math.hypot(dx, dz);
        if (length < 0.5) continue;
        const nx = -dz / length, nz = dx / length;
        const heading = Math.atan2(dx, -dz) * 180 / Math.PI;

        for (const side of [1, -1, 0]) {
          const offset = side === 0 ? 0 : side * 6.5;
          const x = ax + dx * 0.55 + nx * offset;
          const z = az + dz * 0.55 + nz * offset;
          const ground = surfaceAt(x, z);
          if (!ground || ground.water || !Number.isFinite(ground.h)) continue;
          const cell = obstacleGrid?.get(Math.floor(x / 160) + ':' + Math.floor(z / 160)) || [];
          if (cell.some((box) => insideBox(x, z, box, 0.35))) continue;
          if (traffic.some((car) => car.world
            && Math.hypot(x - car.world.x, z - car.world.z) < 7)) continue;
          if (walkers.some((walker) =>
            Math.hypot(x - walker.group.position.x, z - walker.group.position.z) < 4)) continue;
          candidates.push({
            cityId, cityName: city.name, x, z, hdg: heading, airportId: airport.id,
            distance: Math.hypot(x - reference.x, z - reference.z),
          });
        }
      }
    }

    candidates.sort((a, b) => a.distance - b.distance);
    if (!candidates.length) return null;
    const { distance, ...spawn } = candidates[0];
    return spawn;
  }
  start(spawnOverride = null) {
    if (!this.car) this.buildCar();
    if (!this.car) {
      this.updateUI('Car model unavailable: the city traffic sedan mesh has not been built.');
      return false;
    }
    const spawn = spawnOverride || this.chooseSpawn() || this.findNearbyRoadSpawn() || this.findAirportAccessSpawn();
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
    this.cameraStateBeforeDrive = null;
    this.captureAircraftCameraState();
    this.roadRoute = buildAirportRoadRoute(this.cities.cars?.paths || [], spawn.x, spawn.z, this.cityId, this.destination);
    this._roadRouteAt = { x: spawn.x, z: spawn.z };
    this._roadRouteAge = 0;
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
    this.driveCamera.visible = true;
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
      + ' · Follow the highlighted road route to ' + (this.destination?.name || 'the nearest airport') + '.');
    this.drawAirportRoadMap();
    const arrive = this.panel?.querySelector('[data-drive-arrive]');
    if (arrive) arrive.style.display = 'none';
    return true;
  }
  stop() {
    const wasInCockpit = this.inCockpit;
    this.active = false;
    this.speed = 0;
    this._lookDragging = false;
    this._lookPointerId = null;
    this.arrivalReady = false;
    this.keys.clear();
    this.deactivateDrivingCamera();
    if (this.car) this.car.visible = false;
    this.group.visible = false;
    if (!wasInCockpit && typeof window !== 'undefined') {
      const visual = window.__skyreachAircraftVisual;
      if (visual?.root && this.savedAircraftVisible !== null) {
        visual.root.visible = this.savedAircraftVisible;
      }
      if (visual?.root && this.cameraStateBeforeDrive?.parent?.isObject3D
        && !visual.root.visible && this.savedAircraftVisible !== false) {
        visual.root.visible = true;
      }
    }
    // Explicitly return the renderer to the original aircraft camera. Merely
    // switching the selected render camera leaves the car chase transform on
    // the wrong camera if the cockpit handoff reparented it during driving.
    this.restoreAircraftCameraState();
    this.savedAircraftVisible = null;
    this.inCockpit = false;
    this.driveCamera.visible = false;
    if (typeof window !== 'undefined') {
      window.__skyreachCityDriving = false;
      window.__skyreachCityCameraActive = false;
    }
    this.updateUI(wasInCockpit
      ? 'Exited cockpit handoff. Aircraft view restored.'
      : 'Parked. Aircraft camera and flight controls restored.');
    const arrive = this.panel?.querySelector('[data-drive-arrive]');
    if (arrive) arrive.style.display = 'none';
  }
  collisions(nx, nz) {
    const grid = this.cities.cityObstacleGrid?.get(this.cityId);
    const boxes = grid?.get(Math.floor(nx / 160) + ':' + Math.floor(nz / 160)) || [];
    // Keep collision volumes close to the generated building footprints. The
    // old 1.55 m extra margin expanded every footprint enough to create false
    // stop-walls beside narrow streets, especially at the airport city edge.
    for (const box of boxes) if (insideBox(nx, nz, box, 0.35)) return true;
    for (const other of this.cities.cars?.cars || []) {
      const p = other.world;
      const halfWidth = Math.max(0.85, (other.type?.width || 1.9) * 0.5);
      if (p && Math.hypot(nx - p.x, nz - p.z) < 1.65 + halfWidth) return true;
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
  refreshAirportRoadRoute(force = false) {
    if (!this.destination) { this.roadRoute = null; return; }
    const moved = !this._roadRouteAt
      || Math.hypot(this.x - this._roadRouteAt.x, this.z - this._roadRouteAt.z) > 85;
    if (!force && !moved && this._roadRouteAge < 2.5) return;
    this._roadRouteAge = 0;
    this._roadRouteAt = { x: this.x, z: this.z };
    this.roadRoute = buildAirportRoadRoute(this.cities.cars?.paths || [],
      this.x, this.z, this.cityId, this.destination);
  }
  drawAirportRoadMap() {
    const ctx = this.mapContext, canvas = this.mapCanvas;
    if (!ctx || !canvas || !this.uiExpanded) return;
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#0b1c2a'; ctx.fillRect(0, 0, w, h);
    const route = this.roadRoute;
    if (!this.active || !route?.points?.length) {
      ctx.fillStyle = '#c3d1db'; ctx.font = '15px system-ui,sans-serif';
      ctx.fillText(this.destination ? 'Route not connected yet — follow the airport access signs.' : 'No airport assigned to this spawn.', 16, 28);
      if (this.routeStatus) this.routeStatus.textContent = this.destination
        ? 'Preparing road directions to ' + this.destination.name + '…'
        : 'This spawn has no connected airport destination.';
      return;
    }
    const pts = route.points;
    let minX = Math.min(this.x, ...pts.map((p) => p.x)), maxX = Math.max(this.x, ...pts.map((p) => p.x));
    let minZ = Math.min(this.z, ...pts.map((p) => p.z)), maxZ = Math.max(this.z, ...pts.map((p) => p.z));
    const padX = Math.max(180, (maxX - minX) * 0.08), padZ = Math.max(180, (maxZ - minZ) * 0.12);
    minX -= padX; maxX += padX; minZ -= padZ; maxZ += padZ;
    const scale = Math.min((w - 36) / Math.max(1, maxX - minX), (h - 36) / Math.max(1, maxZ - minZ));
    const mapW = (maxX - minX) * scale, mapH = (maxZ - minZ) * scale;
    const ox = (w - mapW) * 0.5, oy = (h - mapH) * 0.5;
    const project = (x, z) => ({ x: ox + (x - minX) * scale, y: oy + (z - minZ) * scale });
    const nearBounds = (path) => path.cityId === this.cityId
      && path?.pts?.length >= 6
      && path.cx + path.rad > minX && path.cx - path.rad < maxX
      && path.cz + path.rad > minZ && path.cz - path.rad < maxZ;
    ctx.lineWidth = 2; ctx.strokeStyle = '#526a7a'; ctx.lineCap = 'round';
    for (const path of (this.cities.cars?.paths || []).filter(nearBounds)) {
      const count = path.pts.length / 3;
      ctx.beginPath();
      for (let i = 0; i < count; i++) {
        const p = project(path.pts[i * 3], path.pts[i * 3 + 2]);
        if (!i) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
    }
    ctx.beginPath();
    pts.forEach((point, i) => {
      const p = project(point.x, point.z);
      if (!i) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
    });
    ctx.strokeStyle = '#45c8ff'; ctx.lineWidth = 4; ctx.shadowColor = '#1c9aca'; ctx.shadowBlur = 7; ctx.stroke(); ctx.shadowBlur = 0;
    const end = project(route.terminal.x, route.terminal.z);
    ctx.beginPath(); ctx.arc(end.x, end.y, 7, 0, Math.PI * 2);
    ctx.fillStyle = '#f6cf70'; ctx.fill(); ctx.strokeStyle = '#17232c'; ctx.lineWidth = 2; ctx.stroke();
    const car = project(this.x, this.z);
    ctx.save(); ctx.translate(car.x, car.y); ctx.rotate(this.heading * Math.PI / 180);
    ctx.beginPath(); ctx.moveTo(0, -11); ctx.lineTo(7, 8); ctx.lineTo(0, 5); ctx.lineTo(-7, 8); ctx.closePath();
    ctx.fillStyle = '#7fe2ad'; ctx.fill(); ctx.strokeStyle = '#07141e'; ctx.stroke(); ctx.restore();
    ctx.fillStyle = '#eaf3f8'; ctx.font = 'bold 12px system-ui,sans-serif';
    ctx.fillText('YOU', car.x + 9, car.y - 7);
    ctx.fillText(this.destination?.id || 'AIRPORT', end.x + 9, end.y - 7);
    const km = route.distance / 1000;
    const speed = Math.max(4, this.speed || 0);
    const eta = Math.max(1, Math.round(route.distance / speed / 60));
    if (this.routeStatus) this.routeStatus.textContent =
      this.destination.name + ' · ' + km.toFixed(1) + ' km by connected roads · approx. ' + eta + ' min at current speed.';
  }
  requestAircraftTransfer() {
    if (!this.active || !this.arrivalReady || !this.destination) return false;
    const runtime = typeof window !== 'undefined' ? window : null;
    const fm = runtime?.__skyreachFlightModel;
    const visual = runtime?.__skyreachAircraftVisual;
    const cockpit = runtime?.__skyreachCockpit;
    const camera = this.findCamera();
    if (!fm?.placeOnGround || !visual?.root || !cockpit?.eye || !camera
      || camera === this.driveCamera || camera.userData?.cityDriveCamera === true) {
      this.updateUI('The aircraft cockpit camera is not ready. The car and flight remain unchanged.');
      return false;
    }

    const aircraftLength = Number(fm.t?.L) || 0;
    const aircraftSpan = Number(fm.t?.span) || 0;
    const compatible = (this.destination.gates || []).filter((gate) =>
      !gate.cargo && !gate.remote && gate.nose
      && Number.isFinite(gate.nose.x) && Number.isFinite(gate.nose.z)
      && (!gate.maxSpan || gate.maxSpan >= aircraftSpan + 1.5)
      && (!gate.maxAircraftSpan || gate.maxAircraftSpan >= aircraftSpan)
      && (!gate.maxAircraftLength || gate.maxAircraftLength >= aircraftLength)
      && !gate.occupied
    );
    const gate = compatible.find((item) => item.jetbridge) || compatible[0];
    if (!gate) {
      this.updateUI('No free passenger stand compatible with this aircraft is available at ' + this.destination.name + '.');
      return false;
    }

    const standGround = surfaceAt(gate.nose.x, gate.nose.z);
    if (!standGround || standGround.water || !Number.isFinite(standGround.h)) {
      this.updateUI('The selected stand is not on a valid ground surface. The car and aircraft remain unchanged.');
      return false;
    }

    let eye;
    try { eye = cockpit.eye(0); } catch { eye = null; }
    if (!eye || ![eye.x, eye.y, eye.z].every(Number.isFinite)) {
      this.updateUI('The captain cockpit viewpoint is unavailable. The car and aircraft remain unchanged.');
      return false;
    }

    // Snapshot the flight model, aircraft visual and true aircraft camera.
    // The transfer is committed only after all camera/scene changes succeed.
    const flightState = {
      pos: fm.pos?.clone?.(), q: fm.q?.clone?.(),
      vel: fm.vel?.clone?.(), w: fm.w?.clone?.(),
      onGround: fm.onGround, crashed: fm.crashed, airT: fm.airT,
      surf: fm.surf ? { ...fm.surf } : null,
      ctl: fm.ctl ? { ...fm.ctl } : null,
      envOnGround: fm.env?.onGround,
    };
    const throttleState = fm.ctl?.thr?.slice?.();
    const reverseState = fm.ctl?.rev?.slice?.();
    const visualState = {
      position: visual.root.position.clone(),
      quaternion: visual.root.quaternion.clone(),
      scale: visual.root.scale.clone(),
      visible: visual.root.visible,
    };
    const cameraState = {
      parent: camera.parent,
      position: camera.position.clone(),
      quaternion: camera.quaternion.clone(),
      scale: camera.scale.clone(),
      up: camera.up.clone(),
      rotationOrder: camera.rotation.order,
      aspect: camera.aspect, fov: camera.fov, near: camera.near,
      far: camera.far, zoom: camera.zoom,
      driveCameraFlag: camera.userData?.cityDriveCamera,
    };
    const cockpitWasVisible = cockpit.group?.visible;
    const runtimeCamera = runtime.__skyreachCamera;
    const cockpitViewWasActive = runtime.__skyreachCockpitViewActive;

    try {
      fm.placeOnGround(gate.nose.x, standGround.h, gate.nose.z, gate.hdg);
      if (fm.ctl) {
        fm.ctl.park = true;
        fm.ctl.gearDown = true;
        fm.ctl.brakeL = 1;
        fm.ctl.brakeR = 1;
        fm.ctl.thr?.fill?.(0);
        fm.ctl.rev?.fill?.(false);
        fm.ctl.speedbrake = 0;
      }
      if (fm.env) fm.env.onGround = true;

      visual.root.visible = true;
      visual.root.position.copy(fm.pos);
      visual.root.quaternion.copy(fm.q);
      visual.root.updateMatrixWorld(true);
      if (cockpit.group) cockpit.group.visible = true;
      visual.root.add(camera);
      if (camera.userData) delete camera.userData.cityDriveCamera;
      camera.position.copy(eye);
      camera.rotation.order = 'YXZ';
      camera.rotation.set(0, -Math.PI / 2, 0);
      camera.up.set(0, 1, 0);
      if (Number.isFinite(camera.aspect) && camera.aspect > 0) camera.updateProjectionMatrix();
      camera.updateMatrixWorld(true);
      runtime.__skyreachCamera = camera;
      runtime.__skyreachCockpitViewActive = true;
    } catch (error) {
      // Roll back every object touched above and leave driving mode active.
      try {
        if (flightState.pos) fm.pos.copy(flightState.pos);
        if (flightState.q) fm.q.copy(flightState.q);
        if (flightState.vel && fm.vel) fm.vel.copy(flightState.vel);
        if (flightState.w && fm.w) fm.w.copy(flightState.w);
        fm.onGround = flightState.onGround;
        fm.crashed = flightState.crashed;
        fm.airT = flightState.airT;
        if (flightState.surf && fm.surf) Object.assign(fm.surf, flightState.surf);
        if (flightState.ctl && fm.ctl) Object.assign(fm.ctl, flightState.ctl);
        if (throttleState && fm.ctl?.thr?.set) fm.ctl.thr.set(throttleState);
        if (reverseState && fm.ctl?.rev?.set) fm.ctl.rev.set(reverseState);
        if (fm.env) fm.env.onGround = flightState.envOnGround;
      } catch { /* best-effort rollback */ }
      try {
        visual.root.position.copy(visualState.position);
        visual.root.quaternion.copy(visualState.quaternion);
        visual.root.scale.copy(visualState.scale);
        visual.root.visible = visualState.visible;
        if (cameraState.parent?.isObject3D) cameraState.parent.add(camera);
        else camera.removeFromParent?.();
        camera.position.copy(cameraState.position);
        camera.quaternion.copy(cameraState.quaternion);
        camera.scale.copy(cameraState.scale);
        camera.up.copy(cameraState.up);
        camera.rotation.order = cameraState.rotationOrder;
        if (Number.isFinite(cameraState.aspect) && cameraState.aspect > 0) camera.aspect = cameraState.aspect;
        if (Number.isFinite(cameraState.fov)) camera.fov = cameraState.fov;
        if (Number.isFinite(cameraState.near)) camera.near = cameraState.near;
        if (Number.isFinite(cameraState.far)) camera.far = cameraState.far;
        if (Number.isFinite(cameraState.zoom)) camera.zoom = cameraState.zoom;
        if (camera.userData && cameraState.driveCameraFlag !== undefined) {
          camera.userData.cityDriveCamera = cameraState.driveCameraFlag;
        }
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld(true);
        if (cockpit.group) cockpit.group.visible = cockpitWasVisible;
        runtime.__skyreachCamera = runtimeCamera;
        runtime.__skyreachCockpitViewActive = cockpitViewWasActive;
      } catch { /* best-effort rollback */ }
      this.updateUI('Cockpit transfer failed safely. Your car and aircraft state were restored; driving is still active. '
        + (error?.message || 'Camera handoff could not complete.'));
      return false;
    }

    this.savedAircraftVisible = null;
    this.savedCameraState = null;
    this.cameraStateBeforeDrive = null;
    this.active = false;
    this.inCockpit = true;
    this.speed = 0;
    this.group.visible = false;
    this.driveCamera.visible = false;
    this.keys.clear();
    if (this.car) this.car.visible = false;
    runtime.__skyreachCityDriving = false;
    this.deactivateDrivingCamera();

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
    // Notifications are external to the core handoff; a listener must not
    // be able to interrupt or corrupt the newly committed cockpit state.
    try { runtime.dispatchEvent(new CustomEvent('skyreach:airport-arrival', { detail })); }
    catch (error) { console.warn('[Skyreach] Airport-arrival event listener failed:', error); }
    try { runtime.__skyreachAirportHandoff?.(detail); }
    catch (error) { console.warn('[Skyreach] Airport handoff callback failed:', error); }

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
      const spawn = this.chooseSpawn() || this.findNearbyRoadSpawn() || this.findAirportAccessSpawn();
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
    this._roadRouteAge += dt;
    this._mapDrawAcc += dt;
    if (this.destination && (this._roadRouteAge > 2.5
      || !this._roadRouteAt || Math.hypot(this.x - this._roadRouteAt.x, this.z - this._roadRouteAt.z) > 85)) {
      this.refreshAirportRoadRoute(true);
    }
    if (this._mapDrawAcc > 0.35) { this._mapDrawAcc = 0; this.drawAirportRoadMap(); }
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
    // Airport access roads and forecourts are wider than residential lanes;
    // allow the player car a little extra lateral room so the road boundary
    // does not behave like an invisible wall beside Sarlo's terminal roads.
    const roadLimit = road ? road.path.w / 2 + (road.path.airportId ? 12 : 7) : 0;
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
    const headlightsOn = night > 0.12;
    for (const item of this.headlights || []) {
      item.lamp.visible = headlightsOn;
      item.beam.visible = headlightsOn;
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
      window.removeEventListener('keydown', this._onKeyDown, true);
      window.removeEventListener('keyup', this._onKeyUp);
      window.removeEventListener('blur', this._onBlur);
      window.removeEventListener('pointerdown', this._onPointerDown);
      window.removeEventListener('pointermove', this._onPointerMove);
      window.removeEventListener('pointerup', this._onPointerUp);
      window.removeEventListener('pointercancel', this._onPointerUp);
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
