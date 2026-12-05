// Joystick / HOTAS setup screen: shows connected devices with live axes and buttons,
// and lets the player bind any axis or button to each flight control by moving / pressing it.
import { AXIS_ACTIONS, BUTTON_ACTIONS } from '../core/joystick.js';

const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export class JoystickPanel {
  constructor(joy) {
    this.joy = joy;
    this.el = document.createElement('div');
    this.el.id = 'joyPanel';
    this.el.className = 'panel hidden';
    document.body.appendChild(this.el);
    joy.onChange = () => { if (this.open) this.render(); };
    addEventListener('keydown', (e) => { if (this.open && e.code === 'Escape') { e.stopImmediatePropagation(); e.preventDefault(); if (this.joy.assign) { this.joy.cancelAssign(); this.render(); } else this.toggle(false); } }, true);
    this.el.addEventListener('click', (e) => this.onClick(e));
    this.el.addEventListener('input', (e) => this.onInput(e));
  }
  get open() { return !this.el.classList.contains('hidden'); }
  toggle(force) {
    const show = force ?? !this.open;
    this.el.classList.toggle('hidden', !show);
    if (show) { this.render(); this.loop(); }
    else this.joy.cancelAssign();
  }
  loop() {
    if (!this.open) return;
    // the game loop keeps polling the devices; here we only refresh live readouts
    const pads = this.joy.pads;
    const sig = pads.map((p) => p.id + p.axes.length).join('|') + (this.joy.assign ? this.joy.assign.id : '');
    if (sig !== this.sig) this.render();
    this.el.querySelectorAll('[data-raw]').forEach((n) => {
      const [pi, ai] = n.dataset.raw.split(':').map(Number); const v = pads[pi]?.axes[ai];
      if (v !== undefined) { n.style.left = `${((Math.max(-1, Math.min(1, v)) + 1) / 2) * 100}%`; n.parentElement.title = v.toFixed(3); }
    });
    this.el.querySelectorAll('[data-rawb]').forEach((n) => {
      const [pi, bi] = n.dataset.rawb.split(':').map(Number); const b = pads[pi]?.buttons[bi];
      n.classList.toggle('on', !!(b && b.pressed));
    });
    this.el.querySelectorAll('[data-live]').forEach((n) => {
      const id = n.dataset.live, a = AXIS_ACTIONS.find((x) => x.id === id), v = this.joy.state[id];
      if (v === undefined) { n.style.width = '0%'; n.style.left = a.centred ? '50%' : '0%'; n.parentElement.classList.add('idle'); return; }
      n.parentElement.classList.remove('idle');
      if (a.centred) { n.style.left = `${50 + Math.min(0, v) * 50}%`; n.style.width = `${Math.abs(v) * 50}%`; }
      else { n.style.left = '0%'; n.style.width = `${v * 100}%`; }
    });
    this.el.querySelectorAll('[data-held]').forEach((n) => n.classList.toggle('on', !!this.joy.held[n.dataset.held]));
    requestAnimationFrame(() => this.loop());
  }
  render() {
    const J = this.joy, pads = J.pads, cfg = J.cfg, A = J.assign;
    this.sig = pads.map((p) => p.id + p.axes.length).join('|') + (A ? A.id : '');
    let h = `<div class="ptitle"><span>Joystick and HOTAS setup</span><button data-act="close">Close</button></div>`;
    if (!pads.length) {
      h += `<p class="jmut">No joystick detected yet. Plug in your stick (and throttle / pedals if they have their own USB cable), then <b>press any button on it</b>. Browsers only reveal a controller after a button press. Use Chrome or Edge for the best support.</p>`;
      this.el.innerHTML = h; return;
    }
    h += `<p class="jmut">Click <b>Assign</b>, then move the axis or press the button you want. Each axis only takes control after you move it once, so a device resting off-centre can't move the aircraft. Settings are saved in this browser. Thrustmaster T.Flight users: press the HOME / mode button until the LED is green to get separate twist, rocker and throttle axes.</p>`;
    // devices with live raw inputs
    h += `<div class="jdevs">`;
    pads.forEach((p, pi) => {
      h += `<div class="jdev"><div class="jdname">${esc(p.id)}</div><div class="jraw">`;
      p.axes.forEach((_, ai) => { h += `<div class="jrax"><span>A${ai}</span><div class="jtrack"><i data-raw="${pi}:${ai}"></i></div></div>`; });
      h += `</div><div class="jbtns">`;
      p.buttons.forEach((_, bi) => { h += `<span class="jb" data-rawb="${pi}:${bi}">${bi + 1}</span>`; });
      h += `</div></div>`;
    });
    h += `</div>`;
    // axes
    h += `<h4>Axes</h4><table class="jtab"><tr><th>Control</th><th>Bound to</th><th>Live</th><th></th><th>Invert</th><th>Deadzone</th><th>Curve</th></tr>`;
    for (const a of AXIS_ACTIONS) {
      const b = cfg.axes[a.id];
      const assigning = A && A.kind === 'axis' && A.id === a.id;
      h += `<tr><td>${a.name}</td><td class="jbind">${assigning ? '<b class="jwait">Move the axis now... (Esc cancels)</b>' : esc(J.describe(b))}</td>`;
      h += `<td><div class="jlive ${a.centred ? 'c' : ''}"><i data-live="${a.id}"></i></div></td>`;
      h += `<td class="jnow"><button data-act="assign" data-kind="axis" data-id="${a.id}">Assign</button>${b ? `<button data-act="clear" data-kind="axis" data-id="${a.id}" title="Remove binding">x</button>` : ''}</td>`;
      h += `<td>${b ? `<input type="checkbox" data-set="invert" data-id="${a.id}" ${b.invert ? 'checked' : ''}>` : ''}</td>`;
      h += `<td>${b ? `<input type="range" min="0" max="0.3" step="0.01" value="${b.dead ?? 0.05}" data-set="dead" data-id="${a.id}">` : ''}</td>`;
      h += `<td>${b && a.centred ? `<input type="range" min="1" max="3" step="0.1" value="${b.curve ?? 1}" data-set="curve" data-id="${a.id}" title="1 = linear, higher = finer control near centre">` : ''}</td></tr>`;
    }
    h += `</table>`;
    // buttons
    h += `<h4>Buttons and hat switch</h4><div class="jbgrid">`;
    for (const a of BUTTON_ACTIONS) {
      const b = cfg.buttons[a.id];
      const assigning = A && A.kind === 'button' && A.id === a.id;
      h += `<div class="jbrow"><span class="jdot" data-held="${a.id}"></span><span class="jbn">${a.name}</span><span class="jbind">${assigning ? '<b class="jwait">Press it now... (Esc)</b>' : esc(J.describe(b))}</span><button data-act="assign" data-kind="button" data-id="${a.id}">Assign</button>${b ? `<button data-act="clear" data-kind="button" data-id="${a.id}">x</button>` : ''}</div>`;
    }
    h += `</div><div class="row"><button data-act="reset">Reset to defaults</button><button data-act="close" class="primary">Done</button></div>`;
    this.el.innerHTML = h;
  }
  onClick(e) {
    const t = e.target.closest('[data-act]'); if (!t) return;
    const act = t.dataset.act;
    if (act === 'close') this.toggle(false);
    if (act === 'assign') { this.joy.startAssign(t.dataset.kind, t.dataset.id); this.render(); }
    if (act === 'clear') { this.joy.clearBinding(t.dataset.kind, t.dataset.id); this.render(); }
    if (act === 'reset') { this.joy.resetDefaults(); this.render(); }
  }
  onInput(e) {
    const t = e.target; if (!t.dataset.set) return;
    const b = this.joy.cfg.axes[t.dataset.id]; if (!b) return;
    if (t.dataset.set === 'invert') b.invert = t.checked;
    else b[t.dataset.set] = +t.value;
    this.joy.save();
  }
}
