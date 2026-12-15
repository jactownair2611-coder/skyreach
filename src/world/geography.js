// Geography loader: fetch last good continent data, then patch airport terminal variety.
const SRC = 'https://raw.githubusercontent.com/jactownair2611-coder/skyreach/9a629e1d4cd7d85057994535acb13f31a907e5fc/src/world/geography.js';

const OVERRIDES = {
  SPMI: { terminalShape: 'X', terminalSide: 1, midfieldTerminal: true, parallelOffsets: [1500, 3000] },
  SHBY: { terminalShape: 'piers', terminalSide: -1, midfieldTerminal: true, parallelOffset: 1650 },
  SNGT: { terminalShape: 'T', terminalSide: 1, midfieldTerminal: false, parallelOffset: 1500, hdg: 155 },
  SCDF: { terminalShape: 'Y', terminalSide: -1, hdg: 42 },
  SIRR: { terminalShape: 'T', terminalSide: 1, hdg: 128 },
  SLKS: { terminalShape: 'linear', terminalSide: -1, hdg: 168 },
  SWHV: { terminalShape: 'linear', terminalSide: 1, midfieldTerminal: false },
  SSPN: { terminalShape: 'linear', terminalSide: -1, hdg: 75 },
  SSRC: { terminalShape: 'T', terminalSide: 1, hdg: 18 },
  SCKY: { terminalShape: 'linear', terminalSide: 1, hdg: 150 },
  SRMS: { terminalShape: 'Y', terminalSide: -1, hdg: 142 },
  SBWT: { terminalShape: 'piers', terminalSide: 1, hdg: 95 },
  SASH: { terminalShape: 'linear', terminalSide: -1, hdg: 8 },
  SKPT: { terminalShape: 'T', terminalSide: 1, hdg: 200 },
  SHLD: { terminalShape: 'linear', terminalSide: 1, hdg: 55 },
  SEMR: { terminalShape: 'T', terminalSide: -1, midfieldTerminal: true, parallelOffset: 1400, hdg: 110 },
  SPMC: { terminalShape: 'linear', terminalSide: 1, parallelOffset: 1300, hdg: 25 },
  SHBE: { terminalShape: 'linear', terminalSide: -1, hdg: 175 },
  SNGA: { terminalShape: 'Y', terminalSide: 1, hdg: 60 },
  STRK: { terminalShape: 'linear', terminalSide: 1, hdg: 330 },
  SOLV: { terminalShape: 'linear', terminalSide: -1, hdg: 15 },
  SGLD: { terminalShape: 'piers', terminalSide: 1, midfieldTerminal: true, parallelOffset: 1500, hdg: 80 },
  SPLC: { terminalShape: 'T', terminalSide: -1, hdg: 190 },
  SAZL: { terminalShape: 'Y', terminalSide: 1, hdg: 120 },
  SMGO: { terminalShape: 'linear', terminalSide: -1, hdg: 165 },
  SHBS: { terminalShape: 'linear', terminalSide: 1 },
  SBRZ: { terminalShape: 'T', terminalSide: -1 },
  SORC: { terminalShape: 'linear', terminalSide: 1 },
  SSHL: { terminalShape: 'linear', terminalSide: -1 },
  STRT: { terminalShape: 'T', terminalSide: 1, midfieldTerminal: true, parallelOffset: 1450 },
  SCOC: { terminalShape: 'Y', terminalSide: -1 },
  SLGA: { terminalShape: 'linear', terminalSide: 1 },
  SPNA: { terminalShape: 'linear', terminalSide: -1 },
  SKAI: { terminalShape: 'T', terminalSide: 1 },
  SOLM: { terminalShape: 'X', terminalSide: -1, midfieldTerminal: true, parallelOffsets: [1550, 3100] },
  SPBR: { terminalShape: 'T', terminalSide: 1 },
  SVRD: { terminalShape: 'linear', terminalSide: -1 },
  SPLY: { terminalShape: 'piers', terminalSide: 1, midfieldTerminal: true, parallelOffset: 1400, hdg: 70 },
  SCAS: { terminalShape: 'linear', terminalSide: -1, hdg: 210 },
  SSVA: { terminalShape: 'linear', terminalSide: 1, hdg: 90 },
};

function patchSpecs(code) {
  for (const [id, ov] of Object.entries(OVERRIDES)) {
    const re = new RegExp(\"(\\{[^}]*id:\\s*'\" + id + \"'[^}]*)(})\", 'm');
    code = code.replace(re, (full, body, close) => {
      let b = body;
      for (const [k, v] of Object.entries(ov)) {
        const val = typeof v === 'string' ? \"'\" + v + \"'\" : Array.isArray(v) ? JSON.stringify(v) : String(v);
        const kr = new RegExp(k + '\\s*:\\s*[^,}+]+');
        if (kr.test(b)) b = b.replace(kr, k + ': ' + val);
        else b = b.replace(/\\s*$/, '') + ', ' + k + ': ' + val;
      }
      return b + close;
    });
  }
  return code;
}

async function load() {
  const res = await fetch(SRC);
  if (!res.ok) throw new Error('Failed to load geography (' + res.status + ')');
  let code = await res.text();
  code = patchSpecs(code);
  const base = new URL('./', import.meta.url).href;
  code = code.replace(/(from\\s+|import\\s+)(['\"])(\\.\/?[^'\"]+)\\2/g, (m, pref, q, path) => {
    try { return pref + q + new URL(path, base).href + q; } catch (e) { return m; }
  });
  const blob = new Blob([code], { type: 'text/javascript' });
  return import(URL.createObjectURL(blob));
}

const mod = await load();
export const MAP_HALF = mod.MAP_HALF;
export const AIRPORTS = mod.AIRPORTS;
export const CITIES = mod.CITIES;
export const heightAt = mod.heightAt;
export const surfaceAt = mod.surfaceAt;
export const airportLocal = mod.airportLocal;
export const rawHeight = mod.rawHeight;
// re-export anything else consumers may need
for (const k of Object.keys(mod)) {
  if (!(k in globalThis) && k !== 'default') {
    try { if (!(k in { MAP_HALF:1, AIRPORTS:1, CITIES:1, heightAt:1, surfaceAt:1, airportLocal:1, rawHeight:1 })) {
      // skip - static exports only for tree-shaking
    } } catch (e) {}
  }
}
export const RIVERS = mod.RIVERS;
export const LAKES = mod.LAKES;
export const COAST = mod.COAST;
export const BIOMES = mod.BIOMES;
