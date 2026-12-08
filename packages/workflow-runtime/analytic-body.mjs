/** Revision-fenced semantic body → pinned analytic-profile-v7 adapter. Browser safe. */
import {featuresOf,planProject} from '@intuit3d/model';
import {inspectBodyCutChain} from '@intuit3d/model/body-cut-chain';
import * as pinnedAnalyticProfileContract from '@intuit3d/kernel-contract/occt8-analytic-profile-v7';

export const ANALYTIC_BODY_WORKFLOW_FORMAT='intuit3d.workflow-analytic-body';
export const ANALYTIC_BODY_WORKFLOW_VERSION=1;
export const ANALYTIC_BODY_STEP_VERIFICATION='occt8_same_engine_step_readback';
const ID=/^[A-Za-z][A-Za-z0-9_.:-]{0,127}$/;
const ensure=(condition,reason)=>{if(!condition)throw new TypeError('analytic body: '+reason);};
const item=(report,id)=>report.features.find(f=>f.featureId===id);
const message=error=>error instanceof Error?error.message:'provider failure';
const unresolved=(code,reason,extra={})=>({kind:'unresolved',code,reason,artifact:null,
  exactAuthority:false,independentInteroperability:false,...extra});
const point=p=>({x:p.x,y:p.y});
function boundaryOf(profile){
  ensure(profile?.status==='analytic_profile_only'&&profile.units==='mm'&&Array.isArray(profile.holes),
    'a solved selected analytic profile is required');
  if(Array.isArray(profile.analyticBoundary))return structuredClone(profile.analyticBoundary);
  ensure(Array.isArray(profile.outer)&&profile.outer.length>=3&&profile.outer.length<=64,
    'supported explicit profile boundary required');
  let vertices=profile.outer;
  const signed=vertices.reduce((sum,p,i)=>{const next=vertices[(i+1)%vertices.length];return sum+p.x*next.y-next.x*p.y;},0)/2;
  // Direction is a derived wire orientation; semantic point identities and coordinates remain unchanged.
  if(signed<0)vertices=[...vertices].reverse();
  return vertices.map((p,i)=>({id:p.id,kind:'line',start:point(p),end:point(vertices[(i+1)%vertices.length])}));
}
function toolOf(profile,featureId){
  const boundary=boundaryOf(profile);
  ensure(profile.holes.length===0,'cut tools cannot contain implicit islands');
  if(boundary.length===1&&boundary[0].kind==='circle'){
    const c=boundary[0];return {featureId,kind:'circle',x:c.center.x,y:c.center.y,radius:c.radiusMm};
  }
  ensure(boundary.length===4&&boundary.every(c=>c.kind==='line'),'cut tool must be a circle or axis-aligned rectangle');
  const xs=boundary.map(c=>c.start.x),ys=boundary.map(c=>c.start.y),xmin=Math.min(...xs),xmax=Math.max(...xs),
    ymin=Math.min(...ys),ymax=Math.max(...ys);
  ensure(xmax>xmin&&ymax>ymin&&new Set(boundary.map(c=>c.start.x+':'+c.start.y)).size===4&&
    boundary.every(c=>(c.start.x===xmin||c.start.x===xmax)&&(c.start.y===ymin||c.start.y===ymax)&&
      ((c.start.x===c.end.x)!==(c.start.y===c.end.y))),'selected cut profile is not a true axis-aligned rectangle');
  return {featureId,kind:'rectangle',x:(xmin+xmax)/2,y:(ymin+ymax)/2,width:xmax-xmin,depth:ymax-ymin};
}

