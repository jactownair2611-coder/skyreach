// Livery painter: draws fuselage (windows, doors, cockpit glass, cheatlines, titles) and
// tail fin art on canvases that are UV-mapped to the aircraft geometry.
// Fuselage UV: u = s / L (nose -> tail), v = alpha / 2PI where alpha is the angle around
// the fuselage measured from the top through the RIGHT side. Canvas top half = LEFT side
// (drawn normally, nose on the left); bottom half = RIGHT side (drawn rotated 180deg).
import * as THREE from 'three';

const W = 4096, HS = 512;
const cache = new Map();

function roundRect(x, X, y, w, h, r) {
  x.beginPath();
  x.moveTo(X + r, y); x.lineTo(X + w - r, y); x.quadraticCurveTo(X + w, y, X + w, y + r);
  x.lineTo(X + w, y + h - r); x.quadraticCurveTo(X + w, y + h, X + w - r, y + h);
  x.lineTo(X + r, y + h); x.quadraticCurveTo(X, y + h, X, y + h - r);
  x.lineTo(X, y + r); x.quadraticCurveTo(X, y, X + r, y); x.closePath();
}

// Cockpit window polygons in (t = s / noseLen, alpha deg) for a side view
export const COCKPIT = {
  airbus: { mask: null, wins: [[[0.41, 5], [0.66, 4], [0.70, 41], [0.43, 58]], [[0.72, 24], [0.84, 26], [0.85, 62], [0.73, 60]], [[0.86, 28], [0.95, 30], [0.95, 60], [0.865, 61]]] },
  a220: { mask: null, wins: [[[0.41, 5], [0.66, 4], [0.71, 43], [0.43, 60]], [[0.73, 24], [0.86, 28], [0.86, 62], [0.74, 61]]] },
  a350: { mask: [[0.37, 2], [1.02, 20], [1.04, 66], [0.92, 68], [0.62, 64], [0.37, 61]], wins: [[[0.41, 5], [0.66, 4], [0.70, 41], [0.43, 58]], [[0.72, 24], [0.86, 26], [0.86, 62], [0.73, 60]], [[0.87, 28], [0.97, 30], [0.97, 60], [0.875, 61]]] },
  boeing737: { mask: null, wins: [[[0.41, 4], [0.64, 3], [0.68, 40], [0.43, 56]], [[0.70, 22], [0.80, 24], [0.81, 60], [0.705, 58]], [[0.82, 26], [0.92, 28], [0.90, 60], [0.825, 61]]] },
  boeing777: { mask: null, wins: [[[0.41, 5], [0.66, 4], [0.70, 41], [0.43, 58]], [[0.72, 22], [0.86, 26], [0.85, 62], [0.725, 60]], [[0.87, 28], [0.96, 30], [0.95, 60], [0.875, 61]]] },
  boeing767: { mask: null, wins: [[[0.41, 5], [0.66, 4], [0.70, 41], [0.43, 58]], [[0.72, 22], [0.86, 26], [0.85, 62], [0.725, 60]], [[0.87, 28], [0.96, 30], [0.95, 60], [0.875, 61]]] },
  boeing787: { mask: null, wins: [[[0.40, 5], [0.68, 4], [0.74, 46], [0.42, 62]], [[0.76, 22], [0.95, 28], [0.90, 64], [0.765, 62]]] },
  boeing747: { mask: null, wins: [] },
  embraer: { mask: null, wins: [[[0.41, 5], [0.66, 4], [0.70, 41], [0.43, 58]], [[0.72, 24], [0.86, 28], [0.86, 62], [0.73, 60]]] },
  crj: { mask: null, wins: [[[0.41, 5], [0.66, 4], [0.70, 41], [0.43, 58]], [[0.72, 24], [0.86, 28], [0.86, 62], [0.73, 60]]] },
  ga: { mask: null, wins: [[[0.53, 4], [0.78, 3], [0.8, 46], [0.55, 60]], [[0.81, 26], [0.98, 26], [0.98, 72], [0.82, 70]]] },
  q400: { mask: null, wins: [[[0.41, 5], [0.66, 4], [0.70, 41], [0.43, 58]], [[0.72, 24], [0.86, 28], [0.86, 62], [0.73, 60]]] },
};

