import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import {
  AIRPORTS, CITIES, CONTINENTS, EARTH_RADIUS, worldPoint, worldToLatLon,
  greatCircleDistance, greatCircleInterpolate, greatCircleInitialBearing,
  greatCircleDestinationPoint, greatCircleWaypoints, navigationDistance, navigationBearing, mapEastScaleAt, wrapWorldX, coastDist, heightAt,
} from '../src/world/geography.js';
import { sampleContinentCoastline } from '../src/world/globeMap.js';
import { SphericalWorld, flatToEcef, flatToLocalTangent } from '../src/world/sphericalWorld.js';
import { TYPES, AIRLINES, fleetForAirline, liveriesFor } from '../src/aircraft/types.js';

for (const [path, forbidden] of [
  ['../src/world/cities.js', 'worldPosition.xyz'],
  ['../src/world/airports.js', 'worldPosition.xyz'],
  ['../src/world/vegetation.js', 'worldPosition.xyz'],
]) {
  const text = await readFile(new URL(path, import.meta.url), 'utf8');
  assert.equal(text.includes(forbidden), false, path + ': custom shader must not use optional worldPosition');
  assert.ok(text.includes('worldPositionVarying'), path + ': safe world-position helper is required');
}
assert.equal(CONTINENTS.length, 5, 'Aerisia, Solaria and three added continents must exist');
for (const continent of CONTINENTS) {
  const outline = sampleContinentCoastline(continent, 64);
  assert.equal(outline.length, 64, continent.name + ': globe coastline should contain a closed sampled outline');
  for (const point of outline) {
    assert.ok(Math.abs(coastDist(point.x, point.z)) < 18000,
      continent.name + ': globe coastline must follow the simulator coast mask');
  }
}
assert.ok(CITIES.length >= 55, 'global city count should include the new continental cities');
assert.ok(AIRPORTS.length >= 60, 'global airport count should include at least 20 new fields');
assert.ok(Object.keys(TYPES).length >= 85, 'the expanded aircraft catalog must add at least 20 aircraft');
assert.ok(AIRLINES.length >= 65, 'the expanded livery catalog should add more than a dozen airlines');

const airportIds = AIRPORTS.map((airport) => airport.id);
assert.equal(new Set(airportIds).size, airportIds.length, 'airport identifiers must be unique');
const airlineIds = AIRLINES.map((airline) => airline.id);
assert.equal(new Set(airlineIds).size, airlineIds.length, 'airline identifiers must be unique');
for (const airport of AIRPORTS) {
  assert.ok(Number.isFinite(airport.C.x) && Number.isFinite(airport.C.z), airport.id + ': airport coordinates must be finite');
  assert.ok(CITIES.some((city) => city.name === airport.city), airport.id + ': airport must reference a city');
}
for (const airline of AIRLINES) {
  assert.ok(Array.isArray(airline.fleet) && airline.fleet.length > 0, airline.id + ': airline must have a fleet');
  assert.ok(airline.fleet.length < Object.keys(TYPES).length, airline.id + ': airline must not operate every aircraft');
  for (const typeId of airline.fleet) assert.ok(TYPES[typeId], airline.id + ': unknown fleet type ' + typeId);
}
for (const [id, type] of Object.entries(TYPES)) {
  assert.equal(type.id, id, id + ': internal type ID must match its catalog key');
  if (type.baseId) assert.ok(TYPES[type.baseId], id + ': inherited geometry family must exist');
  assert.ok(AIRLINES.some((airline) => airline.fleet.includes(id)), id + ': aircraft must have at least one operator');
  const operators = liveriesFor(type);
  assert.ok(operators.length > 0, id + ': aircraft must have at least one selectable operator/livery');
  assert.ok(operators.every((airline) => airline.fleet.includes(id)), id + ': livery selector must respect assigned fleets');
  assert.deepEqual(fleetForAirline(operators[0].id).includes(id), true);
}
const cargoTypes = Object.entries(TYPES).filter(([, type]) => type.cargo);
assert.ok(cargoTypes.length >= 12, 'cargo and PAX expansion must include a substantial freighter fleet');
assert.ok(cargoTypes.some(([id]) => ['A21F','A30F','A332F','B738F','B752F','B744F','M11F'].includes(id)),
  'new cargo conversions must be present');

