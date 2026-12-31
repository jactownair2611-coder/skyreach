import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cloudSunTransmission, cloudDiffuseTransmission, lunarPhase, lunarIllumination, SYNODIC_MONTH_DAYS, utcDayOfYear } from '../src/world/lighting.js';
import { isTropicalOcean, hurricaneBandField, rotationalWind, tornadoBirthRate, STRONG_TORNADO_CHANCE } from '../src/world/severeWeather.js';
import { advanceSurfaceWetness, advanceSurfaceWaterMm, surfaceWaterDepthMm, calculateSurfaceGrip } from '../src/world/surfacePhysics.js';

const drySurface = advanceSurfaceWetness(0.6, 0, 12, 120);
const lightRainSurface = advanceSurfaceWetness(0, 0.22, 8, 120);
const heavyRainSurface = advanceSurfaceWetness(0, 1, 8, 120);
assert.ok(drySurface < 0.6, 'wind and daylight gradually dry an exposed surface');
assert.ok(lightRainSurface > 0 && heavyRainSurface > lightRainSurface,
  'heavy rain wets the surface faster than light rain');
assert.equal(surfaceWaterDepthMm(0, 0), 0, 'a dry surface has no standing water');
const standingWater = advanceSurfaceWaterMm(0, 1, 8, 120);
const drainingWater = advanceSurfaceWaterMm(standingWater, 0, 8, 120);
assert.ok(standingWater > 1.5 && drainingWater > 0 && drainingWater < standingWater,
  'standing water accumulates during heavy rain and drains gradually after it stops');
assert.equal(surfaceWaterDepthMm(0.2, 0, 3.5), 3.5,
  'the visual and tire models can read persistent measured standing-water depth');
assert.ok(surfaceWaterDepthMm(0.96, 1) > 4,
  'saturated pavement can develop several millimetres of standing water');
const dryGrip = calculateSurfaceGrip('paved', 0, 0, 32).mu;
const wetGrip = calculateSurfaceGrip('paved', 0.96, 0, 32).mu;
const waterGrip = calculateSurfaceGrip('paved', 0.96, 6.5, 58).mu;
const wetGrassGrip = calculateSurfaceGrip('grass', 0.96, 0, 32).mu;
assert.ok(dryGrip > wetGrip && wetGrip > waterGrip,
  'wet pavement and high-speed standing water progressively reduce tire grip');
assert.ok(wetGrip > wetGrassGrip,
  'wet grass retains less tire grip than wet paved runway surfaces');

const clear = cloudSunTransmission(0, 0, 0);
const scattered = cloudSunTransmission(0.38, 0, 0);
const broken = cloudSunTransmission(0.65, 0, 0);
const overcast = cloudSunTransmission(0.92, 0, 0);
const rain = cloudSunTransmission(0.95, 0.9, 0);
const inCloud = cloudSunTransmission(0, 0, 1);

assert.equal(clear, 1, 'clear sky preserves direct sunlight');
assert.ok(clear > scattered && scattered > broken && broken > overcast,
  'direct sunlight falls as cloud cover increases');
assert.ok(overcast < 0.16, 'solid overcast strongly attenuates direct sunlight');
assert.ok(rain < overcast, 'heavy precipitation reduces direct sunlight further');
assert.ok(inCloud < clear, 'the aircraft receives reduced direct light inside a cloud');
assert.ok(cloudDiffuseTransmission(0.95) < cloudDiffuseTransmission(0.1),
  'diffuse sky illumination is softened under a solid cloud deck');

assert.equal(utcDayOfYear(new Date('2026-12-28T12:00:00Z')), 362,
  'calendar date converts to the correct day of year');

const newMoonDay = 6 + (18 * 60 + 14) / 1440;
const firstQuarter = lunarPhase(newMoonDay + SYNODIC_MONTH_DAYS * 0.25, 2000);
const fullMoon = lunarPhase(newMoonDay + SYNODIC_MONTH_DAYS * 0.5, 2000);
const lastQuarter = lunarPhase(newMoonDay + SYNODIC_MONTH_DAYS * 0.75, 2000);
assert.ok(lunarPhase(newMoonDay, 2000) < 0.0001, 'lunar phase is anchored to the January 2000 new moon');
assert.ok(Math.abs(firstQuarter - 0.25) < 0.002, 'waxing quarter occurs at one quarter of the synodic cycle');
assert.ok(Math.abs(fullMoon - 0.5) < 0.002, 'full moon occurs halfway through the synodic cycle');
assert.ok(Math.abs(lastQuarter - 0.75) < 0.002, 'waning quarter occurs three quarters through the synodic cycle');
assert.ok(lunarIllumination(0) < 0.001 && lunarIllumination(0.5) > 0.999,
  'new moon is dark and full moon is fully illuminated');
