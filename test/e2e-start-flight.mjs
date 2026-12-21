import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdir, readFile, stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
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

  // Wave 3: verify airport service and ATC systems are instantiated in the
  // actual running application, with their essential service APIs connected.
  const serviceSystems = await page.evaluate(() => {
    const G = window.G;
    return {
      groundReady: !!G.ground && G.ground.group?.parent === G.scene,
      groundMapsReady: G.ground?.bridges instanceof Map && G.ground?.clients instanceof Map,
      groundTurnaroundApi: ['aiArrive','aiPrepare','aiPush','aiReady','svcWalkaround','svcFuel','svcBaggage']
        .every((name) => typeof G.ground?.[name] === 'function'),
      atcReady: !!G.atc && G.atc.fac instanceof Map && G.atc.fac.size > 0,
      atcOperations: ['initialCall','atis','reqClearance','reqPush','reqTaxi','reqTakeoff','reqApproach','reqLanding','goAround','reqTaxiIn']
        .every((name) => typeof G.atc?.[name] === 'function'),
    };
  });
  console.log('Ground and ATC initialization audit: ' + JSON.stringify(serviceSystems));
  assert.equal(serviceSystems.groundReady, true, 'GroundOps scene group must be attached');
  assert.equal(serviceSystems.groundMapsReady, true, 'GroundOps bridge/client registries must be initialized');
  assert.equal(serviceSystems.groundTurnaroundApi, true, 'GroundOps turnaround APIs must be available');
  assert.equal(serviceSystems.atcReady, true, 'ATC facilities must be initialized');
  assert.equal(serviceSystems.atcOperations, true, 'ATC operational request APIs must be available');

  const instrumentation = await page.evaluate(() => {
    const renderer = window.G.renderer;
    const gl = renderer?.getContext();
    if (!renderer || !gl) throw new Error('Renderer or WebGL context unavailable');
    const drain = () => {
      const out = [];
      for (let i = 0; i < 16; i++) {
        const code = gl.getError();
        if (code === gl.NO_ERROR) break;
        out.push(code);
      }
      return out;
    };
    const preexisting = drain();
    const trace = [];
    let traced = false;
    let phase = 'menu';
    const original = renderer.renderBufferDirect;
    if (typeof original !== 'function') {
      throw new Error('Three.js renderer.renderBufferDirect is unavailable for draw-level diagnostics');
    }
    renderer.renderBufferDirect = function (...args) {
      if (traced) return original.apply(this, args);
      const before = drain();
      const object = args[4];
      const material = args[3];
      const result = original.apply(this, args);
      const after = drain();
      if (before.length || after.length) {
        trace.push({
          phase,
          before,
          after,
          objectName: object?.name || '',
          objectType: object?.type || '',
          objectUuid: object?.uuid || '',
          materialName: material?.name || '',
          materialType: material?.type || '',
          geometryType: object?.geometry?.type || '',
        });
        if (before.length || after.length) traced = true;
      }
      return result;
    };
    window.__skyGlDiagnostics = {
      preexisting,
      trace,
      setPhase(value) { phase = value; },
      drain,
      contextLost: () => gl.isContextLost(),
    };
    return { preexisting, renderBufferDirect: typeof original };
  });
  console.log('Initial menu WebGL diagnostics: ' + JSON.stringify(instrumentation));
  const catalogue = await page.evaluate(async () => {
    const { TYPES, liveriesFor, AIRLINES } = await import('/src/aircraft/types.js');
    const { AIRPORTS } = await import('/src/world/geography.js');
    const { airlineFor } = await import('/src/ai/traffic.js');
    const spotSampleAirport = AIRPORTS.find((airport) => airport.id === 'SPMI');
    const specialTrafficSamples = Array.from({ length: 160 }, () => airlineFor(TYPES.A20N, spotSampleAirport, false));
    const specialTrafficRate = specialTrafficSamples.filter((airline) => airline?.specialLivery).length / specialTrafficSamples.length;
    const select = document.getElementById('mType');
    const allIds = Object.keys(TYPES);
    const selectedId = select.value;
    const carrierSelect = document.getElementById('mAirline');
    const compatibleAtStart = liveriesFor(TYPES[selectedId]).some((carrier) => carrier.id === carrierSelect.value);
    const checks = [];
    for (const id of ['A20N', 'B744', 'B748F', 'E175', 'SF34', 'GLF6', 'C172']) {
      if (!TYPES[id]) continue;
      select.value = id;
      select.dispatchEvent(new Event('change', { bubbles: true }));
      checks.push({
        id,
        present: [...select.options].some((option) => option.value === id),
        optionCount: [...select.options].filter((option) => option.value).length,
        airlineCompatible: liveriesFor(TYPES[id]).some((carrier) => carrier.id === carrierSelect.value),
      });
    }
    document.getElementById('mAircraftSearch').value = 'Saab';
    document.getElementById('mAircraftSearch').dispatchEvent(new Event('input', { bubbles: true }));
    const saabIds = [...select.options].map((option) => option.value).filter(Boolean);
    document.getElementById('mAircraftSearch').value = '';
    document.getElementById('mAircraftSearch').dispatchEvent(new Event('input', { bubbles: true }));
    select.value = selectedId;
    select.dispatchEvent(new Event('change', { bubbles: true }));
    return {
      expected: allIds.length,
      initial: [...document.querySelectorAll('#mType option')].filter((option) => option.value).length,
      checks, saabIds, compatibleAtStart,
      airportsMissingSpottingAreas: AIRPORTS.filter((ap) => !ap.spottingArea?.position || !ap.spottingArea?.target).map((ap) => ap.id),
      specialLiveryIdsMissing: ['AERX','CSTW','ISAA','SOLS','SBRH','VSAU','VFCX','MRD30','NGTS','GLC50'].filter((id) => !AIRLINES.some((airline) => airline.id === id)),
      specialLiveriesAvailable: ['A20N','A333','E175','B789','B763F','B738','B744'].map((typeId) => ({
        typeId, ids: liveriesFor(TYPES[typeId]).filter((airline) => airline.specialLivery).map((airline) => airline.id),
      })),
      specialTrafficRate,
    };
  });
  console.log('Full aircraft catalogue menu audit: ' + JSON.stringify(catalogue));
  assert.equal(catalogue.initial, catalogue.expected, 'aircraft dropdown must list the full catalogue');
  assert.ok(catalogue.compatibleAtStart, 'initial airline must be compatible with the selected type');
  for (const item of catalogue.checks) {
    assert.ok(item.present, item.id + ' is missing from the aircraft selector');
    assert.equal(item.optionCount, catalogue.expected, item.id + ' selection unexpectedly hid catalogue entries');
    assert.ok(item.airlineCompatible, item.id + ' selected an incompatible livery');
  }
  assert.ok(catalogue.saabIds.includes('SF34') && catalogue.saabIds.includes('S2000'), 'Saab search must show Saab 340 and Saab 2000');
  assert.equal(catalogue.airportsMissingSpottingAreas.length, 0, 'every generated airport must have a spotting area');
  assert.equal(catalogue.specialLiveryIdsMissing.length, 0, 'the airline catalog must include every special livery');
  assert.ok(catalogue.specialLiveriesAvailable.every((entry) => entry.ids.length > 0),
    'special liveries must be available to passenger and cargo aircraft types');
  assert.ok(catalogue.specialTrafficRate > 0.08,
    'local AI traffic should feature special airline editions often enough to spot');

  assert.equal(await page.locator('#mSpot').count(), 1, 'main menu must offer a dedicated plane-spotting start');
  await page.locator('#mSpot').click({ timeout: 120000 });
  await page.waitForFunction(() => window.G?.spotting?.active && window.G.view === 'spotter'
    && !document.getElementById('spottingPanel')?.classList.contains('hidden'), null, { timeout: 90000 });
  const standaloneSpotting = await page.evaluate(() => ({
    airport: window.G.cam.spotAirportId,
    playerHidden: window.G.player?.vis?.root?.visible === false,
    trafficCount: window.G.traffic?.flights?.length || 0,
    airportChoices: document.getElementById('spotAirportSelect')?.options?.length || 0,
  }));
  assert.ok(standaloneSpotting.airport, 'standalone spotting must select an airport');
  assert.ok(standaloneSpotting.playerHidden, 'the spectator anchor aircraft must remain hidden');
  assert.ok(standaloneSpotting.trafficCount > 0, 'standalone spotting must populate live AI traffic');
  assert.ok(standaloneSpotting.airportChoices > 1, 'spotting mode must list all available airports');
  await page.locator('#spotNext').click();
  await page.waitForFunction(() => !!window.G.cam.spotTrackId, null, { timeout: 10000 });
  await page.locator('#spotAirportSelect').selectOption('SBWT');
  await page.waitForFunction(() => window.G.cam.spotAirportId === 'SBWT'
    && window.G.player?.dep?.id === 'SBWT', null, { timeout: 15000 });
  const switchedSpot = await page.evaluate(async () => {
    const { AIRPORTS } = await import('/src/world/geography.js');
    const ap = AIRPORTS.find((airport) => airport.id === 'SBWT');
    return {
      cameraX: window.G.camera.position.x, cameraZ: window.G.camera.position.z,
      expectedX: ap.spottingArea.position.x, expectedZ: ap.spottingArea.position.z,
      trafficCount: window.G.traffic.flights.length,
    };
  });
  assert.ok(Math.hypot(switchedSpot.cameraX - switchedSpot.expectedX, switchedSpot.cameraZ - switchedSpot.expectedZ) < 0.5,
    'switching airports must move the spotter camera to the selected visitor deck');
  assert.ok(switchedSpot.trafficCount > 0, 'the selected airport must repopulate its AI traffic');
  await page.locator('#spotRunway').click();
  assert.equal(await page.evaluate(() => window.G.cam.spotTrackId), null, 'runway view must clear aircraft tracking');
  await page.screenshot({ path: resolve(artifactDir, 'skyreach-spotter-standalone.png') });
  await page.locator('#spotExit').click();
  await page.waitForFunction(() => !window.G.started
    && document.getElementById('menu')?.classList.contains('hidden') === false, null, { timeout: 30000 });

  await page.screenshot({ path: resolve(artifactDir, 'skyreach-menu-before-start.png') });
  console.log('Menu frame diagnostics: ' + JSON.stringify(await page.evaluate(() => ({
    frameNo: window.G.frameNo || 0,
    renderCalls: window.G.renderer?.info?.render?.calls ?? 0,
    programs: window.G.renderer?.info?.programs?.length ?? 0,
    lastError: window.G.lastError || null,
  }))));

  const states = ['ready'];
  const failures = [];
  for (const state of states) {
    if (state !== states[0]) {
      await page.evaluate((nextState) => {
        window.G.lastError = null;
        window.G.started = false;
        document.getElementById('mState').value = nextState;
        window.__skyGlDiagnostics.setPhase(nextState);
      }, state);
    } else {
      await page.evaluate(() => {
        window.G.lastError = null;
        window.__skyGlDiagnostics.setPhase('ready');
      });
    }

    const beforeErrors = errors.length;
    try {
      await page.locator('#mFly').click({ timeout: 120000 });
    } catch (error) {
      await page.screenshot({ path: resolve(artifactDir, 'skyreach-click-timeout.png') }).catch(() => {});
      console.log('Start click timed out; browser state: ' + JSON.stringify(await page.evaluate(() => ({
        frameNo: window.G?.frameNo || 0,
        started: !!window.G?.started,
        lastError: window.G?.lastError || null,
        renderCalls: window.G?.renderer?.info?.render?.calls ?? 0,
      })).catch((e) => ({ evaluationError: e.message }))));
      throw error;
    }
    await page.waitForFunction(() =>
      window.G?.started && window.G?.player?.fm && window.G?.player?.vis
      && window.G?.player?.cockpit && !document.getElementById('hud')?.classList.contains('hidden'),
      null,
      { timeout: 90000 },
    );
    await page.waitForTimeout(1100);

    const spotterButton = page.locator('#viewBar button[data-v="spotter"]');
    assert.equal(await spotterButton.count(), 1, 'camera bar must include a plane-spotting view');
    await spotterButton.click();
    await page.waitForFunction(() => window.G.view === 'spotter' && !!window.G.cam?.spotAirportId);
    const spotterSnapshot = await page.evaluate(async () => {
      const { AIRPORTS } = await import('/src/world/geography.js');
      const ap = AIRPORTS.find((airport) => airport.id === window.G.cam.spotAirportId);
      return {
        airportId: ap?.id || null,
        cameraX: window.G.camera.position.x, cameraZ: window.G.camera.position.z,
        expectedX: ap?.spottingArea?.position.x ?? null, expectedZ: ap?.spottingArea?.position.z ?? null,
        cameraHeight: window.G.camera.position.y, groundHeight: ap?.elev ?? null,
      };
    });
    assert.ok(spotterSnapshot.airportId, 'spotter camera must resolve a generated airport');
    assert.ok(Math.hypot(spotterSnapshot.cameraX - spotterSnapshot.expectedX,
      spotterSnapshot.cameraZ - spotterSnapshot.expectedZ) < 0.5,
      'spotter camera must be positioned at the airport viewing deck');
    assert.ok(spotterSnapshot.cameraHeight > spotterSnapshot.groundHeight + 3,
      'spotter camera must be above the viewing deck');
    await page.screenshot({ path: resolve(artifactDir, 'skyreach-spotter-view.png') });
    await page.locator('#viewBar button[data-v="cockpit"]').click();
    await page.waitForFunction(() => window.G.view === 'cockpit');

    // Capture before assertions so a failing browser run still leaves usable evidence.
    await page.screenshot({ path: resolve(artifactDir, 'skyreach-start-' + state + '.png') });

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
        glErrorsRemaining: window.__skyGlDiagnostics.drain(),
        glTrace: window.__skyGlDiagnostics.trace.slice(0, 8),
        webglContextLost: gl ? gl.isContextLost() : true,
        renderCalls: window.G.renderer?.info?.render?.calls ?? null,
        shaderPrograms: window.G.renderer?.info?.programs?.length ?? null,
        menuHidden: document.getElementById('menu')?.classList.contains('hidden'),
        hudVisible: !document.getElementById('hud')?.classList.contains('hidden'),
      };
    });
    console.log('Start state ' + state + ': ' + JSON.stringify(snapshot));
    const stateErrors = errors.slice(beforeErrors);
    if (!snapshot.started) failures.push(state + ': simulation did not enter started state');
    if (!snapshot.playerVisualChildren) failures.push(state + ': aircraft visual did not populate');
    if (!snapshot.positionFinite) failures.push(state + ': aircraft position contains NaN/Infinity');
    if (snapshot.lastError) failures.push(state + ': simulation frame error: ' + snapshot.lastError);
    if (snapshot.webglContextLost) failures.push(state + ': WebGL context was lost');
    if (!snapshot.renderCalls) failures.push(state + ': renderer did not draw a frame');
    if (!snapshot.menuHidden) failures.push(state + ': menu did not hide');
    if (!snapshot.hudVisible) failures.push(state + ': HUD did not appear');
    if (stateErrors.length) failures.push(state + ': browser errors: ' + stateErrors.join('\n'));
    if (snapshot.glTrace.length) failures.push(state + ': draw-level WebGL error: ' + JSON.stringify(snapshot.glTrace));
    if (snapshot.glErrorsRemaining.length) failures.push(state + ': remaining WebGL errors: ' + JSON.stringify(snapshot.glErrorsRemaining));

    if (state !== states[states.length - 1]) {
      await page.evaluate(() => document.getElementById('pMenu').click());
      await page.waitForFunction(() => !window.G.started
        && document.getElementById('menu')?.classList.contains('hidden') === false);
      await page.waitForTimeout(150);
    }
  }

  // Exercise every aircraft's lightweight model and a broad set of detailed
  // passenger, cargo, regional and general-aviation models in a real browser.
  const aircraftModels = await page.evaluate(async () => {
    const { AircraftVisual, TYPES, AIRLINES, fuselageProfile } = await import('/src/aircraft/model.js');
    const THREE = await import('/src/vendor/three.module.min.js');
    const { applyReferenceGeometry } = await import('/src/aircraft/referenceGeometry.js');
    const ids = Object.keys(TYPES);
    const carrierFor = (id) => AIRLINES.find((a) => a.fleet?.includes(id))?.id || AIRLINES[0]?.id;
    const failures = [];
    if (typeof fuselageProfile !== 'function') failures.push('model.js: fuselageProfile export is missing');
    let profilesChecked = 0;
    for (const id of ids) {
      try {
        const profile = fuselageProfile(applyReferenceGeometry(TYPES[id]));
        for (const station of [0, TYPES[id].L * 0.08, TYPES[id].L * 0.35, TYPES[id].L * 0.72, TYPES[id].L]) {
          const section = profile(station);
          const noseApex = station === 0;
          const invalid = ![section.yT, section.yB, section.hw, section.yM].every(Number.isFinite)
            || section.hw < 0 || (!noseApex && section.hw <= 0);
          if (invalid) {
            failures.push(id + ': fuselage profile has invalid section data at station ' + station);
            break;
          }
        }
        profilesChecked++;
      } catch (error) { failures.push(id + ': fuselage profile failed: ' + (error?.message || String(error))); }
    }
    const inspect = (root) => {
      let meshes = 0, bad = 0, vertices = 0;
      root.traverse((object) => {
        const position = object.isMesh && object.geometry?.attributes?.position;
        if (!position) return;
        meshes++;
        vertices += position.count;
        for (let i = 0; i < position.array.length; i++) if (!Number.isFinite(position.array[i])) { bad++; break; }
        const normal = object.geometry.attributes.normal;
        if (normal) for (let i = 0; i < normal.array.length; i++) if (!Number.isFinite(normal.array[i])) { bad++; break; }
      });
      return { meshes, vertices, bad };
    };
    for (const id of ids) {
      try {
        const visual = new AircraftVisual(id, carrierFor(id), { player: false, lodDist: 1 });
        const result = inspect(visual.lo);
        const bounds = new THREE.Box3().setFromObject(visual.lo);
        const size = bounds.getSize(new THREE.Vector3());
        const reference = applyReferenceGeometry(TYPES[id]);
        const lengthRatio = size.x / reference.L;
        const spanRatio = size.z / reference.span;
        if (!Number.isFinite(lengthRatio) || lengthRatio < 0.72 || lengthRatio > 1.38) {
          failures.push(id + ': fuselage length/mesh bounds mismatch ' + lengthRatio.toFixed(2));
        }
        if (!Number.isFinite(spanRatio) || spanRatio < 0.72 || spanRatio > 1.38) {
          failures.push(id + ': wingspan/mesh bounds mismatch ' + spanRatio.toFixed(2));
        }
        if (size.y < 0.8 || !Number.isFinite(size.y)) failures.push(id + ': invalid total model height ' + size.y);
        const expectedEngines = Number(TYPES[id].engines?.n);
        const actualEngines = visual.loT.info.engines?.length ?? 0;
        if (Number.isFinite(expectedEngines) && actualEngines !== expectedEngines) {
          failures.push(id + ': engine-count mismatch; expected ' + expectedEngines + ', generated ' + actualEngines);
        }
        if (visual.hiT !== null) failures.push(id + ': AI model eagerly built high LOD');
        if (!result.meshes || !result.vertices || result.bad) failures.push(id + ': invalid low-detail geometry ' + JSON.stringify(result));
        visual.dispose();
      } catch (error) { failures.push(id + ': ' + (error?.stack || error?.message || String(error))); }
    }
    // The aircraft selector sends the display alias "maxAT"; the renderer must
    // normalize that to the canonical upper/lower split-scimitar model.
    try {
      const maxAT = new AircraftVisual('B38M', carrierFor('B38M'), { player: true, wingtip: 'maxAT' });
      if (maxAT.geometryType.wingtip !== 'scimitar') {
        failures.push('B38M maxAT selector override did not resolve to split-scimitar geometry');
      }
      maxAT.dispose();
      const normal737 = new AircraftVisual('B738', carrierFor('B738'), { player: true });
      if (normal737.geometryType.wingtip !== 'blended') {
        failures.push('B738 factory configuration was changed from its blended winglets');
      }
      normal737.dispose();
    } catch (error) { failures.push('MAX/737 wingtip configuration: ' + (error?.stack || error?.message || String(error))); }

    const detailed = ['A20N','A21N','A318','A320','A21F','A30F','A31F','B772','A359','A35K','A388','A333','B738','B38M','B744','B744F','B77W','B789','B763','B752','M11F','E170','E175','E190','E195','E145','E290','E175E2','E195E2','CRJ2','CRJ7','CRJ9','SF34','S2000','DH8D','AT76','C172','C208'];
    try {
      const md11 = new AircraftVisual('M11F', carrierFor('M11F'), { player: true });
      const engines = md11.info.engines || [];
      const centerline = engines.filter((engine) => Math.abs(engine.pos?.z || 0) < 0.01);
      if (engines.length !== 3 || centerline.length !== 1) {
        failures.push('M11F: expected 3 engines (2 wing + 1 tail), got ' + engines.length + ' total / ' + centerline.length + ' centerline');
      }
      const centerGear = md11.info.gear.legs.find((leg) => leg.kind === 'body' && Math.abs(leg.z || 0) < 0.01);
      if (!centerGear || centerGear.wheels.length !== 2) {
        failures.push('M11F: expected a dedicated centerline two-wheel body landing gear');
      }
      if (!md11.info.contacts.some((contact) => contact.name === 'center')) {
        failures.push('M11F: center body gear must have its own ground-contact point');
      }
      md11.dispose();
    } catch (error) { failures.push('M11F tail engine: ' + (error?.stack || error?.message || String(error))); }
    const checkedHigh = [];
    for (const id of detailed) {
      if (!TYPES[id]) continue;
      try {
        const visual = new AircraftVisual(id, carrierFor(id), { player: true });
        const result = inspect(visual.hi);
        if (!result.meshes || !result.vertices || result.bad) failures.push(id + ': invalid detailed geometry ' + JSON.stringify(result));
        const expectedVisual = applyReferenceGeometry(TYPES[id]);
        if (!visual.geometryType || Math.abs(visual.geometryType.span - expectedVisual.span) > 1e-6
          || Math.abs(visual.geometryType.L - expectedVisual.L) > 1e-6) {
          failures.push(id + ': animation rig is not using the dimensions of the rendered aircraft mesh');
        }
        if (['E290','E175E2','E195E2'].includes(id)
          && (visual.geometryType.wingtip !== 'raked' || (visual.geometryType.wingtipH || 0) > 0.1)) {
          failures.push(id + ': E2 should have a swept-back clean tip, not an upturned winglet');
        }
        const turboprop = ['SF34','S2000','AT76'].includes(id);
        const bootedLeadingEdge = turboprop;
        const hasMovableSlats = !['SF34','S2000','AT76','DH8D','C172','C208'].includes(id);
        const wingLeft = visual.hi.getObjectByName('wingL');
        const wingRight = visual.hi.getObjectByName('wingR');
        if (!wingLeft?.getObjectByName('wingFixed') || !wingRight?.getObjectByName('wingFixed')) {
          failures.push(id + ': one or both main wing skins are missing');
        }
        const hasBothSides = (surfaces) => [-1, 1].every((side) => surfaces.some((surface) => surface.side === side));
        if (!visual.parts.flaps.length || !hasBothSides(visual.parts.flaps)) {
          failures.push(id + ': trailing-edge flaps must be present on both wings');
        }
        if (!visual.parts.ailerons.length || !hasBothSides(visual.parts.ailerons)) {
          failures.push(id + ': ailerons must be present on both wings');
        }
        if (hasMovableSlats && !bootedLeadingEdge && (!visual.parts.slats.length || !hasBothSides(visual.parts.slats))) {
          failures.push(id + ': movable leading-edge slats must be present on both wings');
        }
        if (turboprop) {
          const namedParts = [];
          visual.hi.traverse((object) => { if (object.name === 'wing-deice-boot' || object.name === 'tailplane-deice-boot') namedParts.push(object.name); });
          if (!namedParts.length) failures.push(id + ': missing fixed pneumatic de-icing boot geometry');
          if (visual.parts.slats.length !== 0) failures.push(id + ': turboprop booted leading edge must not animate as slats');
          if (!visual.parts.flaps.length) failures.push(id + ': trailing-edge flap assemblies were not generated');
          if (visual.parts.engines.length !== 2 || visual.parts.engines.some((engine) => !engine.prop)) {
            failures.push(id + ': expected two complete turboprop propeller engine assemblies');
          }
          visual.state.n1 = visual.state.n1.map(() => 80);
        }
        visual.state.wingFlex = 1.1;
        visual.state.flaps = 0.65;
        visual.state.slats = 0.7;
        visual.state.gear = 0.2;
        const propStart = turboprop ? visual.parts.engines.map((engine) => engine.prop.rotation.x) : [];
        const flapRest = visual.parts.flaps.map((surface) => surface.piv.quaternion.clone());
        const slatRest = visual.parts.slats.map((surface) => surface.piv.quaternion.clone());
        visual.update(0.12, new THREE.Vector3(10000, 1000, 10000), 0.5);
        const movedFlaps = visual.parts.flaps.filter((surface, index) =>
          surface.piv.quaternion.angleTo(flapRest[index]) > 0.01).length;
        if (visual.parts.flaps.length && movedFlaps !== visual.parts.flaps.length) {
          failures.push(id + ': not every trailing-edge flap segment deployed from its rest position');
        }
        const movedSlats = visual.parts.slats.filter((surface, index) =>
          surface.piv.quaternion.angleTo(slatRest[index]) > 0.01).length;
        if (visual.parts.slats.length && movedSlats !== visual.parts.slats.length) {
          failures.push(id + ': not every leading-edge slat segment deployed from its rest position');
        }
        if (turboprop) {
          const propDelta = visual.parts.engines.map((engine, index) => engine.prop.rotation.x - propStart[index]);
          if (propDelta.length !== 2 || Math.abs(propDelta[0]) < 1e-5 || Math.abs(propDelta[1]) < 1e-5
            || Math.sign(propDelta[0]) === Math.sign(propDelta[1])) {
            failures.push(id + ': twin turboprop propellers are not both rotating in opposite directions');
          }
        }
        const movingSurfaces = [
          ...visual.parts.flaps, ...visual.parts.slats, ...visual.parts.ailerons, ...visual.parts.spoilers,
        ];
        for (const surface of movingSurfaces) {
          const values = [
            surface.piv.position.x, surface.piv.position.y, surface.piv.position.z,
            surface.piv.quaternion.x, surface.piv.quaternion.y, surface.piv.quaternion.z, surface.piv.quaternion.w,
          ];
          if (values.some((value) => !Number.isFinite(value))) {
            failures.push(id + ': a flap/slat/wing control pivot became non-finite during flex animation');
            break;
          }
        }
        const expectedReferenceWingMount = ['E170','E175','E190','E195','E290','E175E2','E195E2'];
        if (expectedReferenceWingMount.includes(id)) {
          const audited = visual.parts.engines.filter((engine) => engine.mountAudit);
          if (audited.length !== 2) {
            failures.push(id + ': both reference-positioned wing engines need an under-wing clearance audit; got ' + audited.length);
          }
          for (const engine of audited) {
            const audit = engine.mountAudit;
            const measuredClearance = audit.wingLowerY - ((engine.flexBaseY ?? engine.group.position.y) + audit.nacelleTopRadius);
            if (!Number.isFinite(measuredClearance) || measuredClearance < audit.clearance - 0.015
              || measuredClearance > audit.clearance + 0.015) {
              failures.push(id + ': engine nacelle is not consistently placed below the local wing skin (' + measuredClearance + ' m)');
            }
          }
        }
        for (const engine of visual.parts.engines) {
          if (TYPES[id].engines.type === 'turbofan' && Math.abs(engine.group.position.z) > 1 && !engine.pylon) {
            failures.push(id + ': wing-mounted turbofan engine is missing its pylon assembly');
            break;
          }
          if (engine.pylon) {
            const flexOffset = visual.wingFlexCurrent * (engine.flexWeight || 0);
            if (Math.abs(engine.group.position.y - engine.flexBaseY - flexOffset) > 1e-5
              || Math.abs(engine.pylon.position.y - flexOffset) > 1e-5) {
              failures.push(id + ': engine pylon does not follow the wing-flexed nacelle');
              break;
            }
          }
        }
        checkedHigh.push(id);
        visual.dispose();
      } catch (error) { failures.push(id + ' detailed: ' + (error?.stack || error?.message || String(error))); }
    }
    return { types: ids.length, profilesChecked, checkedHigh, failures };
  });
  console.log('Aircraft model geometry smoke test: ' + JSON.stringify(aircraftModels));
  assert.deepEqual(aircraftModels.failures, [], aircraftModels.failures.join('\\n'));

  const finalDiagnostics = await page.evaluate(() => ({
    preexisting: window.__skyGlDiagnostics.preexisting,
    trace: window.__skyGlDiagnostics.trace,
    contextLost: window.__skyGlDiagnostics.contextLost(),
  }));
  console.log('Final WebGL trace: ' + JSON.stringify(finalDiagnostics));
  assert.deepEqual(failures, [], failures.join('\n'));
  console.log('Browser start-flight smoke test passed for gate-ready, engines-running, cold-and-dark, runway and 10 nm final starts.');
} finally {
  await browser?.close();
  await new Promise((resolveClose) => server.close(resolveClose));
}
