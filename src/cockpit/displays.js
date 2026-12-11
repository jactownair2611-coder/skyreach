// Glass-cockpit display painters (PFD, ND, engine/warning display, systems display, CDU).
// Every painter draws into a 2D canvas context of size S x S using live sim data `d`:
// d = { fm, ap, sys, t (type), fam ('airbus'|'boeing'), wind {dir, spd}, time, side, route, cdu }
import { clamp, wrap360, angDiff, KT, FT, NM, DEG, pad } from '../core/math.js';

const C = {
  green: '#22e04a', cyan: '#2ee6ff', magenta: '#ff4cff', amber: '#ffb000', white: '#f4f4f4',
  yellow: '#ffee33', red: '#ff3030', sky: '#2d7fd6', ground: '#8a5a2b', grey: '#6a6f75', dark: '#04070a',
};
const font = (px, bold = false) => `${bold ? 'bold ' : ''}${px}px "Courier New", ui-monospace, monospace`;
function txt(g, s, x, y, col = C.white, px = 20, align = 'left', base = 'middle', bold = false) {
  g.fillStyle = col; g.font = font(px, bold); g.textAlign = align; g.textBaseline = base; g.fillText(s, x, y);
}
function box(g, x, y, w, h, col, lw = 2) { g.strokeStyle = col; g.lineWidth = lw; g.strokeRect(x, y, w, h); }
function line(g, x1, y1, x2, y2, col = C.white, lw = 2) { g.strokeStyle = col; g.lineWidth = lw; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); }

