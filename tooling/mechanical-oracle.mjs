/** Independent source-dimensional oracle. Never consumes a kernel receipt or mesh. */
import assert from 'node:assert/strict';

export function section(shape){
  const x=shape.centerXmm,y=shape.centerYmm;
  let a,p,jx,jy;
  if(shape.kind==='circle'||shape.kind==='annulus'){
    const r=shape.outerRadiusMm,h=shape.kind==='annulus'?shape.innerRadiusMm:0;
    a=Math.PI*(r*r-h*h);p=2*Math.PI*(r+h);jx=jy=Math.PI*(r**4-h**4)/4;
  }else if(shape.kind==='rectangle'){
    a=shape.widthMm*shape.heightMm;p=2*(shape.widthMm+shape.heightMm);
    jx=a*shape.widthMm**2/12;jy=a*shape.heightMm**2/12;
  }else if(shape.kind==='obround'){
    const r=shape.heightMm/2,l=shape.widthMm-shape.heightMm;
    assert.ok(l>0,'oracle supports horizontal nondegenerate obrounds');
    const rect=2*r*l;
    a=rect+Math.PI*r*r;p=2*l+2*Math.PI*r;
    jx=rect*l*l/12+Math.PI*r**4/4+4*l*r**3/3+Math.PI*r*r*l*l/4;
    jy=rect*r*r/3+Math.PI*r**4/4;
  }else throw Error('Unsupported independent source shape');
  return {a,p,x:a*x,y:a*y,xx:jx+a*x*x,yy:jy+a*y*y,xy:a*x*y};
}

function subtract(a,b){return Object.fromEntries(Object.keys(a).map(k=>[k,a[k]-b[k]]));}
function slab(s,lo,hi){
  const z=(hi*hi-lo*lo)/2,zz=(hi**3-lo**3)/3,d=hi-lo;
  return {v:s.a*d,x:s.x*d,y:s.y*d,z:s.a*z,xx:s.xx*d,yy:s.yy*d,
    zz:s.a*zz,xy:s.xy*d,xz:s.x*z,yz:s.y*z};
}
export function dimensions(spec){
  const s=spec.shape;
  const widthMm=['circle','annulus'].includes(s.kind)?2*s.outerRadiusMm:s.widthMm;
  const heightMm=['circle','annulus'].includes(s.kind)?2*s.outerRadiusMm:s.heightMm;
  return {widthMm,heightMm,depthMm:spec.depthMm,bodyCount:1,
    bounds:{xmin:s.centerXmm-widthMm/2,xmax:s.centerXmm+widthMm/2,
      ymin:s.centerYmm-heightMm/2,ymax:s.centerYmm+heightMm/2,zmin:0,zmax:spec.depthMm}};
}
export function mechanicalOracle(spec){
  const outer=section(spec.shape),t=spec.depthMm;
  let m=slab(outer,0,t),area=2*outer.a+outer.p*t;
  for(const cut of spec.cuts??[]){
    const d=cut.extent.kind==='through_all'?t:cut.extent.depthMm;
    let tool=section(cut.shape);
    // The only supported overlapping removal is an explicitly concentric
    // blind counterbore surrounding the annulus's existing through void.
    if(spec.shape.kind==='annulus'&&cut.shape.kind==='circle'&&
      cut.shape.centerXmm===spec.shape.centerXmm&&cut.shape.centerYmm===spec.shape.centerYmm&&
      cut.shape.outerRadiusMm>spec.shape.innerRadiusMm){
      assert.equal(cut.extent.kind,'blind');
      tool=subtract(tool,section({...cut.shape,outerRadiusMm:spec.shape.innerRadiusMm}));
    }
    m=subtract(m,slab(tool,t-d,t));
    area+=tool.p*d-(cut.extent.kind==='through_all'?2*tool.a:0);
  }
  assert.ok(m.v>0&&area>0);
  const centroid=[m.x/m.v,m.y/m.v,m.z/m.v];
  const covariance=[m.xx/m.v-centroid[0]**2,m.yy/m.v-centroid[1]**2,m.zz/m.v-centroid[2]**2,
    m.xy/m.v-centroid[0]*centroid[1],m.xz/m.v-centroid[0]*centroid[2],m.yz/m.v-centroid[1]*centroid[2]];
  return {...dimensions(spec),volumeMm3:m.v,surfaceAreaMm2:area,centroid,covariance};
}

