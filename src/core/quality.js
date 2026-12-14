// Graphics quality tiers, GPU auto-detection and dynamic resolution.
// Tier 0 Performance (laptops / integrated GPUs), 1 Balanced, 2 High, 3 Ultra.
export const QUALITY = [
  { name: 'Performance', pr: 0.68, prMin: 0.42, shadows: false, shadowMap: 512, soft: false, shadowEvery: 5,
    treeR: 1100, treeHi: 0, treeCap: { hi: 0, lo: 7500 }, treeShadow: false, treeBuildBudgetMs: 3,
    houseHi: 800, houseLo: 2600, houseShadow: false, towerDist: 10000, towerShadow: false,
    apDetail: 4500, apFar: 38000, aiLod: 160, groundDist: 1100, groundNear: 50,
    terrainK: 1.55, terrainRange: 38000, terrainBudget: 1.2,
    clouds: 1800, cloudClusters: 18, cloudPuffs: 7, rain: 1200, wisps: 110, cars: 55, aiMaxFlights: [0, 10, 16, 22] },
  { name: 'Balanced', pr: 0.85, prMin: 0.50, shadows: true, shadowMap: 768, soft: false, shadowEvery: 3,
    treeR: 1900, treeHi: 250, treeCap: { hi: 2200, lo: 15000 }, treeShadow: false, treeBuildBudgetMs: 6,
    houseHi: 1500, houseLo: 4800, houseShadow: false, towerDist: 17000, towerShadow: false,
    apDetail: 8500, apFar: 58000, aiLod: 320, groundDist: 1900, groundNear: 80,
    terrainK: 1.7, terrainRange: 58000, terrainBudget: 2.1,
    clouds: 3800, cloudClusters: 28, cloudPuffs: 10, rain: 2800, wisps: 220, cars: 120, aiMaxFlights: [0, 12, 22, 32] },
  { name: 'High', pr: 1.25, prMin: 0.65, shadows: true, shadowMap: 1536, soft: false, shadowEvery: 2,
    treeR: 3200, treeHi: 750, treeCap: { hi: 10000, lo: 32000 }, treeShadow: true, treeBuildBudgetMs: 14,
    houseHi: 3600, houseLo: 11500, houseShadow: false, towerDist: 30000, towerShadow: true,
    apDetail: 17000, apFar: 90000, aiLod: 750, groundDist: 3500, groundNear: 140,
    terrainK: 2.0, terrainRange: 85000, terrainBudget: 4.5,
    clouds: 8500, cloudClusters: 54, cloudPuffs: 18, rain: 6500, wisps: 420, cars: 300, aiMaxFlights: [0, 18, 30, 42] },
  { name: 'Ultra', pr: 1.6, prMin: 0.75, shadows: true, shadowMap: 2048, soft: true, shadowEvery: 1,
    treeR: 4000, treeHi: 1100, treeCap: { hi: 18000, lo: 42000 }, treeShadow: true, treeBuildBudgetMs: 22,
    houseHi: 5000, houseLo: 15500, houseShadow: true, towerDist: 38000, towerShadow: true,
    apDetail: 27000, apFar: 115000, aiLod: 1000, groundDist: 5200, groundNear: 210,
    terrainK: 2.15, terrainRange: 95000, terrainBudget: 7,
    clouds: 12000, cloudClusters: 66, cloudPuffs: 23, rain: 9000, wisps: 560, cars: 420, aiMaxFlights: [0, 22, 36, 50] },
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

/** Pick a sensible default tier from the GPU string and device hints. */
export function detectTier(gpu = gpuName()) {
  const ua = navigator.userAgent || '';
  const mobile = /Android|iPhone|iPad|Mobile/i.test(ua);
  const cores = navigator.hardwareConcurrency || 4;
  const mem = navigator.deviceMemory || 8;
  if (mobile) return 0;
  // Chromebooks and low-memory laptops should default to the stable low-load preset.
  if (/CrOS/i.test(ua) && !/NVIDIA|Radeon RX|Arc A\d/i.test(gpu)) return 0;
  if (mem <= 4 || cores <= 4) return 0;
  if (/SwiftShader|llvmpipe|Software|Microsoft Basic/i.test(gpu)) return 0;
  if (/NVIDIA|GeForce|RTX|GTX|Quadro|Radeon RX|Radeon Pro|Radeon \d{3,4}|Arc A\d/i.test(gpu)) return /RTX [2-5]0[6-9]0|RTX [3-5]0[7-9]0|RX [67]\d{3}|RX 9\d{3}/i.test(gpu) ? 3 : 2;
  if (/Apple M\d (Pro|Max|Ultra)/i.test(gpu)) return 2;
  if (/Apple/i.test(gpu)) return 1;
  // integrated graphics (Intel UHD/Iris, AMD APUs "Radeon(TM) Graphics", ARM)
  if (/Intel|UHD|Iris|HD Graphics|Radeon\(TM\) Graphics|Radeon Graphics|Vega \d+ Graphics|Mali|Adreno|PowerVR/i.test(gpu)) return cores <= 4 || mem <= 4 ? 0 : 1;
  return 1;
}

/**
 * Keeps frame rate up by lowering the render resolution when frames are slow
 * and raising it again when there is headroom.
 */
export class DynamicResolution {
  constructor(renderer) {
    this.r = renderer; this.acc = 0; this.n = 0; this.t = 0;
    this.scale = 1; this.cap = 1; this.min = 0.48; this.fps = 60; this.cooldown = 0;
  }
  configure(q) {
    this.cap = Math.min(devicePixelRatio || 1, q.pr);
    this.min = Math.min(this.cap, q.prMin);
    this.scale = this.cap;
    this.r.setPixelRatio(this.scale);
    this.acc = 0; this.n = 0; this.t = 0; this.cooldown = 1.0;
  }
  sample(dt) {
    this.acc += dt; this.n++; this.t += dt;
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (this.t < 1.0) return;
    const avg = this.acc / Math.max(1, this.n);
    this.fps = 1 / Math.max(0.001, avg);
    let next = this.scale;
    if (this.fps < 36 && next > this.min) next = Math.max(this.min, next - 0.14);
    else if (this.fps < 50 && next > this.min) next = Math.max(this.min, next - 0.08);
    else if (this.fps > 56 && next < this.cap) next = Math.min(this.cap, next + 0.035);
    if (this.cooldown <= 0 && Math.abs(next - this.scale) >= 0.015) {
      this.scale = next; this.r.setPixelRatio(this.scale); this.cooldown = 1.0;
    }
    this.acc = 0; this.n = 0; this.t = 0;
  }
}
