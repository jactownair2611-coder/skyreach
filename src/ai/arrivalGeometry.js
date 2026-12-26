// Shared runway-frame geometry for AI arrivals.
export function runwayAxis(end) {
  const dx = end.far.x - end.thr.x;
  const dz = end.far.z - end.thr.z;
  const length = Math.hypot(dx, dz);
  if (!Number.isFinite(length) || length < 1) throw new Error('Invalid runway end geometry');
  return { x: dx / length, z: dz / length };
}

export function runwayPoint(end, along, cross = 0) {
  const u = runwayAxis(end);
  return {
    x: end.thr.x - u.x * along - u.z * cross,
    z: end.thr.z - u.z * along + u.x * cross,
  };
}

export function runwayFrame(end, x, z) {
  const u = runwayAxis(end);
  const dx = x - end.thr.x;
  const dz = z - end.thr.z;
  return {
    along: -(dx * u.x + dz * u.z),
    cross: dx * -u.z + dz * u.x,
  };
}

export function inboundApproachPoint(end, distance) {
  return runwayPoint(end, distance, 0);
}
