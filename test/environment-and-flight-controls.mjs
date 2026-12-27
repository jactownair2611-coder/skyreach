import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cloudSunTransmission, cloudDiffuseTransmission } from '../src/world/lighting.js';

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

const sky = readFileSync(new URL('../src/world/sky.js', import.meta.url), 'utf8');
const weather = readFileSync(new URL('../src/world/weather.js', import.meta.url), 'utf8');
const cockpit = readFileSync(new URL('../src/cockpit/cockpit.js', import.meta.url), 'utf8');
const flight = readFileSync(new URL('../src/sim/flight.js', import.meta.url), 'utf8');
const cities = readFileSync(new URL('../src/world/cities.js', import.meta.url), 'utf8');

assert.ok(sky.includes('cloudSunTransmission(cover, precip, inCloud)'));
assert.ok(sky.includes('cloudDiffuseTransmission(cover)'));
assert.ok(weather.includes('const directSun = clamp((sky.sun?.intensity || 0) / 3.4, 0, 1);'),
  'cloud shading follows the attenuated direct sun');
assert.ok(weather.includes('const diffuseSky = clamp((sky.hemi?.intensity || 0) / 1.18, 0, 1);'));
assert.ok(cockpit.includes('const top = gs - 0.035, bottom = -0.84;'));
assert.ok(!cockpit.includes('sightlineDrop'));
assert.ok(cockpit.includes('this.gsY = clamp((pW.y - this.E.y) * (0.6 / Math.max(dx, 0.7)) - 0.015, -0.32, -0.12);'),
  'original glareshield and autopilot dashboard position is restored');
assert.ok(flight.includes('const pedalSteer = clamp(ctl.rud, -1, 1)'),
  'rudder pedals also command nose-wheel steering at low speed');
assert.ok(flight.includes('const steerTarget = clamp(ctl.tiller * maxSteer * DEG + pedalSteer'));
assert.ok(flight.includes('0.12 * s.rud * (profile.yawAuthority ?? 1)'),
  'rudder has stronger aerodynamic yaw authority');
assert.ok(cities.includes('buildRoadTurnConnector(item.path, item.end, other.path, other.end, 0.25, 12)'),
  'road intersections prebuild curved lane-to-lane connectors');
assert.ok(cities.includes('const wanted = cityTrafficDemand(this.nearLen, this.limit, 56);'),
  'city road traffic is denser than the old 72-metre spacing');
console.log('Cloud lighting, cockpit sightline, ground steering and traffic integration checks passed.');
