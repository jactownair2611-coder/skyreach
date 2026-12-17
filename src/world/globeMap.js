// Orthographic globe picker for the global airport network.
import { worldToLatLon, greatCircleInterpolate } from './geography.js?airport-gate-frame-01';

export class GlobeMap {
  constructor(canvas, { airports = [], continents = [], onSelect = () => {} } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.airports = airports;
    this.continents = continents;
    this.onSelect = onSelect;
    this.dep = null;
    this.dest = null;
    this.target = 'dep';
    this.rotLon = 0;
    this.rotLat = 0;
    this.drag = null;
    this.hitTargets = [];
    this.dpr = 1;
    this.resize = () => this.draw();
    this.pointerDown = (event) => {
      this.canvas.setPointerCapture?.(event.pointerId);
      this.drag = { x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY, moved: false };
    };
    this.pointerMove = (event) => {
      if (!this.drag) return;
      const dx = event.clientX - this.drag.x, dy = event.clientY - this.drag.y;
      if (Math.abs(event.clientX - this.drag.startX) + Math.abs(event.clientY - this.drag.startY) > 4) this.drag.moved = true;
      this.rotLon -= dx * 0.008;
      this.rotLat = Math.max(-1.35, Math.min(1.35, this.rotLat + dy * 0.008));
      this.drag.x = event.clientX; this.drag.y = event.clientY;
      this.draw();
    };
    this.pointerUp = (event) => {
      if (this.drag && !this.drag.moved) {
        let best = null, distance = 16;
        for (const hit of this.hitTargets) {
          const d = Math.hypot(hit.x - event.offsetX, hit.y - event.offsetY);
          if (d < distance) { distance = d; best = hit; }
        }
        if (best) this.onSelect(best.id);
      }
      this.drag = null;
    };
    canvas.addEventListener('pointerdown', this.pointerDown);
    canvas.addEventListener('pointermove', this.pointerMove);
    canvas.addEventListener('pointerup', this.pointerUp);
    canvas.addEventListener('pointercancel', this.pointerUp);
    if (typeof ResizeObserver !== 'undefined') {
      this.observer = new ResizeObserver(this.resize);
      this.observer.observe(canvas);
    } else {
      window.addEventListener('resize', this.resize);
    }
    this.draw();
  }

  setRoute(depId, destId) {
    this.dep = this.airports.find((a) => a.id === depId) || null;
    this.dest = this.airports.find((a) => a.id === destId) || null;
    this.draw();
  }

  setTarget(target) { this.target = target === 'dest' ? 'dest' : 'dep'; }

  project(x, z, cx, cy, radius) {
    const ll = worldToLatLon(x, z);
    const lon = ll.lon - this.rotLon, lat = ll.lat;
    const cl = Math.cos(lat);
    const east = cl * Math.sin(lon);
    const north = Math.sin(lat);
    const forward = cl * Math.cos(lon);
    const ct = Math.cos(this.rotLat), st = Math.sin(this.rotLat);
    const y = north * ct - forward * st;
    const depth = north * st + forward * ct;
    return { x: cx + east * radius, y: cy - y * radius, depth };
  }

  draw() {
    const canvas = this.canvas, ctx = this.ctx;
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(280, rect.width || 640), h = Math.max(220, rect.height || 320);
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(w * this.dpr);
    canvas.height = Math.round(h * this.dpr);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const cx = w * 0.5, cy = h * 0.5, radius = Math.min(w * 0.39, h * 0.43);
    const ocean = ctx.createRadialGradient(cx - radius * 0.32, cy - radius * 0.36, radius * 0.05, cx, cy, radius * 1.15);
    ocean.addColorStop(0, '#1d5677'); ocean.addColorStop(0.62, '#0c3452'); ocean.addColorStop(1, '#06172c');
    ctx.beginPath(); ctx.arc(cx, cy, radius, 0, Math.PI * 2); ctx.fillStyle = ocean; ctx.fill();
    ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, radius, 0, Math.PI * 2); ctx.clip();

