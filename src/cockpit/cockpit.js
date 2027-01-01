// Interactive 3D flight deck. Built in the aircraft's local frame (+X nose, +Y up, +Z right) so it
// moves with the airframe. Every control is a real mesh registered for ray picking:
//   click = push / toggle / next position, right-click = pull / previous, wheel = rotate / move.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { fuselageProfile } from '../aircraft/model.js';
import { cockpitWindowPolys } from '../aircraft/livery.js';
import { flapDetents } from '../sim/flight.js';
import { clamp, lerp, DEG, KT, FT, pad } from '../core/math.js';
import { drawPFD, drawND, drawEWD, drawSD, drawCDU, drawStandby } from './displays.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const AMBER = '#ffb000', WHITE = '#f2f2f2', BLUE = '#33c6ff', GREEN = '#22e04a', RED = '#ff3434';

function pointInPoly(px, py, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi) inside = !inside;
  }
  return inside;
}

// ---------------------------------------------------------------------------------------- panel
class Panel {
  constructor(cp, { w, h, pos, normal, up = V(0, 1, 0), color, name = 'panel', ppm = 1100, depth = 0.02 }) {
    this.cp = cp; this.w = w; this.h = h; this.ppm = ppm; this.ops = [];
    this.group = new THREE.Group(); this.group.name = name;
    const z = normal.clone().normalize();
    const x = new THREE.Vector3().crossVectors(up, z).normalize();
    const y = new THREE.Vector3().crossVectors(z, x).normalize();
    this.group.matrix.makeBasis(x, y, z); this.group.matrix.setPosition(pos);
    this.group.matrix.decompose(this.group.position, this.group.quaternion, this.group.scale);
    cp.group.add(this.group);
    const cw = Math.min(4096, Math.ceil(w * ppm)), ch = Math.min(2048, Math.ceil(h * ppm));
    this.canvas = document.createElement('canvas'); this.canvas.width = cw; this.canvas.height = ch;
    this.ecanvas = document.createElement('canvas'); this.ecanvas.width = cw; this.ecanvas.height = ch;
    this.color = color || cp.panelColor;
    const geo = new THREE.BoxGeometry(w, h, depth); geo.translate(0, 0, -depth / 2);
    this.tex = new THREE.CanvasTexture(this.canvas); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 8;
    this.etex = new THREE.CanvasTexture(this.ecanvas); this.etex.colorSpace = THREE.SRGBColorSpace;
    const front = new THREE.MeshStandardMaterial({ map: this.tex, emissiveMap: this.etex, emissive: 0x000000, roughness: 0.75, metalness: 0.05 });
    const side = cp.mat.panelEdge;
    this.mesh = new THREE.Mesh(geo, [side, side, side, side, front, side]);
    this.mesh.receiveShadow = true;
    this.group.add(this.mesh);
    cp.panels.push(this);
  }
  label(text, u, v, { px = 0.011, col = WHITE, align = 'center', bold = true, glow = true } = {}) { this.ops.push({ k: 't', text, u, v, px, col, align, bold, glow }); return this; }
  rect(u, v, w, h, { col = '#cfd3d6', lw = 0.0018, fill = null, glow = false } = {}) { this.ops.push({ k: 'r', u, v, w, h, col, lw, fill, glow }); return this; }
  line(u1, v1, u2, v2, { col = WHITE, lw = 0.0016, glow = true } = {}) { this.ops.push({ k: 'l', u1, v1, u2, v2, col, lw, glow }); return this; }
  finish() {
    const g = this.canvas.getContext('2d'), e = this.ecanvas.getContext('2d');
    const P = this.ppm, W = this.canvas.width, H = this.canvas.height;
    const X = (u) => (u + this.w / 2) * P, Y = (v) => (this.h / 2 - v) * P;
    g.fillStyle = this.color; g.fillRect(0, 0, W, H);
    // subtle texture / screws
    g.globalAlpha = 0.06; for (let i = 0; i < 400; i++) { g.fillStyle = Math.random() < 0.5 ? '#000' : '#fff'; g.fillRect(Math.random() * W, Math.random() * H, 2, 2); } g.globalAlpha = 1;
    g.fillStyle = 'rgba(0,0,0,0.35)'; for (const [a, b] of [[0.012, 0.012], [this.w - 0.012, 0.012], [0.012, this.h - 0.012], [this.w - 0.012, this.h - 0.012]]) { g.beginPath(); g.arc(a * P, b * P, 0.004 * P, 0, 7); g.fill(); }
    e.fillStyle = '#000'; e.fillRect(0, 0, W, H);
    for (const o of this.ops) {
      for (const [c, isE] of [[g, false], [e, true]]) {
        if (isE && !o.glow) continue;
        if (o.k === 't') { c.fillStyle = o.col; c.font = `${o.bold ? 'bold ' : ''}${Math.round(o.px * P)}px Arial, Helvetica, sans-serif`; c.textAlign = o.align; c.textBaseline = 'middle'; c.fillText(o.text, X(o.u), Y(o.v)); }
        else if (o.k === 'r') { if (o.fill && !isE) { c.fillStyle = o.fill; c.fillRect(X(o.u - o.w / 2), Y(o.v + o.h / 2), o.w * P, o.h * P); } c.strokeStyle = o.col; c.lineWidth = o.lw * P; c.strokeRect(X(o.u - o.w / 2), Y(o.v + o.h / 2), o.w * P, o.h * P); }
        else if (o.k === 'l') { c.strokeStyle = o.col; c.lineWidth = o.lw * P; c.beginPath(); c.moveTo(X(o.u1), Y(o.v1)); c.lineTo(X(o.u2), Y(o.v2)); c.stroke(); }
      }
    }
    this.tex.needsUpdate = true; this.etex.needsUpdate = true;
  }
  // world helpers
  at(u, v, z = 0) { const o = new THREE.Object3D(); o.position.set(u, v, z); this.group.add(o); return o; }
}

