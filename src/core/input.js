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
    const tgtP = (k.down('ArrowDown', 'Numpad2') ? 1 : 0) - (k.down('ArrowUp', 'Numpad8') ? 1 : 0);
    const tgtR = (k.down('ArrowRight', 'Numpad6') ? 1 : 0) - (k.down('ArrowLeft', 'Numpad4') ? 1 : 0);
    const tgtY = (k.down('KeyX', 'NumpadEnter') ? 1 : 0) - (k.down('KeyZ', 'Numpad0') ? 1 : 0);
    const rate = 2.2, ret = 3.0;
    const ax = this.axes;
    ax.pitch = approach(ax.pitch, tgtP, (tgtP ? rate : ret), dt);
    ax.roll = approach(ax.roll, tgtR, (tgtR ? rate : ret), dt);
    ax.yaw = approach(ax.yaw, tgtY, (tgtY ? rate : ret), dt);
    // gamepad
    this.gp = null;
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) if (p && p.connected) { this.gp = p; break; }
    if (this.gp) {
      const a = this.gp.axes, dz = (v) => (Math.abs(v) < 0.08 ? 0 : v);
      if (dz(a[1])) ax.pitch = clamp(dz(a[1]), -1, 1);
      if (dz(a[0])) ax.roll = clamp(dz(a[0]), -1, 1);
      if (a.length > 2 && dz(a[2])) ax.yaw = clamp(dz(a[2]), -1, 1);
    }
    return ax;
  }
}
