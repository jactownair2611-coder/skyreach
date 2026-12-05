// Joystick / HOTAS / gamepad support through the browser Gamepad API.
// - Reads every connected device (a HOTAS often shows up as separate stick, throttle and pedal devices).
// - Every flight axis and command can be bound to any device axis or button ("move or press to assign").
// - Per-axis invert, deadzone and sensitivity curve; settings are saved in localStorage per device name.
// - Safety: an axis only drives the aircraft after it has moved away from its resting value once,
//   so a device that rests off-centre can never deflect a control on its own.
import { clamp } from './math.js';

const STORE = 'skyreach.joystick.v1';

export const AXIS_ACTIONS = [
  { id: 'roll', name: 'Roll (ailerons)', centred: true },
  { id: 'pitch', name: 'Pitch (elevator)', centred: true },
  { id: 'yaw', name: 'Rudder / nose wheel', centred: true },
  { id: 'throttle', name: 'Throttle', centred: false },
  { id: 'brakeL', name: 'Left toe brake', centred: false },
  { id: 'brakeR', name: 'Right toe brake', centred: false },
  { id: 'tiller', name: 'Tiller (nose wheel only)', centred: true },
];
export const BUTTON_ACTIONS = [
  { id: 'apDisc', name: 'Autopilot disconnect' },
  { id: 'apToggle', name: 'Autopilot on / off' },
  { id: 'atToggle', name: 'Autothrust on / off' },
  { id: 'toga', name: 'TOGA' },
  { id: 'brakes', name: 'Brakes (hold)' },
  { id: 'park', name: 'Parking brake' },
  { id: 'reverse', name: 'Reverse thrust (hold)' },
  { id: 'gear', name: 'Landing gear' },
  { id: 'flapsDn', name: 'Flaps down' },
  { id: 'flapsUp', name: 'Flaps up' },
  { id: 'spdbrk', name: 'Speedbrake' },
  { id: 'armSpl', name: 'Arm ground spoilers' },
  { id: 'trimDn', name: 'Pitch trim nose down (hold)' },
  { id: 'trimUp', name: 'Pitch trim nose up (hold)' },
  { id: 'view', name: 'Next camera view' },
  { id: 'atc', name: 'ATC menu' },
  { id: 'lookU', name: 'Look up (hold)' },
  { id: 'lookD', name: 'Look down (hold)' },
  { id: 'lookL', name: 'Look left (hold)' },
  { id: 'lookR', name: 'Look right (hold)' },
];

// binding: { dev: device name (gamepad.id), axis: n } | { dev, button: n } | { dev, hat: axisIndex, dir: 'U'|'D'|'L'|'R' }
function defaultsFor(pads) {
  const ax = {}, bt = {};
  const sticks = pads.filter((p) => p.mapping !== 'standard');
  const pads2 = pads.filter((p) => p.mapping === 'standard');
  const stick = sticks.find((p) => /stick|hotas|joystick|flight|t\.?16000|x52|x56|extreme|warthog|vkb|virpil|logitech/i.test(p.id) && !/throttle|pedal|rudder/i.test(p.id)) || sticks[0];
  const thr = sticks.find((p) => /throttle|twcs|tca q|quadrant/i.test(p.id) && p !== stick);
  const ped = sticks.find((p) => /pedal|rudder|tfrp|tpr/i.test(p.id) && p !== stick);
  if (stick) {
    const n = stick.axes.length;
    ax.roll = { dev: stick.id, axis: 0 };
    ax.pitch = { dev: stick.id, axis: 1 };
    // most flight sticks: twist = axis 5 (RZ); throttle on the base = axis 2 (or 6); hat = axis 9
    if (!ped) ax.yaw = { dev: stick.id, axis: n > 5 ? 5 : n > 3 ? 3 : 2 };
    if (!thr && n > 2) ax.throttle = { dev: stick.id, axis: 2, invert: false };
    if (n > 9) { bt.lookU = { dev: stick.id, hat: 9, dir: 'U' }; bt.lookD = { dev: stick.id, hat: 9, dir: 'D' }; bt.lookL = { dev: stick.id, hat: 9, dir: 'L' }; bt.lookR = { dev: stick.id, hat: 9, dir: 'R' }; }
    bt.apDisc = { dev: stick.id, button: 0 };
    bt.brakes = { dev: stick.id, button: 1 };
    bt.gear = { dev: stick.id, button: 2 };
    bt.view = { dev: stick.id, button: 3 };
  }
  if (thr) {
    ax.throttle = { dev: thr.id, axis: 2 };
    bt.flapsDn = { dev: thr.id, button: 0 }; bt.flapsUp = { dev: thr.id, button: 1 };
  }
  if (ped) {
    ax.yaw = { dev: ped.id, axis: 5 < ped.axes.length ? 5 : 2 };
    if (ped.axes.length > 1) { ax.brakeL = { dev: ped.id, axis: 0 }; ax.brakeR = { dev: ped.id, axis: 1 }; }
  }
  if (!stick && pads2[0]) {
    // standard gamepad (Xbox / PlayStation layout)
    const g = pads2[0].id;
    ax.roll = { dev: g, axis: 0 }; ax.pitch = { dev: g, axis: 1 }; ax.yaw = { dev: g, axis: 2 };
    bt.apDisc = { dev: g, button: 0 }; bt.brakes = { dev: g, button: 1 }; bt.gear = { dev: g, button: 3 }; bt.view = { dev: g, button: 2 };
    bt.flapsUp = { dev: g, button: 4 }; bt.flapsDn = { dev: g, button: 5 };
    bt.lookU = { dev: g, button: 12 }; bt.lookD = { dev: g, button: 13 }; bt.lookL = { dev: g, button: 14 }; bt.lookR = { dev: g, button: 15 };
  }
  for (const k of Object.keys(ax)) ax[k] = { invert: false, dead: AXIS_ACTIONS.find((a) => a.id === k).centred ? 0.06 : 0.02, curve: k === 'roll' || k === 'pitch' || k === 'yaw' ? 1.6 : 1, ...ax[k] };
  return { axes: ax, buttons: bt };
}

