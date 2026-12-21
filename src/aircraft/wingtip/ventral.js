import { DEG, lerp } from '../../core/math.js';
import { hasDualWingtip } from './planform.js';

function currentVentralStations(t, tip, side) {
  const out = [];
  const type = t.wingtip;
  if (!hasDualWingtip(type) && type !== 'a380fence') return out;

  if (type === 'a320fence' || type === 'a380fence') {
    const L = t.referenceGeometry?.lowerH ?? t.wingtipLowerH
      ?? (type === 'a380fence' ? 0.85 : 0.55);
    const down = (type === 'a380fence' ? 72 : 78) * DEG;
    const c0 = tip.chord * (type === 'a380fence' ? 0.50 : 0.46);
    const n = 7;
    for (let i = 1; i <= n; i++) {
      const u = i / n;
      const le = tip.le.clone();
      le.x -= tip.chord * 0.07 + u * L * Math.tan(30 * DEG) * 0.4;
      le.y -= u * L * Math.sin(down);
      le.z += u * L * Math.cos(down) * side * 0.35;
      const chord = lerp(c0, c0 * 0.32, Math.pow(u, 0.9));
      out.push({
        le, chord, tc: 0.08,
        roll: side * -down,
        twist: 0, v: 1,
      });
    }
    return out;
  }

  if (type === 'splitScimitar') {
    const L = t.wingtipLowerLen ?? 1.05;
    const down = 42 * DEG;
    const c0 = tip.chord * 0.55;
    const n = 8;
    for (let i = 1; i <= n; i++) {
      const u = i / n;
      const u2 = u * u;
      const le = tip.le.clone();
      le.x -= tip.chord * 0.10 + u * L * Math.tan(36 * DEG) * (0.55 + 0.45 * u);
      le.y -= u * L * Math.sin(down) * (0.85 + 0.15 * u);
      le.z += u * L * Math.cos(down) * side * (0.9 + 0.25 * u2);
      const chord = lerp(c0, c0 * 0.22, Math.pow(u, 0.82));
      le.x -= (c0 - chord) * 0.25 * u;
      out.push({
        le, chord, tc: lerp(0.095, 0.055, u),
        roll: side * (-down * (0.75 + 0.25 * u)),
        twist: 0.5 * u * DEG, v: 1,
      });
    }
    return out;
  }

  {
    const L = t.wingtipLowerLen ?? 1.37;
    const down = 58 * DEG;
    const c0 = tip.chord * 0.60;
    const n = 8;
    for (let i = 1; i <= n; i++) {
      const u = i / n;
      const le = tip.le.clone();
      le.x -= tip.chord * 0.12 + u * L * Math.tan(50 * DEG) * (0.65 + 0.4 * u);
      le.y -= u * L * Math.sin(down);
      le.z += u * L * Math.cos(down) * side;
      const chord = lerp(c0, c0 * 0.20, Math.pow(u, 0.88));
      le.x -= (c0 - chord) * 0.3 * u;
      out.push({
        le, chord, tc: lerp(0.09, 0.05, u),
        roll: side * (-down),
        twist: 0, v: 1,
      });
    }
    return out;
  }
}


// Original lower 737 MAX blade from the stable aircraft geometry.
function legacyVentralStations(t, tip, side) {
  const out = [];
  const L = 1.37, dn = Math.sin(60 * DEG), outw = Math.cos(60 * DEG);
  const c0 = tip.chord * 0.62;
  for (let i = 1; i <= 5; i++) {
    const u = i / 5;
    const le = tip.le.clone();
    le.x -= tip.chord * 0.12 + u * L * Math.tan(48 * DEG) * 0.75;
    le.y -= u * L * dn;
    le.z += u * L * outw * side;
    const chord = lerp(c0, c0 * 0.28, Math.pow(u, 0.9));
    out.push({ le, chord, tc: 0.09, roll: side * (-60 * DEG), twist: 0, v: 1 });
  }
  return out;
}
function keepApprovedCurrentLowerTip(t) {
  const id = t.id || t.typeId || '';
  return id === 'B38M' || id === 'A318' || id === 'A320';
}
export function ventralStations(t, tip, side) {
  return keepApprovedCurrentLowerTip(t)
    ? currentVentralStations(t, tip, side)
    : legacyVentralStations(t, tip, side);
}
