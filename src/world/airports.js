// Airports renderer loader: multi-pier terminals + signed apron/hangar fixes.
const SRC = 'https://raw.githubusercontent.com/jactownair2611-coder/skyreach/9a629e1d4cd7d85057994535acb13f31a907e5fc/src/world/airports.js';

function injectFixes(code) {
  // Multi-pier terminal buildings
  const oldTerm = "const t = ap.terminal;\n    this.addBuilding(g, ap, t.u0, t.u1, t.v0, t.v1, t.height, 'terminal');";
  const neuTerm = "const t = ap.terminal;\n    if (t.piers && t.piers.length) {\n      for (const pier of t.piers) {\n        this.addBuilding(g, ap, pier.u0, pier.u1, pier.v0, pier.v1, t.height * (pier.role === 'main' || pier.role === 'core' ? 1 : 0.82), 'terminal');\n      }\n    } else {\n      this.addBuilding(g, ap, t.u0, t.u1, t.v0, t.v1, t.height, 'terminal');\n    }";
  if (code.includes(oldTerm)) code = code.replace(oldTerm, neuTerm);

  // Apron slabs must use absolute depth for either terminal side
  const oldApron = `const v0 = ap.twyOff + 14;\n      const v1 = zone.faceOff + 2;\n      const p = W((umin + umax) / 2, (v0 + v1) / 2);\n      conc.quad(p.x, p.z, E + 0.09, ap.H, umax - umin, v1 - v0, 20);\n      // Service-road markings sit behind each stand row, not across the whole airport.\n      for (let k = -1; k <= 1; k += 2) {\n        const q = W((umin + umax) / 2, zone.faceOff - 6 + k * 4);\n        white.quad(q.x, q.z, E + 0.15, ap.H, umax - umin, 0.25);\n      }`;
  const neuApron = `const vLo = Math.min(zone.laneOff ?? ap.laneOff, zone.faceOff) - 10;\n      const vHi = Math.max(zone.laneOff ?? ap.laneOff, zone.faceOff) + 8;\n      const p = W((umin + umax) / 2, (vLo + vHi) / 2);\n      conc.quad(p.x, p.z, E + 0.09, ap.H, umax - umin, Math.abs(vHi - vLo), 20);\n      // Service-road markings sit on the landside of the terminal face.\n      const landDir = Math.sign((zone.faceOff) - (zone.laneOff ?? ap.laneOff)) || 1;\n      for (let k = -1; k <= 1; k += 2) {\n        const q = W((umin + umax) / 2, zone.faceOff + landDir * (8 + k * 4));\n        white.quad(q.x, q.z, E + 0.15, ap.H, umax - umin, 0.25);\n      }`;
  if (code.includes(oldApron)) code = code.replace(oldApron, neuApron);

  // Hangars + fuel on landside of terminal, not faceOff+30 (breaks for negative sides)
  const oldHang = "for (let k = 0; k < (hub ? 3 : 1); k++) this.addHangar(g, ap, hgU + k * 95, ap.faceOff + 30, hub ? 85 : 55);";
  const neuHang = "const landSide = Math.sign(ap.faceOff - (ap.laneOff || 0)) || 1;\n    for (let k = 0; k < (hub ? 3 : 1); k++) this.addHangar(g, ap, hgU + k * 95, ap.faceOff + landSide * 40, hub ? 85 : 55);";
  if (code.includes(oldHang)) code = code.replace(oldHang, neuHang);

  const oldFuel = "const p = W(hgU - 140 + (k % 2) * 30, ap.faceOff + 60 + Math.floor(k / 2) * 30);";
  const neuFuel = "const p = W(hgU - 140 + (k % 2) * 30, ap.faceOff + (Math.sign(ap.faceOff - (ap.laneOff || 0)) || 1) * (60 + Math.floor(k / 2) * 30));";
  if (code.includes(oldFuel)) code = code.replace(oldFuel, neuFuel);

  return code;
}

async function load() {
  const res = await fetch(SRC);
  if (!res.ok) throw new Error('Failed to load airports renderer (' + res.status + ')');
  let code = await res.text();
  code = injectFixes(code);
  const base = new URL('./', import.meta.url).href;
  code = code.replace(/(from\s+|import\s+)(['"])(\.\/?[^'"]+)\2/g, (m, pref, q, path) => {
    try { return pref + q + new URL(path, base).href + q; } catch (e) { return m; }
  });
  return import(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
}

const mod = await load();
export const Airports = mod.Airports;
