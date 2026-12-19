// Flat equirectangular world-map picker. The simulator itself remains on a flat X/Z plane.
import {
  WORLD, EARTH_RADIUS, ISLANDS, coastDist, worldPoint,
  greatCircleInterpolate,
} from './geography.js';

export function projectFlatPoint(x, z, width, height, padding = 14) {
  const w = Math.max(1, Number(width) - padding * 2);
  const h = Math.max(1, Number(height) - padding * 2);
  const sx = w / (WORLD.x1 - WORLD.x0);
  const sz = h / (WORLD.z1 - WORLD.z0);
  const scale = Math.min(sx, sz);
  const mapW = (WORLD.x1 - WORLD.x0) * scale;
  const mapH = (WORLD.z1 - WORLD.z0) * scale;
  const ox = (Number(width) - mapW) * 0.5;
  const oy = (Number(height) - mapH) * 0.5;
  return {
    x: ox + (Number(x) - WORLD.x0) * scale,
    y: oy + (Number(z) - WORLD.z0) * scale,
    scale,
  };
}

export function sampleContinentCoastline(continent, segments = 144) {
  const count = Math.max(16, Math.floor(segments));
  const points = [];
  const maxScale = continent.ax < 200000 ? 2.25 : 1.8;
  if (coastDist(continent.x, continent.z) <= 0) return points;

  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2;
    const dx = Math.cos(angle) * continent.ax;
    const dz = Math.sin(angle) * continent.az;
    let lo = 0, hi = maxScale;
    if (coastDist(continent.x + dx * hi, continent.z + dz * hi) > 0) hi = maxScale * 1.5;
    for (let step = 0; step < 13; step++) {
      const mid = (lo + hi) * 0.5;
      const x = continent.x + dx * mid;
      const z = continent.z + dz * mid;
      if (coastDist(x, z) > 0) lo = mid;
      else hi = mid;
    }
    const scale = (lo + hi) * 0.5;
    points.push({ x: continent.x + dx * scale, z: continent.z + dz * scale });
  }
  return points;
}

const climateColor = (climate) => climate === 'cold'
  ? { fill: '#8aa8a6', stroke: '#d5eeee' }
  : climate === 'tropical'
    ? { fill: '#688f62', stroke: '#b9df9c' }
    : { fill: '#66876c', stroke: '#b4d29c' };

export class FlatMap {
  constructor(canvas, { airports = [], continents = [], onSelect = () => {} } = {}) {
    if (!canvas) throw new Error('The flat world map canvas is missing');
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.airports = airports;
    this.continents = continents;
    this.onSelect = onSelect;
    this.dep = null;
    this.dest = null;
    this.target = 'dep';
    this.hitTargets = [];
    this.dpr = 1;
    this.coastlines = continents.map((continent) => ({
      continent,
      points: sampleContinentCoastline(continent, continent.ax < 200000 ? 160 : 200),
    }));
    this.resize = () => this.draw();
    this.pointerUp = (event) => {
      if (!this.ctx || !this.hitTargets.length) return;
      const x = Number(event.offsetX);
      const y = Number(event.offsetY);
      let nearest = null, best = 13;
      for (const pin of this.hitTargets) {
        const d = Math.hypot(pin.x - x, pin.y - y);
        if (d < best) { best = d; nearest = pin; }
      }
      if (nearest) this.onSelect(nearest.id);
    };
    canvas.addEventListener('pointerup', this.pointerUp);
    if (typeof ResizeObserver !== 'undefined') {
      this.observer = new ResizeObserver(this.resize);
      this.observer.observe(canvas);
    } else if (typeof window !== 'undefined') {
      window.addEventListener('resize', this.resize);
    }
    this.draw();
  }

  setRoute(depId, destId) {
    this.dep = this.airports.find((airport) => airport.id === depId) || null;
    this.dest = this.airports.find((airport) => airport.id === destId) || null;
    this.draw();
  }

  setTarget(target) {
    this.target = target === 'dest' ? 'dest' : 'dep';
    this.draw();
  }

  point(x, z, width, height, padding) {
    return projectFlatPoint(x, z, width, height, padding);
  }

