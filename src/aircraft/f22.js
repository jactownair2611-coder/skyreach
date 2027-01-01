import * as THREE from 'three';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const mat = (color, metalness = 0.2, roughness = 0.55) =>
  new THREE.MeshStandardMaterial({ color, metalness, roughness, side: THREE.DoubleSide });

function addMesh(root, geometry, material, name, position = null) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  if (position) mesh.position.copy(position);
  root.add(mesh);
  return mesh;
}

// A smooth longitudinal loft gives the lifting body a real radome, shoulder and tapered aft body.
function fuselageLoft(hi) {
  const stations = [
    [9.45,.025,.035,0], [9.1,.18,.16,0], [8.45,.43,.31,0],
    [7.5,.68,.48,0], [6.3,.84,.65,0], [4.8,.94,.79,0],
    [2.8,1.02,.88,0], [.4,1.02,.9,0], [-2, .92,.83,0],
    [-4.1,.78,.7,0], [-5.8,.66,.57,0], [-7.2,.55,.48,0],
    [-8.5,.38,.34,0], [-9.25,.12,.12,0], [-9.4,.015,.02,0]
  ];
  const rings = hi ? 64 : 36, steps = hi ? 18 : 12;
  const pos = [], uv = [], idx = [];
  for (let s = 0; s < stations.length - 1; s++) {
    const a = stations[s], b = stations[s + 1];
    const count = s === 0 ? 0 : 1;
    if (count) continue;
  }
  for (let j = 0; j <= (stations.length - 1) * steps; j++) {
    const q = j / steps, k = Math.min(stations.length - 2, Math.floor(q));
    const u = q - k, p0 = stations[k], p1 = stations[k + 1];
    const smooth = u * u * (3 - 2 * u);
    const x = THREE.MathUtils.lerp(p0[0], p1[0], u);
    const ry = THREE.MathUtils.lerp(p0[1], p1[1], smooth);
    const rz = THREE.MathUtils.lerp(p0[2], p1[2], smooth);
    for (let i = 0; i <= rings; i++) {
      const a = i / rings * Math.PI * 2;
      const c = Math.cos(a), sn = Math.sin(a);
      // Slightly flattened chine section, not a circular tube.
      const y = ry * Math.sign(c) * Math.pow(Math.abs(c), .82) + .035 * Math.sin(a * 2);
      const z = rz * Math.sign(sn) * Math.pow(Math.abs(sn), .9);
      pos.push(x, y, z); uv.push(j / ((stations.length - 1) * steps), i / rings);
    }
  }
  const cols = rings + 1, rows = (stations.length - 1) * steps + 1;
  for (let j = 0; j < rows - 1; j++) for (let i = 0; i < rings; i++) {
    const a = j * cols + i, b = a + 1, c = a + cols, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

// Airfoil-based wing loft. Span stations carry sweep, taper, twist and a rounded tip.
function wingLoft(side, hi, isTail = false) {
  const stations = isTail
    ? [[1.25,1.8,2.0,0],[-.3,1.35,3.0,-.01],[-1.7,.82,4.15,-.025],[-2.5,.08,4.65,-.04]]
    : [[2.5,3.1,1.7,0],[1.0,2.75,3.2,-.015],[-1.25,2.05,4.8,-.04],[-3.8,1.25,6.3,-.075],[-5.45,.65,6.78,-.10],[-5.9,.08,6.9,-.12]];
  const chordSteps = hi ? 48 : 28, spanSteps = hi ? 18 : 10;
  const pos = [], uv = [], idx = [];
  const rows = (stations.length - 1) * spanSteps + 1;
  for (let j = 0; j < rows; j++) {
    const q = j / spanSteps, k = Math.min(stations.length - 2, Math.floor(q)), u = q - k;
    const a = stations[k], b = stations[k + 1];
    const sm = u * u * (3 - 2 * u);
    const xLE = THREE.MathUtils.lerp(a[0], b[0], sm);
    const chord = THREE.MathUtils.lerp(a[1], b[1], sm);
    const span = THREE.MathUtils.lerp(a[2], b[2], sm);
    const twist = THREE.MathUtils.lerp(a[3], b[3], sm);
    for (let i = 0; i <= chordSteps; i++) {
      const x = i / chordSteps;
      const thickness = 5 * .105 * chord * (.2969 * Math.sqrt(Math.max(.0001,x)) - .126*x - .3516*x*x + .2843*x*x*x - .1015*x*x*x*x);
      const camber = .018 * chord * Math.sin(Math.PI*x);
      const sweepOffset = -twist * x * chord;
      pos.push(xLE - x * chord + sweepOffset, camber + thickness, side * span);
      uv.push(x, j / (rows - 1));
    }
  }
  const cols = chordSteps + 1;
  for (let j = 0; j < rows - 1; j++) for (let i = 0; i < chordSteps; i++) {
    const a = j * cols + i, b = a + 1, c = a + cols, d = c + 1;
    if (side > 0) idx.push(a,c,b,b,c,d); else idx.push(a,b,c,b,d,c);
  }
  const upper = new THREE.BufferGeometry();
  upper.setAttribute('position', new THREE.Float32BufferAttribute(pos,3));
  upper.setAttribute('uv', new THREE.Float32BufferAttribute(uv,2));
  upper.setIndex(idx); upper.computeVertexNormals();
  // Close the pressure side with a second airfoil surface.
  const lowerPos = pos.slice();
  for (let n=0;n<lowerPos.length;n+=3) {
    const x = (n/3) % cols / chordSteps;
    const j = Math.floor((n/3)/cols);
    const q = j/(rows-1)*(stations.length-1), k=Math.min(stations.length-2,Math.floor(q)),u=q-k;
    const chord=THREE.MathUtils.lerp(stations[k][1],stations[k+1][1],u*u*(3-2*u));
    const th=5*.105*chord*(.2969*Math.sqrt(Math.max(.0001,x))-.126*x-.3516*x*x+.2843*x*x*x-.1015*x*x*x*x);
    lowerPos[n+1] -= 2*th;
  }
  const lower = new THREE.BufferGeometry();
  lower.setAttribute('position',new THREE.Float32BufferAttribute(lowerPos,3));
  lower.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  lower.setIndex(idx.slice().reverse()); lower.computeVertexNormals();
  const group = new THREE.Group();
  group.add(new THREE.Mesh(upper,new THREE.MeshStandardMaterial({color:0x68717a,metalness:.56,roughness:.43,side:THREE.DoubleSide})));
  group.add(new THREE.Mesh(lower,new THREE.MeshStandardMaterial({color:0x424a52,metalness:.48,roughness:.52,side:THREE.DoubleSide})));
  return group;
}

function addFin(root, side, material, hi) {
  const shape = new THREE.Shape();
  shape.moveTo(1.1,0); shape.quadraticCurveTo(.75,1.55,.18,2.45);
  shape.lineTo(-2.35,2.02); shape.quadraticCurveTo(-1.55,.85,-1.0,0); shape.closePath();
  const depth=hi?.18:.13;
  const geo=new THREE.ExtrudeGeometry(shape,{depth,bevelEnabled:true,bevelSegments:hi?4:2,bevelSize:.055,bevelThickness:.045,curveSegments:12});
  geo.translate(0,0,-depth/2);
  const fin=addMesh(root,geo,material,side<0?'f22-fin-left':'f22-fin-right');
  fin.position.set(-6.35,.68,side*2.12); fin.rotation.x=side*-24*Math.PI/180; fin.rotation.z=-9*Math.PI/180;
  return fin;
}

function addGear(root, kind, x, z, side, gearMat, tireMat, hi) {
  const group=new THREE.Group(); group.name=kind==='nose'?'gearNose':'gearMain'; group.position.set(x,-.05,z); root.add(group);
  const piston=new THREE.Group(); piston.position.y=-.12; group.add(piston);
  addMesh(piston,new THREE.CylinderGeometry(.055,.075,.78,hi?16:10),gearMat,'f22-gear-strut',V(0,-.39,0));
  const fork=new THREE.Mesh(new THREE.TorusGeometry(.20,.035,8,20,Math.PI),gearMat); fork.position.set(0,-.73,0); fork.rotation.z=Math.PI; piston.add(fork);
  const wheelGroup=new THREE.Group(); wheelGroup.position.set(0,-.86,0); piston.add(wheelGroup);
  const wheels=[];
  for(let i=0;i<(kind==='nose'?1:2);i++){
    const wheel=addMesh(wheelGroup,new THREE.CylinderGeometry(kind==='nose'?.23:.31,kind==='nose'?.23:.31,.14,hi?28:16),tireMat,'f22-wheel',V(0,0,(i-(kind==='nose'?0:.5))*.19));
    wheel.rotation.x=Math.PI/2; wheels.push(wheel);
  }
  return {kind,side,group,piston,wheels,len:.86,baseY:piston.position.y};
}

export function buildF22(t, airline, hi) {
  const root=new THREE.Group(); root.name='F22';
  const skin=mat(0x59636c,.62,.42), upper=mat(0x727b83,.58,.43), underside=mat(0x3b444d,.5,.55);
  const dark=mat(0x141a20,.45,.58), metal=mat(0x9ba4ab,.9,.25), tire=mat(0x111315,.02,.94);
  const canopyMat=new THREE.MeshPhysicalMaterial({color:0x6d9ba9,metalness:.48,roughness:.1,transparent:true,opacity:.72,clearcoat:1,clearcoatRoughness:.06,side:THREE.DoubleSide});
  addMesh(root,fuselageLoft(hi),skin,'f22-smooth-lifting-fuselage');
  const wingL=wingLoft(-1,hi); wingL.name='f22-left-diamond-wing'; root.add(wingL);
  const wingR=wingLoft(1,hi); wingR.name='f22-right-diamond-wing'; root.add(wingR);
  const tailL=wingLoft(-1,hi,true); tailL.name='f22-left-horizontal-tail'; root.add(tailL);
  const tailR=wingLoft(1,hi,true); tailR.name='f22-right-horizontal-tail'; root.add(tailR);

  // Sculpted canopy blister and its raised metallic sill.
  const canopyBase=new THREE.SphereGeometry(1,hi?64:32,hi?36:18);
  canopyBase.scale(1.9,.72,.82); canopyBase.translate(4.65,.89,0);
  addMesh(root,canopyBase,dark,'f22-canopy-sill');
  const canopy=new THREE.SphereGeometry(1,hi?64:32,hi?36:18,0,Math.PI*2,0,Math.PI*.55);
  canopy.scale(1.82,.70,.77); canopy.translate(4.68,.96,0);
  addMesh(root,canopy,canopyMat,'f22-gold-tinted-canopy');

  // Shaped intake ducts: rounded lips, dark recessed mouths and swept upper shoulders.
  for(const side of [-1,1]){
    const lipGeo=new THREE.TorusGeometry(.46,.075,12,40,Math.PI*1.5);
    const lip=addMesh(root,lipGeo,metal,'f22-intake-lip',V(1.0,-.02,side*2.0));
    lip.rotation.y=side*.18; lip.rotation.x=Math.PI/2;
    const mouth=new THREE.Shape(); mouth.moveTo(-.95,-.28); mouth.quadraticCurveTo(-.15,-.48,.92,-.30);
    mouth.lineTo(.92,.28); mouth.quadraticCurveTo(-.15,.43,-.95,.28); mouth.closePath();
    const mouthGeo=new THREE.ShapeGeometry(mouth,16); mouthGeo.rotateX(-Math.PI/2);
    addMesh(root,mouthGeo,dark,'f22-recessed-intake',V(1.05,.13,side*2.08));
    const shoulder=new THREE.SphereGeometry(1,hi?36:18,hi?20:10);
    shoulder.scale(1.85,.22,.83); shoulder.translate(.15,.12,side*2.36);
    addMesh(root,shoulder,upper,'f22-intake-shoulder');
  }

  addFin(root,-1,upper,hi); addFin(root,1,upper,hi);
  const engines=[];
  for(const side of [-1,1]){
    // The F-22's engines are buried in the aft fuselage; avoid exposed pod-like fairings.
    // A narrow blended shoulder only transitions the rear body into each nozzle.
    const shoulder = new THREE.SphereGeometry(1, hi ? 40 : 20, hi ? 24 : 12);
    shoulder.scale(1.85,.27,.48); shoulder.translate(-6.25,.02,side*.92);
    addMesh(root,shoulder,underside,'f22-integrated-engine-shoulder');
    const nozzleGroup=new THREE.Group(); nozzleGroup.position.set(-8.0,.02,side*1.18); root.add(nozzleGroup);
    const nozzle=new THREE.CylinderGeometry(.48,.55,1.12,hi?28:16,1,true); nozzle.rotateZ(Math.PI/2);
    addMesh(nozzleGroup,nozzle,metal,'f22-faceted-exhaust');
    const inner=new THREE.CylinderGeometry(.39,.43,.94,hi?28:16,1,true); inner.rotateZ(Math.PI/2);
    addMesh(nozzleGroup,inner,dark,'f22-nozzle-inner');
    const petals=hi?20:12;
    for(let p=0;p<petals;p++){
      const a=p/petals*Math.PI*2;
      const petal=new THREE.Mesh(new THREE.BoxGeometry(.45,.085,.045),metal);
      petal.position.set(-.48,Math.cos(a)*.47,Math.sin(a)*.47); petal.rotation.x=a; nozzleGroup.add(petal);
    }
    const core=new THREE.Mesh(new THREE.CircleGeometry(.31,32),mat(0x252b30,.7,.35));
    core.rotation.y=-Math.PI/2; core.position.x=-.57; nozzleGroup.add(core);
    engines.push({side,group:nozzleGroup,fan:null,rev:null,blur:null,pos:nozzleGroup.position.clone()});
  }

  const legs=[addGear(root,'nose',6,0,0,metal,tire,hi),addGear(root,'main',-1.6,-2.05,-1,metal,tire,hi),addGear(root,'main',-1.6,2.05,1,metal,tire,hi)];
  const elevators=[];
  for(const side of [-1,1]){
    const panel=new THREE.Group(); panel.position.set(-4.85,.06,side*4.7); root.add(panel);
    const mesh=addMesh(panel,new THREE.ShapeGeometry((()=>{const s=new THREE.Shape();s.moveTo(1.1,0);s.lineTo(.1,1.75);s.lineTo(-1.25,1.75);s.lineTo(-.55,0);s.closePath();return s;})()),dark,'f22-moving-elevon');
    mesh.rotation.x=Math.PI/2; mesh.scale.set(1,.95,1);
    elevators.push({piv:panel,axis:V(0,0,1),side});
  }
  const rudderPiv=new THREE.Group(); rudderPiv.position.set(-7,1.1,0); root.add(rudderPiv);
  addMesh(rudderPiv,new THREE.ShapeGeometry((()=>{const s=new THREE.Shape();s.moveTo(0,0);s.lineTo(-.25,1.15);s.lineTo(.28,1.15);s.lineTo(.42,0);s.closePath();return s;})()),dark,'f22-rudder-panel',V(-.1,.35,0));
  const rudder={piv:rudderPiv,axis:V(0,1,0)};
  const gearH=1.55;
  const info={
    t,al:airline,xN:9.45,xNG:6,xMG:-1.6,
    prof:(s)=>({yT:.95,yB:-.95,yM:0,hw:1.45}),gearH,
    contacts:[{name:'nose',x:6,z:0},{name:'mainL',x:-1.6,z:-2.05},{name:'mainR',x:-1.6,z:2.05}],
    lights:[
      {kind:'navL',pos:V(-1.7,.12,-6.55),color:[1,.08,.05],size:.55},
      {kind:'navR',pos:V(-1.7,.12,6.55),color:[.1,1,.25],size:.55},
      {kind:'navT',pos:V(-8.8,.25,0),color:[1,1,1],size:.45},
      {kind:'strobe',pos:V(-1.7,.2,-6.55),color:[1,1,1.05],size:1.2},
      {kind:'strobe',pos:V(-1.7,.2,6.55),color:[1,1,1.05],size:1.2},
      {kind:'beacon',pos:V(-1,.52,0),color:[1,.05,.02],size:.9},
      {kind:'landing',pos:V(6.4,-.05,-.7),color:[1,.97,.9],size:1.2,dir:V(1,-.12,0)},
      {kind:'landing',pos:V(6.4,-.05,.7),color:[1,.97,.9],size:1.2,dir:V(1,-.12,0)},
      {kind:'taxi',pos:V(6.1,-.1,0),color:[1,.96,.88],size:.9,gear:true}
    ],
    surfaces:{flaps:[],slats:[],spoilers:[],ailerons:[],elevators,rudder},
    engines,gear:{legs,noseDoors:[]},doors:{},vapor:[],
    wingTips:[V(-1.7,.12,-6.55),V(-1.7,.12,6.55)],
    tipLE:[V(-1.7,.1,-6.55),V(-1.7,.1,6.55)],
    tailTip:V(-9.1,.2,0),finTop:V(-7.2,3.1,0),
    pf:{st:()=>({le:V(0,0,0),chord:1,tc:.1})}
  };
  root.traverse(o=>{if(o.isMesh){o.castShadow=!!hi;o.receiveShadow=!!hi;}});
  return {root,info};
}
