import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Terrain } from '../src/world/terrain.js';

// Exercise Terrain.warm without constructing a renderer or allocating terrain tiles.
const terrain = Object.create(Terrain.prototype);
const position = { x: 1200, y: 800, z: -3400 };
let calls = 0;
let receivedBudget = 0;
terrain.update = (pos, budget) => {
  assert.equal(pos, position);
  calls++;
  receivedBudget = budget;
  return 17;
};

assert.equal(terrain.warm(position, 2500), 17);
assert.equal(calls, 1, 'warm() must make one incremental pass, never spin in a loop');
assert.ok(receivedBudget >= 1 && receivedBudget <= 12, 'warm() must cap work to a small frame-sized budget');

const main = await readFile(new URL('../src/main.js', import.meta.url), 'utf8');
assert.doesNotMatch(main, /G\\.terrain\\.warm/, 'Start Flight must not synchronously pre-build terrain');

console.log('Startup regression passed: terrain warming is bounded and Start Flight does not block on it.');
