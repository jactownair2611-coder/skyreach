// On-screen mobile flight controls: dual sticks + compact action buttons.
import { clamp } from '../core/math.js';

const STORE = 'skyreach.mobileControls.v1';

function isTouchDevice() {
  return (('ontouchstart' in window) || navigator.maxTouchPoints > 0 || navigator.msMaxTouchPoints > 0);
}

function preferMobileByDefault() {
  try {
    const saved = localStorage.getItem(STORE);
    if (saved) {
      const j = JSON.parse(saved);
      if (typeof j.enabled === 'boolean') return j.enabled;
    }
  } catch { /* ignore */ }
  return isTouchDevice() && Math.min(innerWidth, innerHeight) < 900;
}

export class MobileControls {
  constructor(input, hooks = {}) {
    this.input = input;
    this.hooks = hooks;
    this.enabled = preferMobileByDefault();
    this.state = {
      pitch: 0, roll: 0, yaw: 0,
      throttle: undefined,
      brakes: 0,
      events: [],
    };
    this._active = new Map();
    this._throttle = 0.25;
    this._build();
    this.setEnabled(this.enabled, true);
    input.mobile = this.state;
    input.mobileControls = this;
  }

  _build() {
    const root = document.createElement('div');
    root.id = 'mobileControls';
    root.className = 'mctl hidden';
    // Primary row: only the essentials so the view stays clear
    root.innerHTML = `
      <div class="mctl-stick mctl-left" data-zone="stickL">
        <div class="mctl-base"><div class="mctl-knob" data-knob="L"></div></div>
      </div>
      <div class="mctl-stick mctl-right" data-zone="stickR">
        <div class="mctl-base"><div class="mctl-knob" data-knob="R"></div></div>
      </div>
      <div class="mctl-actions" id="mctlActions">
        <button type="button" data-act="brakes" class="mctl-hold">Brake</button>
        <button type="button" data-act="gear">Gear</button>
        <button type="button" data-act="flapsDn">Flaps−</button>
        <button type="button" data-act="flapsUp">Flaps+</button>
        <button type="button" data-act="view">View</button>
        <button type="button" data-act="more">More</button>
      </div>
      <div class="mctl-more hidden" id="mctlMore">
        <button type="button" data-act="spdbrk">Spoiler</button>
        <button type="button" data-act="apToggle">A/P</button>
        <button type="button" data-act="atToggle">A/T</button>
        <button type="button" data-act="park">Park</button>
        <button type="button" data-act="toga">TOGA</button>
        <button type="button" data-act="reverse" class="mctl-hold">Rev</button>
        <button type="button" data-act="trimUp">Trim↑</button>
        <button type="button" data-act="trimDn">Trim↓</button>
        <button type="button" data-act="atc">ATC</button>
        <button type="button" data-act="ground">Gnd</button>
        <button type="button" data-act="pause">Menu</button>
        <button type="button" data-act="help">Help</button>
        <button type="button" data-act="desktop">Desktop</button>
      </div>
    `;
    document.body.appendChild(root);
    this.el = root;
    this.knobL = root.querySelector('[data-knob="L"]');
    this.knobR = root.querySelector('[data-knob="R"]');
    this.more = root.querySelector('#mctlMore');

    const tog = document.createElement('button');
    tog.id = 'mctlToggle';
    tog.type = 'button';
    tog.title = 'Toggle mobile controls';
    tog.textContent = '📱';
    document.body.appendChild(tog);
    this.toggleBtn = tog;
    tog.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.setEnabled(!this.enabled);
    });

    root.querySelectorAll('[data-zone]').forEach((zone) => {
      zone.addEventListener('pointerdown', (e) => this._onStickDown(e, zone), { passive: false });
    });
    addEventListener('pointermove', (e) => this._onStickMove(e), { passive: false });
    addEventListener('pointerup', (e) => this._onStickUp(e));
    addEventListener('pointercancel', (e) => this._onStickUp(e));

    root.addEventListener('pointerdown', (e) => {
      const btn = e.target.closest('[data-act]');
      if (!btn || !this.enabled) return;
      e.preventDefault();
      e.stopPropagation();
      const act = btn.dataset.act;
      if (act === 'more') {
        this.more.classList.toggle('hidden');
        return;
      }
      if (act === 'desktop') {
        this.setEnabled(false);
        return;
      }
      if (btn.classList.contains('mctl-hold') || act === 'trimUp' || act === 'trimDn') {
        btn.classList.add('on');
        this._hold(act, true);
        const up = () => {
          btn.classList.remove('on');
          this._hold(act, false);
          btn.removeEventListener('pointerup', up);
          btn.removeEventListener('pointercancel', up);
          btn.removeEventListener('pointerleave', up);
        };
        btn.addEventListener('pointerup', up);
        btn.addEventListener('pointercancel', up);
        btn.addEventListener('pointerleave', up);
        return;
      }
      this._fire(act);
      btn.classList.add('flash');
      setTimeout(() => btn.classList.remove('flash'), 120);
    });

    root.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
  }

  _fire(act) {
    this.state.events.push(act);
    this.hooks.onEvent?.(act);
  }

  _hold(act, on) {
    if (act === 'brakes') this.state.brakes = on ? 1 : 0;
    if (act === 'reverse') this.state.reverse = !!on;
    if (act === 'trimUp') this.state.trimUp = !!on;
    if (act === 'trimDn') this.state.trimDn = !!on;
  }

  _onStickDown(e, zone) {
    if (!this.enabled) return;
    e.preventDefault();
    e.stopPropagation();
    zone.setPointerCapture?.(e.pointerId);
    const rect = zone.querySelector('.mctl-base').getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    this._active.set(e.pointerId, {
      zone: zone.dataset.zone,
      cx, cy,
      r: Math.min(rect.width, rect.height) * 0.42,
      el: zone,
    });
    zone.classList.add('active');
    this._applyStick(e.pointerId, e.clientX, e.clientY);
  }

  _onStickMove(e) {
    if (!this._active.has(e.pointerId)) return;
    e.preventDefault();
    this._applyStick(e.pointerId, e.clientX, e.clientY);
  }

  _onStickUp(e) {
    const a = this._active.get(e.pointerId);
    if (!a) return;
    this._active.delete(e.pointerId);
    a.el.classList.remove('active');
    if (a.zone === 'stickL') {
      this.state.pitch = 0;
      this.state.roll = 0;
      this._setKnob(this.knobL, 0, 0);
    } else if (a.zone === 'stickR') {
      this.state.yaw = 0;
      this._setKnob(this.knobR, 0, 1 - 2 * this._throttle);
    }
  }

  _applyStick(pid, x, y) {
    const a = this._active.get(pid);
    if (!a) return;
    let dx = (x - a.cx) / a.r;
    let dy = (y - a.cy) / a.r;
    const mag = Math.hypot(dx, dy);
    if (mag > 1) { dx /= mag; dy /= mag; }
    if (a.zone === 'stickL') {
      this.state.roll = clamp(dx, -1, 1);
      this.state.pitch = clamp(dy, -1, 1);
      this._setKnob(this.knobL, dx, dy);
    } else {
      this.state.yaw = clamp(dx, -1, 1);
      this._throttle = clamp((1 - dy) / 2, 0, 1);
      this.state.throttle = this._throttle;
      this._setKnob(this.knobR, dx, dy);
    }
  }

  _setKnob(el, nx, ny) {
    el.style.transform = `translate(calc(-50% + ${nx * 42}%), calc(-50% + ${ny * 42}%))`;
  }

  setEnabled(on, silent = false) {
    this.enabled = !!on;
    this.el.classList.toggle('hidden', !this.enabled);
    this.toggleBtn.classList.toggle('on', this.enabled);
    this.toggleBtn.textContent = this.enabled ? '📱 ON' : '📱';
    document.body.classList.toggle('mobile-controls-on', this.enabled);
    if (!this.enabled) {
      this.state.pitch = this.state.roll = this.state.yaw = 0;
      this.state.throttle = undefined;
      this.state.brakes = 0;
      this.state.reverse = false;
      this._active.clear();
      this.more?.classList.add('hidden');
    } else {
      this._setKnob(this.knobR, 0, 1 - 2 * this._throttle);
      this.state.throttle = this._throttle;
    }
    try { localStorage.setItem(STORE, JSON.stringify({ enabled: this.enabled })); } catch { /* */ }
    if (!silent) this.hooks.onToggle?.(this.enabled);
  }

  drainEvents(joy) {
    if (!this.enabled) return;
    for (const a of this.state.events) joy.events.push(a);
    this.state.events.length = 0;
    const H = joy.held;
    if (this.state.trimUp) H.trimUp = true;
    if (this.state.trimDn) H.trimDn = true;
    if (this.state.reverse) H.reverse = true;
    if (this.state.brakes) H.brakes = true;
  }

  showDuringFlight(show) {
    this.el.classList.toggle('flight-hidden', !show);
  }
}
