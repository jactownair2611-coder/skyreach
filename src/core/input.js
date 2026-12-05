// Keyboard + gamepad input with smoothed axes.
import { clamp, approach } from './math.js';

export class Input {
  constructor() {
    this.keys = new Set();
    this.pressed = [];
    this.axes = { pitch: 0, roll: 0, yaw: 0 };
    this.gp = null;
    this.blocked = false;
    addEventListener('keydown', (e) => {
      if (this.blocked || e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA') return;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ', 'Tab', 'PageUp', 'PageDown', 'Home', 'End'].includes(e.key) || e.code.startsWith('Numpad')) e.preventDefault();
      if (!e.repeat) this.pressed.push({ code: e.code, key: e.key, shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey, alt: e.altKey });
      this.keys.add(e.code);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
  }
  down(...codes) { return codes.some((c) => this.keys.has(c)); }
  takePressed() { const p = this.pressed; this.pressed = []; return p; }
  update(dt) {
    const k = this;
    // W/S pitch (W = nose down, S = nose up), A/D roll, Q/E or Left/Right arrows rudder + nose wheel.
    // Up/Down arrows are the thrust levers (handled in main.js). Numpad kept as an alternative.
    const tgtP = (k.down('KeyS', 'Numpad2') ? 1 : 0) - (k.down('KeyW', 'Numpad8') ? 1 : 0);
    const tgtR = (k.down('KeyD', 'Numpad6') ? 1 : 0) - (k.down('KeyA', 'Numpad4') ? 1 : 0);
    const tgtY = (k.down('KeyE', 'ArrowRight', 'NumpadEnter') ? 1 : 0) - (k.down('KeyQ', 'ArrowLeft', 'Numpad0') ? 1 : 0);
    const rate = 3.2, ret = 4.5;
    const ax = this.axes;
    ax.pitch = approach(ax.pitch, tgtP, (tgtP ? rate : ret), dt);
    ax.roll = approach(ax.roll, tgtR, (tgtR ? rate : ret), dt);
    ax.yaw = approach(ax.yaw, tgtY, (tgtY ? rate : ret), dt);
    this.kbd = { pitch: !!tgtP, roll: !!tgtR, yaw: !!tgtY };
    // gamepad / joystick: calibrated against its resting position so a controller, wheel or headset
    // that reports a non-centred axis at rest can never push the controls on its own.
    // An axis only becomes live after it has been moved clearly away from rest; keyboard always wins.
    this.gp = null;
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) if (p && p.connected && p.axes && p.axes.length >= 2) { this.gp = p; break; }
    if (this.gp) {
      const id = this.gp.id + this.gp.index;
      if (this.gpCal?.id !== id) this.gpCal = { id, rest: [...this.gp.axes], live: this.gp.axes.map(() => false) };
      const cal = this.gpCal, a = this.gp.axes;
      const val = (i) => {
        if (i >= a.length) return null;
        const d = a[i] - cal.rest[i];
        if (!cal.live[i] && Math.abs(d) > 0.35) cal.live[i] = true;
        if (!cal.live[i]) return null;
        const v = Math.abs(a[i]) < 0.12 ? 0 : a[i];
        return clamp(v, -1, 1);
      };
      const gPitch = val(1), gRoll = val(0), gYaw = this.gp.mapping === 'standard' ? null : val(2);
      if (gPitch !== null && !this.kbd.pitch) ax.pitch = gPitch;
      if (gRoll !== null && !this.kbd.roll) ax.roll = gRoll;
      if (gYaw !== null && !this.kbd.yaw) ax.yaw = gYaw;
      this.gpThrottle = this.gp.mapping === 'standard' ? null : val(3);
    } else { this.gpCal = null; this.gpThrottle = null; }
    return ax;
  }
}
