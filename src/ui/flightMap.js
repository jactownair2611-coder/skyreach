import { WORLD, AIRPORTS, CITIES, heightAt } from '../world/geography.js?v=fellia-geography-05';

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const finite = (v) => Number.isFinite(v);
const LAND_COLORS = [
  [27, 55, 52], [39, 84, 68], [71, 106, 68], [105, 119, 82], [151, 145, 111], [207, 207, 190],
];

function terrainColor(height) {
  const t = clamp01((height + 40) / 2600) * (LAND_COLORS.length - 1);
  const i = Math.min(LAND_COLORS.length - 2, Math.floor(t));
  const f = t - i;
  return LAND_COLORS[i].map((v, k) => Math.round(v + (LAND_COLORS[i + 1][k] - v) * f));
}

export class FlightMapUI {
  constructor() {
    this.visible = false;
    this.drawAcc = 0;
    this.mapWidth = 1600;
    this.mapHeight = 400;
    this.zoom = 1;
    this.focusX = (WORLD.x0 + WORLD.x1) * 0.5;
    this.focusZ = (WORLD.z0 + WORLD.z1) * 0.5;
    this.terrainReady = false;
    this.lastSummary = '';
    this.weatherEnabled = false;
    this.root = null;
    if (typeof document === 'undefined' || typeof window === 'undefined') return;

    const root = document.createElement('section');
    root.id = 'skyreach-world-flight-map';
    root.style.cssText = [
      'position:fixed', 'z-index:12000', 'left:50%', 'top:50%',
      'transform:translate(-50%,-50%)', 'width:min(95vw,1320px)',
      'max-height:90vh', 'overflow:auto', 'display:none',
      'padding:14px 16px 12px', 'border:1px solid #6b879a',
      'border-radius:14px', 'background:rgba(5,16,27,.96)',
      'color:#eaf2f7', 'font:13px/1.4 system-ui,sans-serif',
      'box-shadow:0 20px 70px #000b', 'backdrop-filter:blur(12px)',
    ].join(';');
    root.innerHTML = `
      <div style="display:flex;align-items:center;gap:14px;margin-bottom:10px;flex-wrap:wrap">
        <div style="font-size:15px;font-weight:800;letter-spacing:.09em">WORLD FLIGHT MAP</div>
        <div data-map-status style="opacity:.82;flex:1;min-width:170px">Waiting for flight data…</div>
        <button type="button" data-map-zoom-out style="border:1px solid #6f8798;border-radius:8px;padding:6px 11px;background:#263b4c;color:#f4f8fb;font-weight:700;cursor:pointer">−</button>
        <button type="button" data-map-zoom-in style="border:1px solid #6f8798;border-radius:8px;padding:6px 11px;background:#263b4c;color:#f4f8fb;font-weight:700;cursor:pointer">+</button>
        <button type="button" data-map-weather aria-pressed="false" style="border:1px solid #6f8798;border-radius:8px;padding:6px 11px;background:#263b4c;color:#f4f8fb;font-weight:700;cursor:pointer">Weather: Off</button>
        <button type="button" data-map-close style="border:1px solid #6f8798;border-radius:8px;padding:6px 11px;background:#263b4c;color:#f4f8fb;font-weight:700;cursor:pointer">Hide · N</button>
      </div>
      <canvas data-map-canvas width="1600" height="400" style="display:block;width:100%;height:auto;aspect-ratio:4/1;border:1px solid #456174;border-radius:8px;background:#082237"></canvas>
      <div style="display:flex;gap:18px;align-items:center;flex-wrap:wrap;padding:9px 2px 0;color:#c7d6df;font-size:12px">
        <span><i style="display:inline-block;width:9px;height:9px;border-radius:50%;background:#75d9a4;margin-right:5px"></i>Your aircraft</span>
        <span><i style="display:inline-block;width:9px;height:9px;border-radius:50%;background:#71c9f4;margin-right:5px"></i>AI airborne</span>
        <span><i style="display:inline-block;width:9px;height:9px;border-radius:50%;background:#ffc36d;margin-right:5px"></i>AI on ground</span>
        <span><i style="display:inline-block;width:9px;height:9px;border-radius:50%;background:#eef2f4;margin-right:5px"></i>Airports</span>
        <span><i style="display:inline-block;width:20px;height:3px;background:#f5d56d;margin-right:5px;vertical-align:middle"></i>Flight plan</span>
        <span><i style="display:inline-block;width:9px;height:9px;border-radius:50%;background:#7dbde8;margin-right:5px"></i>Radar-style rain / cloud cover</span>
        <span style="margin-left:auto;opacity:.75">N toggles map · north is up</span>
      </div>`;
    document.body.appendChild(root);
    this.root = root;
    this.canvas = root.querySelector('[data-map-canvas]');
    this.ctx = this.canvas?.getContext('2d');
    this.status = root.querySelector('[data-map-status]');
    this.weatherButton = root.querySelector('[data-map-weather]');
    this.weatherButton?.addEventListener('click', () => {
      this.weatherEnabled = !this.weatherEnabled;
      this.weatherButton.textContent = this.weatherEnabled ? 'Weather: On' : 'Weather: Off';
      this.weatherButton.setAttribute('aria-pressed', String(this.weatherEnabled));
      this.drawAcc = 1;
    });
    root.querySelector('[data-map-close]')?.addEventListener('click', () => this.setVisible(false));
    root.querySelector('[data-map-zoom-in]')?.addEventListener('click', () => this.setZoom(this.zoom * 1.5));
    root.querySelector('[data-map-zoom-out]')?.addEventListener('click', () => this.setZoom(this.zoom / 1.5));
    this.canvas?.addEventListener('wheel', (event) => {
      event.preventDefault();
      this.setZoom(this.zoom * (event.deltaY < 0 ? 1.18 : 1 / 1.18));
    }, { passive: false });
    window.addEventListener('resize', () => { this.drawAcc = 1; });
    window.__skyreachFlightMap = this;
  }