  draw() {
    const ctx = this.ctx;
    if (!ctx) return;
    const rect = this.canvas.getBoundingClientRect();
    const width = Math.max(320, rect.width || 680);
    const height = Math.max(190, rect.height || 270);
    this.dpr = Math.min(2, (typeof window !== 'undefined' ? window.devicePixelRatio : 1) || 1);
    this.canvas.width = Math.round(width * this.dpr);
    this.canvas.height = Math.round(height * this.dpr);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const ocean = ctx.createLinearGradient(0, 0, 0, height);
    ocean.addColorStop(0, '#103b58');
    ocean.addColorStop(0.52, '#0a2b46');
    ocean.addColorStop(1, '#061b30');
    ctx.fillStyle = ocean;
    ctx.fillRect(0, 0, width, height);

    const padding = 13;
    const project = (x, z) => this.point(x, z, width, height, padding);
    const topLeft = project(WORLD.x0, WORLD.z0);
    const bottomRight = project(WORLD.x1, WORLD.z1);
    const mapLeft = Math.min(topLeft.x, bottomRight.x);
    const mapTop = Math.min(topLeft.y, bottomRight.y);
    const mapWidth = Math.abs(bottomRight.x - topLeft.x);
    const mapHeight = Math.abs(bottomRight.y - topLeft.y);

    ctx.save();
    ctx.beginPath();
    ctx.rect(mapLeft, mapTop, mapWidth, mapHeight);
    ctx.clip();

    // Latitude/longitude graticule on a flat equirectangular projection.
    ctx.strokeStyle = 'rgba(177, 213, 229, .17)';
    ctx.lineWidth = 0.65;
    for (let lon = -180; lon <= 180; lon += 30) {
      const x = worldPoint(lon, 0).x;
      const a = project(x, WORLD.z0), b = project(x, WORLD.z1);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
    for (let lat = -75; lat <= 75; lat += 15) {
      const z = worldPoint(0, lat).z;
      const a = project(WORLD.x0, z), b = project(WORLD.x1, z);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }

    // Fill and outline land using the same terrain coast mask as the playable world.
    for (const item of this.coastlines) {
      const points = item.points;
      if (points.length < 3) continue;
      const colors = climateColor(item.continent.climate);
      ctx.beginPath();
      points.forEach((point, index) => {
        const p = project(point.x, point.z);
        if (index === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.closePath();
      ctx.fillStyle = colors.fill;
      ctx.globalAlpha = 0.86;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = colors.stroke;
      ctx.lineWidth = 1.15;
      ctx.stroke();

      const label = project(item.continent.x, item.continent.z);
      ctx.font = '600 10px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(241, 248, 239, .78)';
      ctx.fillText(item.continent.name.toUpperCase(), label.x, label.y);
    }

    // Small island chains remain visible between the main landmasses.
    for (const island of ISLANDS) {
      const center = project(island.x, island.z);
      const radius = Math.max(1.2, island.r * project(0, 0).scale);
      ctx.beginPath();
      ctx.ellipse(center.x, center.y, radius, Math.max(1, radius * 0.72), 0, 0, Math.PI * 2);
      ctx.fillStyle = '#718e68';
      ctx.fill();
      ctx.strokeStyle = 'rgba(190, 220, 164, .65)';
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }

    // Direct routes are sampled along the same great-circle navigation used by the FMC.
    if (this.dep && this.dest) {
      ctx.beginPath();
      let drawing = false, previousX = null;
      for (let i = 0; i <= 160; i++) {
        const p = greatCircleInterpolate(this.dep.C, this.dest.C, i / 160);
        const q = project(p.x, p.z);
        const crossesMapSeam = previousX != null && Math.abs(q.x - previousX) > mapWidth * 0.5;
        if (crossesMapSeam) drawing = false;
        if (!drawing) ctx.moveTo(q.x, q.y);
        else ctx.lineTo(q.x, q.y);
        drawing = true;
        previousX = q.x;
      }
      ctx.strokeStyle = '#ffd166';
      ctx.lineWidth = 1.8;
      ctx.setLineDash([5, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    this.hitTargets = [];
    const ordered = [...this.airports].sort((a, b) => {
      const rank = (airport) => airport.id === this.dep?.id || airport.id === this.dest?.id ? 2
        : airport.size === 'hub' ? 1 : 0;
      return rank(a) - rank(b);
    });
    for (const airport of ordered) {
      const p = project(airport.C.x, airport.C.z);
      const selected = airport.id === this.dep?.id || airport.id === this.dest?.id;
      const radius = selected ? 4.4 : airport.size === 'hub' ? 3.0 : airport.size === 'regional' ? 2.15 : 1.45;
      ctx.beginPath();
      ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
      ctx.fillStyle = airport.id === this.dep?.id ? '#67d9ff'
        : airport.id === this.dest?.id ? '#ffd166'
          : airport.size === 'hub' ? '#f5f6ee' : '#c8d8dd';
      ctx.fill();
      if (selected || airport.size === 'hub') {
        ctx.font = selected ? '600 9px system-ui, sans-serif' : '8px system-ui, sans-serif';
        ctx.textAlign = 'left';
        ctx.fillStyle = '#f2f7fa';
        ctx.fillText(airport.id, p.x + 5, p.y - 4);
      }
      this.hitTargets.push({ id: airport.id, x: p.x, y: p.y });
    }
    ctx.restore();

    ctx.strokeStyle = 'rgba(169, 211, 230, .55)';
    ctx.lineWidth = 1;
    ctx.strokeRect(mapLeft, mapTop, mapWidth, mapHeight);
    ctx.font = '9px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(224, 239, 246, .7)';
    ctx.fillText(this.target === 'dest' ? 'SELECT DESTINATION AIRPORT' : 'SELECT DEPARTURE AIRPORT', mapLeft + 8, mapTop + 12);
  }

  destroy() {
    this.observer?.disconnect();
    if (!this.observer && typeof window !== 'undefined') window.removeEventListener('resize', this.resize);
    this.canvas.removeEventListener('pointerup', this.pointerUp);
  }
}
