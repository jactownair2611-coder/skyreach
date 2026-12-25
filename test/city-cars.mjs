import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Cities, CityCars } from '../src/world/cities.js';
import { CITIES } from '../src/world/geography.js';

const nextFrame = () => new Promise((resolve) => setTimeout(resolve, 0));
async function waitFor(check, message, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (!check()) {
    assert.ok(Date.now() < deadline, message + ' (timed out)');
    await nextFrame();
  }
}

const group = new THREE.Group();
const emptyRoadTraffic = new CityCars(group, []);
emptyRoadTraffic.cars.push({ p: { stale: true } });
emptyRoadTraffic.mesh.count = 1;
emptyRoadTraffic.lights.geometry.setDrawRange(0, 2);
assert.equal(emptyRoadTraffic.spawn({}), false,
  'spawn should safely decline when there are no nearby roads');
emptyRoadTraffic.update({ x: 0, y: 100, z: 0 }, 0.1, 0);
assert.equal(emptyRoadTraffic.cars.length, 0,
  'stale traffic should be cleared after camera moves to a roadless area');
assert.equal(emptyRoadTraffic.mesh.count, 0);
assert.equal(emptyRoadTraffic.lights.geometry.drawRange.count, 0);

const roadGroup = new THREE.Group();
const roadPath = { pts: new Float32Array([0, 0, 0, 500, 0, 0, 500, 0, 500]), w: 16 };
const roadTraffic = new CityCars(roadGroup, [roadPath]);
roadTraffic.update({ x: 100, y: 100, z: 100 }, 0.1, 0);
assert.ok(roadTraffic.near.length > 0, 'nearby roads should be found');
assert.ok(roadTraffic.cars.length > 0, 'valid nearby paths should still spawn traffic');
assert.ok(roadTraffic.cars.every((car) => Number.isFinite(car.s) && car.p === roadPath));

// Full city data remains available, but boot must not synchronously generate every tile.
const worldScene = new THREE.Scene();
const streamingCities = new Cities(worldScene);
assert.equal(streamingCities.cityGroups.size, 0,
  'Cities constructor must not build all 58 city tiles during startup');
assert.equal(streamingCities.builtCities.size, 0);
const firstCity = CITIES[0];
streamingCities.update(0, { x: firstCity.x, y: 80, z: firstCity.z }, 0.56);
await waitFor(() => streamingCities.cityGroups.size === 1,
  'the nearest city should finish its time-sliced build after the streaming update interval');
const loadedId = [...streamingCities.builtCities][0];
assert.ok(streamingCities.cityGroups.get(loadedId)?.children.length > 0,
  'a streamed city must contain visible scenery geometry');
const campusNames = [];
streamingCities.cityGroups.get(loadedId).traverse((object) => {
  if (object.name === 'city-school' || object.name === 'city-hospital') campusNames.push(object.name);
});
assert.ok(campusNames.length > 0,
  'generated city tiles should include recognizable school or hospital campuses');
let campusWindowCount = 0;
streamingCities.cityGroups.get(loadedId).traverse((object) => {
  if (object.name === 'city-school' || object.name === 'city-hospital') {
    campusWindowCount += object.userData.nightWindowPoints?.length || 0;
  }
});
assert.ok(campusWindowCount >= 24,
  'school and hospital campuses should expose enough windows for the city night-light system');
const distantCity = CITIES.find((city, index) => index > 0
  && Math.hypot(city.x - firstCity.x, city.z - firstCity.z) > 100000);
assert.ok(distantCity, 'test data should contain a distant city for streaming checks');
streamingCities.update(0, { x: distantCity.x, y: 80, z: distantCity.z }, 0.56);
await waitFor(() => streamingCities.cityGroups.size === 1,
  'the first city build should finish before another tile is scheduled');
streamingCities.update(0, { x: distantCity.x, y: 80, z: distantCity.z }, 0.56);
await waitFor(() => streamingCities.cityGroups.size === 2,
  'the next nearby city should be streamed in without building the full world');
assert.ok(streamingCities.cityGroups.size <= 2,
  'moving to a distant city must not cause all world cities to load');
assert.ok(streamingCities.builtCities.size <= 2);
assert.ok(streamingCities.removeCity(loadedId),
  'distant city tiles must be removable to release their scenery');
assert.equal(streamingCities.cityGroups.has(loadedId), false);
assert.ok(streamingCities.cityGroups.size <= 1,
  'unloading a city should remove its scene group');
assert.equal(streamingCities.paths.some((path) => path.cityId === loadedId), false,
  'unloaded city roads must be removed from local traffic');

console.log('City streaming and traffic tests passed: world data stays complete while nearby tiles load and unload on demand.');
