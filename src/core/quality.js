// Graphics quality tiers, GPU auto-detection and dynamic resolution.
// Tier 0 Performance (laptops / integrated GPUs), 1 Balanced, 2 High, 3 Ultra.
export const QUALITY = [
  { name: 'Performance', pr: 0.8, prMin: 0.5, shadows: false, shadowMap: 512, soft: false, shadowEvery: 3,
    treeR: 1500, treeHi: 0, treeCap: { hi: 0, lo: 14000 }, treeShadow: false,
    houseHi: 1200, houseLo: 4000, houseShadow: false, towerDist: 15000, towerShadow: false,
    apDetail: 7000, apFar: 60000, aiLod: 250, groundDist: 1500, groundNear: 70, terrainK: 1.7, terrainRange: 55000, terrainBudget: 2, clouds: 3500, cars: 120 },
  { name: 'Balanced', pr: 1, prMin: 0.6, shadows: true, shadowMap: 1024, soft: false, shadowEvery: 2,
    treeR: 2500, treeHi: 450, treeCap: { hi: 5000, lo: 26000 }, treeShadow: false,
    houseHi: 2200, houseLo: 7000, houseShadow: false, towerDist: 24000, towerShadow: false,
    apDetail: 12000, apFar: 80000, aiLod: 500, groundDist: 2500, groundNear: 110, terrainK: 1.9, terrainRange: 75000, terrainBudget: 3, clouds: 7000, cars: 220 },
  { name: 'High', pr: 1.5, prMin: 0.7, shadows: true, shadowMap: 2048, soft: false, shadowEvery: 1,
    treeR: 3500, treeHi: 900, treeCap: { hi: 15000, lo: 40000 }, treeShadow: true,
    houseHi: 4200, houseLo: 13500, houseShadow: false, towerDist: 34000, towerShadow: true,
    apDetail: 20000, apFar: 100000, aiLod: 900, groundDist: 4000, groundNear: 160, terrainK: 2.1, terrainRange: 95000, terrainBudget: 5, clouds: 10500, cars: 340 },
  { name: 'Ultra', pr: 2, prMin: 0.85, shadows: true, shadowMap: 4096, soft: true, shadowEvery: 1,
    treeR: 4200, treeHi: 1300, treeCap: { hi: 26000, lo: 50000 }, treeShadow: true,
    houseHi: 5500, houseLo: 17000, houseShadow: true, towerDist: 45000, towerShadow: true,
    apDetail: 32000, apFar: 130000, aiLod: 1100, groundDist: 6000, groundNear: 250, terrainK: 2.2, terrainRange: 95000, terrainBudget: 8, clouds: 14000, cars: 480 },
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
  constructor(renderer) { this.r = renderer; this.acc = 0; this.n = 0; this.t = 0; this.scale = 1; this.cap = 1; this.min = 0.6; this.fps = 60; }
  configure(q) {
    this.cap = Math.min(devicePixelRatio || 1, q.pr); this.min = Math.min(this.cap, q.prMin);
    this.scale = this.cap; this.r.setPixelRatio(this.scale); this.acc = 0; this.n = 0; this.t = 0;
  }
  sample(dt) {
    this.acc += dt; this.n++; this.t += dt;
    if (this.t < 1.2) return;
    const avg = this.acc / this.n; this.fps = 1 / avg;
    let s = this.scale;
    if (this.fps < 32 && s > this.min) s = Math.max(this.min, s - (this.fps < 22 ? 0.15 : 0.1));
    else if (this.fps > 55 && s < this.cap) s = Math.min(this.cap, s + 0.05);
    if (Math.abs(s - this.scale) > 1e-3) { this.scale = s; this.r.setPixelRatio(s); }
    this.acc = 0; this.n = 0; this.t = 0;
  }
}
