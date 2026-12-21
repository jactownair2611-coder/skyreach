import * as THREE from 'three';
import { DEG, lerp } from '../../core/math.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

function currentWingletStations(t, tip, side) {
  const out = [];
  const type = t.wingtip;
  const c0 = tip.chord;
  if (type === 'none' || !type) return out;

  if (type === 'raked' || type === 'raked787') {
    const rake = Number.isFinite(t.referenceGeometry?.rakedSpan) && t.referenceGeometry.rakedSpan > 0.1
      ? t.referenceGeometry.rakedSpan
      : (Number.isFinite(t.rakedSpan) ? t.rakedSpan : (t.cat === 'regional' ? 1.6 : 3.4));
    const n = 10, is787 = type === 'raked787';
    for (let i = 1; i <= n; i++) {
      const u = i / n, u2 = u * u, dz = rake * u;
      const sweepDeg = t.sweep + (is787 ? 10 + 28 * u2 : 8 + 22 * u2);
      const le = tip.le.clone();
      le.x -= dz * Math.tan(sweepDeg * DEG);
      le.z += dz * side;
      le.y += dz * Math.tan(tip.roll * side) + (is787 ? 0.55 * u2 + 0.15 * u * u2 : 0.04 * u);
      const chord = lerp(c0, c0 * (is787 ? 0.18 : 0.22), Math.pow(u, is787 ? 0.72 : 0.8));
      le.x -= (c0 - chord) * (is787 ? 0.18 : 0.28) * u;
      out.push({
        le, chord, tc: tip.tc * (1 - 0.35 * u),
        roll: tip.roll * (1 - 0.15 * u),
        twist: tip.twist * (1 - u) - (is787 ? 1.2 * u * DEG : 0.4 * u * DEG),
        v: 1 + u * 0.15,
      });
    }
    return out;
  }

  const packs = {
    sharklet: { r: t.wingtipBlendR ?? 0.62, cant: t.wingtipCant ?? 7.5, h: t.wingtipH ?? 2.43, sw: t.wingtipSweep ?? 36, ct: t.wingtipChordTip ?? 0.38, nArc: 10, nS: 7, sweepAccel: 1.15, chordPow: 0.85, tc0: 0.11, tc1: 0.07 },
    blended: { r: t.wingtipBlendR ?? 1.05, cant: t.wingtipCant ?? 17, h: t.wingtipH ?? 2.44, sw: t.wingtipSweep ?? 40, ct: t.wingtipChordTip ?? 0.28, nArc: 12, nS: 6, sweepAccel: 1.25, chordPow: 0.9, tc0: 0.105, tc1: 0.065 },
    splitScimitar: { r: t.wingtipBlendR ?? 0.72, cant: t.wingtipCant ?? 12, h: t.wingtipH ?? 2.55, sw: t.wingtipSweep ?? 46, ct: t.wingtipChordTip ?? 0.22, nArc: 11, nS: 7, sweepAccel: 1.4, chordPow: 0.78, tc0: 0.10, tc1: 0.055 },
    scimitar: { r: t.wingtipBlendR ?? 0.20, cant: t.wingtipCant ?? 13, h: t.wingtipH ?? 2.45, sw: t.wingtipSweep ?? 52, ct: t.wingtipChordTip ?? 0.16, nArc: 8, nS: 8, sweepAccel: 1.55, chordPow: 0.7, tc0: 0.095, tc1: 0.05 },
    a350: { r: t.wingtipBlendR ?? 2.55, cant: t.wingtipCant ?? 20, h: t.wingtipH ?? 4.4, sw: t.wingtipSweep ?? 44, ct: t.wingtipChordTip ?? 0.26, nArc: 14, nS: 5, sweepAccel: 1.2, chordPow: 0.82, tc0: 0.10, tc1: 0.06 },
    a330: { r: t.wingtipBlendR ?? 0.42, cant: t.wingtipCant ?? 9, h: t.wingtipH ?? 1.2, sw: t.wingtipSweep ?? 38, ct: t.wingtipChordTip ?? 0.42, nArc: 8, nS: 5, sweepAccel: 1.1, chordPow: 0.88, tc0: 0.11, tc1: 0.075 },
    canted: { r: t.wingtipBlendR ?? 0.55, cant: t.wingtipCant ?? 26, h: t.wingtipH ?? 1.5, sw: t.wingtipSweep ?? 38, ct: t.wingtipChordTip ?? 0.36, nArc: 9, nS: 5, sweepAccel: 1.15, chordPow: 0.86, tc0: 0.10, tc1: 0.07 },
    crj: { r: t.wingtipBlendR ?? 0.50, cant: t.wingtipCant ?? 14, h: t.wingtipH ?? 1.35, sw: t.wingtipSweep ?? 39, ct: t.wingtipChordTip ?? 0.40, nArc: 9, nS: 5, sweepAccel: 1.12, chordPow: 0.87, tc0: 0.105, tc1: 0.072 },
    a320fence: { r: t.wingtipBlendR ?? 0.12, cant: t.wingtipCant ?? 10, h: t.referenceGeometry?.upperH ?? t.wingtipUpperH ?? t.wingtipH ?? 0.75, sw: t.wingtipSweep ?? 32, ct: t.wingtipChordTip ?? 0.40, nArc: 6, nS: 4, sweepAccel: 1.05, chordPow: 0.9, tc0: 0.10, tc1: 0.08 },
    a380fence: { r: t.wingtipBlendR ?? 0.22, cant: t.wingtipCant ?? 8, h: t.wingtipH ?? 1.8, sw: t.wingtipSweep ?? 30, ct: t.wingtipChordTip ?? 0.45, nArc: 7, nS: 5, sweepAccel: 1.05, chordPow: 0.88, tc0: 0.11, tc1: 0.08 },
  };
  const P = packs[type] || {
    r: 0.55, cant: 15, h: t.wingtipH || 1.5, sw: 40, ct: 0.35,
    nArc: 9, nS: 5, sweepAccel: 1.15, chordPow: 0.85, tc0: 0.10, tc1: 0.07,
  };

  const cantRad = Math.max(2, Math.min(40, P.cant)) * DEG;
  const psiMax = Math.PI / 2 - cantRad;
  const maxR = Math.max(0.08, P.h / Math.max(0.15, 1 - Math.cos(psiMax)));
  const r = Math.min(P.r, maxR * 0.98);
  const base = tip.le.clone();
  let lastLE = base.clone(), lastPsi = 0, lastChord = c0;

  for (let i = 1; i <= P.nArc; i++) {
    const tArc = i / P.nArc;
    const psi = psiMax * (tArc * tArc * (3 - 2 * tArc));
    const lat = r * Math.sin(psi), up = r * (1 - Math.cos(psi));
    const le = base.clone();
    le.z += lat * side;
    le.y += up;
    const sweepHere = P.sw * DEG * Math.pow(tArc, 0.85) * 0.55;
    const chord = lerp(c0, c0 * lerp(0.92, 0.78, tArc), tArc);
    le.x -= (c0 - chord) * 0.65 + r * psi * Math.tan(P.sw * DEG) * 0.35;
    le.x -= sweepHere * r * 0.15;
    out.push({
      le, chord, tc: lerp(P.tc0, lerp(P.tc0, P.tc1, 0.35), tArc),
      roll: side * (tip.roll * side + psi), twist: -0.5 * tArc * DEG, v: 1,
    });
    lastLE = le; lastPsi = psi; lastChord = chord;
  }

  const hUsed = r * (1 - Math.cos(psiMax));
  const hStraight = Math.max(0.05, P.h - hUsed);
  const runLen = hStraight / Math.max(0.2, Math.sin(psiMax));
  const cA = lastChord, cB = c0 * P.ct;
  for (let i = 1; i <= P.nS; i++) {
    const u = i / P.nS;
    const sweepBoost = 1 + (P.sweepAccel - 1) * u * u;
    const dist = runLen * u;
    const le = lastLE.clone();
    le.z += dist * Math.cos(psiMax) * side;
    le.y += dist * Math.sin(psiMax);
    le.x -= dist * Math.tan(P.sw * DEG) * sweepBoost;
    const chord = lerp(cA, cB, Math.pow(u, P.chordPow));
    le.x -= (cA - chord) * 0.35;
    out.push({
      le, chord, tc: lerp(P.tc0 * 0.95, P.tc1, u),
      roll: side * lastPsi, twist: -1.2 * u * DEG, v: 1,
    });
  }
  return out;
}

