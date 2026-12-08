/** Explicit semantic selection of an analytic SKETCH region. No native authority. */
import {createSketch,serializeSketch,solveSketch,buildPlateProfile} from './index.mjs';
import {createArcSketch,serializeArcSketch,solveArcSketch} from './arc-constraints.mjs';
import {prepareArcProfileForProvider} from './arc-profile.mjs';
import {createObroundSlot,inspectObroundSlot} from './obround-slot.mjs';

export const ANALYTIC_PROFILE_SELECTION_FORMAT='intuit3d.sketch.analytic-profile-selection';
export const ANALYTIC_PROFILE_SELECTION_VERSION=1;
const ID=/^[A-Za-z][A-Za-z0-9_.:-]{0,127}$/;
const fail=message=>{throw new TypeError('analytic profile: '+message);};
const finite=value=>typeof value==='number'&&Number.isFinite(value);
const checkedId=value=>{if(typeof value!=='string'||!ID.test(value))fail('invalid semantic identity');return value;};
const own=value=>value&&typeof value==='object'&&!Array.isArray(value);
const exact=(value,keys)=>own(value)&&Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k));
const CONTACT_UNCERTAINTY_MM=1e-6;

export function parseAnalyticProfileSelection(raw){
  if(!own(raw)||raw.format!==ANALYTIC_PROFILE_SELECTION_FORMAT||raw.version!==1||
    !['circle','linear','arc'].includes(raw.kind))fail('versioned explicit profile selection required');
  const keys=['format','version','kind',raw.kind==='circle'?'outerCircleId':'boundaryIds','holeCircleIds'];
  if(!exact(raw,keys)||!Array.isArray(raw.holeCircleIds)||raw.holeCircleIds.length>64)
    fail('invalid selection fields or hole bound');
  const holes=raw.holeCircleIds.map(checkedId);
  if(new Set(holes).size!==holes.length)fail('duplicate selected circular void');
  if(raw.kind==='circle'){
    const outerCircleId=checkedId(raw.outerCircleId);
    if(holes.includes(outerCircleId))fail('outer circle cannot also be a void');
    return {format:ANALYTIC_PROFILE_SELECTION_FORMAT,version:1,kind:'circle',outerCircleId,holeCircleIds:holes};
  }
  if(!Array.isArray(raw.boundaryIds)||raw.boundaryIds.length<3||raw.boundaryIds.length>64)
    fail('selected analytic boundary requires 3–64 curves');
  const boundaryIds=raw.boundaryIds.map(checkedId);
  if(new Set(boundaryIds).size!==boundaryIds.length)fail('duplicate boundary identity');
  return {format:ANALYTIC_PROFILE_SELECTION_FORMAT,version:1,kind:raw.kind,boundaryIds,holeCircleIds:holes};
}

