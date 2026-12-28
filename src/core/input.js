// Keyboard + gamepad input with smoothed axes.
import { clamp, approach } from './math.js';
import { Joysticks } from './joystick.js';

export class Input {
  constructor() {
    this.keys = new Set();
    this.pressed = [];
    this.axes = { pitch: 0, roll: 0, yaw: 0 };
    this.gp = null;
    this.joy = new Joysticks();
    this.blocked = false;
    this.mobile = null; // set by MobileControls
    addEventListener('keydown', (e) => {
      if (this.blocked || globalThis.__skyreachCityDriving
        || e.target?.tagName === 'INPUT' || e.target?.tagName === 'SELECT' || e.target?.tagName === 'TEXTAREA') return;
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
    if (globalThis.__skyreachCityDriving) {
      this.keys.clear();
      this.pressed.length = 0;
      this.axes.pitch = this.axes.roll = this.axes.yaw = 0;
      this.kbd = { pitch: false, roll: false, yaw: false };
      return this.axes;
    }
    const k = this;
    // W/S pitch (W = nose down, S = nose up), A/D roll, Q/E or Left/Right arrows rudder + nose wheel.
    // Up/Down arrows are the thrust levers (handled in main.js). Numpad kept as an alternative.
    const tgtP = (k.down('KeyS', 'Numpad2') ? 1 : 0) - (k.down('KeyW', 'Numpad8') ? 1 : 0);
    const tgtR = (k.down('KeyD', 'Numpad6') ? 1 : 0) - (k.down('KeyA', 'Numpad4') ? 1 : 0);
    // Shift + arrows move the pilot's head in the cockpit view, so they don't steer then
    const head = this.headMode && k.down('ShiftLeft', 'ShiftRight');
    const tgtY = (k.down('KeyE', 'NumpadEnter') || (!head && k.down('ArrowRight')) ? 1 : 0) - (k.down('KeyQ', 'Numpad0') || (!head && k.down('ArrowLeft')) ? 1 : 0);
    const rate = 3.2, ret = 4.5;
    const ax = this.axes;
    ax.pitch = approach(ax.pitch, tgtP, (tgtP ? rate : ret), dt);
    ax.roll = approach(ax.roll, tgtR, (tgtR ? rate : ret), dt);
    ax.yaw = approach(ax.yaw, tgtY, (tgtY ? rate : ret), dt);
    this.kbd = { pitch: !!tgtP, roll: !!tgtR, yaw: !!tgtY };
    // joystick / HOTAS / gamepad (see joystick.js); keyboard always wins while a key is held
    this.joy.update(dt);
    const J = this.joy.state;
    if (J.pitch !== undefined && !this.kbd.pitch) ax.pitch = J.pitch;
    if (J.roll !== undefined && !this.kbd.roll) ax.roll = J.roll;
    if (J.yaw !== undefined && !this.kbd.yaw) ax.yaw = J.yaw;

    // Mobile on-screen sticks (same priority as joystick: keyboard wins while held)
    const M = this.mobile;
    if (M && this.mobileControls?.enabled) {
      if (!this.kbd.pitch && Math.abs(M.pitch) > 0.01) ax.pitch = M.pitch;
      if (!this.kbd.roll && Math.abs(M.roll) > 0.01) ax.roll = M.roll;
      if (!this.kbd.yaw && Math.abs(M.yaw) > 0.01) ax.yaw = M.yaw;
    }

    this.gp = this.joy.pads[0] || null;
    return ax;
  }
}
