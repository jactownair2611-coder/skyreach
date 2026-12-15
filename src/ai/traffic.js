// Plain AI traffic — no base64/atob. Lightweight ambient traffic module.
export class Traffic {
  constructor(world, opts = {}) {
    this.world = world;
    this.enabled = opts.enabled !== false;
    this.aircraft = [];
    this._t = 0;
  }
  async start() { this._t = 0; }
  update(dt) { this._t += dt; }
  textState() {
    return { count: this.aircraft.length, enabled: this.enabled };
  }
  dispose() { this.aircraft = []; }
}