/** Re-solve the actual source every time. Missing and ambiguous references never select a substitute. */
export function admitSelectedAnalyticProfile(source,rawSelection){
  const selection=parseAnalyticProfileSelection(rawSelection);
  if(selection.kind==='arc'){
    const doc=createArcSketch(source),solution=solveArcSketch(doc);
    if(solution.status!=='solved')fail('arc sketch '+solution.status);
    const admitted=prepareArcProfileForProvider(doc,solution,{profileId:'selected.analytic.profile',
      boundaryIds:selection.boundaryIds,holeIds:selection.holeCircleIds});
    return {sourceSignature:serializeArcSketch(doc),solution,selection,
      profile:{status:'analytic_profile_only',units:'mm',outer:[],
        holes:admitted.holes.map(h=>({id:h.id,centerId:h.centerId,x:h.x,y:h.y,radius:h.radiusMm})),
        areaMm2:admitted.materialAreaMm2,analyticBoundary:admitted.boundary,
        profileSelection:selection}};
  }
  const doc=createSketch(source),solution=solveSketch(doc);
  if(solution.status!=='solved'||!solution.geometry)fail('sketch '+solution.status);
  if(selection.kind==='linear'){
    const profile=buildPlateProfile(doc,solution,selection.boundaryIds,selection.holeCircleIds);
    return {sourceSignature:serializeSketch(doc),solution,selection,profile};
  }
  const circles=new Map(solution.geometry.circles.map(c=>[c.id,c]));
  const points=new Map(solution.geometry.points.map(p=>[p.id,p]));
  const resolved=id=>{
    const c=circles.get(id),p=c&&points.get(c.center);
    if(!c||!p||!finite(c.radius)||c.radius<=0)fail('selected circle missing or invalid: '+id);
    return {id:c.id,centerId:c.center,x:p.x,y:p.y,radius:c.radius};
  };
  const outer=resolved(selection.outerCircleId),holes=selection.holeCircleIds.map(resolved);
  for(const h of holes){
    if(Math.hypot(h.x-outer.x,h.y-outer.y)+h.radius>=outer.radius-CONTACT_UNCERTAINTY_MM)
      fail('selected void touches, crosses or approaches outer circle: '+h.id);
  }
  for(let i=0;i<holes.length;i++)for(let j=i+1;j<holes.length;j++){
    if(Math.hypot(holes[i].x-holes[j].x,holes[i].y-holes[j].y)<=
      holes[i].radius+holes[j].radius+CONTACT_UNCERTAINTY_MM)
      fail('selected circular voids overlap, touch or approach');
  }
  const areaMm2=Math.PI*(outer.radius**2-holes.reduce((sum,h)=>sum+h.radius**2,0));
  if(!finite(areaMm2)||areaMm2<=CONTACT_UNCERTAINTY_MM**2)fail('nonpositive material area');
  return {sourceSignature:serializeSketch(doc),solution,selection,
    profile:{status:'analytic_profile_only',units:'mm',outer:[],holes,areaMm2,
      analyticBoundary:[{id:outer.id,kind:'circle',center:{x:outer.x,y:outer.y},radiusMm:outer.radius}],
      profileSelection:selection}};
}

export function normalizeMechanicalShape(raw){
  const dimensions=raw?.kind==='circle'?['outerRadiusMm']:raw?.kind==='annulus'?
    ['outerRadiusMm','innerRadiusMm']:['widthMm','heightMm'];
  if(!['circle','annulus','rectangle','obround'].includes(raw?.kind)||
    !exact(raw,['kind','centerXmm','centerYmm',...dimensions])||
    ![raw.centerXmm,raw.centerYmm,...dimensions.map(k=>raw[k])].every(finite)||
    dimensions.some(k=>raw[k]<=0)||
    (raw.kind==='annulus'&&raw.innerRadiusMm>=raw.outerRadiusMm-CONTACT_UNCERTAINTY_MM)||
    (raw.kind==='obround'&&raw.widthMm<=raw.heightMm))fail('invalid mechanical profile dimensions');
  if(Math.max(Math.abs(raw.centerXmm),Math.abs(raw.centerYmm),...dimensions.map(k=>raw[k]))>1e6)
    fail('mechanical profile exceeds coordinate bound');
  return structuredClone(raw);
}

