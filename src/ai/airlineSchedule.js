// Shared pure scheduling rules for AI airline legs and turnarounds.
export function routeClassForDistance(distanceMeters) {
  const distance = Math.max(0, Number(distanceMeters) || 0);
  return distance < 240000 ? 'short' : distance < 520000 ? 'regional' : 'long';
}

export function turnaroundDurationFor(type, routeClass = 'regional', roll = 0.5, cargo = false) {
  const category = type?.cat || '';
  let [min, max] = category === 'jumbo' ? [900, 1320]
    : category === 'wide' ? [720, 1080]
      : category === 'narrow' ? [480, 720]
        : category === 'regional' ? [360, 540]
          : category === 'turboprop' ? [300, 480]
            : category === 'bizjet' ? [240, 420] : [180, 300];
  const routeOffset = routeClass === 'long' ? 180 : routeClass === 'short' ? -60 : 0;
  const cargoOffset = cargo || type?.cargo ? 90 : 0;
  min = Math.max(120, min + routeOffset + cargoOffset);
  max = Math.max(min + 60, max + routeOffset + cargoOffset);
  const sample = Math.min(1, Math.max(0, Number(roll) || 0));
  return Math.round(min + (max - min) * sample);
}

export function blockTimeSecondsFor(type, distanceMeters) {
  const category = type?.cat || '';
  const cruiseKmh = category === 'ga' ? 205
    : category === 'bizjet' ? 690
      : category === 'turboprop' ? 470
        : category === 'regional' ? 640
          : category === 'narrow' ? 805
            : category === 'wide' ? 865 : 850;
  const distance = Math.max(0, Number(distanceMeters) || 0);
  return Math.round(distance / Math.max(1, cruiseKmh / 3.6) + 900);
}