// ------------------------------------------------------------------ PFD
export function drawPFD(g, S, d) {
  const { fm, ap, fam } = d;
  const o = fm.out;
  g.fillStyle = C.dark; g.fillRect(0, 0, S, S);
  if (!d.powered) return;
  const cx = S * 0.47, cy = S * 0.47, R = S * 0.25;
  const pitch = fm.pitch, bank = fm.bank;
  const ppd = R / 11; // pixels per degree
  // ---- attitude
  g.save();
  g.beginPath();
  if (fam === 'airbus') { g.rect(cx - R, cy - R, R * 2, R * 2); }
  else { g.roundRect ? g.roundRect(cx - R, cy - R, R * 2, R * 2, 26) : g.rect(cx - R, cy - R, R * 2, R * 2); }
  g.clip();
  g.translate(cx, cy); g.rotate(-bank * DEG);
  const hy = pitch * ppd;
  g.fillStyle = C.sky; g.fillRect(-S, -S + hy, S * 2, S);
  g.fillStyle = C.ground; g.fillRect(-S, hy, S * 2, S);
  line(g, -S, hy, S, hy, C.white, 3);
  // pitch ladder
  g.font = font(15); g.fillStyle = C.white; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let p = -30; p <= 30; p += 2.5) {
    if (p === 0) continue;
    const y = hy - p * ppd; if (Math.abs(y) > R * 1.1) continue;
    const major = p % 10 === 0, mid = p % 5 === 0;
    const w = major ? 50 : mid ? 30 : 14;
    line(g, -w, y, w, y, C.white, 2);
    if (major) { g.fillText(String(Math.abs(p)), -w - 18, y); g.fillText(String(Math.abs(p)), w + 18, y); }
  }
  g.restore();
  // bank scale
  g.save(); g.translate(cx, cy);
  g.strokeStyle = C.white; g.lineWidth = 2;
  for (const a of [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60]) {
    const r1 = R * 0.92, r2 = R * (Math.abs(a) % 30 === 0 ? 0.83 : 0.87);
    const ang = (a - 90) * DEG;
    line(g, Math.cos(ang) * r1, Math.sin(ang) * r1, Math.cos(ang) * r2, Math.sin(ang) * r2, a === 0 ? C.yellow : C.white, 2);
  }
  g.rotate(-bank * DEG);
  g.fillStyle = C.yellow; g.beginPath(); g.moveTo(0, -R * 0.82); g.lineTo(-9, -R * 0.74); g.lineTo(9, -R * 0.74); g.closePath(); g.fill();
  // slip/skid
  const slip = clamp((o.beta || 0) * 3, -20, 20);
  g.fillStyle = C.yellow; g.fillRect(-10 + slip * 1.5, -R * 0.72, 20, 6);
  g.restore();
  // aircraft symbol
  g.fillStyle = '#000'; g.strokeStyle = C.yellow; g.lineWidth = 3;
  if (fam === 'airbus') {
    g.fillRect(cx - 95, cy - 4, 55, 8); g.strokeRect(cx - 95, cy - 4, 55, 8);
    g.fillRect(cx + 40, cy - 4, 55, 8); g.strokeRect(cx + 40, cy - 4, 55, 8);
    g.fillRect(cx - 5, cy - 5, 10, 10); g.strokeRect(cx - 5, cy - 5, 10, 10);
  } else {
    g.fillRect(cx - 100, cy - 5, 60, 10); g.strokeRect(cx - 100, cy - 5, 60, 10);
    g.fillRect(cx + 40, cy - 5, 60, 10); g.strokeRect(cx + 40, cy - 5, 60, 10);
    g.fillRect(cx - 6, cy - 6, 12, 12); g.strokeRect(cx - 6, cy - 6, 12, 12);
  }
  // flight director
  if (ap.mcp.fd && ap.fd && !fm.onGround) {
    if (ap.fd.pitch !== null) { const y = cy - clamp(ap.fd.pitch, -10, 10) * ppd; line(g, cx - 80, y, cx + 80, y, C.green, 3); }
    if (ap.fd.roll !== null) { const x = cx + clamp(ap.fd.roll, -15, 15) * 4; line(g, x, cy - 80, x, cy + 80, C.green, 3); }
  }
  // ILS deviation
  const dev = ap.ilsDev;
  if (dev && dev.loc !== null && dev.loc !== undefined) {
    const lx = cx + clamp(dev.loc, -2.2, 2.2) * (R * 0.35);
    for (const k of [-2, -1, 1, 2]) { g.strokeStyle = C.white; g.beginPath(); g.arc(cx + k * R * 0.35, cy + R + 22, 4, 0, 7); g.stroke(); }
    g.fillStyle = C.magenta; g.beginPath(); g.moveTo(lx - 12, cy + R + 22); g.lineTo(lx, cy + R + 14); g.lineTo(lx + 12, cy + R + 22); g.lineTo(lx, cy + R + 30); g.closePath(); g.fill();
    if (dev.gs !== null && dev.gs !== undefined) {
      const gy = cy - clamp(-dev.gs, -2.2, 2.2) * (R * 0.35);
      for (const k of [-2, -1, 1, 2]) { g.beginPath(); g.arc(cx + R + 22, cy + k * R * 0.35, 4, 0, 7); g.stroke(); }
      g.fillStyle = C.magenta; g.beginPath(); g.moveTo(cx + R + 22, gy - 12); g.lineTo(cx + R + 30, gy); g.lineTo(cx + R + 22, gy + 12); g.lineTo(cx + R + 14, gy); g.closePath(); g.fill();
    }
    if (ap.ils) txt(g, `${ap.ils.ident} ${ap.ils.freq}`, 14, S - 38, C.magenta, 17);
    if (dev.dist) txt(g, `${(dev.dist / NM).toFixed(1)} NM`, 14, S - 16, C.magenta, 17);
  }
  // ---- speed tape
  const ias = Math.max(30, o.ias / KT), tx = S * 0.06, tw = S * 0.13, th = R * 2.15, ty = cy - th / 2;
  g.fillStyle = '#3a4048'; g.fillRect(tx, ty, tw, th);
  g.save(); g.beginPath(); g.rect(tx, ty, tw, th); g.clip();
  const kpp = th / 80; // 80 kt visible
  g.font = font(18); g.textAlign = 'right'; g.fillStyle = C.white;
  for (let v = Math.floor((ias - 45) / 10) * 10; v < ias + 45; v += 10) {
    if (v < 30) continue;
    const y = cy - (v - ias) * kpp;
    line(g, tx + tw - 14, y, tx + tw, y, C.white, 2);
    if (v % 20 === 0) g.fillText(String(v), tx + tw - 18, y);
  }
  // Vmo barber pole & stall band
  const vmoY = cy - (d.t.vmo - ias) * kpp;
  for (let y = vmoY; y > ty - 20; y -= 16) { g.fillStyle = C.red; g.fillRect(tx + tw - 8, y - 8, 8, 8); g.fillStyle = C.white; g.fillRect(tx + tw - 8, y - 16, 8, 8); }
  const vs = d.t.vref / 1.23 * (1 - fm.surf.flap * 0.12 + 0.12);
  const vsY = cy - (vs - ias) * kpp;
  if (!fm.onGround) { g.fillStyle = C.red; g.fillRect(tx + tw - 8, vsY, 8, th); g.fillStyle = C.amber; g.fillRect(tx + tw - 8, vsY - (vs * 0.13) * kpp, 4, (vs * 0.13) * kpp); }
  // speed target
  const st = ap.spdTarget ? ap.spdTarget / 1 : ap.mcp.spd;
  const sy = cy - (st - ias) * kpp;
  g.fillStyle = ap.spdManaged ? C.magenta : C.cyan; g.beginPath(); g.moveTo(tx + tw, sy); g.lineTo(tx + tw + 14, sy - 10); g.lineTo(tx + tw + 14, sy + 10); g.closePath(); g.fill();
  // V speeds on ground
  if (fm.onGround || o.agl < 30 * FT) {
    for (const [lbl, v] of [['1', ap.v1], ['R', ap.vr], ['2', ap.v2]]) { const y = cy - (v - ias) * kpp; txt(g, lbl, tx + tw + 4, y, C.cyan, 15); }
  }
  // speed trend
  const trend = (ap.accKt || 0) * 10;
  if (Math.abs(trend) > 2) { line(g, tx + tw - 4, cy, tx + tw - 4, cy - trend * kpp, C.yellow, 3); }
  g.restore();
  // readout
  g.fillStyle = '#000'; g.fillRect(tx - 2, cy - 18, tw - 10, 36); box(g, tx - 2, cy - 18, tw - 10, 36, C.yellow, 2);
  txt(g, String(Math.round(ias)).padStart(3, ' '), tx + tw / 2 - 6, cy, C.white, 26, 'center', 'middle', true);
  txt(g, fam === 'airbus' ? '' : String(Math.round(st)), tx + tw / 2, ty - 16, C.magenta, 20, 'center');
  if (o.mach > 0.4) txt(g, '.' + String(Math.round(o.mach * 1000)).padStart(3, '0'), tx + tw / 2, ty + th + 18, C.green, 20, 'center');
  // ---- altitude tape
  const alt = fm.pos.y / FT, ax = S * 0.79, aw = S * 0.12;
  g.fillStyle = '#3a4048'; g.fillRect(ax, ty, aw, th);
  g.save(); g.beginPath(); g.rect(ax, ty, aw, th); g.clip();
  const fpp = th / 1000;
  g.font = font(17); g.textAlign = 'left'; g.fillStyle = C.white;
  for (let a = Math.floor((alt - 600) / 100) * 100; a < alt + 600; a += 100) {
    const y = cy - (a - alt) * fpp;
    line(g, ax, y, ax + 12, y, C.white, 2);
    if (a % 500 === 0) g.fillText(String(a / 100 | 0).padStart(3, '0'), ax + 16, y);
  }
  // ground reference
  const gy = cy - (fm.out.groundY / FT - alt) * fpp;
  g.fillStyle = C.amber; for (let y = gy; y < ty + th; y += 12) { line(g, ax, y, ax + aw, y + 12, C.amber, 2); }
  // altitude target bug
  const atY = clamp(cy - (ap.mcp.alt - alt) * fpp, ty, ty + th);
  g.fillStyle = C.cyan; g.fillRect(ax, atY - 10, 8, 20);
  g.restore();
  g.fillStyle = '#000'; g.fillRect(ax + 6, cy - 20, aw + 6, 40); box(g, ax + 6, cy - 20, aw + 6, 40, C.yellow, 2);
  txt(g, String(Math.round(alt / 20) * 20).padStart(5, ' '), ax + aw / 2 + 8, cy, C.green, 24, 'center', 'middle', true);
  txt(g, String(ap.mcp.alt), ax + aw / 2, ty - 16, C.cyan, 20, 'center');
  // baro
  txt(g, d.baro || 'STD', ax + aw / 2, ty + th + 18, C.cyan, 18, 'center');
  // vertical speed
  const vsx = S * 0.93, vsFpm = o.vs / FT * 60;
  g.fillStyle = '#30353b'; g.fillRect(vsx, cy - R, S * 0.05, R * 2);
  const vpp = (v) => cy - Math.sign(v) * Math.min(1, Math.sqrt(Math.abs(v) / 6000)) * R * 0.95;
  for (const v of [-6000, -2000, -1000, 0, 1000, 2000, 6000]) line(g, vsx, vpp(v), vsx + 8, vpp(v), C.white, 2);
  line(g, vsx + S * 0.05, cy, vsx + 4, vpp(vsFpm), C.green, 3);
  if (Math.abs(vsFpm) > 200) txt(g, String(Math.round(Math.abs(vsFpm) / 100)), vsx + 14, vsFpm > 0 ? cy - R - 12 : cy + R + 12, C.green, 17);
  // radio altitude
  const ra = o.agl / FT;
  if (ra < 2500) txt(g, String(Math.round(ra > 50 ? ra / 10 * 10 : ra)), cx, cy + R * 0.7, ra < 400 ? C.amber : C.green, 24, 'center', 'middle', true);
  // ---- heading tape
  const hdg = fm.heading, hy0 = S * 0.86, hw = R * 2;
  g.fillStyle = '#3a4048'; g.fillRect(cx - hw / 2, hy0, hw, S * 0.07);
  g.save(); g.beginPath(); g.rect(cx - hw / 2, hy0, hw, S * 0.07); g.clip();
  const dpp = hw / 50;
  for (let h = Math.floor((hdg - 30) / 5) * 5; h < hdg + 30; h += 5) {
    const x = cx + angDiff(hdg, wrap360(h)) * dpp;
    line(g, x, hy0, x, hy0 + (h % 10 === 0 ? 14 : 8), C.white, 2);
    if (h % 10 === 0) txt(g, String(wrap360(h) / 10 | 0).padStart(2, '0'), x, hy0 + 28, C.white, 17, 'center');
  }
  const hbx = cx + clamp(angDiff(hdg, ap.mcp.hdg), -26, 26) * dpp;
  g.fillStyle = C.cyan; g.fillRect(hbx - 6, hy0, 12, 10);
  // track
  const tkx = cx + angDiff(hdg, o.trk || hdg) * dpp;
  g.strokeStyle = C.green; g.beginPath(); g.moveTo(tkx, hy0 + 2); g.lineTo(tkx - 7, hy0 + 12); g.lineTo(tkx, hy0 + 22); g.lineTo(tkx + 7, hy0 + 12); g.closePath(); g.stroke();
  g.restore();
  line(g, cx, hy0 - 6, cx, hy0 + 12, C.yellow, 4);
  // ---- FMA
  const f = ap.fma();
  g.fillStyle = '#000'; g.fillRect(0, 0, S, S * 0.095);
  const cols = [f.thr, f.ver, f.lat, '', f.ap];
  const colsW = S / 5;
  cols.forEach((s, i) => { if (s) txt(g, s, colsW * i + colsW / 2, S * 0.032, i === 4 ? C.white : C.green, 19, 'center'); if (i) line(g, colsW * i, 4, colsW * i, S * 0.09, C.grey, 2); });
  if (f.arm) txt(g, f.arm, colsW * 1.5 + colsW / 2, S * 0.072, C.cyan, 17, 'center');
  if (ap.apDiscAlert > 0 && (Date.now() / 300 | 0) % 2) { txt(g, 'AP OFF', cx, S * 0.13, C.red, 24, 'center', 'middle', true); }
  if (fm.stall > 0.1 && !fm.onGround && fm.out.ias > 25) txt(g, 'STALL', cx, cy - R * 0.5, C.red, 34, 'center', 'middle', true);
  if (d.sys.warnings.includes('TOO LOW GEAR')) txt(g, 'TOO LOW GEAR', cx, cy + R * 0.45, C.red, 22, 'center', 'middle', true);
}

