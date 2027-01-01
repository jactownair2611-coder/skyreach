import * as THREE from 'three';

const V = (x=0,y=0,z=0) => new THREE.Vector3(x,y,z);
const material = (color, metalness=.35, roughness=.48) =>
  new THREE.MeshStandardMaterial({color,metalness,roughness,side:THREE.DoubleSide});

function mesh(root, geometry, mat, name, position=null) {
  const m=new THREE.Mesh(geometry,mat); m.name=name;
  if(position) m.position.copy(position);
  root.add(m); return m;
}

// Smooth, faceted blended-body loft. Stations are nose-to-tail in the simulator's +X-forward frame.
function bodyGeometry(hi) {
  const stations=[
    [9.45,.035,.045,0],[9.12,.20,.16,0],[8.45,.39,.28,0],[7.55,.58,.42,0],
    [6.35,.78,.58,0],[5.0,.94,.72,0],[3.1,1.04,.84,0],[.8,1.08,.91,0],
    [-1.6,1.02,.88,0],[-3.8,.91,.79,0],[-5.8,.78,.68,0],[-7.35,.62,.54,0],
    [-8.55,.39,.36,0],[-9.25,.14,.15,0],[-9.45,.025,.035,0]
  ];
  const around=hi?64:36, along=(stations.length-1)*(hi?8:4), pos=[],uv=[],idx=[];
  for(let j=0;j<=along;j++){
    const q=j/along*(stations.length-1), k=Math.min(stations.length-2,Math.floor(q)),u=q-k;
    const sm=u*u*(3-2*u), a=stations[k],b=stations[k+1];
    const x=THREE.MathUtils.lerp(a[0],b[0],u);
    const ry=THREE.MathUtils.lerp(a[1],b[1],sm), rz=THREE.MathUtils.lerp(a[2],b[2],sm);
    for(let i=0;i<=around;i++){
      const ang=i/around*Math.PI*2, c=Math.cos(ang),s=Math.sin(ang);
      const chine=Math.pow(Math.abs(c),.78)*Math.sign(c);
      pos.push(x,ry*chine,rz*s*(.92+.08*Math.abs(s)));
      uv.push(j/along,i/around);
    }
  }
  const cols=around+1;
  for(let j=0;j<along;j++) for(let i=0;i<around;i++){
    const a=j*cols+i,b=a+1,c=a+cols,d=c+1; idx.push(a,c,b,b,c,d);
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.setIndex(idx);g.computeVertexNormals();return g;
}

// Double-surface aerodynamic loft with a rounded, tapered outer tip.
function liftingSurface(side, hi, tail=false) {
  const stations=tail
    ? [[1.35,1.9,1.45],[-.25,1.48,2.65],[-1.55,.94,3.75],[-2.35,.12,4.25]]
    : [[3.15,3.55,1.15],[1.75,3.20,2.45],[-.65,2.55,4.05],[-3.1,1.75,5.75],[-5.05,.95,6.55],[-5.55,.12,6.78]];
  const spanSteps=hi?24:12,chordSteps=hi?36:20, rows=(stations.length-1)*spanSteps+1;
  const top=[],bottom=[],uv=[],idx=[];
  for(let j=0;j<rows;j++){
    const q=j/spanSteps,k=Math.min(stations.length-2,Math.floor(q)),u=q-k,sm=u*u*(3-2*u);
    const a=stations[k],b=stations[k+1];
    const le=THREE.MathUtils.lerp(a[0],b[0],sm),ch=THREE.MathUtils.lerp(a[1],b[1],sm),sp=THREE.MathUtils.lerp(a[2],b[2],sm);
    for(let i=0;i<=chordSteps;i++){
      const f=i/chordSteps,th=5*.095*ch*(.2969*Math.sqrt(Math.max(.0001,f))-.126*f-.3516*f*f+.2843*f*f*f-.1015*f*f*f*f);
      const cam=.018*ch*Math.sin(Math.PI*f), x=le-f*ch;
      top.push(x,cam+th,side*sp); bottom.push(x,cam-th,side*sp); uv.push(f,j/(rows-1));
    }
  }
  const cols=chordSteps+1;
  for(let j=0;j<rows-1;j++) for(let i=0;i<chordSteps;i++){
    const a=j*cols+i,b=a+1,c=a+cols,d=c+1;idx.push(a,c,b,b,c,d);
  }
  const make=(p,reverse=false)=>{const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(reverse?idx.slice().reverse():idx);g.computeVertexNormals();return g;};
  const group=new THREE.Group();
  mesh(group,make(top),material(tail?0x59636d:0x687581,.48,.42),tail?'tail-upper':'wing-upper');
  mesh(group,make(bottom,true),material(0x39434d,.42,.56),tail?'tail-lower':'wing-lower');
  return group;
}

function finGeometry(hi) {
  const s=new THREE.Shape();
  s.moveTo(1.2,0);s.quadraticCurveTo(.85,1.55,.18,2.62);
  s.lineTo(-2.15,2.08);s.quadraticCurveTo(-1.65,.72,-1.05,0);s.closePath();
  return new THREE.ExtrudeGeometry(s,{depth:hi?.22:.14,bevelEnabled:true,bevelSegments:hi?4:2,bevelSize:.07,bevelThickness:.05,curveSegments:16});
}
function addFin(root,side,mat,hi) {
  const g=finGeometry(hi);g.translate(0,0,-(hi?.11:.07));
  const f=mesh(root,g,mat,side<0?'fighter-canted-fin-left':'fighter-canted-fin-right',V(-6.05,.66,side*2.0));
  f.rotation.x=side*-25*Math.PI/180;f.rotation.z=-8*Math.PI/180;return f;
}

function addWheel(root,x,z,isNose,metal,rubber,hi) {
  const assembly=new THREE.Group();assembly.name=isNose?'gearNose':'gearMain';assembly.position.set(x,-.08,z);root.add(assembly);
  const piston=new THREE.Group();piston.position.y=-.12;assembly.add(piston);
  mesh(piston,new THREE.CylinderGeometry(.055,.085,.78,hi?18:10),metal,'fighter-gear-strut',V(0,-.39,0));
  mesh(piston,new THREE.BoxGeometry(.09,.25,.12),metal,'fighter-wheel-fork',V(0,-.76,0));
  const wheels=[];
  for(let i=0;i<(isNose?1:2);i++){
    const w=mesh(piston,new THREE.CylinderGeometry(isNose?.22:.30,isNose?.22:.30,.15,hi?28:16),rubber,'fighter-wheel',V(0,-.88,(i-(isNose?0:.5))*.20));
    w.rotation.x=Math.PI/2;w.userData.noShadow=true;wheels.push(w);
  }
  return {kind:isNose?'nose':'main',group:assembly,piston,wheels,len:.91,baseY:-.12,x,z,attachY:.70};
}

export function buildF22(t, airline, hi) {
  const root=new THREE.Group();root.name='F22';
  const upper=material(0x74818b,.55,.39), skin=material(0x596773,.55,.43);
  const dark=material(0x17212a,.38,.55), edge=material(0xaeb9c1,.88,.24);
  const rubber=material(0x111416,.02,.94), canopyMat=new THREE.MeshPhysicalMaterial({
    color:0x79aebe,metalness:.34,roughness:.12,transparent:true,opacity:.64,
    clearcoat:1,clearcoatRoughness:.06,side:THREE.DoubleSide
  });

  mesh(root,bodyGeometry(hi),skin,'fighter-blended-central-body');
  const wingL=liftingSurface(-1,hi);wingL.name='fighter-left-cranked-delta-wing';root.add(wingL);
  const wingR=liftingSurface(1,hi);wingR.name='fighter-right-cranked-delta-wing';root.add(wingR);
  const tailL=liftingSurface(-1,hi,true);tailL.name='fighter-left-tailplane';root.add(tailL);
  const tailR=liftingSurface(1,hi,true);tailR.name='fighter-right-tailplane';root.add(tailR);

  // Raised dorsal shoulders blend the wing roots into the centre body.
  for(const side of [-1,1]){
    const shoulder=new THREE.SphereGeometry(1,hi?40:20,hi?24:12);
    shoulder.scale(2.65,.34,1.08);shoulder.translate(.05,.30,side*1.28);
    mesh(root,shoulder,upper,'fighter-wing-root-blend');
    // Recessed, dark intake recesses with a shaped metallic outer lip.
    const intake=new THREE.Shape();
    intake.moveTo(-.82,-.28);intake.quadraticCurveTo(-.15,-.43,.78,-.25);
    intake.lineTo(.78,.25);intake.quadraticCurveTo(-.15,.40,-.82,.28);intake.closePath();
    const ig=new THREE.ShapeGeometry(intake,20);ig.rotateX(-Math.PI/2);
    mesh(root,ig,dark,'fighter-recessed-engine-intake',V(1.15,.25,side*1.93));
    const lip=mesh(root,new THREE.TorusGeometry(.48,.065,12,40),edge,'fighter-intake-rim',V(1.15,.25,side*1.94));
    lip.rotation.x=Math.PI/2;
    const duct=new THREE.CylinderGeometry(.31,.42,1.2,hi?28:16,1,true);duct.rotateZ(Math.PI/2);
    mesh(root,duct,dark,'fighter-intake-duct',V(.42,.20,side*1.94));
  }
  addFin(root,-1,upper,hi);addFin(root,1,upper,hi);

  // Continuous canopy blister with a narrow raised perimeter.
  const canopyFrame=new THREE.SphereGeometry(1,hi?56:28,hi?32:16);
  canopyFrame.scale(1.86,.76,.82);canopyFrame.translate(4.72,.91,0);
  mesh(root,canopyFrame,dark,'fighter-canopy-surround');
  const canopy=new THREE.SphereGeometry(1,hi?64:32,hi?36:18,0,Math.PI*2,0,Math.PI*.53);
  canopy.scale(1.78,.70,.76);canopy.translate(4.75,.98,0);
  mesh(root,canopy,canopyMat,'fighter-clear-canopy');
  // Canopy centre bow and side rails.
  const tube=(pts,r,name)=>{const c=new THREE.CatmullRomCurve3(pts.map(p=>V(...p)));mesh(root,new THREE.TubeGeometry(c,28,r,8,false),edge,name);};
  tube([[5.8,1.47,-.62],[5.94,1.62,-.32],[5.98,1.65,0],[5.94,1.62,.32],[5.8,1.47,.62]],.027,'fighter-canopy-front-frame');
  for(const side of [-1,1]) tube([[6.0,.55,side*.73],[5.2,1.16,side*.78],[4.0,1.35,side*.70],[3.1,1.20,side*.62]],.025,'fighter-canopy-side-rail');

  // Twin integrated exhausts: short faceted nozzle sleeves and dark inner cones.
  const engines=[];
  for(const side of [-1,1]){
    const nacelle=new THREE.Group();nacelle.name='fighter-engine-nozzle';nacelle.position.set(-7.95,.02,side*1.13);root.add(nacelle);
    const outer=new THREE.CylinderGeometry(.47,.56,1.16,hi?32:18,1,true);outer.rotateZ(Math.PI/2);
    mesh(nacelle,outer,edge,'fighter-exhaust-shell');
    const inner=new THREE.CylinderGeometry(.38,.43,.98,hi?32:18,1,true);inner.rotateZ(Math.PI/2);
    mesh(nacelle,inner,dark,'fighter-exhaust-inner');
    const ring=mesh(nacelle,new THREE.TorusGeometry(.48,.045,10,32),edge,'fighter-exhaust-rim');ring.rotation.y=Math.PI/2;
    mesh(nacelle,new THREE.CircleGeometry(.31,32),dark,'fighter-exhaust-core',V(-.49,0,0)).rotation.y=-Math.PI/2;
    engines.push({side,group:nacelle,fan:null,rev:null,blur:null,pos:nacelle.position.clone()});
  }

  const gear=[addWheel(root,6.05,0,true,edge,rubber,hi),
    addWheel(root,-1.55,-2.0,false,edge,rubber,hi),
    addWheel(root,-1.55,2.0,false,edge,rubber,hi)];

  // Visible movable trailing-edge panels, represented as clean surface overlays.
  const ailerons=[],elevators=[];
  for(const side of [-1,1]){
    const panel=new THREE.Shape();panel.moveTo(-2.1,0);panel.lineTo(-4.8,0);panel.lineTo(-5.25,1.12);panel.lineTo(-2.6,.82);panel.closePath();
    const ag=new THREE.ShapeGeometry(panel,12);ag.rotateX(-Math.PI/2);
    const pivot=new THREE.Group();pivot.position.set(0,.025,side*5.1);root.add(pivot);
    const a=mesh(pivot,ag,dark,'fighter-outer-control-surface');a.scale.z=side;
    ailerons.push({piv:pivot,axis:V(0,0,1),side,base:pivot.position.clone()});
    const ep=new THREE.Group();ep.position.set(-4.7,.08,side*4.25);root.add(ep);
    const es=new THREE.Shape();es.moveTo(1.1,0);es.lineTo(-.95,0);es.lineTo(-1.45,.85);es.lineTo(.35,.82);es.closePath();
    const eg=new THREE.ShapeGeometry(es,10);eg.rotateX(-Math.PI/2);
    mesh(ep,eg,dark,'fighter-tail-control-surface');elevators.push({piv:ep,axis:V(0,0,1),side});
  }
  const rudderPivots=[];
  for(const side of [-1,1]){
    const p=new THREE.Group();p.position.set(-6.7,1.1,side*2.0);root.add(p);
    const shape=new THREE.Shape();shape.moveTo(-.75,0);shape.lineTo(-.12,1.35);shape.lineTo(.12,1.35);shape.lineTo(.45,0);shape.closePath();
    const g=new THREE.ShapeGeometry(shape,10);g.translate(0,.1,0);
    mesh(p,g,dark,'fighter-rudder-control-surface');rudderPivots.push({piv:p,axis:V(0,1,0)});
  }

  // Gear doors and simple fairing panels are separate meshes so they catch light.
  const gearDoors=[];
  for(const [x,z,side] of [[6.0,0,1],[-1.55,-2.0,-1],[-1.55,2.0,1]]){
    const pivot=new THREE.Group();pivot.position.set(x,-.42,z);root.add(pivot);
    const d=mesh(pivot,new THREE.BoxGeometry(.92,.045,.42),upper,'fighter-gear-door');
    d.rotation.z=-.12;gearDoors.push({piv:pivot,side});
  }
  const gearH=1.55;
  const info={
    t,al:airline,xN:9.45,xNG:6.05,xMG:-1.55,prof:()=>({yT:.95,yB:-.95,yM:0,hw:1.45}),gearH,
    contacts:[{name:'nose',x:6.05,z:0},{name:'mainL',x:-1.55,z:-2},{name:'mainR',x:-1.55,z:2}],
    lights:[
      {kind:'navL',pos:V(-1.7,.12,-6.55),color:[1,.08,.05],size:.55},
      {kind:'navR',pos:V(-1.7,.12,6.55),color:[.1,1,.25],size:.55},
      {kind:'navT',pos:V(-8.8,.25,0),color:[1,1,1],size:.45},
      {kind:'strobe',pos:V(-1.7,.2,-6.55),color:[1,1,1],size:1.1},
      {kind:'strobe',pos:V(-1.7,.2,6.55),color:[1,1,1],size:1.1},
      {kind:'beacon',pos:V(-1,.52,0),color:[1,.05,.02],size:.9},
      {kind:'landing',pos:V(6.2,-.05,-.7),color:[1,.97,.9],size:1.2,dir:V(1,-.12,0)},
      {kind:'landing',pos:V(6.2,-.05,.7),color:[1,.97,.9],size:1.2,dir:V(1,-.12,0)},
      {kind:'taxi',pos:V(6.1,-.1,0),color:[1,.96,.88],size:.9,gear:true}
    ],
    surfaces:{flaps:[],slats:[],spoilers:[],ailerons,elevators,rudder:{piv:rudderPivots[0].piv,axis:V(0,1,0)},},
    engines,gear:{legs:gear,noseDoors:gearDoors},doors:{},vapor:[],
    wingTips:[V(-1.7,.12,-6.55),V(-1.7,.12,6.55)],
    tipLE:[V(-1.7,.1,-6.55),V(-1.7,.1,6.55)],
    tailTip:V(-9.1,.2,0),finTop:V(-7.2,3.1,0),
    pf:{st:()=>({le:V(0,0,0),chord:1,tc:.1})}
  };
  root.traverse(o=>{if(o.isMesh){o.castShadow=!!hi;o.receiveShadow=!!hi;}});
  return {root,info};
}