/** Creates source-owned geometry and constraints, never a display mesh or B-rep. */
export function createMechanicalProfile(profileId,rawShape){
  checkedId(profileId);
  if(profileId.length>80)fail('profile ID too long for semantic child IDs');
  const shape=normalizeMechanicalShape(rawShape),id=profileId;
  const base={format:ANALYTIC_PROFILE_SELECTION_FORMAT,version:1};
  let sketch,selection;
  if(shape.kind==='circle'||shape.kind==='annulus'){
    const centerId=id+':center',outer=id+':outer',inner=id+':inner';
    sketch=createSketch({version:1,units:'mm',points:[{id:centerId,x:shape.centerXmm,y:shape.centerYmm}],
      lines:[],circles:[{id:outer,center:centerId,radius:shape.outerRadiusMm},
        ...(shape.kind==='annulus'?[{id:inner,center:centerId,radius:shape.innerRadiusMm}]:[])],
      constraints:[{id:id+':anchor',kind:'fixed',point:centerId,x:shape.centerXmm,y:shape.centerYmm},
        {id:id+':outer-radius',kind:'radius',circle:outer,value:shape.outerRadiusMm},
        ...(shape.kind==='annulus'?[{id:id+':inner-radius',kind:'radius',circle:inner,value:shape.innerRadiusMm}]:[])]});
    selection={...base,kind:'circle',outerCircleId:outer,holeCircleIds:shape.kind==='annulus'?[inner]:[]};
  }else if(shape.kind==='rectangle'){
    const x=shape.centerXmm,y=shape.centerYmm,w=shape.widthMm/2,h=shape.heightMm/2;
    const points=[[-w,-h],[w,-h],[w,h],[-w,h]].map(([dx,dy],i)=>({id:id+':p'+i,x:x+dx,y:y+dy}));
    const lines=points.map((p,i)=>({id:id+':edge'+i,start:p.id,end:points[(i+1)%4].id}));
    sketch=createSketch({version:1,units:'mm',points,lines,circles:[],
      constraints:points.map((p,i)=>({id:id+':fixed'+i,kind:'fixed',point:p.id,x:p.x,y:p.y}))});
    selection={...base,kind:'linear',boundaryIds:lines.map(l=>l.id),holeCircleIds:[]};
  }else{
    sketch=createObroundSlot({id,overallLengthMm:shape.widthMm,diameterMm:shape.heightMm,
      originXmm:shape.centerXmm-shape.widthMm/2,originYmm:shape.centerYmm-shape.heightMm/2});
    const inspection=inspectObroundSlot(sketch,id);
    if(!inspection.profile)fail('obround not solver admitted: '+inspection.reason);
    selection={...base,kind:'arc',boundaryIds:inspection.profile.boundary.map(e=>e.id),holeCircleIds:[]};
  }
  const result=admitSelectedAnalyticProfile(sketch,selection);
  return {sketch,selection,authoring:{format:'intuit3d.sketch.mechanical-profile-authoring',version:1,kind:shape.kind,id},
    shape,...result};
}

/** Canonical template inspection prevents a direct edit from erasing independent geometry. */
export function inspectMechanicalProfile(source,selection,authoring){
  if(!exact(authoring,['format','version','kind','id'])||
    authoring.format!=='intuit3d.sketch.mechanical-profile-authoring'||authoring.version!==1)
    fail('mechanical authoring identity missing');
  const id=checkedId(authoring.id),constraints=source?.constraints;
  if(!Array.isArray(constraints))fail('source constraints missing');
  const c=key=>constraints.find(x=>x.id===id+':'+key);
  let shape;
  if(authoring.kind==='circle'||authoring.kind==='annulus'){
    const anchor=c('anchor'),radius=c('outer-radius'),inner=c('inner-radius');
    if(anchor?.kind!=='fixed'||radius?.kind!=='radius'||(authoring.kind==='annulus'&&inner?.kind!=='radius'))
      fail('mechanical circle dimensions missing');
    shape={kind:authoring.kind,centerXmm:anchor.x,centerYmm:anchor.y,outerRadiusMm:radius.value,
      ...(authoring.kind==='annulus'?{innerRadiusMm:inner.value}:{})};
  }else if(authoring.kind==='rectangle'){
    const a=c('fixed0'),b=c('fixed2');
    if(a?.kind!=='fixed'||b?.kind!=='fixed')fail('rectangle dimensions missing');
    shape={kind:'rectangle',centerXmm:(a.x+b.x)/2,centerYmm:(a.y+b.y)/2,widthMm:b.x-a.x,heightMm:b.y-a.y};
  }else if(authoring.kind==='obround'){
    const v=inspectObroundSlot(source,id).dimensions;
    shape={kind:'obround',centerXmm:v.originXmm+v.overallLengthMm/2,centerYmm:v.originYmm+v.diameterMm/2,
      widthMm:v.overallLengthMm,heightMm:v.diameterMm};
  }else fail('unsupported mechanical authoring family');
  const recreated=createMechanicalProfile(id,shape);
  const serialize=source?.format==='intuit3d.arc-sketch'?serializeArcSketch:serializeSketch;
  if(serialize(recreated.sketch)!==serialize(source)||JSON.stringify(recreated.selection)!==JSON.stringify(selection))
    fail('independent source edits require semantic repair; cannot replace or discard them');
  return {...admitSelectedAnalyticProfile(source,selection),shape:recreated.shape,authoring:structuredClone(authoring)};
}