// ------------------------------------------------------------------ ND
export function drawND(g, S, d) {
  const { fm, ap } = d;
  g.fillStyle = C.dark; g.fillRect(0, 0, S, S);
  if (!d.powered) return;
  const o = fm.out;
  const mode = d.ndMode || 'ARC';
  const range = (d.ndRange || 20) * NM;
  const cx = S / 2, cy = mode === 'ARC' ? S * 0.8 : S * 0.52, R = mode === 'ARC' ? S * 0.66 : S * 0.38;
  const hdg = fm.heading;
  const ppm = R / range;
  // heading/compass rose
  g.save(); g.translate(cx, cy);
  g.strokeStyle = C.white; g.lineWidth = 2;
  g.beginPath(); g.arc(0, 0, R, 0, Math.PI * 2); g.stroke();
  g.setLineDash([6, 8]); g.beginPath(); g.arc(0, 0, R / 2, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
  for (let h = 0; h < 360; h += 5) {
    const a = (h - hdg - 90) * DEG;
    const l = h % 10 === 0 ? 16 : 8;
    line(g, Math.cos(a) * R, Math.sin(a) * R, Math.cos(a) * (R - l), Math.sin(a) * (R - l), C.white, 2);
    if (h % 30 === 0) { g.save(); g.rotate((h - hdg) * DEG); txt(g, String(h / 10), 0, -R + 30, C.white, 20, 'center'); g.restore(); }
  }
  // heading bug
  g.save(); g.rotate(angDiff(hdg, ap.mcp.hdg) * DEG); g.fillStyle = C.cyan; g.beginPath(); g.moveTo(-10, -R - 2); g.lineTo(10, -R - 2); g.lineTo(0, -R + 14); g.closePath(); g.fill(); g.restore();
  // track line
  g.save(); g.rotate(angDiff(hdg, o.trk || hdg) * DEG); g.setLineDash([10, 8]); line(g, 0, 0, 0, -R, C.green, 2); g.setLineDash([]); g.restore();
  // world → screen
  const toS = (x, z) => {
    const dx = x - fm.pos.x, dz = z - fm.pos.z;
    const a = -hdg * DEG; // rotate so heading is up; world north = -z
    const ex = dx, ny = -dz;
    const rx = ex * Math.cos(a) - ny * Math.sin(a);
    const ry = ex * Math.sin(a) + ny * Math.cos(a);
    return [rx * ppm, -ry * ppm];
  };
  g.beginPath(); g.arc(0, 0, R + 40, 0, Math.PI * 2); g.clip();
  // weather radar returns
  if (d.wxRadar && d.weather) {
    const cells = d.weather.radarCells ? d.weather.radarCells(fm.pos.x, fm.pos.z, range) : [];
    for (const c of cells) {
      const [sx, sy] = toS(c.x, c.z);
      g.fillStyle = c.v > 0.75 ? 'rgba(255,40,40,0.7)' : c.v > 0.45 ? 'rgba(255,230,30,0.6)' : 'rgba(40,200,60,0.5)';
      g.beginPath(); g.arc(sx, sy, c.r * ppm, 0, 7); g.fill();
    }
  }
  // airports
  for (const apt of d.airports || []) {
    const [sx, sy] = toS(apt.x, apt.z);
    if (sx * sx + sy * sy > (R * 1.2) ** 2) continue;
    g.strokeStyle = C.magenta; g.lineWidth = 2; g.beginPath(); g.arc(sx, sy, 7, 0, 7); g.stroke();
    txt(g, apt.id, sx + 10, sy - 10, C.white, 15);
    for (const rw of (apt.runways || apt.layout?.runways || [])) {
      const [a1, b1] = toS(rw.ends[0].thr.x, rw.ends[0].thr.z), [a2, b2] = toS(rw.ends[1].thr.x, rw.ends[1].thr.z);
      line(g, a1, b1, a2, b2, C.white, 3);
    }
  }
  // VORs / fixes
  for (const f of d.fixes || []) {
    const [sx, sy] = toS(f.x, f.z);
    if (sx * sx + sy * sy > R * R * 1.1) continue;
    if (f.vor) { g.strokeStyle = C.cyan; g.lineWidth = 2; g.beginPath(); for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; g.lineTo(sx + Math.cos(a) * 8, sy + Math.sin(a) * 8); } g.closePath(); g.stroke(); txt(g, f.id, sx + 10, sy + 12, C.cyan, 14); }
    else { g.fillStyle = C.grey; g.beginPath(); g.moveTo(sx, sy - 6); g.lineTo(sx + 6, sy + 5); g.lineTo(sx - 6, sy + 5); g.closePath(); g.fill(); txt(g, f.id, sx + 8, sy + 10, C.grey, 12); }
  }
  // route
  const r = ap.route;
  if (r) {
    g.strokeStyle = C.green; g.lineWidth = 3; g.beginPath();
    r.legs.forEach((l, i) => { const [sx, sy] = toS(l.x, l.z); if (i === 0) g.moveTo(sx, sy); else g.lineTo(sx, sy); });
    g.stroke();
    r.legs.forEach((l, i) => {
      const [sx, sy] = toS(l.x, l.z); const act = i === r.active;
      g.strokeStyle = act ? C.white : C.green; g.lineWidth = 2;
      g.beginPath(); g.moveTo(sx, sy - 8); g.lineTo(sx + 8, sy); g.lineTo(sx, sy + 8); g.lineTo(sx - 8, sy); g.closePath(); g.stroke();
      txt(g, l.id, sx + 12, sy - 10, act ? C.magenta : C.green, 15);
      if (l.alt && l.alt.at) txt(g, String(Math.round(l.alt.at / FT / 100) * 100), sx + 12, sy + 8, C.magenta, 12);
    });
    // TOD marker
    if (ap.todDist && ap.distRem > ap.todDist) {
      // approximate location along the active leg
    }
  }
  // ILS course
  if (ap.ils) {
    const e = ap.ils; const L = 14 * NM;
    const u = { x: Math.sin(e.course * DEG), z: -Math.cos(e.course * DEG) };
    const [a1, b1] = toS(e.thr.x, e.thr.z), [a2, b2] = toS(e.thr.x - u.x * L, e.thr.z - u.z * L);
    g.setLineDash([12, 6]); line(g, a1, b1, a2, b2, C.magenta, 2); g.setLineDash([]);
  }
  // traffic (TCAS)
  for (const tr of d.traffic || []) {
    const [sx, sy] = toS(tr.x, tr.z);
    const dAlt = (tr.y - fm.pos.y) / FT / 100;
    const close = Math.hypot(tr.x - fm.pos.x, tr.z - fm.pos.z) < 6 * NM && Math.abs(dAlt) < 12;
    g.fillStyle = close ? C.amber : C.white; g.strokeStyle = g.fillStyle;
    g.beginPath(); g.moveTo(sx, sy - 7); g.lineTo(sx + 7, sy); g.lineTo(sx, sy + 7); g.lineTo(sx - 7, sy); g.closePath(); close ? g.fill() : g.stroke();
    txt(g, (dAlt >= 0 ? '+' : '-') + pad(Math.abs(Math.round(dAlt)), 2), sx, sy + (dAlt >= 0 ? -16 : 16), g.fillStyle, 13, 'center');
  }
  g.restore();
  // own aircraft
  g.strokeStyle = C.yellow; g.lineWidth = 4;
  line(g, cx, cy - 18, cx, cy + 22, C.yellow, 4); line(g, cx - 20, cy - 4, cx + 20, cy - 4, C.yellow, 4); line(g, cx - 8, cy + 18, cx + 8, cy + 18, C.yellow, 4);
  // header info
  g.fillStyle = '#000'; g.fillRect(0, 0, S, 70);
  txt(g, `GS ${Math.round(o.gs / KT)}  TAS ${Math.round(o.tas / KT)}`, 12, 20, C.white, 18);
  const w = d.wind;
  if (w) { txt(g, `${pad(Math.round(w.dir), 3)}°/${Math.round(w.spd / KT)}`, 12, 46, C.green, 18); g.save(); g.translate(40, 90); g.rotate((w.dir + 180 - hdg) * DEG); line(g, 0, -14, 0, 14, C.green, 3); line(g, 0, 14, -6, 6, C.green, 3); line(g, 0, 14, 6, 6, C.green, 3); g.restore(); }
  txt(g, `HDG ${pad(Math.round(hdg), 3)}`, cx, 20, C.green, 22, 'center');
  if (r && r.legs[r.active]) {
    const l = r.legs[r.active]; const dist = Math.hypot(l.x - fm.pos.x, l.z - fm.pos.z) / NM;
    txt(g, l.id, S - 12, 20, C.magenta, 20, 'right');
    txt(g, `${dist.toFixed(1)} NM`, S - 12, 44, C.white, 18, 'right');
    const eta = new Date(0); const mins = (d.time || 0) * 60 + dist / Math.max(o.gs / KT, 60) * 60;
    txt(g, `${pad(Math.floor(mins / 60) % 24, 2)}${pad(Math.floor(mins % 60), 2)}z`, S - 12, 66, C.white, 16, 'right');
  }
  txt(g, `${mode}  ${(range / NM).toFixed(0)}`, 12, S - 16, C.cyan, 16);
  if (d.wxRadar) txt(g, 'WXR', S - 12, S - 16, C.cyan, 16, 'right');
}

