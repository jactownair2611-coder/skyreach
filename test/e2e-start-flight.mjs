import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const artifactDir = resolve(root, 'artifacts');
await mkdir(artifactDir, { recursive: true });
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
};

const server = createServer(async (req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
    const requested = pathname === '/' ? '/index.html' : pathname;
    const file = resolve(root, '.' + requested);
    if (file !== root && !file.startsWith(root + sep)) {
      res.writeHead(403).end('Forbidden');
      return;
    }
    const info = await stat(file);
    if (!info.isFile()) {
      res.writeHead(404).end('Not found');
      return;
    }
    res.writeHead(200, {
      'content-type': mime[extname(file)] || 'application/octet-stream',
      'cache-control': 'no-store',
    });
    res.end(await readFile(file));
  } catch {
    res.writeHead(404).end('Not found');
  }
});

await new Promise((resolveListen, reject) => {
  server.once('error', reject);
  server.listen(4173, '127.0.0.1', resolveListen);
});

let browser;
try {
  browser = await chromium.launch({
    headless: true,
    args: [
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
    ],
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push('pageerror: ' + (error.stack || error.message)));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push('console: ' + message.text());
  });
  page.on('requestfailed', (request) => {
    if (request.url().startsWith('http://127.0.0.1:4173/')) {
      errors.push('requestfailed: ' + request.url() + ' — ' + request.failure()?.errorText);
    }
  });

  await page.goto('http://127.0.0.1:4173/?gfx=0&traffic=0', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() =>
    window.G?.terrain && window.G?.airports && window.G?.traffic
    && document.getElementById('menu')?.classList.contains('hidden') === false,
    null,
    { timeout: 180000 },
  );

  const states = ['ready', 'running', 'cold', 'runway', 'final'];
  for (const state of states) {
    if (state !== states[0]) {
      await page.evaluate((nextState) => {
        window.G.lastError = null;
        window.G.started = false;
        document.getElementById('mState').value = nextState;
      }, state);
    } else {
      await page.evaluate(() => { window.G.lastError = null; });
    }

    // Discard any WebGL errors already raised by the menu. The assertions below
    // only attribute errors that occur after the Start Flight click.
    const beforeErrors = errors.length;
    const glErrorsBefore = await page.evaluate(() => {
      const gl = window.G.renderer?.getContext();
      if (!gl) return ['no WebGL context'];
      const found = [];
      for (let i = 0; i < 16; i++) {
        const code = gl.getError();
        if (code === gl.NO_ERROR) break;
        found.push(code);
      }
      return found;
    });
    console.log('WebGL errors before state ' + state + ': ' + JSON.stringify(glErrorsBefore));
    await page.locator('#mFly').click();
    await page.waitForFunction(() =>
      window.G?.started && window.G?.player?.fm && window.G?.player?.vis
      && window.G?.player?.cockpit && !document.getElementById('hud')?.classList.contains('hidden'),
      null,
      { timeout: 30000 },
    );
    await page.waitForTimeout(1400);

    const snapshot = await page.evaluate(() => {
      const p = window.G.player;
      const gl = window.G.renderer?.getContext();
      return {
        started: window.G.started,
        type: p?.typeId,
        phase: p?.phase,
        playerVisualChildren: p?.vis?.root?.children?.length ?? 0,
        sceneChildren: window.G.scene?.children?.length ?? 0,
        positionFinite: !!p && [p.fm.pos.x, p.fm.pos.y, p.fm.pos.z].every(Number.isFinite),
        lastError: window.G.lastError || null,
        glErrors: (() => {
          if (!gl) return ['no WebGL context'];
          const found = [];
          for (let i = 0; i < 16; i++) {
            const code = gl.getError();
            if (code === gl.NO_ERROR) break;
            found.push(code);
          }
          return found;
        })(),
        webglContextLost: gl ? gl.isContextLost() : true,
        renderCalls: window.G.renderer?.info?.render?.calls ?? null,
        shaderPrograms: window.G.renderer?.info?.programs?.length ?? null,
        menuHidden: document.getElementById('menu')?.classList.contains('hidden'),
        hudVisible: !document.getElementById('hud')?.classList.contains('hidden'),
      };
    });
    console.log('Start state ' + state + ': ' + JSON.stringify(snapshot));
    assert.equal(snapshot.started, true, state + ': simulation did not enter started state');
    assert.ok(snapshot.playerVisualChildren > 0, state + ': aircraft visual did not populate');
    assert.ok(snapshot.positionFinite, state + ': aircraft position contains NaN/Infinity');
    assert.equal(snapshot.lastError, null, state + ': simulation frame error: ' + snapshot.lastError);
    assert.deepEqual(snapshot.glErrors, [], state + ': WebGL errors after start: ' + JSON.stringify(snapshot.glErrors));
    assert.equal(snapshot.webglContextLost, false, state + ': WebGL context was lost');
    assert.ok(snapshot.renderCalls > 0, state + ': renderer did not draw a frame');
    assert.equal(snapshot.menuHidden, true, state + ': menu did not hide');
    assert.equal(snapshot.hudVisible, true, state + ': HUD did not appear');
    assert.deepEqual(errors.slice(beforeErrors), [], state + ': browser errors: ' + errors.slice(beforeErrors).join('\n'));

    await page.screenshot({ path: resolve(artifactDir, 'skyreach-start-' + state + '.png') });
    if (state !== states[states.length - 1]) {
      await page.evaluate(() => document.getElementById('pMenu').click());
      await page.waitForFunction(() => !window.G.started
        && document.getElementById('menu')?.classList.contains('hidden') === false);
      await page.waitForTimeout(150);
    }
  }

  console.log('Browser start-flight smoke test passed for gate-ready, engines-running, cold-and-dark, runway and 10 nm final starts.');
} finally {
  await browser?.close();
  await new Promise((resolveClose) => server.close(resolveClose));
}
