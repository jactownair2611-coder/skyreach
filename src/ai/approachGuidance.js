// Pure helpers for AI traffic arrival-side selection and runway alignment.
import { DEG, RAD, clamp, wrap360 } from '../core/math.js';

export function choosePatternSide(leftScore, rightScore, crossTrack, flightId) {
  if (leftScore + 35 < rightScore) return -1;
  if (rightScore + 35 < leftScore) return 1;

  // Keep an aircraft on its existing side when it is already well established.
  if (Math.abs(crossTrack) > 1200) return crossTrack < 0 ? -1 : 1;

  // Break otherwise-equal terrain scores evenly and repeatably across flights.
  const digits = String(flightId ?? '').replace(/\D/g, '');
  const sequence = digits ? Number(digits) : 0;
  return sequence % 2 === 0 ? -1 : 1;
}

export function localizerInterceptHeading(runwayHeading, crossTrack, alongTrack, gain = 1.35, lookAhead = 900) {
  const denominator = Math.max(lookAhead, Math.max(0, Number(alongTrack) || 0));
  const interceptAngle = Math.atan2(Number(crossTrack) || 0, denominator) * RAD;
  return wrap360(runwayHeading - clamp(interceptAngle * gain, -28, 28));
}

export function turnLeadDistance(speed, bankDegrees, turnDegrees, nextLegDistance, waypointName = '') {
  const v = Math.max(0, Number(speed) || 0);
  const bank = clamp(Number(bankDegrees) || 20, 8, 35);
  const turn = Math.min(80, Math.abs(Number(turnDegrees) || 0));
  const radius = (v * v) / (9.81 * Math.tan(bank * DEG));
  const rawLead = radius * Math.tan(turn * DEG / 2);
  const segmentCap = Number.isFinite(nextLegDistance) && nextLegDistance > 0
    ? Math.max(180, nextLegDistance * 0.42)
    : 4800;
  const fix = String(waypointName || '').toUpperCase();
  const fixCap = fix === 'FAF' ? 450
    : fix === 'IF' ? 650
      : (fix === 'INTERCEPT' || fix === 'LATE-INTERCEPT') ? 950
        : 6200;
  const cap = Math.max(0, Math.min(6200, segmentCap, fixCap));
  return clamp(rawLead, 0, cap);
}
