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
  const tempC = fm.out.oat ?? 15;
  const coldMoisture = smoothstep(10, -12, tempC);
  const highAoA = smoothstep(6.5, 13, a) * smoothstep(55, 85, ias);
  const highLoad = smoothstep(1.15, 1.8, g) * 0.7;
  const vap = (highAoA + highLoad) * humidity * (0.48 + coldMoisture * 0.52);
  const alt = fm.pos.y;
  st.vapor += (clamp(vap * (alt < 6000 ? 0.68 : 0.5), 0, 0.62) - st.vapor) * Math.min(1, dt * 3.5);

  // Approximate elastic wingtip deflection from the aircraft's current load factor.
  // Deflection is shared by player and nearby AI aircraft through the common visual pipeline.
  const load = fm.onGround ? 0 : Math.sqrt(clamp(g, 0.08, 3.2));
  const flexTarget = fm.onGround ? 0 : fm.t.span * 0.012 * load;
  st.wingFlex += (flexTarget - (st.wingFlex || 0)) * Math.min(1, dt * 2.2);
}
