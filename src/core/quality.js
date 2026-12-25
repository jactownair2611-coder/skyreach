// Graphics quality tiers, GPU auto-detection and dynamic resolution.
// Tuned hard for school / laptop GPUs: Performance and Balanced stay playable.
// Tier 0 Performance, 1 Balanced, 2 High, 3 Ultra.
export const QUALITY = [
  { name: 'Performance', pr: 0.50, prMin: 0.28, shadows: false, shadowMap: 256, soft: false, shadowEvery: 8,
    treeR: 550, treeHi: 0, treeCap: { hi: 0, lo: 2400 }, treeShadow: false, treeBuildBudgetMs: 1.5, treeBuildStep: 70, cityBuildStep: 70, cityStreamInterval: 1.5, cityMaxGroups: 4, waterNormalSize: 256,
    houseHi: 350, houseLo: 1100, houseShadow: false, towerDist: 5200, towerShadow: false,
    apDetail: 2200, apFar: 22000, aiLod: 90, groundDist: 700, groundNear: 35,
    terrainK: 1.2, terrainRange: 24000, terrainBudget: 0.65,
    clouds: 650, cloudClusters: 8, cloudPuffs: 4, rain: 250, wisps: 40, cars: 22, aiMaxFlights: [0, 6, 10, 14] },
  { name: 'Balanced', pr: 0.72, prMin: 0.42, shadows: false, shadowMap: 512, soft: false, shadowEvery: 4,
    treeR: 1400, treeHi: 120, treeCap: { hi: 1200, lo: 9000 }, treeShadow: false, treeBuildBudgetMs: 4, treeBuildStep: 48, cityBuildStep: 52, cityStreamInterval: 1.1, cityMaxGroups: 5, waterNormalSize: 288,
    houseHi: 1000, houseLo: 3200, houseShadow: false, towerDist: 12000, towerShadow: false,
    apDetail: 5500, apFar: 45000, aiLod: 220, groundDist: 1400, groundNear: 60,
    terrainK: 1.55, terrainRange: 45000, terrainBudget: 1.4,
    clouds: 2200, cloudClusters: 18, cloudPuffs: 8, rain: 1400, wisps: 120, cars: 70, aiMaxFlights: [0, 8, 14, 20] },
  { name: 'High', pr: 1.1, prMin: 0.55, shadows: true, shadowMap: 1024, soft: false, shadowEvery: 3,
    treeR: 2800, treeHi: 600, treeCap: { hi: 8000, lo: 26000 }, treeShadow: true, treeBuildBudgetMs: 8, treeBuildStep: 36, cityBuildStep: 28, cityStreamInterval: 1.25, cityMaxGroups: 6, waterNormalSize: 352,
    houseHi: 3000, houseLo: 10000, houseShadow: false, towerDist: 24000, towerShadow: true,
    apDetail: 15000, apFar: 80000, aiLod: 600, groundDist: 3000, groundNear: 120,
    terrainK: 1.9, terrainRange: 75000, terrainBudget: 3.5,
    clouds: 6500, cloudClusters: 42, cloudPuffs: 14, rain: 4500, wisps: 300, cars: 220, aiMaxFlights: [0, 14, 24, 32] },
  { name: 'Ultra', pr: 1.5, prMin: 0.7, shadows: true, shadowMap: 2048, soft: true, shadowEvery: 4,
    treeR: 3800, treeHi: 1000, treeCap: { hi: 16000, lo: 40000 }, treeShadow: true, treeBuildBudgetMs: 10, treeBuildStep: 30, cityBuildStep: 24, cityStreamInterval: 1.5, cityMaxGroups: 6, waterNormalSize: 384,
    houseHi: 4800, houseLo: 15000, houseShadow: true, towerDist: 30000, towerShadow: true,
    apDetail: 25000, apFar: 110000, aiLod: 900, groundDist: 4800, groundNear: 200,
    terrainK: 2.1, terrainRange: 90000, terrainBudget: 6,
    clouds: 11000, cloudClusters: 60, cloudPuffs: 20, rain: 8000, wisps: 500, cars: 380, aiMaxFlights: [0, 18, 30, 42] },
];

/** Read the GPU name without creating the main renderer. */
export function gpuName() {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return '';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const s = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return String(s || '');
  } catch (e) { return ''; }
}

/** Prefer Performance on school / laptop / integrated GPUs. */
export function detectTier(gpu = gpuName()) {
  const ua = navigator.userAgent || '';
  const mobile = /Android|iPhone|iPad|Mobile/i.test(ua);
  const cores = navigator.hardwareConcurrency || 4;
  const mem = navigator.deviceMemory || 4;
  if (mobile || /CrOS|Chromebook/i.test(ua)) return 0;

  // Chrome deliberately rounds/caps deviceMemory. Check for a discrete GPU
  // before using those conservative browser hints, or gaming desktops can be
  // incorrectly locked to Performance even with a powerful RTX/Radeon card.
  if (/RTX 40[7-9]0|RTX 50[7-9]0|RTX 60[7-9]0|RX 7[89]\d{2}|RX 9\d{3}/i.test(gpu)) return 3;
  if (/NVIDIA|GeForce|RTX|GTX|Quadro|Radeon RX|Radeon Pro|Arc A\d/i.test(gpu)) return 2;

  if (/Apple M\d (Pro|Max|Ultra)/i.test(gpu)) return 2;
  if (/Apple/i.test(gpu)) return 1;
  if (/SwiftShader|llvmpipe|Software|Microsoft Basic|Intel|UHD|Iris|HD Graphics|Radeon\(TM\)|Radeon Graphics|Vega \d+ Graphics|Mali|Adreno|PowerVR/i.test(gpu)) {
    return mem <= 4 || cores <= 4 ? 0 : 1;
  }
  if (mem <= 4 || cores <= 4) return 0;
  if (mem <= 8 || cores <= 6) return 1;
  return 2;
}

/**
 * Keeps frame rate up by lowering the render resolution when frames are slow
 * and raising it again when there is headroom.
 */
export class DynamicResolution {
  constructor(renderer) {
    this.r = renderer; this.acc = 0; this.n = 0; this.t = 0;
    this.scale = 1; this.cap = 1; this.min = 0.35; this.fps = 60; this.cooldown = 0;
  }
  configure(q) {
    this.cap = Math.min(devicePixelRatio || 1, q.pr);
    this.min = Math.min(this.cap, q.prMin);
    this.scale = Math.min(this.cap, Math.max(this.min, this.cap * 0.85));
    this.r.setPixelRatio(this.scale);
    this.acc = 0; this.n = 0; this.t = 0; this.cooldown = 0.6;
  }
  sample(dt) {
    this.acc += dt; this.n++; this.t += dt;
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (this.t < 0.75) return;
    const avg = this.acc / Math.max(1, this.n);
    this.fps = 1 / Math.max(0.001, avg);
    let next = this.scale;
    if (this.fps < 28 && next > this.min) next = Math.max(this.min, next - 0.16);
    else if (this.fps < 40 && next > this.min) next = Math.max(this.min, next - 0.10);
    else if (this.fps < 50 && next > this.min) next = Math.max(this.min, next - 0.05);
    else if (this.fps > 56 && next < this.cap) next = Math.min(this.cap, next + 0.04);
    if (this.cooldown <= 0 && Math.abs(next - this.scale) >= 0.02) {
      this.scale = next; this.r.setPixelRatio(this.scale); this.cooldown = 0.7;
    }
    this.acc = 0; this.n = 0; this.t = 0;
  }
}
