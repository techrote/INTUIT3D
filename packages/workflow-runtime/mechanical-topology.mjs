/** Source-owned roles and conservative cylindrical-support correspondence.
 * Current native v7 metrics do not observe complete face trimming or edges. */
import {featuresOf,parseProject} from '@intuit3d/model';
import {startUndoHistory} from '@intuit3d/model/transactions';
import {ANALYTIC_TOPOLOGY_REFERENCE_FORMAT,parseAnalyticTopologyReference,
  analyticTopologyReferenceKey} from '@intuit3d/model/analytic-topology-reference/v1';
import {requestFromRuntimeAnalyticBody} from './analytic-body.mjs';
import * as contract from '@intuit3d/kernel-contract/occt8-analytic-profile-v7';

export const MECHANICAL_TOPOLOGY_OBSERVATION_FORMAT='intuit3d.mechanical-topology-observation';
export const MECHANICAL_TOPOLOGY_OBSERVATION_VERSION=1;
export const CYLINDRICAL_SIGNATURE_TOLERANCE_MM=1e-7;
const ID=/^[A-Za-z][A-Za-z0-9_.:-]{0,127}$/;
const HASH=/^[0-9a-f]{64}$/;
const observations=new WeakSet();
const fail=message=>{throw new TypeError('mechanical topology: '+message);};
const check=(condition,message)=>{if(!condition)fail(message);};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const errorText=error=>error instanceof Error?error.message:String(error);
const finite=n=>typeof n==='number'&&Number.isFinite(n);
const roleKey=reference=>analyticTopologyReferenceKey(reference);
const digest=async text=>{
  check(typeof globalThis.crypto?.subtle?.digest==='function','WebCrypto source hashing unavailable');
  const bytes=await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
};
function freeze(value){
  if(value&&typeof value==='object'&&!Object.isFrozen(value)){
    for(const child of Object.values(value))freeze(child);Object.freeze(value);
  }
  return value;
}
function sameCylinder(a,b){
  return ['x','y','radius'].every(k=>Math.abs(a[k]-b[k])<=CYLINDRICAL_SIGNATURE_TOLERANCE_MM)&&
    Math.abs(Math.abs(b.axisZ)-1)<=1e-9;
}

/** Derived matching only. Neither array establishes native authority. This
 * small shared algorithm is separately tested against split/merged supports
 * that the current v7 geometric admission deliberately refuses to construct. */
export function matchCylindricalSupports(roles,walls){
  check(Array.isArray(roles)&&roles.length<=512&&Array.isArray(walls)&&walls.length<=160,
    'bounded source roles and observed supports required');
  const keys=new Set(),matches=new Map(),reverse=new Map();
  for(const role of roles){
    check(typeof role?.key==='string'&&!keys.has(role.key),'unique semantic role keys required');keys.add(role.key);
    check(role.expectedCylindricalSupport===null||role.expectedCylindricalSupport&&
      ['x','y','radius'].every(k=>finite(role.expectedCylindricalSupport[k]))&&role.expectedCylindricalSupport.radius>0,
      'finite semantic cylindrical support required');
  }
  check(walls.every(w=>w&&['x','y','radius','axisZ'].every(k=>finite(w[k]))&&w.radius>0&&
    Math.abs(Math.abs(w.axisZ)-1)<=1e-9),'finite observed cylindrical support required');
  for(const role of roles){
    const indices=role.expectedCylindricalSupport?walls.flatMap((w,i)=>sameCylinder(role.expectedCylindricalSupport,w)?[i]:[]):[];
    matches.set(role.key,indices);
    for(const i of indices){if(!reverse.has(i))reverse.set(i,[]);reverse.get(i).push(role.key);}
  }
  return roles.map(role=>{
    const candidateOrdinals=matches.get(role.key),shared=candidateOrdinals.some(i=>reverse.get(i).length!==1);
    return {key:role.key,candidateOrdinals,status:!role.expectedCylindricalSupport?'not_cylindrical':
      candidateOrdinals.length===1&&!shared?'unique_support':!candidateOrdinals.length?'missing_support':'ambiguous_support'};
  });
}
function servicesCheck(runtime){check(typeof runtime?.inspect==='function'&&typeof runtime?.save==='function','actual RUNTIME required');}

