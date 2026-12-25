import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { QUALITY, detectTier } from '../src/core/quality.js';

assert.equal(QUALITY.length, 4, 'all four graphics presets should be present');
assert.equal(QUALITY[0].name, 'Performance');
assert.equal(QUALITY[0].pr, 0.55);
assert.equal(QUALITY[0].prMin, 0.35);
assert.equal(QUALITY[0].shadows, false);
assert.equal(QUALITY[0].aiMaxFlights?.[0], 0);

function withDevice(gpu, userAgent = 'Windows', deviceMemory = 16, hardwareConcurrency = 8) {
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { userAgent, deviceMemory, hardwareConcurrency }
  });
  return detectTier(gpu);
}

assert.equal(withDevice('Intel UHD Graphics'), 0);
assert.equal(withDevice('SwiftShader'), 0);
assert.equal(withDevice('unknown GPU', 'CrOS x86_64'), 0);
assert.equal(withDevice('unknown GPU', 'Windows', 4, 4), 0);
assert.equal(withDevice('NVIDIA GeForce GTX 1650'), 2);
assert.equal(withDevice('NVIDIA GeForce RTX 4070'), 3);

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
assert.match(html, /<select id="mTraffic"><option value="0" selected>Off/);
assert.match(html, /<select id="mGfx">[\s\S]*?<option value="0" selected>Performance/);
assert.doesNotMatch(html, /globe/i, 'globe picker should not return to the menu');
assert.doesNotMatch(main, /GlobeMap|globe/i, 'main runtime should not load the globe picker');

console.log('Pre-globe laptop performance baseline checks passed.');