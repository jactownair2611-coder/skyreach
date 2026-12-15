// Airports renderer loader with multi-pier terminal support.
const SRC = 'https://raw.githubusercontent.com/jactownair2611-coder/skyreach/9a629e1d4cd7d85057994535acb13f31a907e5fc/src/world/airports.js';

function injectPiers(code) {
  const old = "const t = ap.terminal;\n    this.addBuilding(g, ap, t.u0, t.u1, t.v0, t.v1, t.height, 'terminal');";
  const neu = "const t = ap.terminal;\n    if (t.piers && t.piers.length) {\n      for (const pier of t.piers) {\n        this.addBuilding(g, ap, pier.u0, pier.u1, pier.v0, pier.v1, t.height * (pier.role === 'main' || pier.role === 'core' ? 1 : 0.82), 'terminal');\n      }\n    } else {\n      this.addBuilding(g, ap, t.u0, t.u1, t.v0, t.v1, t.height, 'terminal');\n    }";
  if (code.includes(old)) code = code.replace(old, neu);
  return code;
}

async function load() {
  const res = await fetch(SRC);
  if (!res.ok) throw new Error('Failed to load airports renderer (' + res.status + ')');
  let code = await res.text();
  code = injectPiers(code);
  const base = new URL('./', import.meta.url).href;
  code = code.replace(/(from\s+|import\s+)(['"])(\.\/?[^'"]+)\2/g, (m, pref, q, path) => {
    try { return pref + q + new URL(path, base).href + q; } catch (e) { return m; }
  });
  return import(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
}

const mod = await load();
export const AirportLayer = mod.AirportLayer;
export default mod.default;
for (const k of Object.keys(mod)) {
  // no-op: named exports above cover the public API
}