/** Role names come from semantic producers and selected source entities. */
function sourceRoles(history,bodyId,runtime){
  const request=requestFromRuntimeAnalyticBody(history,bodyId,{runtime,contract,
    requestId:'topology.source.roles',exportStep:false});
  const features=featuresOf(history.document),byId=new Map(features.map(f=>[f.id,f])),
    base=features.find(f=>f.kind==='extrude'&&f.writeTargets.length===1&&f.writeTargets[0]===bodyId),roles=[];
  check(base,'source extrusion missing');
  const add=(owner,sourceSketchId,entities,origin,kind,id,label,geometry,support=null)=>{
    check(ID.test(id),'semantic topology role exceeds bounded identifier length');
    const reference=parseAnalyticTopologyReference({format:ANALYTIC_TOPOLOGY_REFERENCE_FORMAT,version:1,
      projectId:history.document.projectId,atRevision:history.document.revision,bodyId,
      anchor:{featureId:owner,roleId:id,kind},provenance:{sourceSketchId,sourceEntityIds:entities,origin}});
    const key=roleKey(reference);check(!roles.some(r=>r.key===key),'semantic role names collide; explicit source rename required');
    roles.push({key,reference,label,sourceGeometry:geometry,expectedCylindricalSupport:support});
  };
  const {profile,cuts}=request,t=profile.thickness,sourceId=base.payload.sourceSketchId;
  add(base.id,sourceId,[],'top_face','face','surface.top','Top face',{kind:'plane',zMm:t,normalZ:1});
  add(base.id,sourceId,[],'bottom_face','face','surface.bottom','Bottom face',{kind:'plane',zMm:0,normalZ:-1});
  for(const c of profile.boundary){
    const support=c.kind==='line'?null:{x:c.center.x,y:c.center.y,radius:c.radiusMm};
    add(base.id,sourceId,[c.id],'outer_wall','face','wall.'+c.id,'Outer wall · '+c.id,
      c.kind==='line'?{kind:'swept_line',start:c.start,end:c.end,zmin:0,zmax:t}:
        {kind:'cylindrical_support',...support,zmin:0,zmax:t},support);
    for(const [origin,prefix,z] of [['upper_edge','upper.',t],['lower_edge','lower.',0]])
      add(base.id,sourceId,[c.id],origin,'edge',prefix+c.id,(z===0?'Lower':'Upper')+' boundary · '+c.id,
        {...structuredClone(c),zMm:z});
  }
  for(const h of profile.holes){
    const counterbore=cuts.find(c=>c.kind==='circle'&&c.x===h.x&&c.y===h.y&&c.radius>h.radiusMm&&c.cutDepthMm<t),
      top=counterbore?t-counterbore.cutDepthMm:t,support={x:h.x,y:h.y,radius:h.radiusMm};
    add(base.id,sourceId,[h.id],'inner_wall','face','void.wall.'+h.id,'Internal void wall · '+h.id,
      {kind:'cylindrical_support',...support,zmin:0,zmax:top},support);
    // A counterbore removes the original upper profile rim. Its new inner
    // ledge is owned by the cutting feature below; do not move the old edge
    // identity to that different intersection merely because radii agree.
    const rims=counterbore?[['lower_edge','void.lower.',0]]:
      [['upper_edge','void.upper.',t],['lower_edge','void.lower.',0]];
    for(const [origin,prefix,z] of rims)
      add(base.id,sourceId,[h.id],origin,'edge',prefix+h.id,(z===0?'Lower':'Upper')+' void rim · '+h.id,
        {kind:'circle',center:{x:h.x,y:h.y},radiusMm:h.radiusMm,zMm:z});
  }
  for(const c of cuts){
    const writer=byId.get(c.featureId),toolId=writer.payload.sourceSketchId,tool=byId.get(toolId),
      selection=tool.payload.analyticProfileSelection,bottom=t-c.cutDepthMm;
    check(selection&&((c.kind==='circle'&&selection.kind==='circle'&&ID.test(selection.outerCircleId||''))||
      (c.kind==='rectangle'&&selection.kind==='linear'&&Array.isArray(selection.boundaryIds)&&selection.boundaryIds.length===4)),
      'explicit selected cut-source entity provenance required');
    if(c.kind==='circle'){
      const entity=selection.outerCircleId,support={x:c.x,y:c.y,radius:c.radius};
      add(writer.id,toolId,[entity],'cut_wall','face','cut.wall.'+entity,'Cut wall · '+writer.id,
        {kind:'cylindrical_support',...support,zmin:bottom,zmax:t},support);
      add(writer.id,toolId,[entity],'cut_rim','edge','cut.rim.'+entity,'Cut upper rim · '+writer.id,
        {kind:'circle',center:{x:c.x,y:c.y},radiusMm:c.radius,zMm:t});
      if(bottom>0){
        add(writer.id,toolId,[entity],'cut_floor','face','cut.floor','Blind cut floor · '+writer.id,
          {kind:'plane',zMm:bottom,normalZ:1});
        add(writer.id,toolId,[entity],'cut_floor_edge','edge','cut.floor.edge.'+entity,'Blind cut floor rim · '+writer.id,
          {kind:'circle',center:{x:c.x,y:c.y},radiusMm:c.radius,zMm:bottom});
        for(const h of profile.holes.filter(h=>h.x===c.x&&h.y===c.y&&h.radiusMm<c.radius))
          add(writer.id,sourceId,[h.id],'counterbore_inner_edge','edge','counterbore.inner.'+h.id,
            'Counterbore inner ledge rim · '+writer.id,{kind:'circle',center:{x:h.x,y:h.y},radiusMm:h.radiusMm,zMm:bottom});
      }
    }else{
      const ids=selection.boundaryIds;
      for(const [i,entity] of ids.entries())add(writer.id,toolId,[entity],'cut_wall','face','cut.wall.'+entity,
        'Rectangular pocket wall · '+entity,{kind:'rectangular_wall',side:i,x:c.x,y:c.y,width:c.width,depth:c.depth,zmin:bottom,zmax:t});
      if(bottom>0)add(writer.id,toolId,ids.slice(0,4),'cut_floor','face','cut.floor',
        'Blind rectangular cut floor · '+writer.id,{kind:'plane',zMm:bottom,normalZ:1});
    }
  }
  return {request,roles};
}