// ------------------------------------------------------------------ Engine / warning display (E/WD or EICAS)
function gauge(g, x, y, r, v, vmax, label, valTxt, col = C.green, redline = 0.95) {
  g.strokeStyle = C.white; g.lineWidth = 3;
  const a0 = Math.PI * 0.75, a1 = Math.PI * 2.25 - Math.PI * 0.5;
  g.beginPath(); g.arc(x, y, r, a0, a0 + (a1 - a0)); g.stroke();
  g.strokeStyle = C.red; g.beginPath(); g.arc(x, y, r, a0 + (a1 - a0) * redline, a1); g.stroke();
  const a = a0 + (a1 - a0) * clamp(v / vmax, 0, 1.05);
  line(g, x, y, x + Math.cos(a) * r * 0.95, y + Math.sin(a) * r * 0.95, col, 4);
  g.fillStyle = '#000'; g.fillRect(x - 6, y + 6, r * 1.25, 30); box(g, x - 6, y + 6, r * 1.25, 30, C.grey, 1);
  txt(g, valTxt, x + r * 1.2 - 10, y + 22, col, 22, 'right', 'middle', true);
  if (label) txt(g, label, x, y - r - 14, C.white, 16, 'center');
}
export function drawEWD(g, S, d) {
  const { fm, sys } = d;
  g.fillStyle = C.dark; g.fillRect(0, 0, S, S);
  if (!d.powered) return;
  const n = fm.eng.length;
  const gw = S / n;
  const prop = d.t.engines.type === 'turboprop' || d.t.engines.type === 'prop';
  fm.eng.forEach((e, i) => {
    const x = gw * (i + 0.5) - 10;
    gauge(g, x, S * 0.17, S * 0.085 * (4 / Math.max(n, 2)) ** 0.25, prop ? e.n1 * 0.9 : e.n1, prop ? 100 : 110, i === 0 ? (prop ? 'TRQ' : 'N1') : '', (prop ? e.n1 * 0.9 : e.n1).toFixed(1), e.running ? C.green : C.amber);
    gauge(g, x, S * 0.42, S * 0.07 * (4 / Math.max(n, 2)) ** 0.25, e.egt, 1100, i === 0 ? (prop ? 'ITT' : 'EGT') : '', String(Math.round(e.egt)), e.egt > 950 ? C.amber : C.green, 0.9);
    txt(g, `N2 ${e.n2.toFixed(1)}`, x, S * 0.56, C.green, 18, 'center');
    txt(g, `FF ${Math.round(e.ff * 3600)}`, x, S * 0.6, C.green, 18, 'center');
    if (fm.ctl.rev[i] > 0.1 || e.revPos > 0.1) txt(g, 'REV', x, S * 0.08, e.revPos > 0.9 ? C.green : C.amber, 20, 'center', 'middle', true);
    if (e.starter && !e.running) txt(g, 'AVAIL'.slice(0, 0) + 'START', x, S * 0.64, C.white, 16, 'center');
  });
  const fob = sys.fuelTotal();
  txt(g, `FOB ${Math.round(fob)} KG`, 16, S * 0.69, C.green, 20);
  txt(g, `FLAP ${d.flapLabel}`, S - 16, S * 0.69, C.green, 20, 'right');
  // flap/slat indication
  const fx = S * 0.62, fy = S * 0.74;
  g.strokeStyle = C.white; g.lineWidth = 2; g.beginPath(); g.moveTo(fx, fy); g.lineTo(fx + 60, fy); g.stroke();
  g.fillStyle = C.cyan; g.fillRect(fx - 8 - fm.surf.slat * 40, fy + fm.surf.slat * 14, 8, 6);
  g.fillRect(fx + 60 + fm.surf.flap * 70, fy + fm.surf.flap * 22, 10, 6);
  line(g, 0, S * 0.78, S, S * 0.78, C.grey, 2);
  // warnings & memos
  let y = S * 0.82;
  for (const w of sys.warnings) { txt(g, w, 16, y, C.red, 20, 'left', 'middle', true); y += 26; }
  for (const c of sys.cautions) { txt(g, c, 16, y, C.amber, 19); y += 24; if (y > S - 10) break; }
  let y2 = S * 0.82;
  for (const m of sys.memos) { txt(g, m, S * 0.56, y2, C.green, 18); y2 += 23; if (y2 > S - 10) break; }
}

