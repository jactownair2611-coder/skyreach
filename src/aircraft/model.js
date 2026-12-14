// Loads the last known-good aircraft model, then injects engine pylon flex.
const SRC =
  'https://raw.githubusercontent.com/jactownair2611-coder/skyreach/11e9e73b8933b3f84ff605448da5f3e55d34dfb1/src/aircraft/model.js';

function injectEngineFlex(code) {
  // Stronger wing flex limit
  code = code.replace(
    'const maxFlex = Math.max(0.45, this.type.span * 0.07);\n      const targetFlex = clamp(st.wingFlex || 0, -maxFlex * 0.45, maxFlex);',
    'const maxFlex = Math.max(1.1, this.type.span * 0.16);\n      const targetFlex = clamp(st.wingFlex || 0, -maxFlex * 0.55, maxFlex);'
  );
  code = code.replace('const omega = 5.4;', 'const omega = 4.2;');

  // Remember base engine positions
  code = code.replace(
    'engines: info.engines.map((e) => ({ side: e.side, fan: e.fan && r(e.fan), prop: e.prop && r(e.prop), rev: e.rev && r(e.rev), blur: e.blur && r(e.blur), group: r(e.group) })),',
    'engines: info.engines.map((e) => ({ side: e.side, fan: e.fan && r(e.fan), prop: e.prop && r(e.prop), rev: e.rev && r(e.rev), blur: e.blur && r(e.blur), group: r(e.group), baseX: e.group.position.x, baseY: e.group.position.y, baseZ: e.group.position.z, wingMounted: Math.abs(e.group.position.z) > 0.8 })),'
  );

  // After flex is computed, move wing-mounted engines with the wing + thrust/turbulence lag
  const needle =
    'this.wingFlexCurrent = nextFlex;\n      flexNow = nextFlex;\n      // Avoid touching vertex buffers once the wing has settled at its current load.';
  const insert =
    'this.wingFlexCurrent = nextFlex;\n' +
    '      flexNow = nextFlex;\n' +
    '      if (this.parts && this.parts.engines) {\n' +
    '        const half = this.wingFlexHalfSpan || (this.type.span * 0.5);\n' +
    '        const flexRate = this.wingFlexVelocity || 0;\n' +
    '        for (let ei = 0; ei < this.parts.engines.length; ei++) {\n' +
    '          const eng = this.parts.engines[ei];\n' +
    '          if (!eng.group || !eng.wingMounted) continue;\n' +
    '          const w = wingFlexWeight(eng.baseZ, half);\n' +
    '          const slope = wingFlexWeightSlope(eng.baseZ, half);\n' +
    '          const n1 = (st.n1 && st.n1[ei]) || 0;\n' +
    '          const thrustDroop = (n1 / 100) * Math.min(0.14, half * 0.0045);\n' +
    '          const lag = flexRate * 0.045 * (0.35 + n1 / 140);\n' +
    '          eng.group.position.set(eng.baseX, eng.baseY + nextFlex * w - thrustDroop - lag, eng.baseZ);\n' +
    '          eng.group.rotation.x = nextFlex * slope * 0.85 + (n1 / 100) * 0.012;\n' +
    '        }\n' +
    '      }\n' +
    '      // Avoid touching vertex buffers once the wing has settled at its current load.';
  if (code.includes(needle)) code = code.replace(needle, insert);
  return code;
}

async function load() {
  const res = await fetch(SRC);
  if (!res.ok) throw new Error('Failed to load aircraft model (' + res.status + ')');
  let code = await res.text();
  code = injectEngineFlex(code);
  // Rewrite relative imports inside the fetched module to this folder
  const base = new URL('./', import.meta.url).href;
  code = code.replace(/(from\s+|import\s+)(['"])(\.\/?[^'"]+)\2/g, (m, pref, q, path) => {
    try { return pref + q + new URL(path, base).href + q; } catch (e) { return m; }
  });
  const blob = new Blob([code], { type: 'text/javascript' });
  return import(URL.createObjectURL(blob));
}

const mod = await load();
export const AircraftVisual = mod.AircraftVisual;
export const fuselageProfile = mod.fuselageProfile;
export const engineCount = mod.engineCount;
export const TYPES = mod.TYPES;
export const AIRLINES = mod.AIRLINES;
