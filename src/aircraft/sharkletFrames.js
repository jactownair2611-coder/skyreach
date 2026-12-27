// A321neo Sharklet: smooth, mirrored, parallel-transported section frames.
// Kept dependency-free so the geometry math can be tested directly in Node.
const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross = (a,b) => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const add = (a,b) => [a[0]+b[0],a[1]+b[1],a[2]+b[2]];
const scale = (v,s) => [v[0]*s,v[1]*s,v[2]*s];
const subtract = (a,b) => [a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const length = v => Math.hypot(v[0],v[1],v[2]);
function normalize(v,label) {
  const n=length(v);
  if(!Number.isFinite(n)||n<1e-9) throw new Error(`Degenerate A321neo Sharklet ${label}`);
  return scale(v,1/n);
}
function rotateAroundAxis(v,axis,angle) {
  const c=Math.cos(angle),s=Math.sin(angle),axv=cross(axis,v),along=dot(axis,v)*(1-c);
  return [v[0]*c+axv[0]*s+axis[0]*along,v[1]*c+axv[1]*s+axis[1]*along,v[2]*c+axv[2]*s+axis[2]*along];
}
function transportVector(v,from,to) {
  const axisRaw=cross(from,to), sin=length(axisRaw), cos=Math.max(-1,Math.min(1,dot(from,to)));
  if(sin<1e-10) return cos>=0 ? v.slice() : scale(v,-1);
  return rotateAroundAxis(v,scale(axisRaw,1/sin),Math.atan2(sin,cos));
}

// Published dimensional anchors: overall span 35.80 m, bare-wing span 34.10 m.
export const A321NEO_SHARKLET_DIMENSIONS=Object.freeze({
  spanWithSharklet:35.80,
  bareWingSpan:34.10,
  height:2.44,
  outboardPerSide:(35.80-34.10)/2
});

// Cubic Bezier leading-edge path. Its first tangent follows the actual wing-tip
// span axis, eliminating the kink previously introduced at the fin root.
export function buildA321neoSharkletPath(count=64,rootSpan=[0,0,1]) {
  const rs=normalize(rootSpan,"root path tangent");
  const p0=[0,0,0],p1=scale(rs,0.30),p2=[-1.05,2.925,0.70],p3=[-0.98,A321NEO_SHARKLET_DIMENSIONS.height-0.07,A321NEO_SHARKLET_DIMENSIONS.outboardPerSide];
  const smooth=t=>t*t*(3-2*t);
  return Array.from({length:count+1},(_,i)=>{
    const u=i/count,v=1-u,b0=v*v*v,b1=3*v*v*u,b2=3*v*u*u,b3=u*u*u;
    return {
      u,
      x:b0*p0[0]+b1*p1[0]+b2*p2[0]+b3*p3[0],
      y:b0*p0[1]+b1*p1[1]+b2*p2[1]+b3*p3[1],
      z:b0*p0[2]+b1*p1[2]+b2*p2[2]+b3*p3[2],
      chordRatio:1-0.925*smooth(u)
    };
  });
}

export function buildA321neoSharkletFrames(points,side,baseFrame,twists) {
  if(!Array.isArray(points)||points.length<2||points.length!==twists?.length) throw new TypeError("A321neo Sharklet points and twists must have matching station counts");
  if(side!==1&&side!==-1) throw new RangeError("A321neo Sharklet side must be +1 or -1");
  const baseChord=normalize(baseFrame.cd,"root chord");
  const baseUp=normalize(baseFrame.up,"root thickness axis");
  const rootSpan=normalize(scale(cross(baseUp,baseChord),side),"root span axis");
  const frames=[];
  let previousSpan=rootSpan,previousChord=baseChord,previousTwist=twists[0];

  for(let i=0;i<points.length;i++) {
    let span;
    if(i===0) span=rootSpan;
    else {
      const before=points[Math.max(0,i-1)],after=points[Math.min(points.length-1,i+1)];
      // Sweep is carried by the leading-edge position, not by rotating the airfoil
      // chord. Build the section span axis in the vertical Y/Z plane so the
      // chord remains longitudinal while the thickness axis follows the fin arc.
      span=normalize([0,after[1]-before[1],after[2]-before[2]],"vertical section tangent");
      if(dot(span,previousSpan)<0) span=scale(span,-1);
    }
    let cd;
    if(i===0) cd=baseChord;
    else {
      cd=transportVector(previousChord,previousSpan,span);
      cd=normalize(rotateAroundAxis(cd,span,-side*(twists[i]-previousTwist)),"transported chord");
      cd=normalize(subtract(cd,scale(span,dot(cd,span))),"orthogonal chord");
    }
    const up=normalize(scale(cross(cd,span),side),"section thickness axis");
    frames.push({cd,up,span});
    previousSpan=span;
    previousChord=cd;
    previousTwist=twists[i];
  }
  return frames;
}
