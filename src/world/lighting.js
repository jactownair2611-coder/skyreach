// Dependency-free atmosphere lighting curves shared by sky, clouds and tests.
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Number(v) || 0));
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

export function cloudSunTransmission(cover = 0, precip = 0, inCloud = 0) {
  const deck = smoothstep(0.08, 0.98, clamp(cover, 0, 1));
  const cloudAttenuation = 1 - 0.87 * deck;
  const rainAttenuation = 1 - 0.26 * clamp(precip, 0, 1);
  const inCloudAttenuation = 1 - 0.72 * clamp(inCloud, 0, 1);
  return clamp(cloudAttenuation * rainAttenuation * inCloudAttenuation, 0.035, 1);
}

export function cloudDiffuseTransmission(cover = 0) {
  return 1 - 0.34 * smoothstep(0.08, 0.98, clamp(cover, 0, 1));
}

// Mean synodic month. The epoch is the well-established January 2000 new moon;
// the resulting phase wraps continuously through new, waxing, full and waning.
export const SYNODIC_MONTH_DAYS = 29.530588853;
const DAY_MS = 86400000;

export function utcDayOfYear(date = new Date()) {
  const year = date.getUTCFullYear();
  return Math.floor((Date.UTC(year, date.getUTCMonth(), date.getUTCDate()) - Date.UTC(year, 0, 1)) / DAY_MS) + 1;
}

const NEW_MOON_EPOCH_DAY = Date.UTC(2000, 0, 6, 18, 14) / DAY_MS;

export function lunarPhase(dayOfYear = utcDayOfYear(), year = new Date().getUTCFullYear()) {
  const safeYear = Number.isFinite(Number(year)) ? Math.floor(Number(year)) : 2000;
  const safeDay = clamp(Number(dayOfYear), 1, (new Date(Date.UTC(safeYear + 1, 0, 1)) - new Date(Date.UTC(safeYear, 0, 1))) / DAY_MS);
  const absoluteDay = Date.UTC(safeYear, 0, 1) / DAY_MS + safeDay - 1;
  const age = ((absoluteDay - NEW_MOON_EPOCH_DAY) % SYNODIC_MONTH_DAYS + SYNODIC_MONTH_DAYS) % SYNODIC_MONTH_DAYS;
  return age / SYNODIC_MONTH_DAYS;
}

export function lunarIllumination(phase) {
  const p = ((Number(phase) % 1) + 1) % 1;
  return 0.5 * (1 - Math.cos(2 * Math.PI * p));
}
