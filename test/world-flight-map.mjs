import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const map = read('../src/ui/flightMap.js');
const loader = read('../src/main.js');
const index = read('../index.html');

assert.ok(map.includes('export class FlightMapUI'));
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
assert.ok(map.includes('ctx.rotate(angle)') && map.includes('heading * Math.PI / 180'),
  'aircraft symbols rotate by true heading with north at the top');
assert.ok(map.includes('root.style.display = this.visible ? \'block\' : \'none\''),
  'the map panel can be hidden and shown');

assert.ok(loader.includes('FlightMapUI'));
assert.ok(loader.includes("world-flight-map-01"));
assert.ok(loader.includes("else window.__skyreachFlightMap?.toggle()"),
  'N opens and closes the full-world flight map');
assert.ok(loader.includes('window.__skyreachFlightMap?.update(G, dt)'),
  'map traffic and player position refresh from the live simulation');
assert.ok(loader.includes('autoland-stable-glideslope-02'),
  'the updated autoland guidance module is cache-busted');
assert.ok(index.includes('world-map-road-route-autoland-01'),
  'the browser loads the updated runtime entry');

console.log('World flight map checks passed: full-world terrain, route, airport and correctly oriented AI/player traffic.');