// decode a POV hat reported as one axis (-1 = up, then clockwise in 2/7 steps, ~1.29 = centred)
function hatDirs(v) {
  if (v === undefined || v > 1.05 || v < -1.05) return '';
  const idx = Math.round((v + 1) / (2 / 7)); // 0..7  U, UR, R, DR, D, DL, L, UL
  return ['U', 'UR', 'R', 'DR', 'D', 'DL', 'L', 'UL'][clamp(idx, 0, 7)] || '';
}

export class Joysticks {
  constructor() {
    this.cfg = null; this.devKey = '';
    this.state = {}; // live values per action
    this.held = {}; this.prevHeld = {};
    this.events = [];
    this.rest = new Map(); this.live = new Map();
    this.assign = null; // { kind: 'axis'|'button', id, base: snapshot }
    this.pads = [];
    try { this.saved = JSON.parse(localStorage.getItem(STORE) || '{}'); } catch { this.saved = {}; }
    addEventListener('gamepadconnected', (e) => { this.lastConnected = e.gamepad.id; this.onChange?.(); });
    addEventListener('gamepaddisconnected', () => this.onChange?.());
  }
  save() {
    if (!this.devKey) return;
    this.saved[this.devKey] = this.cfg;
    try { localStorage.setItem(STORE, JSON.stringify(this.saved)); } catch { /* storage unavailable */ }
  }
  resetDefaults() { this.cfg = defaultsFor(this.pads); this.live.clear(); this.save(); }
  pad(dev) { return this.pads.find((p) => p.id === dev); }
  raw(b) {
    const p = b && this.pad(b.dev); if (!p) return undefined;
    if (b.axis !== undefined) return p.axes[b.axis];
    if (b.button !== undefined) { const x = p.buttons[b.button]; return x ? (x.pressed ? 1 : x.value || 0) : undefined; }
    if (b.hat !== undefined) return hatDirs(p.axes[b.hat]).includes(b.dir) ? 1 : 0;
  }
  describe(b) {
    if (!b) return 'not set';
    const p = this.pad(b.dev); const devName = (b.dev || '').replace(/\s*\(.*?\)\s*/g, ' ').trim().slice(0, 28) || 'device';
    const s = b.axis !== undefined ? `Axis ${b.axis}` : b.button !== undefined ? `Button ${b.button + 1}` : `Hat ${b.dir}`;
    return `${s} - ${devName}${p ? '' : ' (not connected)'}`;
  }
  startAssign(kind, id) {
    const snap = this.pads.map((p) => ({ id: p.id, axes: [...p.axes], buttons: p.buttons.map((b) => b.pressed) }));
    this.assign = { kind, id, base: snap, t: performance.now() };
  }
  cancelAssign() { this.assign = null; }
  clearBinding(kind, id) { if (kind === 'axis') delete this.cfg.axes[id]; else delete this.cfg.buttons[id]; this.save(); }

