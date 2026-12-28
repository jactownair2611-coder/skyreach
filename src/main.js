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
    // Force the updated A321neo geometry module to bypass any cached pre-fix copy.
    code = code.replace(/(\.\/aircraft\/model\.js\?v=)[^'"]+/, (match, prefix) => prefix + 'model-ground-transfer-01');
    // Refresh the airline registry so the picker sees newly added carriers.
    code = code.replace(/(\.\/aircraft\/types\.js)(?:\?v=[^'\"]*)?/g, '$1?v=fellia-airlines-02');

    // Refresh changed simulation modules as one coherent runtime set.
    code = code.replace(/(\.\/world\/cities\.js)(?:\?v=[^'"]*)?/g, '$1?v=city-ground-camera-03');
    code = code.replace(/(\.\/core\/input\.js)(?:\?v=[^'"]*)?/g, '$1?v=city-ground-input-02');
    code = code.replace(/(\.\/world\/geography\.js)(?:\?v=[^'"]*)?/g, '$1?v=fellia-geography-05');
    code = code.replace(/(\.\/world\/airportLayout\.js)(?:\?v=[^'"]*)?/g, '$1?v=airport-finger-pier-rows-04');
    code = code.replace(/(\.\/world\/airports\.js)(?:\?v=[^'"]*)?/g, '$1?v=airport-finger-pier-terminal-03');
    code = code.replace(/(\.\/ground\/ground\.js)(?:\?v=[^'"]*)?/g, '$1?v=local-jetbridge-ground-01');
    code = code.replace(/(\.\/world\/biomes\.js)(?:\?v=[^'"]*)?/g, '$1?v=fellia-biomes-01');
    code = code.replace(/(\.\/ai\/traffic\.js)(?:\?v=[^'"]*)?/g, '$1?v=airport-finger-pier-taxi-01');
    code = code.replace(/(\.\/cockpit\/cockpit\.js)(?:\?v=[^'"]*)?/g, '$1?v=cockpit-ground-transfer-01');
    code = code.replace(/(\.\/sim\/flight\.js)(?:\?v=[^'"]*)?/g, '$1?v=flight-ground-transfer-01');
    code = code.replace(/(\.\/world\/sky\.js)(?:\?v=[^'"]*)?/g, '$1?v=cloud-lighting-01');
    code = code.replace(/(\.\/world\/weather\.js)(?:\?v=[^'"]*)?/g, '$1?v=cloud-lighting-01');
    code = code.replace(/(\.\/core\/quality\.js)(?:\?v=[^'"]*)?/g, '$1?v=road-traffic-density-01');
    const base = new URL('./', import.meta.url).href;
    // Give city driving a genuinely independent render camera. The aircraft
    // camera controller continues updating its own camera; only the renderer's
    // camera argument is switched while the driving mode flag is active.
    code = "import * as __SkyreachRenderThree from './vendor/three.module.min.js';\n" +
      "if (!__SkyreachRenderThree.WebGLRenderer.prototype.__skyreachDriveCameraPatch) {\n" +
      "  const __skyreachOriginalRender = __SkyreachRenderThree.WebGLRenderer.prototype.render;\n" +
      "  __SkyreachRenderThree.WebGLRenderer.prototype.render = function(scene, camera) {\n" +
      "    const driveState = typeof window !== 'undefined' ? window.__skyreachCityDrive : null;\n" +
      "    const driveCamera = driveState && driveState.active ? driveState.driveCamera : (typeof window !== 'undefined' ? window.__skyreachCityDrivingCamera : null);\n" +
      "    const selectedCamera = driveCamera && driveCamera.isCamera ? driveCamera : camera;\n" +
      "    if (typeof window !== 'undefined' && driveState && driveState.active) window.__skyreachRenderedCamera = selectedCamera;\n" +
      "    return __skyreachOriginalRender.call(this, scene, selectedCamera);\n" +
      "  };\n" +
      "  __SkyreachRenderThree.WebGLRenderer.prototype.__skyreachDriveCameraPatch = true;\n" +
      "}\n" + code;
    code = code.replaceAll("./world/cities.js?v=city-ground-camera-03", "./world/cities.js?v=city-drive-spawn-hardening-02");
    // Refresh the city driving module independently so older cached code cannot
    // keep the previous no-spawn / no-camera implementation alive.
    code = code.replace(/(\.\/world\/cityDrive\.js)(?:\?v=[^'"]*)?/g, '$1?v=city-drive-spawn-hardening-02');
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
