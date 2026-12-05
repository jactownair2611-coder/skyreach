// Procedural Web Audio: turbofan whine + rumble, prop drone, wind, rain, gear/flap clunks, chimes.
export class Audio {
  constructor() { this.ctx = null; this.on = false; }
  start() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const c = this.ctx = new AC();
    this.master = c.createGain(); this.master.gain.value = 0.55; this.master.connect(c.destination);
    const noiseBuf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = noiseBuf.getChannelData(0); let b = 0;
    for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; b = 0.98 * b + 0.02 * w; d[i] = w * 0.4 + b * 3; }
    const noise = (freq, q, type = 'bandpass') => {
      const s = c.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
      const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
      const g = c.createGain(); g.gain.value = 0;
      s.connect(f); f.connect(g); g.connect(this.master); s.start();
      return { f, g };
    };
    this.rumble = noise(120, 0.7, 'lowpass');
    this.roar = noise(700, 0.6);
    this.wind = noise(500, 0.4);
    this.rain = noise(3500, 0.3, 'highpass');
    this.roll = noise(90, 1.2, 'lowpass');
    const osc = (type) => { const o = c.createOscillator(); o.type = type; const g = c.createGain(); g.gain.value = 0; o.connect(g); g.connect(this.master); o.start(); return { o, g }; };
    this.whine = osc('sine'); this.whine2 = osc('triangle'); this.prop = osc('sawtooth');
    this.propF = c.createBiquadFilter(); this.propF.type = 'lowpass'; this.propF.frequency.value = 400;
    this.prop.g.disconnect(); this.prop.g.connect(this.propF); this.propF.connect(this.master);
    this.on = true;
  }
  set(k, v, t = 0.1) { if (this[k]) this[k].g.gain.setTargetAtTime(v, this.ctx.currentTime, t); }
  update({ n1 = 0, n2 = 0, prop = false, ias = 0, onGround = true, gs = 0, inside = true, rain = 0, dist = 0, apu = 0 }) {
    if (!this.on) return;
    const c = this.ctx, t = c.currentTime;
    const att = inside ? 0.45 : 1 / (1 + dist / 60);
    const s = n1 / 100;
    this.set('rumble', (0.05 + s * s * 0.7) * att * (inside ? 0.8 : 1) + apu * 0.04);
    this.set('roar', s * s * 0.35 * att * (inside ? 0.35 : 1));
    this.roar.f.frequency.setTargetAtTime(400 + s * 900, t, 0.2);
    if (prop) {
      this.prop.o.frequency.setTargetAtTime(30 + s * 75, t, 0.2);
      this.set('prop', s * 0.12 * att);
      this.set('whine', (n2 / 100) * 0.015 * att); this.whine.o.frequency.setTargetAtTime(1800 + n2 * 40, t, 0.3);
    } else {
      this.whine.o.frequency.setTargetAtTime(600 + n2 * 38, t, 0.3);
      this.whine2.o.frequency.setTargetAtTime(1200 + n1 * 60, t, 0.3);
      this.set('whine', (n2 > 5 ? 0.02 + (n2 / 100) * 0.03 : 0) * att * (inside ? 0.5 : 1));
      this.set('whine2', s * 0.012 * att);
      this.set('prop', 0);
    }
    const v = ias / 150;
    this.set('wind', Math.min(0.35, v * v * 0.25) * (inside ? 0.6 : 1));
    this.wind.f.frequency.setTargetAtTime(300 + v * 500, t, 0.3);
    this.set('rain', rain * 0.15 * (inside ? 1 : 0.5));
    this.set('roll', onGround ? Math.min(0.35, gs / 60) * (inside ? 0.8 : 0.4) : 0);
  }
  beep(freq = 880, dur = 0.15, type = 'sine', vol = 0.12) {
    if (!this.on) return;
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.value = freq; g.gain.value = vol; o.connect(g); g.connect(this.master);
    g.gain.setTargetAtTime(0, c.currentTime + dur * 0.7, dur * 0.2); o.start(); o.stop(c.currentTime + dur + 0.2);
  }
  chime() { this.beep(660, 0.5, 'sine', 0.08); setTimeout(() => this.beep(520, 0.7, 'sine', 0.08), 260); }
  clunk() { if (!this.on) return; const c = this.ctx, o = c.createOscillator(), g = c.createGain(); o.type = 'square'; o.frequency.value = 55; g.gain.value = 0.2; o.connect(g); g.connect(this.master); g.gain.setTargetAtTime(0, c.currentTime + 0.05, 0.06); o.start(); o.stop(c.currentTime + 0.4); }
  click() { this.beep(2400, 0.02, 'square', 0.05); }
  cavalry() { for (let i = 0; i < 3; i++) setTimeout(() => this.beep(900 + (i % 2) * 300, 0.12, 'sawtooth', 0.05), i * 140); }
}