  setVisible(value) {
    this.visible = !!value;
    if (this.root) this.root.style.display = this.visible ? 'block' : 'none';
    if (this.visible) {
      this.buildTerrain();
      this.drawAcc = 1;
    }
  }

  toggle() { this.setVisible(!this.visible); }

  setZoom(value) {
    this.zoom = Math.max(1, Math.min(32, Number(value) || 1));
    this.drawAcc = 1;
  }

  buildTerrain() {
    if (this.terrainReady || !this.ctx) return;
    const w = 240, h = 60;
    const offscreen = document.createElement('canvas');
    offscreen.width = w; offscreen.height = h;
    const ctx = offscreen.getContext('2d');
    const image = ctx.createImageData(w, h);
    for (let py = 0; py < h; py++) {
      const z = WORLD.z0 + (py / (h - 1)) * (WORLD.z1 - WORLD.z0);
      for (let px = 0; px < w; px++) {
        const x = WORLD.x0 + (px / (w - 1)) * (WORLD.x1 - WORLD.x0);
        const elevation = heightAt(x, z);
        const i = (py * w + px) * 4;
        if (elevation < 0) {
          const depth = clamp01(-elevation / 1800);
          image.data[i] = 7 + Math.round(depth * 4);
          image.data[i + 1] = 32 + Math.round(depth * 12);
          image.data[i + 2] = 48 + Math.round(depth * 18);
        } else {
          const color = terrainColor(elevation);
          image.data[i] = color[0]; image.data[i + 1] = color[1]; image.data[i + 2] = color[2];
        }
        image.data[i + 3] = 255;
      }
    }
    ctx.putImageData(image, 0, 0);
    this.terrainCanvas = offscreen;
    this.terrainReady = true;
  }

  point(x, z) {
    const spanX = (WORLD.x1 - WORLD.x0) / this.zoom;
    const spanZ = (WORLD.z1 - WORLD.z0) / this.zoom;
    const left = this.focusX - spanX * 0.5;
    const top = this.focusZ - spanZ * 0.5;
    return {
      x: (x - left) / spanX * this.mapWidth,
      y: (z - top) / spanZ * this.mapHeight,
    };
  }

