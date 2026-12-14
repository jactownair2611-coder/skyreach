// Skyreach main — fully local, no CDN. Modules load from GitHub Pages origin.
import { P0 } from './main.data.0.js';
import { P1 } from './main.data.1.js';
import { P2 } from './main.data.2.js';

const B64 = (P0 + P1 + P2).replace(/\s+/g, '');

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
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('Browser too old (no DecompressionStream)');
    }
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    let code = await new Response(stream).text();
    const base = new URL('./', import.meta.url).href;
    code = code.replace(/(from\s+|import\s+)(['"])(\.\/[^'"]+)\2/g, (m, pref, q, path) => {
      return pref + q + new URL(path, base).href + q;
    });
    const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
    await import(url);
  } catch (err) {
    show('Error while loading: ' + (err && err.message || err));
    console.error(err);
  }
}
start();