// ---------------------------------------------------------------------------------------- cockpit
export class Cockpit {
  constructor(visual, sim) {
    this.visual = visual; this.sim = sim;
    if (visual.player && typeof window !== 'undefined') window.__skyreachCockpit = this;
    const t = this.t = visual.type;
    this.fam = ['airbus'].includes(t.cockpit) ? 'airbus' : 'boeing';
    this.sidestick = t.cockpit === 'airbus' || visual.typeId === 'E290';
    this.group = new THREE.Group(); this.group.name = 'cockpit';
    this.group.visible = false;
    visual.root.add(this.group);
    this.controls = []; this.hit = []; this.panels = []; this.screens = [];
    this.panelColor = this.fam === 'airbus' ? '#4a5560' : '#5a5f63';
    this.mat = {
      lining: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }),
      panelEdge: new THREE.MeshStandardMaterial({ color: this.fam === 'airbus' ? 0x3c4650 : 0x4b5054, roughness: 0.7 }),
      dark: new THREE.MeshStandardMaterial({ color: 0x1c1f22, roughness: 0.6, metalness: 0.2 }),
      black: new THREE.MeshStandardMaterial({ color: 0x0b0c0d, roughness: 0.45, metalness: 0.1 }),
      metal: new THREE.MeshStandardMaterial({ color: 0xb8bcc0, roughness: 0.3, metalness: 0.9 }),
      chrome: new THREE.MeshStandardMaterial({ color: 0xdddddd, roughness: 0.12, metalness: 1 }),
      knob: new THREE.MeshStandardMaterial({ color: 0x24272a, roughness: 0.5, metalness: 0.15 }),
      white: new THREE.MeshStandardMaterial({ color: 0xeeeeee, roughness: 0.5, emissive: 0x000000 }),
      seat: new THREE.MeshStandardMaterial({ color: this.fam === 'airbus' ? 0x2c3a52 : 0x3a3430, roughness: 0.95 }),
      sheep: new THREE.MeshStandardMaterial({ color: 0xd9d2c0, roughness: 1 }),
      carpet: new THREE.MeshStandardMaterial({ color: 0x2f3338, roughness: 1 }),
      glass: new THREE.MeshPhysicalMaterial({ color: 0x9fb8c8, transparent: true, opacity: 0.07, roughness: 0.05, metalness: 0, depthWrite: false, side: THREE.DoubleSide }),
      lever: new THREE.MeshStandardMaterial({ color: 0x2a2d30, roughness: 0.4, metalness: 0.5 }),
      handleW: new THREE.MeshStandardMaterial({ color: 0xe8e8e2, roughness: 0.35 }),
      red: new THREE.MeshStandardMaterial({ color: 0xc01818, roughness: 0.4 }),
      yellow: new THREE.MeshStandardMaterial({ color: 0xd8b000, roughness: 0.5 }),
      gearKnob: new THREE.MeshStandardMaterial({ color: 0xf4f4f0, roughness: 0.4 }),
    };
    if (visual.typeId === 'F22' || visual.typeId === 'XJ1') { this._fighterDeck(); return; }
    this._layout();
    this._shell();
    this._interior();
    this._mainPanel();
    this._glareshield();
    this._pedestal();
    this._overhead();
    this._flightControls();
    for (const p of this.panels) p.finish();
    this.group.traverse((o) => { if (o.isMesh && !o.userData.noShadow) { o.castShadow = false; o.receiveShadow = true; } });
    this._dispT = 0;
    // lights (attached to aircraft root so light count stays constant)
    this.flood = new THREE.PointLight(0xffd7a0, 0, 2.6, 1.6); this.flood.position.copy(this.E).add(V(0.35, 0.55, 0));
    this.dome = new THREE.PointLight(0xfff0dd, 0, 3.5, 1.4); this.dome.position.copy(this.E).add(V(-0.25, 0.72, 0));
    visual.root.add(this.flood, this.dome);
  }

  // Dedicated single-seat fighter cockpit: HUD, three MFDs and centre sidestick.
  _fighterDeck() {
    this.fam = 'fighter'; this.sidestick = true;
    this.group = new THREE.Group(); this.group.name = 'f22-cockpit'; this.group.visible = false;
    this.visual.root.add(this.group);
    this.controls = []; this.hit = []; this.panels = []; this.screens = [];
    this.sticks = []; this.thrLevers = []; this.trimWheels = []; this.wipers = []; this.pedals = [];
    this.E = V(4.55, 1.13, 0); this.zSeat = 0.42; this.floorY = -1.18; this.consoleTopY = -0.58;
    this.mat = {
      dark: new THREE.MeshStandardMaterial({ color: 0x171b20, roughness: 0.72, metalness: 0.18 }),
      black: new THREE.MeshStandardMaterial({ color: 0x080a0d, roughness: 0.5 }),
      metal: new THREE.MeshStandardMaterial({ color: 0x737d86, roughness: 0.32, metalness: 0.86 }),
      seat: new THREE.MeshStandardMaterial({ color: 0x27313a, roughness: 0.9 }),
      red: new THREE.MeshStandardMaterial({ color: 0xb51f26, roughness: 0.42 }),
      green: new THREE.MeshStandardMaterial({ color: 0x35e58b, emissive: 0x0b5a34, emissiveIntensity: 0.8 }),
      glass: new THREE.MeshPhysicalMaterial({ color: 0x65a8b7, transparent: true, opacity: 0.22, roughness: 0.08, metalness: 0.2, side: THREE.DoubleSide })
    };
    const box = (w,h,d,x,y,z,material,name) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w,h,d), material);
      mesh.position.set(x,y,z); mesh.name = name; this.group.add(mesh); return mesh;
    };
    // Structural tub and side consoles. These sit below the pilot eye line and
    // make the fighter cockpit read as a complete enclosed flight deck.
    const floor = new THREE.Mesh(new THREE.BoxGeometry(3.15,0.12,1.72),this.mat.dark);
    floor.position.set(4.05,-1.02,0); floor.name='f22-cockpit-floor'; this.group.add(floor);
    for (const side of [-1,1]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(2.55,0.78,0.10),this.mat.dark);
      wall.position.set(4.05,-0.48,side*0.79); wall.name='f22-cockpit-sidewall'; this.group.add(wall);
      const sill = new THREE.Mesh(new THREE.BoxGeometry(2.65,0.10,0.18),this.mat.metal);
      sill.position.set(4.65,0.04,side*0.76); sill.name='f22-canopy-sill'; this.group.add(sill);
      const rail = new THREE.Mesh(new THREE.BoxGeometry(2.5,0.12,0.13),this.mat.black);
      rail.position.set(4.72,0.13,side*0.70); rail.name='f22-canopy-rail'; this.group.add(rail);
    }
    // Canopy bow and longitudinal frame members, kept narrow so the outside view remains clear.
    const tube = (points,radius,material,name) => {
      const curve = new THREE.CatmullRomCurve3(points.map(p=>V(p[0],p[1],p[2])));
      const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve,32,radius,8,false),material);
      mesh.name=name; this.group.add(mesh); return mesh;
    };
    tube([[5.65,1.58,-0.68],[5.82,1.72,-0.35],[5.88,1.76,0],[5.82,1.72,0.35],[5.65,1.58,0.68]],0.035,this.mat.metal,'f22-canopy-front-bow');
    tube([[3.35,1.50,-0.67],[3.45,1.64,-0.34],[3.48,1.67,0],[3.45,1.64,0.34],[3.35,1.50,0.67]],0.028,this.mat.metal,'f22-canopy-rear-bow');
    box(0.72,0.12,0.72,3.45,-0.83,0,this.mat.dark,'f22-seat-pan');
    box(0.18,1.0,0.66,3.05,-0.20,0,this.mat.seat,'f22-ejection-seat-back');
    box(0.2,0.32,0.42,2.98,0.43,0,this.mat.dark,'f22-headrest');
    for (const side of [-1,1]) {
      const strap=box(0.035,0.78,0.06,3.28,-0.12,side*0.18,this.mat.metal,'f22-harness');
      strap.rotation.z=side*0.25;
    }
    // Deep instrument brow, angled side consoles and central pedestal.
    box(1.32,0.22,1.82,5.16,0.12,0,this.mat.black,'f22-main-coaming');
    box(1.18,0.36,0.38,4.55,-0.39,-0.66,this.mat.dark,'f22-left-console');
    box(1.18,0.36,0.38,4.55,-0.39,0.66,this.mat.dark,'f22-right-console');
    box(0.68,0.16,1.42,4.78,-0.72,0,this.mat.black,'f22-center-console');
    for (const side of [-1,1]) {
      for (let i=0;i<5;i++) {
        const sw=box(0.075,0.045,0.075,4.18+i*0.16,-0.17,side*0.66,this.mat.metal,'f22-console-switch');
        sw.rotation.z=-0.18;
        const cap=box(0.045,0.018,0.045,4.18+i*0.16,-0.135,side*0.66,this.mat.green,'f22-console-switch-cap');
      }
      const consoleStrip=box(0.82,0.025,0.035,4.62,-0.15,side*0.66,this.mat.metal,'f22-console-edge');
    }
    const addDisplay=(name,z,mode)=>{
      const cv=document.createElement('canvas'); cv.width=512; cv.height=384;
      const tex=new THREE.CanvasTexture(cv); tex.colorSpace=THREE.SRGBColorSpace;
      const mesh=new THREE.Mesh(new THREE.PlaneGeometry(0.74,0.56),new THREE.MeshBasicMaterial({map:tex,toneMapped:false}));
      mesh.position.set(5.48,0.43,z); mesh.rotation.y=-Math.PI/2; mesh.name=name; this.group.add(mesh);
      const frame=new THREE.Mesh(new THREE.BoxGeometry(0.065,0.64,0.82),this.mat.black);
      frame.position.set(5.43,0.43,z); this.group.add(frame);
      // Physical bezel keys around each multifunction display.
      for (let k=0;k<5;k++) {
        for (const y of [-1,1]) {
          const key=box(0.035,0.045,0.075,5.42,0.43+y*0.34,z-0.28+k*0.14,this.mat.metal,'f22-mfd-bezel-key');
        }
      }
      this.screens.push({name,cv,tex,mesh,acc:1,rate:4,draw:(g,w,d)=>{
        g.fillStyle='#07131a'; g.fillRect(0,0,512,384); g.strokeStyle='#1c5361'; g.lineWidth=2;
        for(let i=1;i<8;i++){g.beginPath();g.moveTo(i*64,0);g.lineTo(i*64,384);g.stroke();}
        for(let i=1;i<6;i++){g.beginPath();g.moveTo(0,i*64);g.lineTo(512,i*64);g.stroke();}
        g.fillStyle='#72e7d0';g.font='bold 22px Arial';g.fillText(mode,18,30);
        g.fillStyle='#e8f6f4';g.font='bold 34px Arial';
        if(mode==='FLIGHT'){
          g.fillText('IAS',30,92);g.fillText(String(Math.round(d.ias||d.spd||0)),30,135);
          g.fillText('ALT',280,92);g.fillText(String(Math.round(d.alt||d.altitude||0)),280,135);
          g.fillText('HDG',30,225);g.fillText(String(Math.round(d.hdg||d.heading||0)).padStart(3,'0'),30,270);
          g.fillText('VS',280,225);g.fillText(String(Math.round(d.vs||d.verticalSpeed||0)),280,270);
          g.strokeStyle='#72e7d0';g.beginPath();g.arc(256,190,58,0,Math.PI*2);g.stroke();
          g.beginPath();g.moveTo(216,190);g.lineTo(296,190);g.moveTo(256,150);g.lineTo(256,230);g.stroke();
        } else if(mode==='SYSTEMS'){
          g.fillText('FLIGHT CONTROL',24,100);g.fillText('ENGINE STATUS',24,190);
          g.fillStyle='#72e7d0';g.font='24px Arial';g.fillText('PRIMARY / NORMAL',24,140);
          g.fillText('LEFT    RIGHT',24,235);g.fillText('N1      N1',24,280);
        } else {
          g.fillText('NAVIGATION',24,90);g.fillStyle='#72e7d0';g.font='24px Arial';
          g.fillText('HDG '+String(Math.round(d.hdg||d.heading||0)).padStart(3,'0'),24,145);
          g.fillText('TRACK / ROUTE',24,205);g.fillText('MAP RANGE',24,265);
        }
      }});
      // Paint a useful standby page immediately; runtime updates replace it when powered.
      const initial = cv.getContext('2d');
      initial.fillStyle = '#07131a'; initial.fillRect(0,0,cv.width,cv.height);
      initial.fillStyle = '#72e7d0'; initial.font = 'bold 22px Arial';
      initial.fillText(mode + ' DISPLAY', 18, 32);
      initial.fillStyle = '#9ab2ba'; initial.font = '18px Arial';
      initial.fillText('STANDBY  /  POWER OFF', 18, 70);
      tex.needsUpdate = true;
    };
    addDisplay('f22-left-mfd',-0.49,'FLIGHT');
    addDisplay('f22-center-mfd',0,'SYSTEMS');
    addDisplay('f22-right-mfd',0.49,'NAV');
    const hudBase=box(0.72,0.12,0.90,5.75,0.78,0,this.mat.black,'f22-hud-base');
    hudBase.rotation.z=-0.06;
    const hudGlass=new THREE.Mesh(new THREE.PlaneGeometry(0.92,0.62),this.mat.glass);
    hudGlass.position.set(6.02,1.16,0);hudGlass.rotation.y=-Math.PI/2;this.group.add(hudGlass);
    const hudPts=[-0.23,0,0,-0.08,0,0,0.08,0,0,0.23,0,0,0,-0.12,0,0,0.12,0,-0.18,0.17,0,0.18,0.17,0];
    const hudGeo=new THREE.BufferGeometry();hudGeo.setAttribute('position',new THREE.Float32BufferAttribute(hudPts,3));
    const hud=new THREE.LineSegments(hudGeo,new THREE.LineBasicMaterial({color:0x45ffae}));
    hud.position.set(6.05,1.16,0);hud.rotation.y=Math.PI/2;this.group.add(hud);
    const stickBase=new THREE.Group();stickBase.position.set(4.42,-0.58,0.52);this.group.add(stickBase);
    const boot=new THREE.Mesh(new THREE.CylinderGeometry(0.10,0.13,0.07,16),this.mat.black);boot.position.y=0.04;stickBase.add(boot);
    const piv=new THREE.Group();piv.position.y=0.07;stickBase.add(piv);
    const shaft=new THREE.Mesh(new THREE.CylinderGeometry(0.025,0.03,0.25,12),this.mat.metal);shaft.position.y=0.13;piv.add(shaft);
    const grip=new THREE.Mesh(new THREE.BoxGeometry(0.13,0.18,0.11),this.mat.dark);grip.position.set(0,0.29,0);piv.add(grip);
    const apButton=new THREE.Mesh(new THREE.CylinderGeometry(0.022,0.022,0.014,14),this.mat.red);apButton.position.set(0.05,0.35,0.02);piv.add(apButton);
    this._reg({id:'f22-ap-disconnect',kind:'pb',tip:'Autopilot disconnect',act:()=>this.sim.ap.disconnectAP('F22 STICK'),sync:()=>{}},[apButton]);
    this.sticks.push({piv,side:1,kind:'stick'});
    const throttle=new THREE.Group();throttle.position.set(4.35,-0.57,-0.56);this.group.add(throttle);
    const thrPivot=new THREE.Group();throttle.add(thrPivot);
    const thrShaft=new THREE.Mesh(new THREE.BoxGeometry(0.09,0.30,0.07),this.mat.metal);thrShaft.position.y=0.15;thrPivot.add(thrShaft);
    const thrGrip=new THREE.Mesh(new THREE.BoxGeometry(0.18,0.09,0.12),this.mat.dark);thrGrip.position.y=0.31;thrPivot.add(thrGrip);
    this.thrLevers.push({piv:thrPivot,ang:0});
    const makeSwitch=(id,label,z,action)=>{
      const b=new THREE.Mesh(new THREE.BoxGeometry(0.12,0.055,0.12),this.mat.dark);b.position.set(4.82,-0.57,z);this.group.add(b);
      const mark=new THREE.Mesh(new THREE.BoxGeometry(0.045,0.012,0.045),this.mat.green);mark.position.set(4.82,-0.535,z);this.group.add(mark);
      this._reg({id,kind:'toggle',tip:label,act:action,sync:()=>{}},[b]);
    };
    makeSwitch('f22-flaps','Flaps',-0.24,(a)=>{if(a==='click')this.sim.fm.ctl.flapIdx=Math.min(3,(this.sim.fm.ctl.flapIdx||0)+1);else this.sim.fm.ctl.flapIdx=Math.max(0,(this.sim.fm.ctl.flapIdx||0)-1);});
    makeSwitch('f22-speedbrake','Speed brake',0,()=>{this.sim.fm.ctl.speedbrake=this.sim.fm.ctl.speedbrake>0?0:1;});
    makeSwitch('f22-lighting','Cockpit lighting',0.24,()=>{this.sim.sys.sw.lights.panel=this.sim.sys.sw.lights.panel>0?0:1;});
    this.flood=new THREE.PointLight(0x9ac8d2,0,2.4,1.6);this.flood.position.copy(this.E).add(V(0.2,-0.15,0));
    this.dome=new THREE.PointLight(0x9ac8d2,0,3.0,1.5);this.dome.position.copy(this.E).add(V(-0.2,0.3,0));
    this.visual.root.add(this.flood,this.dome);
    this.group.traverse((o)=>{if(o.isMesh){o.castShadow=false;o.receiveShadow=true;}});
  }

  // ------------------------------------------------------------------------------ layout
  _layout() {
    const t = this.t, vis = this.visual;
    const prof = this.prof = fuselageProfile(t);
    const xN = this.xN = vis.info.xN;
    this.polys = cockpitWindowPolys(t);
    const w2 = this.polys[1] || this.polys[0];
    const sE = w2.reduce((a, p) => a + p[0], 0) / w2.length + (t.nose.style === 'boeing747' ? 0.4 : 0.05);
    const pe = prof(sE);
    this.sE = sE;
    this.E = V(xN - sE, 0, 0);
    {
      // design eye point: windshield sill (front edge of the forward pane) ~16 deg below eye level
      const ws0 = this.polys[0];
      const sF = Math.min(...ws0.map((p) => p[0])) + 0.04;
      const pw = this.shellPoint(sF, 18 * DEG);
      const dx0 = Math.max(0.6, pw.x - this.E.x);
      this.E.y = clamp(pw.y + Math.tan(16 * DEG) * dx0, pe.yM + (pe.yT - pe.yM) * 0.35, pe.yT - 0.62);
    }
    if (t.cat === 'ga') this.E.y = pe.yT - 0.3; // light aircraft: eye just under the cabin roof
    this.hwE = pe.hw;
    this.kW = clamp(t.D / 3.95, t.cat === 'ga' ? 0.5 : 0.72, 1.18);
    this.zSeat = Math.min(0.53, pe.hw * 0.4);
    // windshield bottom
    const ws = this.polys[0];
    const pW = this.shellPoint(Math.min(...ws.map((p) => p[0])) + 0.04, 18 * DEG);
    this.wsBottom = pW;
    const dx = pW.x - this.E.x;
    this.gsY = clamp((pW.y - this.E.y) * (0.6 / Math.max(dx, 0.7)) - 0.015, -0.32, -0.12); // relative glareshield top
    this.floorY = -1.18;
  }
  // point on the inner shell at s, angle a (rad from top, + = right side)
  shellPoint(s, a, k = 0.985, out = V()) {
    const p = this.prof(s); const c = Math.cos(a);
    const y = p.yM + (c >= 0 ? (p.yT - p.yM) : (p.yM - p.yB)) * c * k;
    return out.set(this.xN - s, y, p.hw * Math.sin(a) * k);
  }
  rel(x, y, z) { return V(this.E.x + x, this.E.y + y, z); }
  halfWidthAt(xRel, yRel) {
    // inner half width of the shell at relative x / y
    const s = this.sE - xRel; const p = this.prof(s); const y = this.E.y + yRel;
    const c = clamp((y - p.yM) / ((y >= p.yM ? p.yT - p.yM : p.yM - p.yB) * 0.985), -1, 1);
    return p.hw * 0.985 * Math.sqrt(1 - c * c);
  }

  // ------------------------------------------------------------------------------ shell with real window openings
  _shell() {
    const s0 = 0.04;
    const s1 = this.sE + 1.75;
    const NS = 180, NA = 192;
    const polys = this.polys;
    // geometry: grid over (s, angle) with uv = (s, alpha-from-top mirrored)
    const pos = [], col = [], uv = [], idx = [];
    const p = V();
    for (let i = 0; i <= NS; i++) {
      const sv = s0 + (s1 - s0) * (i / NS);
      for (let j = 0; j <= NA; j++) {
        const a = (j / NA) * Math.PI * 2;
        this.shellPoint(sv, a, 0.985, p); pos.push(p.x, p.y, p.z);
        const aDeg = (a <= Math.PI ? a : Math.PI * 2 - a) / DEG;
        uv.push((sv - s0) / (s1 - s0), 1 - aDeg / 180);
        const sh = 0.9 + 0.1 * Math.cos(a); col.push(sh, sh, sh);
      }
    }
    for (let i = 0; i < NS; i++) for (let j = 0; j < NA; j++) {
      const A = i * (NA + 1) + j, B = A + NA + 1;
      idx.push(A, B, B + 1, A, B + 1, A + 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals();
    // textures: lining colour with dark window frames, alpha mask with openings
    const W = 2048, H = 1024;
    const X = (sv) => ((sv - s0) / (s1 - s0)) * W, Y = (aD) => (aD / 180) * H;
    const mk = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; };
    const cc = mk(), cx = cc.getContext('2d');
    const base = this.fam === 'airbus' ? '#a7b0b8' : '#a39d94';
    cx.fillStyle = base; cx.fillRect(0, 0, W, H);
    // subtle panel seams / trim lines
    cx.strokeStyle = 'rgba(0,0,0,0.12)'; cx.lineWidth = 2;
    for (let k = 1; k < 9; k++) { cx.beginPath(); cx.moveTo((k / 9) * W, 0); cx.lineTo((k / 9) * W, H); cx.stroke(); }
    const path = (c, P) => { c.beginPath(); P.forEach(([sv, aD], i) => (i ? c.lineTo(X(sv), Y(aD)) : c.moveTo(X(sv), Y(aD)))); c.closePath(); };
    cx.lineJoin = 'round';
    for (const P of polys) { path(cx, P); cx.strokeStyle = '#2a2e33'; cx.lineWidth = 46; cx.stroke(); }
    for (const P of polys) { path(cx, P); cx.strokeStyle = '#15181b'; cx.lineWidth = 16; cx.stroke(); cx.fillStyle = '#111'; cx.fill(); }
    const ca = mk(), ax = ca.getContext('2d'); ax.fillStyle = '#fff'; ax.fillRect(0, 0, W, H);
    ax.fillStyle = '#000'; for (const P of polys) { path(ax, P); ax.fill(); }
    const cg = mk(), gx = cg.getContext('2d'); gx.fillStyle = '#000'; gx.fillRect(0, 0, W, H);
    gx.fillStyle = '#fff'; for (const P of polys) { path(gx, P); gx.fill(); }
    const tex = (c, srgb) => { const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
    const shellMat = new THREE.MeshStandardMaterial({ map: tex(cc, true), alphaMap: tex(ca), alphaTest: 0.5, vertexColors: true, roughness: 0.85, side: THREE.DoubleSide });
    const shell = new THREE.Mesh(g, shellMat); shell.name = 'cockpitShell';
    this.group.add(shell);
    const glassMat = this.mat.glass.clone(); glassMat.alphaMap = tex(cg); glassMat.opacity = 0.09;
    const glass = new THREE.Mesh(g, glassMat); glass.scale.set(1, 1.004, 1.004); glass.renderOrder = 20; glass.userData.noShadow = true; this.group.add(glass);

    this.glass = glass;
    // Transparent droplets are mapped with the same fuselage UVs and window
    // alpha mask as the windshield, so they remain aligned for every airframe.
    const rainCanvas = mk(), rainCtx = rainCanvas.getContext('2d');
    const rainTexture = tex(rainCanvas, true);
    const rainMaterial = new THREE.MeshBasicMaterial({
      color: 0xdceeff, map: rainTexture, alphaMap: glassMat.alphaMap,
      transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide,
      toneMapped: false
    });
    const rainGlass = new THREE.Mesh(g, rainMaterial);
    rainGlass.scale.set(1, 1.009, 1.009);
    rainGlass.renderOrder = 22; rainGlass.userData.noShadow = true;
    this.group.add(rainGlass);
    const windshieldPoly = this.polys[0];
    const minS = Math.min(...windshieldPoly.map((point) => point[0]));
    const maxS = Math.max(...windshieldPoly.map((point) => point[0]));
    const minA = Math.min(...windshieldPoly.map((point) => point[1]));
    const maxA = Math.max(...windshieldPoly.map((point) => point[1]));
    const makeDrop = () => {
      for (let tries = 0; tries < 32; tries++) {
        const ds = minS + Math.random() * (maxS - minS);
        const da = minA + Math.random() * (maxA - minA);
        if (pointInPoly(ds, da, windshieldPoly)) {
          return { s: ds, a: da, alpha: 0.18 + Math.random() * 0.34, size: 0.7 + Math.random() * 1.4 };
        }
      }
      return { s: (minS + maxS) * 0.5, a: (minA + maxA) * 0.5, alpha: 0.2, size: 1 };
    };
    this.windshieldRainMesh = rainGlass;
    this.windshieldRain = {
      canvas: rainCanvas, ctx: rainCtx, texture: rainTexture, poly: windshieldPoly,
      minS, maxS, minA, maxA, s0, s1, W, H,
      drops: Array.from({ length: 150 }, makeDrop), intensity: 0, acc: 0
    };
    // rear bulkhead with flight deck door
    const xr = this.xN - s1;
    const pr = this.prof(s1);
    const bh = new THREE.Shape();
    for (let i = 0; i <= 64; i++) { const a = (i / 64) * Math.PI * 2; const c = Math.cos(a); const y = pr.yM + (c >= 0 ? pr.yT - pr.yM : pr.yM - pr.yB) * c * 0.98; const z = pr.hw * Math.sin(a) * 0.98; i ? bh.lineTo(z, y) : bh.moveTo(z, y); }
    const door = new THREE.Path(); const dy0 = this.E.y + this.floorY, dw = 0.42;
    door.moveTo(-dw, dy0); door.lineTo(dw, dy0); door.lineTo(dw, dy0 + 1.9); door.lineTo(-dw, dy0 + 1.9); door.closePath();
    bh.holes.push(door);
    const bg = new THREE.ShapeGeometry(bh, 24); bg.rotateY(Math.PI / 2);
    const bm = new THREE.Mesh(bg, new THREE.MeshStandardMaterial({ color: this.fam === 'airbus' ? 0x8e979e : 0x8a8680, roughness: 0.9, side: THREE.DoubleSide }));
    bm.position.x = xr; this.group.add(bm);
    const dg = new THREE.BoxGeometry(0.05, 1.88, dw * 2 - 0.02);
    const dm = new THREE.Mesh(dg, new THREE.MeshStandardMaterial({ color: 0x7c848a, roughness: 0.6, metalness: 0.3 })); dm.position.set(xr - 0.02, dy0 + 0.95, 0); this.group.add(dm);
    const peep = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.06, 12), this.mat.black); peep.rotation.z = Math.PI / 2; peep.position.set(xr + 0.01, dy0 + 1.55, 0); this.group.add(peep);
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.03, 0.14), this.mat.metal); handle.position.set(xr + 0.03, dy0 + 1.0, 0.25); this.group.add(handle);
    // wipers
    this.wipers = [];
    for (const side of [-1, 1]) {
      const piv = new THREE.Group();
      const ws0 = this.polys[0]; let bp = ws0[0]; for (const p of ws0) if (p[1] > bp[1]) bp = p;
      const base = this.shellPoint(bp[0] + 0.02, (bp[1] + 3) * DEG * 1, 1.01); base.z = side * Math.abs(base.z);
      piv.position.copy(base);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.62, 0.015), this.mat.black); arm.position.y = 0.31; piv.add(arm);
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.55, 0.02), this.mat.dark); blade.position.set(0.01, 0.38, 0.01); piv.add(blade);
      piv.lookAt(V(base.x - 1, base.y + 3, base.z * 0.2)); piv.rotateX(-Math.PI / 2);
      piv.userData.side = side; piv.userData.q0 = piv.quaternion.clone();
      this.group.add(piv); this.wipers.push(piv);
    }
    this.wiperPhase = 0;
  }

  // ------------------------------------------------------------------------------ floor, seats, consoles
  _interior() {
    const E = this.E, kW = this.kW;
    const fy = E.y + this.floorY;
    const fw = this.halfWidthAt(0, this.floorY) * 2;
    const floor = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.04, Math.max(1.6, fw)), this.mat.carpet); floor.position.set(E.x - 0.3, fy - 0.02, 0); this.group.add(floor);
    // knee panels below main panel
    const kp = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.42, 2 * this.zSeat + 0.9 * kW), this.mat.panelEdge); kp.position.set(E.x + 0.86, fy + 0.65, 0); this.group.add(kp);
    // seats
    for (const side of [-1, 1]) {
      const z = side * this.zSeat;
      const seat = new THREE.Group(); seat.position.set(E.x - 0.12, fy, z); this.group.add(seat);
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.05, 0.38), this.mat.metal); rail.position.y = 0.04; seat.add(rail);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 0.32, 16), this.mat.metal); post.position.y = 0.2; seat.add(post);
      const pan = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.11, 0.5), this.mat.seat); pan.position.set(0.04, 0.42, 0); seat.add(pan);
      const cush = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.05, 0.46), this.mat.sheep); cush.position.set(0.05, 0.5, 0); seat.add(cush);
      const back = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.72, 0.5), this.mat.seat); back.position.set(-0.24, 0.84, 0); back.rotation.z = -0.18; seat.add(back);
      const backC = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.66, 0.44), this.mat.sheep); backC.position.set(-0.17, 0.85, 0); backC.rotation.z = -0.18; seat.add(backC);
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.2, 0.3), this.mat.seat); head.position.set(-0.36, 1.3, 0); head.rotation.z = -0.18; seat.add(head);
      for (const a of [-1, 1]) {
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.05, 0.07), this.mat.seat); arm.position.set(0.0, 0.7, a * 0.27); seat.add(arm);
        const armPost = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.22, 0.05), this.mat.seat); armPost.position.set(-0.15, 0.6, a * 0.27); seat.add(armPost);
        // harness straps
        const strap = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.5, 0.05), this.mat.black); strap.position.set(-0.14, 0.85, a * 0.11); strap.rotation.z = -0.18; seat.add(strap);
      }
      // side console
      const zc = side * (this.zSeat + 0.36);
      const hw = this.halfWidthAt(0.2, -0.6);
      const cw = Math.max(0.16, Math.min(0.34, hw - Math.abs(zc) + 0.12));
      const cons = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.08, cw), this.mat.panelEdge); cons.position.set(E.x + 0.15, E.y - 0.58, side * (Math.abs(zc) + cw / 2 - 0.08)); this.group.add(cons);
      const consBody = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.6, cw * 0.85), this.mat.panelEdge); consBody.position.set(E.x + 0.15, E.y - 0.9, cons.position.z + side * 0.02); this.group.add(consBody);
      this.consoleTopY = -0.54; this.consoleZ = cons.position.z;
      // rudder pedals
      for (const pz of [-0.12, 0.12]) {
        const ped = new THREE.Group(); ped.position.set(E.x + 0.82, fy + 0.08, z + pz); this.group.add(ped);
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.3, 0.03), this.mat.metal); arm.position.y = 0.15; ped.add(arm);
        const plate = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.22, 0.13), this.mat.black); plate.position.set(-0.04, 0.26, 0); plate.rotation.z = 0.35; ped.add(plate);
        (this.pedals ||= []).push({ g: ped, sign: pz < 0 ? -1 : 1 });
      }
      // oxygen mask stowage box & headset hook
      const mask = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 0.12), new THREE.MeshStandardMaterial({ color: 0x555b60, roughness: 0.6 })); mask.position.set(E.x - 0.45, E.y - 0.46, side * (Math.abs(zc) + 0.02)); this.group.add(mask);
      // sliding side-window handle
      const sw = this.shellPoint(this.sE - 0.05, 60 * DEG, 0.96); sw.z = side * Math.abs(sw.z);
      const hnd = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.035, 0.035), this.mat.metal); hnd.position.copy(sw); this.group.add(hnd);
    }
    // sun visors on the windshield top
    for (const side of [-1, 1]) {
      const v = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.2, 0.42), new THREE.MeshStandardMaterial({ color: 0x3a3a30, transparent: true, opacity: 0.6, roughness: 0.2 }));
      v.position.copy(this.rel(0.6, 0.38, side * this.zSeat)); v.rotation.z = -0.6; this.group.add(v);
    }
    // compass on the windshield centre post
    const comp = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.08), this.mat.black); comp.position.copy(this.rel(0.78, 0.18, 0)); this.group.add(comp);
  }

  // ------------------------------------------------------------------------------ controls helpers
  _reg(ctl, meshes) {
    ctl.meshes = meshes; for (const m of meshes) { m.userData.ctl = ctl; this.hit.push(m); }
    this.controls.push(ctl); return ctl;
  }
  // Airbus-style lit pushbutton (also used for Boeing annunciated switches)
  pb(panel, u, v, { id, label, top = 'FAULT', bot = 'OFF', topCol = AMBER, botCol = WHITE, get, click, w = 0.024, h = 0.022, lbl = true, guard = false }) {
    const g = new THREE.Group(); g.position.set(u, v, 0); panel.group.add(g);
    const bezel = new THREE.Mesh(new THREE.BoxGeometry(w + 0.006, h + 0.006, 0.006), this.mat.black); bezel.position.z = 0.003; g.add(bezel);
    const cap = new THREE.Group(); g.add(cap);
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.012), this.mat.dark); body.position.z = 0.009; cap.add(body);
    const cv = document.createElement('canvas'); cv.width = 96; cv.height = 88;
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const face = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.94, h * 0.94), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
    face.position.z = 0.0152; cap.add(face);
    if (lbl && label) panel.label(label, u, v + h / 2 + 0.009, { px: 0.0072 });
    if (guard) { const gd = new THREE.Mesh(new THREE.BoxGeometry(w + 0.012, h + 0.012, 0.002), new THREE.MeshStandardMaterial({ color: 0xb01010, transparent: true, opacity: 0.35 })); gd.position.z = 0.024; g.add(gd); }
    const ctl = { id, kind: 'pb', label, cap, cv, tex, key: '', press: 0, get, tip: label,
      act: (a) => { if (a === 'click' || a === 'rclick') { ctl.press = 1; click && click(a); } },
      sync: (dt, lit) => {
        const s = get ? get() : {};
        const k = `${!!s.top}|${!!s.bot}|${s.bt || ''}|${s.tt || ''}|${lit.toFixed(2)}|${lit > 0.05}`;
        if (k !== ctl.key) {
          ctl.key = k; const x = cv.getContext('2d'); x.fillStyle = '#101214'; x.fillRect(0, 0, 96, 88);
          x.font = 'bold 22px Arial'; x.textAlign = 'center'; x.textBaseline = 'middle';
          const dim = (c, on) => (on ? c : lit > 0.02 ? 'rgba(80,80,80,0.9)' : '#1c1e20');
          x.fillStyle = dim(s.tc || topCol, s.top); x.fillText(s.tt || top, 48, 24);
          x.fillStyle = dim(s.bc || botCol, s.bot); x.fillText(s.bt || bot, 48, 64);
          if (s.bot && (s.bt || bot) === '') { x.fillStyle = s.bc || botCol; x.fillRect(20, 58, 56, 10); }
          tex.needsUpdate = true;
        }
        ctl.press = Math.max(0, ctl.press - dt * 6); cap.position.z = -ctl.press * 0.004;
      } };
    return this._reg(ctl, [body, face]);
  }
  // Boeing toggle / bat-handle switch with n positions (0 = down)
  toggle(panel, u, v, { id, label, n = 2, get, set, labels, horiz = false }) {
    const g = new THREE.Group(); g.position.set(u, v, 0); panel.group.add(g);
    const nut = new THREE.Mesh(new THREE.CylinderGeometry(0.0075, 0.0075, 0.006, 6), this.mat.metal); nut.rotation.x = Math.PI / 2; nut.position.z = 0.003; g.add(nut);
    const piv = new THREE.Group(); piv.position.z = 0.006; g.add(piv);
    const lev = new THREE.Mesh(new THREE.CylinderGeometry(0.0028, 0.0042, 0.026, 12), this.mat.chrome); lev.position.y = 0.013; piv.add(lev);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.0042, 12, 8), this.mat.chrome); tip.position.y = 0.026; piv.add(tip);
    if (label) panel.label(label, u, v + 0.026, { px: 0.0068 });
    if (labels) labels.forEach((l, i) => panel.label(l, u + 0.022, v - 0.016 + (i / Math.max(1, n - 1)) * 0.032, { px: 0.0055, align: 'left' }));
    const ctl = { id, kind: 'toggle', tip: label, piv, ang: 0,
      act: (a, d) => { const cur = get(); let nx = cur; if (a === 'click') nx = (cur + 1) % n; else if (a === 'rclick') nx = (cur - 1 + n) % n; else if (a === 'wheel') nx = clamp(cur + d, 0, n - 1); set(nx); },
      sync: (dt) => { const p = get(); const tg = (p / Math.max(1, n - 1) - 0.5) * 1.0; ctl.ang += (tg - ctl.ang) * Math.min(1, dt * 20); if (horiz) piv.rotation.set(0, ctl.ang, 0); else piv.rotation.set(-ctl.ang, 0, 0); } };
    // lever points out of the panel (+z) and tilts up/down
    lev.geometry.rotateX(Math.PI / 2); lev.position.set(0, 0, 0.013); tip.position.set(0, 0, 0.026);
    return this._reg(ctl, [lev, tip, nut]);
  }
  // rotary knob; get() returns angle (rad). act passes through to handlers
  knob(panel, u, v, { id, label, r = 0.011, get, click, rclick, wheel, pointer = true, h = 0.016, mat, skirt = true, tip }) {
    const g = new THREE.Group(); g.position.set(u, v, 0); panel.group.add(g);
    if (skirt) { const sk = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.25, r * 1.35, 0.004, 32), this.mat.black); sk.rotation.x = Math.PI / 2; sk.position.z = 0.002; g.add(sk); }
    const rot = new THREE.Group(); rot.position.z = 0.004; g.add(rot);
    const kg = new THREE.CylinderGeometry(r * 0.92, r, h, 32); kg.rotateX(Math.PI / 2); kg.translate(0, 0, h / 2);
    const body = new THREE.Mesh(kg, mat || this.mat.knob); rot.add(body);
    // knurled grip ridges
    const ridges = [];
    for (let i = 0; i < 18; i++) { const a = (i / 18) * Math.PI * 2; const rg = new THREE.BoxGeometry(0.0012, 0.002, h * 0.8); rg.translate(Math.cos(a) * r * 0.97, Math.sin(a) * r * 0.97, h / 2); rg.rotateZ(0); ridges.push(rg); }
    const rm = new THREE.Mesh(mergeGeometries(ridges), this.mat.black); rot.add(rm);
    if (pointer) { const pt = new THREE.Mesh(new THREE.BoxGeometry(0.0016, r * 0.9, 0.001), this.mat.white); pt.position.set(0, r * 0.45, h + 0.0006); rot.add(pt); }
    if (label) panel.label(label, u, v + r + 0.011, { px: 0.0068 });
    const ctl = { id, kind: 'knob', tip: tip || label, rot, ang: 0,
      act: (a, d) => { if (a === 'click') click && click(); else if (a === 'rclick') rclick && rclick(); else if (a === 'wheel') wheel && wheel(d); },
      sync: (dt) => { const tg = get ? get() : 0; ctl.ang += (tg - ctl.ang) * Math.min(1, dt * 18); rot.rotation.z = -ctl.ang; } };
    return this._reg(ctl, [body, rm]);
  }
  annun(panel, u, v, { text, w = 0.03, h = 0.014, col = AMBER, get }) {
    const cv = document.createElement('canvas'); cv.width = 128; cv.height = 60;
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false })); m.position.set(u, v, 0.002); panel.group.add(m);
    const ctl = { kind: 'annun', key: '', sync: (dt, lit) => { const on = get(); const fl = typeof on === 'number' ? on : on ? 1 : 0; const k = `${fl}|${lit > 0.05}`; if (k === ctl.key) return; ctl.key = k; const x = cv.getContext('2d'); x.fillStyle = fl ? col : '#141618'; x.fillRect(0, 0, 128, 60); x.fillStyle = fl ? '#111' : lit > 0.05 ? '#555' : '#2b2b2b'; x.font = 'bold 22px Arial'; x.textAlign = 'center'; x.textBaseline = 'middle'; const ls = text.split('\n'); ls.forEach((l, i) => x.fillText(l, 64, 30 + (i - (ls.length - 1) / 2) * 24)); tex.needsUpdate = true; } };
    this.controls.push(ctl); return ctl;
  }
  lcd(panel, u, v, w, h, getText, { col = '#ff9c2a', px = 30 } = {}) {
    const cv = document.createElement('canvas'); cv.width = Math.round(w * 4000); cv.height = Math.round(h * 4000);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false })); m.position.set(u, v, 0.002); panel.group.add(m);
    panel.rect(u, v, w + 0.003, h + 0.003, { col: '#111', lw: 0.002 });
    const ctl = { kind: 'lcd', key: '', sync: () => { const s = this.powered ? getText() : ''; if (s === ctl.key) return; ctl.key = s; const x = cv.getContext('2d'); x.fillStyle = '#060504'; x.fillRect(0, 0, cv.width, cv.height); x.fillStyle = col; x.font = `bold ${Math.round(cv.height * 0.62)}px "Courier New", monospace`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(s, cv.width / 2, cv.height / 2); tex.needsUpdate = true; } };
    this.controls.push(ctl); return ctl;
  }
  screen(panel, u, v, w, h, draw, { res = 512, rate = 12, name } = {}) {
    const cv = document.createElement('canvas'); cv.width = res; cv.height = Math.round(res * h / w);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    const bez = new THREE.Mesh(new THREE.BoxGeometry(w + 0.024, h + 0.024, 0.012), this.mat.black); bez.position.set(u, v, 0.006); panel.group.add(bez);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false })); m.position.set(u, v, 0.0125); panel.group.add(m);
    // bezel buttons / brightness knob
    const bk = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.008, 16), this.mat.knob); bk.rotation.x = Math.PI / 2; bk.position.set(u + w / 2 + 0.004, v - h / 2 - 0.004, 0.014); panel.group.add(bk);
    const sc = { cv, tex, draw, rate, acc: 1, mesh: m, name, w, h };
    this.screens.push(sc); return sc;
  }

  // ------------------------------------------------------------------------------ main instrument panel
  _mainPanel() {
    const E = this.E, kW = this.kW, gs = this.gsY;
    const top = gs - 0.035, bottom = -0.84;
    const h = top - bottom, xP = 0.8;
    const halfW = Math.min(this.halfWidthAt(xP, (top + bottom) / 2) - 0.04, 1.0 * kW + 0.15);
    const tilt = 14 * DEG;
    const n = V(-Math.cos(tilt), Math.sin(tilt), 0);
    const p = new Panel(this, { w: halfW * 2, h, pos: this.rel(xP, (top + bottom) / 2, 0), normal: n, name: 'mainPanel' });
    this.mainP = p;
    const S = clamp(0.19 * kW + 0.02, 0.165, 0.215);
    const zc = this.zSeat;
    // keep the display tops below the sight line under the glareshield / FCU lip
    const yVis = (gs - 0.09) * (xP / 0.585) - 0.012;
    const vMid = (yVis - S / 2 - 0.012) - (top + bottom) / 2;
    const d = () => this.dispData;
    const fam = this.fam;
    // captain
    this.screen(p, -zc - S * 0.62, vMid, S, S, (g, s) => drawPFD(g, s, { ...d(), side: 0 }), { rate: 15, name: 'PFD1' });
    this.screen(p, -zc + S * 0.62, vMid, S, S, (g, s) => drawND(g, s, { ...d(), side: 0, ndMode: this.nd[0].mode, ndRange: this.nd[0].range, wxRadar: this.nd[0].wx }), { rate: 8, name: 'ND1' });
    // first officer
    this.screen(p, zc - S * 0.62, vMid, S, S, (g, s) => drawND(g, s, { ...d(), side: 1, ndMode: this.nd[1].mode, ndRange: this.nd[1].range, wxRadar: this.nd[1].wx }), { rate: 8, name: 'ND2' });
    this.screen(p, zc + S * 0.62, vMid, S, S, (g, s) => drawPFD(g, s, { ...d(), side: 1 }), { rate: 15, name: 'PFD2' });
    // centre
    const cS = Math.min(S, (zc - S * 1.12) * 2 - 0.02);
    const cs = Math.max(0.15, cS);
    this.screen(p, 0, vMid + (fam === 'airbus' ? 0.04 : 0.03), cs, cs, (g, s) => drawEWD(g, s, d()), { rate: 8, name: 'EWD' });
    this.screen(p, 0, vMid - cs - 0.03 + 0.04, cs, cs * 0.9, (g, s) => drawSD(g, s, { ...d(), sdPage: this.sdPage }), { rate: 5, name: fam === 'airbus' ? 'ECAM SD' : 'SYSTEMS' });
    this.nd = [{ mode: 'ARC', range: 20, wx: false }, { mode: 'ARC', range: 40, wx: true }];
    this.sdPage = fam === 'airbus' ? 'FUEL' : 'OVERVIEW';
    // standby instrument
    this.screen(p, -cs / 2 - 0.05, vMid - S * 0.75, 0.07, 0.07, (g, s) => drawStandby(g, s, d()), { res: 192, rate: 10, name: 'ISIS' });
    p.label(fam === 'airbus' ? 'ISIS' : 'STBY', -cs / 2 - 0.05, vMid - S * 0.75 + 0.045, { px: 0.0065 });
    // clock
    this.lcd(p, -zc - S * 1.25 + 0.02 > -p.w / 2 + 0.05 ? -zc - S * 1.25 + 0.02 : -zc - S * 0.62, vMid - S * 0.66, 0.06, 0.018, () => { const h = this.sim.hours ? this.sim.hours() : 12; return `${pad(Math.floor(h), 2)}:${pad(Math.floor((h % 1) * 60), 2)}`; }, { col: '#ffcc55' });
    // gear lever (centre panel right of ECAM)
    const gx = cs / 2 + 0.06, gy = vMid - S * 0.55;
    p.rect(gx, gy, 0.07, 0.2, { col: '#d9d9d9' }); p.label('L/G', gx, gy + 0.115, { px: 0.009 });
    p.label('UP', gx + 0.045, gy + 0.08, { px: 0.007 }); p.label('DOWN', gx + 0.05, gy - 0.08, { px: 0.007 });
    const gpiv = new THREE.Group(); gpiv.position.set(gx, gy, 0.01); p.group.add(gpiv);
    const gArm = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.012, 0.09), this.mat.metal); gArm.position.z = 0.045; gpiv.add(gArm);
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.018, 24), this.mat.gearKnob); wheel.rotation.x = Math.PI / 2; wheel.position.z = 0.095; gpiv.add(wheel);
    const fm = this.sim.fm;
    this._reg({ id: 'gear', kind: 'lever', tip: 'Landing gear lever', ang: 0, act: (a) => { if (a === 'click' || a === 'rclick' || a === 'wheel') this.sim.gearToggle ? this.sim.gearToggle() : (fm.ctl.gearDown = !fm.ctl.gearDown); },
      sync(dt) { const tg = fm.ctl.gearDown ? -0.16 : 0.16; this.ang += (tg - this.ang) * Math.min(1, dt * 8); gpiv.position.y = gy + this.ang * 0.4; } }, [gArm, wheel]);
    // gear indicator lights
    const gl = (k) => () => { const s = fm.surf.gear; return s > 0.99 && fm.ctl.gearDown ? 1 : 0; };
    const gr = () => () => { const s = fm.surf.gear; return s > 0.01 && s < 0.99 ? 1 : 0; };
    [[-0.022, 'NOSE'], [-0.045, 'LH'], [0.001, 'RH']].forEach(([du, l], i) => {
      this.annun(p, gx - 0.065 + (i === 0 ? 0.0 : (i === 1 ? -0.035 : 0.035)) + 0.035, gy + 0.12 - (i === 0 ? 0 : 0.03), { text: '▼', w: 0.024, h: 0.018, col: GREEN, get: gl(i) });
      this.annun(p, gx - 0.065 + (i === 0 ? 0.0 : (i === 1 ? -0.035 : 0.035)) + 0.035, gy + 0.098 - (i === 0 ? 0 : 0.03), { text: 'UNLK', w: 0.024, h: 0.012, col: RED, get: gr(i) });
    });
    // autobrake
    const ab = gx + 0.075;
    const abSet = (m) => () => { const s = this.sim.sys.sw; s.autobrake = s.autobrake === m ? 'OFF' : m; };
    if (fam === 'airbus') {
      ['LO', 'MED', 'MAX'].forEach((m, i) => this.pb(p, ab + i * 0.032, gy + 0.06, { id: 'ab' + m, label: i === 1 ? 'AUTO/BRK' : '', top: 'DECEL', bot: m, botCol: BLUE, topCol: GREEN, get: () => ({ top: this.sim.sys.sw.autobrake === m && fm.onGround && fm.out.gs > 5, bot: this.sim.sys.sw.autobrake === m }), click: abSet(m) }));
    } else {
      const pos = ['RTO', 'OFF', 'LO', 'MED', 'MAX'];
      p.label('AUTO BRAKE', ab + 0.03, gy + 0.09, { px: 0.0075 });
      pos.forEach((m, i) => { const a = (-60 + i * 30) * DEG; p.label(m === 'LO' ? '1' : m === 'MED' ? '2' : m === 'MAX' ? 'MAX' : m, ab + 0.03 + Math.sin(a) * 0.03, gy + 0.04 + Math.cos(a) * 0.03, { px: 0.0058 }); });
      this.knob(p, ab + 0.03, gy + 0.04, { id: 'abKnob', r: 0.012, tip: 'Autobrake selector', get: () => (-60 + pos.indexOf(this.sim.sys.sw.autobrake) * 30) * DEG, click: () => { const s = this.sim.sys.sw; s.autobrake = pos[Math.min(4, pos.indexOf(s.autobrake) + 1)]; }, rclick: () => { const s = this.sim.sys.sw; s.autobrake = pos[Math.max(0, pos.indexOf(s.autobrake) - 1)]; }, wheel: (dd) => { const s = this.sim.sys.sw; s.autobrake = pos[clamp(pos.indexOf(s.autobrake) + dd, 0, 4)]; } });
    }
    // brake pressure triple indicator / brake fan
    p.label('BRAKES', ab + 0.03, gy - 0.05, { px: 0.0065 });
    this.annun(p, ab + 0.03, gy - 0.07, { text: 'BRK FAN', w: 0.04, h: 0.012, col: BLUE, get: () => false });
    // SD page buttons (Airbus ECP on pedestal is used too) & EICAS page select for Boeing
    p.label(fam === 'airbus' ? 'ECAM' : 'EICAS', -cs / 2 - 0.05, vMid - S * 0.95, { px: 0.007 });
    // master warning / caution on the main panel top corners (Boeing glareshield has them too)
    // chronometer button
    this.pb(p, -zc - S * 0.62, vMid - S * 0.66, { id: 'chr', label: 'CHRONO', top: '', bot: '', get: () => ({}), click: () => {}, w: 0.016, h: 0.012 });
  }

  // ------------------------------------------------------------------------------ glareshield: FCU / MCP, EFIS, master caution
  _glareshield() {
    const E = this.E, gs = this.gsY, fam = this.fam;
    const xF = this.wsBottom.x - E.x - 0.04;
    const zHalf = Math.min(this.halfWidthAt(0.7, gs) - 0.03, 1.05);
    // glareshield top surface
    const topG = new THREE.Mesh(new THREE.BoxGeometry(Math.max(0.2, xF - 0.58), 0.03, zHalf * 2), new THREE.MeshStandardMaterial({ color: 0x141517, roughness: 0.97, metalness: 0, envMapIntensity: 0.25 }));
    topG.position.copy(this.rel((xF + 0.58) / 2, gs + 0.015, 0)); this.group.add(topG);
    // front face (MCP band)
    const tilt = 8 * DEG, n = V(-Math.cos(tilt), Math.sin(tilt), 0);
    const p = new Panel(this, { w: zHalf * 2, h: 0.1, pos: this.rel(0.585, gs - 0.035, 0), normal: n, name: 'fcu', color: fam === 'airbus' ? '#3e4852' : '#4f5458' });
    const ap = this.sim.ap, fm = this.sim.fm, mcp = ap.mcp;
    const inc = (k, d, lo, hi) => (dd) => { mcp[k] = clamp(mcp[k] + dd * d, lo, hi); };
    const wv = 0.012;
    // centre section geometry
    const W = Math.min(0.9, zHalf * 2 - 0.5);
    const u0 = -W / 2;
    if (this.t.cat === 'ga') {
      // light aircraft: compact Garmin-style autopilot strip using the full glareshield width, one function per
      // column (window on top, knob and its mode button side by side underneath) so nothing is crowded together
      const Wg = zHalf * 2 - 0.06, cols = 6, cw = Wg / cols, gu0 = -Wg / 2;
      const C = (i) => gu0 + cw * (i + 0.5);
      const kr = clamp(cw * 0.14, 0.011, 0.016), bo = clamp(cw * 0.27, 0.03, 0.045);
      p.rect(0, 0, Wg, 0.094, { col: '#8a8f94', lw: 0.0012 });
      for (let i = 1; i < cols; i++) p.rect(gu0 + cw * i, 0, 0.0015, 0.08, { col: '#2a2d30' });
      // AP / FD / YD
      p.label('AUTOPILOT', C(0), 0.044, { px: 0.006 });
      this.pb(p, C(0) - bo * 0.55, 0.016, { id: 'cmdA', label: 'AP', top: '', bot: '', botCol: GREEN, get: () => ({ bot: mcp.ap }), click: () => (mcp.ap ? ap.disconnectAP('MCP') : ap.engageAP()), w: 0.028, h: 0.018 });
      this.pb(p, C(0) + bo * 0.55, 0.016, { id: 'fd0', label: 'FD', top: '', bot: '', botCol: GREEN, get: () => ({ bot: mcp.fd }), click: () => { mcp.fd = !mcp.fd; }, w: 0.028, h: 0.018 });
      this.pb(p, C(0), -0.026, { id: 'atArm', label: 'A/T', top: '', bot: '', botCol: GREEN, get: () => ({ bot: mcp.at }), click: () => (mcp.at ? ap.disconnectAT('MCP') : ap.engageAT()), w: 0.028, h: 0.018 });
      // HDG
      this.lcd(p, C(1), 0.026, Math.min(0.06, cw * 0.6), 0.02, () => pad(Math.round(mcp.hdg) % 360, 3));
      p.label('HDG', C(1), 0.044, { px: 0.0062 });
      this.knob(p, C(1) - bo * 0.5, -0.02, { id: 'hdgK', r: kr, tip: 'Heading bug (wheel); click to sync to current heading', get: () => mcp.hdg * DEG, wheel: (d) => { mcp.hdg = ((mcp.hdg + d) % 360 + 360) % 360; }, click: () => { mcp.hdg = Math.round(fm.heading); } });
      this.pb(p, C(1) + bo * 0.6, -0.02, { id: 'hdgSel', label: 'HDG', top: '', bot: '', botCol: GREEN, get: () => ({ bot: ap.lat === 'HDG' }), click: () => ap.setLat('HDG'), w: 0.026, h: 0.016 });
      // NAV / APR
      p.label('NAV', C(2), 0.044, { px: 0.0062 });
      this.pb(p, C(2) - bo * 0.55, 0.012, { id: 'lnav', label: 'NAV', top: '', bot: '', botCol: GREEN, get: () => ({ bot: ap.lat === 'LNAV' || ap.armed.lnav }), click: () => ap.setLat('LNAV'), w: 0.028, h: 0.018 });
      this.pb(p, C(2) + bo * 0.55, 0.012, { id: 'loc', label: 'LOC', top: '', bot: '', botCol: GREEN, get: () => ({ bot: ap.armed.loc || ap.lat === 'LOC' }), click: () => ap.setLat('LOC'), w: 0.028, h: 0.018 });
      this.pb(p, C(2), -0.028, { id: 'app', label: 'APR', top: '', bot: '', botCol: GREEN, get: () => ({ bot: ap.armed.gs || ap.ver === 'GS' }), click: () => { if (ap.setVer('APP')) mcp.autoland = true; }, w: 0.028, h: 0.018 });
      // ALT
      this.lcd(p, C(3), 0.026, Math.min(0.075, cw * 0.7), 0.02, () => pad(mcp.alt, 5));
      p.label('ALT', C(3), 0.044, { px: 0.0062 });
      this.knob(p, C(3) - bo * 0.5, -0.02, { id: 'altK', r: kr, tip: 'Altitude preselect (wheel = 100 ft, right-click toggles 1000 ft steps)', get: () => mcp.alt / 1000, wheel: (d) => { mcp.alt = clamp(Math.round((mcp.alt + d * (this.altStep || 100)) / 100) * 100, 0, 30000); }, rclick: () => { this.altStep = this.altStep === 1000 ? 100 : 1000; } });
      this.pb(p, C(3) + bo * 0.6, -0.02, { id: 'altHold', label: 'ALT', top: '', bot: '', botCol: GREEN, get: () => ({ bot: ap.ver === 'ALT' }), click: () => ap.setVer('ALT'), w: 0.026, h: 0.016 });
      // V/S
      this.lcd(p, C(4), 0.026, Math.min(0.06, cw * 0.6), 0.02, () => (ap.ver === 'VS' ? (mcp.vs >= 0 ? '+' : '-') + String(Math.abs(mcp.vs)).padStart(4, ' ') : ''));
      p.label('VS', C(4), 0.044, { px: 0.0062 });
      this.knob(p, C(4) - bo * 0.5, -0.02, { id: 'vsK', r: kr * 0.8, tip: 'Vertical speed wheel (100 fpm)', get: () => mcp.vs / 500, wheel: (d) => { mcp.vs = clamp(mcp.vs + d * 100, -3000, 3000); } });
      this.pb(p, C(4) + bo * 0.6, -0.02, { id: 'vs', label: 'VS', top: '', bot: '', botCol: GREEN, get: () => ({ bot: ap.ver === 'VS' }), click: () => ap.setVer('VS'), w: 0.026, h: 0.016 });
      // IAS / FLC
      this.lcd(p, C(5), 0.026, Math.min(0.05, cw * 0.5), 0.02, () => pad(Math.round(mcp.spd), 3));
      p.label('IAS', C(5), 0.044, { px: 0.0062 });
      this.knob(p, C(5) - bo * 0.5, -0.02, { id: 'spdK', r: kr, tip: 'Speed bug (wheel)', get: () => mcp.spd * 0.1, wheel: (d) => { mcp.spd = clamp(mcp.spd + d, 50, 300); } });
      this.pb(p, C(5) + bo * 0.6, -0.02, { id: 'flch', label: 'FLC', top: '', bot: '', botCol: GREEN, get: () => ({ bot: ap.ver === 'FLCH' }), click: () => ap.setVer('FLCH'), w: 0.026, h: 0.016 });
      return;
    } else if (fam === 'airbus') {
      p.rect(0, 0, W, 0.094, { col: '#9aa' , lw: 0.0012 });
      // SPD
      const uS = u0 + 0.07;
      this.lcd(p, uS, 0.024, 0.07, 0.022, () => (ap.spdManaged ? '---' + ' •' : (mcp.machMode ? '.' + Math.round(mcp.mach * 100) : pad(Math.round(mcp.spd), 3))));
      p.label('SPD', uS - 0.02, 0.043, { px: 0.0065 }); p.label('MACH', uS + 0.02, 0.043, { px: 0.0065 });
      this.knob(p, uS, -0.018, { id: 'spdK', r: 0.014, tip: 'SPD knob: wheel set, click push (managed), right-click pull (selected)', get: () => mcp.spd * 0.1, wheel: (d) => { mcp.spd = clamp(mcp.spd + d, 100, 399); ap.spdManaged = false; }, click: () => { ap.spdManaged = true; }, rclick: () => { ap.spdManaged = false; } });
      this.pb(p, uS + 0.055, -0.018, { id: 'spdMach', label: 'SPD/MACH', top: '', bot: '', get: () => ({}), click: () => { mcp.machMode = !mcp.machMode; if (mcp.machMode) mcp.mach = Math.round((fm.out.mach || 0.7) * 100) / 100; }, w: 0.018, h: 0.012 });
      // LOC button
      this.pb(p, u0 + 0.165, -0.022, { id: 'loc', label: 'LOC', top: '', bot: '', botCol: GREEN, get: () => ({ bot: ap.armed.loc || ap.lat === 'LOC' }), click: () => { ap.setLat('LOC'); }, w: 0.026, h: 0.016 });
      // HDG
      const uH = u0 + 0.255;
      this.lcd(p, uH, 0.024, 0.07, 0.022, () => (ap.lat === 'LNAV' ? '---' + ' •' : pad(Math.round(mcp.hdg) % 360, 3)));
      p.label('HDG', uH - 0.02, 0.043, { px: 0.0065 }); p.label('LAT', uH + 0.02, 0.043, { px: 0.0065 });
      this.knob(p, uH, -0.018, { id: 'hdgK', r: 0.014, tip: 'HDG knob: wheel set, click push (NAV), right-click pull (HDG)', get: () => mcp.hdg * DEG, wheel: (d) => { mcp.hdg = ((mcp.hdg + d) % 360 + 360) % 360; }, click: () => ap.setLat('LNAV'), rclick: () => ap.setLat('HDG') });
      this.pb(p, uH + 0.07, 0.0, { id: 'hdgTrk', label: 'HDG-V/S', top: '', bot: '', get: () => ({}), click: () => {}, w: 0.018, h: 0.012 });
      // AP1 / AP2 / A/THR
      const uA = 0;
      this.pb(p, uA - 0.03, 0.022, { id: 'ap1', label: 'AP1', top: '', bot: '', botCol: GREEN, get: () => ({ bot: mcp.ap }), click: () => (mcp.ap ? ap.disconnectAP('FCU') : ap.engageAP()), w: 0.03, h: 0.018 });
      this.pb(p, uA + 0.03, 0.022, { id: 'ap2', label: 'AP2', top: '', bot: '', botCol: GREEN, get: () => ({ bot: mcp.ap && mcp.autoland }), click: () => { if (!mcp.ap) ap.engageAP(); mcp.autoland = !mcp.autoland; }, w: 0.03, h: 0.018 });
      this.pb(p, uA, -0.02, { id: 'athr', label: 'A/THR', top: '', bot: '', botCol: GREEN, get: () => ({ bot: mcp.at }), click: () => (mcp.at ? ap.disconnectAT('FCU') : ap.engageAT()), w: 0.03, h: 0.018 });
      // ALT
      const uAl = -u0 - 0.26;
      this.lcd(p, uAl, 0.024, 0.09, 0.022, () => pad(mcp.alt, 5));
      p.label('ALT', uAl - 0.02, 0.043, { px: 0.0065 }); p.label('LVL/CH', uAl + 0.025, 0.043, { px: 0.0065 });
      this.altStep = 100;
      this.knob(p, uAl, -0.018, { id: 'altK', r: 0.014, tip: 'ALT knob: wheel set (100/1000 with outer ring), click push (managed), right-click pull (open climb/descent)', get: () => mcp.alt / 1000, wheel: (d) => { mcp.alt = clamp(Math.round((mcp.alt + d * this.altStep) / 100) * 100, 0, 45000); }, click: () => { if (!ap.setVer('VNAV')) ap.setVer('FLCH'); }, rclick: () => ap.setVer('FLCH') });
      this.knob(p, uAl + 0.04, -0.018, { id: 'altStep', r: 0.006, h: 0.006, tip: 'ALT increment 100/1000', get: () => (this.altStep === 100 ? -0.6 : 0.6), click: () => { this.altStep = this.altStep === 100 ? 1000 : 100; }, rclick: () => { this.altStep = this.altStep === 100 ? 1000 : 100; } });
      p.label('100', uAl + 0.032, 0.002, { px: 0.0048 }); p.label('1000', uAl + 0.05, 0.002, { px: 0.0048 });
      this.pb(p, uAl - 0.07, -0.022, { id: 'appr', label: 'APPR', top: '', bot: '', botCol: GREEN, get: () => ({ bot: ap.armed.gs || ap.ver === 'GS' || ap.ver === 'FLARE' }), click: () => { if (ap.setVer('APP')) mcp.autoland = true; }, w: 0.026, h: 0.016 });
      this.pb(p, uAl + 0.075, 0.024, { id: 'exped', label: 'EXPED', top: '', bot: '', get: () => ({}), click: () => {}, w: 0.022, h: 0.014 });
      // V/S
      const uV = -u0 - 0.07;
      this.lcd(p, uV, 0.024, 0.08, 0.022, () => (ap.ver === 'VS' ? (mcp.vs >= 0 ? '+' : '-') + pad(Math.abs(mcp.vs / 100) | 0, 2) + 'oo' : '-----'));
      p.label('V/S', uV, 0.043, { px: 0.0065 });
      this.knob(p, uV, -0.018, { id: 'vsK', r: 0.014, tip: 'V/S knob: wheel set, right-click pull (engage V/S), click push (level off)', get: () => mcp.vs / 1000, wheel: (d) => { mcp.vs = clamp(mcp.vs + d * 100, -6000, 6000); }, rclick: () => ap.setVer('VS'), click: () => { mcp.vs = 0; ap.setVer('VS'); } });
    } else {
      // Boeing MCP
      p.rect(0, 0, W, 0.094, { col: '#aaa', lw: 0.0012 });
      const cols = W / 9;
      const X = (i) => u0 + cols * (i + 0.5);
      // A/T arm
      this.toggle(p, X(0) - 0.02, 0.012, { id: 'atArm', label: 'A/T ARM', n: 2, get: () => (mcp.at ? 1 : 0), set: (v) => (v ? ap.engageAT() : ap.disconnectAT('MCP')) });
      this.annun(p, X(0) + 0.02, 0.016, { text: 'ARM', w: 0.024, h: 0.01, col: GREEN, get: () => mcp.at });
      this.pb(p, X(0), -0.03, { id: 'n1', label: 'N1', top: '', bot: '', botCol: GREEN, get: () => ({ bot: ap.thr === 'THR CLB' || ap.thr === 'TOGA' }), click: () => { ap.thr = 'THR CLB'; }, w: 0.022, h: 0.014 });
      // IAS/MACH
      this.lcd(p, X(1), 0.026, 0.06, 0.02, () => (mcp.machMode ? '.' + Math.round(mcp.mach * 100) : pad(Math.round(mcp.spd), 3)));
      p.label('IAS/MACH', X(1), 0.044, { px: 0.0062 });
      this.knob(p, X(1), -0.016, { id: 'spdK', r: 0.012, tip: 'Speed knob', get: () => mcp.spd * 0.1, wheel: (d) => { mcp.spd = clamp(mcp.spd + d, 100, 399); }, click: () => { mcp.machMode = !mcp.machMode; if (mcp.machMode) mcp.mach = Math.round((fm.out.mach || 0.7) * 100) / 100; } });
      this.pb(p, X(1) + 0.04, -0.03, { id: 'speed', label: 'SPEED', top: '', bot: '', botCol: GREEN, get: () => ({ bot: ap.thr === 'SPD' }), click: () => { ap.thr = 'SPD'; }, w: 0.022, h: 0.014 });
      this.pb(p, X(2), 0.02, { id: 'lnav', label: 'LNAV', top: '', bot: '', botCol: GREEN, get: () => ({ bot: ap.lat === 'LNAV' || ap.armed.lnav }), click: () => ap.setLat('LNAV'), w: 0.026, h: 0.016 });
      this.pb(p, X(2), -0.025, { id: 'vnav', label: 'VNAV', top: '', bot: '', botCol: GREEN, get: () => ({ bot: ap.ver === 'VNAV' || ap.armed.vnav }), click: () => ap.setVer('VNAV'), w: 0.026, h: 0.016 });
      this.pb(p, X(3) - 0.02, -0.025, { id: 'flch', label: 'LVL CHG', top: '', bot: '', botCol: GREEN, get: () => ({ bot: ap.ver === 'FLCH' }), click: () => ap.setVer('FLCH'), w: 0.026, h: 0.016 });
      // HDG
      this.lcd(p, X(4), 0.026, 0.05, 0.02, () => pad(Math.round(mcp.hdg) % 360, 3));
      p.label('HEADING', X(4), 0.044, { px: 0.0062 });
      this.knob(p, X(4), -0.016, { id: 'hdgK', r: 0.013, tip: 'Heading knob (wheel); bank angle limit ring', get: () => mcp.hdg * DEG, wheel: (d) => { mcp.hdg = ((mcp.hdg + d) % 360 + 360) % 360; }, click: () => ap.setLat('HDG') });
      this.pb(p, X(4) + 0.04, -0.03, { id: 'hdgSel', label: 'HDG SEL', top: '', bot: '', botCol: GREEN, get: () => ({ bot: ap.lat === 'HDG' }), click: () => ap.setLat('HDG'), w: 0.022, h: 0.014 });
      this.pb(p, X(5), 0.02, { id: 'app', label: 'APP', top: '', bot: '', botCol: GREEN, get: () => ({ bot: ap.armed.gs || ap.ver === 'GS' }), click: () => { if (ap.setVer('APP')) mcp.autoland = true; }, w: 0.026, h: 0.016 });
      this.pb(p, X(5), -0.025, { id: 'loc', label: 'VOR/LOC', top: '', bot: '', botCol: GREEN, get: () => ({ bot: ap.armed.loc || ap.lat === 'LOC' }), click: () => ap.setLat('LOC'), w: 0.026, h: 0.016 });
      // ALT
      this.lcd(p, X(6), 0.026, 0.07, 0.02, () => pad(mcp.alt, 5));
      p.label('ALTITUDE', X(6), 0.044, { px: 0.0062 });
      this.knob(p, X(6), -0.016, { id: 'altK', r: 0.013, tip: 'Altitude knob (wheel = 100 ft, right-click toggles 1000 ft steps)', get: () => mcp.alt / 1000, wheel: (d) => { mcp.alt = clamp(Math.round((mcp.alt + d * (this.altStep || 100)) / 100) * 100, 0, 45000); }, rclick: () => { this.altStep = this.altStep === 1000 ? 100 : 1000; } });
      this.pb(p, X(6) + 0.045, -0.03, { id: 'altHold', label: 'ALT HOLD', top: '', bot: '', botCol: GREEN, get: () => ({ bot: ap.ver === 'ALT' }), click: () => ap.setVer('ALT'), w: 0.022, h: 0.014 });
      // V/S
      this.lcd(p, X(7), 0.026, 0.06, 0.02, () => (ap.ver === 'VS' ? (mcp.vs >= 0 ? '+' : '-') + String(Math.abs(mcp.vs)).padStart(4, ' ') : ''));
      p.label('VERT SPEED', X(7), 0.044, { px: 0.0062 });
      this.knob(p, X(7), -0.016, { id: 'vsK', r: 0.009, h: 0.012, tip: 'Vertical speed wheel', get: () => mcp.vs / 500, wheel: (d) => { mcp.vs = clamp(mcp.vs + d * 100, -6000, 6000); } });
      this.pb(p, X(7) + 0.035, -0.03, { id: 'vs', label: 'V/S', top: '', bot: '', botCol: GREEN, get: () => ({ bot: ap.ver === 'VS' }), click: () => ap.setVer('VS'), w: 0.022, h: 0.014 });
      // CMD A / B, disengage bar
      this.pb(p, X(8) - 0.015, 0.02, { id: 'cmdA', label: 'CMD A', top: '', bot: '', botCol: GREEN, get: () => ({ bot: mcp.ap }), click: () => (mcp.ap ? ap.disconnectAP('MCP') : ap.engageAP()), w: 0.026, h: 0.016 });
      this.pb(p, X(8) + 0.017, 0.02, { id: 'cmdB', label: 'CMD B', top: '', bot: '', botCol: GREEN, get: () => ({ bot: mcp.ap && mcp.autoland }), click: () => { if (!mcp.ap) ap.engageAP(); mcp.autoland = !mcp.autoland; }, w: 0.026, h: 0.016 });
      this.toggle(p, X(8), -0.03, { id: 'disc', label: 'DISENGAGE', n: 2, get: () => (mcp.ap ? 0 : 1), set: (v) => { if (v) ap.disconnectAP('MCP'); } });
    }
    // EFIS control panels (both sides)
    for (const side of [0, 1]) {
      const s = side ? 1 : -1;
      const uE = s * (W / 2 + 0.11);
      if (Math.abs(uE) + 0.1 > zHalf) continue;
      const nd = () => this.nd[side];
      p.rect(uE, 0, 0.19, 0.094, { col: '#999', lw: 0.0012 });
      p.label(fam === 'airbus' ? 'EFIS' : 'EFIS', uE, 0.04, { px: 0.0065 });
      this.knob(p, uE - 0.06, 0.008, { id: 'baro' + side, r: 0.012, tip: 'Baro: click STD / QNH', get: () => (this.baroStd ? 0 : 0.8), click: () => { this.baroStd = !this.baroStd; } });
      this.lcd(p, uE - 0.06, -0.025, 0.045, 0.014, () => (this.baroStd !== false ? 'Std' : '1013'));
      const modes = ['ROSE', 'ARC'];
      this.knob(p, uE + 0.0, 0.008, { id: 'ndMode' + side, r: 0.011, tip: 'ND mode ROSE/ARC', get: () => (modes.indexOf(nd().mode) - 0.5) * 1.0, click: () => { nd().mode = nd().mode === 'ARC' ? 'ROSE' : 'ARC'; }, rclick: () => { nd().mode = nd().mode === 'ARC' ? 'ROSE' : 'ARC'; }, wheel: () => { nd().mode = nd().mode === 'ARC' ? 'ROSE' : 'ARC'; } });
      p.label('MODE', uE, -0.012, { px: 0.0055 });
      const ranges = [10, 20, 40, 80, 160, 320];
      this.knob(p, uE + 0.055, 0.008, { id: 'ndRange' + side, r: 0.011, tip: 'ND range', get: () => (ranges.indexOf(nd().range) - 2.5) * 0.5, click: () => { nd().range = ranges[Math.min(5, ranges.indexOf(nd().range) + 1)]; }, rclick: () => { nd().range = ranges[Math.max(0, ranges.indexOf(nd().range) - 1)]; }, wheel: (d) => { nd().range = ranges[clamp(ranges.indexOf(nd().range) + d, 0, 5)]; } });
      p.label('RANGE', uE + 0.055, -0.012, { px: 0.0055 });
      this.pb(p, uE - 0.02, -0.03, { id: 'fd' + side, label: 'FD', top: '', bot: '', botCol: GREEN, get: () => ({ bot: mcp.fd }), click: () => { mcp.fd = !mcp.fd; }, w: 0.02, h: 0.012, lbl: true });
      this.pb(p, uE + 0.012, -0.03, { id: 'ls' + side, label: 'LS', top: '', bot: '', botCol: GREEN, get: () => ({ bot: this.lsOn !== false }), click: () => { this.lsOn = this.lsOn === false; }, w: 0.02, h: 0.012 });
      this.pb(p, uE + 0.045, -0.03, { id: 'wx' + side, label: 'WXR', top: '', bot: '', botCol: GREEN, get: () => ({ bot: nd().wx }), click: () => { nd().wx = !nd().wx; }, w: 0.02, h: 0.012 });
      // master warning / caution
      const uM = s * (W / 2 + 0.245);
      if (Math.abs(uM) + 0.03 < zHalf) {
        const sys = this.sim.sys;
        this.pb(p, uM, 0.018, { id: 'mw' + side, label: '', top: 'MASTER', bot: 'WARN', topCol: RED, botCol: RED, get: () => { const on = sys.master.warn && (Date.now() / 400 | 0) % 2 === 0; return { top: on, bot: on }; }, click: () => { sys.master.warn = false; ap.apDiscAlert = 0; }, w: 0.034, h: 0.026 });
        this.pb(p, uM, -0.018, { id: 'mc' + side, label: '', top: 'MASTER', bot: 'CAUT', topCol: AMBER, botCol: AMBER, get: () => ({ top: sys.master.caut, bot: sys.master.caut }), click: () => { sys.master.caut = false; }, w: 0.034, h: 0.026 });
      }
    }
  }

  // ------------------------------------------------------------------------------ centre pedestal
  _pedestal() {
    const E = this.E, fam = this.fam, fm = this.sim.fm, sys = this.sim.sys, ap = this.sim.ap;
    const pw = clamp(0.44 * this.kW, 0.36, 0.5);
    const yTop = -0.76;
    const fy = this.floorY;
    // pedestal body
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.25, yTop - fy, pw), this.mat.panelEdge);
    body.position.copy(this.rel(0.12, (yTop + fy) / 2 - 0.01, 0)); this.group.add(body);
    // forward sloped section: CDUs / MCDUs
    const slope = 38 * DEG;
    const fwd = new Panel(this, { w: pw, h: 0.3, pos: this.rel(0.6, yTop + 0.04, 0), normal: V(-Math.sin(slope), Math.cos(slope), 0), up: V(Math.cos(slope), Math.sin(slope), 0), name: 'pedFwd' });
    this.cdu = this.sim.cdu;
    const cduW = pw / 2 - 0.012;
    for (const side of [0, 1]) {
      const u = (side ? 1 : -1) * (pw / 4);
      // screen
      this.screen(fwd, u, 0.075, cduW * 0.86, cduW * 0.72, (g, s) => drawCDU(g, s, { ...this.dispData }), { res: 512, rate: 6, name: 'CDU' + side });
      // keys
      const kw = cduW / 7.2;
      const lskY = (i) => 0.075 + cduW * 0.36 - (i + 0.6) * (cduW * 0.72 / 6.5);
      for (let i = 0; i < 6; i++) {
        this._key(fwd, u - cduW * 0.47, lskY(i), kw * 0.8, kw * 0.5, '', 'L' + (i + 1));
        this._key(fwd, u + cduW * 0.47, lskY(i), kw * 0.8, kw * 0.5, '', 'R' + (i + 1));
      }
      const pages = fam === 'airbus' ? [['DIR', 'DIR'], ['PROG', 'PROG'], ['PERF', 'PERF'], ['INIT', 'INIT'], ['RAD', 'RAD NAV'], ['FPLN', 'F-PLN']] : [['INIT', 'INIT REF'], ['FPLN', 'LEGS'], ['DIR', 'DEP ARR'], ['PERF', 'VNAV'], ['RAD', 'NAV RAD'], ['PROG', 'PROG']];
      pages.forEach(([k, l], i) => this._key(fwd, u - cduW * 0.42 + (i % 3) * kw * 1.25, -0.02 - Math.floor(i / 3) * kw * 0.7, kw * 1.1, kw * 0.55, l, k));
      this._key(fwd, u + cduW * 0.16, -0.02, kw * 0.9, kw * 0.55, 'PREV', 'PREV');
      this._key(fwd, u + cduW * 0.32, -0.02, kw * 0.9, kw * 0.55, 'NEXT', 'NEXT');
      this._key(fwd, u + cduW * 0.32, -0.02 - kw * 0.7, kw * 0.9, kw * 0.55, 'EXEC', 'EXEC');
      const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
      for (let i = 0; i < 26; i++) this._key(fwd, u - cduW * 0.02 + (i % 5) * kw * 0.95, -0.075 - Math.floor(i / 5) * kw * 0.62, kw * 0.8, kw * 0.5, letters[i], letters[i]);
      const nums = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', '/'];
      nums.forEach((nk, i) => this._key(fwd, u - cduW * 0.43 + (i % 3) * kw * 0.95, -0.075 - Math.floor(i / 3) * kw * 0.62, kw * 0.8, kw * 0.5, nk, nk));
      this._key(fwd, u + cduW * 0.45, -0.075 - 5 * kw * 0.62, kw * 0.8, kw * 0.5, 'CLR', 'CLR');
      this._key(fwd, u + cduW * 0.45 - kw * 0.95, -0.075 - 5 * kw * 0.62, kw * 0.8, kw * 0.5, 'SP', 'SP');
    }
    // throttle quadrant section (horizontal)
    const q = new Panel(this, { w: pw, h: 0.42, pos: this.rel(0.12, yTop, 0), normal: V(0, 1, 0), up: V(1, 0, 0), name: 'quadrant' });
    const nE = fm.eng.length;
    const thrSlotZ = (i) => (nE === 2 ? (i ? 0.045 : -0.045) : (-0.09 + i * 0.06));
    for (let i = 0; i < nE; i++) q.rect(-thrSlotZ(i) * -1, 0.04, 0.012, 0.2, { col: '#111', fill: '#0c0d0e' });
    // thrust levers: pivot below the quadrant surface, rotate about the aircraft's Z axis
    this.thrLevers = [];
    const detLabels = fam === 'airbus' ? [['TOGA', 1], ['FLX MCT', 0.95], ['CL', 0.82], ['IDLE', 0], ['REV', -0.6]] : [['', 1], ['', 0]];
    detLabels.forEach(([l, v]) => { const a = lerp(-0.55, 0.55, (v + 0.6) / 1.6); q.label(l, -0.13, 0.04 + Math.sin(a) * 0.12, { px: 0.0075, align: 'right' }); });
    for (let i = 0; i < nE; i++) {
      const piv = new THREE.Group(); piv.position.copy(this.rel(0.16, yTop - 0.11, thrSlotZ(i))); this.group.add(piv);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.24, 0.012), this.mat.lever); arm.position.y = 0.12; piv.add(arm);
      const hnd = new THREE.Mesh(fam === 'airbus' ? new THREE.BoxGeometry(0.04, 0.03, nE === 2 ? 0.075 : 0.05) : new THREE.CylinderGeometry(0.014, 0.014, nE === 2 ? 0.08 : 0.055, 20), fam === 'airbus' ? this.mat.lever : this.mat.handleW);
      if (fam !== 'airbus') hnd.rotation.x = Math.PI / 2;
      hnd.position.set(0, 0.25, i < nE / 2 ? 0.012 : -0.012); piv.add(hnd);
      // TOGA / autothrottle disconnect buttons
      const btn = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.008, 0.016), fam === 'airbus' ? this.mat.red : this.mat.black); btn.position.set(fam === 'airbus' ? 0 : -0.018, 0.268, i < nE / 2 ? -0.02 : 0.02); piv.add(btn);
      // reverse thrust lever (Boeing piggy-back)
      let rv = null;
      if (fam !== 'airbus') { rv = new THREE.Group(); rv.position.set(0.012, 0.2, 0); piv.add(rv); const rl = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.01, 0.012), this.mat.lever); rl.position.x = 0.015; rv.add(rl); }
      const lv = { piv, rv, ang: 0, rvAng: 0, i };
      this.thrLevers.push(lv);
      this._reg({ id: 'thr' + i, kind: 'lever', tip: 'Thrust levers (wheel, click = advance detent, right-click = retard / reverse)', act: (a, d) => {
        const L = this.sim.lever; const cur = L.value;
        const det = fam === 'airbus' ? [-1, 0, 0.82, 0.95, 1] : null;
        if (a === 'wheel') this.sim.setLever(clamp(cur + d * 0.05, -1, 1));
        else if (fam === 'airbus') { let idx = det.findIndex((v) => v > cur + 1e-3); if (a === 'click') this.sim.setLever(idx < 0 ? 1 : det[idx]); else { const dn = [...det].reverse().find((v) => v < cur - 1e-3); this.sim.setLever(dn === undefined ? -1 : dn); } }
        else this.sim.setLever(clamp(cur + (a === 'click' ? 0.1 : -0.1), -1, 1));
      }, sync: () => {} }, [arm, hnd, btn]);
    }
    q.label(fam === 'airbus' ? '' : 'REV', 0.0, -0.08, { px: 0.007 });
    // speedbrake lever (left)
    const sbPiv = new THREE.Group(); sbPiv.position.copy(this.rel(0.12, yTop - 0.06, -pw / 2 + 0.035)); this.group.add(sbPiv);
    const sbArm = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.14, 0.01), this.mat.lever); sbArm.position.y = 0.07; sbPiv.add(sbArm);
    const sbH = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.022, 0.03), this.mat.handleW); sbH.position.y = 0.145; sbPiv.add(sbH);
    q.label('SPEED BRAKE', -pw / 2 + 0.035, 0.17, { px: 0.0065 }); q.label('RET', -pw / 2 + 0.035, 0.13, { px: 0.0055 }); q.label('FULL', -pw / 2 + 0.035, -0.08, { px: 0.0055 });
    q.label('ARM', -pw / 2 + 0.07, 0.115, { px: 0.0055 });
    this._reg({ id: 'spdbrk', kind: 'lever', tip: 'Speed brake: wheel extend/retract, click ARM ground spoilers', act: (a, d) => { if (a === 'wheel') { fm.ctl.speedbrake = clamp(fm.ctl.speedbrake - d * 0.25, 0, 1); if (fm.ctl.speedbrake > 0) fm.ctl.spoilersArmed = false; } else if (a === 'click') { fm.ctl.spoilersArmed = !fm.ctl.spoilersArmed; fm.ctl.speedbrake = 0; } else fm.ctl.speedbrake = fm.ctl.speedbrake > 0 ? 0 : 1; }, ang: 0,
      sync(dt) { const tg = fm.ctl.spoilersArmed ? 0.12 : -fm.ctl.speedbrake * 0.75; this.ang += (tg - this.ang) * Math.min(1, dt * 8); sbPiv.rotation.z = this.ang; sbH.position.y = fm.ctl.spoilersArmed ? 0.155 : 0.145; } }, [sbArm, sbH]);
    // flap lever (right)
    const fPiv = new THREE.Group(); fPiv.position.copy(this.rel(0.12, yTop - 0.06, pw / 2 - 0.035)); this.group.add(fPiv);
    const fArm = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.13, 0.01), this.mat.lever); fArm.position.y = 0.065; fPiv.add(fArm);
    const fH = new THREE.Mesh(fam === 'airbus' ? new THREE.BoxGeometry(0.04, 0.025, 0.035) : new THREE.BoxGeometry(0.05, 0.03, 0.02), fam === 'airbus' ? this.mat.handleW : this.mat.handleW); fH.position.y = 0.135; fPiv.add(fH);
    const det = flapDetents(this.t);
    q.label('FLAPS', pw / 2 - 0.035, 0.17, { px: 0.0065 });
    det.forEach((dd, i) => { const a = 0.35 - (i / Math.max(1, det.length - 1)) * 0.8; q.label(dd.label, pw / 2 - 0.075, 0.04 + Math.sin(a) * 0.13, { px: 0.0058, align: 'right' }); });
    this._reg({ id: 'flaps', kind: 'lever', tip: 'Flap lever: wheel / click = next, right-click = previous', ang: 0, act: (a, d) => { const n = det.length - 1; if (a === 'click') fm.ctl.flapIdx = Math.min(n, fm.ctl.flapIdx + 1); else if (a === 'rclick') fm.ctl.flapIdx = Math.max(0, fm.ctl.flapIdx - 1); else fm.ctl.flapIdx = clamp(fm.ctl.flapIdx - d, 0, n); },
      sync(dt) { const tg = 0.35 - (fm.ctl.flapIdx / Math.max(1, det.length - 1)) * 0.8; this.ang += (tg - this.ang) * Math.min(1, dt * 8); fPiv.rotation.z = this.ang; } }, [fArm, fH]);
    // aft section: engine masters / fuel control, mode selector, parking brake, radios, transponder
    const aft = new Panel(this, { w: pw, h: 0.5, pos: this.rel(-0.33, yTop + 0.005, 0), normal: V(0, 1, 0), up: V(1, 0, 0), name: 'pedAft' });
    aft.rect(0, 0.19, pw - 0.02, 0.1, { col: '#bbb' });
    aft.label(fam === 'airbus' ? 'ENG' : 'FUEL CONTROL', 0, 0.235, { px: 0.0075 });
    for (let i = 0; i < nE; i++) {
      const u = nE === 2 ? (i ? 0.05 : -0.05) : -0.105 + i * 0.07;
      this.toggle(aft, u, 0.185, { id: 'master' + i, label: fam === 'airbus' ? `MASTER ${i + 1}` : `ENG ${i + 1}`, n: 2, get: () => (sys.sw.engMaster[i] ? 1 : 0), set: (v) => { sys.sw.engMaster[i] = !!v; }, labels: fam === 'airbus' ? ['OFF', 'ON'] : ['CUTOFF', 'RUN'] });
      this.annun(aft, u, 0.155, { text: 'FIRE', w: 0.026, h: 0.01, col: RED, get: () => fm.eng[i].fire });
      this.annun(aft, u, 0.143, { text: 'FAULT', w: 0.026, h: 0.01, col: AMBER, get: () => sys.sw.engMaster[i] && !fm.eng[i].running && fm.eng[i].n2 < 15 && !fm.eng[i].starter });
    }
    // Airbus engine mode selector (CRANK / NORM / IGN START)
    const modes = ['CRANK', 'NORM', 'START'];
    if (fam === 'airbus') {
      aft.label('MODE', 0, 0.21, { px: 0.006 });
      this.knob(aft, 0, 0.19, { id: 'engMode', r: 0.013, tip: 'Engine mode selector: CRANK / NORM / IGN START', get: () => (modes.indexOf(sys.sw.ignSel) - 1) * 0.7, click: () => { sys.sw.ignSel = modes[Math.min(2, modes.indexOf(sys.sw.ignSel) + 1)]; }, rclick: () => { sys.sw.ignSel = modes[Math.max(0, modes.indexOf(sys.sw.ignSel) - 1)]; }, wheel: (d) => { sys.sw.ignSel = modes[clamp(modes.indexOf(sys.sw.ignSel) + d, 0, 2)]; } });
      aft.label('CRANK', -0.025, 0.205, { px: 0.0048 }); aft.label('NORM', 0, 0.214, { px: 0.0048 }); aft.label('IGN START', 0.03, 0.205, { px: 0.0048 });
    }
    // parking brake
    aft.label('PARK BRK', fam === 'airbus' ? 0.07 : -0.12, 0.04, { px: 0.007 });
    const pbk = new THREE.Group(); pbk.position.copy(this.rel(-0.33 - 0.0 + 0.0, yTop + 0.02, fam === 'airbus' ? 0.07 : -0.12)); this.group.add(pbk);
    const pbH = new THREE.Mesh(fam === 'airbus' ? new THREE.CylinderGeometry(0.018, 0.018, 0.02, 20) : new THREE.BoxGeometry(0.06, 0.02, 0.03), this.mat.red); pbH.position.y = 0.015; pbk.add(pbH);
    this._reg({ id: 'parkBrake', kind: 'lever', tip: 'Parking brake', ang: 0, act: () => { fm.ctl.park = !fm.ctl.park; }, sync(dt) { const tg = fm.ctl.park ? 1 : 0; this.ang += (tg - this.ang) * Math.min(1, dt * 8); pbk.rotation.y = this.ang * (Math.PI / 2); pbH.position.y = 0.015 + this.ang * 0.006; } }, [pbH]);
    // Family-specific systems page selector: ECAM on Airbus, systems synoptic pages on other fleets.
    {
      const pages = fam === 'airbus' ? ['ELEC', 'HYD', 'FUEL', 'BLEED', 'DOOR', 'WHEEL'] : ['OVERVIEW', 'ELEC', 'HYD', 'FUEL', 'BLEED', 'WHEEL'];
      const short = { OVERVIEW: 'STAT', ELEC: 'ELEC', HYD: 'HYD', FUEL: 'FUEL', BLEED: 'AIR', DOOR: 'DOOR', WHEEL: 'WHEEL' };
      const step = Math.min(0.047, (pw - 0.06) / Math.max(1, pages.length - 1));
      pages.forEach((pg, i) => this.pb(aft, -((pages.length - 1) * step) / 2 + i * step, 0.1, { id: 'sd' + pg, label: '', top: '', bot: short[pg], botCol: WHITE, get: () => ({ bot: this.sdPage === pg, bt: short[pg] }), click: () => { this.sdPage = pg; }, w: 0.038, h: 0.016 }));
      aft.label(fam === 'airbus' ? 'ECAM CONTROL' : 'SYSTEMS', 0, 0.125, { px: 0.0065 });
    }
    // RMP / radio panel
    aft.rect(0, -0.02, pw - 0.04, 0.08, { col: '#bbb' }); aft.label('RADIO', -pw / 2 + 0.05, 0.012, { px: 0.0065 });
    this.lcd(aft, -0.07, -0.025, 0.08, 0.02, () => this.sim.comActive ? this.sim.comActive() : '118.000', { col: '#ffaa30' });
    this.lcd(aft, 0.07, -0.025, 0.08, 0.02, () => this.sim.comStby ? this.sim.comStby() : '121.500', { col: '#ffaa30' });
    this.pb(aft, 0, -0.025, { id: 'comSwap', label: '⇄', top: '', bot: '', get: () => ({}), click: () => this.sim.comSwap && this.sim.comSwap(), w: 0.024, h: 0.012, lbl: true });
    this.knob(aft, 0.13, -0.025, { id: 'comTune', r: 0.012, tip: 'COM standby tuning (wheel = 25 kHz, right-click = 1 MHz mode)', get: () => (this.sim.comStbyNum ? this.sim.comStbyNum() * 8 : 0), wheel: (d) => this.sim.comTune && this.sim.comTune(d * (this.comCoarse ? 1 : 0.025)), click: () => { this.comCoarse = !this.comCoarse; }, rclick: () => { this.comCoarse = !this.comCoarse; } });
    // transponder
    aft.rect(0, -0.13, pw - 0.04, 0.06, { col: '#bbb' }); aft.label('ATC / TCAS', -pw / 2 + 0.06, -0.108, { px: 0.0062 });
    this.lcd(aft, -0.02, -0.135, 0.06, 0.018, () => sys.sw.squawk, { col: '#ffaa30' });
    const xm = ['STBY', 'XPNDR', 'TA/RA'];
    this.knob(aft, 0.09, -0.135, { id: 'xpdr', r: 0.011, tip: 'Transponder mode', get: () => (xm.indexOf(sys.sw.xpdr) - 1) * 0.7, click: () => { sys.sw.xpdr = xm[Math.min(2, xm.indexOf(sys.sw.xpdr) + 1)]; }, rclick: () => { sys.sw.xpdr = xm[Math.max(0, xm.indexOf(sys.sw.xpdr) - 1)]; }, wheel: (d) => { sys.sw.xpdr = xm[clamp(xm.indexOf(sys.sw.xpdr) + d, 0, 2)]; } });
    this.lcd(aft, 0.09, -0.115, 0.04, 0.01, () => sys.sw.xpdr, { col: '#ffffff' });
    // rudder trim
    aft.label('RUD TRIM', 0, -0.2, { px: 0.0065 });
    this.knob(aft, 0, -0.225, { id: 'rudTrim', r: 0.012, tip: 'Rudder trim', get: () => (this.sim.rudTrim || 0) * 6, wheel: (d) => { this.sim.rudTrim = clamp((this.sim.rudTrim || 0) + d * 0.02, -0.4, 0.4); }, click: () => { this.sim.rudTrim = 0; } });
    // pitch trim wheels (Boeing) on pedestal sides
    this.trimWheels = [];
    if (fam !== 'airbus' || true) {
      for (const side of [-1, 1]) {
        const tw = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.03, 40), new THREE.MeshStandardMaterial({ color: 0x202224, roughness: 0.5 }));
        tw.rotation.x = Math.PI / 2; tw.position.copy(this.rel(0.05, yTop - 0.12, side * (pw / 2 + 0.012))); this.group.add(tw);
        const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.005, 0.032), this.mat.white); stripe.position.set(0.1, 0, 0); tw.add(stripe);
        this.trimWheels.push(tw);
      }
    }
  }
  _key(panel, u, v, w, h, label, key) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.006), this.mat.dark); m.position.set(u, v, 0.003); panel.group.add(m);
    if (label) panel.label(label, u, v, { px: Math.min(0.0068, h * 0.55), col: '#f0f0f0' });
    else panel.rect(u, v, w * 0.5, h * 0.2, { col: '#ddd', lw: 0.001 });
    return this._reg({ id: 'key' + key, kind: 'key', tip: `CDU ${label || key}`, press: 0, act: () => { this.sim.cdu.key(key); this._keyPress = m; m.position.z = 0.0015; setTimeout(() => (m.position.z = 0.003), 120); }, sync: () => {} }, [m]);
  }

  // ------------------------------------------------------------------------------ overhead panel
  _overhead() {
    const fam = this.fam, sys = this.sim.sys, s = sys.sw, fm = this.sim.fm;
    const ow = clamp(0.86 * this.kW, 0.62, 0.95);
    const slope = 22 * DEG;
    // overhead runs from above the windshield back over the pilots' heads
    const hY = 0.48;
    const p = new Panel(this, { w: ow, h: 0.95, pos: this.rel(0.12, hY, 0), normal: V(-Math.sin(slope), -Math.cos(slope), 0), up: V(-Math.cos(slope), Math.sin(slope), 0), name: 'overhead', ppm: 1000 });
    // In panel coords: +v goes aft (toward the rear of the cockpit), +u to the right as seen looking up & forward.
    // We flip sign of v so the front (near windshield) rows are at negative v.
    const row = (k) => -0.38 + k * 0.105;
    const sec = (u, v, w, h, t) => { p.rect(u, v, w, h, { col: '#e8e8e8', lw: 0.0012 }); p.label(t, u, v + h / 2 - 0.008, { px: 0.0078 }); };
    const ON = (get, set, lbl, opts = {}) => (u, v) => (fam === 'airbus' ? this.pb(p, u, v, { id: lbl, label: lbl, top: opts.top || 'FAULT', bot: opts.bot || 'OFF', botCol: opts.botCol || WHITE, get: () => { const st = get(); return opts.inv ? { bot: st, top: opts.fault && opts.fault() } : { bot: !st, top: opts.fault && opts.fault(), bt: opts.bt, ...(opts.extra ? opts.extra() : {}) }; }, click: () => set(!get()) }) : this.toggle(p, u, v, { id: lbl, label: lbl, n: 2, get: () => (get() ? 1 : 0), set: (x) => set(!!x) }));
    // ---- row 0: lights (front, nearest windshield as on real flight decks: EXT LT on the lower overhead)
    sec(0, row(0) + 0.01, ow - 0.03, 0.09, 'EXT LT');
    const L = s.lights;
    const ext = [
      ['STROBE', () => (L.strobe ? 2 : 0), (v) => { L.strobe = v > 0; }, 3, ['OFF', 'AUTO', 'ON']],
      ['BEACON', () => (L.beacon ? 1 : 0), (v) => { L.beacon = !!v; }, 2, ['OFF', 'ON']],
      ['WING', () => (L.wing ? 1 : 0), (v) => { L.wing = !!v; }, 2, ['OFF', 'ON']],
      ['NAV & LOGO', () => (L.nav ? (L.logo ? 2 : 1) : 0), (v) => { L.nav = v > 0; L.logo = v > 1; }, 3, ['OFF', '1', '2']],
      ['RWY TURN OFF', () => (L.turnoff ? 1 : 0), (v) => { L.turnoff = !!v; }, 2, ['OFF', 'ON']],
      ['LAND L', () => (L.landing ? 2 : 0), (v) => { L.landing = v > 1; }, 3, ['RETRACT', 'OFF', 'ON']],
      ['LAND R', () => (L.landing ? 2 : 0), (v) => { L.landing = v > 1; }, 3, ['RETRACT', 'OFF', 'ON']],
      ['NOSE', () => (L.taxi ? (this.toLight ? 2 : 1) : 0), (v) => { L.taxi = v > 0; this.toLight = v > 1; }, 3, ['OFF', 'TAXI', 'T.O.']],
    ];
    ext.forEach(([lbl, get, set, n, labels], i) => this.toggle(p, -ow / 2 + 0.05 + i * ((ow - 0.1) / (ext.length - 1)), row(0) - 0.005, { id: 'ext' + lbl, label: lbl, n, get, set, labels }));
    // ---- row 1: signs, interior lights, wipers
    sec(-ow / 4, row(1) + 0.01, ow / 2 - 0.03, 0.09, 'SIGNS / INT LT');
    this.toggle(p, -ow / 2 + 0.05, row(1) - 0.005, { id: 'seatbelt', label: 'SEAT BELTS', n: 2, get: () => (s.seatbelt ? 1 : 0), set: (v) => { s.seatbelt = !!v; this.sim.onChime && this.sim.onChime(); }, labels: ['OFF', 'ON'] });
    this.toggle(p, -ow / 2 + 0.12, row(1) - 0.005, { id: 'nosmoke', label: 'NO SMOKING', n: 2, get: () => (s.noSmoking ? 1 : 0), set: (v) => { s.noSmoking = !!v; }, labels: ['OFF', 'ON'] });
    this.toggle(p, -ow / 2 + 0.19, row(1) - 0.005, { id: 'dome', label: 'DOME', n: 2, get: () => (L.dome ? 1 : 0), set: (v) => { L.dome = !!v; }, labels: ['OFF', 'BRT'] });
    this.knob(p, -ow / 2 + 0.26, row(1) - 0.005, { id: 'integ', label: 'INTEG LT', r: 0.01, tip: 'Panel integral lighting (wheel)', get: () => L.panel * 4 - 2, wheel: (d) => { L.panel = clamp(L.panel + d * 0.1, 0, 1); }, click: () => { L.panel = L.panel > 0 ? 0 : 0.7; } });
    this.knob(p, -ow / 2 + 0.32, row(1) - 0.005, { id: 'flood', label: 'FLOOD LT', r: 0.01, tip: 'Flood light (wheel)', get: () => L.flood * 4 - 2, wheel: (d) => { L.flood = clamp(L.flood + d * 0.1, 0, 1); }, click: () => { L.flood = L.flood > 0 ? 0 : 0.6; } });
    sec(ow / 4, row(1) + 0.01, ow / 2 - 0.03, 0.09, 'WIPER / ANTI ICE');
    const wm = ['OFF', 'SLOW', 'FAST'];
    this.knob(p, 0.06, row(1) - 0.005, { id: 'wiper', label: 'WIPER', r: 0.01, tip: 'Windshield wipers', get: () => (s.wipers - 1) * 0.7, click: () => { s.wipers = Math.min(2, s.wipers + 1); }, rclick: () => { s.wipers = Math.max(0, s.wipers - 1); }, wheel: (d) => { s.wipers = clamp(s.wipers + d, 0, 2); } });
    ON(() => s.wingAI, (v) => (s.wingAI = v), 'WING A.ICE', { bot: 'ON', botCol: BLUE, inv: true })(0.13, row(1) - 0.005);
    ON(() => s.engAI, (v) => (s.engAI = v), 'ENG A.ICE', { bot: 'ON', botCol: BLUE, inv: true })(0.19, row(1) - 0.005);
    ON(() => s.probeHeat, (v) => (s.probeHeat = v), 'PROBE HEAT', { bot: 'ON', botCol: BLUE, inv: true })(0.25, row(1) - 0.005);
    ON(() => s.yawDamper, (v) => (s.yawDamper = v), 'YAW DAMPER', { inv: false })(0.32, row(1) - 0.005);
    // ---- row 2: APU & air
    sec(-ow / 4, row(2) + 0.01, ow / 2 - 0.03, 0.09, 'APU');
    this.pb(p, -ow / 2 + 0.06, row(2) - 0.005, { id: 'apuMaster', label: 'APU MASTER', top: 'FAULT', bot: 'ON', botCol: BLUE, get: () => ({ bot: s.apuMaster }), click: () => { s.apuMaster = !s.apuMaster; } });
    this.pb(p, -ow / 2 + 0.12, row(2) - 0.005, { id: 'apuStart', label: 'APU START', top: 'AVAIL', bot: 'ON', topCol: GREEN, botCol: BLUE, get: () => ({ top: sys.apuAvail, bot: sys.apuStarting || s.apuStart }), click: () => { if (s.apuMaster) s.apuStart = true; } });
    this.lcd(p, -ow / 2 + 0.2, row(2) - 0.005, 0.05, 0.016, () => `${Math.round(sys.apuN)}%`, { col: '#33ee55' });
    this.pb(p, -ow / 2 + 0.28, row(2) - 0.005, { id: 'apuBleed', label: 'APU BLEED', top: 'FAULT', bot: 'ON', botCol: BLUE, get: () => ({ bot: s.apuBleed }), click: () => { s.apuBleed = !s.apuBleed; } });
    sec(ow / 4, row(2) + 0.01, ow / 2 - 0.03, 0.09, 'AIR COND');
    this.pb(p, 0.06, row(2) - 0.005, { id: 'pack1', label: 'PACK 1', top: 'FAULT', bot: 'OFF', get: () => ({ bot: !s.packs[0] }), click: () => { s.packs[0] = !s.packs[0]; } });
    this.pb(p, 0.12, row(2) - 0.005, { id: 'pack2', label: 'PACK 2', top: 'FAULT', bot: 'OFF', get: () => ({ bot: !s.packs[1] }), click: () => { s.packs[1] = !s.packs[1]; } });
    this.lcd(p, 0.22, row(2) - 0.005, 0.07, 0.016, () => `CAB ${Math.round(sys.cabinAlt / 10) * 10}`, { col: '#33ee55' });
    // ---- row 3: electrical
    sec(0, row(3) + 0.01, ow - 0.03, 0.09, 'ELEC');
    this.pb(p, -ow / 2 + 0.06, row(3) - 0.005, { id: 'bat1', label: 'BAT 1', get: () => ({ bot: !s.bat }), click: () => { s.bat = !s.bat; } });
    this.pb(p, -ow / 2 + 0.12, row(3) - 0.005, { id: 'bat2', label: 'BAT 2', get: () => ({ bot: !s.bat }), click: () => { s.bat = !s.bat; } });
    this.lcd(p, -ow / 2 + 0.09, row(3) + 0.03, 0.05, 0.014, () => `${sys.batV.toFixed(1)}V`, { col: '#33ee55' });
    this.pb(p, 0, row(3) - 0.005, { id: 'extPwr', label: 'EXT PWR', top: 'AVAIL', bot: 'ON', topCol: GREEN, botCol: BLUE, get: () => ({ top: sys.gpuAvail && !s.extPwr, bot: s.extPwr && sys.gpuAvail }), click: () => { s.extPwr = !s.extPwr; } });
    fm.eng.forEach((e, i) => this.pb(p, 0.1 + i * 0.055, row(3) - 0.005, { id: 'gen' + i, label: `GEN ${i + 1}`, get: () => ({ bot: !s.gen[i], top: s.gen[i] && !e.running }), click: () => { s.gen[i] = !s.gen[i]; } }));
    // ---- row 4: fuel
    sec(0, row(4) + 0.01, ow - 0.03, 0.09, 'FUEL');
    const fp = (arr, k, lbl, u) => this.pb(p, u, row(4) - 0.005, { id: lbl, label: lbl, top: 'FAULT', bot: 'OFF', get: () => ({ bot: !s[arr][k], top: s[arr][k] && !sys.ac }), click: () => { s[arr][k] = !s[arr][k]; } });
    fp('pumpL', 0, 'L TK 1', -ow / 2 + 0.06); fp('pumpL', 1, 'L TK 2', -ow / 2 + 0.115);
    fp('pumpC', 0, 'CTR 1', -0.03); fp('pumpC', 1, 'CTR 2', 0.03);
    fp('pumpR', 0, 'R TK 1', ow / 2 - 0.115); fp('pumpR', 1, 'R TK 2', ow / 2 - 0.06);
    this.pb(p, -ow / 2 + 0.2, row(4) - 0.005, { id: 'xfeed', label: 'X FEED', top: 'OPEN', bot: 'ON', topCol: GREEN, botCol: BLUE, get: () => ({ top: s.xfeed, bot: s.xfeed }), click: () => { s.xfeed = !s.xfeed; } });
    // ---- row 5: hydraulics & engine start (Boeing start switches)
    sec(-ow / 4, row(5) + 0.01, ow / 2 - 0.03, 0.09, 'HYD');
    this.pb(p, -ow / 2 + 0.06, row(5) - 0.005, { id: 'elecPump1', label: 'ELEC PUMP 1', get: () => ({ bot: !s.hydElec[0], top: sys.hydP[0] < 1500 }), click: () => { s.hydElec[0] = !s.hydElec[0]; } });
    this.pb(p, -ow / 2 + 0.13, row(5) - 0.005, { id: 'elecPump2', label: 'ELEC PUMP 2', get: () => ({ bot: !s.hydElec[1], top: sys.hydP[1] < 1500 }), click: () => { s.hydElec[1] = !s.hydElec[1]; } });
    this.lcd(p, -ow / 2 + 0.22, row(5) - 0.005, 0.07, 0.016, () => `${Math.round(sys.hydP[0] / 100) * 100}/${Math.round(sys.hydP[1] / 100) * 100}`, { col: '#33ee55' });
    sec(ow / 4, row(5) + 0.01, ow / 2 - 0.03, 0.09, fam === 'airbus' ? 'ENG MAN START' : 'ENGINE START');
    fm.eng.forEach((e, i) => {
      if (fam === 'airbus') this.pb(p, 0.07 + i * 0.06, row(5) - 0.005, { id: 'manStart' + i, label: `ENG ${i + 1}`, top: '', bot: 'ON', botCol: BLUE, get: () => ({ bot: s.engStart[i] }), click: () => { s.engStart[i] = !s.engStart[i]; } });
      else this.toggle(p, 0.07 + i * 0.06, row(5) - 0.005, { id: 'start' + i, label: `ENG ${i + 1}`, n: 2, get: () => (s.engStart[i] ? 1 : 0), set: (v) => { s.engStart[i] = !!v; }, labels: ['OFF', 'GRD'] });
      this.annun(p, 0.07 + i * 0.06, row(5) - 0.032, { text: 'START\nVALVE', w: 0.03, h: 0.014, col: BLUE, get: () => e.starter && !e.running });
    });
    // ---- row 6/7: ADIRS, calls, cockpit voice recorder (non-functional decoration but lit)
    sec(0, row(6) + 0.01, ow - 0.03, 0.09, 'ADIRS / CALLS / RCDR');
    for (let i = 0; i < 3; i++) { const u = -ow / 2 + 0.07 + i * 0.08; this.knob(p, u, row(6) - 0.005, { id: 'adir' + i, label: `IR ${i + 1}`, r: 0.009, tip: 'ADIRS mode (NAV)', get: () => 0.6, click: () => {} }); this.annun(p, u, row(6) - 0.032, { text: 'ON BAT', w: 0.026, h: 0.01, col: AMBER, get: () => s.bat && !sys.ac }); }
    this.pb(p, 0.1, row(6) - 0.005, { id: 'callFwd', label: 'FWD CALL', top: 'CALL', bot: '', topCol: AMBER, get: () => ({}), click: () => this.sim.onChime && this.sim.onChime() });
    this.pb(p, 0.17, row(6) - 0.005, { id: 'callAft', label: 'AFT CALL', top: 'CALL', bot: '', topCol: AMBER, get: () => ({}), click: () => this.sim.onChime && this.sim.onChime() });
    this.pb(p, 0.24, row(6) - 0.005, { id: 'gndCtl', label: 'GND CTL', top: '', bot: 'ON', botCol: BLUE, get: () => ({ bot: true }), click: () => {} });
    // circuit breaker field (rear)
    p.rect(0, row(7.6), ow - 0.03, 0.17, { col: '#999', fill: '#2c3238' });
    p.label('CIRCUIT BREAKERS', 0, row(7.6) + 0.075, { px: 0.007 });
    const cbs = [];
    for (let r = 0; r < 5; r++) for (let c = 0; c < 22; c++) { const cg = new THREE.CylinderGeometry(0.0035, 0.0035, 0.008, 8); cg.rotateX(Math.PI / 2); cg.translate(-ow / 2 + 0.04 + c * ((ow - 0.08) / 21), row(7.6) - 0.06 + r * 0.03, 0.004); cbs.push(cg); }
    const cbm = new THREE.Mesh(mergeGeometries(cbs), this.mat.black); p.group.add(cbm);
    this.ovhd = p;
  }

  // ------------------------------------------------------------------------------ sidesticks / yokes / tiller
  _flightControls() {
    const E = this.E, fm = this.sim.fm;
    this.sticks = [];
    for (const side of [-1, 1]) {
      const z = side * this.zSeat;
      if (this.sidestick) {
        const zc = side * (this.zSeat + 0.33);
        const base = new THREE.Group(); base.position.copy(this.rel(0.22, this.consoleTopY + 0.02, zc)); this.group.add(base);
        const boot = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.045, 0.04, 20), this.mat.black); boot.position.y = 0.02; base.add(boot);
        const piv = new THREE.Group(); piv.position.y = 0.03; base.add(piv);
        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.07, 14), this.mat.black); shaft.position.y = 0.035; piv.add(shaft);
        const grip = new THREE.Mesh(new THREE.CapsuleGeometry(0.022, 0.08, 6, 16), this.mat.dark); grip.position.set(-0.006, 0.11, 0); grip.rotation.z = 0.18; piv.add(grip);
        const trig = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.025, 0.01), this.mat.black); trig.position.set(0.02, 0.1, 0); piv.add(trig);
        const apBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.006, 16), this.mat.red); apBtn.position.set(0.004, 0.16, side * 0.012); piv.add(apBtn);
        this._reg({ id: 'apDisc' + side, kind: 'pb', tip: 'Sidestick autopilot disconnect (red button)', act: () => this.sim.ap.disconnectAP('INSTINCTIVE'), sync: () => {} }, [apBtn]);
        // tiller (hand wheel)
        const til = new THREE.Group(); til.position.copy(this.rel(0.42, this.consoleTopY + 0.03, zc)); this.group.add(til);
        const tw = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.015, 28), this.mat.dark); til.add(tw);
        const th = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.05, 10), this.mat.dark); th.position.set(0.04, 0.03, 0); tw.add(th);
        this.sticks.push({ piv, til: tw, side, kind: 'stick' });
      } else {
        // control column with yoke
        const col = new THREE.Group(); col.position.copy(this.rel(0.66, this.floorY + 0.04, z)); this.group.add(col);
        const boot = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.06, 20), this.mat.black); boot.position.y = 0.03; col.add(boot);
        const piv = new THREE.Group(); piv.position.y = 0.05; col.add(piv);
        const cl = this.E.y - 0.42 - (this.E.y + this.floorY + 0.09);
        const colM = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, cl, 16), this.mat.dark); colM.position.y = cl / 2; colM.rotation.z = 0.12; piv.add(colM);
        const hub = new THREE.Group(); hub.position.set(-cl * 0.12 - 0.04, cl, 0); piv.add(hub);
        const hubM = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 0.1), this.mat.dark); hub.add(hubM);
        const wheel = new THREE.Group(); wheel.position.x = -0.05; hub.add(wheel);
        // yoke: two horns joined by a bar
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.035, 0.3), this.mat.dark); wheel.add(bar);
        for (const h of [-1, 1]) {
          const horn = new THREE.Mesh(new THREE.CapsuleGeometry(0.018, 0.12, 6, 12), this.mat.dark); horn.position.set(0, 0.04, h * 0.15); horn.rotation.x = h * 0.25; wheel.add(horn);
          const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.006, 12), h === -side ? this.mat.red : this.mat.black); btn.rotation.z = Math.PI / 2; btn.position.set(-0.02, 0.1, h * 0.15); wheel.add(btn);
          if (h === -side) this._reg({ id: 'apDisc' + side, kind: 'pb', tip: 'Yoke autopilot disconnect', act: () => this.sim.ap.disconnectAP('YOKE'), sync: () => {} }, [btn]);
        }
        const clip = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.07, 0.1), this.mat.metal); clip.position.set(-0.02, 0.0, 0); wheel.add(clip);
        this.sticks.push({ piv, wheel, side, kind: 'yoke' });
        // tiller on side wall
        const zc = side * (this.zSeat + 0.33);
        const til = new THREE.Group(); til.position.copy(this.rel(0.45, this.consoleTopY + 0.04, zc)); this.group.add(til);
        const tw = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.015, 28), this.mat.dark); til.add(tw);
        const th = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.05, 10), this.mat.dark); th.position.set(0.045, 0.03, 0); tw.add(th);
        this.sticks[this.sticks.length - 1].til = tw;
      }
    }
  }

  // ------------------------------------------------------------------------------ runtime
  setVisible(v) { this.group.visible = v; }
  get powered() { return this.sim.sys.dc && (this.sim.sys.ac || this.sim.sys.sw.bat); }
  update(dt, d) {
    const sys = this.sim.sys, fm = this.sim.fm, L = sys.sw.lights;
    this.dispData = d;
    d.powered = this.powered && sys.ac || (this.powered && sys.batV > 22);
    const lit = this.powered ? L.panel : 0;
    // panel backlighting
    for (const p of this.panels) { p.mesh.material[4].emissive.setRGB(1.0 * lit, 0.92 * lit, 0.78 * lit).multiplyScalar(0.9); }
    this.flood.intensity = this.powered ? L.flood * 1.6 : 0;
    this.dome.intensity = this.powered && L.dome ? 2.2 : 0;
    if (!this.group.visible) return;
    for (const c of this.controls) c.sync && c.sync(dt, lit);
    // displays
    for (const sc of this.screens) {
      sc.acc += dt * sc.rate;
      if (sc.acc >= 1) { sc.acc = 0; const g = sc.cv.getContext('2d'); try { sc.draw(g, sc.cv.width, d); } catch (e) { if (!this._dispErr) { this._dispErr = true; console.error('display', sc.name, e); } } sc.tex.needsUpdate = true; }
      sc.mesh.material.color.setScalar(d.powered ? 1 : 0.0);
    }
    // thrust levers follow the commanded lever position (autothrottle drives them on Boeing)
    const lv = this.sim.lever;
    this.thrLevers.forEach((tl, i) => {
      let v = lv.value;
      if (this.fam !== 'airbus' && this.sim.ap.mcp.at && this.sim.ap.thr !== 'MAN') v = fm.ctl.thr[i];
      const a = v >= 0 ? lerp(-0.45, 0.5, v) : -0.45;
      tl.ang += (a - tl.ang) * Math.min(1, dt * 10);
      tl.piv.rotation.z = -tl.ang;
      if (tl.rv) { const ra = fm.ctl.rev[i] ? -1.1 : 0; tl.rvAng += (ra - tl.rvAng) * Math.min(1, dt * 8); tl.rv.rotation.z = tl.rvAng; }
      if (this.fam === 'airbus' && v < 0) tl.piv.rotation.z = 0.45 + -v * 0.25;
    });
    // flight controls
    for (const s of this.sticks) {
      if (s.kind === 'stick') { s.piv.rotation.z = -fm.ctl.elev * 0.28 * (this.sim.stickPitch !== undefined ? 0 : 1) - (this.sim.stickPitch || 0) * 0.28; s.piv.rotation.x = (this.sim.stickRoll ?? fm.ctl.ail) * 0.3; }
      else { s.piv.rotation.z = -(this.sim.stickPitch ?? fm.ctl.elev) * 0.16; s.wheel.rotation.x = (this.sim.stickRoll ?? fm.ctl.ail) * 1.2; }
      if (s.til) s.til.rotation.y = -fm.ctl.tiller * 1.3;
    }
    if (this.pedals) for (const p of this.pedals) p.g.position.x = this.E.x + 0.82 + p.sign * fm.ctl.rud * 0.05;
    for (const tw of this.trimWheels) tw.rotation.y += 0; // trim wheel turning handled via trim rate
    if (this.trimWheels.length) { const tr = fm.ctl.trim; const dtr = tr - (this._lastTrim ?? tr); this._lastTrim = tr; for (const tw of this.trimWheels) tw.rotateY(dtr * 30); }
    // wipers
    const ws = sys.sw.wipers;
    if (ws > 0) {
      this.wiperPhase = (this.wiperPhase + dt * (ws === 2 ? 1.4 : 0.8)) % 1;
    } else if (this.wiperPhase > 0) {
      // Finish the current sweep and park instead of looping forever after OFF.
      this.wiperPhase += dt * 0.9;
      if (this.wiperPhase >= 1) this.wiperPhase = 0;
    }
    const wa = Math.sin(this.wiperPhase * Math.PI) * 1.4;
    for (const w of this.wipers) { w.quaternion.copy(w.userData.q0); w.rotateZ(-w.userData.side * wa); }
    this._updateWindshieldRain(dt, fm, ws);
  }

  _updateWindshieldRain(dt, fm, wiperSetting) {
    const rain = this.windshieldRain;
    if (!rain || !this.windshieldRainMesh) return;
    const weather = typeof window !== 'undefined' ? window.__skyreachWeatherSystem : null;
    const position = fm.pos;
    const sample = weather && position ? weather.sample(position.x, position.z) : null;
    const precipitation = clamp(sample?.precip || 0, 0, 1);
    const frameDt = clamp(dt || 0, 0, 0.12);
    rain.intensity += (precipitation - rain.intensity) * (1 - Math.exp(-frameDt * 2.8));
    this.windshieldRainMesh.visible = rain.intensity > 0.012;
    this.windshieldRainMesh.material.opacity = clamp(rain.intensity * 0.78, 0, 0.66);
    if (!this.windshieldRainMesh.visible) {
      rain.ctx.clearRect(0, 0, rain.W, rain.H);
      rain.texture.needsUpdate = true;
      return;
    }

    rain.acc += frameDt;
    if (rain.acc < 0.045) return;
    const step = rain.acc; rain.acc = 0;
    const ctx = rain.ctx;
    const px = (station) => ((station - rain.s0) / (rain.s1 - rain.s0)) * rain.W;
    const py = (angle) => (angle / 180) * rain.H;
    ctx.clearRect(0, 0, rain.W, rain.H);
    ctx.save();
    ctx.beginPath();
    rain.poly.forEach(([station, angle], index) => {
      const x = px(station), y = py(angle);
      if (index) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    });
    ctx.closePath(); ctx.clip();

    const airspeed = Math.max(0, fm.out?.tas || fm.out?.ias || 0);
    const flow = clamp(airspeed / 180, 0.2, 1.8);
    const phase = this.wiperPhase % 1;
    const sweep = Math.sin(phase * Math.PI);
    const wipeAngle = lerp(rain.minA, rain.maxA, sweep);
    for (let i = 0; i < rain.drops.length; i++) {
      const drop = rain.drops[i];
      drop.s += step * (0.18 + flow * 0.82) * (0.35 + rain.intensity);
      drop.a += step * (0.45 + rain.intensity * 3.2);
      if (drop.s > rain.maxS || drop.a > rain.maxA + 2 || !pointInPoly(drop.s, drop.a, rain.poly)) {
        rain.drops[i] = this._newWindshieldDrop(rain);
        continue;
      }
      const inWiperPath = (wiperSetting > 0 || this.wiperPhase > 0) && Math.abs(drop.a - wipeAngle) < 5.2 &&
        drop.s > rain.minS + (rain.maxS - rain.minS) * 0.12;
      if (inWiperPath) drop.alpha = Math.max(0, drop.alpha - step * 3.8);
      else drop.alpha = Math.min(0.62, drop.alpha + step * (0.12 + rain.intensity * 0.28));
      if (drop.alpha < 0.025) {
        rain.drops[i] = this._newWindshieldDrop(rain);
        continue;
      }
      const x = px(drop.s), y = py(drop.a);
      const length = (2.4 + flow * 5.5) * (0.55 + rain.intensity);
      ctx.strokeStyle = `rgba(210,235,250,${drop.alpha})`;
      ctx.lineWidth = drop.size * 1.05; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + length, y + length * 0.12); ctx.stroke();
      ctx.fillStyle = `rgba(245,250,255,${drop.alpha * 0.64})`;
      ctx.beginPath(); ctx.ellipse(x, y, drop.size * 1.15, drop.size * 2.0, -0.15, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
    rain.texture.needsUpdate = true;
  }

  _newWindshieldDrop(rain) {
    for (let tries = 0; tries < 32; tries++) {
      const s = rain.minS + Math.random() * (rain.maxS - rain.minS);
      const a = rain.minA + Math.random() * (rain.maxA - rain.minA);
      if (pointInPoly(s, a, rain.poly)) {
        return { s, a, alpha: 0.16 + Math.random() * 0.4, size: 0.7 + Math.random() * 1.4 };
      }
    }
    return { s: (rain.minS + rain.maxS) * 0.5, a: (rain.minA + rain.maxA) * 0.5, alpha: 0.2, size: 1 };
  }

  // ray pick; returns control or null
  pick(raycaster) {
    if (!this.group.visible) return null;
    const hits = raycaster.intersectObjects(this.hit, false);
    for (const h of hits) { if (h.distance > 2.5) break; const c = h.object.userData.ctl; if (c) return c; }
    return null;
  }
  // local eye position for a seat (0 = captain, 1 = first officer)
  eye(seat = 0) { return V(this.E.x, this.E.y, (seat ? 1 : -1) * this.zSeat); }
}