assert.ok(Math.abs(lunarIllumination(0.25) - 0.5) < 0.001 &&
  Math.abs(lunarIllumination(0.75) - 0.5) < 0.001,
  'quarter moons show half-disc illumination');

assert.ok(isTropicalOcean(740000, -18000, -35),
  'Fellia coastal waters also qualify for tropical systems');
assert.ok(isTropicalOcean(240000, 12000, -35),
  'hurricane candidates are restricted to the tropical ocean belt');
assert.ok(!isTropicalOcean(60000, 12000, -35),
  'hurricane candidates are not created outside the tropical belt');
assert.ok(!isTropicalOcean(240000, 12000, 120),
  'hurricane candidates cannot form over land');
const eye = hurricaneBandField(0, 0, 40000, 1.2);
const eyewall = hurricaneBandField(9200, 0, 40000, 1.2);
const farOutside = hurricaneBandField(62000, 0, 40000, 1.2);
assert.ok(eye.eye > 0.98 && eye.coverage < 0.02,
  'the hurricane has a relatively calm, clear central eye');
assert.ok(eyewall.eyewall > 0.6 && eyewall.coverage > 0.4,
  'the eyewall and spiral rain bands have a concentrated severe-weather region');
assert.equal(farOutside.coverage, 0, 'hurricane bands fade beyond the circulation');
const vortexPeak = rotationalWind(0, 400, 400, 1600, 1, 85, 1);
const vortexCore = rotationalWind(0, 0, 400, 1600, 1, 85, 1);
const vortexOutside = rotationalWind(0, 1800, 400, 1600, 1, 85, 1);
assert.ok(vortexPeak.speed > 80, 'cyclone winds peak around the eyewall/core radius');
assert.equal(vortexCore.speed, 0, 'the vortex centre does not use the maximum tangential wind');
assert.equal(vortexOutside.speed, 0, 'rotating winds fade outside the system radius');
assert.equal(tornadoBirthRate(2.0), 0, 'tornado development requires sufficient wind shear');
assert.ok(tornadoBirthRate(8.0) > 0 && tornadoBirthRate(8.0) < 0.00002,
  'tornado formation probability remains very low even in favourable shear');
assert.ok(STRONG_TORNADO_CHANCE < 0.03,
  'the strongest tornado events are substantially rarer than ordinary events');

const sky = readFileSync(new URL('../src/world/sky.js', import.meta.url), 'utf8');
const weather = readFileSync(new URL('../src/world/weather.js', import.meta.url), 'utf8');
const cockpit = readFileSync(new URL('../src/cockpit/cockpit.js', import.meta.url), 'utf8');
const flight = readFileSync(new URL('../src/sim/flight.js', import.meta.url), 'utf8');
const cities = readFileSync(new URL('../src/world/cities.js', import.meta.url), 'utf8');
const model = readFileSync(new URL('../src/aircraft/model.js', import.meta.url), 'utf8');
const visualSync = readFileSync(new URL('../src/sim/visualSync.js', import.meta.url), 'utf8');
const surfaceConditions = readFileSync(new URL('../src/world/surfaceConditions.js', import.meta.url), 'utf8');
const surfacePhysics = readFileSync(new URL('../src/world/surfacePhysics.js', import.meta.url), 'utf8');
const terrain = readFileSync(new URL('../src/world/terrain.js', import.meta.url), 'utf8');
const airportRenderer = readFileSync(new URL('../src/world/airports.js', import.meta.url), 'utf8');
const cityRenderer = readFileSync(new URL('../src/world/cities.js', import.meta.url), 'utf8');
const cityDrive = readFileSync(new URL('../src/world/cityDrive.js', import.meta.url), 'utf8');
const atc = readFileSync(new URL('../src/atc/atc.js', import.meta.url), 'utf8');
const autopilot = readFileSync(new URL('../src/sim/autopilot.js', import.meta.url), 'utf8');
const flightMap = readFileSync(new URL('../src/ui/flightMap.js', import.meta.url), 'utf8');


assert.ok(sky.includes('cloudSunTransmission(cover, precip, inCloud)'));
assert.ok(sky.includes('cloudDiffuseTransmission(cover)'));
assert.ok(weather.includes('const directSun = clamp((sky.sun?.intensity || 0) / 3.6, 0, 1);'),
  'cloud shading follows the attenuated direct sun');