  drawPlane(x, z, heading, color, size = 5, parked = false) {
    if (!finite(x) || !finite(z)) return;
    const p = this.point(x, z), ctx = this.ctx;
    const angle = (finite(heading) ? heading : 0) * Math.PI / 180;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(angle);
    ctx.fillStyle = color;
    ctx.strokeStyle = '#06131d';
    ctx.lineWidth = 1.15;
    ctx.beginPath();
    ctx.moveTo(0, -size * 1.7);
    ctx.lineTo(size * 0.38, -size * 0.25);
    ctx.lineTo(size * 1.35, size * 0.5);
    ctx.lineTo(size * 1.22, size * 0.78);
    ctx.lineTo(size * 0.25, size * 0.5);
    ctx.lineTo(size * 0.18, size * 1.25);
    ctx.lineTo(size * 0.62, size * 1.58);
    ctx.lineTo(size * 0.58, size * 1.82);
    ctx.lineTo(0, size * 1.55);
    ctx.lineTo(-size * 0.58, size * 1.82);
    ctx.lineTo(-size * 0.62, size * 1.58);
    ctx.lineTo(-size * 0.18, size * 1.25);
    ctx.lineTo(-size * 0.25, size * 0.5);
    ctx.lineTo(-size * 1.22, size * 0.78);
    ctx.lineTo(-size * 1.35, size * 0.5);
    ctx.lineTo(-size * 0.38, -size * 0.25);
    ctx.closePath();
    ctx.fill(); ctx.stroke();
    if (parked) {
      ctx.beginPath(); ctx.arc(0, 0, size * 2.35, 0, Math.PI * 2);
      ctx.strokeStyle = '#ffc36d88'; ctx.lineWidth = 1; ctx.stroke();
    }
    ctx.restore();
  }

