// Interactive electronic flight bag for the simulated Aerisia / Solaria world.
import { WORLD } from '../world/geography.js?airport-gate-frame-01';
import { bestRunwayEnd } from '../sim/nav.js?airport-gate-frame-01';
import { NM, KT, FT, clamp } from '../core/math.js';

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmt = (n, d = 0) => Number.isFinite(Number(n)) ? Number(n).toFixed(d) : '—';

export class FlightTablet {
  constructor({ container, aircraft, airports, cities, getWeather, isParkedAtGate, onDestinationChange }) {
    this.container = container;
    this.P = aircraft;
    this.airports = airports || [];
    this.cities = cities || [];
    this.getWeather = getWeather || (() => ({ windDir: 0, windSpd: 0 }));
    this.isParkedAtGate = isParkedAtGate || (() => false);
    this.onDestinationChange = onDestinationChange || (() => false);
    this.page = 'MAP';
    this.zoom = 1;
    this.panX = 0;
    this.panY = 0;
    this.pointer = null;
    this.selectedAirport = this.P.dest?.id || '';
    this.acc = 1;
    this.destroyed = false;
    this._build();
  }
  _build() {
    if (!this.container) return;
    this.container.innerHTML = [
      '<div class="efb-shell">',
      '<div class="efb-head"><div><span class="efb-kicker">SKYREACH / FLIGHT DECK</span><strong>Electronic Flight Bag</strong><small id="efbAircraft"></small></div><button type="button" data-efb-close aria-label="Close tablet">✕</button></div>',
      '<div class="efb-tabs">',
      ['MAP', 'PERF', 'TAKEOFF', 'LANDING', 'CHECKLIST', 'COPILOT'].map((x) => '<button type="button" data-efb-page="' + x + '">' + x + '</button>').join(''),
      '</div>',
      '<div id="efbContent" class="efb-content"></div>',
      '<div class="efb-foot"><span id="efbStatus">SIMULATED FLIGHT DATA</span><span>SKYREACH EFB</span></div>',
      '</div>',
    ].join('');
    this.content = this.container.querySelector('#efbContent');
    this._clickHandler = (e) => this._click(e);
    this._submitHandler = (e) => this._submit(e);
    this._changeHandler = (e) => this._change(e);
    this.container.addEventListener('click', this._clickHandler);
    this.container.addEventListener('submit', this._submitHandler);
    this.container.addEventListener('change', this._changeHandler);
    this._render();
  }
  show(page = 'MAP') {
    if (!this.container) return;
    this.container.classList.remove('hidden');
    this.setPage(page);
  }
  hide() {
    if (this.container) this.container.classList.add('hidden');
  }
  setPage(page) {
    const valid = ['MAP', 'PERF', 'TAKEOFF', 'LANDING', 'CHECKLIST', 'COPILOT'];
    this.page = valid.includes(page) ? page : 'MAP';
    this._render();
  }
  _click(e) {
    const close = e.target.closest('[data-efb-close]');
    if (close) { this.hide(); return; }
    const tab = e.target.closest('[data-efb-page]');
    if (tab) { this.setPage(tab.dataset.efbPage); return; }
    const action = e.target.closest('[data-efb-action]');
    if (action) {
      const key = action.dataset.efbAction;
      if (key === 'zoom-in') this.zoom = clamp(this.zoom * 1.35, 0.65, 8);
      else if (key === 'zoom-out') this.zoom = clamp(this.zoom / 1.35, 0.65, 8);
      else if (key === 'world') { this.zoom = 1; this.panX = 0; this.panY = 0; }
      else if (key === 'set-destination') this._setDestination();
      else if (key === 'copilot-send') this._sendCopilot();
      else if (key === 'copilot-stop') this.P.copilot?.command('cancel');
      else if (key === 'reset-copilot') this.P.copilot?.reset();
      else if (key.startsWith('switch:')) this._toggleSwitch(key.slice(7));
      this._render();
    }
  }
  _submit(e) {
    if (e.target.id !== 'efbCopilotForm') return;
    e.preventDefault();
    this._sendCopilot();
    this._render();
  }
  _change(e) {
    if (e.target.id === 'efbDestination') this.selectedAirport = e.target.value;
  }
  _sendCopilot() {
    const input = this.container.querySelector('#efbCopilotInput');
    if (!input) return;
    const text = input.value.trim();
    if (!text) return;
    this.P.copilot?.command(text);
    input.value = '';
  }
  _setDestination() {
    const id = this.selectedAirport;
    if (!this.isParkedAtGate()) {
      const status = this.container.querySelector('#efbStatus');
      if (status) status.textContent = 'DESTINATION EDIT REQUIRES PARKED GATE';
      return;
    }
    const result = this.onDestinationChange(id);
    if (result === false) {
      const status = this.container.querySelector('#efbStatus');
      if (status) status.textContent = 'ROUTE UPDATE NOT COMPLETED';
      return;
    }
    this.P = this.P || null;
    this.selectedAirport = this.P.dest?.id || id;
    this._render();
  }
  _toggleSwitch(key) {
    const s = this.P.sys.sw;
    const sys = this.P.sys;
    if (key === 'battery') s.bat = !s.bat;
    else if (key === 'external') s.extPwr = !s.extPwr;
    else if (key === 'apu-master') s.apuMaster = !s.apuMaster;
    else if (key === 'apu-start' && s.apuMaster && s.bat) s.apuStart = true;
    else if (key === 'apu-gen') s.apuGen = !s.apuGen;
    else if (key === 'apu-bleed') s.apuBleed = !s.apuBleed;
    else if (key === 'fuel-pumps') { s.pumpL = s.pumpL.map(() => !s.pumpL[0]); s.pumpR = s.pumpR.map(() => !s.pumpR[0]); s.pumpC = s.pumpC.map(() => !s.pumpC[0]); }
    else if (key === 'ir') s.irMode = s.irMode.every((v) => v === 2) ? [0, 0, 0] : [1, 1, 1];
    else if (key === 'align-nav' && sys.irAligned?.every(Boolean)) s.irMode = [2, 2, 2];
  }
  _weather(airport) {
    try { return this.getWeather(airport) || { windDir: 0, windSpd: 0, type: '—' }; }
    catch { return { windDir: 0, windSpd: 0, type: '—' }; }
  }
  _runway(airport, operation) {
    if (!airport) return null;
    const w = this._weather(airport);
    return bestRunwayEnd(airport, w.windDir || 0, w.windSpd || 0, this.P.t, { operation }) ||
      (airport.runways?.[0]?.ends?.[0] ? { rw: airport.runways[0], end: airport.runways[0].ends[0] } : null);
  }
  _performance() {
    const P = this.P, fm = P.fm, t = P.t, ap = P.ap;
    const routeNm = ap.route?.total ? ap.route.total / NM : 0;
    const mtow = Math.max(1, t.mass?.mtow || fm.mass || 1);
    const weightPct = clamp((fm.mass / mtow) * 100, 0, 150);
    const vref = Math.round(t.vref || 100);
    const vr = Math.round(t.vr || (vref + 8));
    const v1 = Math.round(vr * 0.94);
    const v2 = Math.round(vr * 1.08);
    const engineCount = Math.max(1, fm.eng.length);
    const accel = clamp(((t.thrust || 30000) * engineCount / Math.max(1, fm.mass)) * 0.8, 0.6, 2.8);
    const takeoffRoll = Math.round(Math.pow(vr * KT, 2) / (2 * accel) * 1.15 + 250);
    const landingRoll = Math.round(Math.pow(vref * KT, 2) / (2 * 0.18 * 9.81) + 300);
    return { routeNm, mtow, weightPct, v1, vr, v2, vref, takeoffRoll, landingRoll };
  }
  _airportSelect() {
    return '<label class="efb-dest">Destination <select id="efbDestination">' +
      this.airports.filter((a) => a.id !== this.P.dep?.id).map((a) => '<option value="' + esc(a.id) + '"' + (a.id === this.selectedAirport ? ' selected' : '') + '>' + esc(a.id + ' — ' + a.name) + '</option>').join('') +
      '</select><button type="button" data-efb-action="set-destination" ' + (this.isParkedAtGate() ? '' : 'disabled') + '>Update route</button></label>';
  }
  _mapPage() {
    return '<div class="efb-toolbar"><button type="button" data-efb-action="zoom-in">+</button><button type="button" data-efb-action="zoom-out">−</button><button type="button" data-efb-action="world">Whole world</button>' + this._airportSelect() + '</div>' +
      '<canvas id="efbMap" class="efb-map" aria-label="Interactive map of the simulated world"></canvas>' +
      '<div class="efb-hint">Drag to pan · Mouse wheel to zoom · Select an airport marker to set a destination. The line shows the loaded FMC route.</div>';
  }
  _metric(label, value, note = '') {
    return '<div class="efb-metric"><span>' + esc(label) + '</span><strong>' + esc(value) + '</strong><small>' + esc(note) + '</small></div>';
  }
  _perfPage() {
    const p = this._performance();
    const fm = this.P.fm;
    return '<div class="efb-sectionTitle">FLIGHT PERFORMANCE / SIMULATION ESTIMATES</div><div class="efb-metrics">' +
      this._metric('Gross weight', fmt(fm.mass / 1000, 1) + ' t', fmt(p.weightPct) + '% of max takeoff weight') +
      this._metric('Fuel onboard', fmt(fm.fuel / 1000, 1) + ' t', fmt((fm.fuel / Math.max(1, this.P.t.mass.fuel)) * 100) + '% of type fuel capacity') +
      this._metric('Route distance', fmt(p.routeNm) + ' NM', (this.P.ap.route?.orig || this.P.dep?.id || '—') + ' → ' + (this.P.ap.route?.dest || this.P.dest?.id || '—')) +
      this._metric('Takeoff speeds', 'V1 ' + p.v1 + ' / VR ' + p.vr + ' / V2 ' + p.v2 + ' kt', 'Simplified aircraft-profile estimate') +
      this._metric('Approach reference', p.vref + ' kt', 'Aircraft reference speed; not live dispatch data') +
      this._metric('Estimated takeoff roll', fmt(p.takeoffRoll) + ' m', 'Simplified simulator estimate; verify runway and conditions') +
      this._metric('Estimated landing roll', fmt(p.landingRoll) + ' m', 'Simplified simulator estimate; not certified performance') +
      '</div><p class="efb-note">Performance figures are generated by Skyreach for gameplay. They are not real aircraft performance calculations, dispatch data or operating instructions.</p>';
  }
  _takeoffPage() {
    const p = this._performance(), a = this.P.dep, r = this._runway(a, 'departure'), w = this._weather(a);
    const rw = r ? r.rw : null, end = r ? r.end : null;
    const margin = rw ? rw.len - p.takeoffRoll : null;
    return '<div class="efb-sectionTitle">TAKEOFF BRIEF</div><div class="efb-metrics">' +
      this._metric('Departure', a ? a.id + ' — ' + a.name : '—') +
      this._metric('Recommended runway', end ? end.name : 'No runway data', rw ? fmt(rw.len) + ' m available' : '') +
      this._metric('Wind', fmt(w.windDir) + '° / ' + fmt(w.windSpd / KT) + ' kt', w.type || 'Regional simulated weather') +
      this._metric('V-speeds', 'V1 ' + p.v1 + ' · VR ' + p.vr + ' · V2 ' + p.v2 + ' kt') +
      this._metric('Takeoff flap setting', this.P.fm.detents[Math.min(2, this.P.fm.detents.length - 1)]?.name || '—', 'Aircraft-specific detent list') +
      this._metric('Runway margin', rw ? fmt(margin) + ' m' : '—', 'Runway length minus simplified estimated roll') +
      this._metric('Departure configuration', 'Gear ' + (this.P.fm.ctl.gearDown ? 'DOWN' : 'UP') + ' · Park brake ' + (this.P.fm.ctl.park ? 'SET' : 'RELEASED'), 'Live simulator state') +
      '</div><p class="efb-note">Check the in-simulator warnings, runway selection and ATC state. All figures on this page are simulated estimates.</p>';
  }
  _landingPage() {
    const p = this._performance(), a = this.P.dest, r = this._runway(a, 'arrival'), w = this._weather(a);
    const end = r ? r.end : null, rw = r ? r.rw : null;
    const ils = this.P.ap.ils || this.P.ap.route?.ils || end?.ils;
    return '<div class="efb-sectionTitle">LANDING BRIEF</div><div class="efb-metrics">' +
      this._metric('Destination', a ? a.id + ' — ' + a.name : '—') +
      this._metric('Arrival runway', end ? end.name : 'No runway data', rw ? fmt(rw.len) + ' m available' : '') +
      this._metric('Approach wind', fmt(w.windDir) + '° / ' + fmt(w.windSpd / KT) + ' kt', w.type || 'Regional simulated weather') +
      this._metric('ILS', ils ? ils.ident + ' / ' + ils.freq + ' MHz' : 'Not tuned', ils ? 'Runway ' + ils.rwy + ' · course ' + fmt(ils.course) + '°' : 'Use the loaded FMC arrival') +
      this._metric('Reference approach speed', p.vref + ' kt', 'Aircraft reference value') +
      this._metric('Estimated landing roll', fmt(p.landingRoll) + ' m', 'Simplified simulator estimate') +
      this._metric('Landing configuration', 'Gear ' + (this.P.fm.ctl.gearDown ? 'DOWN' : 'UP') + ' · Flaps ' + (this.P.fm.detents[this.P.fm.ctl.flapIdx]?.name || '—'), 'Live simulator state') +
      this._metric('Autobrake', this.P.sys.sw.autobrake || 'OFF', 'Current simulator setting') +
      '</div><p class="efb-note">Briefing values are for the game only. Monitor the simulator PFD, navigation display and system warnings.</p>';
  }
  _checklistPage() {
    const s = this.P.sys.sw, sys = this.P.sys, fm = this.P.fm;
    const row = (label, value, key, need = true) => '<div class="efb-check"><span><strong>' + esc(label) + '</strong><small>' + esc(value) + '</small></span><button type="button" data-efb-action="switch:' + key + '">' + (need ? 'TOGGLE' : 'SET') + '</button></div>';
    return '<div class="efb-sectionTitle">COLD-AND-DARK / STARTUP CHECKLIST</div><div class="efb-checklist">' +
      row('Battery', s.bat ? 'ON' : 'OFF', 'battery', true) +
      row('External power', s.extPwr && sys.gpuAvail ? 'CONNECTED' : (sys.gpuAvail ? 'AVAILABLE / NOT CONNECTED' : 'NOT AVAILABLE'), 'external', true) +
      row('APU master', s.apuMaster ? 'ON' : 'OFF', 'apu-master', true) +
      row('APU start', sys.apuAvail ? 'AVAILABLE' : (sys.apuStarting ? 'STARTING' : 'OFF'), 'apu-start', true) +
      row('APU generator', s.apuGen ? 'ON' : 'OFF', 'apu-gen', true) +
      row('APU bleed', s.apuBleed ? 'ON' : 'OFF', 'apu-bleed', true) +
      row('Fuel pumps', s.pumpL.every(Boolean) && s.pumpR.every(Boolean) ? 'ON' : 'OFF', 'fuel-pumps', true) +
      row('Inertial reference', sys.irAligned?.every(Boolean) ? 'ALIGNED' : 'NOT ALIGNED', s.irMode?.every((v) => v === 2) ? 'NAV' : 'OFF / ALIGN', 'ir') +
      '<div class="efb-check"><span><strong>Engine status</strong><small>' + esc(fm.eng.filter((e) => e.running).length + ' / ' + fm.eng.length + ' running') + '</small></span><span class="efb-live">' + (fm.eng.every((e) => e.running) ? 'READY' : 'IN PROGRESS') + '</span></div>' +
      '<div class="efb-check"><span><strong>AI Copilot</strong><small>' + esc(this.P.copilot?.status || 'Standby') + '</small></span><button type="button" data-efb-page="COPILOT">OPEN</button></div>' +
      '</div><p class="efb-note">You can operate the same systems using the 3D overhead switches. Checklist toggles only affect the simulator switch state.</p>';
  }
  _copilotPage() {
    const c = this.P.copilot;
    const logs = (c?.logs || []).slice(-8).map((x) => '<div class="efb-chatline ' + (x.kind === 'warn' ? 'warning' : '') + '">' + esc(x.message) + '</div>').join('');
    const steps = c?.steps || [];
    const progress = c?.progress || 0;
    const stepRows = steps.slice(0, 18).map((s, i) => '<div class="efb-step ' + esc(s.state) + '"><span>' + (i + 1) + '. ' + esc(s.name) + '</span><strong>' + esc(s.state.toUpperCase()) + '</strong></div>').join('');
    return '<div class="efb-sectionTitle">AIRCRAFT-AWARE SIMULATOR COPILOT</div>' +
      '<div class="efb-copilotSummary"><strong>' + esc(this.P.t.name) + '</strong><span id="efbCopilotPhase">' + esc((c?.phase || 'idle').toUpperCase()) + ' · ' + progress + '%</span></div>' +
      '<div class="efb-progress"><i id="efbCopilotProgress" style="width:' + progress + '%"></i></div>' +
      '<div class="efb-copilotCurrent" id="efbCopilotCurrent">Current task: ' + esc(c?.currentStep || 'Standby') + '</div>' +
      '<div class="efb-chat" id="efbChatLog">' + (logs || '<div class="efb-chatline muted">Ask the copilot to start the selected aircraft, check status, or cancel.</div>') + '</div>' +
      '<form id="efbCopilotForm" class="efb-chatForm"><input id="efbCopilotInput" maxlength="120" autocomplete="off" placeholder="Copilot, start the ' + esc(this.P.t.name) + '"><button type="submit">SEND</button></form>' +
      '<div class="efb-rowActions"><button type="button" data-efb-action="copilot-send">Send command</button><button type="button" data-efb-action="copilot-stop">Cancel sequence</button><button type="button" data-efb-action="reset-copilot">Clear log</button></div>' +
      '<div class="efb-steps" id="efbSteps">' + (stepRows || '<div class="efb-note">No active startup sequence.</div>') + '</div>' +
      '<p class="efb-note">The copilot is built into Skyreach and follows the loaded aircraft profile. It handles simulated power-up, system checks, alignment and engine sequencing. The player retains route, weather, ATC, taxi and flight-decision responsibilities.</p>';
  }
  _render() {
    if (!this.content) return;
    const pages = {
      MAP: () => this._mapPage(),
      PERF: () => this._perfPage(),
      TAKEOFF: () => this._takeoffPage(),
      LANDING: () => this._landingPage(),
      CHECKLIST: () => this._checklistPage(),
      COPILOT: () => this._copilotPage(),
    };
    this.content.innerHTML = (pages[this.page] || pages.MAP)();
    this.container.querySelectorAll('[data-efb-page]').forEach((b) => b.classList.toggle('active', b.dataset.efbPage === this.page));
    const a = this.container.querySelector('#efbAircraft');
    if (a) a.textContent = this.P.t.name + ' / ' + this.P.typeId;
    if (this.page === 'MAP') { this._drawMap(); this._attachMapEvents(); }
  }
  _drawMap() {
    const canvas = this.container?.querySelector('#efbMap');
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(rect.width * dpr), h = Math.round(rect.height * dpr);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const g = canvas.getContext('2d');
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const W = rect.width, H = rect.height;
    g.fillStyle = '#061727'; g.fillRect(0, 0, W, H);
    const worldW = WORLD.x1 - WORLD.x0, worldH = WORLD.z1 - WORLD.z0;
    const base = Math.min(W / worldW, H / worldH) * this.zoom;
    const cx = (WORLD.x0 + WORLD.x1) / 2, cz = (WORLD.z0 + WORLD.z1) / 2;
    const sx = (x) => W / 2 + this.panX + (x - cx) * base;
    const sy = (z) => H / 2 + this.panY + (z - cz) * base;
    g.strokeStyle = 'rgba(105,171,205,.16)'; g.lineWidth = 1;
    for (let x = 0; x <= W; x += 48) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
    for (let y = 0; y <= H; y += 48) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
    const land = (points, fill) => {
      g.beginPath(); points.forEach((p, i) => i ? g.lineTo(sx(p[0]), sy(p[1])) : g.moveTo(sx(p[0]), sy(p[1]))); g.closePath();
      g.fillStyle = fill; g.fill(); g.strokeStyle = 'rgba(151,199,162,.55)'; g.lineWidth = 1.4; g.stroke();
    };
    land([[-104000,-60000],[-90000,-95000],[-42000,-104000],[20000,-90000],[76000,-51000],[103000,-10000],[95000,56000],[56000,94000],[-5000,105000],[-71000,80000],[-103000,30000]], '#244a3c');
    land([[344000,-80000],[380000,-104000],[443000,-95000],[487000,-51000],[489000,30000],[458000,87000],[405000,102000],[356000,68000],[333000,10000]], '#31513f');
    const islands = this.cities.filter((c) => c.x > 90000 && c.x < 345000);
    islands.forEach((c, i) => {
      const x = sx(c.x), y = sy(c.z), r = Math.max(2.2, Math.min(10, c.r * base * 0.48));
      g.fillStyle = i % 2 ? '#365d49' : '#2c5544'; g.beginPath(); g.ellipse(x, y, r * 1.5, r * 0.8, -0.2, 0, Math.PI * 2); g.fill();
    });
    g.fillStyle = 'rgba(223,236,247,.8)'; g.font = '600 12px system-ui'; g.textAlign = 'center';
    g.fillText('AERISIA', sx(-10000), sy(-85000));
    g.fillText('ISLAND CHAIN', sx(220000), sy(-90000));
    g.fillText('SOLARIA', sx(405000), sy(-83000));
    const route = this.P.ap.route;
    if (route?.legs?.length > 1) {
      g.beginPath();
      route.legs.forEach((leg, i) => i ? g.lineTo(sx(leg.x), sy(leg.z)) : g.moveTo(sx(leg.x), sy(leg.z)));
      g.strokeStyle = '#45d4ff'; g.lineWidth = 2.8; g.setLineDash([7, 4]); g.stroke(); g.setLineDash([]);
      route.legs.forEach((leg, i) => {
        if (i === 0 || i === route.legs.length - 1 || leg.kind === 'fix') {
          g.beginPath(); g.arc(sx(leg.x), sy(leg.z), 3, 0, Math.PI * 2); g.fillStyle = '#8ceaff'; g.fill();
        }
      });
    }
    this.airports.forEach((a) => {
      const x = sx(a.x), y = sy(a.z);
      if (x < -28 || x > W + 28 || y < -18 || y > H + 18) return;
      g.beginPath(); g.arc(x, y, a.id === this.P.dep?.id || a.id === this.P.dest?.id ? 4.5 : 2.8, 0, Math.PI * 2);
      g.fillStyle = a.id === this.P.dest?.id ? '#ffca63' : a.id === this.P.dep?.id ? '#75ec9b' : '#d9edf8'; g.fill();
      if (this.zoom > 0.9) { g.fillStyle = '#e7f3fb'; g.font = '10px ui-monospace, monospace'; g.textAlign = 'left'; g.fillText(a.id, x + 5, y - 5); }
    });
    const fm = this.P.fm, px = sx(fm.pos.x), py = sy(fm.pos.z);
    g.save(); g.translate(px, py); g.rotate((fm.heading || 0) * Math.PI / 180);
    g.beginPath(); g.moveTo(0, -9); g.lineTo(5, 7); g.lineTo(0, 4); g.lineTo(-5, 7); g.closePath();
    g.fillStyle = '#ff704d'; g.fill(); g.restore();
    g.fillStyle = '#d6e6f0'; g.font = '11px system-ui'; g.textAlign = 'left';
    g.fillText('AIRCRAFT', Math.min(W - 75, px + 8), Math.max(12, py + 15));
    canvas._mapTransform = { sx, sy, base, cx, cz, W, H };
  }
  _mapPointerDown(e) {
    this.pointer = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0, startX: e.clientX, startY: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  _mapPointerMove(e) {
    if (!this.pointer || this.pointer.id !== e.pointerId) return;
    const dx = e.clientX - this.pointer.x, dy = e.clientY - this.pointer.y;
    this.pointer.moved += Math.abs(dx) + Math.abs(dy);
    this.panX += dx; this.panY += dy;
    this.pointer.x = e.clientX; this.pointer.y = e.clientY;
    this._drawMap();
  }
  _mapPointerUp(e) {
    const state = this.pointer;
    if (!state || state.id !== e.pointerId) return;
    this.pointer = null;
    if (state.moved > 7) return;
    const canvas = e.currentTarget, t = canvas._mapTransform;
    if (!t) return;
    const x = (e.clientX - canvas.getBoundingClientRect().left - t.W / 2 - this.panX) / t.base + t.cx;
    const z = (e.clientY - canvas.getBoundingClientRect().top - t.H / 2 - this.panY) / t.base + t.cz;
    const nearest = this.airports.map((a) => ({ a, d: Math.hypot(a.x - x, a.z - z) })).sort((a, b) => a.d - b.d)[0];
    if (nearest && nearest.d < 16 / t.base) {
      this.selectedAirport = nearest.a.id;
      const sel = this.container.querySelector('#efbDestination');
      if (sel) sel.value = nearest.a.id;
      const status = this.container.querySelector('#efbStatus');
      if (status) status.textContent = 'SELECTED ' + nearest.a.id + (this.isParkedAtGate() ? ' · READY TO UPDATE' : ' · PARK AT A GATE TO EDIT ROUTE');
      this._drawMap();
    }
  }
  _attachMapEvents() {
    const canvas = this.container?.querySelector('#efbMap');
    if (!canvas || canvas._efbBound) return;
    canvas._efbBound = true;
    canvas.addEventListener('pointerdown', (e) => this._mapPointerDown(e));
    canvas.addEventListener('pointermove', (e) => this._mapPointerMove(e));
    canvas.addEventListener('pointerup', (e) => this._mapPointerUp(e));
    canvas.addEventListener('pointercancel', () => { this.pointer = null; });
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.zoom = clamp(this.zoom * (e.deltaY < 0 ? 1.18 : 0.85), 0.65, 8);
      this._drawMap();
    }, { passive: false });
  }
  _updateCopilot() {
    const c = this.P.copilot;
    if (!c || !this.container) return;
    const phase = this.container.querySelector('#efbCopilotPhase');
    const bar = this.container.querySelector('#efbCopilotProgress');
    const current = this.container.querySelector('#efbCopilotCurrent');
    const log = this.container.querySelector('#efbChatLog');
    const stepsEl = this.container.querySelector('#efbSteps');
    if (phase) phase.textContent = c.phase.toUpperCase() + ' · ' + c.progress + '%';
    if (bar) bar.style.width = c.progress + '%';
    if (current) current.textContent = 'Current task: ' + c.currentStep;
    if (log) log.innerHTML = c.logs.slice(-8).map((x) => '<div class="efb-chatline ' + (x.kind === 'warn' ? 'warning' : '') + '">' + esc(x.message) + '</div>').join('') || '<div class="efb-chatline muted">Ask the copilot to start the selected aircraft, check status, or cancel.</div>';
    if (stepsEl) stepsEl.innerHTML = c.steps.slice(0, 18).map((x, i) => '<div class="efb-step ' + esc(x.state) + '"><span>' + (i + 1) + '. ' + esc(x.name) + '</span><strong>' + esc(x.state.toUpperCase()) + '</strong></div>').join('') || '<div class="efb-note">No active startup sequence.</div>';
  }
  update(dt) {
    if (this.destroyed || !this.container || this.container.classList.contains('hidden')) return;
    this.acc += dt || 0;
    if (this.acc < 0.5) return;
    this.acc = 0;
    const status = this.container?.querySelector('#efbStatus');
    if (status) status.textContent = this.isParkedAtGate() ? 'PARKED AT GATE · ROUTE EDIT ENABLED' : 'SIMULATED FLIGHT DATA · ROUTE EDIT AT GATE ONLY';
    const aircraft = this.container?.querySelector('#efbAircraft');
    if (aircraft) aircraft.textContent = this.P.t.name + ' / ' + this.P.typeId;
    if (this.page === 'MAP') this._drawMap();
    else if (this.page === 'COPILOT') this._updateCopilot();
    else this._render();
  }
  destroy() {
    this.destroyed = true;
    if (this.container) {
      this.container.removeEventListener('click', this._clickHandler);
      this.container.removeEventListener('submit', this._submitHandler);
      this.container.removeEventListener('change', this._changeHandler);
      this.container.classList.add('hidden'); this.container.innerHTML = '';
    }
    this.pointer = null;
  }
}
