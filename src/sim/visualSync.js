// Copies flight-model / systems state into an AircraftVisual's animation state.
import { clamp, smoothstep } from '../core/math.js';
import { getCloudDensity } from '../world/cloudState.js';

export function syncVisual(ac, fm, sys, { night = 0, humidity = 0.5, turbulenceY = 0, cloudDensity = 0, dt = 0.016 } = {}) {
  const st = ac.state, s = fm.surf, t = fm.t;
  ac.root.position.copy(fm.pos);
  ac.root.quaternion.copy(fm.q);
  st.flaps = s.flap; st.slats = s.slat;
  st.ailL = -s.ail; st.ailR = s.ail;
  st.elev = s.elev; st.rudder = s.rud;
  st.speedbrake = Math.max(s.spoiler || 0, fm.ctl.speedbrake || 0) * (s.groundSpoiler ? 1 : 1);
  st.groundSpoilers = clamp(s.groundSpoiler || 0, 0, 1);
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

  // Noticeable but still stable wing flex: tip deflection scales with span and load.
  // Widebodies/jumbos flex the most; the spring is intentionally softer so tips
  // visibly rise under 1g cruise and dip in negative-g / turbulence.
  const wingElasticity =
    t.cat === 'wide' || t.cat === 'jumbo' ? 0.055 :
    t.cat === 'narrow' ? 0.042 :
    t.cat === 'regional' ? 0.036 :
    t.cat === 'turboprop' ? 0.030 :
    t.cat === 'bizjet' ? 0.034 : 0.024;
  const groundSpeed = Math.max(0, fm.out.gs || 0);
  const liftLoad = clamp(fm.out.load ?? Math.max(0, g), 0, 2.5);
  const flightLoad = fm.onGround
    ? liftLoad * smoothstep(7, 38, groundSpeed) + smoothstep(4, 27, groundSpeed) * 0.18
    : clamp(g, -0.55, 3.6);
  const gustLoad = clamp(turbulenceY / 10, -0.55, 0.55) * (fm.onGround ? 0.75 : 1);
  const flexTarget = t.span * wingElasticity * clamp(flightLoad + gustLoad, -0.7, 3.8);
  st.wingFlex += (flexTarget - (st.wingFlex || 0)) * (1 - Math.exp(-dt * 5.2));

  // Smooth cloud density onto the visual so wings fade while inside a cell.
  const dens = cloudDensity || getCloudDensity() || 0;
  const targetFade = clamp(dens * 1.15, 0, 1);
  st.cloudFade = (st.cloudFade || 0) + (targetFade - (st.cloudFade || 0)) * (1 - Math.exp(-dt * 2.8));
}
