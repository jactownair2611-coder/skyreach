// Skyreach main — fully local, no CDN
import { P0 } from './main.data.0.js';
import { P1 } from './main.data.1.js';
import { P2 } from './main.data.2.js';
import { P3 } from './main.data.3.js';
import { P4 } from './main.data.4.js';
import { P5 } from './main.data.5.js';
import { P6 } from './main.data.6.js';
import { P7 } from './main.data.7.js';
import { P8 } from './main.data.8.js';
import { P9 } from './main.data.9.js';
import { P10 } from './main.data.10.js';
import { P11 } from './main.data.11.js';
import { P12 } from './main.data.12.js';
import { P13 } from './main.data.13.js';

const B64 = (P0 + P1 + P2 + P3 + P4 + P5 + P6 + P7 + P8 + P9 + P10 + P11 + P12 + P13).replace(/\s+/g, '');

async function start() {
  const show = (m) => {
    const t = document.getElementById('loadText');
    if (t && !window.__skyStarted) {
      t.textContent = m; t.style.color = '#ffb4a8'; t.style.whiteSpace = 'pre-wrap';
    }
  };
  try {
    const bin = atob(B64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    if (typeof DecompressionStream === 'undefined') throw new Error('Browser too old (no DecompressionStream)');
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    let code = await new Response(stream).text();
    code = code.replace("import * as THREE from 'three';",
      "import * as THREE from 'three';\nimport { FlightMapUI } from './ui/flightMap.js?v=world-flight-map-player-scope-fix-06';");
    // Force the updated A321neo geometry module to bypass any cached pre-fix copy.
    code = code.replace(/(\.\/aircraft\/model\.js\?v=)[^'"]+/, (match, prefix) => prefix + 'wingtip-pipeline-refresh-20270101-01');
    // Refresh the airline registry so the picker sees newly added carriers.
    code = code.replace(/(\.\/aircraft\/types\.js)(?:\?v=[^'\"]*)?/g, '$1?v=xj1-aircraft-registry-01');

    // Refresh changed simulation modules as one coherent runtime set.
    code = code.replace(/(\.\/world\/cities\.js)(?:\?v=[^'"]*)?/g, '$1?v=city-traffic-flow-night-drive-07');
    code = code.replace(/(\.\/core\/input\.js)(?:\?v=[^'"]*)?/g, '$1?v=city-ground-input-02');
    code = code.replace(/(\.\/world\/geography\.js)(?:\?v=[^'"]*)?/g, '$1?v=airport-terminal-profiles-08');
    code = code.replace(/(\.\/world\/airportLayout\.js)(?:\?v=[^'"]*)?/g, '$1?v=airport-apron-spacing-16');
    code = code.replace(/(\.\/world\/airports\.js)(?:\?v=[^'"]*)?/g, '$1?v=airport-terminal-models-03');
    code = code.replace(/(\.\/world\/terrain\.js)(?:\?v=[^'"]*)?/g, '$1?v=terrain-wet-ground-01');
    code = code.replace(/(\.\/ground\/ground\.js)(?:\?v=[^'"]*)?/g, '$1?v=local-jetbridge-ground-01');
    code = code.replace(/(\.\/world\/biomes\.js)(?:\?v=[^'"]*)?/g, '$1?v=fellia-biomes-01');
    code = code.replace(/(\.\/ai\/traffic\.js)(?:\?v=[^'"]*)?/g, '$1?v=ai-arrival-dec15-proven-11');
    code = code.replace(/(\.\/cockpit\/cockpit\.js)(?:\?v=[^'"]*)?/g, '$1?v=xj1-fighter-cockpit-01');
    code = code.replace(/(\.\/atc\/atc\.js)(?:\?v=[^'"]*)?/g, '$1?v=atc-arrival-descent-guidance-03');
    code = code.replace(/(\.\/sim\/flight\.js)(?:\?v=[^'"]*)?/g, '$1?v=flight-runway-wet-grip-01');
    code = code.replace(/(\.\/world\/sky\.js)(?:\?v=[^'"]*)?/g, '$1?v=sun-moon-weather-lighting-04');
    code = code.replace(/(\.\/world\/weather\.js)(?:\?v=[^'"]*)?/g, '$1?v=regional-cloud-edge-fade-stage5-01');
    code = code.replace(/(\.\/sim\/visualSync\.js)(?:\?v=[^'"]*)?/g, '$1?v=cloud-condensation-weather-02');
    code = code.replace(/(\.\/core\/quality\.js)(?:\?v=[^'"]*)?/g, '$1?v=road-traffic-density-01');
    code = code.replace(/(\.\/sim\/autopilot\.js)(?:\?v=[^'"]*)?/g, '$1?v=ils-route-autotune-04');
    // Inject and update the full-world traffic and flight-plan map.
    code = code.replace(/(const G = window\.G = \{[\s\S]*?\n\};)/,
      "$1\nwindow.__skyreachFlightMap = new FlightMapUI();");
    // N toggles the map; Shift+N retains the original navigation-light shortcut.
    code = code.replace("case 'KeyN': { const L = sys.sw.lights; L.nav = !L.nav; L.logo = L.nav; } break;",
      "case 'KeyN': { if (k.shift) { const L = sys.sw.lights; L.nav = !L.nav; L.logo = L.nav; } else window.__skyreachFlightMap?.toggle(); } break;");
    code = code.replace("function frame(dt) {",
      "function frame(dt) {\n  window.__skyreachFlightMap?.update(G, dt);");
    const base = new URL('./', import.meta.url).href;
    // Choose the driving camera at the actual render call. The normal aircraft
    // camera remains untouched for flight logic, HUD and camera controls.
    const __driveRenderCamera = "renderer.render(scene, (typeof window !== 'undefined' && window.__skyreachCityDrive?.active && window.__skyreachCityDrive.driveCamera?.isCamera) ? window.__skyreachCityDrive.driveCamera : camera)";
    code = code.replaceAll("renderer.render(scene, camera)", __driveRenderCamera);
    // While driving, stream city tiles, terrain detail and airport scenery around
    // the car rather than the aircraft which is temporarily left behind.
    code = code.replace("const cp = camera.position;", "const cp = (typeof window !== 'undefined' && window.__skyreachCityDrive?.active && window.__skyreachCityDrive.driveCamera?.position) ? window.__skyreachCityDrive.driveCamera.position : camera.position;");
    code = code.replace("const focus = P ? P.fm.pos : cp;", "const focus = (typeof window !== 'undefined' && window.__skyreachCityDrive?.active && window.__skyreachCityDrive.driveCamera?.position) ? window.__skyreachCityDrive.driveCamera.position : (P ? P.fm.pos : cp);");
    code = code.replaceAll("./world/cities.js?v=city-ground-camera-03", "./world/cities.js?v=city-traffic-flow-night-drive-07");
    code = code.replace(/(\.\/world\/cityDrive\.js)(?:\?v=[^'"]*)?/g, '$1?v=city-driver-camera-flight-map-open-fix-07');
    // Blob modules have no directory of their own. Resolve every relative static and dynamic
    // import against the real application URL before importing the generated module.
    code = code.replace(/(from\s*|import\s*\(\s*|import\s+)(['"])(\.{1,2}\/[^'"]+)\2/g,
      (m, pref, q, path) => pref + q + new URL(path, base).href + q);
    // Blob modules can fail to resolve bare package names through an import map
    // in some browsers. Resolve the only package aliases used by Skyreach to
    // their real same-origin module URLs before creating the blob module.
    code = code.replace(/(from\s*|import\s*\(\s*|import\s+)(['"])(three(?:\/addons\/[^'"]*)?)\2/g,
      (m, pref, q, spec) => {
        const path = spec === 'three'
          ? './vendor/three.module.min.js'
          : './vendor/addons/' + spec.slice('three/addons/'.length);
        return pref + q + new URL(path, base).href + q;
      });
    const blobUrl = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
    // Keep the rebuilt fictional XJ-1 visible even if the generated picker
    // rebuild omits military types. Its registered key is XJ1, so the normal
    // aircraft selection handler still owns model creation and flight setup.
    const ensureFighterPickerOptions = () => {
      const picker = document.getElementById('mType');
      if (!picker) return;
      const options = [
        ['XJ1', 'Skyreach XJ-1 Vortex (XJ1)'],
        ['F22', 'Lockheed Martin F-22A Raptor (F22)']
      ];
      for (const [value, label] of options) {
        if (!Array.from(picker.options).some((option) => option.value === value)) {
          picker.add(new Option(label, value));
        }
      }
    };
    const picker = document.getElementById('mType');
    if (picker && typeof MutationObserver !== 'undefined') {
      ensureFighterPickerOptions();
      new MutationObserver(ensureFighterPickerOptions).observe(picker, { childList: true });
    }
    const aircraftSearch = document.getElementById('mAircraftSearch');
    aircraftSearch?.addEventListener('input', ensureFighterPickerOptions);
    try {
      await import(blobUrl);
    } catch (moduleError) {
      URL.revokeObjectURL(blobUrl);
      throw new Error('Generated module failed to load. Check its resolved imports: ' +
        (moduleError && moduleError.message || moduleError));
    }
  } catch (err) {
    show('Error while loading: ' + (err && err.message || err));
    console.error(err);
  }
}
start();
