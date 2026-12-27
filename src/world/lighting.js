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