// ------------------------------------------------------------------ Systems display (fuel / hyd / elec / doors / wheel)
export function drawSD(g, S, d) {
  const { fm, sys } = d;
  g.fillStyle = C.dark; g.fillRect(0, 0, S, S);
  if (!d.powered) return;
  const page = d.sdPage || 'FUEL';
  txt(g, page, S / 2, 24, C.white, 24, 'center', 'middle', true);
  line(g, S / 2 - 40, 40, S / 2 + 40, 40, C.white, 2);
  if (page === 'FUEL') {
    const tk = (x, y, w, h, kg, cap, lbl, pumps) => {
      box(g, x, y, w, h, C.white, 2);
      const f = clamp(kg / Math.max(cap, 1), 0, 1);
      g.fillStyle = 'rgba(34,224,74,0.25)'; g.fillRect(x + 2, y + h - h * f, w - 4, h * f - 2);
      txt(g, String(Math.round(kg)), x + w / 2, y + h / 2, C.green, 22, 'center', 'middle', true);
      txt(g, lbl, x + w / 2, y - 14, C.white, 16, 'center');
      pumps.forEach((p, i) => { const px = x + w * (0.3 + i * 0.4); g.strokeStyle = p ? C.green : C.amber; g.lineWidth = 3; g.strokeRect(px - 12, y + h + 12, 24, 24); if (p) line(g, px, y + h + 12, px, y + h + 36, C.green, 3); else line(g, px - 10, y + h + 24, px + 10, y + h + 24, C.amber, 3); });
    };
    tk(S * 0.05, S * 0.25, S * 0.27, S * 0.25, sys.tanks.L, sys.cap.L, 'LEFT', sys.sw.pumpL);
    tk(S * 0.365, S * 0.25, S * 0.27, S * 0.25, sys.tanks.C, sys.cap.C, 'CTR', sys.sw.pumpC);
    tk(S * 0.68, S * 0.25, S * 0.27, S * 0.25, sys.tanks.R, sys.cap.R, 'RIGHT', sys.sw.pumpR);
    txt(g, 'X FEED', S / 2, S * 0.68, sys.sw.xfeed ? C.green : C.white, 18, 'center');
    g.strokeStyle = sys.sw.xfeed ? C.green : C.white; g.beginPath(); g.arc(S / 2, S * 0.62, 14, 0, 7); g.stroke();
    if (sys.sw.xfeed) line(g, S / 2 - 14, S * 0.62, S / 2 + 14, S * 0.62, C.green, 3); else line(g, S / 2, S * 0.62 - 14, S / 2, S * 0.62 + 14, C.white, 3);
    txt(g, `FOB ${Math.round(sys.fuelTotal())} KG`, S / 2, S * 0.8, C.green, 24, 'center', 'middle', true);
    fm.eng.forEach((e, i) => txt(g, `ENG${i + 1} ${e.fuelPress ? 'PRESS' : 'LO PR'} ${e._tank || ''}`, S * (0.1 + i * 0.8 / Math.max(1, fm.eng.length - 1)) , S * 0.9, e.fuelPress ? C.green : C.amber, 16, i === 0 ? 'left' : 'right'));
  } else if (page === 'ELEC') {
    const gb = (x, y, lbl, on, val) => { box(g, x, y, S * 0.2, S * 0.12, on ? C.green : C.amber, 2); txt(g, lbl, x + S * 0.1, y + 20, C.white, 16, 'center'); txt(g, val, x + S * 0.1, y + 50, on ? C.green : C.amber, 18, 'center'); };
    gb(S * 0.05, S * 0.2, 'BAT', sys.sw.bat, `${sys.batV.toFixed(1)}V`);
    gb(S * 0.4, S * 0.2, 'EXT PWR', sys.sw.extPwr && sys.gpuAvail, sys.gpuAvail ? 'AVAIL' : '---');
    gb(S * 0.75, S * 0.2, 'APU GEN', sys.apuAvail, `${Math.round(sys.apuN)}%`);
    fm.eng.slice(0, 4).forEach((e, i) => gb(S * (0.05 + i * (fm.eng.length > 2 ? 0.235 : 0.7)), S * 0.5, `GEN ${i + 1}`, e.running && sys.sw.gen[i], e.running ? '115V 400HZ' : 'OFF'));
    txt(g, `AC BUS ${sys.ac ? 'NORM' : 'OFF'}`, S / 2, S * 0.75, sys.ac ? C.green : C.amber, 22, 'center');
    txt(g, `DC BUS ${sys.dc ? 'NORM' : 'OFF'}`, S / 2, S * 0.83, sys.dc ? C.green : C.amber, 22, 'center');
  } else if (page === 'BLEED') {
    const engBleed = fm.eng.some((e) => e.running && e.n2 > 55);
    const rows = [
      ['APU BLEED', sys.apuAvail && sys.sw.apuBleed, sys.apuAvail ? 'AVAILABLE' : 'NOT AVAILABLE'],
      ['ENGINE BLEED', engBleed, engBleed ? 'AVAILABLE' : 'OFF'],
      ['BLEED MANIFOLD', sys.bleed, sys.bleed ? 'PRESSURIZED' : 'NO PRESSURE'],
      ['PACK 1', sys.sw.packs[0], sys.sw.packs[0] && (sys.electricPacks ? sys.ac : sys.bleed) ? 'FLOW' : 'OFF'],
      ['PACK 2', sys.sw.packs[1], sys.sw.packs[1] && (sys.electricPacks ? sys.ac : sys.bleed) ? 'FLOW' : 'OFF'],
      ['CABIN PRESS', sys.pressurized, sys.pressurized ? `${Math.round(sys.cabinAlt)} FT` : 'NOT FITTED'],
    ];
    rows.forEach(([label, active, value], i) => {
      const y = S * (0.2 + i * 0.105);
      txt(g, label, S * 0.08, y, C.white, 17);
      txt(g, value, S * 0.92, y, active ? C.green : C.amber, 17, 'right', 'middle', true);
      line(g, S * 0.08, y + 22, S * 0.92, y + 22, C.grey, 1);
    });
    txt(g, sys.family === '787' ? 'ELECTRIC START / ELECTRIC PACKS' : (sys.engineArchitecture || 'ENGINE SYSTEM'), S / 2, S * 0.88, C.cyan, 15, 'center');
  } else if (page === 'OVERVIEW') {
    const rows = [
      ['ELECTRICAL', sys.ac && sys.dc, sys.ac && sys.dc ? 'NORMAL' : 'CHECK'],
      ['HYDRAULICS', fm.hyd, fm.hyd ? 'PRESSURIZED' : 'LOW PRESSURE'],
      ['FUEL', sys.fuelTotal() > 0, `${Math.round(sys.fuelTotal())} KG`],
      ['BLEED / AIR', sys.bleed || sys.electricPacks, sys.bleed || sys.electricPacks ? 'AVAILABLE' : 'OFF'],
      ['ENGINES', fm.eng.every((e) => e.running), `${fm.eng.filter((e) => e.running).length}/${fm.eng.length} RUNNING`],
      ['CABIN', sys.pressurized, sys.pressurized ? `${Math.round(sys.cabinAlt)} FT` : 'UNPRESSURIZED'],
    ];
    rows.forEach(([label, active, value], i) => {
      const y = S * (0.2 + i * 0.105);
      txt(g, label, S * 0.08, y, C.white, 17);
      txt(g, value, S * 0.92, y, active ? C.green : C.amber, 17, 'right', 'middle', true);
      line(g, S * 0.08, y + 22, S * 0.92, y + 22, C.grey, 1);
    });
    txt(g, `${sys.family.toUpperCase()}  /  ${sys.engineArchitecture.toUpperCase()}`, S / 2, S * 0.88, C.cyan, 15, 'center');
  } else if (page === 'HYD') {
    const names = d.fam === 'airbus' ? ['GREEN', 'YELLOW', 'BLUE'] : ['LEFT', 'RIGHT', 'CENTER'];
    sys.hydP.forEach((p, i) => { const x = S * (0.18 + i * 0.32); txt(g, names[i], x, S * 0.25, C.white, 20, 'center'); txt(g, String(Math.round(p / 50) * 50), x, S * 0.35, p > 1500 ? C.green : C.amber, 26, 'center', 'middle', true); line(g, x, S * 0.4, x, S * 0.7, p > 1500 ? C.green : C.amber, 4); });
    txt(g, `ELEC PUMPS ${sys.sw.hydElec.map((v) => (v ? 'ON' : 'OFF')).join(' / ')}`, S / 2, S * 0.82, C.white, 18, 'center');
  } else if (page === 'DOOR') {
    const doors = d.doors || {};
    g.strokeStyle = C.white; g.lineWidth = 2;
    g.beginPath(); g.ellipse(S / 2, S * 0.55, S * 0.12, S * 0.38, 0, 0, Math.PI * 2); g.stroke();
    let i = 0;
    for (const [k, v] of Object.entries(doors)) {
      const left = k.includes('L') || k.startsWith('nose'); const y = S * 0.25 + (i % 6) * S * 0.1;
      txt(g, k.toUpperCase(), left ? S * 0.12 : S * 0.88, y, v > 0.02 ? C.amber : C.green, 16, left ? 'left' : 'right');
      i++;
    }
    txt(g, `CABIN ALT ${Math.round(sys.cabinAlt)} FT`, S / 2, S * 0.95, C.green, 18, 'center');
  } else if (page === 'WHEEL') {
    txt(g, `AUTO BRK ${sys.sw.autobrake}`, S / 2, S * 0.2, C.green, 22, 'center');
    txt(g, `PARK BRK ${fm.ctl.park ? 'ON' : 'OFF'}`, S / 2, S * 0.3, fm.ctl.park ? C.amber : C.green, 22, 'center');
    const temps = d.brakeTemp || [100, 100, 100, 100];
    temps.forEach((tp, i) => txt(g, `${Math.round(tp)}°C`, S * (0.2 + i * 0.2), S * 0.55, tp > 300 ? C.amber : C.green, 20, 'center'));
    txt(g, `GEAR ${fm.surf.gear > 0.99 ? 'DOWN' : fm.surf.gear < 0.01 ? 'UP' : 'TRANSIT'}`, S / 2, S * 0.75, fm.surf.gear > 0.99 ? C.green : C.amber, 24, 'center', 'middle', true);
  }
  // bottom status
  line(g, 0, S * 0.9 + 20, S, S * 0.9 + 20, C.grey, 1);
  const tat = Math.round(fm.out.oat || 15);
  txt(g, `TAT ${tat}°C  SAT ${tat - 2}°C`, 12, S - 14, C.green, 16);
  txt(g, `GW ${Math.round(fm.mass)} KG`, S - 12, S - 14, C.green, 16, 'right');
}