/** Bind a client reply to the exact current source. These observations are
 * deliberately memory-only; JSON cannot revive their trusted session identity. */
export async function createMechanicalTopologyObservation(history,evaluation,{runtime}={}){
  servicesCheck(runtime);
  const archive=runtime.save(history),source=evaluation?.source,result=evaluation?.result;
  check(evaluation?.kind==='experimental_body_evaluated'&&evaluation.exactAuthority===false&&
    evaluation.independentInteroperability===false&&result?.kind==='experimental_body_evaluated'&&
    result.backend==='OCCT-cxx-8.0.1'&&result.occtVersion==='8.0.1'&&result.exactAuthority===false&&
    result.independentInteroperability===false,'fresh pinned native analytic-body reply required');
  check(source?.projectId===history.document.projectId&&source.revision===history.document.revision&&
    HASH.test(source.archiveSha256||'')&&source.archiveSha256===await digest(archive),
    'native receipt belongs to a different source archive');
  check(result.projectId===source.projectId&&result.revision===source.revision&&
    result.targetBodyId===result.bodyId&&result.selection?.scope==='selected_body'&&
    result.selection.targetBodyId===result.targetBodyId&&ID.test(result.requestId||''),'native body/request scope mismatch');
  const derived=sourceRoles(history,result.targetBodyId,runtime),metrics=result.observed?.source;
  check(same(result.intendedProfile,derived.request.profile)&&same(result.intendedCuts,derived.request.cuts),
    'native geometry was evaluated from different semantic profile inputs');
  check(metrics?.valid===true&&metrics.solidCount===1&&metrics.shellCount===1&&Array.isArray(metrics.cylindricalWalls)&&
    metrics.cylindricalWalls.length<=160&&metrics.cylindricalWalls.every(w=>w&&
      ['x','y','radius','axisZ'].every(k=>finite(w[k]))&&w.radius>0&&
      Math.abs(w.x)<=1e6&&Math.abs(w.y)<=1e6&&w.radius<=1e6&&Math.abs(Math.abs(w.axisZ)-1)<=1e-9),
    'bounded native cylindrical support report required');
  const expected=contract.expectedOcct8AnalyticProfileMetrics(derived.request);
  check(same(result.expectedMetrics,expected)&&metrics.cylindricalWalls.length===expected.cylindricalWalls.length,
    'native expected metrics or cylinder coverage disagrees with current source');
  // Revalidate the extracted source measurements with the pinned contract.
  // This does not requalify STEP and cannot add native face/edge observations.
  const sourceRequest={...derived.request,requestId:result.requestId,exportStep:false};
  const assessment=contract.assessOcct8AnalyticProfileResponse(sourceRequest,{
    protocol:sourceRequest.protocol,requestId:result.requestId,featureId:result.targetBodyId,
    revision:result.revision,backend:result.backend,occtVersion:result.occtVersion,
    status:'validated_exact',units:'mm',source:metrics,stepReadback:null,stepWritten:false,
  },{currentRevision:history.document.revision});
  check(assessment.kind==='experimental_report','native source metric assessment refused');
  const walls=metrics.cylindricalWalls.map(w=>({x:w.x,y:w.y,radius:w.radius,axisZ:w.axisZ}));
  const value={format:MECHANICAL_TOPOLOGY_OBSERVATION_FORMAT,version:1,
    projectId:source.projectId,revision:source.revision,bodyId:result.targetBodyId,requestId:result.requestId,
    archiveSha256:source.archiveSha256,sourceFence:archive,coverage:'cylindrical_support_signatures_only',
    provider:'OCCT-cxx-8.0.1',cylindricalWalls:walls,signatureToleranceMm:CYLINDRICAL_SIGNATURE_TOLERANCE_MM,
    observationSha256:await digest(JSON.stringify({source,bodyId:result.targetBodyId,requestId:result.requestId,walls})),
    exactAuthority:false,completeFaceIdentity:false,edgeIdentity:false};
  freeze(value);observations.add(value);return value;
}

