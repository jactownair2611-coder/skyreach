import assert from 'node:assert/strict';
import { QUALITY, detectTier } from '../src/core/quality.js';

assert.equal(QUALITY.length, 4, 'four graphics tiers should be available');
assert.equal(QUALITY[0].name, 'Performance');
assert.equal(QUALITY[0].pr, 0.50);
assert.equal(QUALITY[0].prMin, 0.28);
assert.equal(QUALITY[0].shadows, false);
assert.equal(QUALITY[0].cloudClusters, 8);

function tierFor(gpu, userAgent = 'Windows', deviceMemory = 16, hardwareConcurrency = 8) {
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { userAgent, deviceMemory, hardwareConcurrency }
  });
  return detectTier(gpu);
}

assert.equal(tierFor('Intel UHD Graphics'), 0, 'integrated Intel graphics should use Performance');
assert.equal(tierFor('AMD Radeon(TM) Graphics'), 0, 'integrated AMD graphics should use Performance');
assert.equal(tierFor('SwiftShader'), 0, 'software rendering should use Performance');
assert.equal(tierFor('unknown GPU', 'CrOS x86_64', 8, 8), 0, 'Chromebooks should use Performance');
assert.equal(tierFor('unknown GPU', 'Windows', 4, 4), 0, 'low-resource devices should use Performance');
assert.equal(tierFor('NVIDIA GeForce RTX 4070', 'Windows', 8, 4), 3, 'high-end discrete GPUs should be detected before low-memory hints');
assert.equal(tierFor('NVIDIA GeForce GTX 1650', 'Windows', 4, 4), 2, 'discrete GPUs should not be locked to Performance');
assert.equal(tierFor('unknown GPU', 'Windows', 16, 8), 1, 'unknown capable systems should default to Balanced');

console.log('Laptop graphics preset and GPU detection checks passed.');