// The simulator's north axis is -Z. Geographic north, navigation bearings and
// the spherical renderer must all agree on that convention.
const northOneDegree = worldPoint(0, 1);
const southOneDegree = worldPoint(0, -1);
assert.ok(northOneDegree.z < 0, 'one degree north must be negative world Z');
assert.ok(southOneDegree.z > 0, 'one degree south must be positive world Z');
assert.ok(Math.abs(worldToLatLon(northOneDegree.x, northOneDegree.z).lat - Math.PI / 180) < 1e-10);
assert.ok(Math.abs(navigationBearing(worldPoint(0, 0), northOneDegree)) < 1e-7,
  'true north must match the simulator heading-zero direction');
assert.ok(Math.abs(navigationBearing(worldPoint(0, 0), southOneDegree) - 180) < 1e-7,
  'true south must match the simulator south axis');

// Exercise the actual shader hooks, not just the CPU projection helpers.
const sphericalScene = new THREE.Scene();
const sphericalRenderer = new SphericalWorld(sphericalScene);
assert.equal(sphericalScene.userData.sphericalWorld, sphericalRenderer,
  'world systems must be able to register newly streamed geometry with the spherical renderer');
const newlyStreamedTerrainMesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial());
sphericalRenderer.patchObject(newlyStreamedTerrainMesh);
assert.equal(newlyStreamedTerrainMesh.frustumCulled, false,
  'newly streamed geometry must bypass flat-space frustum culling after spherical projection');
const shaderProbe = new THREE.MeshStandardMaterial();
sphericalRenderer.patchBuiltinMaterial(shaderProbe);
const shaderSourceProbe = {
  uniforms: {},
  vertexShader: '#include <common>\\n#include <defaultnormal_vertex>\\n#include <project_vertex>',
  fragmentShader: '#include <common>',
};
shaderProbe.onBeforeCompile(shaderSourceProbe, {});
assert.ok(shaderSourceProbe.vertexShader.includes('vec4 skyEarthFlatPosition'),
  'spherical projection must replace the project_vertex include before chunk expansion');
assert.ok(shaderSourceProbe.vertexShader.includes('skyEarthToLocal'),
  'project_vertex replacement must call the spherical tangent-frame transform');
assert.ok(shaderSourceProbe.vertexShader.includes('uEarthOrigin'),
  'spherical projection must use the exact camera ECEF origin');
assert.ok(shaderSourceProbe.vertexShader.includes('skyEarthNormalToLocal'),
  'spherical projection must transform surface normals into the curved-world frame');
assert.ok(shaderSourceProbe.vertexShader.includes('uEarthAnchorToCamera * skyAnchorDelta'),
  'anchored local geometry must use the precomputed tangent-frame transform');
assert.ok(shaderSourceProbe.vertexShader.includes('uEarthNormalToCamera * skyFlatNormal'),
  'anchored local geometry must retain the curved-world normal transform');
assert.ok(!shaderSourceProbe.vertexShader.includes('#include <project_vertex>'),
  'project_vertex include must be replaced, not left in flat-world space');

const highLatitudeAirport = AIRPORTS.find((airport) =>
  Math.abs(worldToLatLon(airport.C.x, airport.C.z).lat) > 0.55);
assert.ok(highLatitudeAirport, 'a high-latitude airport is required for local projection regression coverage');
const localAirportAnchor = {
  x: highLatitudeAirport.C.x, y: highLatitudeAirport.elev, z: highLatitudeAirport.C.z,
};
sphericalRenderer.updateFrame(localAirportAnchor);
const localAirportFrame = sphericalRenderer.anchorFrameFor(localAirportAnchor, false);
const localAirportEastScale = 1 / mapEastScaleAt(localAirportAnchor.x, localAirportAnchor.z);
assert.ok(Math.abs(localAirportFrame.position.elements[0] - localAirportEastScale) < 1e-8,
  'airport geometry must use the local east/west map scale at high latitudes');