function clearance(shape,x,y){
  x-=shape.centerXmm;y-=shape.centerYmm;
  if(shape.kind==='circle')return shape.outerRadiusMm-Math.hypot(x,y);
  if(shape.kind==='annulus')return Math.min(shape.outerRadiusMm-Math.hypot(x,y),Math.hypot(x,y)-shape.innerRadiusMm);
  if(shape.kind==='rectangle')return Math.min(shape.widthMm/2-Math.abs(x),shape.heightMm/2-Math.abs(y));
  if(shape.kind==='obround')return shape.heightMm/2-Math.hypot(Math.max(Math.abs(x)-(shape.widthMm-shape.heightMm)/2,0),y);
  throw Error('unsupported occupancy shape');
}
export function occupancy(spec,x,y,z){
  if(z<=0||z>=spec.depthMm||clearance(spec.shape,x,y)<=0)return false;
  return !spec.cuts.some(c=>clearance(c.shape,x,y)>0&&
    (c.extent.kind==='through_all'||z>spec.depthMm-c.extent.depthMm));
}

/** Full analytic moments plus independently chosen points, before any STEP import. */
export function materialWitness(spec){
  const expected=mechanicalOracle(spec),rays=[];
  const interval=(n,delta)=>`${(n-delta).toFixed(9)} ${(n+delta).toFixed(9)}`;
  const lines=['INTUIT3D_3D_WITNESS_V2',
    'VOLUME '+interval(expected.volumeMm3,expected.volumeMm3*0.003),
    'AREA '+interval(expected.surfaceAreaMm2,expected.surfaceAreaMm2*0.003),
    'CENTROID '+expected.centroid.map(n=>interval(n,0.12)).join(' '),
    'COVARIANCE '+expected.covariance.map(n=>interval(n,Math.max(0.05,Math.abs(n)*0.005))).join(' ')];
  const safe=(x,y,z)=>Math.abs(clearance(spec.shape,x,y))>0.15&&
    spec.cuts.every(c=>Math.abs(clearance(c.shape,x,y))>0.15&&
      (c.extent.kind!=='blind'||Math.abs(z-(spec.depthMm-c.extent.depthMm))>0.15));
  const add=(x,y,z,label)=>{
    if(!safe(x,y,z))return;
    const direction=[[1,0.173,0.251],[0.271,1,0.193],[0.173,0.211,1]][rays.length%3];
    rays.push({id:label,x,y,z,direction,material:occupancy(spec,x,y,z)});
  };
  for(const x of [-0.46,-0.29,-0.07,0.17,0.37])for(const y of [-0.43,-0.23,0.03,0.27,0.45])
    for(const z of [0.19,0.47,0.83])add(spec.shape.centerXmm+x*expected.widthMm,
      spec.shape.centerYmm+y*expected.heightMm,z*spec.depthMm,'grid.'+rays.length);
  for(const [i,cut] of spec.cuts.entries()){
    let x=cut.shape.centerXmm,y=cut.shape.centerYmm;
    if(spec.shape.kind==='annulus'&&cut.shape.kind==='circle'&&x===spec.shape.centerXmm&&y===spec.shape.centerYmm)
      x+=(spec.shape.innerRadiusMm+cut.shape.outerRadiusMm)/2;
    if(cut.extent.kind==='blind'){
      const floor=spec.depthMm-cut.extent.depthMm;
      add(x,y,floor/2,'cut.'+i+'.floor-material');
      add(x,y,(floor+spec.depthMm)/2,'cut.'+i+'.pocket-void');
    }else add(x,y,spec.depthMm/2,'cut.'+i+'.through-void');
  }
  add(expected.bounds.xmax+3,expected.bounds.ymax+2,spec.depthMm/2,'outside.xy');
  add(spec.shape.centerXmm+expected.widthMm*0.31,spec.shape.centerYmm+expected.heightMm*0.17,spec.depthMm+3,'outside.above');
  assert.ok(rays.length>=8&&rays.length<=256);
  assert.ok(rays.some(r=>r.material)&&rays.some(r=>!r.material));
  for(const r of rays)lines.push(['RAY',r.id,r.x,r.y,r.z,...r.direction,r.material?'material':'void'].join(' '));
  return {text:lines.join('\n')+'\n',expected,rays};
}
