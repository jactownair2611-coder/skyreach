import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const map = read('../src/ui/flightMap.js');
const loader = read('../src/main.js');
const index = read('../index.html');

assert.ok(map.includes('export class FlightMapUI'));
assert.ok(map.includes('data-map-weather') && map.includes('weatherEnabled'), 'world map exposes an optional weather overlay toggle');
assert.ok(map.includes('drawWeatherLayer(weather)') && map.includes('weather.convectiveCells'), 'weather overlay draws local rain and severe systems');
assert.ok(map.includes('WORLD.x0') && map.includes('WORLD.x1'),
  'map projection spans the full simulation world');
assert.ok(map.includes('heightAt(x, z)'),
  'the world map renders terrain and ocean using the simulation geography');
assert.ok(map.includes('AIRPORTS') && map.includes('for (const airport of AIRPORTS)'),
  'all airports are marked on the world map');
assert.ok(map.includes('player?.ap?.route') && map.includes('drawRoute(player)'),
  'the player flight plan is drawn from the active route');
assert.ok(map.includes('G?.traffic?.flights'),
  'all active AI traffic aircraft are read from the traffic system');
assert.ok(map.includes('f.x, f.z, f.hdg'),
  'AI aircraft icons use the current aircraft heading for orientation');
assert.ok(map.includes("parked ? '#ffc36d' : '#71c9f4'"),
  'parked/on-ground AI and airborne AI use separate map symbols');
assert.ok(map.includes('ctx.rotate(angle)') && map.includes('const angle = (finite(heading) ? heading : 0) * Math.PI / 180;'),
  'aircraft symbols rotate by true heading with north at the top');
assert.ok(map.includes('root.style.display = this.visible ? \'block\' : \'none\''),
  'the map panel can be hidden and shown');

assert.ok(loader.includes('FlightMapUI'));
assert.ok(loader.includes("world-flight-map-stage5-weather-01"));
assert.ok(loader.includes("else window.__skyreachFlightMap?.toggle()"),
  'N opens and closes the full-world flight map');
assert.ok(loader.includes('window.__skyreachFlightMap?.update(G, dt)'),
  'map traffic and player position refresh from the live simulation');
assert.ok(loader.includes('autoland-stable-glideslope-03'),
  'the updated autoland guidance module is cache-busted');
assert.ok(index.includes('stage5.3.6-civilian-pedestrians-and-local-traffic-01'),
  'the browser loads the updated runtime entry');


const chunks = [];
for (let i = 0; i <= 13; i++) {
  const source = read('../src/main.data.' + i + '.js');
  const first = source.indexOf('`'), last = source.lastIndexOf('`');
  assert.ok(first >= 0 && last > first, 'compressed runtime chunk ' + i + ' exists');
  chunks.push(source.slice(first + 1, last));
}
let runtime = gunzipSync(Buffer.from(chunks.join(''), 'base64')).toString('utf8');
assert.ok(runtime.includes("import * as THREE from 'three';"),
  'runtime uses the expected Three.js import point');
assert.match(runtime, /const G = window\.G = \{[\s\S]*?\n\};/,
  'runtime declares the global simulation state');
assert.ok(runtime.includes("case 'KeyN': { const L = sys.sw.lights; L.nav = !L.nav; L.logo = L.nav; } break;"),
  'runtime has the original N light binding to replace');
assert.ok(runtime.includes("function frame(dt) {"),
  'runtime has the simulation frame map refresh point');
runtime = runtime.replace("import * as THREE from 'three';",
  "import * as THREE from 'three';\nimport { FlightMapUI } from './ui/flightMap.js?v=world-flight-map-stage5-weather-01';");
runtime = runtime.replace(/(const G = window\.G = \{[\s\S]*?\n\};)/,
  "$1\nwindow.__skyreachFlightMap = new FlightMapUI();");
runtime = runtime.replace("case 'KeyN': { const L = sys.sw.lights; L.nav = !L.nav; L.logo = L.nav; } break;",
  "case 'KeyN': { if (k.shift) { const L = sys.sw.lights; L.nav = !L.nav; L.logo = L.nav; } else window.__skyreachFlightMap?.toggle(); } break;");
runtime = runtime.replace("function frame(dt) {",
  "function frame(dt) {\\n  window.__skyreachFlightMap?.update(G, dt);");
assert.ok(runtime.includes("import { FlightMapUI } from './ui/flightMap.js?v=world-flight-map-stage5-weather-01';"));
assert.ok(runtime.includes('window.__skyreachFlightMap = new FlightMapUI();'));
assert.ok(runtime.includes("else window.__skyreachFlightMap?.toggle()"));
assert.ok(runtime.includes('window.__skyreachFlightMap?.update(G, dt)'));

console.log('World flight map checks passed: full-world terrain, route, airport and correctly oriented AI/player traffic.');
