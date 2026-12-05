// Copies flight-model / systems state into an AircraftVisual's animation state.
import { clamp, smoothstep } from '../core/math.js';

export function syncVisual(ac, fm, sys, { night = 0, humidity = 0.5, dt = 0.016 } = {}) {
  const st = ac.state, s = fm.surf, t = fm.t;
  ac.root.position.copy(fm.pos);
  ac.root.quaternion.copy(fm.q);
  st.flaps = s.flap; st.slats = s.slat;
  st.ailL = -s.ail; st.ailR = s.ail;
  st.elev = s.elev; st.rudder = s.rud;
  st.speedbrake = Math.max(s.spoiler || 0, fm.ctl.speedbrake || 0) * (s.groundSpoiler ? 1 : 1);
  st.groundSpoilers = (s.groundSpoiler || 0) > 0.5;
  st.gear = s.gear;
  for (let i = 0; i < st.n1.length; i++) {
    const e = fm.eng[i] || fm.eng[fm.eng.length - 1];
    st.n1[i] = e ? e.n1 : 0;
    st.rev[i] = e ? (e.revPos ?? (fm.ctl.rev[i] && fm.onGround ? 1 : 0)) : 0;
  }
  st.steer = (s.steer || 0);
  st.wheelRot[0] = (fm.wheelRot[0] || 0); st.wheelRot[1] = (fm.wheelRot[1] || 0);
  const nc = fm.compress || [0, 0, 0];
  const legs = ac.parts ? ac.parts.legs : null;
  if (legs) legs.forEach((l, i) => { st.compress[i] = l.kind === 'nose' ? nc[0] : (l.side > 0 ? nc[2] : nc[1]) ?? 0; });
  if (sys) {
    const L = sys.sw.lights, pw = sys.ac || sys.batV > 20;
    for (const k of Object.keys(st.lights)) st.lights[k] = !!(pw && L[k]);
    if (L.strobe === 'AUTO') st.lights.strobe = pw && !fm.onGround;
  }
  st.night = night;
  // wing condensation: high alpha / g in humid air, low altitude
  const a = fm.out.alpha || 0, ias = fm.out.ias || 0;
  const g = fm.out.nz ?? 1;
  const vap = smoothstep(7, 13, a) * smoothstep(60, 85, ias) + smoothstep(1.25, 1.8, g) * 0.6;
  const alt = fm.pos.y;
  st.vapor += (clamp(vap * humidity * (alt < 4000 ? 1 : 0.4), 0, 0.6) - st.vapor) * Math.min(1, dt * 4);
}
