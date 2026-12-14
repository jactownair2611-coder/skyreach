// Skyreach entry: load the last known-good main from the pinned commit (via jsDelivr).
// Permanent fix: replace this file with the full src/main.js from commit 2503434.
const PIN = 'https://cdn.jsdelivr.net/gh/jactownair2611-coder/skyreach@2503434c0d703577dcc4feb699e6f5a5d68036e7/src/main.js';

async function start() {
  try {
    await import(PIN);
  } catch (err) {
    const msg = (err && err.message) ? err.message : String(err);
    const show = window.__skyShow || ((m) => {
      const t = document.getElementById('loadText');
      if (t) { t.textContent = m; t.style.color = '#ffb4a8'; t.style.whiteSpace = 'pre-wrap'; }
    });
    show(
      'Error while loading the flight engine.\n' +
      msg +
      '\n\nUse this URL (GitHub Pages), not the github.com repo page:\n' +
      'https://jactownair2611-coder.github.io/skyreach/\n\n' +
      'Then hard-refresh (Ctrl+Shift+R) or clear site data for this site.\n' +
      'If it still fails, jsDelivr may be blocked on your network.'
    );
    console.error(err);
  }
}

start();