/** No caller-supplied preview is trusted: inspect the exact current semantic history. */
export function requestFromRuntimeAnalyticBody(history,targetBodyId,{runtime,requestId,exportStep=true,contract}={}){
  ensure(typeof runtime?.inspect==='function'&&typeof contract?.parseOcct8AnalyticProfileRequest==='function',
    'real RUNTIME and pinned analytic contract required');
  ensure(ID.test(targetBodyId||'')&&ID.test(requestId||'')&&typeof exportStep==='boolean','explicit body/request identity required');
  const features=featuresOf(history.document),byId=new Map(features.map(f=>[f.id,f])),report=runtime.inspect(history),plan=planProject(history.document);
  ensure(report.projectId===history.document.projectId&&report.revision===history.document.revision&&report.exactGeometryAvailable===false,
    'mismatched source report');
  ensure(!features.some(f=>f.kind==='cut'&&f.payload.targetBodyId===targetBodyId&&
    (f.writeTargets.length!==1||f.writeTargets[0]!==targetBodyId)),'a cut claims the body with mismatched write authority');
  const writers=features.filter(f=>f.writeTargets.includes(targetBodyId)),bases=writers.filter(f=>f.kind==='extrude');
  ensure(bases.length===1&&writers.length<=17&&writers.every(f=>f.writeTargets.length===1&&['extrude','cut'].includes(f.kind)),
    'one explicit extrusion and at most sixteen supported cut writers required');
  const chain=inspectBodyCutChain(history.document,targetBodyId);
  ensure(chain.status==='ready'&&chain.eligibleAfterWriterId,'body writers lack one explicit dependency-ordered terminal');
  const base=bases[0],source=byId.get(base.payload.sourceSketchId),baseState=item(report,base.id),sourceState=item(report,source?.id);
  ensure(base.payload.units==='mm'&&base.payload.frame==='local_xy'&&
    (base.payload.operation===undefined||base.payload.operation==='new_body')&&source?.kind==='sketch'&&
    base.dependsOn.includes(source.id)&&baseState?.status==='preview_only'&&sourceState?.status==='analytic_profile_only'&&
    JSON.stringify(baseState.profile)===JSON.stringify(sourceState.profile),'extrusion/source/units/frame dependency unavailable');
  const thickness=baseState.thicknessMm;
  ensure(typeof thickness==='number'&&Number.isFinite(thickness)&&thickness>0,'resolved positive body depth required');
  const order=plan.executableOrder.filter(id=>writers.some(w=>w.id===id)),cuts=[];
  ensure(order[0]===base.id&&order.length===writers.length,'body source ordering is not admissible');
  let previous=base.id;
  for(const cutId of order.slice(1)){
    const cut=byId.get(cutId),tool=byId.get(cut.payload.sourceSketchId),toolState=item(report,tool?.id);
    const prior=cut.dependsOn.filter(id=>byId.get(id)?.writeTargets.includes(targetBodyId));
    ensure(cut.kind==='cut'&&cut.payload.targetBodyId===targetBodyId&&cut.payload.units==='mm'&&cut.payload.frame==='local_xy'&&
      (cut.payload.operation===undefined||cut.payload.operation==='subtract')&&prior.length===1&&prior[0]===previous&&
      tool?.kind==='sketch'&&cut.dependsOn.includes(tool.id)&&toolState?.status==='analytic_profile_only',
      'cut '+cutId+' has a missing, ambiguous or wrong-body source/target dependency');
    const extent=cut.payload.extent;
    let cutDepthMm;
    if(extent?.kind==='through_all'&&Object.keys(extent).length===1)cutDepthMm=thickness;
    else if(extent?.kind==='blind'&&Object.keys(extent).length===2&&
      typeof extent.depthMm==='number'&&Number.isFinite(extent.depthMm)&&extent.depthMm>0&&extent.depthMm<thickness)
      cutDepthMm=extent.depthMm;
    else throw new TypeError('analytic body: explicit through-all or strictly blind extent required for '+cutId);
    cuts.push({...toolOf(toolState.profile,cutId),cutDepthMm});previous=cutId;
  }
  return contract.parseOcct8AnalyticProfileRequest({protocol:'intuit3d/kernel/analytic-profile-v7',requestId,
    featureId:targetBodyId,revision:report.revision,units:'mm',exportStep,
    profile:{profileId:source.id,thickness,boundary:boundaryOf(sourceState.profile),
      holes:sourceState.profile.holes.map(h=>({id:h.id,x:h.x,y:h.y,radiusMm:h.radius}))},cuts});
}

/** Browser-safe readiness for a whole explicit writer chain. Individual cuts
 * can remain blocked on an earlier native-only writer; this inspects the whole
 * source contract without claiming that any exact geometry currently exists. */