/** No nearest-neighbour ranking: supports must be unique in both directions. */
export function inspectMechanicalTopologyRoles(history,bodyId,{runtime,observation}={}){
  servicesCheck(runtime);const sourceFence=runtime.save(history);
  const observed=observation&&observations.has(observation)&&observation.sourceFence===sourceFence&&
    observation.bodyId===bodyId;
  const observationState=observed?'current':!observation?'missing':!observations.has(observation)?'untrusted':'stale';
  let derived;
  try{derived=sourceRoles(history,bodyId,runtime);}catch(error){return {kind:'unavailable',bodyId,sourceFence,
    observationState,roles:[],diagnostics:[errorText(error)],exactAuthority:false,completeFaceIdentity:false};}
  const walls=observed?observation.cylindricalWalls:[],matches=new Map(
    matchCylindricalSupports(derived.roles,walls).map(row=>[row.key,row]));
  const roles=derived.roles.map(role=>{
    const match=matches.get(role.key),indices=match.candidateOrdinals;
    let status='source_only',diagnostics=[];
    if(!role.expectedCylindricalSupport)diagnostics=['Current native receipt has no per-face plane or edge inventory.'];
    else if(!observed)diagnostics=['Fresh source-bound native cylindrical support observation required.'];
    else if(match.status==='unique_support'){status='observed_support';diagnostics=['Unique cylindrical support only; face trimming, complete face identity and edge identity remain unobserved.'];}
    else if(!indices.length){status='missing_native_support';diagnostics=['Expected semantic cylinder has no matching current native support.'];}
    else{status='ambiguous_support';diagnostics=['Several semantic roles or native surfaces share this cylindrical support. No face is selected automatically.'];}
    return {...role,status,observedCandidateCount:indices.length,
      observedCandidates:indices.map(i=>({observationOrdinal:i,signature:{...walls[i]}})),diagnostics,
      completeFaceIdentity:false,edgeIdentity:false};
  });
  return {kind:'inspected',bodyId,sourceFence,observationState,
    observationSha256:observed?observation.observationSha256:null,roles,diagnostics:[],
    exactAuthority:false,completeFaceIdentity:false};
}

function referenceFeatures(history,bodyId){return featuresOf(history.document).filter(f=>
  f.kind==='topology_reference'&&f.payload.topologyReference?.bodyId===bodyId);}
function sameProvenance(a,b){return same(a.anchor,b.anchor)&&same(a.provenance,b.provenance)&&a.bodyId===b.bodyId;}
function historyAt(doc,revision){return startUndoHistory(parseProject({...doc,revision,journal:doc.journal.slice(0,revision)}));}