assert.ok(weather.includes('const diffuseSky = clamp((sky.hemi?.intensity || 0) / 1.24, 0, 1);'));
assert.ok(sky.includes('export function moonPosition('),
  'date-based lunar position helper is defined');
assert.ok(sky.includes('this.moon.scale.setScalar(4200)'),
  'moon sprite uses a realistic apparent angular size');
assert.ok(!sky.includes('const shade = ctx.createRadialGradient'),
  'unlit lunar surface stays transparent rather than appearing as a dark disc');
assert.ok(sky.includes('moonPosition(hours, dayOfYear, year)'),
  'sky update uses the date-based lunar position');
assert.ok(sky.includes('moonIllumination: moon.illumination'));
assert.ok(cockpit.includes('const top = gs - 0.035, bottom = -0.84;'));
assert.ok(cockpit.includes('window.__skyreachWeatherSystem'));
assert.ok(cockpit.includes('this._updateWindshieldRain(dt, fm, ws)'));
assert.ok(cockpit.includes('Finish the current sweep and park'));
assert.ok(visualSync.includes('cloudCondensation * (0.42 + highAoA * 0.72)'),
  'wing condensation strengthens as the aircraft flies through cloud moisture');
assert.ok(weather.includes('window.__skyreachWeatherSystem = this'));
assert.ok(weather.includes('const MAX_CONVECTIVE_SYSTEMS = 18;'),
  'regional supercells have a bounded global count');
assert.ok(weather.includes('this.cloudShadowMesh = new THREE.InstancedMesh'),
  'moving cloud shadows use one batched instanced mesh');
assert.ok(weather.includes('this._updateCloudShadows(camPos, sky, dt)'));
assert.ok(weather.includes('this._updateTornadoVisual(camPos, dt)'));
assert.ok(weather.includes('this.hurricanes') && weather.includes('this.tornadoes'));
assert.ok(weather.includes('hurricaneBandField(') && weather.includes('rotationalWind('),
  'severe systems alter regional weather and wind fields');
assert.ok(weather.includes('Spiral high cloud bands orbit a rare tropical cyclone'));
assert.ok(weather.includes('tornadoBirthRate(storm.shear)'),
  'tornadoes require a mature storm and favourable wind shear');
assert.ok(weather.includes('this.r() < STRONG_TORNADO_CHANCE'),
  'the strongest tornado category uses an additional rarity gate');
assert.ok(model.includes('slot.light.parent !== visual.root || slot.target.parent !== visual.root'),
  'pooled spotlights are only reparented when assigned to a different aircraft');
assert.ok(model.includes('slot.light.parent === this.root'),
  'disposed aircraft release any spotlight still attached to their root');
assert.ok(model.includes('const AIRCRAFT_BEAM_LIMIT = 12;'),
  'actual aircraft forward beams are capped and shared by nearby traffic');
assert.ok(model.includes('this.flashLights = info.lights.filter'),
  'strobe and beacon sources feed the ground-light pool');
assert.ok(model.includes('createGroundPoolMesh(7)'),
  'landing, taxi, strobe and beacon projections use one instanced pool per aircraft');
assert.ok(!cockpit.includes('sightlineDrop'));
assert.ok(cockpit.includes('this.gsY = clamp((pW.y - this.E.y) * (0.6 / Math.max(dx, 0.7)) - 0.015, -0.32, -0.12);'),
  'original glareshield and autopilot dashboard position is restored');
assert.ok(surfaceConditions.includes('applyWetSurfaceMaterial') && surfacePhysics.includes('calculateSurfaceGrip'));
assert.ok(surfaceConditions.includes("from './surfacePhysics.js'"), 'rendering adapter delegates to the independently testable physics module');
assert.ok(weather.includes('surfacePhysics.js') && weather.includes('surfaceWetnessTexture'));
assert.ok(weather.includes('surfaceConditionsAt'), 'local surface conditions are exposed to wheel contacts');
assert.ok(flight.includes('calculateSurfaceGrip') && flight.includes('standingWaterDrag'),
  'wet grip and standing-water drag affect ground handling and runway performance');
assert.ok(terrain.includes('applyWetSurfaceMaterial'), 'terrain material receives the regional wetness map');
assert.ok(airportRenderer.includes('applyWetSurfaceMaterial(this.mats.asphalt') && airportRenderer.includes('this.mats.taxi'),
  'runway, taxiway and apron materials receive wet surface shading');