const remoteHighLatitude = { ...worldPoint(0, 75), y: 0 };
sphericalRenderer.updateFrame(remoteHighLatitude);
const remoteFrame = sphericalRenderer.anchorFrameFor(remoteHighLatitude, false);
const remoteEastScale = 1 / mapEastScaleAt(remoteHighLatitude.x, remoteHighLatitude.z);
assert.ok(remoteEastScale < 0.5, 'remote high latitudes must use geographic east/west scale');
assert.ok(Math.abs(remoteFrame.position.elements[0] - remoteEastScale) < 1e-8,
  'local anchors must smoothly return to geographic scale away from airports');

const terrainSource = await readFile(new URL('../src/world/terrain.js', import.meta.url), 'utf8');
assert.ok(terrainSource.includes('mesh.userData.earthAnchor = { x: x0 + size / 2, y: 0, z: z0 + size / 2 }'),
  'detailed terrain tiles must share the local projection metric with nearby airports');

for (const airport of AIRPORTS) {
  const samples = [airport.C];
  for (const runway of airport.runways) {
    const along = runway.len / 2 + 20, across = runway.width / 2 + 10;
    const U = { x: Math.sin(runway.hdg * Math.PI / 180), z: -Math.cos(runway.hdg * Math.PI / 180) };
    const V = { x: Math.sin((runway.hdg + 90) * Math.PI / 180), z: -Math.cos((runway.hdg + 90) * Math.PI / 180) };
    for (const a of [-along, along]) for (const v of [-across, across]) {
      samples.push({ x: runway.center.x + U.x * a + V.x * v, z: runway.center.z + U.z * a + V.z * v });
    }
  }
  for (const point of samples) {
    assert.ok(Math.abs(heightAt(point.x, point.z) - airport.elev) < 0.05,
      airport.id + ': runway/field terrain must be flattened to the airport reference elevation');
  }
}
assert.ok(shaderSourceProbe.vertexShader.includes('#include <defaultnormal_vertex>'),
  'the standard normal chunk must initialize normals before spherical correction');
assert.ok(shaderSourceProbe.vertexShader.indexOf('#include <defaultnormal_vertex>')
  < shaderSourceProbe.vertexShader.indexOf('vec3 skyFlatNormal'),
  'the spherical normal correction must run after the standard normal setup');

const cloudShaderProbe = new THREE.ShaderMaterial({
  vertexShader: '#include <common>\\nvoid main(){ vec4 p = modelViewMatrix * vec4(iPos.xyz, 1.0); vView = normalize(iPos.xyz - cameraPosition); gl_Position = projectionMatrix * p; }',
  fragmentShader: 'void main(){ gl_FragColor = vec4(1.0); }',
});
sphericalRenderer.patchCustomShader(cloudShaderProbe);
assert.ok(cloudShaderProbe.uniforms.uEarthOrigin?.value?.isVector3,
  'custom cloud shaders must receive the live camera ECEF origin');
assert.ok(cloudShaderProbe.uniforms.uEarthEast?.value?.isVector3
  && cloudShaderProbe.uniforms.uEarthUp?.value?.isVector3
  && cloudShaderProbe.uniforms.uEarthSouth?.value?.isVector3,
  'custom cloud shaders must receive the exact tangent-frame basis');
assert.ok(cloudShaderProbe.vertexShader.includes('skyEarthToLocal(iPos.xyz)'),
  'cloud billboards must use the same exact spherical projection');

const sourceLambert = new THREE.MeshLambertMaterial();
sphericalRenderer.patchBuiltinMaterial(sourceLambert);
const clonedLambert = sourceLambert.clone();
sphericalRenderer.patchBuiltinMaterial(clonedLambert);
const clonedUniforms = sphericalRenderer.uniformsFor(clonedLambert);
assert.equal(typeof clonedUniforms.uEarthLocalAnchor.value.set, 'function',
  'cloned materials must receive a fresh Vector3 earth anchor uniform');
sphericalRenderer.setDrawUniforms(clonedLambert,
  new THREE.Mesh(new THREE.BufferGeometry(), clonedLambert));