/** The union of authored edges also catches temporarily-bound parameters and
 * removed/replaced sources. Independent timeline moves have no semantic effect. */
function relevantFeatureIds(doc,bodyId){
  const snapshots=new Map(),edges=new Map(),roots=new Set();
  for(const event of doc.journal){
    let f;
    if(event.type==='feature.create'){f=event.feature;snapshots.set(f.id,f);}
    else if(event.type==='feature.edit'){f={...snapshots.get(event.featureId),...event.patch};snapshots.set(event.featureId,f);}
    if(!f)continue;
    if(f.writeTargets.includes(bodyId)||(f.kind==='cut'&&f.payload.targetBodyId===bodyId))roots.add(f.id);
    if(!edges.has(f.id))edges.set(f.id,new Set());
    for(const dep of [...f.dependsOn,...(typeof f.payload.sourceSketchId==='string'?[f.payload.sourceSketchId]:[])])edges.get(f.id).add(dep);
  }
  const found=new Set(),pending=[...roots];
  while(pending.length){const id=pending.pop();if(found.has(id))continue;found.add(id);pending.push(...(edges.get(id)??[]));}
  return found;
}
function continuity(history,reference,context){
  const doc=history.document;
  if(reference.projectId!==doc.projectId||reference.atRevision>doc.revision)return {kind:'invalid',diagnostics:['Reference project or source revision is invalid.']};
  let source;
  try{source=context.rolesAt(reference.atRevision).find(r=>r.key===roleKey(reference));}
  catch(error){return {kind:'invalid',diagnostics:['Original source role cannot be reconstructed: '+errorText(error)]};}
  if(!source||!sameProvenance(source.reference,reference))return {kind:'invalid',diagnostics:['Reference was never authored by its claimed source feature/profile.']};
  const watched=context.watched;let checks=0;
  for(let i=reference.atRevision;i<doc.journal.length;i++){
    const event=doc.journal[i],id=event.type==='feature.create'?event.feature.id:event.featureId;
    if(event.type==='feature.move'||!watched.has(id))continue;
    if(++checks>256)return {kind:'unproven',diagnostics:['More than 256 relevant intermediate changes require an explicit fresh reference choice.']};
    try{
      const role=context.rolesAt(i+1).find(r=>r.key===roleKey(reference));
      if(!role||!sameProvenance(role.reference,reference))return {kind:'interrupted',diagnostics:[
        'Source role was removed or reassigned at revision '+(i+1)+' ('+event.eventId+'); later resemblance does not restore identity.']};
    }catch(error){return {kind:'unproven',diagnostics:['Source continuity was unavailable at revision '+(i+1)+': '+errorText(error)]};}
  }
  return {kind:'continuous',diagnostics:[]};
}

export function inspectMechanicalTopologyReferences(history,bodyId,services={}){
  const inventory=inspectMechanicalTopologyRoles(history,bodyId,services),rows=[];
  // Per-call sharing only: references to the same body inspect the same exact
  // journal prefixes once. Nothing survives the call or bypasses source fences.
  const snapshots=new Map(),context={watched:relevantFeatureIds(history.document,bodyId),rolesAt(revision){
    if(!snapshots.has(revision)){
      try{snapshots.set(revision,{roles:sourceRoles(historyAt(history.document,revision),bodyId,services.runtime).roles});}
      catch(error){snapshots.set(revision,{error});}
    }
    const found=snapshots.get(revision);if(found.error)throw found.error;return found.roles;
  }};
  if(inventory.kind==='inspected')snapshots.set(history.document.revision,{roles:inventory.roles});
  for(const feature of referenceFeatures(history,bodyId)){
    let reference;
    try{reference=parseAnalyticTopologyReference(feature.payload.topologyReference);}
    catch(error){rows.push({featureId:feature.id,name:feature.payload.name??feature.id,status:'invalid_reference',reference:null,
      candidates:[],diagnostics:[errorText(error)]});continue;}
    const current=inventory.roles.find(r=>r.key===roleKey(reference)&&sameProvenance(r.reference,reference));
    const trace=continuity(history,reference,context),required=dependencies(reference);
    let status,diagnostics=[];
    if(feature.writeTargets.length!==0||!required.every(id=>feature.dependsOn.includes(id))){
      status='invalid_reference';diagnostics=['Reference must explicitly depend on its source feature and profile without writing a body.'];
    }
    else if(trace.kind==='invalid'){status='invalid_reference';diagnostics=trace.diagnostics;}
    else if(inventory.kind==='unavailable'){status='pending_model';diagnostics=inventory.diagnostics;}
    else if(!current){status='deleted';diagnostics=['Original source-owned role is absent; the reference remains unchanged.'];}
    else{
      diagnostics.push(...trace.diagnostics);
      if(trace.kind!=='continuous')status='requires_reconciliation';
      else if(current.status==='observed_support')status='observed_support';
      else if(current.status==='ambiguous_support'||current.status==='missing_native_support')status='requires_reconciliation';
      else status='pending_native';
      diagnostics.push(...current.diagnostics);
    }
    rows.push({featureId:feature.id,name:typeof feature.payload.name==='string'?feature.payload.name:feature.id,reference,status,
      currentRole:current??null,candidates:inventory.roles.filter(r=>r.reference.anchor.kind===reference.anchor.kind),
      diagnostics,exactAuthority:false,completeFaceIdentity:false});
  }
  return {...inventory,references:rows};
}