// ------------------------------------------------------------------ CDU / MCDU
export function drawCDU(g, S, d) {
  g.fillStyle = '#020403'; g.fillRect(0, 0, S, S);
  if (!d.powered) return;
  const cdu = d.cdu; if (!cdu) return;
  const lines = cdu.render(d);
  const lh = S / 14.5;
  txt(g, lines.title || '', S / 2, lh * 0.7, C.white, 26, 'center', 'middle', true);
  for (let i = 0; i < 6; i++) {
    const L = lines.rows[i] || {};
    if (L.ll) txt(g, L.ll, 10, lh * (1.7 + i * 2), C.white, 17);
    if (L.lr) txt(g, L.lr, S - 10, lh * (1.7 + i * 2), C.white, 17, 'right');
    if (L.l) txt(g, L.l, 10, lh * (2.6 + i * 2), L.lc || C.green, 23, 'left', 'middle', true);
    if (L.r) txt(g, L.r, S - 10, lh * (2.6 + i * 2), L.rc || C.green, 23, 'right', 'middle', true);
  }
  txt(g, (cdu.scratch || '') + ((Date.now() / 500 | 0) % 2 ? '_' : ''), 10, S - lh * 0.6, C.white, 22);
  if (cdu.msg) txt(g, cdu.msg, S - 10, S - lh * 0.6, C.amber, 18, 'right');
}

// ------------------------------------------------------------------ standby instrument
export function drawStandby(g, S, d) {
  const { fm } = d;
  g.fillStyle = '#000'; g.fillRect(0, 0, S, S);
  const cx = S / 2, cy = S / 2, R = S * 0.32;
  g.save(); g.beginPath(); g.arc(cx, cy, R, 0, 7); g.clip(); g.translate(cx, cy); g.rotate(-fm.bank * DEG);
  const hy = fm.pitch * R / 20; g.fillStyle = C.sky; g.fillRect(-S, -S + hy, S * 2, S); g.fillStyle = C.ground; g.fillRect(-S, hy, S * 2, S); line(g, -S, hy, S, hy, C.white, 2);
  g.restore();
  line(g, cx - 40, cy, cx - 12, cy, C.yellow, 4); line(g, cx + 12, cy, cx + 40, cy, C.yellow, 4);
  txt(g, String(Math.round(fm.out.ias / KT)), 10, cy, C.white, 22);
  txt(g, String(Math.round(fm.pos.y / FT / 10) * 10), S - 10, cy, C.white, 22, 'right');
}
