// AI traffic loader with stronger final approach centreline tracking.
const SRC = 'https://raw.githubusercontent.com/jactownair2611-coder/skyreach/9a629e1d4cd7d85057994535acb13f31a907e5fc/src/ai/traffic.js';

function injectCenterline(code) {
  const old = "const interceptAngle = Math.atan2(cross, Math.max(900, along)) * RAD;\n      tgtHdg = wrap360(e.hdg - clamp(interceptAngle * (along < 3000 ? 1.45 : 1.25), -28, 28));\n      maxBank = hRw < 60 ? 4 : hRw < 300 ? 12 : 25;";
  const neu = "const interceptAngle = Math.atan2(cross, Math.max(600, along)) * RAD;\n      const xtkGain = along < 2500 ? 0.085 : along < 6000 ? 0.055 : 0.028;\n      const xtkCorr = clamp(cross * xtkGain, along < 2000 ? -18 : -12, along < 2000 ? 18 : 12);\n      const angCorr = clamp(interceptAngle * (along < 3000 ? 1.8 : 1.35), -32, 32);\n      tgtHdg = wrap360(e.hdg - clamp(angCorr + xtkCorr, -35, 35));\n      if (along < 1800) {\n        const snap = clamp(cross * 0.12, -22, 22);\n        tgtHdg = wrap360(e.hdg - snap);\n      }\n      maxBank = hRw < 60 ? 6 : hRw < 300 ? 16 : 28;";
  if (code.includes(old)) code = code.replace(old, neu);
  return code;
}

async function load() {
  const res = await fetch(SRC);
  if (!res.ok) throw new Error('Failed to load traffic (' + res.status + ')');
  let code = await res.text();
  code = injectCenterline(code);
  const base = new URL('./', import.meta.url).href;
  code = code.replace(/(from\s+|import\s+)(['"])(\.\/?[^'"]+)\2/g, (m, pref, q, path) => {
    try { return pref + q + new URL(path, base).href + q; } catch (e) { return m; }
  });
  return import(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
}

const mod = await load();
export const Traffic = mod.Traffic;
export default mod.default;