    const line = (points, color, width, alpha = 1, close = false) => {
      ctx.beginPath(); let drawing = false;
      for (const p of points) {
        const q = this.project(p.x, p.z, cx, cy, radius);
        if (q.depth > 0.015) {
          if (!drawing) { ctx.moveTo(q.x, q.y); drawing = true; }
          else ctx.lineTo(q.x, q.y);
        } else drawing = false;
      }
      if (close) ctx.closePath();
      ctx.strokeStyle = color; ctx.globalAlpha = alpha; ctx.lineWidth = width; ctx.stroke(); ctx.globalAlpha = 1;
    };
    // Longitude and latitude graticule.
    for (let lat = -75; lat <= 75; lat += 15) {
      const points = [];
      for (let lon = -180; lon <= 180; lon += 4) points.push({ x: (lon * Math.PI / 180) * 6371000, z: (lat * Math.PI / 180) * 6371000 });
      line(points, '#9bc5d3', 0.6, 0.24);
    }
    for (let lon = -180; lon < 180; lon += 15) {
      const points = [];
      for (let lat = -88; lat <= 88; lat += 3) points.push({ x: (lon * Math.PI / 180) * 6371000, z: (lat * Math.PI / 180) * 6371000 });
      line(points, '#9bc5d3', 0.6, 0.24);
    }
    // Continent outlines use the same global coordinates as the terrain masks.
    for (const c of this.continents) {
      if (c.name === 'Solaria' || c.name === 'Aerisia') {
        // The original landmass is intentionally drawn with a softer, more irregular outline.
      }
      const pts = [];
      for (let i = 0; i <= 96; i++) {
        const a = i / 96 * Math.PI * 2;
        pts.push({ x: c.x + Math.cos(a) * c.ax, z: c.z + Math.sin(a) * c.az });
      }
      ctx.beginPath(); let active = false;
      for (const p of pts) {
        const q = this.project(p.x, p.z, cx, cy, radius);
        if (q.depth > 0.015) {
          if (!active) { ctx.moveTo(q.x, q.y); active = true; }
          else ctx.lineTo(q.x, q.y);
        } else active = false;
      }
      ctx.strokeStyle = c.climate === 'cold' ? '#b8d7d6' : c.climate === 'tropical' ? '#86c78d' : '#a5c99a';
      ctx.lineWidth = 1.5; ctx.globalAlpha = 0.7; ctx.stroke(); ctx.globalAlpha = 1;
    }

    // Great-circle route arc, sampled smoothly around the sphere.
    if (this.dep && this.dest) {
      const route = [];
      for (let i = 0; i <= 100; i++) route.push(greatCircleInterpolate(this.dep.C, this.dest.C, i / 100));
      line(route, '#ffd166', 2, 0.95);
    }

    this.hitTargets = [];
    const ordered = [...this.airports].sort((a, b) => a.size === 'hub' ? 1 : -1);
    for (const ap of ordered) {
      const q = this.project(ap.C.x, ap.C.z, cx, cy, radius);
      if (q.depth <= 0.015) continue;
      const selected = ap.id === this.dep?.id || ap.id === this.dest?.id;
      const r = selected ? 4.2 : ap.size === 'hub' ? 3 : 1.8;
      ctx.beginPath(); ctx.arc(q.x, q.y, r, 0, Math.PI * 2);
      ctx.fillStyle = ap.id === this.dep?.id ? '#63d6ff' : ap.id === this.dest?.id ? '#ffd166' : ap.size === 'hub' ? '#f5f7fa' : '#c8d8df';
      ctx.fill();
      if (selected || ap.size === 'hub') {
        ctx.font = selected ? '600 10px system-ui' : '9px system-ui';
        ctx.fillStyle = '#f4f8fb'; ctx.fillText(ap.id, q.x + 5, q.y - 5);
      }
      this.hitTargets.push({ id: ap.id, x: q.x, y: q.y });
    }
    ctx.restore();
    ctx.beginPath(); ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(193,224,236,.65)'; ctx.lineWidth = 1.3; ctx.stroke();
    const text = this.target === 'dep' ? 'Click a pin to set departure' : 'Click a pin to set destination';
    ctx.fillStyle = 'rgba(227,239,245,.82)'; ctx.font = '10px system-ui'; ctx.textAlign = 'center';
    ctx.fillText(text, cx, h - 8); ctx.textAlign = 'start';
  }

  destroy() {
    this.observer?.disconnect();
    if (!this.observer) window.removeEventListener('resize', this.resize);
    this.canvas.removeEventListener('pointerdown', this.pointerDown);
    this.canvas.removeEventListener('pointermove', this.pointerMove);
    this.canvas.removeEventListener('pointerup', this.pointerUp);
    this.canvas.removeEventListener('pointercancel', this.pointerUp);
  }
}
