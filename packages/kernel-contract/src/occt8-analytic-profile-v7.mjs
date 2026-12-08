/** Exact analytic-profile request contract. No sampled contour or mesh authority. */
import {KernelContractError} from './plate-v1.mjs';
export const OCCT8_ANALYTIC_PROFILE_PROTOCOL='intuit3d/kernel/analytic-profile-v7';
// A fixed refusal band, never a geometry-healing or Boolean fuzzy tolerance.
export const ANALYTIC_CONTACT_UNCERTAINTY_MM=1e-6;
const EPS=ANALYTIC_CONTACT_UNCERTAINTY_MM,TAU=2*Math.PI,ID=/^[A-Za-z][A-Za-z0-9_.:-]{0,127}$/;
const fail=s=>{throw new KernelContractError('OCCT8 analytic profile: '+s)};
const fields=(o,ks,label)=>{if(!o||typeof o!=='object'||Array.isArray(o)||Object.keys(o).length!==ks.length||ks.some(k=>!Object.hasOwn(o,k)))fail(label+' fields');return o;};
const num=(v,label,positive=false)=>{if(typeof v!=='number'||!Number.isFinite(v)||Math.abs(v)>1e6||(positive&&v<1e-6))fail(label+' numeric range');return v;};
const ident=(v,label)=>{if(typeof v!=='string'||!ID.test(v))fail(label+' identity');return v;};
const point=(p,label)=>{fields(p,['x','y'],label);return {x:num(p.x,label+'.x'),y:num(p.y,label+'.y')};};
const near=(a,b)=>typeof a==='number'&&Number.isFinite(a)&&Math.abs(a-b)<=Math.max(1e-7,Math.abs(b)*1e-10);
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y),norm=a=>(a%TAU+TAU)%TAU;
const sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y}),dot=(a,b)=>a.x*b.x+a.y*b.y,cross=(a,b)=>a.x*b.y-a.y*b.x;
const at=(p,v,t)=>({x:p.x+v.x*t,y:p.y+v.y*t});
const onArc=(c,p)=>c.kind==='circle'||norm(c.sweepRad>0?Math.atan2(p.y-c.center.y,p.x-c.center.x)-c.startAngleRad:c.startAngleRad-Math.atan2(p.y-c.center.y,p.x-c.center.x))<=Math.abs(c.sweepRad)+EPS/c.radiusMm||dist(p,c.start)<=EPS;
function pointCurveDistance(p,c){
 if(c.kind==='circle')return Math.abs(dist(p,c.center)-c.radiusMm);
 if(c.kind==='line'){const d=sub(c.end,c.start);return dist(p,at(c.start,d,Math.max(0,Math.min(1,dot(sub(p,c.start),d)/dot(d,d)))));}
 let best=Math.min(dist(p,c.start),dist(p,c.end));if(onArc(c,p))best=Math.min(best,Math.abs(dist(p,c.center)-c.radiusMm));return best;
}
function intersections(a,b){
 if(a.kind==='line'&&b.kind==='line'){
  const u=sub(a.end,a.start),v=sub(b.end,b.start),w=sub(b.start,a.start),d=cross(u,v);
  if(Math.abs(d)<=1e-12*Math.hypot(u.x,u.y)*Math.hypot(v.x,v.y)){
   if(Math.min(pointCurveDistance(a.start,b),pointCurveDistance(a.end,b),pointCurveDistance(b.start,a),pointCurveDistance(b.end,a))<=EPS)return null;return [];
  }
  const t=cross(w,v)/d,s=cross(w,u)/d,slack=EPS/Math.min(Math.hypot(u.x,u.y),Math.hypot(v.x,v.y));
  return t>=-slack&&t<=1+slack&&s>=-slack&&s<=1+slack?[at(a.start,u,t)]:[];
 }
 if(a.kind==='line'||b.kind==='line'){
  const l=a.kind==='line'?a:b,c=a.kind==='line'?b:a,d=sub(l.end,l.start),f=sub(l.start,c.center),aa=dot(d,d),bb=2*dot(f,d),cc=dot(f,f)-c.radiusMm**2,D=bb*bb-4*aa*cc,uncertainty=4*aa*c.radiusMm*EPS;
  if(D < -uncertainty)return [];
  const root=Math.sqrt(Math.max(0,D)),ts=Math.abs(D)<=uncertainty?[-bb/(2*aa)]:[(-bb-root)/(2*aa),(-bb+root)/(2*aa)],slack=EPS/Math.sqrt(aa);
  return ts.filter(t=>t>=-slack&&t<=1+slack).map(t=>at(l.start,d,t)).filter(p=>onArc(c,p));
 }
 const d=dist(a.center,b.center),r=a.radiusMm,s=b.radiusMm;
 if(d<=EPS&&Math.abs(r-s)<=EPS)return null;
 if(d<=EPS||d>r+s+EPS||d<Math.abs(r-s)-EPS)return [];
 const v=sub(b.center,a.center),along=(r*r-s*s+d*d)/(2*d),h2=r*r-along*along;
 if(h2<-(r+s)*EPS)return [];
 const h=Math.sqrt(Math.max(0,h2)),p=at(a.center,v,along/d),o={x:-v.y*h/d,y:v.x*h/d};
 return (h<EPS?[p]:[{x:p.x+o.x,y:p.y+o.y},{x:p.x-o.x,y:p.y-o.y}]).filter(p=>onArc(a,p)&&onArc(b,p));
}
function inside(boundary,p){
 if(boundary.length===1)return dist(p,boundary[0].center)<boundary[0].radiusMm-EPS;
 // Rotate the analytic ray, not the geometry. One unambiguous ray is sufficient.
 for(const theta of [0,0.371,0.913,1.337]){
  const co=Math.cos(theta),si=Math.sin(theta),rot=q=>({x:(q.x-p.x)*co+(q.y-p.y)*si,y:-(q.x-p.x)*si+(q.y-p.y)*co});let count=0,bad=false;
  for(const c of boundary){
   if(c.kind==='line'){
    const a=rot(c.start),b=rot(c.end);if(Math.abs(a.y)<=EPS||Math.abs(b.y)<=EPS){bad=true;break;}
    if((a.y>0)!==(b.y>0)){const x=a.x-a.y*(b.x-a.x)/(b.y-a.y);if(Math.abs(x)<=EPS){bad=true;break;}if(x>0)count++;}
   }else{
    const center=rot(c.center),r=c.radiusMm;if(Math.abs(Math.abs(center.y)-r)<=EPS){bad=true;break;}if(Math.abs(center.y)>r)continue;
    const delta=Math.sqrt(r*r-center.y*center.y);
    for(const x of [center.x-delta,center.x+delta]){
     const q={x:p.x+x*co,y:p.y+x*si};if(!onArc(c,q))continue;
     if(dist(q,c.start)<=EPS||dist(q,c.end)<=EPS||Math.abs(x)<=EPS){bad=true;break;}if(x>0)count++;
    }
   }
  }
  if(!bad)return count%2===1;
 }
 fail('ambiguous analytic containment');
}
function geometry(boundary){
 if(!Array.isArray(boundary)||boundary.length<1||boundary.length>64)fail('one to 64 boundary curves required');
 const ids=new Set();let area=0,perimeter=0;const bounds=[];
 const curves=boundary.map(c=>{
  ident(c?.id,'curve');if(ids.has(c.id))fail('duplicate curve ID');ids.add(c.id);
  if(c.kind==='circle'){
   fields(c,['id','kind','center','radiusMm'],'circle');if(boundary.length!==1)fail('whole circle must be the sole outer boundary');
   const center=point(c.center,'center'),r=num(c.radiusMm,'radius',true);area=Math.PI*r*r;perimeter=TAU*r;
   bounds.push({x:center.x-r,y:center.y-r},{x:center.x+r,y:center.y+r});return {...c,center};
  }
  if(!['line','arc'].includes(c.kind))fail('unsupported curve kind');
  fields(c,c.kind==='line'?['id','kind','start','end']:['id','kind','center','start','end','radiusMm','startAngleRad','sweepRad'],'curve');
  const start=point(c.start,'start'),end=point(c.end,'end');if(dist(start,end)<EPS)fail('degenerate curve');bounds.push(start,end);
  if(c.kind==='line'){area+=cross(start,end)/2;perimeter+=dist(start,end);return {...c,start,end};}
  const center=point(c.center,'arc center'),r=num(c.radiusMm,'radius',true),a=num(c.startAngleRad,'start angle'),s=num(c.sweepRad,'sweep');
  if(Math.abs(s)<EPS||Math.abs(s)>=TAU-1e-8)fail('arc sweep must be nonzero and less than one turn');
  if(dist(start,{x:center.x+r*Math.cos(a),y:center.y+r*Math.sin(a)})>1e-8||dist(end,{x:center.x+r*Math.cos(a+s),y:center.y+r*Math.sin(a+s)})>1e-8)fail('arc endpoint/circle disagreement');
  const result={...c,start,end,center};area+=(center.x*(end.y-start.y)-center.y*(end.x-start.x)+r*r*s)/2;perimeter+=r*Math.abs(s);
  for(const angle of [0,Math.PI/2,Math.PI,3*Math.PI/2]){const p={x:center.x+r*Math.cos(angle),y:center.y+r*Math.sin(angle)};if(onArc(result,p))bounds.push(p);}
  return result;
 });
 if(curves.length!==1){
  if(curves.length<2)fail('open boundary');
  for(let i=0;i<curves.length;i++)if(dist(curves[i].end,curves[(i+1)%curves.length].start)>1e-8)fail('open or disconnected boundary');
  for(let i=0;i<curves.length;i++)for(let j=i+1;j<curves.length;j++){
   const hits=intersections(curves[i],curves[j]);if(hits===null)fail('coincident or ambiguous boundary curves');
   const allowed=[];if(j===i+1)allowed.push(curves[i].end);if(i===0&&j===curves.length-1)allowed.push(curves[j].end);
   if(hits.some(p=>!allowed.some(a=>dist(a,p)<=EPS)))fail('self-intersecting boundary');
  }
 }
 if(!(area>EPS))fail('boundary needs positive counterclockwise area');
 return {curves,area,perimeter,boundsMm:{xmin:Math.min(...bounds.map(p=>p.x)),xmax:Math.max(...bounds.map(p=>p.x)),ymin:Math.min(...bounds.map(p=>p.y)),ymax:Math.max(...bounds.map(p=>p.y))}};
}
function footprint(c){if(c.kind==='circle')return [{id:c.featureId,kind:'circle',center:{x:c.x,y:c.y},radiusMm:c.radius}];const x0=c.x-c.width/2,x1=c.x+c.width/2,y0=c.y-c.depth/2,y1=c.y+c.depth/2,ps=[{x:x0,y:y0},{x:x1,y:y0},{x:x1,y:y1},{x:x0,y:y1}];return ps.map((start,i)=>({id:c.featureId+'.'+i,kind:'line',start,end:ps[(i+1)%4]}));}
function separate(a,b){
 if(a.kind==='circle'&&b.kind==='circle')return Math.hypot(a.x-b.x,a.y-b.y)>a.radius+b.radius+EPS;
 if(a.kind==='rectangle'&&b.kind==='rectangle')return Math.abs(a.x-b.x)>(a.width+b.width)/2+EPS||Math.abs(a.y-b.y)>(a.depth+b.depth)/2+EPS;
 const c=a.kind==='circle'?a:b,r=a.kind==='circle'?b:a;return Math.hypot(Math.max(0,Math.abs(c.x-r.x)-r.width/2),Math.max(0,Math.abs(c.y-r.y)-r.depth/2))>c.radius+EPS;
}
// A blind circle may enlarge exactly one existing concentric circular void.
// Equality is semantic exact equality, not a fuzzy centre correspondence.
function enclosedProfileVoid(profile,cut){
 if(cut.kind!=='circle'||profile.thickness-cut.cutDepthMm<EPS)return null;
 return profile.holes.find(h=>h.x===cut.x&&h.y===cut.y&&cut.radius>h.radiusMm+EPS)??null;
}
function contained(g,c){
 if(!inside(g.curves,{x:c.x,y:c.y}))return false;
 if(c.kind==='circle')return g.curves.every(e=>pointCurveDistance({x:c.x,y:c.y},e)>c.radius+EPS);
 const edges=footprint(c);return edges.every(e=>inside(g.curves,e.start)&&g.curves.every(b=>{
  const hits=intersections(e,b);return hits!==null&&hits.length===0&&pointCurveDistance(e.start,b)>EPS&&pointCurveDistance(e.end,b)>EPS;
 }));
}
export function parseOcct8AnalyticProfileRequest(value){
 const q=fields(value,['protocol','requestId','featureId','revision','units','exportStep','profile','cuts'],'request');
 if(q.protocol!==OCCT8_ANALYTIC_PROFILE_PROTOCOL||q.units!=='mm'||typeof q.exportStep!=='boolean'||!Number.isSafeInteger(q.revision)||q.revision<0)fail('protocol, units, revision or export flag');
 ident(q.requestId,'request');ident(q.featureId,'target body');
 const p=fields(q.profile,['profileId','thickness','boundary','holes'],'profile');ident(p.profileId,'profile');if(p.profileId===q.featureId)fail('profile/body ID collision');num(p.thickness,'thickness',true);
 const g=geometry(p.boundary),ids=new Set([p.profileId,q.featureId]);
 if(!Array.isArray(p.holes)||p.holes.length>64||!Array.isArray(q.cuts)||q.cuts.length>16)fail('hole or cut budget');
 const all=[];const holes=p.holes.map(h=>{
  fields(h,['id','x','y','radiusMm'],'hole');ident(h.id,'hole');if(ids.has(h.id))fail('duplicate semantic ID');ids.add(h.id);num(h.x,'hole x');num(h.y,'hole y');num(h.radiusMm,'hole radius',true);
  const c={kind:'circle',x:h.x,y:h.y,radius:h.radiusMm,voidId:h.id};if(!contained(g,c)||all.some(a=>!separate(a,c)))fail('hole outside, intersecting or touching profile');all.push(c);return {...h};
 });
 const cuts=q.cuts.map(c=>{
  fields(c,c?.kind==='circle'?['featureId','kind','x','y','radius','cutDepthMm']:['featureId','kind','x','y','width','depth','cutDepthMm'],'cut');
  ident(c.featureId,'cut');if(ids.has(c.featureId))fail('duplicate semantic ID');ids.add(c.featureId);if(!['circle','rectangle'].includes(c.kind))fail('cut kind');num(c.x,'cut x');num(c.y,'cut y');num(c.cutDepthMm,'cut depth',true);if(c.cutDepthMm>p.thickness)fail('cut depth exceeds stock');
  const floor=p.thickness-c.cutDepthMm;
  if(floor>0&&floor<EPS)fail('blind cut leaves less than 0.000001 mm of material; choose an explicit through cut or a thicker floor');
  if(c.kind==='circle')num(c.radius,'cut radius',true);else{num(c.width,'cut width',true);num(c.depth,'cut height',true);}
  const enclosed=enclosedProfileVoid(p,c);
  if(!contained(g,c)||all.some(a=>!(enclosed&&a.voidId===enclosed.id)&&!separate(a,c)))fail('cut outside material, touching or overlapping');all.push(c);return {...c};
 });
 if(!(g.area-holes.reduce((s,h)=>s+Math.PI*h.radiusMm*h.radiusMm,0)>EPS))fail('nonpositive material area');
 return {...q,profile:{...p,boundary:g.curves,holes},cuts};
}
export function expectedOcct8AnalyticProfileMetrics(input){
 const q=parseOcct8AnalyticProfileRequest(input),g=geometry(q.profile.boundary),t=q.profile.thickness;
 const area=g.area-q.profile.holes.reduce((s,h)=>s+Math.PI*h.radiusMm*h.radiusMm,0),perimeter=g.perimeter+q.profile.holes.reduce((s,h)=>s+TAU*h.radiusMm,0);
 let volumeMm3=area*t,surfaceAreaMm2=2*area+perimeter*t,faceCount=g.curves.length+2+q.profile.holes.length;
 const cylindricalWalls=g.curves.filter(c=>c.kind!=='line').map(c=>({x:c.center.x,y:c.center.y,radius:c.radiusMm}));
 for(const h of q.profile.holes)cylindricalWalls.push({x:h.x,y:h.y,radius:h.radiusMm});
 for(const c of q.cuts){const hole=enclosedProfileVoid(q.profile,c),inner=hole?hole.radiusMm:0;const a=c.kind==='circle'?Math.PI*(c.radius*c.radius-inner*inner):c.width*c.depth,p=c.kind==='circle'?TAU*(c.radius-inner):2*(c.width+c.depth);volumeMm3-=a*c.cutDepthMm;surfaceAreaMm2+=p*c.cutDepthMm;if(c.cutDepthMm===t)surfaceAreaMm2-=2*a;faceCount+=(c.kind==='circle'?1:4)+(c.cutDepthMm===t?0:1);if(c.kind==='circle')cylindricalWalls.push({x:c.x,y:c.y,radius:c.radius});}
 cylindricalWalls.sort((a,b)=>a.x-b.x||a.y-b.y||a.radius-b.radius);
 return {volumeMm3,surfaceAreaMm2,solidCount:1,shellCount:1,faceCount,boundsMm:{...g.boundsMm,zmin:0,zmax:t},cylindricalWalls};
}
function metrics(m,e,label){
 fields(m,['valid','solidCount','shellCount','faceCount','volumeMm3','surfaceAreaMm2','boundsMm','cylindricalWalls'],label);
 if(m.valid!==true||m.solidCount!==e.solidCount||m.shellCount!==e.shellCount||m.faceCount!==e.faceCount||!near(m.volumeMm3,e.volumeMm3)||!near(m.surfaceAreaMm2,e.surfaceAreaMm2))fail(label+' topology or mass disagreement');
 fields(m.boundsMm,['xmin','xmax','ymin','ymax','zmin','zmax'],label+' bounds');for(const k of Object.keys(e.boundsMm))if(!near(m.boundsMm[k],e.boundsMm[k]))fail(label+' displaced boundary');
 if(!Array.isArray(m.cylindricalWalls)||m.cylindricalWalls.length!==e.cylindricalWalls.length)fail(label+' cylinder count');
 for(let i=0;i<e.cylindricalWalls.length;i++){const a=fields(m.cylindricalWalls[i],['x','y','radius','axisZ'],'cylinder'),b=e.cylindricalWalls[i];for(const k of ['x','y','radius'])if(!near(a[k],b[k]))fail(label+' displaced cylinder');if(typeof a.axisZ!=='number'||!near(Math.abs(a.axisZ),1))fail(label+' cylinder axis');}
}
export function assessOcct8AnalyticProfileResponse(input,raw,{currentRevision}={}){
 const q=parseOcct8AnalyticProfileRequest(input);if(!Number.isSafeInteger(currentRevision)||currentRevision<0)fail('current revision required');
 if(currentRevision!==q.revision)return {kind:'unresolved',code:'stale_revision',requestId:q.requestId,featureId:q.featureId,revision:q.revision};
 if(raw?.protocol!==q.protocol||raw?.requestId!==q.requestId)fail('response identity');
 if(raw.status!=='validated_exact'){
  fields(raw,Object.hasOwn(raw,'diagnostic')?['protocol','requestId','status','message','diagnostic']:['protocol','requestId','status','message'],'failure');if(!['timeout','worker_crash','invalid_request','requires_reconciliation'].includes(raw.status)||typeof raw.message!=='string')fail('failure status');
  return {kind:'unresolved',code:raw.status,requestId:q.requestId,featureId:q.featureId,revision:q.revision};
 }
 const {stepPath,stepSha256,stepVerification,...r}=raw;fields(r,['protocol','requestId','featureId','revision','backend','occtVersion','status','units','source','stepReadback','stepWritten'],'response');
 if(r.featureId!==q.featureId||r.revision!==q.revision||r.backend!=='OCCT-cxx-8.0.1'||r.occtVersion!=='8.0.1'||r.units!=='mm'||r.stepWritten!==q.exportStep)fail('source/version fence');
 const expected=expectedOcct8AnalyticProfileMetrics(q);metrics(r.source,expected,'native source');
 if(q.exportStep){metrics(r.stepReadback,expected,'same-engine STEP');if(typeof stepPath!=='string'||!stepPath||typeof stepSha256!=='string'||!/^[a-f0-9]{64}$/.test(stepSha256)||stepVerification!=='occt-8.0.1-same-engine')fail('STEP receipt');}
 else if(r.stepReadback!==null||stepPath!==undefined||stepSha256!==undefined||stepVerification!==undefined)fail('unrequested STEP');
 return {kind:'experimental_report',requestId:q.requestId,featureId:q.featureId,profileId:q.profile.profileId,cutFeatureIds:q.cuts.map(c=>c.featureId),revision:q.revision,backend:r.backend,occtVersion:r.occtVersion,expectedMetrics:expected,exactAuthority:false,independentInteroperability:false,artifactSha256:stepSha256??null,step:q.exportStep?'same_engine_readback_reported':'not_requested'};
}