assert.ok(cityRenderer.includes('applyWetSurfaceMaterial(roadMat'), 'city roads receive wet surface shading');
assert.ok(atc.includes('ensurePlayer()') && atc.includes('Start or select an aircraft to open its ATC services'),
  'ATC rebinds to a live player aircraft and never leaves the panel blank');
assert.ok(autopilot.includes('resolveILS()') && autopilot.includes('this.route?.ils')
  && autopilot.includes("this.fmaMsg = 'LOC G/S ARMED';"),
  'LOC and APP can acquire the active flight-plan ILS and show armed feedback');
assert.ok(atc.includes('arrivalDescentGuidance(cur, dDest, altFt)')
  && atc.includes('descend now and maintain')
  && atc.includes('[P.ap, P.sim?.ap].find')
  && atc.includes('receiver.tuneILS(ils)'),
  'ATC tunes the selected runway ILS and issues progressive descent clearances');
assert.ok(cityDrive.includes('captureAircraftCameraState()') && cityDrive.includes('restoreAircraftCameraState()'),
  'car exit restores the saved aircraft camera parent and transform');
assert.ok(weather.includes('a *= 1.0 - smoothstep(0.76, 0.995, radial)'),
  'cloud billboard alpha fades to zero before the rectangular quad edge');
assert.ok(flightMap.includes('weatherEnabled') && flightMap.includes('drawWeatherLayer(weather)'),
  'world flight map offers a switchable regional weather overlay');
assert.ok(cities.includes('divided-highway-eastbound') && cities.includes('divided-highway-westbound'),
  'Stage 5 highways have separate one-way carriageways');
assert.ok(cities.includes('addHighwayBarrier') && cities.includes('divided-highway-central-barriers'),
  'divided highway has a visible central barrier');
assert.ok(cities.includes('curved-highway-entry-ramp') && cities.includes('curved-highway-exit-ramp')
  && cities.includes('highwayRamp'),
  'city highways connect through separate directional traffic ramps');
assert.ok(cities.includes('city-crosswalk-and-avenue-markings')
  && cities.includes('city-avenue-double-yellow-centerlines'),
  'Stage 5.3 adds painted city arterial markings and pedestrian crossings');
assert.ok(cities.includes('citySignalPhase') && cities.includes('citySignalAllows')
  && cities.includes('occupiedJunctions'),
  'Stage 5.3.2 runs coordinated traffic signals and protects occupied junctions');
assert.ok(cities.includes('cityTrafficTimeFactor') && cities.includes('busStopUntil'),
  'Stage 5.3.3 varies traffic by day/night and schedules bus-stop dwell');
assert.ok(cities.includes('city-multilevel-parking-garage')
  && cities.includes('directionSignBoardMesh'),
  'Stage 5.3.4 adds parking and directional road infrastructure');
assert.ok(cities.includes('city-traffic-signal-ground-light-spill')
  && cities.includes('this.signalGroundLights.visible = !far && night > 0.15'),
  'traffic signals add low-cost colored light spill and pavement reflections at night');
assert.ok(cities.includes('addUrbanTurnLaneArrows') && cities.includes('cityLaneFraction')
  && cities.includes('w: i % 5 === 0 ? 20 : 9'),
  'Stage 5.3.3 links dedicated three-way turn lanes to vehicle routing');

assert.ok(flight.includes('const pedalSteer = clamp(ctl.rud, -1, 1)'),
  'rudder pedals also command nose-wheel steering at low speed');
assert.ok(flight.includes('const steerTarget = clamp(ctl.tiller * maxSteer * DEG + pedalSteer'));
assert.ok(flight.includes('0.12 * s.rud * (profile.yawAuthority ?? 1)'),
  'rudder has stronger aerodynamic yaw authority');
assert.ok(cities.includes('classifyRoadTurn(item.path, item.end, other.path, other.end)')
  && cities.includes('laneFractionOut = cityLaneFraction(other.path')
  && cities.includes('laneFractionOut\n          )'),
  'road intersections prebuild turn-aware connectors with a separate outbound lane');
assert.ok(cities.includes('cityTrafficTimeFactor(night)')
  && cities.includes('cityTrafficDemand(this.nearLen, this.limit, 28 / trafficFactor)'),
  'city road traffic density changes with the day/night cycle');
console.log('Weather, wet surface accumulation, runway grip, cockpit, ground steering and traffic checks passed.');
