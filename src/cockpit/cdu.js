// Flight management CDU / MCDU: INIT, F-PLN (LEGS), PERF, RAD NAV, PROG and DIR TO pages.
// Text entry through the scratchpad; line-select keys L1-L6 / R1-R6.
import { AIRPORTS, airportById } from '../world/geography.js?airport-gate-frame-01';
import { buildRoute, bestRunwayEnd, ilsByFreq, FIXES, routeDistRemaining } from '../sim/nav.js';
import { FT, NM, KT, pad } from '../core/math.js';

const G = '#22e04a', CY = '#2ee6ff', MG = '#ff4cff', AM = '#ffb000', WH = '#f4f4f4';

export class CDU {
  constructor(sim) {
    this.sim = sim; // { fm, ap, sys, t, wind(), onRoute(route) }
    this.page = 'INIT'; this.scratch = ''; this.msg = ''; this.pg = 0;
    this.orig = null; this.dest = null; this.cruiseFL = null; this.flt = 'SKY101';
    this.costIndex = 30; this.flexTemp = null; this.toFlaps = null; this.vManual = {};
  }
  key(k) {
    this.msg = '';
    if (/^[A-Z0-9./]$/.test(k)) { if (this.scratch.length < 22) this.scratch += k; return; }
    if (k === 'SP') { this.scratch += ' '; return; }
    if (k === 'CLR') { this.scratch = this.scratch.slice(0, -1); return; }
    if (k === 'CLRALL') { this.scratch = ''; return; }
    if (['INIT', 'FPLN', 'PERF', 'RAD', 'PROG', 'DIR'].includes(k)) { this.page = k; this.pg = 0; return; }
    if (k === 'NEXT') { this.pg++; return; }
    if (k === 'PREV') { this.pg = Math.max(0, this.pg - 1); return; }
    if (k === 'EXEC') { this.msg = 'EXECUTED'; return; }
    if (/^[LR][1-6]$/.test(k)) this.lsk(k[0], +k[1]);
  }
  _err(m) { this.msg = m; }
  _build() {
    if (!this.orig || !this.dest) return;
    const w = this.sim.wind ? this.sim.wind(this.orig) : { dir: 270 };
    const wd = this.sim.wind ? this.sim.wind(this.dest) : { dir: 270 };
    const dep = this.sim.depRunway ? this.sim.depRunway(this.orig) : bestRunwayEnd(this.orig, w.dir);
    const arr = bestRunwayEnd(this.dest, wd.dir);
    const r = buildRoute(this.orig, dep, this.dest, arr, this.cruiseFL ? this.cruiseFL * 100 : undefined);
    this.cruiseFL = Math.round(r.cruise / FT / 100);
    const ap = this.sim.ap;
    ap.route = r; ap.tuneILS(r.ils);
    if (this.sim.onRoute) this.sim.onRoute(r);
  }
  lsk(side, n) {
    const s = this.scratch.trim(); const ap = this.sim.ap;
    const take = () => { this.scratch = ''; return s; };
    switch (this.page) {
      case 'INIT':
        if (side === 'R' && n === 1 && s) {
          const [a, b] = s.split('/'); const A = airportById(a), B = airportById(b);
          if (!A || !B) return this._err('NOT IN DATABASE');
          this.orig = A; this.dest = B; take(); this._build();
        } else if (side === 'L' && n === 3 && s) { this.flt = take(); }
        else if (side === 'L' && n === 5 && s) { this.costIndex = +take() || 0; }
        else if (side === 'L' && n === 6 && s) { const v = parseInt(s.replace('FL', ''), 10); if (!(v >= 50 && v <= 450)) return this._err('ENTRY OUT OF RANGE'); this.cruiseFL = v; take(); this._build(); }
        break;
      case 'PERF':
        if (side === 'L' && n >= 1 && n <= 3 && s) { const v = +take(); if (!(v > 60 && v < 200)) return this._err('ENTRY OUT OF RANGE'); if (n === 1) ap.v1 = v; if (n === 2) ap.vr = v; if (n === 3) ap.v2 = v; }
        else if (side === 'R' && n === 1 && s) { this.toFlaps = take(); }
        else if (side === 'R' && n === 2 && s) { this.flexTemp = +take(); }
        else if (side === 'R' && n === 4 && s) { const v = +take(); if (v > 90 && v < 190) ap.vref = v; }
        break;
      case 'RAD':
        if (side === 'L' && n === 3 && s) { const list = ilsByFreq(take()); if (!list.length) return this._err('NOT IN DATABASE'); const fm = this.sim.fm; list.sort((a, b) => Math.hypot(a.thr.x - fm.pos.x, a.thr.z - fm.pos.z) - Math.hypot(b.thr.x - fm.pos.x, b.thr.z - fm.pos.z)); ap.tuneILS(list[0]); }
        break;
      case 'FPLN': case 'DIR': {
        const r = ap.route; if (!r) return;
        const i = this.pg * 5 + n - 1 + (this.page === 'DIR' ? r.active : r.active - 0);
        if (this.page === 'DIR' || (side === 'L' && s === '')) {
          const idx = this.page === 'DIR' ? i : i;
          if (r.legs[idx]) { r.active = Math.max(1, idx); this.page = 'FPLN'; this.msg = 'DIR TO ' + r.legs[idx].id; }
        } else if (side === 'L' && s) {
          // insert a fix before line
          const f = FIXES.find((q) => q.id === s.toUpperCase());
          if (!f) return this._err('NOT IN DATABASE');
          take(); r.legs.splice(i, 0, { id: f.id, x: f.x, z: f.z, alt: null, spd: null, kind: 'fix' });
          for (let k = 1; k < r.legs.length; k++) r.legs[k].dist = Math.hypot(r.legs[k].x - r.legs[k - 1].x, r.legs[k].z - r.legs[k - 1].z);
        } else if (side === 'R' && s) {
          const leg = r.legs[i]; if (!leg) return;
          const v = take(); const m = v.match(/^(\d{2,3})?\/?(FL)?(\d{3,5})?([AB])?$/);
          if (!m) return this._err('FORMAT ERROR');
          if (m[1]) leg.spd = +m[1];
          if (m[3]) { let a = +m[3]; if (m[2] || a < 1000) a *= 100; leg.alt = m[4] === 'A' ? { above: a * FT } : m[4] === 'B' ? { below: a * FT } : { at: a * FT }; }
        } else if (side === 'L' && s === 'CLR') { r.legs.splice(i, 1); }
        break;
      }
    }
  }
  render(d) {
    const ap = this.sim.ap, fm = this.sim.fm, t = this.sim.t;
    const rows = [];
    let title = '';
    const r = ap.route;
    switch (this.page) {
      case 'INIT': {
        title = 'INIT';
        rows[0] = { ll: 'CO RTE', l: '----------', lc: AM, lr: 'FROM/TO', r: this.orig ? `${this.orig.id}/${this.dest.id}` : '□□□□/□□□□', rc: this.orig ? CY : AM };
        rows[1] = { ll: 'ALTN/CO RTE', l: '----/------', lc: CY };
        rows[2] = { ll: 'FLT NBR', l: this.flt, lc: CY };
        rows[3] = { ll: 'LAT', l: `${(fm.pos.z / 1000).toFixed(1)}`, lr: 'LONG', r: `${(fm.pos.x / 1000).toFixed(1)}`, lc: CY, rc: CY };
        rows[4] = { ll: 'COST INDEX', l: String(this.costIndex), lc: CY, lr: 'WIND', r: d.wind ? `${pad(Math.round(d.wind.dir), 3)}/${Math.round(d.wind.spd / KT)}` : '---', rc: G };
        rows[5] = { ll: 'CRZ FL/TEMP', l: this.cruiseFL ? `FL${pad(this.cruiseFL, 3)}/-${Math.round(this.cruiseFL * 0.2)}°` : '-----/---°', lc: this.cruiseFL ? CY : AM, lr: 'TROPO', r: '36090', rc: CY };
        break;
      }
      case 'FPLN': case 'DIR': {
        title = this.page === 'DIR' ? 'DIR TO' : (r ? `${r.orig} → ${r.dest}` : 'F-PLN');
        if (!r) { rows[2] = { l: 'NO FLIGHT PLAN', lc: AM }; rows[3] = { l: 'ENTER FROM/TO ON INIT', lc: WH }; break; }
        const start = r.active + this.pg * 5;
        for (let k = 0; k < 6; k++) {
          const i = start + k - (this.page === 'FPLN' ? 1 : 0);
          const l = r.legs[i]; if (!l) { if (k === 5 || i === r.legs.length) rows[k] = { l: '---- END OF F-PLN ----', lc: WH }; break; }
          const alt = l.alt ? (l.alt.at ? Math.round(l.alt.at / FT) : l.alt.above ? Math.round(l.alt.above / FT) + 'A' : Math.round(l.alt.below / FT) + 'B') : '-----';
          const dist = i === r.active ? Math.hypot(l.x - fm.pos.x, l.z - fm.pos.z) : l.dist;
          rows[k] = { ll: `${l.crs !== undefined ? pad(Math.round(l.crs), 3) + '°' : ''}  ${dist ? (dist / NM).toFixed(0) + 'NM' : ''}`, l: l.id, lc: i === r.active ? MG : i < r.active ? WH : G, lr: '', r: `${l.spd || '---'}/${alt}`, rc: i === r.active ? MG : G };
        }
        break;
      }
      case 'PERF': {
        title = 'PERF TAKE OFF';
        rows[0] = { ll: 'V1', l: String(Math.round(ap.v1)), lc: CY, lr: 'FLAPS/THS', r: this.toFlaps || `${d.flapLabel || ''}/UP0.5`, rc: CY };
        rows[1] = { ll: 'VR', l: String(Math.round(ap.vr)), lc: CY, lr: 'FLEX TO TEMP', r: this.flexTemp ? `${this.flexTemp}°` : '[ ]°', rc: CY };
        rows[2] = { ll: 'V2', l: String(Math.round(ap.v2)), lc: CY, lr: 'THR RED/ACC', r: '1500/1500', rc: CY };
        rows[3] = { ll: 'TRANS ALT', l: '18000', lc: CY, lr: 'VAPP', r: String(Math.round(ap.vref + 5)), rc: CY };
        rows[4] = { ll: 'CLB SPD', l: '250/' + Math.round(t.vmo - 40), lc: G, lr: 'CRZ', r: r ? `FL${Math.round(r.cruise / FT / 100)}` : '---', rc: G };
        rows[5] = { ll: 'GW', l: `${(fm.mass / 1000).toFixed(1)}T`, lc: G, lr: 'FUEL', r: `${(fm.fuel / 1000).toFixed(1)}T`, rc: G };
        break;
      }
      case 'RAD': {
        title = 'RADIO NAV';
        rows[0] = { ll: 'VOR1/FREQ', l: '[ ]/[  .  ]', lc: CY, lr: 'FREQ/VOR2', r: '[  .  ]/[ ]', rc: CY };
        rows[2] = { ll: 'LS /FREQ', l: ap.ils ? `${ap.ils.ident}/${ap.ils.freq}` : '[  ]/[  .  ]', lc: CY };
        rows[3] = { ll: 'CRS', l: ap.ils ? pad(Math.round(ap.ils.course), 3) : '---', lc: CY, lr: 'RWY', r: ap.ils ? `${ap.ils.ap} ${ap.ils.rwy}` : '', rc: G };
        rows[4] = { ll: 'ADF1/FREQ', l: '[ ]/[    .]', lc: CY };
        break;
      }
      case 'PROG': {
        title = 'PROGRESS';
        const rem = r ? routeDistRemaining(r, fm.pos.x, fm.pos.z) : 0;
        rows[0] = { ll: 'CRZ', l: r ? `FL${Math.round(r.cruise / FT / 100)}` : '---', lc: MG, lr: 'OPT  REC MAX', r: `FL${Math.round(Math.min(410, t.ceiling / 100 - 20))}`, rc: G };
        rows[1] = { ll: 'TO', l: r && r.legs[r.active] ? r.legs[r.active].id : '---', lc: G, lr: 'DIST', r: `${(rem / NM).toFixed(0)} NM`, rc: G };
        rows[2] = { ll: 'DEST', l: r ? r.dest : '---', lc: G, lr: 'EFOB', r: `${(Math.max(0, fm.fuel - rem / Math.max(fm.out.gs, 60) * 0.8) / 1000).toFixed(1)}`, rc: G };
        rows[3] = { ll: 'VDEV', l: ap.vdev !== undefined ? `${Math.round(ap.vdev / FT)} FT` : '---', lc: G, lr: 'GS', r: `${Math.round(fm.out.gs / KT)} KT`, rc: G };
        rows[4] = { ll: 'POSITION', l: `${(fm.pos.x / 1000).toFixed(1)}E ${(fm.pos.z / 1000).toFixed(1)}S`, lc: G };
        rows[5] = { ll: 'REQUIRED / ESTIMATED', l: 'RNP 1.0  ANP 0.05', lc: G };
        break;
      }
    }
    return { title, rows };
  }
}