const standardMaterial = new THREE.MeshStandardMaterial();
sphericalRenderer.patchBuiltinMaterial(standardMaterial);
const standardShader = {
  uniforms: {},
  vertexShader: `#include <common>
    void main() {
      vec3 transformed = position;
      vec3 objectNormal = normal;
      vec3 transformedNormal = normalMatrix * objectNormal;
      transformedNormal = normalMatrix * transformedNormal;
      vec4 mvPosition = vec4(transformed, 1.0);
      mvPosition = modelViewMatrix * mvPosition;
      gl_Position = projectionMatrix * mvPosition;
    }`,
  fragmentShader: '#include <common>\\nvoid main() { }',
};
standardMaterial.onBeforeCompile(standardShader, null);
assert.ok(standardShader.vertexShader.includes('skyEarthToLocal'));
assert.ok(standardShader.vertexShader.includes('vSkyEarthLocalPosition = skyEarthLocalPosition'));
assert.ok(standardShader.vertexShader.includes('skyEarthNormalToLocal'));
assert.ok(standardShader.fragmentShader.includes('varying vec3 vSkyEarthLocalPosition'));
assert.ok(standardShader.vertexShader.includes('uEarthCameraRight'));
assert.ok(!standardShader.vertexShader.includes('transpose(viewMatrix)'), 'spherical normal transform must remain compatible with GLSL ES 1.00');

const cloudMaterial = new THREE.ShaderMaterial({
  uniforms: {},
  vertexShader: `#include <common>
    attribute vec4 iPos;
    varying vec3 vView;
    void main() {
      vec4 mvC = modelViewMatrix * vec4(iPos.xyz, 1.0);
      vView = normalize(iPos.xyz - cameraPosition);
      gl_Position = projectionMatrix * mvC;
    }`,
  fragmentShader: 'void main() { }',
});
sphericalRenderer.patchCustomShader(cloudMaterial);
assert.ok(cloudMaterial.vertexShader.includes('skyEarthToLocal(iPos.xyz)'));
assert.ok(cloudMaterial.vertexShader.includes('vView = normalize(skyEarthToLocal(iPos.xyz))'));

