// AI traffic loader with stronger final approach centreline tracking.
const SRC = 'https://raw.githubusercontent.com/jactownair2611-coder/skyreach/9a629e1d4cd7d85057994535acb13f31a907e5fc/src/ai/traffic.js';

function injectCenterline(code) {
  const old = "const interceptAngle = Math.atan2(cross, Math.max(900, along)) * RAD;\n      tgtHdg = wrap360(e.hdg - clamp(interceptAngle * (along < 3000 ? 1.45 : 1.25), -28, 28));\n      maxBank = hRw < 60 ? 4 : hRw < 300 ? 12 : 25;";
  const neu = "const interceptAngle = Math.atan2(cross, Math.max(600, Math.abs(along))) * RAD;\n      const xtkGain = along < 2500 ? 0.09 : along < 6000 ? 0.055 : 0.028;\n      const xtkCorr = clamp(cross * xtkGain, along < 2000 ? -20 : -12, along < 2000 ? 20 : 12);\n      const angCorr = clamp(interceptAngle * (along < 3000 ? 1.85 : 1.35), -34, 34);\n      tgtHdg = wrap360(e.hdg - clamp(angCorr + xtkCorr, -36, 36));\n      // Hard centreline capture on short final only (still airborne, still approaching).\n      if (along > 80 && along < 1800 && hRw > 8) {\n        const snap = clamp(cross * 0.14, -24, 24);\n        tgtHdg = wrap360(e.hdg - snap);\n      }\n      maxBank = hRw < 60 ? 6 : hRw < 300 ? 16 : 28;";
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