/** Lower/ventral blades are built in ventral.js. */


// Original wingtip loft from the last known-good aircraft models.
function legacyWingletStations(t, tip, side) {
  const out = [];
  const type = t.wingtip;
  const c0 = tip.chord;
  if (type === 'raked' || type === 'raked787') {
    const rake = t.cat === 'regional' ? 1.6 : 3.4;
    const n = 6;
    for (let i = 1; i <= n; i++) {
      const u = i / n;
      const dz = rake * u;
      const le = tip.le.clone();
      le.x -= dz * Math.tan((t.sweep + 8 + 22 * u * u) * DEG);
      le.z += dz * side;
      le.y += dz * Math.tan(tip.roll * side) + (type === 'raked787' ? 0.6 * u * u : 0.05 * u);
      const chord = lerp(c0, c0 * 0.22, Math.pow(u, 0.8));
      le.x -= (c0 - chord) * 0.25 * u;
      out.push({ le, chord, tc: tip.tc * (1 - 0.2 * u), roll: tip.roll, twist: tip.twist, v: 1 });
    }
    return out;
  }
  if (type === 'none' || !type) return out;
  const P = {
    sharklet: { r: 0.55, cant: 8, h: t.wingtipH, sw: 38, ct: 0.42 },
    blended: { r: 1.0, cant: 18, h: t.wingtipH, sw: 42, ct: 0.3 },
    scimitar: { r: 0.22, cant: 14, h: t.wingtipH, sw: 50, ct: 0.2 },
    a350: { r: 2.4, cant: 22, h: t.wingtipH, sw: 45, ct: 0.3 },
    a330: { r: 0.45, cant: 10, h: t.wingtipH, sw: 40, ct: 0.4 },
    canted: { r: 0.6, cant: 28, h: t.wingtipH, sw: 40, ct: 0.4 },
    crj: { r: 0.55, cant: 15, h: t.wingtipH, sw: 40, ct: 0.42 },
  }[type] || { r: 0.5, cant: 15, h: t.wingtipH || 1.5, sw: 40, ct: 0.4 };
  const psiMax = (90 - P.cant) * DEG;
  const nArc = 8;
  const base = tip.le.clone();
  const r = P.r;
  let lastLE = null, lastPsi = 0;
  for (let i = 1; i <= nArc; i++) {
    const psi = psiMax * (i / nArc);
    const lat = r * Math.sin(psi), up = r * (1 - Math.cos(psi));
    const le = base.clone();
    le.z += lat * side; le.y += up;
    const chord = lerp(c0, c0 * 0.85, i / nArc);
    le.x -= (c0 - chord) * 0.7 + (r * psi) * Math.tan(P.sw * DEG) * 0.5;
    out.push({ le, chord, tc: 0.1, roll: side * (tip.roll * side + psi), twist: 0, v: 1 });
    lastLE = le; lastPsi = psi;
  }
  const hStraight = Math.max(0.1, P.h - r * (1 - Math.cos(psiMax)));
  const nS = 4;
  const cA = c0 * 0.85, cB = c0 * P.ct;
  for (let i = 1; i <= nS; i++) {
    const u = i / nS, dist = hStraight / Math.sin(psiMax) * u;
    const le = lastLE.clone();
    le.z += dist * Math.cos(psiMax) * side; le.y += dist * Math.sin(psiMax);
    le.x -= dist * Math.tan(P.sw * DEG);
    const chord = lerp(cA, cB, u);
    le.x -= (cA - chord) * 0.3;
    out.push({ le, chord, tc: 0.09, roll: side * lastPsi, twist: 0, v: 1 });
  }
  return out;
}
function keepApprovedCurrentWingtip(t) {
  const id = t.id || t.typeId || '';
  return id === 'B38M' || /^A33|^A34|^A35/.test(id) || id === 'A318' || id === 'A320';
}
export function wingletStations(t, tip, side) {
  return keepApprovedCurrentWingtip(t)
    ? currentWingletStations(t, tip, side)
    : legacyWingletStations(t, tip, side);
}