const pointMaterial = new THREE.ShaderMaterial({
  uniforms: {},
  vertexShader: `#include <common>
    attribute vec3 position;
    void main() {
      vec4 mv = modelViewMatrix * vec4(position,1.0);
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: 'void main() { }',
});
sphericalRenderer.patchCustomShader(pointMaterial);
assert.ok(pointMaterial.vertexShader.includes('skyEarthToLocal((modelMatrix * vec4(position, 1.0)).xyz)'));

const equatorEcef = flatToEcef({ x: 0, y: 0, z: 0 });
assert.ok(Math.abs(equatorEcef.x) < 1e-8 && Math.abs(equatorEcef.y) < 1e-8);
assert.ok(Math.abs(equatorEcef.z - EARTH_RADIUS) < 1e-6,
  'the equatorial sea-level origin must lie on the Earth sphere');
const tangentOrigin = { x: 0, y: 0, z: 0 };
const samePoint = flatToLocalTangent(tangentOrigin, tangentOrigin);
assert.ok(Math.hypot(samePoint.x, samePoint.y, samePoint.z) < 1e-8,
  'the render tangent frame must put its anchor at the origin');
const east100km = flatToLocalTangent({ x: 100000, y: 0, z: 0 }, tangentOrigin);
assert.ok(east100km.x > 99900 && east100km.x < 100000,
  '100 km east must stay near 100 km in the local tangent frame');
assert.ok(east100km.y < -770 && east100km.y > -800,
  '100 km east must visibly curve below the tangent plane');
const north100km = flatToLocalTangent({ x: 0, y: 0, z: -100000 }, tangentOrigin);
assert.ok(north100km.z < -99900 && north100km.y < -700,
  'northward travel must curve down onto the spherical surface');
const localAirfieldPoint = flatToLocalTangent({ x: 250, y: 12, z: -500 }, tangentOrigin);
assert.ok(Math.abs(localAirfieldPoint.x - 250) < 0.01);
assert.ok(Math.abs(localAirfieldPoint.z + 500) < 0.01);
assert.ok(Math.abs(localAirfieldPoint.y - 11.98) < 0.03,
  'short runway-region coordinates must retain their local tangent distances');

const quarterEarth = greatCircleDistance(worldPoint(0, 0), worldPoint(90, 0));
assert.ok(Math.abs(quarterEarth - Math.PI * EARTH_RADIUS / 2) < 1, 'equatorial quarter-circumference distance must be spherical');
const dateline = greatCircleDistance(worldPoint(179, 0), worldPoint(-179, 0));
assert.ok(dateline > 220000 && dateline < 225000, 'date-line distance must take the short route');
const midpoint = greatCircleInterpolate(worldPoint(0, 0), worldPoint(90, 0), 0.5);
assert.ok(Math.abs(worldToLatLon(midpoint.x, midpoint.z).lon - Math.PI / 4) < 1e-6);
const destination = greatCircleDestinationPoint(worldPoint(10, 40), 90, 100000);
assert.ok(Math.abs(greatCircleDistance(worldPoint(10, 40), destination) - 100000) < 0.1);
assert.ok(Math.abs(greatCircleInitialBearing(worldPoint(10, 40), destination) - 90) < 1e-5);
const longRoute = greatCircleWaypoints(worldPoint(-45, 22), worldPoint(128, -18), 500000);
assert.ok(longRoute.length > 10, 'ultra-long routes should receive intermediate great-circle fixes');
const routeLength = longRoute.reduce((sum, point, i) =>
  sum + greatCircleDistance(i ? longRoute[i - 1] : worldPoint(-45, 22), point), 0)
  + greatCircleDistance(longRoute[longRoute.length - 1], worldPoint(128, -18));
const directLength = greatCircleDistance(worldPoint(-45, 22), worldPoint(128, -18));
assert.ok(Math.abs(routeLength - directLength) < 2, 'great-circle waypoints must stay on the spherical route');

const localAirportA = { ...worldPoint(55, 50), local: true };
const localAirportB = { x: localAirportA.x + 50000, z: localAirportA.z + 20000, local: true };
assert.ok(Math.abs(navigationDistance(localAirportA, localAirportB) - Math.hypot(50000, 20000)) < 1e-6,
  'short airport-region legs must retain their local planar geometry');
assert.ok(Math.abs(navigationBearing(localAirportA, localAirportB)
  - ((Math.atan2(50000, -20000) * 180 / Math.PI + 360) % 360)) < 1e-8,
  'short airport-region bearings must match local runway coordinates');
const globalB = worldPoint(128, -18);
const dateLineLocalA = { ...worldPoint(179.9, 0), local: true };
const dateLineLocalB = { ...worldPoint(-179.9, 0), local: true };
assert.ok(Math.abs(navigationDistance(dateLineLocalA, dateLineLocalB) - 22239) < 100,
  'short local legs crossing the date line must use the wrapped local map distance');
const highLatitudeEnrouteA = worldPoint(55, 65), highLatitudeEnrouteB = worldPoint(57, 65);
assert.equal(navigationDistance(highLatitudeEnrouteA, highLatitudeEnrouteB),
  greatCircleDistance(highLatitudeEnrouteA, highLatitudeEnrouteB),
  'high-latitude enroute fixes must remain spherical even when close together');
assert.equal(navigationDistance(worldPoint(-45, 22), globalB),
  greatCircleDistance(worldPoint(-45, 22), globalB),
  'long-haul navigation must use spherical distances');
assert.equal(mapEastScaleAt(0, 0), 1, 'local runway and airport coordinates must remain flat');
assert.ok(mapEastScaleAt(worldPoint(80, 65).x, worldPoint(80, 65).z) > 2.2,
  'global eastward travel should use latitude projection away from airports');
assert.ok(Math.abs(wrapWorldX(Math.PI * 2 * EARTH_RADIUS + 1234) - 1234) < 1e-6);

assert.equal(AIRPORTS.find((airport) => airport.id === 'SIRR')?.approachFeature, 'mountain');
assert.equal(AIRPORTS.find((airport) => airport.id === 'SSPN')?.approachFeature, 'forest');
assert.equal(AIRPORTS.find((airport) => airport.id === 'SNOR')?.approachFeature, 'fjord');

console.log('Global world, great-circle navigation, airline fleets, aircraft expansion and airport coverage checks passed.');
console.log('Continents: ' + CONTINENTS.length + '; cities: ' + CITIES.length + '; airports: ' + AIRPORTS.length
  + '; aircraft: ' + Object.keys(TYPES).length + '; airlines/liveries: ' + AIRLINES.length + '; cargo: ' + cargoTypes.length + '.');
