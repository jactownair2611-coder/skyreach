// High-fidelity wingtip device loft stations for procedural aircraft models.
import * as THREE from 'three';
import { DEG, lerp } from '../../core/math.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

export function wingtipHeightFor(typeId, variant, baseType) {
  if (Number.isFinite(baseType.wingtipH) && baseType.wingtipH > 0) return baseType.wingtipH;
  const defaults = {
    sharklet: 2.4, blended: 2.4, splitScimitar: 2.55, scimitar: 2.45,
    a350: 4.4, a330: 1.2, canted: 1.5, crj: 1.35, a320fence: 0.75, a380fence: 1.8,
  };
  return defaults[variant] || defaults[baseType.wingtip] || 1.5;
}

export function hasDualWingtip(type) {
  return type === 'scimitar' || type === 'splitScimitar' || type === 'a320fence' || type === 'a380fence';
}

function currentWingPlanform(t, side, xN) {
  const b = t.span / 2;
  const raked = t.wingtip === 'raked' || t.wingtip === 'raked787';
  const rake = raked
    ? (Number.isFinite(t.referenceGeometry?.rakedSpan) && t.referenceGeometry.rakedSpan > 0.1
        ? t.referenceGeometry.rakedSpan
        : (t.cat === 'regional' ? 1.6 : 3.4))
    : 0;
  const tipExt = (t.wingtip === 'none' || raked) ? 0 : (t.wingtipStub ?? 0.28);
  const b0 = b - rake - tipExt;
  const R = t.D / 2, Hh = t.H / 2;
  const z0 = t.highWing ? 0.0 : R * 0.75;
  const xLE0 = xN - t.wingS * t.L;
  const sweepLE = Math.atan(Math.tan(t.sweep * DEG) + 0.25 * (t.rootChord - t.tipChord) / Math.max(1e-3, b0 - z0));
  const yRoot = t.highWing ? Hh * 0.92 : t.wingZ * Hh;
  const G = t.dihedral * DEG;
  const flex = t.wingFlex || 0.3;
  const chordAt = (eta) => eta < t.kink
    ? lerp(t.rootChord, t.kinkChord, eta / t.kink)
    : lerp(t.kinkChord, t.tipChord, (eta - t.kink) / (1 - t.kink));
  const st = (eta) => {
    const z = z0 + eta * (b0 - z0);
    const le = V(
      xLE0 - (z - z0) * Math.tan(sweepLE),
      yRoot + (z - z0) * Math.tan(G) + flex * eta * eta * 0.5,
      z * side
    );
    return {
      le, chord: chordAt(eta),
      tc: lerp(t.tc[0], t.tc[1], Math.min(eta / 0.5, 1)),
      roll: side * G, twist: eta * 3 * DEG, v: eta, eta,
    };
  };
  return { st, b0, z0, rake, xLE0, sweepLE, yRoot, G, chordAt, side };
}


// Stable pre-redesign planform for ordinary wingtip devices. Approved MAX,
// A330/A340 and A350 devices, and authentic A320 fences keep their current form.
export function legacyWingPlanform(t, side, xN) {
  const b = t.span / 2;
  const raked = t.wingtip === 'raked' || t.wingtip === 'raked787';
  const rake = raked ? (t.cat === 'regional' ? 1.6 : 3.4) : 0;
  const tipExt = (t.wingtip === 'none' || raked) ? 0 : 0.3;
  const b0 = b - rake - tipExt;
  const R = t.D / 2, Hh = t.H / 2;
  const z0 = t.highWing ? 0.0 : R * 0.75;
  const xLE0 = xN - t.wingS * t.L;
  const sweepLE = Math.atan(Math.tan(t.sweep * DEG) + 0.25 * (t.rootChord - t.tipChord) / (b0 - z0));
  const yRoot = t.highWing ? Hh * 0.92 : t.wingZ * Hh;
  const G = t.dihedral * DEG;
  const flex = t.wingFlex || 0.3;
  const chordAt = (eta) => eta < t.kink
    ? lerp(t.rootChord, t.kinkChord, eta / t.kink)
    : lerp(t.kinkChord, t.tipChord, (eta - t.kink) / (1 - t.kink));
  const st = (eta) => {
    const z = z0 + eta * (b0 - z0);
    const le = V(
      xLE0 - (z - z0) * Math.tan(sweepLE),
      yRoot + (z - z0) * Math.tan(G) + flex * eta * eta * 0.5,
      z * side
    );
    return {
      le, chord: chordAt(eta),
      tc: lerp(t.tc[0], t.tc[1], Math.min(eta / 0.5, 1)),
      roll: side * G, twist: eta * 3 * DEG, v: eta, eta,
    };
  };
  return { st, b0, z0, rake, xLE0, sweepLE, yRoot, G, chordAt, side };
}
function keepApprovedCurrentPlanform(t) {
  const id = t.id || t.typeId || '';
  return id === 'B38M' || /^A33|^A34|^A35/.test(id) || id === 'A318' || id === 'A320';
}
export function wingPlanform(t, side, xN) {
  return keepApprovedCurrentPlanform(t)
    ? currentWingPlanform(t, side, xN)
    : legacyWingPlanform(t, side, xN);
}