function commandContext(history,request,{runtime}={}){
  servicesCheck(runtime);check(typeof runtime.commit==='function'&&typeof runtime.diff==='function','authoritative commit service required');
  check(request.projectId===history.document.projectId&&request.expectedRevision===history.document.revision&&
    request.expectedArchive===runtime.save(history),'stale authoring archive');
  check(ID.test(request.eventId||''),'semantic event identity required');
  check(['require_observed_support','permit_source_role'].includes(request.admission),'explicit topology evidence admission required');
  return runtime;
}
function chooseRole(history,request,services){
  const inventory=inspectMechanicalTopologyRoles(history,request.bodyId,services),selected=inventory.roles.find(r=>r.key===request.selectedRoleKey);
  check(inventory.kind==='inspected'&&selected,'explicit current source-owned role required');
  if(request.admission==='require_observed_support')check(selected.status==='observed_support'&&
    request.expectedObservationSha256===inventory.observationSha256,'a fresh unique native support observation must be explicitly selected');
  return selected;
}
const dependencies=r=>[...new Set([r.anchor.featureId,r.provenance.sourceSketchId])];
function committed(before,next,bodyId,runtime){return {kind:'committed',history:next,bodyId,report:runtime.inspect(next),
  invalidation:runtime.diff(before,next),exactAuthority:false,independentInteroperability:false};}

export function createMechanicalTopologyReference(history,request,services={}){
  const runtime=commandContext(history,request,services),selected=chooseRole(history,request,services);
  check(ID.test(request.referenceFeatureId||'')&&typeof request.name==='string'&&request.name.trim()&&request.name.length<=100,
    'named semantic reference identity required');
  const next=runtime.commit(history,[{eventId:request.eventId,type:'feature.create',feature:{id:request.referenceFeatureId,
    kind:'topology_reference',dependsOn:dependencies(selected.reference),writeTargets:[],
    payload:{name:request.name.trim(),topologyReference:selected.reference}}}],request.expectedRevision);
  return committed(history,next,request.bodyId,runtime);
}

export function repairMechanicalTopologyReference(history,request,services={}){
  const runtime=commandContext(history,request,services),inventory=inspectMechanicalTopologyReferences(history,request.bodyId,services),
    row=inventory.references.find(r=>r.featureId===request.referenceFeatureId);
  check(row?.reference&&['deleted','requires_reconciliation'].includes(row.status),'only deleted or explicitly ambiguous/interrupted references can be repaired');
  check(same(row.reference,request.expectedOriginalReference),'original reference changed after inspection');
  const selected=chooseRole(history,request,services);
  check(selected.reference.anchor.kind===row.reference.anchor.kind,'repair cannot change topology kind');
  const feature=featuresOf(history.document).find(f=>f.id===row.featureId);
  check(same([...feature.dependsOn].sort(),dependencies(row.reference).sort())&&feature.writeTargets.length===0,
    'reference has additional independent dependencies; automatic replacement would discard intent');
  const next=runtime.commit(history,[{eventId:request.eventId,type:'feature.edit',featureId:feature.id,
    patch:{dependsOn:dependencies(selected.reference),payload:{...feature.payload,topologyReference:selected.reference}}}],request.expectedRevision);
  return committed(history,next,request.bodyId,runtime);
}
