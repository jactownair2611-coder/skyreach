import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TYPES } from '../src/aircraft/types.js';

const model = readFileSync(new URL('../src/aircraft/model.js', import.meta.url), 'utf8');
const loader = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

assert.ok(model.includes("sharklet: { r: 0.55, cant: 8, h: t.wingtipH, sw: 38, ct: 0.42 }"));
assert.ok(model.includes("blended: { r: 1.0, cant: 18, h: t.wingtipH, sw: 42, ct: 0.3 }"));
assert.ok(model.includes("scimitar: { r: 0.22, cant: 14, h: t.wingtipH, sw: 50, ct: 0.2 }"));
assert.ok(model.includes("function wingtipLowerStations(t, tip, side)"));
assert.ok(model.includes("if (type === 'raked' || type === 'raked787')"));
assert.ok(model.includes("const extra = Number.isFinite(t.rakedSweepDeg)"));
assert.ok(!model.includes("a321neoSharkletStations"));
assert.ok(!model.includes("A321NEO_SHARKLET_DIMENSIONS"));
assert.equal(TYPES.A20N.wingtip, 'sharklet');
assert.equal(TYPES.A21N.wingtip, 'sharklet');
assert.equal(TYPES.B738.wingtip, 'blended');
assert.equal(TYPES.B38M.wingtip, 'scimitar');
assert.equal(TYPES.A333.wingtip, 'a330');
assert.equal(TYPES.A359.wingtip, 'raked');
assert.equal(TYPES.A35K.wingtip, 'raked');
assert.equal(TYPES.B789.wingtip, 'raked787');
assert.equal(TYPES.MD82.wingtip, 'none');
assert.ok(loader.includes('wingtips-original-01'));
assert.ok(index.includes('wingtips-original-01'));
console.log('Wingtip restore tests passed: legacy vertical profiles restored, raked tips preserved.');