export function inspectRuntimeAnalyticBody(history,targetBodyId,{runtime,contract=pinnedAnalyticProfileContract}={}){
  try{return {kind:'ready_for_native',targetBodyId,request:requestFromRuntimeAnalyticBody(history,targetBodyId,
    {runtime,contract,requestId:'analytic.body.preflight',exportStep:false}),exactAuthority:false,independentInteroperability:false};}
  catch(error){return unresolved('unsupported_profile',message(error),{targetBodyId});}
}

/** Host injects the pinned provider; archive and explicit body fences survive every async boundary. */
export function createAnalyticBodyWorkflow({runtime,contract,runPinnedOcct8AnalyticProfile}={}){
  ensure(typeof runtime?.save==='function'&&typeof runtime?.inspect==='function'&&
    typeof contract?.parseOcct8AnalyticProfileRequest==='function'&&typeof runPinnedOcct8AnalyticProfile==='function',
    'authoritative runtime, versioned contract and native provider required');
  async function evaluate(history,{targetBodyId,requestId,readCurrentHistory,exportStep=false,stepOutput,timeoutMs=25000,signal}={}){
    ensure(typeof readCurrentHistory==='function','current authoritative history reader required');
    const archive=runtime.save(history),revision=history.document.revision,projectId=history.document.projectId;
    const context={format:ANALYTIC_BODY_WORKFLOW_FORMAT,version:1,projectId,revision,targetBodyId,requestId};
    const current=()=>{try{return runtime.save(readCurrentHistory())===archive;}catch{return false;}};
    if(!current())return unresolved('stale_revision','model changed before native dispatch',context);
    if(signal?.aborted)return unresolved('cancelled','native evaluation cancelled',context);
    let request;
    try{request=requestFromRuntimeAnalyticBody(history,targetBodyId,{runtime,requestId,exportStep,contract});}
    catch(error){return unresolved('unsupported_profile',message(error),context);}
    if(exportStep&&typeof stepOutput!=='string')return unresolved('invalid_request','trusted host STEP output required',context);
    const revisionForProvider=()=>current()?revision:revision===Number.MAX_SAFE_INTEGER?0:revision+1;
    let result;
    try{result=await runPinnedOcct8AnalyticProfile(request,{readCurrentRevision:revisionForProvider,
      ...(exportStep?{stepOutput}:{}),timeoutMs,signal});}
    catch(error){return unresolved('worker_crash',message(error),context);}
    if(!current())return unresolved('stale_revision','model changed during native evaluation',context);
    if(signal?.aborted)return unresolved('cancelled','native evaluation cancelled',context);
    if(result?.kind==='unresolved')return unresolved(result.code||'requires_reconciliation',result.reason||'native provider refused',context);
    if(result?.kind!=='experimental_report'||result.requestId!==requestId||result.featureId!==targetBodyId||result.revision!==revision||
      result.backend!=='OCCT-cxx-8.0.1'||result.occtVersion!=='8.0.1'||result.exactAuthority!==false||
      result.independentInteroperability!==false||(exportStep?
        result.artifact?.verification!==ANALYTIC_BODY_STEP_VERIFICATION||result.artifactSha256!==result.artifact?.sha256:
        result.artifact!==null))return unresolved('requires_reconciliation','provider reply violates selected-body source contract',context);
    const otherBodyIds=[...new Set(featuresOf(history.document).flatMap(f=>f.writeTargets))].filter(id=>id!==targetBodyId).sort();
    return {...context,kind:'experimental_body_evaluated',bodyId:targetBodyId,
      selection:{scope:'selected_body',targetBodyId,excludedBodyIds:otherBodyIds},intendedProfile:request.profile,intendedCuts:request.cuts,
      backend:result.backend,occtVersion:result.occtVersion,observed:result.observed,expectedMetrics:result.expectedMetrics,
      artifact:result.artifact,exactAuthority:false,independentInteroperability:false,
      note:'Pinned OCCT 8.0.1 analytic-profile execution and same-engine STEP readback; independent interoperability remains a separate gate.'};
  }
  return Object.freeze({evaluate});
}
