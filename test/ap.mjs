import { TYPES } from '../src/aircraft/types.js';
import { FlightModel } from '../src/sim/flight.js';
import { Systems } from '../src/sim/systems.js';
import { Autopilot } from '../src/sim/autopilot.js';
import { buildRoute, bestRunwayEnd } from '../src/sim/nav.js';
import { AIRPORTS, airportById, heightAt } from '../src/world/geography.js';
import { KT, FT, NM } from '../src/core/math.js';
const t = TYPES[process.argv[2] || 'A20N'];
const fm = new FlightModel(t);
const xMG = t.gear.wb * 0.92 - t.gear.wb;
fm.setContacts([{ name: 'nose', x: t.gear.wb * 0.92, z: 0 }, { name: 'mainL', x: xMG, z: -t.gear.track / 2 }, { name: 'mainR', x: xMG, z: t.gear.track / 2 }], t.gear.gearH);
fm.engPos = fm.eng.map((e, i) => ({ x: 0, y: -2, z: (i < fm.eng.length / 2 ? -1 : 1) * 5 }));
const sys = new Systems(t, fm); sys.readyToFly();
const ap = new Autopilot(fm, sys);
const O = airportById(process.argv[3] || 'SPMI'), D = airportById(process.argv[4] || 'SBWT');
const dep = bestRunwayEnd(O, 270), arr = bestRunwayEnd(D, 270);
const route = buildRoute(O, dep, D, arr);
ap.route = route; ap.tuneILS(route.ils);
console.log('route', route.legs.map(l => l.id).join(' '), (route.total / NM).toFixed(0), 'nm cruise', (route.cruise / FT).toFixed(0));
const e = dep.end; const u = { x: (e.far.x - e.thr.x) / dep.rw.len, z: (e.far.z - e.thr.z) / dep.rw.len };
fm.placeOnGround(e.thr.x + u.x * 60, O.elev, e.thr.z + u.z * 60, e.hdg);
const world = { groundAt: (x, z) => ({ h: heightAt(x, z) }) };
fm.ctl.park = false; fm.ctl.flapIdx = 2; fm.ctl.spoilersArmed = true; sys.sw.autobrake = 'RTO';
ap.mcp.alt = 9000; ap.mcp.spd = 250; ap.mcp.hdg = Math.round(e.hdg);
ap.setLat('LNAV'); ap.setVer('VNAV');
const dt = 1 / 30; let T = 0;
const inp = { pitch: 0, roll: 0, yaw: 0, tiller: 0, thr: null, brakeL: 0, brakeR: 0, toga: false };
let next = 0;
const log = (s='') => { const f = ap.fma(); console.log(T.toFixed(0).padStart(5), s.padEnd(8), 'ias', (fm.out.ias / KT).toFixed(0).padStart(3), 'alt', (fm.pos.y / FT).toFixed(0).padStart(6), 'agl', (fm.out.agl/FT).toFixed(0).padStart(5), 'vs', (fm.out.vs / FT * 60).toFixed(0).padStart(6), 'p', fm.pitch.toFixed(1), 'b', fm.bank.toFixed(1), 'h', fm.heading.toFixed(0), f.thr, f.lat, f.ver, '|', f.arm, f.ap, 'wp', route.legs[route.active]?.id, 'rem', ((ap.distRem||0)/NM).toFixed(1), 'flap', fm.ctl.flapIdx, 'g', fm.ctl.gearDown?1:0, ap.ilsDev.loc?.toFixed(2), ap.ilsDev.gs?.toFixed(2), fm.crashed||''); };
let phase = 'to';
for (let i = 0; i < 30 * 60 * 40 && !fm.crashed; i++) {
  inp.toga = i === 30; inp.pitch = 0;
  const ias = fm.out.ias / KT || 0, agl = fm.out.agl / FT;
  if (phase === 'to') { if (ias > t.vr) inp.pitch = 0.6; if (agl > 50) { fm.ctl.gearDown = false; } if (agl > 400) { ap.engageAP(); ap.setLat('LNAV'); ap.setVer('VNAV'); phase = 'clb'; log('AP ON'); } }
  if (phase === 'clb' && agl > 3000) { fm.ctl.flapIdx = 0; }
  if (phase === 'clb' && ap.distRem < 22 * NM && ap.vnavPhase === 'DES') { phase = 'app'; ap.mcp.alt = 3000; log('DES'); }
  if (phase === 'clb' && !t.vnav && ap.distRem < ((fm.pos.y/FT - D.elev/FT) / 1000 * 3.3 + 8) * NM) { phase = 'app'; ap.mcp.alt = 3000; ap.mcp.spd = 210; ap.setVer('FLCH'); log('DES'); }
  if (phase === 'app') {
    if (ap.distRem < 16 * NM) fm.ctl.flapIdx = Math.max(fm.ctl.flapIdx, 2);
    if (ap.distRem < 11 * NM) { if (!ap.armed.gs && ap.ver !== 'GS' && ap.ver!=='FLARE') ap.setVer('APP'); }
    if (ap.distRem < 9 * NM) { fm.ctl.gearDown = true; fm.ctl.flapIdx = Math.max(fm.ctl.flapIdx, 3); sys.sw.autobrake = 'MED'; }
    if (ap.distRem < 7 * NM) fm.ctl.flapIdx = fm.detents.length - 1;
  }
  sys.update(dt);
  ap.update(dt, inp);
  for (const en of fm.eng) en.update(dt, fm.ctl.thr[en.idx], { ...fm.env }, sys.bleed, en._fuelAvail);
  fm.step(dt, world); T += dt;
  if (T >= next) { if(process.env.DBG) console.log('   n1', fm.eng.map(e=>e.n1.toFixed(0)+'/'+(e.thrust/1000).toFixed(0)+'kN fuel'+e.fuel+' run'+e.running).join(' '), 'thr', fm.ctl.thr.map(v=>v.toFixed(2)), 'beta', (fm.out.beta||0).toFixed(1), 'rud', fm.ctl.rud.toFixed(2),'ail',fm.ctl.ail.toFixed(2), 'sb', fm.ctl.speedbrake, 'spl', fm.surf.spoiler?.toFixed(2), 'tanks', JSON.stringify(sys.tanks), 'stall', fm.stall); log('th'+ap.thetaT.toFixed(1)+' g'+(ap.gammaT*57.3).toFixed(1)+' gi'+(ap.gInt??0).toFixed(1)+' a'+fm.out.alpha.toFixed(1)+' e'+fm.ctl.elev.toFixed(2)+' tr'+fm.ctl.trim.toFixed(2)); next += +(process.env.STEP||30); }
  if (phase === 'app' && fm.onGround && fm.out.gs < 8) { log('STOPPED'); break; }
}
log('END'); console.log('touch', JSON.stringify(fm.lastTouch));
