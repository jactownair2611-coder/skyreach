// Airport layout loader: base layout + pier u-order and finite-bounds fixes.
const SRC = 'https://raw.githubusercontent.com/jactownair2611-coder/skyreach/def6f0ae6bfff0c9f91db2769b2731b44d8db242/src/world/airportLayout.js';

function injectFixes(code) {
  // Fix Y-arm piers: always u0 < u1
  code = code.replace(
    "for (const side of [-1, 1]) piers.push({ u0: side * 20, u1: side * (20 + arm), v0: Math.min(faceV - termSide * 30, faceV + termSide * 20), v1: Math.max(faceV - termSide * 30, faceV + termSide * 20), role: 'arm' });",
    `for (const side of [-1, 1]) {
      const ua = side * 20, ub = side * (20 + arm);
      piers.push({ u0: Math.min(ua, ub), u1: Math.max(ua, ub), v0: Math.min(faceV - termSide * 30, faceV + termSide * 20), v1: Math.max(faceV - termSide * 30, faceV + termSide * 20), role: 'arm' });
    }`
  );

  // Fix X-arm piers: always u0 < u1
  code = code.replace(
    `for (const side of [-1, 1]) {
      piers.push({ u0: side * 18, u1: side * (18 + arm), v0: Math.min(faceV - termSide * 25, faceV + termSide * 25), v1: Math.max(faceV - termSide * 25, faceV + termSide * 25), role: 'arm' });
      piers.push({ u0: side * 18, u1: side * (18 + arm * 0.65), v0: Math.min(faceV + termSide * depth, faceV + termSide * (depth + 40)), v1: Math.max(faceV + termSide * depth, faceV + termSide * (depth + 40)), role: 'landside' });
    }`,
    `for (const side of [-1, 1]) {
      const ua = side * 18, ub = side * (18 + arm), uc = side * (18 + arm * 0.65);
      piers.push({ u0: Math.min(ua, ub), u1: Math.max(ua, ub), v0: Math.min(faceV - termSide * 25, faceV + termSide * 25), v1: Math.max(faceV - termSide * 25, faceV + termSide * 25), role: 'arm' });
      piers.push({ u0: Math.min(ua, uc), u1: Math.max(ua, uc), v0: Math.min(faceV + termSide * depth, faceV + termSide * (depth + 40)), v1: Math.max(faceV + termSide * depth, faceV + termSide * (depth + 40)), role: 'landside' });
    }`
  );

  // Fix -Infinity bounds when an airport has no remote stands
  code = code.replace(
    'const remoteMinU = remoteN ? remoteCenterU - remoteN * remoteSpacing / 2 : -Infinity;',
    'const remoteMinU = remoteN ? remoteCenterU - remoteN * remoteSpacing / 2 : null;'
  );
  code = code.replace(
    'const bounds = { umin: Math.min(-L / 2 - 350, remoteMinU - 120), umax: Math.max(L / 2 + 350, cargoStart + cargoN * cargoSpacing + 120), vmin: Math.min(...allV) - 320, vmax: Math.max(...allV) + 320 };',
    `const bounds = { umin: -L / 2 - 350, umax: L / 2 + 350, vmin: Math.min(...allV) - 320, vmax: Math.max(...allV) + 320 };
  if (remoteMinU != null) { bounds.umin = Math.min(bounds.umin, remoteMinU - 120); bounds.umax = Math.max(bounds.umax, remoteCenterU + remoteN * remoteSpacing / 2 + 120); }
  if (cargoN) { bounds.umin = Math.min(bounds.umin, cargoStart - 120); bounds.umax = Math.max(bounds.umax, cargoStart + cargoN * cargoSpacing + 120); }`
  );

  return code;
}

async function load() {
  const res = await fetch(SRC);
  if (!res.ok) throw new Error('Failed to load airportLayout (' + res.status + ')');
  let code = await res.text();
  code = injectFixes(code);
  const base = new URL('./', import.meta.url).href;
  code = code.replace(/(from\s+|import\s+)(['"])(\.\/?[^'"]+)\2/g, (m, pref, q, path) => {
    try { return pref + q + new URL(path, base).href + q; } catch (e) { return m; }
  });
  return import(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
}

const mod = await load();
export const rwyNumber = mod.rwyNumber;
export const buildLayout = mod.buildLayout;
export const taxiPath = mod.taxiPath;
export const holdNodeForEnd = mod.holdNodeForEnd;