  update(dt) {
    const all = navigator.getGamepads ? [...navigator.getGamepads()] : [];
    this.pads = all.filter((p) => p && p.connected);
    const key = this.pads.map((p) => p.id).sort().join('|');
    if (key !== this.devKey) {
      this.devKey = key;
      this.cfg = key ? (this.saved[key] || defaultsFor(this.pads)) : null;
      this.rest.clear(); this.live.clear();
      this.onChange?.();
    }
    this.state = {}; this.events = [];
    if (!this.cfg) { this.held = {}; return; }
    // assignment capture
    if (this.assign) {
      const A = this.assign;
      for (const p of this.pads) {
        const b0 = A.base.find((x) => x.id === p.id); if (!b0) continue;
        if (A.kind === 'axis') {
          for (let i = 0; i < p.axes.length; i++) {
            if (Math.abs(p.axes[i] - b0.axes[i]) > 0.5 && Math.abs(p.axes[i]) <= 1.01) {
              const prev = this.cfg.axes[A.id] || {};
              const centred = AXIS_ACTIONS.find((a) => a.id === A.id).centred;
              this.cfg.axes[A.id] = { invert: prev.invert || false, dead: prev.dead ?? (centred ? 0.06 : 0.02), curve: prev.curve ?? (centred && A.id !== 'tiller' ? 1.6 : 1), dev: p.id, axis: i };
              this.live.set(p.id + ':' + i, true);
              this.assign = null; this.save(); this.onChange?.(); return;
            }
          }
        } else {
          for (let i = 0; i < p.buttons.length; i++) if (p.buttons[i].pressed && !b0.buttons[i]) {
            this.cfg.buttons[A.id] = { dev: p.id, button: i }; this.assign = null; this.save(); this.onChange?.(); return;
          }
          // hat switches reported as an axis
          for (let i = 0; i < p.axes.length; i++) {
            const d = hatDirs(p.axes[i]), d0 = hatDirs(b0.axes[i]);
            if (d && !d0 && d.length === 1 && Math.abs(b0.axes[i]) > 1.05) { this.cfg.buttons[A.id] = { dev: p.id, hat: i, dir: d }; this.assign = null; this.save(); this.onChange?.(); return; }
          }
        }
      }
      return; // controls are frozen while assigning
    }
    // axes
    for (const a of AXIS_ACTIONS) {
      const b = this.cfg.axes[a.id]; if (!b) continue;
      const p = this.pad(b.dev); if (!p || p.axes[b.axis] === undefined) continue;
      let v = p.axes[b.axis];
      const k = b.dev + ':' + b.axis;
      if (!this.rest.has(k)) this.rest.set(k, v);
      if (!this.live.get(k)) { if (Math.abs(v - this.rest.get(k)) > 0.2) this.live.set(k, true); else continue; }
      if (b.invert) v = -v;
      if (a.centred) {
        const dz = b.dead ?? 0.06;
        const m = Math.abs(v) < dz ? 0 : (Math.abs(v) - dz) / (1 - dz);
        v = Math.sign(v) * Math.pow(clamp(m, 0, 1), b.curve ?? 1);
      } else {
        // lever: -1 (forward / pushed) .. +1 (back) -> 1 .. 0 for throttle; brakes 0 .. 1 when pressed
        v = a.id === 'throttle' ? (1 - v) / 2 : (v + 1) / 2;
        const dz = b.dead ?? 0.02;
        v = clamp((v - dz) / (1 - 2 * dz), 0, 1);
      }
      this.state[a.id] = v;
    }
    // buttons
    this.prevHeld = this.held; this.held = {};
    for (const a of BUTTON_ACTIONS) {
      const b = this.cfg.buttons[a.id]; if (!b) continue;
      const v = this.raw(b);
      if (v !== undefined && v > 0.5) { this.held[a.id] = true; if (!this.prevHeld[a.id]) this.events.push(a.id); }
    }
  }
}
