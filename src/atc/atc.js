// Air traffic control: clearance delivery, ground, tower, departure, center and approach for every
// airport. The player talks to ATC from the ATC panel (T, then number keys) and must be tuned to the
// right frequency (COM1). AI aircraft make their own calls; you hear them when tuned to the same frequency.
// Handoffs happen when you leave a facility's area ("contact Departure on 118.875").
import { AIRPORTS, airportById } from '../world/geography.js';
import { taxiPath, holdNodeForEnd } from '../world/airportLayout.js';
import { freqsFor, CENTER, bestRunwayEnd } from '../sim/nav.js';
import { KT, FT, NM, DEG, clamp, angDiff, vecHeading, wrap360, headingVec } from '../core/math.js';

const $ = (id) => document.getElementById(id);
const KIND_NAME = { atis: 'Information', del: 'Clearance', gnd: 'Ground', twr: 'Tower', app: 'Approach', dep: 'Departure', ctr: 'Center' };
const RANGE = { atis: 60000, del: 15000, gnd: 9000, twr: 30000, app: 90000, dep: 90000, ctr: 400000 };
const LETTERS = 'ALPHA BRAVO CHARLIE DELTA ECHO FOXTROT GOLF HOTEL INDIA JULIETT KILO LIMA MIKE NOVEMBER OSCAR PAPA QUEBEC ROMEO SIERRA TANGO UNIFORM VICTOR WHISKEY XRAY YANKEE ZULU'.split(' ');
const DIG = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'niner'];
const short = (ap) => ap.name.replace(/ (Intl|International|Regional|Airport|Field|Airfield|Municipal)$/i, '');
const fmtAlt = (ft) => (ft >= 18000 ? `FL${Math.round(ft / 100)}` : `${Math.round(ft / 100) * 100}`.replace(/(\d)(?=(\d{3})+$)/, '$1,'));
const sqk = () => String(1000 + Math.floor(Math.random() * 6000)).replace(/[89]/g, '7');
const fmtFreq = (f) => (+f).toFixed(3);
const rwyRoute = (route) => route.filter((n) => n && !/^G\d+$|\//.test(n));

// text → speech friendly phrasing (runways, frequencies, flight levels, headings)
function speechify(s) {
  return s
    .replace(/<[^>]+>/g, '')
    .replace(/\bFL(\d{2,3})\b/g, (m, d) => 'flight level ' + d.split('').map((c) => DIG[+c]).join(' '))
    .replace(/\b(\d{3})\.(\d{1,3})\b/g, (m, a, b) => a.split('').map((c) => DIG[+c]).join(' ') + ' decimal ' + b.split('').map((c) => DIG[+c]).join(' '))
    .replace(/runway (\d{2})([LRC]?)/gi, (m, n, s2) => 'runway ' + n.split('').map((c) => DIG[+c]).join(' ') + (s2 === 'L' ? ' left' : s2 === 'R' ? ' right' : s2 === 'C' ? ' center' : ''))
    .replace(/heading (\d{3})/gi, (m, n) => 'heading ' + n.split('').map((c) => DIG[+c]).join(' '))
    .replace(/squawk (\d{4})/gi, (m, n) => 'squawk ' + n.split('').map((c) => DIG[+c]).join(' '))
    .replace(/\b([A-Z])(\d)\b/g, (m, a, d) => a + ' ' + DIG[+d]);
}

export class ATC {
  constructor(G) {
    this.G = G; this.panelOpen = false; this.queue = []; this.busyT = 0; this.voice = true;
    this.fac = new Map(); // freq -> facility
    for (const ap of AIRPORTS) {
      const f = freqsFor(ap);
      for (const k of Object.keys(f)) if (f[k]) this.fac.set(f[k], { kind: k, ap, freq: f[k], name: `${short(ap)} ${KIND_NAME[k]}` });
    }
    for (const c of CENTER) this.fac.set(c.freq, { kind: 'ctr', ap: null, freq: c.freq, name: c.name, test: c.test });
    this.atisLetter = Math.floor(Math.random() * 26);
    this.voices = [];
    try { if (window.speechSynthesis) { const lv = () => { this.voices = speechSynthesis.getVoices().filter((v) => /^en/i.test(v.lang)); }; lv(); speechSynthesis.onvoiceschanged = lv; } } catch (e) { /* no speech */ }
  }
  // ------------------------------------------------------------------ facilities
  facFor(ap, kind) {
    const f = freqsFor(ap);
    let k = kind;
    if (!f[k]) k = kind === 'del' ? 'gnd' : kind === 'dep' || kind === 'app' ? null : 'twr';
    if (!k) return this.center(ap.x, ap.z);
    return this.fac.get(f[k]);
  }
  center(x, z) { const c = CENTER.find((cc) => cc.test(x, z)) || CENTER[0]; return this.fac.get(c.freq); }
  inRange(fc, p) {
    if (!fc) return false; if (fc.kind === 'ctr') return true;
    const d = Math.hypot(p.x - fc.ap.x, p.z - fc.ap.z);
    const alt = p.y - fc.ap.elev;
    // ground stations need line of sight: range grows with altitude
    return d < RANGE[fc.kind] * (fc.kind === 'gnd' || fc.kind === 'del' ? 1 : clamp(0.4 + alt / 1500, 0.4, 1.5));
  }
  // ------------------------------------------------------------------ flight start
  startFlight(P, state) {
    this.P = P; this.queue = []; this.busyT = 0;
    this.active = '121.500'; this.stby = '121.500';
    this.flight = { cleared: false, sq: sqk(), cruise: this.cruiseFor(P), depRw: null, arrRw: null, handoff: null, vfr: false };
    const s = this.flight;
    s.phase = state === 'final' ? 'final' : state === 'runway' ? 'lineup' : 'gate';
    const dep = P.dep, dest = P.dest;
    const w = this.G.weather.sample(dep.x, dep.z);
    s.depRw = this.G.traffic?.selectRunway(dep, P.t, 'departure')
      || bestRunwayEnd(dep, w.windDir, w.windSpd, P.t, { operation: 'departure' });
    if (s.phase === 'gate') { this.tune(this.facFor(dep, 'del')); this.stby = this.facFor(dep, 'gnd').freq; }
    else if (s.phase === 'lineup') { this.tune(this.facFor(dep, 'twr')); s.cleared = true; this.stby = this.facFor(dep, 'dep').freq; }
    else { this.tune(this.facFor(dest, 'twr')); s.cleared = true; s.arrRw = this.arrRunway(dest); this.stby = this.facFor(dest, 'gnd').freq; }
    this.attachRadio(P);
    this.renderPanel(true);
  }
  attachRadio(P) {
    const sim = P.sim; if (!sim) return;
    sim.comActive = () => this.active; sim.comStby = () => this.stby;
    sim.comSwap = () => this.swapRadio();
    sim.comTune = (d) => this.setStandby((Number(this.stby) || 118) + (Number(d) || 0));
    sim.comStbyNum = () => +this.stby;
  }
  setStandby(freq, refresh = true) {
    const n = Number(freq);
    if (!Number.isFinite(n)) return false;
    const channels = Math.round((136.975 - 118) / 0.025) + 1;
    let index = Math.round((n - 118) / 0.025);
    index = (index % channels + channels) % channels;
    this.stby = (118 + index * 0.025).toFixed(3);
    if (refresh) this.renderPanel(true);
    return true;
  }
  stepStandby(direction) {
    const channels = Math.round((136.975 - 118) / 0.025) + 1;
    let index = Math.round(((Number(this.stby) || 118) - 118) / 0.025);
    index = (index + (direction < 0 ? -1 : 1) + channels) % channels;
    return this.setStandby(118 + index * 0.025);
  }
  swapRadio() {
    const target = this.stby;
    if (this.flight?.handoff && target === this.flight.handoff.freq) return this.acceptHandoff();
    const previous = this.active;
    this.active = target;
    this.stby = previous;
    this.renderPanel(true);
    return true;
  }
  bindRadioControls() {
    const select = $('atcTuneSelect'), swap = $('atcSwap');
    const down = $('atcStepDown'), up = $('atcStepUp');
    if (!select || !swap || !down || !up) return;
    const ready = !!(this.P && this.flight);
    const stations = ready ? this.nearbyFacilities().filter((fc) => fc.freq !== this.active) : [];
    const unique = new Map(stations.map((fc) => [fc.freq, fc]));
    const optionsHTML = '<option value="">Select nearby station for standby…</option>' +
      [...unique.values()].map((fc) => '<option value="' + fc.freq + '">' + fc.name + ' · ' + fmtFreq(fc.freq) + '</option>').join('');
    if (select.innerHTML !== optionsHTML) select.innerHTML = optionsHTML;
    if (document.activeElement !== select) select.value = [...unique.keys()].includes(this.stby) ? this.stby : '';
    select.disabled = !ready || unique.size === 0;
    select.onchange = () => { if (select.value) this.setStandby(select.value); };
    swap.disabled = !ready;
    swap.onclick = () => this.swapRadio();
    down.disabled = !ready;
    up.disabled = !ready;
    down.onclick = () => this.stepStandby(-1);
    up.onclick = () => this.stepStandby(1);
  }
  tune(fc) { if (fc) { this.active = fc.freq; this.renderPanel(true); } }
  cruiseFor(P) {
    const d = Math.hypot(P.dest.x - P.dep.x, P.dest.z - P.dep.z);
    const gaCap = { C172: 6500, PA28: 6500, SR22: 9500, BE58: 9500, C208: 10500, PC12: 25000 }[P.typeId];
    const ft = gaCap ? clamp(Math.round((d / 1000) * 0.06) * 1000 + 500, 3500, gaCap) : clamp(Math.round((d / 1000) * 0.09) * 1000, 9000, P.t.cat === 'turboprop' ? 24000 : Math.min(37000, P.t.ceiling || 37000));
    // semicircular rule: eastbound odd, westbound even
    const brg = vecHeading(P.dest.x - P.dep.x, P.dest.z - P.dep.z);
    let fl = Math.round(ft / 1000);
    if ((brg < 180) !== (fl % 2 === 1)) fl += 1;
    return fl * 1000;
  }
  arrRunway(ap) {
    const w = this.G.weather.sample(ap.x, ap.z);
    return this.G.traffic?.selectRunway(ap, this.P?.t, 'arrival')
      || bestRunwayEnd(ap, w.windDir, w.windSpd, this.P?.t, { operation: 'arrival' });
  }
  // ------------------------------------------------------------------ radio
  current() { return this.fac.get(this.active) || null; }
  // Select the next logical controller so COM standby is prepared for the next phase.
  nextFacility() {
    const P = this.P, s = this.flight, active = this.current()?.kind;
    if (!P || !s) return null;
    if (active === 'del') return this.facFor(P.dep, 'gnd');
    if (active === 'gnd' && s.phase === 'taxi') return this.facFor(P.dep, 'twr');
    if (active === 'gnd' && (s.phase === 'landed' || s.phase === 'taxiIn')) return null;
    if (active === 'twr' && s.phase === 'departure') return this.facFor(P.dep, 'dep');
    if (active === 'twr' && (s.phase === 'landed' || s.phase === 'taxiIn')) return this.facFor(P.dest, 'gnd');
    if (active === 'dep') return this.center(P.fm.pos.x, P.fm.pos.z);
    if (active === 'ctr') return s.phase === 'arrival' || s.phase === 'approach' ? this.facFor(P.dest, 'app') : this.center(P.fm.pos.x, P.fm.pos.z);
    if (active === 'app') return this.facFor(P.dest, 'twr');
    if (active === 'twr' && s.phase === 'final') return this.facFor(P.dest, 'gnd');
    return null;
  }
  acceptHandoff() {
    const s = this.flight, target = s && s.handoff;
    if (!target) return false;
    const old = this.current(), cs = this.P.callsign;
    this.pilotSay(old, `Contacting ${target.name} ${fmtFreq(target.freq)}, ${cs}.`);
    this.active = target.freq;
    s.handoff = null;
    const next = this.nextFacility();
    this.stby = next && next.freq !== this.active ? next.freq : (old ? old.freq : this.stby);
    this.initialCall(target);
    this.renderPanel(true);
    return true;
  }
  heard(fc) { return fc && fc.freq === this.active; }
  // queue a transmission; who: 'atc' | 'pilot' | 'ai'
  tx(who, fc, text, { cs = '', voiceKey = '' } = {}) {
    this.queue.push({ who, fc, text, cs, voiceKey });
  }
  atcSay(fc, text) { this.tx('atc', fc, text, { voiceKey: fc ? fc.name : 'atc' }); }
  pilotSay(fc, text) { this.tx('pilot', fc, text, { voiceKey: 'player' }); }
  speak(m) {
    if (!this.voice || !window.speechSynthesis || !window.SpeechSynthesisUtterance) return;
    try {
      const u = new SpeechSynthesisUtterance(speechify(m.text));
      const vs = this.voices; if (vs.length) { let h = 0; for (const c of m.voiceKey) h = (h * 31 + c.charCodeAt(0)) >>> 0; u.voice = vs[h % vs.length]; }
      u.rate = m.who === 'atc' ? 1.12 : 1.05; u.pitch = m.who === 'ai' ? 0.9 + ((m.voiceKey.length * 7) % 5) / 10 : 1; u.volume = m.who === 'ai' ? 0.7 : 0.9;
      speechSynthesis.speak(u);
    } catch (e) { /* ignore */ }
  }
  flushOne() {
    const m = this.queue.shift(); if (!m) return;
    // messages on a frequency you're not tuned to are not heard (player transmissions always show)
    if (m.who !== 'pilot' && !this.heard(m.fc)) return this.flushOne();
    const label = m.who === 'atc' ? (m.fc ? m.fc.name : 'ATC') : m.who === 'pilot' ? this.P.callsign : m.cs;
    this.G.say(m.text, m.who === 'atc' ? 'atc' : m.who === 'pilot' ? 'pilot' : 'ai', label);
    this.speak(m);
    this.busyT = 1.2 + m.text.length * 0.055;
    if (m.then) m.then();
  }
  // ------------------------------------------------------------------ AI chatter
  aiEvent(f, ev, x) {
    const ap = f.ap; if (!ap) return;
    const cs = f.callsign;
    const kind = { clearance: 'del', push: 'gnd', queue: 'gnd', taxi: 'gnd', taxiIn: 'gnd', crossing: 'gnd', crossingVacated: 'gnd', vacated: 'gnd', parked: 'gnd', ready: 'twr', lineup: 'twr', takeoff: 'twr', landingClear: 'twr', final: 'twr', touchdown: 'twr', goAround: 'twr', departure: 'dep', approach: 'app', hold: 'app', descent: 'ctr' }[ev];
    if (!kind) return;
    const fc = kind === 'ctr' ? this.center(f.x, f.z) : this.facFor(ap, kind);
    if (!this.heard(fc)) return; // only voice traffic on our frequency
    if (this.queue.length > 6) return;
    const n = fc.name; const ai = (t) => this.tx('ai', fc, t, { cs, voiceKey: cs }); const at = (t) => this.atcSay(fc, t);
    const rw = x.rw ? `runway ${x.rw}` : '';
    switch (ev) {
      case 'clearance': ai(`${n}, ${cs}, request IFR clearance to ${short(f.dest)}.`); at(`${cs}, cleared to ${short(f.dest)} as filed, climb and maintain 5,000, squawk ${sqk()}.`); break;
      case 'push': ai(`${n}, ${cs}, gate ${f.gate ? f.gate.id : ''}, request pushback.`); at(`${cs}, pushback approved, tail ${f.pushDir === 'left' ? 'left' : 'right'}.`); break;
      case 'queue': ai(`${n}, ${cs}, number ${x.position || 2} in the departure sequence, holding at the stand.`); at(`${cs}, roger, number ${x.position || 2}, hold position for your sequence.`); break;
      case 'taxi': {
        const route = rwyRoute(x.route || []);
        const routeText = route.length ? route.map((v, i) => `${i ? 'then ' : 'taxiway '}${v}`).join(', ') : 'the apron taxiway';
        ai(`${n}, ${cs}, request taxi.`);
        at(`${cs}, taxi to the holding point for runway ${x.rw} via ${routeText}; hold short of runway ${x.rw} and contact Tower when ready.`);
        break;
      }
      case 'ready': ai(`${n}, ${cs}, holding short ${rw}, ready for departure.`); at(`${cs}, hold short ${rw}; expect line-up clearance.`); break;
      case 'crossing': ai(`${n}, ${cs}, holding short, request to cross runway ${rw}.`); at(`${cs}, cross runway ${rw}, report vacated.`); break;
      case 'crossingVacated': ai(`${n}, ${cs}, runway ${rw} vacated.`); at(`${cs}, roger, runway ${rw} vacated.`); break;
      case 'lineup': at(`${cs}, ${rw}, line up and wait.`); ai(`Line up and wait ${rw}, ${cs}.`); break;
      case 'takeoff': { const w = this.G.weather.sample(ap.x, ap.z); at(`${cs}, wind ${String(Math.round(w.windDir)).padStart(3, '0')} at ${Math.round(w.windSpd / KT)}, ${rw}, cleared for takeoff.`); ai(`Cleared for takeoff ${rw}, ${cs}.`); break; }
      case 'departure': ai(`${n}, ${cs}, passing ${fmtAlt(Math.round(f.y / FT / 100) * 100)} for 5,000.`); at(`${cs}, radar contact, climb and maintain ${fmtAlt(Math.round(f.cruiseAlt / FT / 1000) * 1000)}.`); break;
      case 'descent': ai(`${n}, ${cs}, request descent.`); at(`${cs}, descend and maintain 11,000.`); break;
      case 'approach': ai(`${n}, ${cs}, descending, information ${LETTERS[this.atisLetter]}.`); at(`${cs}, expect ILS ${f.arrRw ? 'runway ' + f.arrRw.end.name : ''}, descend and maintain 4,000.`); break;
      case 'hold': at(`${cs}, traffic sequencing, hold as published, expect further clearance in five minutes.`); ai(`Holding, ${cs}.`); break;
      case 'final': ai(`${n}, ${cs}, established ILS ${rw}.`); at(`${cs}, continue approach, number one.`); break;
      case 'landingClear': { const w = this.G.weather.sample(ap.x, ap.z); at(`${cs}, wind ${String(Math.round(w.windDir)).padStart(3, '0')} at ${Math.round(w.windSpd / KT)}, ${rw}, cleared to land.`); ai(`Cleared to land ${rw}, ${cs}.`); break; }
      case 'goAround': ai(`${cs}, going around.`); at(`${cs}, roger, fly runway heading, climb 3,000.`); break;
      case 'vacated': ai(`${n}, ${cs}, vacated ${rw}.`); break;
      case 'taxiIn': at(`${cs}, taxi to gate ${x.gate} via ${rwyRoute(x.route || []).join(', ')}.`); ai(`Gate ${x.gate}, ${cs}.`); break;
      case 'parked': break;
      default: break;
    }
  }
  // ------------------------------------------------------------------ player phases
  update(dt) {
    if (this.P !== this.G?.player || !this.flight) this.ensurePlayer();
    const P = this.P; if (!P || P !== this.G.player || !this.flight) return;
    this.busyT -= dt;
    if (this.busyT <= 0 && this.queue.length) this.flushOne();
    const s = this.flight; const fm = P.fm; const p = fm.pos;
    const agl = fm.out.agl ?? 0; const altFt = p.y / FT;
    const dep = P.dep, dest = P.dest;
    const dDep = Math.hypot(p.x - dep.x, p.z - dep.z), dDest = Math.hypot(p.x - dest.x, p.z - dest.z);
    this._t = (this._t || 0) + dt;
    // automatic handoffs (only when we're actually talking to that facility)
    const cur = this.current();
    const hand = (kind, ap, msg) => {
      const to = kind === 'ctr' ? this.center(p.x, p.z) : this.facFor(ap, kind);
      if (!to || (s.handoff && s.handoff.freq === to.freq) || this.active === to.freq) return;
      s.handoff = to;
      this.stby = to.freq;
      this.atcSay(cur, `${P.callsign}, ${msg ? msg + ', ' : ''}contact ${to.name} on ${fmtFreq(to.freq)}, good day.`);
    };
    if (s.phase === 'taxi' && s.holdNode && Math.hypot(p.x - s.holdNode.x, p.z - s.holdNode.z) < 150 && cur && cur.kind === 'gnd') hand('twr', dep, `hold short runway ${s.depRw.end.name}`);
    if (s.playerCrossing) {
      const c = s.playerCrossing, axis = headingVec(c.rw.hdg);
      const across = Math.abs((p.x - c.rw.center.x) * -axis.z + (p.z - c.rw.center.z) * axis.x);
      if (across > c.rw.width / 2 + (P.t.span || 0) / 2 + 18) {
        const T = this.G.traffic;
        if (T && T.crossingLocks.get(c.key) === 'PLR') T.crossingLocks.delete(c.key);
        this.G.airports?.setStopBar?.(c.ap, c.holdNode.id, true);
        s.playerCrossing = null;
        if (s.taxiCrossings?.[0]?.holdNode.id === c.holdNode.id) s.taxiCrossings.shift();
        this.atcSay(this.facFor(c.ap, 'gnd'), `${P.callsign}, runway ${c.rw.id} vacated.`);
      }
    }
    if (s.phase === 'takeoff' && s.holdNode && !s._holdBarRestored
      && Math.hypot(p.x - s.holdNode.x, p.z - s.holdNode.z) > 95) {
      this.G.airports?.setStopBar?.(dep, s.holdNode.id, true);
      s._holdBarRestored = true;
    }
    if (s.phase === 'takeoff' && !fm.onGround && agl > 250) { s.phase = 'departure'; this.releaseRunway(); hand('dep', dep); }
    if ((s.phase === 'departure') && (altFt > 10000 || dDep > 40000)) { s.phase = 'enroute'; hand('ctr', null, 'radar service continues'); }
    if ((s.phase === 'enroute' || s.phase === 'departure') && dDest < 55000 && dDep > 30000) { s.phase = 'arrival'; s.arrRw = this.arrRunway(dest); s.lastDescentClearanceFt = null; hand('app', dest, `expect ILS runway ${s.arrRw.end.name}`); }
    // Once Approach is active, issue progressive altitude clearances from a
    // three-degree descent path instead of leaving the pilot to guess TOD.
    if ((s.phase === 'arrival' || s.phase === 'approach') && cur?.kind === 'app' && cur.ap === dest) {
      this.arrivalDescentGuidance(cur, dDest, altFt);
    }
    if ((s.phase === 'arrival' || s.phase === 'approach') && s.arrRw) {
      const e = s.arrRw.end; const u = headingVec(e.hdg); const dx = p.x - e.thr.x, dz = p.z - e.thr.z; const along = -(dx * u.x + dz * u.z);
      if (along > 0 && along < 16000 && Math.abs(dx * -u.z + dz * u.x) < 1500 && agl < 1500) { if (s.phase !== 'final') { s.phase = 'final'; hand('twr', dest, 'cleared ILS approach'); } }
    }
    if ((s.phase === 'final' || s.phase === 'landing') && fm.onGround && (fm.out.gs || 0) < 30 * KT) {
      s.phase = 'landed'; this.releaseRunway();
      const twr = this.facFor(dest, 'twr');
      if (this.active === twr.freq) hand('gnd', dest, `turn off when able`);
    }
    if (s.phase === 'pushback' && this.G.ground) { const c = this.G.ground.playerClient(); if (!c || !c.push || c.push.phase === 'done' || c.pushFinished) s.phase = 'pushed'; }
    if (this.panelOpen && this._t > 0.5) { this._t = 0; this.renderPanel(); }
  }
  releaseRunway() {
    const T = this.G.traffic;
    if (T && this.flight.rwLock && T.locks.get(this.flight.rwLock) === 'PLR') T.locks.delete(this.flight.rwLock);
    this.flight.rwLock = null;
    if (this.flight.holdNode && this.P?.dep) this.G.airports?.setStopBar?.(this.P.dep, this.flight.holdNode.id, true);
  }
  lockRunway(ap, rw) {
    const T = this.G.traffic; if (!T) return true;
    const k = T.rwKey(ap, rw), cur = T.locks.get(k), crossing = T.crossingLocks.get(k);
    if ((cur && cur !== 'PLR') || crossing) return false;
    T.locks.set(k, 'PLR'); this.flight.rwLock = k; return true;
  }
  // options for the panel based on the phase and the tuned facility
  options() {
    const P = this.P; if (!P || !this.flight) return [{ label: 'Start or select an aircraft to use ATC.', fn: null }];
    const s = this.flight; const fm = P.fm; const p = fm.pos; const cur = this.current();
    const o = [];
    const cs = P.callsign;
    if (s.handoff && this.active !== s.handoff.freq) {
      const h = s.handoff;
      o.push({ label: `Switch to ${h.name} ${fmtFreq(h.freq)}`, fn: () => this.acceptHandoff() });
    }
    if (!cur) {
      o.push({ label: `No station on ${this.active} - tune:`, fn: null });
      for (const fc of this.nearbyFacilities().slice(0, 6)) o.push({ label: `${fc.name} ${fmtFreq(fc.freq)}`, fn: () => { this.stby = this.active; this.active = fc.freq; } });
      return o.slice(0, 9);
    }
    if (!this.inRange(cur, p)) {
      o.push({ label: `${cur.name} out of range - tune:`, fn: null });
      for (const fc of this.nearbyFacilities().slice(0, 6)) o.push({ label: `${fc.name} ${fmtFreq(fc.freq)}`, fn: () => { this.stby = this.active; this.active = fc.freq; } });
      return o.slice(0, 9);
    }
    const k = cur.kind; const ap = cur.ap;
    const atDep = ap === P.dep, atDest = ap === P.dest;
    if (k === 'atis') o.push({ label: 'Listen to ATIS', fn: () => this.atis(ap) });
    // clearance (DEL, or GND at small fields)
    if ((k === 'del' || (k === 'gnd' && !freqsFor(ap).del)) && !s.cleared && fm.onGround) {
      o.push({ label: `Request IFR clearance to ${short(P.dest)}`, fn: () => this.reqClearance(cur, false) });
      o.push({ label: 'Request VFR departure', fn: () => this.reqClearance(cur, true) });
    }
    if (k === 'gnd' && fm.onGround) {
      const c = this.G.ground && this.G.ground.playerClient();
      if (c && !c.push && s.phase !== 'pushed' && s.phase !== 'taxi' && P.gate) {
        o.push({ label: 'Request pushback, tail left', fn: () => this.reqPush(cur, 'left') });
        o.push({ label: 'Request pushback, tail right', fn: () => this.reqPush(cur, 'right') });
        o.push({ label: 'Request pushback, straight back', fn: () => this.reqPush(cur, 'straight') });
      }
      if (atDep && s.phase !== 'taxi' && s.phase !== 'landed' && s.phase !== 'taxiIn') o.push({ label: 'Request taxi for departure', fn: () => this.reqTaxi(cur) });
      if (s.phase === 'landed' || (atDest && s.phase !== 'taxiIn')) o.push({ label: 'Request taxi to gate', fn: () => this.reqTaxiIn(cur) });
      const crossing = s.taxiCrossings?.[0];
      if (s.phase === 'taxiIn' && crossing && !s.playerCrossing
        && Math.hypot(p.x - crossing.holdNode.x, p.z - crossing.holdNode.z) < 180) {
        o.push({ label: `Request crossing runway ${crossing.rw.id}`, fn: () => this.reqCrossing(cur) });
      }
    }
    if (k === 'twr') {
      if (fm.onGround && (s.phase === 'taxi' || s.phase === 'pushed' || s.phase === 'gate' || s.phase === 'lineup' || s.phase === 'holding' || s.phase === 'luaw')) o.push({ label: `Ready for departure${s.depRw ? ', runway ' + s.depRw.end.name : ''}`, fn: () => this.reqTakeoff(cur) });
      if (!fm.onGround && (atDest || s.phase === 'final' || s.phase === 'arrival')) {
        o.push({ label: 'Report established on final, request landing', fn: () => this.reqLanding(cur) });
        o.push({ label: 'Going around', fn: () => this.goAround(cur) });
      }
      if (!fm.onGround && s.phase === 'departure') o.push({ label: 'Request frequency change to departure', fn: () => { this.atcSay(cur, `${cs}, contact ${this.facFor(P.dep, 'dep').name} ${fmtFreq(this.facFor(P.dep, 'dep').freq)}.`); s.handoff = this.facFor(P.dep, 'dep'); } });
    }
    if ((k === 'dep' || k === 'ctr' || k === 'app') && !fm.onGround) {
      o.push({ label: 'Check in (report altitude)', fn: () => this.initialCall(cur) });
      o.push({ label: 'Request radar vectors', fn: () => this.radarVector(cur) });
      o.push({ label: 'Request speed guidance', fn: () => this.reqRadarSpeed(cur) });
      o.push({ label: `Request climb to ${fmtAlt(s.cruise)}`, fn: () => { this.pilotSay(cur, `${cur.name}, ${cs}, request climb ${fmtAlt(s.cruise)}.`); this.atcSay(cur, `${cs}, climb and maintain ${fmtAlt(s.cruise)}.`); } });
      o.push({ label: `Request direct ${short(P.dest)}`, fn: () => { this.pilotSay(cur, `${cur.name}, ${cs}, request direct ${short(P.dest)}.`); this.atcSay(cur, `${cs}, proceed direct ${short(P.dest)}, ${this.trafficNote()}`); } });
      o.push({ label: 'Request descent', fn: () => { const alt = Math.max(3000, Math.round((P.dest.elev / FT + 6000) / 1000) * 1000); this.pilotSay(cur, `${cur.name}, ${cs}, request descent.`); this.atcSay(cur, `${cs}, descend and maintain ${fmtAlt(alt)}, altimeter 1013.`); } });
      const dDest = Math.hypot(p.x - P.dest.x, p.z - P.dest.z);
      if (dDest < 90000) {
        o.push({ label: `Request ILS approach${s.arrRw ? ' runway ' + s.arrRw.end.name : ''}`, fn: () => this.reqApproach(cur, 'ils') });
        o.push({ label: 'Request visual approach', fn: () => this.reqApproach(cur, 'visual') });
      }
    }
    o.push({ label: 'Say again', fn: () => { const m = this.lastAtc; if (m) this.atcSay(m.fc, m.text); } });
    o.push({ label: `Voice: ${this.voice ? 'on' : 'off'}`, fn: () => { this.voice = !this.voice; try { speechSynthesis.cancel(); } catch (e) { /* */ } } });
    return o.slice(0, 9);
  }
  nearbyFacilities() {
    const p = this.P.fm.pos; const list = [];
    for (const fc of this.fac.values()) if (this.inRange(fc, p)) list.push({ fc, d: fc.ap ? Math.hypot(p.x - fc.ap.x, p.z - fc.ap.z) : 1e9 });
    // order: the facility that fits the current phase first
    const s = this.flight; const pref = { gate: ['del', 'gnd', 'atis'], pushed: ['gnd'], taxi: ['twr', 'gnd'], departure: ['dep', 'ctr'], enroute: ['ctr', 'app'], arrival: ['app', 'twr'], final: ['twr'], landed: ['gnd'] }[s.phase] || [];
    list.sort((a, b) => { const pa = pref.indexOf(a.fc.kind), pb = pref.indexOf(b.fc.kind); return ((pa < 0 ? 9 : pa) - (pb < 0 ? 9 : pb)) || a.d - b.d; });
    return list.map((x) => x.fc);
  }
  trafficNote() {
    const T = this.G.traffic; if (!T) return 'no reported traffic.';
    const P = this.P; const near = T.tcas(P).filter((t) => Math.hypot(t.x - P.fm.pos.x, t.z - P.fm.pos.z) < 15000 && Math.abs(t.y - P.fm.pos.y) < 600);
    if (!near.length) return 'no reported traffic.';
    const t = near[0]; const brg = vecHeading(t.x - P.fm.pos.x, t.z - P.fm.pos.z); const clock = Math.round(wrap360(brg - P.fm.heading) / 30) || 12;
    return `traffic ${clock} o'clock, ${Math.round(Math.hypot(t.x - P.fm.pos.x, t.z - P.fm.pos.z) / NM)} miles, ${t.callsign}.`;
  }
  // Radar controller: issue practical vectors using live traffic and runway geometry.
  radarVector(fc) {
    const P = this.P, s = this.flight, p = P.fm.pos;
    const traffic = this.G.traffic?.tcas(P) || [];
    const conflict = traffic
      .map((t) => ({ ...t, d: Math.hypot(t.x - p.x, t.z - p.z), dy: Math.abs(t.y - p.y) }))
      .filter((t) => t.d < 8 * NM && t.dy < 1800)
      .sort((a, b) => a.d - b.d)[0];
    let heading;
    if (conflict) {
      const bearing = vecHeading(conflict.x - p.x, conflict.z - p.z);
      const relative = wrap360(bearing - P.fm.heading);
      heading = wrap360(bearing + (relative < 180 ? -35 : 35));
    } else if (P.dest && s.arrRw && (s.phase === 'arrival' || s.phase === 'final')) {
      const e = s.arrRw.end, u = headingVec(e.hdg);
      const ix = e.thr.x - u.x * 18000, iz = e.thr.z - u.z * 18000;
      heading = vecHeading(ix - p.x, iz - p.z);
    } else if (s.phase === 'departure' && s.depRw) {
      heading = wrap360(s.depRw.end.hdg + 10);
    } else if (P.dest) {
      heading = vecHeading(P.dest.x - p.x, P.dest.z - p.z);
    } else {
      heading = P.fm.heading;
    }
    heading = (Math.round(heading / 5) * 5) % 360 || 360;
    const altitude = Math.round((s.phase === 'departure'
      ? Math.min(s.cruise, 15000)
      : s.phase === 'arrival' || s.phase === 'final'
        ? Math.max(3000, Math.round((P.dest.elev / FT + 4000) / 100) * 100)
        : s.cruise) / 100) * 100;
    const reason = conflict ? ', traffic ' + conflict.callsign + ' ' + Math.round(conflict.d / NM) + ' miles, turn away from traffic' : '';
    this.pilotSay(fc, fc.name + ', ' + P.callsign + ', request radar vectors.');
    this.atcSay(fc, P.callsign + ', fly heading ' + String(heading).padStart(3, '0') + ', maintain ' + fmtAlt(altitude) + reason + '.');
    this.pilotSay(fc, 'Heading ' + String(heading).padStart(3, '0') + ', maintain ' + fmtAlt(altitude) + ', ' + P.callsign + '.');
  }
  // Radar speed control progressively reduces speed toward the terminal area.
  reqRadarSpeed(fc) {
    const P = this.P, p = P.fm.pos;
    const d = Math.hypot(p.x - P.dest.x, p.z - P.dest.z);
    const traffic = (this.G.traffic?.tcas(P) || [])
      .map((t) => ({ ...t, d: Math.hypot(t.x - p.x, t.z - p.z) }))
      .filter((t) => t.d < 5 * NM && Math.abs(t.y - p.y) < 1500)
      .sort((a, b) => a.d - b.d)[0];
    const speed = traffic ? 170 : d < 12000 ? 180 : d < 35000 ? 210 : p.y < 10000 * FT ? 250 : 280;
    this.pilotSay(fc, fc.name + ', ' + P.callsign + ', request speed guidance.');
    const note = traffic ? ', traffic ' + traffic.callsign + ' nearby' : d < 12000 ? ', within 12 kilometres of the airport' : '';
    this.atcSay(fc, P.callsign + ', reduce speed to ' + speed + ' knots' + note + '.');
    this.pilotSay(fc, 'Reduce speed ' + speed + ' knots, ' + P.callsign + '.');
  }
  // Radar altitude assignments keep departures climbing and arrivals descending in manageable steps.
  reqRadarAltitude(fc) {
    const P = this.P, s = this.flight, p = P.fm.pos;
    const alt = s.phase === 'departure'
      ? Math.min(s.cruise, 15000)
      : s.phase === 'arrival' || s.phase === 'final'
        ? Math.max(3000, Math.round((P.dest.elev / FT + 4000) / 100) * 100)
        : s.cruise;
    const target = Math.round(alt / 100) * 100;
    const verb = target * FT > p.y + 250 ? 'climb and maintain' : target * FT < p.y - 250 ? 'descend and maintain' : 'maintain';
    this.pilotSay(fc, fc.name + ', ' + P.callsign + ', request altitude.');
    this.atcSay(fc, P.callsign + ', ' + verb + ' ' + fmtAlt(target) + '.');
    this.pilotSay(fc, verb + ' ' + fmtAlt(target) + ', ' + P.callsign + '.');
  }
  initialCall(fc) {
    const P = this.P; const cs = P.callsign; const fm = P.fm; const altFt = Math.round(fm.pos.y / FT / 100) * 100;
    if (fc.kind === 'gnd') { this.pilotSay(fc, `${fc.name}, ${cs}, ${this.flight.phase === 'landed' ? 'clear of the runway' : 'with you'}.`); this.atcSay(fc, `${cs}, ${fc.name}, ${this.flight.phase === 'landed' ? 'request taxi when ready' : 'go ahead'}.`); return; }
    if (fc.kind === 'twr') {
      if (fm.onGround) { this.pilotSay(fc, `${fc.name}, ${cs}, holding short, ready.`); this.reqTakeoff(fc, true); return; }
      this.pilotSay(fc, `${fc.name}, ${cs}, ILS runway ${this.flight.arrRw ? this.flight.arrRw.end.name : ''}.`);
      this.reqLanding(fc, true); return;
    }
    const tgt = this.flight.phase === 'departure' ? 5000 : this.flight.cruise;
    this.pilotSay(fc, `${fc.name}, ${cs}, ${fmtAlt(altFt)}${(fm.out.vs || 0) > 3 ? ' climbing ' + fmtAlt(tgt) : (fm.out.vs || 0) < -3 ? ' descending' : ''}.`);
    if (fc.kind === 'app') this.atcSay(fc, `${cs}, ${fc.name}, radar contact, expect ILS runway ${(this.flight.arrRw || this.arrRunway(P.dest)).end.name}, ${this.trafficNote()}`);
    else this.atcSay(fc, `${cs}, ${fc.name}, radar contact${this.flight.phase === 'departure' ? ', climb and maintain ' + fmtAlt(Math.min(this.flight.cruise, 15000)) : ''}.`);
  }
  atis(ap) {
    const w = this.G.weather.sample(ap.x, ap.z);
    const r = this.G.traffic?.selectRunway(ap, this.P?.t, 'arrival')
      || bestRunwayEnd(ap, w.windDir, w.windSpd, this.P?.t, { operation: 'arrival' });
    const fc = this.facFor(ap, 'atis'); const L = LETTERS[this.atisLetter];
    const vis = w.vis != null ? Math.round(Math.min(10, w.vis / 1609)) : 10;
    const sky = w.cover > 0.85 ? 'overcast' : w.cover > 0.55 ? 'broken' : w.cover > 0.25 ? 'scattered' : 'few';
    this.atcSay(fc, `${short(ap)} information ${L}. Wind ${String(Math.round(w.windDir)).padStart(3, '0')} at ${Math.round(w.windSpd / KT)}. Visibility ${vis} miles${w.precip > 0.3 ? ', rain' : ''}. Clouds ${sky}. Altimeter 1013. ILS runway ${r.end.name} in use. Advise on initial contact you have ${L}.`);
  }
  reqClearance(fc, vfr) {
    const P = this.P, s = this.flight, cs = P.callsign;
    this.pilotSay(fc, vfr ? `${fc.name}, ${cs}, at gate ${P.gate ? P.gate.id : ''}, request VFR departure to ${short(P.dest)}.` : `${fc.name}, ${cs}, at gate ${P.gate ? P.gate.id : ''}, information ${LETTERS[this.atisLetter]}, request IFR clearance to ${short(P.dest)}.`);
    const dep = this.facFor(P.dep, 'dep'); s.vfr = vfr; s.cleared = true;
    const w = this.G.weather.sample(P.dep.x, P.dep.z);
    s.depRw = this.G.traffic?.selectRunway(P.dep, P.t, 'departure')
      || bestRunwayEnd(P.dep, w.windDir, w.windSpd, P.t, { operation: 'departure' });
    if (vfr) this.atcSay(fc, `${cs}, VFR to ${short(P.dest)} approved, depart runway ${s.depRw.end.name}, maintain VFR at or below 5,500, departure frequency ${fmtFreq(dep.freq)}, squawk ${s.sq}.`);
    else this.atcSay(fc, `${cs}, cleared to ${short(P.dest)} airport via the RNAV departure then as filed, runway ${s.depRw.end.name}. Climb and maintain 5,000, expect ${fmtAlt(s.cruise)} ten minutes after departure. Departure frequency ${fmtFreq(dep.freq)}, squawk ${s.sq}.`);
    this.pilotSay(fc, `Cleared to ${short(P.dest)}, runway ${s.depRw.end.name}, climb 5,000, squawk ${s.sq}, ${cs}.`);
    const g = this.facFor(P.dep, 'gnd');
    if (g.freq !== fc.freq) { this.atcSay(fc, `${cs}, readback correct, contact ${g.name} ${fmtFreq(g.freq)} for push and start.`); s.handoff = g; }
    else this.atcSay(fc, `${cs}, readback correct.`);
  }
  reqPush(fc, dir) {
    const P = this.P, cs = P.callsign; const s = this.flight;
    this.pilotSay(fc, `${fc.name}, ${cs}, gate ${P.gate ? P.gate.id : ''}, request push and start.`);
    // check no aircraft moving behind on the apron lane
    const T = this.G.traffic; const lane = P.dep.nodes[P.gate.laneNode];
    const busy = T && T.flights.some((f) => f.onGround && f.ap === P.dep && f.v > 1 && Math.hypot(f.x - lane.x, f.z - lane.z) < 90);
    if (busy) { this.atcSay(fc, `${cs}, standby, traffic passing behind.`); setTimeout(() => this.reqPushApproved(fc, dir), 9000); return; }
    void s;
    this.reqPushApproved(fc, dir);
  }
  reqPushApproved(fc, dir) {
    const P = this.P, cs = P.callsign; const s = this.flight;
    const tailHdg = wrap360(P.gate.hdg + 180 + (dir === 'left' ? -90 : dir === 'right' ? 90 : 0));
    const facing = dir === 'straight' ? '' : `, tail ${this.cardinal(tailHdg)}`;
    this.atcSay(fc, `${cs}, push and start approved${facing}.`);
    this.pilotSay(fc, `Push and start approved${facing}, ${cs}.`);
    this.queue[this.queue.length - 1].then = () => { const c = this.G.ground && this.G.ground.playerClient(); if (c && !c.push) this.G.ground.startPush(c, dir); };
    s.phase = 'pushback';
  }
  cardinal(h) { return ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'][Math.round(wrap360(h) / 45) % 8]; }
  playerNode(ap, kinds) {
    const p = this.P.fm.pos; let best = null, bd = Infinity;
    for (const n of ap.nodes) { if (kinds && !kinds.includes(n.kind)) continue; const d = Math.hypot(n.x - p.x, n.z - p.z); if (d < bd) { bd = d; best = n; } }
    return best;
  }
  reqTaxi(fc) {
    const P = this.P, cs = P.callsign, s = this.flight, ap = P.dep;
    const w = this.G.weather.sample(ap.x, ap.z);
    s.depRw = s.depRw || this.G.traffic?.selectRunway(ap, P.t, 'departure')
      || bestRunwayEnd(ap, w.windDir, w.windSpd, P.t, { operation: 'departure' });
    const hold = holdNodeForEnd(ap, s.depRw.rw, s.depRw.endIdx);
    const from = this.playerNode(ap, ['lane', 'twy', 'hold']);
    const tp = hold && from ? taxiPath(ap, from.id, hold.id) : null;
    this.pilotSay(fc, `${fc.name}, ${cs}, request taxi.`);
    if (!tp) { this.atcSay(fc, `${cs}, taxi to runway ${s.depRw.end.name} at your discretion.`); return; }
    const route = rwyRoute(tp.route);
    const hp = hold.conn || route[route.length - 1];
    const routeText = route.length ? route.map((v, i) => `${i ? 'then ' : 'taxiway '}${v}`).join(', ') : 'the apron taxiway';
    this.atcSay(fc, `${cs}, runway ${s.depRw.end.name}, taxi to holding point via ${routeText}, hold short runway ${s.depRw.end.name} at ${hp}.`);
    this.pilotSay(fc, `Runway ${s.depRw.end.name}, via ${routeText}, hold short at ${hp}, ${cs}.`);
    s.phase = 'taxi'; s.taxiPath = tp; s.holdNode = hold; s._holdBarRestored = false;
    this.G.airports?.setStopBar?.(ap, hold.id, true);
    const twr = this.facFor(ap, 'twr');
    this.queue[this.queue.length - 1].then = () => { if (twr.freq !== fc.freq) { s.pendingTwr = twr; } };
    this.G.player.taxiRoute = tp.path;
  }
  reqTakeoff(fc, silentReq) {
    const P = this.P, cs = P.callsign, s = this.flight, ap = fc.ap;
    const wx = this.G.weather.sample(ap.x, ap.z);
    const r = s.depRw || this.G.traffic?.selectRunway(ap, P.t, 'departure')
      || bestRunwayEnd(ap, wx.windDir, wx.windSpd, P.t, { operation: 'departure' });
    s.depRw = r;
    if (P.fm.onGround && s.phase === 'taxi' && s.holdNode
      && Math.hypot(P.fm.pos.x - s.holdNode.x, P.fm.pos.z - s.holdNode.z) > 170) {
      this.atcSay(fc, `${cs}, continue taxi to the holding point, hold short runway ${r.end.name}.`);
      return;
    }
    if (!silentReq) this.pilotSay(fc, `${fc.name}, ${cs}, holding short runway ${r.end.name}, ready for departure.`);
    const T = this.G.traffic;
    const arr = T && T.arrivalClose(ap, r.rw, 7);
    if (arr || !this.lockRunway(ap, r.rw)) {
      this.atcSay(fc, `${cs}, hold short runway ${r.end.name}, ${arr ? 'traffic on short final' : 'runway occupied'}.`);
      this.pilotSay(fc, `Holding short runway ${r.end.name}, ${cs}.`);
      s.phase = 'holding';
      clearTimeout(this._toT); this._toT = setTimeout(() => { if (s.phase === 'holding' && this.heard(fc)) this.reqTakeoff(fc, true); }, 25000);
      return;
    }
    const w = this.G.weather.sample(ap.x, ap.z);
    const dep = this.facFor(ap, 'dep');
    if (s.holdNode) { this.G.airports?.setStopBar?.(ap, s.holdNode.id, false); s._holdBarRestored = false; }
    this.atcSay(fc, `${cs}, wind ${String(Math.round(w.windDir)).padStart(3, '0')} at ${Math.round(w.windSpd / KT)}, runway ${r.end.name}, cleared for takeoff.`);
    this.pilotSay(fc, `Cleared for takeoff runway ${r.end.name}, ${cs}.`);
    s.phase = 'takeoff'; void dep;
  }
  arrivalDescentGuidance(fc, distance, altitudeFt) {
    const P = this.P, s = this.flight;
    const fieldFt = P.dest.elev / FT;
    const pathAltitudeFt = fieldFt + distance * Math.tan(3 * DEG) / FT + 500;
    const minimumFt = distance <= 7 * NM ? fieldFt + 1600 : fieldFt + 3000;
    const targetFt = Math.max(minimumFt, Math.ceil(pathAltitudeFt / 500) * 500);
    const todDistance = Math.max(0, (altitudeFt - (fieldFt + 1600)) * FT / Math.tan(3 * DEG));
    if (distance > todDistance + 2 * NM || altitudeFt < targetFt + 500) return;
    if (s.lastDescentClearanceFt != null && targetFt >= s.lastDescentClearanceFt - 400) return;
    s.lastDescentClearanceFt = targetFt;
    const cs = P.callsign;
    this.atcSay(fc, `${cs}, descend now and maintain ${fmtAlt(targetFt)}, expect further descent on the ILS runway ${s.arrRw?.end.name || ''}.`);
  }
  reqApproach(fc, kind) {
    const P = this.P, cs = P.callsign, s = this.flight;
    s.arrRw = s.arrRw || this.arrRunway(P.dest); const e = s.arrRw.end;
    this.pilotSay(fc, `${fc.name}, ${cs}, request ${kind === 'ils' ? 'ILS' : 'visual'} approach runway ${e.name}.`);
    const alt = Math.round((P.dest.elev / FT + 3000) / 100) * 100;
    // Vector to a point on the extended centreline, then let LOC/APP capture
    // finish the intercept rather than turning directly at the threshold.
    const u = headingVec(e.hdg); const ix = e.thr.x - u.x * 18000, iz = e.thr.z - u.z * 18000;
    const vec = Math.round(vecHeading(ix - P.fm.pos.x, iz - P.fm.pos.z) / 5) * 5 || 360;
    const ils = e.ils;
    if (kind === 'ils') {
      // Prefer the player autopilot, then the simulator-owned alias. The
      // latter can exist as a wrapper without exposing the NAV receiver.
      const receiver = [P.ap, P.sim?.ap].find((candidate) => typeof candidate?.tuneILS === 'function');
      if (!ils || !receiver || !receiver.tuneILS(ils)) {
        this.atcSay(fc, cs + ', unable ILS approach runway ' + e.name + '; runway ILS data or aircraft NAV receiver is unavailable.');
        return;
      }
      s.ils = ils;
      s.lastDescentClearanceFt = null;
      if (receiver.mcp) receiver.mcp.alt = alt;
      this.atcSay(fc, cs + ', fly heading ' + String(vec).padStart(3, '0') + ', descend and maintain ' + fmtAlt(alt) +
        ', cleared ILS runway ' + e.name + ' approach, localizer ' + ils.freq + ' course ' + String(Math.round(e.hdg)).padStart(3, '0') + '.');
    } else {
      this.atcSay(fc, cs + ', airport 12 o’clock, cleared visual approach runway ' + e.name + '.');
    }
    this.pilotSay(fc, `Heading ${String(vec).padStart(3, '0')}, ${fmtAlt(alt)}, cleared ${kind === 'ils' ? 'ILS' : 'visual'} runway ${e.name}, ${cs}.`);
    if (s.phase !== 'final') s.phase = 'arrival';
  }
  // Report nearby same-runway arrivals so tower can sequence the player safely.
  arrivalSequence(ap, rw) {
    const T = this.G.traffic;
    if (!T) return [];
    return T.flights
      .filter((f) => f.ap === ap && f.rw === rw
        && (f.state === 'final' || f.state === 'flare' || f.state === 'rollout')
        && (f.distThr == null || f.distThr < 14000))
      .sort((a, b) => (a.distThr ?? 0) - (b.distThr ?? 0));
  }
  reqLanding(fc, silentReq) {
    const P = this.P, cs = P.callsign, s = this.flight; const ap = fc.ap;
    s.arrRw = s.arrRw || this.arrRunway(ap); const e = s.arrRw.end;
    if (!silentReq) this.pilotSay(fc, `${fc.name}, ${cs}, established ILS runway ${e.name}.`);
    const T = this.G.traffic;
    const sequence = this.arrivalSequence(ap, s.arrRw.rw);
    const occupied = T && T.runwayBusy(ap, s.arrRw.rw, 'PLR');
    if (occupied || sequence.length) {
      const lead = sequence[0];
      const detail = lead?.state === 'rollout' ? 'aircraft still on the runway'
        : lead ? `traffic ${lead.callsign} ahead on final` : 'runway occupied';
      this.atcSay(fc, `${cs}, continue approach runway ${e.name}, number two, ${detail}; expect landing clearance.`);
      clearTimeout(this._ldT);
      this._ldT = setTimeout(() => {
        if (this.heard(fc) && !P.fm.onGround && (s.phase === 'final' || s.phase === 'arrival' || s.phase === 'landing')) this.reqLanding(fc, true);
      }, 12000);
      return;
    }
    if (!this.lockRunway(ap, s.arrRw.rw)) {
      this.atcSay(fc, `${cs}, continue approach runway ${e.name}, runway not yet available.`);
      clearTimeout(this._ldT);
      this._ldT = setTimeout(() => {
        if (this.heard(fc) && !P.fm.onGround && (s.phase === 'final' || s.phase === 'arrival' || s.phase === 'landing')) this.reqLanding(fc, true);
      }, 12000);
      return;
    }
    const w = this.G.weather.sample(ap.x, ap.z);
    this.atcSay(fc, `${cs}, number one, wind ${String(Math.round(w.windDir)).padStart(3, '0')} at ${Math.round(w.windSpd / KT)}, runway ${e.name}, cleared to land.`);
    this.pilotSay(fc, `Cleared to land runway ${e.name}, ${cs}.`);
    s.phase = 'landing';
  }
  goAround(fc) {
    const P = this.P, cs = P.callsign, s = this.flight;
    this.pilotSay(fc, `${cs}, going around.`); this.releaseRunway();
    const alt = Math.round((P.dest.elev / FT + 3000) / 100) * 100;
    this.atcSay(fc, `${cs}, roger, fly runway heading, climb and maintain ${fmtAlt(alt)}, contact approach.`);
    s.phase = 'arrival'; s.handoff = this.facFor(P.dest, 'app');
  }
  reqTaxiIn(fc) {
    const P = this.P, cs = P.callsign, s = this.flight, ap = fc.ap;
    const free = ap.gates.filter((g) => !g.occupied && (P.t.cat === 'cargo' || P.typeId.endsWith('F') ? g.cargo : !g.cargo));
    const g = free.sort((a, b) => b.jetbridge - a.jetbridge)[0] || ap.gates.find((x) => !x.occupied);
    this.pilotSay(fc, `${fc.name}, ${cs}, clear of the runway, request taxi to the gate.`);
    if (!g) { this.atcSay(fc, `${cs}, no gates available, hold position.`); return; }
    const from = this.playerNode(ap, ['hold', 'twy', 'lane']);
    const tp = taxiPath(ap, from.id, ap.nodes[g.laneNode].id);
    const route = tp ? rwyRoute(tp.route) : [];
    const crossings = [];
    if (tp) for (let i = 1; i < tp.path.length; i++) {
      const n = tp.path[i], prev = tp.path[i - 1];
      if (n.kind === 'runway' && prev.kind === 'hold') {
        const rw = ap.runways.find((candidate) => candidate.id === n.rwy);
        if (rw) crossings.push({ ap, rw, holdNode: prev });
      }
    }
    g.occupied = 'PLR'; s.arrGate = g; s.taxiCrossings = crossings; s.playerCrossing = null;
    const routeText = route.length ? route.map((v, i) => `${i ? 'then ' : 'taxiway '}${v}`).join(', ') : 'the apron';
    const holdText = crossings.length ? ` Hold short of runway ${crossings[0].rw.id} and request crossing clearance.` : '';
    this.atcSay(fc, `${cs}, taxi to gate ${g.id} via ${routeText}.${holdText}`);
    this.pilotSay(fc, `Gate ${g.id} via ${routeText}.${holdText} ${cs}.`);
    s.phase = 'taxiIn';
    if (tp) this.G.player.taxiRoute = tp.path;
  }
  applyTaxiHold(inp) {
    const P = this.P, s = this.flight;
    if (!P || !P.fm.onGround || !inp) return;
    let hold = null;
    if (s.phase === 'taxi') hold = s.holdNode;
    else if (s.phase === 'taxiIn' && !s.playerCrossing) hold = s.taxiCrossings?.[0]?.holdNode || null;
    if (!hold) return;

    const h = headingVec(P.fm.heading);
    const dx = hold.x - P.fm.pos.x, dz = hold.z - P.fm.pos.z;
    const ahead = dx * h.x + dz * h.z;
    const lateral = Math.abs(dx * -h.z + dz * h.x);
    // Begin slowing on the taxiway well before the stop line; full brakes are
    // applied inside the final 70m. The interlock is released by an ATC clearance.
    if (ahead >= -8 && ahead < 155 && lateral < 70) {
      const brake = clamp((155 - ahead) / 85, 0, 1);
      inp.brakeL = Math.max(inp.brakeL || 0, brake);
      inp.brakeR = Math.max(inp.brakeR || 0, brake);
    }
  }
  reqCrossing(fc) {
    const P = this.P, s = this.flight, cs = P.callsign, c = s.taxiCrossings?.[0];
    if (!c || s.playerCrossing) return;
    const d = Math.hypot(P.fm.pos.x - c.holdNode.x, P.fm.pos.z - c.holdNode.z);
    if (d > 180) {
      this.atcSay(fc, `${cs}, continue taxi to the holding point, hold short runway ${c.rw.id}.`);
      return;
    }
    const T = this.G.traffic, key = T ? T.rwKey(c.ap, c.rw) : null;
    const busy = T && (T.runwayBusy(c.ap, c.rw, 'PLR') || T.arrivalClose(c.ap, c.rw, 6) || T.playerOnRunway(c.ap, c.rw));
    this.pilotSay(fc, `${fc.name}, ${cs}, holding short runway ${c.rw.id}, request crossing.`);
    if (busy) {
      this.atcSay(fc, `${cs}, hold short runway ${c.rw.id}, traffic or runway activity.`);
      return;
    }
    if (T) T.crossingLocks.set(key, 'PLR');
    s.playerCrossing = { ...c, key };
    this.G.airports?.setStopBar?.(c.ap, c.holdNode.id, false);
    this.atcSay(fc, `${cs}, cross runway ${c.rw.id}, report vacated.`);
    this.pilotSay(fc, `Cross runway ${c.rw.id}, ${cs}.`);
  }
  // ------------------------------------------------------------------ panel
  // The panel can be opened immediately after a player aircraft is recreated.
  // Rebind ATC to the live player instead of leaving an empty panel attached to
  // a stale or not-yet-initialized aircraft reference.
  ensurePlayer() {
    const player = this.G?.player;
    if (!player?.fm || !player.dep || !player.dest) return false;
    if (player !== this.P || !this.flight) {
      const airborne = !player.fm.onGround;
      this.startFlight(player, airborne ? 'final' : 'gate');
      if (airborne && this.flight) this.flight.phase = 'enroute';
    }
    return !!this.P && !!this.flight;
  }
  togglePanel() {
    this.panelOpen = !this.panelOpen;
    $('atcPanel')?.classList.toggle('hidden', !this.panelOpen);
    if (this.panelOpen) this.ensurePlayer();
    this.renderPanel(true);
  }
  closePanel() { this.panelOpen = false; $('atcPanel')?.classList.add('hidden'); }
  renderPanel(force) {
    if (!this.panelOpen) return;
    const panel = $('atcPanel'), title = $('atcTitle'), freq = $('atcFreq'), el = $('atcOpts');
    if (!panel || !title || !freq || !el) return;
    const ready = this.ensurePlayer();
    this.bindRadioControls();
    if (!ready) {
      title.textContent = 'ATC · COM1';
      freq.textContent = `${this.active || '121.500'} / ${this.stby || '121.500'}`;
      const html = '<button type="button" disabled><span>—</span>Start or select an aircraft to open its ATC services.</button>';
      if (force || html !== this._html) { this._html = html; el.innerHTML = html; }
      this._opts = [];
      return;
    }
    const cur = this.current();
    title.textContent = cur ? cur.name : 'COM1';
    freq.textContent = `${this.active || '121.500'} / ${this.stby || '121.500'}`;
    const opts = this.options();
    if (!opts.length) opts.push({ label: 'No calls are available for the current flight phase.', fn: null });
    this._opts = opts;
    const html = opts.map((o, i) => `<button type="button" data-i="${i}" ${o.fn ? '' : 'disabled'}><span>${i + 1}</span>${o.label}</button>`).join('');
    if (!force && html === this._html) return;
    this._html = html;
    el.innerHTML = html;
    el.querySelectorAll('button[data-i]').forEach((b) => { b.onclick = () => this.choose(+b.dataset.i + 1); });
  }
  choose(n) {
    const o = this._opts && this._opts[n - 1];
    if (o && o.fn) { o.fn(); this.renderPanel(true); }
  }
  // ------------------------------------------------------------------ info
  comState() { const c = this.current(); return { active: this.active, stby: this.stby, name: c ? c.name : '' }; }
  freqLabel() { const c = this.current(); return c ? `${this.active} ${c.name}` : this.active || ''; }
  textState() { return this.P ? { com: this.active, stby: this.stby, fac: this.current() ? this.current().name : null, phase: this.flight.phase, handoff: this.flight.handoff ? this.flight.handoff.name : null, q: this.queue.length } : null; }
}
// keep the last ATC message for "say again"
const _origAtcSay = ATC.prototype.atcSay;
ATC.prototype.atcSay = function (fc, text) { this.lastAtc = { fc, text }; return _origAtcSay.call(this, fc, text); };
void airportById; void DEG;