  drawAirport(ap) {
    const p = this.point(ap.C?.x ?? ap.x, ap.C?.z ?? ap.z);
    const ctx = this.ctx;
    ctx.save();
    ctx.fillStyle = '#f0f4f6';
    ctx.strokeStyle = '#10202b';
    ctx.lineWidth = 1.7;
    ctx.beginPath(); ctx.arc(p.x, p.y, 3.3, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.font = '10px system-ui,sans-serif';
    ctx.fillStyle = '#eff4f5';
    ctx.shadowColor = '#071522'; ctx.shadowBlur = 3;
    ctx.fillText(ap.id, p.x + 6, p.y - 5);
    ctx.restore();
  }

  drawRoute(player) {
    const route = player?.ap?.route;
    const legs = route?.legs;
    const fm = player?.fm;
    if (!Array.isArray(legs) || !legs.length || !fm?.pos) return;
    const remaining = legs.slice(Math.max(0, Number(route.active) || 0))
      .filter((leg) => finite(leg?.x) && finite(leg?.z));
    if (!remaining.length) return;
    const pts = [{ x: fm.pos.x, z: fm.pos.z }, ...remaining];
    const ctx = this.ctx;
    ctx.save();
    ctx.beginPath();
    pts.forEach((point, index) => {
      const p = this.point(point.x, point.z);
      if (index === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
    });
    ctx.strokeStyle = '#f4d36e';
    ctx.lineWidth = 2.4;
    ctx.setLineDash([9, 5]);
    ctx.shadowColor = '#171006'; ctx.shadowBlur = 4;
    ctx.stroke();
    ctx.setLineDash([]);
    const end = pts[pts.length - 1], p = this.point(end.x, end.z);
    ctx.beginPath(); ctx.arc(p.x, p.y, 5, 0, Math.PI * 2);
    ctx.fillStyle = '#f4d36e'; ctx.fill();
    ctx.restore();
  }

  drawWeatherLayer(weather) {
    const ctx = this.ctx;
    const cells = weather?.cells;
    if (!this.weatherEnabled || !ctx || !Array.isArray(cells)) return;
    const cellSize = 20000;
    const spanX = (WORLD.x1 - WORLD.x0) / this.zoom;
    const spanZ = (WORLD.z1 - WORLD.z0) / this.zoom;
    const xScale = this.mapWidth / spanX;
    const yScale = this.mapHeight / spanZ;
    ctx.save();
    for (const cell of cells) {
      const cover = clamp01(cell.cur?.cover || 0);
      const precip = clamp01(cell.cur?.precip || 0);
      const convective = !!cell.convective;
      const wet = clamp01(cell.surfaceWetness || 0);
      const strength = Math.max(precip, cover * 0.48, wet * 0.35);
      if (strength < 0.12 && !convective) continue;
      let r = 112, g = 173, b = 220;
      if (convective || precip > 0.78) { r = 226; g = 99; b = 104; }
      else if (precip > 0.40) { r = 135; g = 128; b = 214; }
      else if (cover > 0.82) { r = 164; g = 184; b = 205; }
      else if (precip > 0.08) { r = 101; g = 160; b = 213; }
      const alpha = Math.min(0.48, 0.08 + strength * 0.31 + (convective ? 0.12 : 0));
      const wx0 = WORLD.x0 + cell.i * cellSize;
      const wz0 = WORLD.z0 + cell.j * cellSize;
      const center = this.point(wx0 + cellSize * 0.5, wz0 + cellSize * 0.5);
      const radiusX = Math.max(3, cellSize * 0.78 * xScale);
      const radiusY = Math.max(3, cellSize * 0.78 * yScale);
      if (center.x + radiusX < 0 || center.x - radiusX > this.mapWidth
        || center.y + radiusY < 0 || center.y - radiusY > this.mapHeight) continue;
      // Weather is painted as feathered radar/cloud fields, not square cell blocks.
      const gradient = ctx.createRadialGradient(center.x, center.y, 0, center.x, center.y, 1);
      gradient.addColorStop(0, `rgba(${r},${g},${b},${Math.min(0.58, alpha * 1.55).toFixed(3)})`);
      gradient.addColorStop(0.42, `rgba(${r},${g},${b},${alpha.toFixed(3)})`);
      gradient.addColorStop(1, `rgba(${r},${g},${b},0)`);
      ctx.save();
      ctx.translate(center.x, center.y);
      ctx.scale(radiusX, radiusY);
      ctx.fillStyle = gradient;
      ctx.beginPath(); ctx.arc(0, 0, 1, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    // Severe systems receive softly outlined footprints so the regional layer
    // distinguishes a supercell or tropical cyclone from ordinary rain cells.
    for (const storm of weather.convectiveCells || []) {
      const p = this.point(storm.x, storm.z);
      const radiusX = 19000 * xScale, radiusY = 19000 * yScale;
      ctx.beginPath(); ctx.ellipse(p.x, p.y, radiusX, radiusY, 0, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255,126,104,${0.36 * clamp01(storm.fade || 0)})`;
      ctx.lineWidth = 2; ctx.setLineDash([5, 5]); ctx.stroke(); ctx.setLineDash([]);
    }
    for (const hurricane of weather.hurricanes || []) {
      const p = this.point(hurricane.x, hurricane.z);
      const rx = Math.max(8, hurricane.radius * xScale), ry = Math.max(8, hurricane.radius * yScale);
      ctx.beginPath(); ctx.ellipse(p.x, p.y, rx, ry, 0, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255,139,116,${0.54 * clamp01(hurricane.fade || 0)})`;
      ctx.lineWidth = 2.2; ctx.stroke();
      ctx.beginPath(); ctx.ellipse(p.x, p.y, rx * 0.24, ry * 0.24, 0, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(244,226,190,${0.6 * clamp01(hurricane.fade || 0)})`;
      ctx.lineWidth = 1.5; ctx.stroke();
    }
    ctx.restore();
  }

  draw(G) {
    const ctx = this.ctx;
    if (!ctx || !this.terrainCanvas) return;
    const drive = typeof window !== 'undefined' ? window.__skyreachCityDrive : null;
    const player = G?.player;
    const focus = drive?.active ? drive : player?.fm?.pos;
    if (this.zoom <= 1.001) {
      this.focusX = (WORLD.x0 + WORLD.x1) * 0.5;
      this.focusZ = (WORLD.z0 + WORLD.z1) * 0.5;
    } else if (finite(focus?.x) && finite(focus?.z)) {
      this.focusX = focus.x;
      this.focusZ = focus.z;
    }
    ctx.clearRect(0, 0, this.mapWidth, this.mapHeight);
    const worldW = WORLD.x1 - WORLD.x0, worldH = WORLD.z1 - WORLD.z0;
    const sourceX = Math.max(0, Math.min(240, (this.focusX - worldW / this.zoom * 0.5 - WORLD.x0) / worldW * 240));
    const sourceY = Math.max(0, Math.min(60, (this.focusZ - worldH / this.zoom * 0.5 - WORLD.z0) / worldH * 60));
    const sourceW = Math.min(240 - sourceX, 240 / this.zoom);
    const sourceH = Math.min(60 - sourceY, 60 / this.zoom);
    if (sourceW > 0 && sourceH > 0) ctx.drawImage(this.terrainCanvas, sourceX, sourceY, sourceW, sourceH, 0, 0, this.mapWidth, this.mapHeight);
    const weather = G?.weather || (typeof window !== 'undefined' ? window.__skyreachWeatherSystem : null);
    this.drawWeatherLayer(weather);

    // Subtle graticule helps estimate position across the entire playable world.
    ctx.save();
    ctx.strokeStyle = '#d6e8ef18'; ctx.lineWidth = 1;
    for (let i = 1; i < 8; i++) {
      const x = this.mapWidth * i / 8;
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, this.mapHeight); ctx.stroke();
    }
    for (let i = 1; i < 4; i++) {
      const y = this.mapHeight * i / 4;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(this.mapWidth, y); ctx.stroke();
    }
    ctx.restore();

    for (const city of CITIES) {
      const p = this.point(city.x, city.z);
      ctx.beginPath(); ctx.arc(p.x, p.y, city.tier === 3 ? 2.2 : 1.2, 0, Math.PI * 2);
      ctx.fillStyle = '#d6e3c8a8'; ctx.fill();
    }
    for (const airport of AIRPORTS) this.drawAirport(airport);

    const player = G?.player;
    this.drawRoute(player);
    const flights = G?.traffic?.flights || [];
    let airborne = 0, onGround = 0;
    for (const f of flights) {
      if (!f || f.dead || !finite(f.x) || !finite(f.z)) continue;
      const parked = f.state === 'parked' || f.onGround;
      if (parked) onGround++; else airborne++;
      this.drawPlane(f.x, f.z, f.hdg, parked ? '#ffc36d' : '#71c9f4', 3.2, parked);
    }
    if (player?.fm?.pos) {
      this.drawPlane(player.fm.pos.x, player.fm.pos.z, player.fm.heading, '#75e0a4', 6.1, false);
    }
    if (drive?.active) this.drawPlane(drive.x, drive.z, drive.heading, '#ffb36b', 5.2, false);

    const route = player?.ap?.route;
    const destination = route?.dest || player?.dest?.id || 'NO ACTIVE ROUTE';
    const title = player ? `${player.callsign || 'PLAYER'} · ${player.typeId || ''} · DEST ${destination}` : 'No player aircraft selected';
    this.lastSummary = `AI ${flights.length} · ${airborne} airborne · ${onGround} ground · ${title}`;
    if (this.status) this.status.textContent = this.lastSummary;
  }

  update(G, dt = 0) {
    if (!this.visible) return;
    this.drawAcc += Math.max(0, dt || 0);
    if (this.drawAcc < 0.22) return;
    this.drawAcc = 0;
    this.draw(G || (typeof window !== 'undefined' ? window.G : null));
  }

  dispose() {
    if (typeof window !== 'undefined' && window.__skyreachFlightMap === this) {
      delete window.__skyreachFlightMap;
    }
    this.root?.remove();
  }
}