function drawLogo(x, kind, cx, cy, s, c1, c2) {
  x.save(); x.translate(cx, cy); x.scale(s, s);
  x.fillStyle = c1; x.strokeStyle = c1; x.lineWidth = 0.06;
  switch (kind) {
    case 'wing':
      x.beginPath(); x.moveTo(-0.8, 0.3); x.quadraticCurveTo(0, -0.9, 0.9, -0.5); x.quadraticCurveTo(0.1, -0.2, -0.8, 0.3); x.fill();
      x.fillStyle = c2; x.beginPath(); x.moveTo(-0.7, 0.55); x.quadraticCurveTo(0.1, -0.35, 0.85, -0.15); x.quadraticCurveTo(0.1, 0.1, -0.7, 0.55); x.fill();
      break;
    case 'sun':
      x.beginPath(); x.arc(0, 0, 0.42, 0, Math.PI * 2); x.fill();
      for (let i = 0; i < 12; i++) { x.save(); x.rotate(i * Math.PI / 6); x.fillRect(0.5, -0.05, 0.35, 0.1); x.restore(); }
      break;
    case 'wave':
      for (let k = 0; k < 3; k++) { x.strokeStyle = k === 1 ? c2 : c1; x.lineWidth = 0.14; x.beginPath(); x.moveTo(-0.9, 0.3 - k * 0.32); x.bezierCurveTo(-0.4, -0.2 - k * 0.32, 0.2, 0.6 - k * 0.32, 0.9, 0.0 - k * 0.32); x.stroke(); }
      break;
    case 'bird':
      x.beginPath(); x.moveTo(-0.9, -0.1); x.quadraticCurveTo(-0.3, -0.7, 0, -0.05); x.quadraticCurveTo(0.3, -0.7, 0.9, -0.1); x.quadraticCurveTo(0.3, -0.3, 0, 0.35); x.quadraticCurveTo(-0.3, -0.3, -0.9, -0.1); x.fill();
      break;
    case 'arc':
      x.lineWidth = 0.16; x.beginPath(); x.arc(0, 0.5, 0.8, Math.PI * 1.1, Math.PI * 1.9); x.stroke();
      x.strokeStyle = c2; x.beginPath(); x.arc(0, 0.75, 0.8, Math.PI * 1.15, Math.PI * 1.85); x.stroke();
      break;
    case 'star':
      x.beginPath();
      for (let i = 0; i < 10; i++) { const r = i % 2 ? 0.32 : 0.8, a = i * Math.PI / 5 - Math.PI / 2; x.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
      x.closePath(); x.fill();
      break;
    case 'box':
      x.fillRect(-0.6, -0.5, 1.2, 1.0); x.fillStyle = c2; x.fillRect(-0.6, -0.08, 1.2, 0.16); x.fillRect(-0.08, -0.5, 0.16, 1.0);
      break;
    case 'palm':
      x.fillRect(-0.06, -0.2, 0.12, 0.95);
      for (let i = 0; i < 6; i++) { const ang = -Math.PI * 0.95 + i * Math.PI * 0.38; x.save(); x.translate(0, -0.25); x.rotate(ang); x.beginPath(); x.moveTo(0, 0); x.quadraticCurveTo(0.35, -0.22, 0.75, 0.05); x.quadraticCurveTo(0.35, -0.05, 0, 0.06); x.fill(); x.restore(); }
      x.fillStyle = c2; x.beginPath(); x.arc(0.1, -0.12, 0.08, 0, Math.PI * 2); x.arc(-0.1, -0.1, 0.08, 0, Math.PI * 2); x.fill();
      break;
    case 'hibiscus':
      for (let i = 0; i < 5; i++) { x.save(); x.rotate(i * Math.PI * 2 / 5); x.beginPath(); x.ellipse(0, -0.42, 0.28, 0.4, 0, 0, Math.PI * 2); x.fill(); x.restore(); }
      x.fillStyle = c2; x.beginPath(); x.arc(0, 0, 0.14, 0, Math.PI * 2); x.fill(); x.fillRect(-0.03, -0.55, 0.06, 0.5);
      break;
    case 'leaf':
      x.beginPath(); x.moveTo(0, 0.85); x.quadraticCurveTo(-0.8, 0, 0, -0.85); x.quadraticCurveTo(0.8, 0, 0, 0.85); x.fill();
      x.strokeStyle = c2; x.lineWidth = 0.06; x.beginPath(); x.moveTo(0, 0.8); x.lineTo(0, -0.7); x.stroke();
      break;
    case 'diamond':
      x.beginPath(); x.moveTo(0, -0.85); x.lineTo(0.55, 0); x.lineTo(0, 0.85); x.lineTo(-0.55, 0); x.closePath(); x.fill();
      x.fillStyle = c2; x.beginPath(); x.moveTo(0, -0.45); x.lineTo(0.28, 0); x.lineTo(0, 0.45); x.lineTo(-0.28, 0); x.closePath(); x.fill();
      break;
    case 'crown':
      x.beginPath(); x.moveTo(-0.7, 0.45); x.lineTo(-0.8, -0.4); x.lineTo(-0.35, 0.05); x.lineTo(0, -0.6); x.lineTo(0.35, 0.05); x.lineTo(0.8, -0.4); x.lineTo(0.7, 0.45); x.closePath(); x.fill();
      break;
    case 'mountain':
      x.beginPath(); x.moveTo(-0.9, 0.5); x.lineTo(-0.3, -0.45); x.lineTo(0.05, 0.05); x.lineTo(0.35, -0.25); x.lineTo(0.9, 0.5); x.closePath(); x.fill();
      x.fillStyle = c2; x.beginPath(); x.moveTo(-0.45, -0.22); x.lineTo(-0.3, -0.45); x.lineTo(-0.15, -0.22); x.closePath(); x.fill();
      break;
    case 'chevron':
      x.lineWidth = 0.22; x.lineJoin = 'miter';
      x.beginPath(); x.moveTo(-0.6, -0.5); x.lineTo(0.2, 0); x.lineTo(-0.6, 0.5); x.stroke();
      x.strokeStyle = c2; x.beginPath(); x.moveTo(-0.1, -0.5); x.lineTo(0.7, 0); x.lineTo(-0.1, 0.5); x.stroke();
      break;
    case 'feather':
      x.beginPath(); x.moveTo(-0.7, 0.7); x.quadraticCurveTo(-0.3, -0.6, 0.75, -0.75); x.quadraticCurveTo(0.4, 0.2, -0.7, 0.7); x.fill();
      x.strokeStyle = c2; x.lineWidth = 0.05; x.beginPath(); x.moveTo(-0.7, 0.7); x.quadraticCurveTo(0, -0.1, 0.7, -0.7); x.stroke();
      break;
    case 'circle':
      x.beginPath(); x.arc(0, 0, 0.7, 0, Math.PI * 2); x.fill();
      x.fillStyle = c2; x.beginPath(); x.arc(0.15, -0.1, 0.38, 0, Math.PI * 2); x.fill();
      break;
    case 'turtle':
      x.beginPath(); x.ellipse(0, 0, 0.45, 0.58, 0, 0, Math.PI * 2); x.fill();
      x.beginPath(); x.arc(0, -0.72, 0.17, 0, Math.PI * 2); x.fill();
      for (const [px, py, r] of [[-0.5, -0.35, -0.6], [0.5, -0.35, 0.6], [-0.42, 0.45, 0.6], [0.42, 0.45, -0.6]]) { x.save(); x.translate(px, py); x.rotate(r); x.beginPath(); x.ellipse(0, 0, 0.12, 0.26, 0, 0, Math.PI * 2); x.fill(); x.restore(); }
      x.strokeStyle = c2; x.lineWidth = 0.05; x.beginPath(); x.moveTo(0, -0.5); x.lineTo(0, 0.5); x.moveTo(-0.38, 0); x.lineTo(0.38, 0); x.stroke();
      break;
    case 'globe':
      x.lineWidth = 0.09; x.beginPath(); x.arc(0, 0, 0.75, 0, Math.PI * 2); x.stroke();
      x.beginPath(); x.ellipse(0, 0, 0.32, 0.75, 0, 0, Math.PI * 2); x.stroke();
      x.beginPath(); x.moveTo(-0.75, 0); x.lineTo(0.75, 0); x.stroke();
      x.strokeStyle = c2; x.beginPath(); x.moveTo(-0.65, -0.38); x.lineTo(0.65, -0.38); x.moveTo(-0.65, 0.38); x.lineTo(0.65, 0.38); x.stroke();
      break;
  }
  x.restore();
}

function paintSide(t, al, flip, reg) {
  const c = document.createElement('canvas'); c.width = W; c.height = HS;
  const x = c.getContext('2d');
  const L = t.L, R = t.D / 2;
  const PX = (s) => (flip ? W - (s / L) * W : (s / L) * W);
  const RX = (s0, s1) => { const a = PX(s0), b = PX(s1); return [Math.min(a, b), Math.abs(b - a)]; };
  const PY = (a) => (a / 180) * HS;
  const kx = W / L, ky = HS / (Math.PI * R);
  // base colors + style-specific fuselage art
  const off = (t.windows.a || 76) - 76; // shift bands for aircraft with lower main-deck windows (A380)
  const P = (a) => PY(Math.min(180, a + off));
  const nl0 = t.nose.len * t.D;
  const style = al.style || 'classic';
  x.fillStyle = al.top; x.fillRect(0, 0, W, HS);
  const bellyStart = style === 'private' ? 120 : 108;
  x.fillStyle = al.belly; x.fillRect(0, P(bellyStart), W, HS);
  if (style === 'classic') {
    // cheatline sweep: from nose under the windows to the tail
    x.fillStyle = al.cheat;
    x.beginPath();
    x.moveTo(PX(nl0 * 0.9), P(100));
    x.bezierCurveTo(PX(L * 0.4), P(98), PX(L * 0.62), P(104), PX(L * 0.8), P(70));
    x.lineTo(PX(L), PY(0)); x.lineTo(PX(L), P(130));
    x.bezierCurveTo(PX(L * 0.75), P(112), PX(L * 0.45), P(108), PX(nl0 * 0.9), P(106));
    x.closePath(); x.fill();
    x.fillStyle = al.cheat2;
    x.beginPath();
    x.moveTo(PX(nl0), P(108));
    x.bezierCurveTo(PX(L * 0.45), P(110), PX(L * 0.75), P(114), PX(L), P(132));
    x.lineTo(PX(L), P(138));
    x.bezierCurveTo(PX(L * 0.75), P(119), PX(L * 0.45), P(113), PX(nl0), P(111));
    x.closePath(); x.fill();
  } else if (style === 'stripe') {
    // straight double stripe just below the windows, nose to tail
    x.fillStyle = al.cheat; x.fillRect(0, P(90), W, PY(9));
    x.fillStyle = al.cheat2; x.fillRect(0, P(101), W, PY(4));
  } else if (style === 'swoosh') {
    // big belly-to-tail swoosh covering the rear fuselage
    x.fillStyle = al.cheat;
    x.beginPath();
    x.moveTo(PX(L * 0.18), P(150));
    x.bezierCurveTo(PX(L * 0.45), P(140), PX(L * 0.62), P(110), PX(L * 0.78), PY(30));
    x.lineTo(PX(L * 0.84), PY(0)); x.lineTo(PX(L), PY(0)); x.lineTo(PX(L), PY(180)); x.lineTo(PX(L * 0.18), PY(180));
    x.closePath(); x.fill();
    x.fillStyle = al.cheat2;
    x.beginPath();
    x.moveTo(PX(L * 0.2), P(156));
    x.bezierCurveTo(PX(L * 0.46), P(146), PX(L * 0.64), P(118), PX(L * 0.79), PY(42));
    x.lineTo(PX(L * 0.81), PY(44));
    x.bezierCurveTo(PX(L * 0.66), P(124), PX(L * 0.48), P(152), PX(L * 0.22), P(162));
    x.closePath(); x.fill();
  } else if (style === 'tropic') {
    // sunset band that widens towards the tail, with a lighter accent
    const g = x.createLinearGradient(PX(nl0), 0, PX(L), 0);
    g.addColorStop(0, al.cheat); g.addColorStop(1, al.cheat2);
    x.fillStyle = g;
    x.beginPath();
    x.moveTo(PX(nl0 * 0.6), P(112));
    x.bezierCurveTo(PX(L * 0.35), P(108), PX(L * 0.6), P(100), PX(L * 0.82), PY(20));
    x.lineTo(PX(L), PY(0)); x.lineTo(PX(L), PY(180)); x.lineTo(PX(nl0 * 0.6), PY(180));
    x.closePath(); x.fill();
    x.globalAlpha = 0.35; x.fillStyle = '#ffffff';
    for (let i = 0; i < 3; i++) {
      x.beginPath();
      x.moveTo(PX(L * (0.42 + i * 0.07)), PY(180));
      x.bezierCurveTo(PX(L * (0.55 + i * 0.07)), P(140), PX(L * (0.66 + i * 0.06)), P(110), PX(L * (0.8 + i * 0.05)), PY(40));
      x.lineTo(PX(L * (0.81 + i * 0.05)), PY(44));
      x.bezierCurveTo(PX(L * (0.67 + i * 0.06)), P(115), PX(L * (0.56 + i * 0.07)), P(146), PX(L * (0.445 + i * 0.07)), PY(180));
      x.closePath(); x.fill();
    }
    x.globalAlpha = 1;
  } else if (style === 'private') {
    // twin pinstripes through the window line rising to the tail
    for (const [c, a0, w] of [[al.cheat, 98, 7], [al.cheat2, 108, 3]]) {
      x.fillStyle = c;
      x.beginPath();
      x.moveTo(PX(nl0 * 0.5), P(a0 + 8));
      x.bezierCurveTo(PX(L * 0.35), P(a0), PX(L * 0.6), P(a0), PX(L * 0.95), P(a0 - 40));
      x.lineTo(PX(L * 0.95), P(a0 - 40 + w));
      x.bezierCurveTo(PX(L * 0.6), P(a0 + w), PX(L * 0.35), P(a0 + w), PX(nl0 * 0.5), P(a0 + 8 + w));
      x.closePath(); x.fill();
    }
  } else if (style === 'nose') {
    // colored nose sweep plus thin belly line
    x.fillStyle = al.cheat;
    x.beginPath(); x.moveTo(PX(0), 0); x.lineTo(PX(nl0 * 1.6), 0); x.quadraticCurveTo(PX(nl0 * 1.1), P(90), PX(nl0 * 2.4), PY(180)); x.lineTo(PX(0), PY(180)); x.closePath(); x.fill();
    x.fillStyle = al.cheat2; x.fillRect(0, P(112), W, PY(5));
  }
  // Limited-edition artwork is baked into the fuselage texture on both sides.
  if (al.specialArt) {
    x.save(); x.globalAlpha = 0.88;
    const accent = al.specialAccent || al.cheat2 || al.cheat;
    const line = (color, width, points) => {
      x.beginPath(); x.moveTo(PX(points[0][0]), P(points[0][1]));
      x.bezierCurveTo(PX(points[1][0]), P(points[1][1]), PX(points[2][0]), P(points[2][1]), PX(points[3][0]), P(points[3][1]));
      x.strokeStyle = color; x.lineWidth = width; x.lineCap = 'round'; x.stroke();
    };
    if (al.specialArt === 'golden') {
      line(accent, PY(2.4), [[L*.2,139],[L*.43,132],[L*.69,102],[L*.98,75]]);
      line('#fff1c7', PY(1), [[L*.2,145],[L*.44,137],[L*.73,108],[L*.98,81]]);
      line(al.cheat, PY(1.4), [[L*.28,151],[L*.52,142],[L*.75,119],[L*.98,98]]);
    } else if (al.specialArt === 'aurora') {
      line(accent, PY(8), [[L*.18,48],[L*.42,18],[L*.66,96],[L*.98,54]]);
      line('#9a79d8', PY(5), [[L*.2,63],[L*.47,40],[L*.7,116],[L*.98,76]]);
      line('#d8fff5', PY(2), [[L*.23,72],[L*.48,58],[L*.73,126],[L*.98,91]]);
    } else if (al.specialArt === 'island') {
      line(accent, PY(4.5), [[L*.12,139],[L*.38,124],[L*.58,160],[L*.98,127]]);
      line('#ffffff', PY(2.2), [[L*.12,148],[L*.39,134],[L*.62,169],[L*.98,137]]);
      line(al.cheat, PY(3), [[L*.26,158],[L*.49,145],[L*.73,178],[L*.98,151]]);
    } else if (al.specialArt === 'solar') {
      const sx=PX(L*.77), sy=P(66), radius=PY(12);
      x.fillStyle=accent; x.beginPath(); x.arc(sx,sy,radius,0,Math.PI*2); x.fill();
      x.strokeStyle='#f77f00'; x.lineWidth=PY(2.1);
      for(let i=0;i<12;i++){const a=i*Math.PI/6;x.beginPath();x.moveTo(sx+Math.cos(a)*radius*1.22,sy+Math.sin(a)*radius*1.22);x.lineTo(sx+Math.cos(a)*radius*1.75,sy+Math.sin(a)*radius*1.75);x.stroke();}
      line('#ffffff', PY(2), [[L*.18,143],[L*.42,137],[L*.63,116],[L*.98,104]]);
    } else if (al.specialArt === 'heritage') {
      line(accent, PY(2.4), [[L*.16,112],[L*.42,108],[L*.72,107],[L*.98,91]]);
      line('#fff5dd', PY(1.2), [[L*.16,119],[L*.42,115],[L*.72,114],[L*.98,98]]);
      line(al.cheat, PY(1.3), [[L*.16,126],[L*.42,122],[L*.72,121],[L*.98,105]]);
    } else if (al.specialArt === 'cargo') {
      x.fillStyle=accent;
      for(let i=0;i<3;i++){const sx=PX(L*(.57+i*.12)),sy=P(63+i*11);x.beginPath();x.moveTo(sx,sy-PY(9));x.lineTo(sx+(flip?-PY(7):PY(7)),sy);x.lineTo(sx,sy+PY(9));x.lineTo(sx+(flip?PY(4):-PY(4)),sy);x.closePath();x.fill();}
      line('#ffffff', PY(1.5), [[L*.16,138],[L*.4,136],[L*.64,118],[L*.98,100]]);
    }
    x.restore();
  }
  // style 'euro' paints nothing extra: clean fuselage, colored tail and titles
  // tail-cone color sweep matching fin
  x.fillStyle = al.tail;
  x.beginPath(); x.moveTo(PX(L * 0.8), PY(0)); x.quadraticCurveTo(PX(L * 0.86), PY(40), PX(L * 0.97), PY(60)); x.lineTo(PX(L), PY(60)); x.lineTo(PX(L), 0); x.closePath(); x.fill();
  // panel lines
  x.strokeStyle = 'rgba(0,0,0,0.12)'; x.lineWidth = 1;
  for (let s = 2; s < L; s += 0.53 * 4) { x.beginPath(); x.moveTo(PX(s), 0); x.lineTo(PX(s), HS); x.stroke(); }
  for (const a of [35, 60, 120, 150]) { x.beginPath(); x.moveTo(0, PY(a)); x.lineTo(W, PY(a)); x.stroke(); }
  // rivet speckle
  x.fillStyle = 'rgba(0,0,0,0.05)';
  for (let i = 0; i < 4000; i++) x.fillRect(Math.random() * W, Math.random() * HS, 1, 1);

  const doors = t.doors.filter((d) => d.kind !== 'nose');
  const inDoor = (s) => doors.some((d) => (d.kind === 'pax' || d.kind === 'maindeck') && Math.abs(s - d.s) < d.w / 2 + 0.25);
  // windows
  const wn = t.windows;
  const big = wn.big;
  const ww = wn.oval ? 0.42 : big ? 0.27 : 0.23, wh = wn.oval ? 0.34 : big ? 0.47 : 0.34;
  const winA = wn.a || 76;
  const drawWin = (s, a) => {
    const w = ww * kx, h = (wh * ky);
    const X = PX(s) - w / 2, Y = PY(a) - h / 2;
    const g = x.createLinearGradient(0, Y, 0, Y + h);
    g.addColorStop(0, '#2b3946'); g.addColorStop(0.5, '#0e141b'); g.addColorStop(1, '#1c2630');
    x.fillStyle = 'rgba(0,0,0,0.25)'; roundRect(x, X - 2, Y - 2, w + 4, h + 4, Math.min(w, h) * 0.45); x.fill();
    x.fillStyle = g; roundRect(x, X, Y, w, h, Math.min(w, h) * (wn.oval ? 0.5 : 0.42)); x.fill();
  };
  if (!t.cargo) {
    for (let s = wn.s0; s <= wn.s1; s += wn.pitch) {
      if (wn.skip.some(([a, b]) => s > a && s < b)) continue;
      if (inDoor(s)) continue;
      drawWin(s, winA);
    }
  } else {
    for (let s = wn.s0; s <= wn.s1; s += wn.pitch) drawWin(s, t.windows.upper ? 34 : winA);
  }
  if (t.windows.upper && !t.cargo) for (let s = 9; s < 30; s += 0.533) drawWin(s, 34);
  if (wn.upperDeck && !t.cargo) {
    const u = wn.upperDeck;
    for (let s = u.s0; s <= u.s1; s += wn.pitch) { if ((u.skip || []).some(([a, b]) => s > a && s < b)) continue; drawWin(s, u.a); }
  }
  // doors outlines
  for (const d of doors) {
    if (d.side === 'C') continue;
    const dA = (d.h / 2) / R * 180 / Math.PI;
    const [X, w] = RX(d.s - d.w / 2, d.s + d.w / 2); const Y = PY(d.a - dA), h = PY(d.a + dA) - Y;
    x.strokeStyle = 'rgba(30,30,30,0.65)'; x.lineWidth = 3;
    roundRect(x, X, Y, w, h, Math.min(w, h) * 0.12); x.stroke();
    if (d.kind === 'pax') {
      // door window and handle
      const dw = ww * kx * 0.9, dh = wh * ky * 0.85;
      x.fillStyle = '#121820'; roundRect(x, PX(d.s) - dw / 2, PY(d.a < 70 ? d.a - 6 : winA) - dh / 2, dw, dh, dw * 0.4); x.fill();
      x.fillStyle = 'rgba(40,40,40,0.6)'; x.fillRect(PX(d.s) - w * 0.2, PY(d.a + dA * 0.15), w * 0.4, 5);
    }
  }
  // cockpit windows
  const nl = t.nose.len * t.D;
  const ck = COCKPIT[t.nose.style] || COCKPIT.airbus;
  const poly = (pts, sOff = 0) => { x.beginPath(); pts.forEach(([tt, a], i) => { const X = PX(tt * nl + sOff), Y = PY(a); i ? x.lineTo(X, Y) : x.moveTo(X, Y); }); x.closePath(); };
  if (t.nose.style === 'boeing747') {
    // upper deck cockpit sits on the hump
    const s0 = 6.0;
    const wins = [[[0, 8], [1.2, 4], [1.4, 30], [0.2, 36]], [[1.5, 6], [2.6, 10], [2.5, 34], [1.55, 32]]];
    for (const wp of wins) { x.beginPath(); wp.forEach(([ds, a], i) => { const X = PX(s0 + ds), Y = PY(a); i ? x.lineTo(X, Y) : x.moveTo(X, Y); }); x.closePath(); x.fillStyle = '#0d1218'; x.fill(); x.strokeStyle = '#2a2f35'; x.lineWidth = 4; x.stroke(); }
  } else {
    if (ck.mask) { x.fillStyle = '#0b0d10'; poly(ck.mask); x.fill(); }
    for (const wp of ck.wins) {
      poly(wp);
      const g = x.createLinearGradient(PX(0.55 * nl), 0, PX(0.95 * nl), PY(60));
      g.addColorStop(0, '#24323e'); g.addColorStop(0.5, '#0b0f14'); g.addColorStop(1, '#3a4a58');
      x.fillStyle = g; x.fill(); x.strokeStyle = 'rgba(25,25,25,0.9)'; x.lineWidth = 5; x.stroke();
    }
  }
  // titles
  x.save();
  const titleH = Math.min(1.25, R * 0.42);
  const fs = titleH * ky;
  x.translate(PX(L * 0.2), PY(52));
  x.scale(kx / ky, 1);
  x.fillStyle = al.titleColor || al.cheat;
  x.font = `${al.font === 'serif' ? '700' : '800'} ${fs}px ${al.font === 'serif' ? '"Cormorant Garamond", Georgia, serif' : '"Barlow", "Helvetica Neue", Arial, sans-serif'}`;
  x.textBaseline = 'middle'; x.textAlign = flip ? 'right' : 'left';
  if (al.title !== false) x.fillText((al.title || al.name).toUpperCase(), 0, 0);
  x.restore();
  if (al.specialText) {
    x.save(); x.translate(PX(L * 0.6), P(136)); x.scale(kx / ky, 1);
    x.fillStyle = al.specialAccent || al.cheat2 || al.cheat;
    x.font = `800 ${Math.min(0.23, R * 0.15) * ky}px "Barlow", Arial, sans-serif`;
    x.textAlign = flip ? 'right' : 'left'; x.textBaseline = 'middle';
    x.fillText(al.specialText.toUpperCase(), 0, 0); x.restore();
  }
  // logo near the door / type marker on nose
  if (al.private) { x.save(); x.translate(PX(L * 0.7), P(64)); x.scale(kx / ky, 1); x.fillStyle = al.cheat; x.textAlign = flip ? 'right' : 'left'; x.textBaseline = 'middle'; x.font = `700 ${Math.min(0.6, R * 0.3) * ky}px "Barlow", Arial, sans-serif`; x.fillText(reg, 0, 0); x.restore(); }
  x.save(); x.translate(PX(L * 0.86), PY(80)); x.scale(kx / ky, 1); x.fillStyle = '#333'; x.textAlign = flip ? 'right' : 'left'; x.font = `600 ${0.28 * ky}px "Barlow", Arial, sans-serif`; x.fillText(reg, 0, 0); x.restore();
  x.save(); x.translate(PX(nl * 1.15), PY(96)); x.scale(kx / ky, 1); x.fillStyle = al.cheat; x.textAlign = flip ? 'right' : 'left'; x.font = `700 ${0.3 * ky}px "Barlow", Arial, sans-serif`; x.fillText(t.name.replace(/^(Airbus|Boeing|Embraer|Bombardier|De Havilland) /, ''), 0, 0); x.restore();
  // nose radome slightly different tone / static ports
  { const [a, b] = RX(0, nl * 0.45); x.fillStyle = 'rgba(0,0,0,0.06)'; x.fillRect(a, 0, b, HS); }
  return c;
}

export function fuselageTexture(t, al) {
  const key = 'f|' + t.id + '|' + al.id;
  if (cache.has(key)) return cache.get(key);
  const reg = al.private ? 'N' + String(100 + ((t.L * 37 | 0) + al.id.charCodeAt(1) * 7) % 900) + al.id.slice(0, 2)
    : (al.reg || 'A-') + al.id.slice(0, 1) + t.icao.slice(-2) + String((t.L * 7 | 0) % 100).padStart(2, '0');
  const left = paintSide(t, al, false, reg);
  const right = paintSide(t, al, true, reg);
  const c = document.createElement('canvas'); c.width = W; c.height = HS * 2;
  const x = c.getContext('2d');
  x.drawImage(left, 0, 0);
  x.save(); x.translate(W, HS * 2); x.rotate(Math.PI); x.drawImage(right, 0, 0); x.restore();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.wrapS = THREE.ClampToEdgeWrapping; tex.wrapT = THREE.RepeatWrapping;
  cache.set(key, tex);
  return tex;
}

export function tailTexture(t, al) {
  const key = 't|' + al.id;
  if (cache.has(key)) return cache.get(key);
  const w = 1024, h = 512;
  const half = document.createElement('canvas'); half.width = w / 2; half.height = h;
  const x = half.getContext('2d');
  const g = x.createLinearGradient(0, h, w / 2, 0);
  g.addColorStop(0, al.tail); g.addColorStop(1, shade(al.tail, -0.15));
  x.fillStyle = g; x.fillRect(0, 0, w / 2, h);
  x.fillStyle = al.tail2;
  const ts = al.tailStyle || 'solid';
  if (ts === 'split') { x.beginPath(); x.moveTo(0, h * 0.55); x.lineTo(w / 2, h * 0.05); x.lineTo(w / 2, h); x.lineTo(0, h); x.closePath(); x.fill(); }
  else if (ts === 'bands') { for (let i = 0; i < 3; i++) { x.fillStyle = i % 2 ? al.tail2 : (al.tail3 || '#ffffff'); x.beginPath(); x.moveTo(0, h * (0.62 + i * 0.1)); x.lineTo(w / 2, h * (0.38 + i * 0.1)); x.lineTo(w / 2, h * (0.44 + i * 0.1)); x.lineTo(0, h * (0.68 + i * 0.1)); x.closePath(); x.fill(); } }
  else if (ts === 'sunset') { const sg = x.createLinearGradient(0, 0, 0, h); sg.addColorStop(0, al.tail); sg.addColorStop(0.55, al.tail2); sg.addColorStop(1, al.tail3 || al.tail2); x.fillStyle = sg; x.fillRect(0, 0, w / 2, h); }
  else if (ts === 'white') { x.fillStyle = '#f4f6f8'; x.fillRect(0, 0, w / 2, h); x.fillStyle = al.tail2; x.beginPath(); x.moveTo(0, h * 0.85); x.quadraticCurveTo(w * 0.2, h * 0.7, w / 2, h * 0.92); x.lineTo(w / 2, h); x.lineTo(0, h); x.closePath(); x.fill(); }
  else { x.beginPath(); x.moveTo(0, h * 0.85); x.quadraticCurveTo(w * 0.2, h * 0.7, w / 2, h * 0.92); x.lineTo(w / 2, h); x.lineTo(0, h); x.closePath(); x.fill(); }
  drawLogo(x, al.logo, w * 0.22, h * 0.42, h * 0.22, al.logoColor || (al.tail2 === al.tail || ts === 'split' || ts === 'sunset' ? '#ffffff' : al.tail2), al.logoColor2 || '#ffffff');
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const cx = c.getContext('2d');
  cx.drawImage(half, 0, 0);
  cx.save(); cx.translate(w, 0); cx.scale(-1, 1); cx.drawImage(half, 0, 0); cx.restore();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  cache.set(key, tex);
  return tex;
}

export function wingTexture(maker) {
  const key = 'w|' + maker;
  if (cache.has(key)) return cache.get(key);
  const s = 1024;
  const c = document.createElement('canvas'); c.width = s; c.height = s;
  const x = c.getContext('2d');
  const base = maker === 'Boeing' ? '#b9bec4' : '#c9cdd1';
  x.fillStyle = base; x.fillRect(0, 0, s, s);
  // upper (u 0..0.5) & lower (0.5..1) surfaces; v = span (row 0 = tip)
  x.strokeStyle = 'rgba(0,0,0,0.18)'; x.lineWidth = 1.5;
  for (let i = 1; i < 16; i++) { x.beginPath(); x.moveTo(0, i * s / 16); x.lineTo(s, i * s / 16); x.stroke(); }
  for (const f of [0.15, 0.3, 0.6, 0.72]) { for (const o of [0, 0.5]) { x.beginPath(); x.moveTo((o + f * 0.5) * s, 0); x.lineTo((o + f * 0.5) * s, s); x.stroke(); } }
  // walkway & no-step on upper surface near root
  x.strokeStyle = 'rgba(20,20,20,0.6)'; x.lineWidth = 3;
  x.beginPath(); x.moveTo(0.1 * s, s); x.lineTo(0.1 * s, s * 0.7); x.lineTo(0.3 * s, s * 0.7); x.lineTo(0.3 * s, s); x.stroke();
  // leading edge erosion (slightly lighter metal)
  const g = x.createLinearGradient(0, 0, 0.05 * s, 0); g.addColorStop(0, 'rgba(230,232,235,0.9)'); g.addColorStop(1, 'rgba(230,232,235,0)');
  x.fillStyle = g; x.fillRect(0, 0, 0.05 * s, s);
  const g2 = x.createLinearGradient(0.5 * s, 0, 0.55 * s, 0); g2.addColorStop(0, 'rgba(230,232,235,0.9)'); g2.addColorStop(1, 'rgba(230,232,235,0)');
  x.fillStyle = g2; x.fillRect(0.5 * s, 0, 0.05 * s, s);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  cache.set(key, tex);
  return tex;
}

export function spinnerTexture() {
  const key = 'spinner';
  if (cache.has(key)) return cache.get(key);
  const s = 256;
  const c = document.createElement('canvas'); c.width = s; c.height = s;
  const x = c.getContext('2d');
  x.fillStyle = '#c8ccd0'; x.fillRect(0, 0, s, s);
  // lathe uv: u = around, v = along profile -> spiral = diagonal stripe
  x.strokeStyle = '#ffffff'; x.lineWidth = 18;
  x.beginPath(); x.moveTo(0, s); x.bezierCurveTo(s * 0.3, s * 0.6, s * 0.4, s * 0.2, s * 0.5, 0); x.stroke();
  x.strokeStyle = '#1a1a1a'; x.lineWidth = 14;
  x.beginPath(); x.moveTo(s * 0.5, s); x.bezierCurveTo(s * 0.8, s * 0.6, s * 0.9, s * 0.2, s, 0); x.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, tex);
  return tex;
}

export function shade(hex, k) {
  const c = new THREE.Color(hex);
  if (k < 0) c.multiplyScalar(1 + k); else c.lerp(new THREE.Color(1, 1, 1), k);
  return '#' + c.getHexString();
}

// Cockpit window polygons in absolute (s from nose tip [m], alpha deg from top) for interior shells
export function cockpitWindowPolys(t) {
  const nl = t.nose.len * t.D;
  if (t.nose.style === 'boeing747') {
    const s0 = 6.0;
    return [[[0, 8], [1.2, 4], [1.4, 30], [0.2, 36]], [[1.5, 6], [2.6, 10], [2.5, 34], [1.55, 32]]].map((p) => p.map(([ds, a]) => [s0 + ds, a]));
  }
  const ck = COCKPIT[t.nose.style] || COCKPIT.airbus;
  return ck.wins.map((p) => p.map(([tt, a]) => [tt * nl, a]));
}
