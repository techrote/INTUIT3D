/** Mechanical authoring over the one INTENT journal and actual SKETCH constraints. */
import {featuresOf,featureSnapshotsOf,planProject} from '@intuit3d/model';
import {inspectBodyCutChain} from '@intuit3d/model/body-cut-chain';
import {createMechanicalProfile,inspectMechanicalProfile,normalizeMechanicalShape}
  from '@intuit3d/sketch/analytic-profile/v1';
export {inspectRuntimeAnalyticBody as inspectMechanicalBodyNativeReadiness} from './analytic-body.mjs';

const ID=/^[A-Za-z][A-Za-z0-9_.:-]{0,127}$/;
const fail=message=>{throw new TypeError('mechanical authoring: '+message);};
const id=(value,label)=>{if(typeof value!=='string'||!ID.test(value))fail('invalid '+label);return value;};
const finite=value=>typeof value==='number'&&Number.isFinite(value);
const AUTHORING_FORMAT='intuit3d.mechanical-feature-authoring';
const REPLACEMENT_FORMAT='intuit3d.mechanical-profile-replacement';
const authoring=kind=>({format:AUTHORING_FORMAT,version:1,profileKind:kind});
const status=(report,featureId)=>report.features.find(f=>f.featureId===featureId);
function context(history,request,{runtime}={}){
  if(typeof runtime?.commit!=='function'||typeof runtime?.inspect!=='function'||typeof runtime?.diff!=='function')
    fail('actual RUNTIME service required');
  if(!history?.document||request?.projectId!==history.document.projectId||
    request?.expectedRevision!==history.document.revision)fail('stale project/revision');
  id(request.eventPrefix,'eventPrefix');
  if(request.eventPrefix.length>100)fail('event prefix too long');
  return {runtime,features:featuresOf(history.document),report:runtime.inspect(history)};
}
function depth(value){if(!finite(value)||value<=0||value>1e6)fail('positive bounded depth required');return value;}
function extent(raw,thickness){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))fail('explicit cut extent required');
  if(raw.kind==='through_all'&&Object.keys(raw).length===1)return {kind:'through_all'};
  if(raw.kind==='blind'&&Object.keys(raw).length===2&&Object.hasOwn(raw,'depthMm')){
    const d=depth(raw.depthMm);
    if(!finite(thickness)||d>=thickness)fail('blind cut depth must be strictly less than current body depth');
    return {kind:'blind',depthMm:d};
  }
  fail('invalid cut extent');
}
const sketchPayload=created=>({sketch:created.sketch,analyticProfileSelection:created.selection,
  mechanicalProfile:created.authoring});
function created(eventId,feature){return {eventId,type:'feature.create',feature};}
function committed(history,next,runtime,bodyId){return {kind:'committed',history:next,report:runtime.inspect(next),
  invalidation:runtime.diff(history,next),bodyId,exactAuthority:false,independentInteroperability:false};}
function freshIds(features,ids){
  ids.forEach((value,i)=>id(value,'semantic ID '+i));
  if(new Set(ids).size!==ids.length)fail('aliased semantic identifiers');
  const occupied=new Set(features.flatMap(f=>[f.id,...f.writeTargets]));
  if(ids.some(value=>occupied.has(value)))fail('semantic identifier already authored');
}
function sourceInspection(feature){
  if(feature?.kind!=='sketch'||!feature.payload?.mechanicalProfile)fail('source is not an editable mechanical SKETCH');
  return inspectMechanicalProfile(feature.payload.sketch,feature.payload.analyticProfileSelection,feature.payload.mechanicalProfile);
}
function baseFor(features,bodyId){
  id(bodyId,'bodyId');
  const bases=features.filter(f=>f.kind==='extrude'&&f.writeTargets.length===1&&f.writeTargets[0]===bodyId);
  if(bases.length!==1)fail('one explicit extrusion must own selected body');
  const base=bases[0],source=features.find(f=>f.id===base.payload.sourceSketchId);
  if(!base.dependsOn.includes(source?.id))fail('extrusion has lost explicit source dependency');
  return {base,source};
}
function noBindingLoss(feature,fields){
  const entries=feature.payload?.dimensionBindings?.entries;
  if(entries?.some(e=>fields.includes(e.field)))fail('edit would overwrite a named dimension binding; edit that parameter instead');
}
function preserveKind(current,shape){
  const next=normalizeMechanicalShape(shape);
  if(current.shape.kind!==next.kind)fail('profile family replacement requires explicit reference repair');
  return next;
}

export function createMechanicalBody(history,request,services){
  const {runtime,features}=context(history,request,services);
  const {sketchFeatureId,extrudeFeatureId,bodyId}=request;
  freshIds(features,[sketchFeatureId,extrudeFeatureId,bodyId]);
  if(typeof request.name!=='string'||!request.name.trim()||request.name.length>100)fail('body name must contain 1–100 characters');
  const profile=createMechanicalProfile(sketchFeatureId,request.shape),thicknessMm=depth(request.depthMm);
  const next=runtime.commit(history,[
    created(request.eventPrefix+'.sketch',{id:sketchFeatureId,kind:'sketch',dependsOn:[],writeTargets:[],payload:sketchPayload(profile)}),
    created(request.eventPrefix+'.extrude',{id:extrudeFeatureId,kind:'extrude',dependsOn:[sketchFeatureId],writeTargets:[bodyId],
      payload:{name:request.name.trim(),sourceSketchId:sketchFeatureId,thicknessMm,units:'mm',frame:'local_xy',operation:'new_body',
        mechanicalAuthoring:authoring(profile.shape.kind)}}),
  ],request.expectedRevision);
  if(status(runtime.inspect(next),extrudeFeatureId)?.status!=='preview_only')fail('new semantic body did not produce an admitted analytic preview');
  return committed(history,next,runtime,bodyId);
}

export function editMechanicalBody(history,request,services){
  const {runtime,features,report}=context(history,request,services),{base,source}=baseFor(features,request.bodyId);
  const previous=sourceInspection(source);
  if(previous.sourceSignature!==request.expectedSketchSignature)fail('stale source SKETCH signature');
  const shape=preserveKind(previous,request.shape),thicknessMm=depth(request.depthMm);
  const shapeChanged=Object.keys(previous.shape).some(key=>previous.shape[key]!==shape[key]);
  const bound=base.payload.dimensionBindings?.entries?.some(e=>e.field==='thicknessMm');
  if(bound&&status(report,base.id)?.thicknessMm!==thicknessMm)
    fail('body depth is parameter-bound; edit the parameter or explicitly detach its binding');
  const events=[];
  if(shapeChanged){
    const profile=createMechanicalProfile(source.id,shape);
    events.push({eventId:request.eventPrefix+'.sketch',type:'feature.edit',featureId:source.id,
      patch:{payload:{...source.payload,...sketchPayload(profile)}}});
  }
  if(!bound&&base.payload.thicknessMm!==thicknessMm)events.push({eventId:request.eventPrefix+'.depth',type:'feature.edit',
    featureId:base.id,patch:{payload:{...base.payload,thicknessMm}}});
  if(!shapeChanged&&status(report,base.id)?.thicknessMm===thicknessMm)
    fail('body dimensions are unchanged');
  const next=runtime.commit(history,events,request.expectedRevision);
  if(status(runtime.inspect(next),base.id)?.status!=='preview_only')fail('edited body has no admitted analytic profile');
  return committed(history,next,runtime,request.bodyId);
}

export function appendMechanicalCut(history,request,services){
  const {runtime,features,report}=context(history,request,services),{base}=baseFor(features,request.bodyId);
  const chain=inspectBodyCutChain(history.document,request.bodyId);
  if(chain.status!=='ready'||chain.eligibleAfterWriterId!==request.afterBodyWriterId)
    fail('selected predecessor is not the unique current body terminal');
  freshIds(features,[request.sketchFeatureId,request.cutFeatureId]);
  if(!['circle','rectangle'].includes(request.shape?.kind))fail('cut tool must be a circular or rectangular profile');
  const profile=createMechanicalProfile(request.sketchFeatureId,request.shape),cutExtent=extent(request.extent,status(report,base.id)?.thicknessMm);
  const next=runtime.commit(history,[
    created(request.eventPrefix+'.sketch',{id:request.sketchFeatureId,kind:'sketch',dependsOn:[],writeTargets:[],payload:sketchPayload(profile)}),
    created(request.eventPrefix+'.cut',{id:request.cutFeatureId,kind:'cut',dependsOn:[request.afterBodyWriterId,request.sketchFeatureId],
      writeTargets:[request.bodyId],payload:{sourceSketchId:request.sketchFeatureId,targetBodyId:request.bodyId,
        units:'mm',frame:'local_xy',operation:'subtract',extent:cutExtent,
        mechanicalAuthoring:authoring(profile.shape.kind)}}),
  ],request.expectedRevision);
  const plan=planProject(next.document);
  if(plan.features.find(f=>f.feature.id===request.cutFeatureId)?.status!=='ready')fail('cut dependency contract refused');
  return committed(history,next,runtime,request.bodyId);
}

export function editMechanicalCut(history,request,services){
  const {runtime,features,report}=context(history,request,services),{base}=baseFor(features,request.bodyId);
  const cut=features.find(f=>f.id===request.cutFeatureId);
  if(cut?.kind!=='cut'||cut.writeTargets.length!==1||cut.writeTargets[0]!==request.bodyId||
    cut.payload.targetBodyId!==request.bodyId)fail('selected cut does not explicitly belong to body');
  const source=features.find(f=>f.id===cut.payload.sourceSketchId),previous=sourceInspection(source);
  if(!cut.dependsOn.includes(source.id))fail('cut is missing its source dependency');
  if(previous.sourceSignature!==request.expectedSketchSignature)fail('stale cut SKETCH signature');
  const shape=preserveKind(previous,request.shape),profile=createMechanicalProfile(source.id,shape),
    cutExtent=extent(request.extent,status(report,base.id)?.thicknessMm);
  noBindingLoss(cut,['cutDepthMm']);
  const next=runtime.commit(history,[{eventId:request.eventPrefix+'.sketch',type:'feature.edit',featureId:source.id,
    patch:{payload:{...source.payload,...sketchPayload(profile)}}},
    {eventId:request.eventPrefix+'.cut',type:'feature.edit',featureId:cut.id,patch:{payload:{...cut.payload,extent:cutExtent}}}],
    request.expectedRevision);
  return committed(history,next,runtime,request.bodyId);
}

/** Returns current semantic state only. An invalid source remains visible with a null preview. */
export function inspectMechanicalBodies(history,{runtime}={}){
  if(typeof runtime?.inspect!=='function')fail('runtime inspection required');
  const features=featuresOf(history.document),report=runtime.inspect(history),byId=new Map(features.map(f=>[f.id,f])),
    snapshots=new Map(featureSnapshotsOf(history.document).map(s=>[s.feature.id,s]));
  const inspectSource=source=>{try{return {...sourceInspection(source),error:null};}catch(e){return {shape:null,sourceSignature:null,error:String(e.message||e)};}};
  return features.filter(f=>f.kind==='extrude'&&f.writeTargets.length===1&&
    (f.payload.mechanicalAuthoring?.format===AUTHORING_FORMAT||
      snapshots.get(f.payload.sourceSketchId)?.feature.payload?.mechanicalProfile)).map(base=>{
    const bodyId=base.writeTargets[0],source=byId.get(base.payload.sourceSketchId),s=inspectSource(source),current=status(report,base.id);
    const chain=inspectBodyCutChain(history.document,bodyId),diagnostics=[...(current?.diagnostics??[])];
    if(s.error)diagnostics.push(s.error);
    if(chain.diagnostic)diagnostics.push(chain.diagnostic);
    const cuts=features.filter(f=>f.kind==='cut'&&(f.writeTargets.includes(bodyId)||f.payload.targetBodyId===bodyId))
      .sort((a,b)=>report.executableOrder.indexOf(a.id)-report.executableOrder.indexOf(b.id)).map(cut=>{
        const cutSource=byId.get(cut.payload.sourceSketchId),inspection=inspectSource(cutSource),state=status(report,cut.id);
        const sourceState=status(report,cutSource?.id),before=cut.dependsOn.filter(d=>byId.get(d)?.writeTargets.includes(bodyId));
        return {cutFeatureId:cut.id,sketchFeatureId:cut.payload.sourceSketchId,afterBodyWriterId:before.length===1?before[0]:null,
          shape:inspection.shape,extent:{...(cut.payload.extent??{kind:'through_all'})},sketchSignature:inspection.sourceSignature,
          profile:sourceState?.status==='analytic_profile_only'?sourceState.profile:null,status:state?.status??'unavailable',
          diagnostics:[...(state?.diagnostics??[]),...(inspection.error?[inspection.error]:[])]};
      });
    return {bodyId,name:typeof base.payload.name==='string'?base.payload.name:bodyId,sketchFeatureId:base.payload.sourceSketchId,
      extrudeFeatureId:base.id,terminalFeatureId:chain.eligibleAfterWriterId,shape:s.shape,
      depthMm:current?.thicknessMm??null,sketchSignature:s.sourceSignature,
      profile:current?.status==='preview_only'?current.profile:null,cuts,
      status:current?.status??'unavailable',diagnostics,parameterBoundDepth:!!base.payload.dimensionBindings?.entries?.some(e=>e.field==='thicknessMm'),
      editable:!!s.shape&&current?.status==='preview_only'};
  });
}

function repairSubject(history,bodyId,consumerFeatureId){
  id(bodyId,'bodyId');id(consumerFeatureId,'consumerFeatureId');
  const snapshots=featureSnapshotsOf(history.document),active=snapshots.filter(s=>s.active).map(s=>s.feature),
    consumer=active.find(f=>f.id===consumerFeatureId);
  if(!consumer||!['extrude','cut'].includes(consumer.kind)||consumer.writeTargets.length!==1||
    consumer.writeTargets[0]!==bodyId||(consumer.kind==='cut'&&consumer.payload.targetBodyId!==bodyId))
    fail('repair consumer does not explicitly own selected body');
  const originalSketchFeatureId=id(consumer.payload.sourceSketchId,'original source sketch');
  const original=snapshots.find(s=>s.feature.id===originalSketchFeatureId);
  const provenance=consumer.payload.mechanicalAuthoring;
  const profileKind=provenance?.format===AUTHORING_FORMAT&&provenance.version===1?
    provenance.profileKind:original?.feature.payload.mechanicalProfile?.kind;
  if(!['circle','annulus','rectangle','obround'].includes(profileKind)||
    (consumer.kind==='cut'&&!['circle','rectangle'].includes(profileKind)))
    fail('original mechanical profile family lacks semantic provenance');
  return {snapshots,active,consumer,original,originalSketchFeatureId,profileKind};
}

function dependentClosure(features,sourceId){
  const byDependency=new Map();
  for(const feature of features)for(const dependency of feature.dependsOn){
    if(!byDependency.has(dependency))byDependency.set(dependency,[]);
    byDependency.get(dependency).push(feature.id);
  }
  const found=new Set(),pending=[sourceId];
  while(pending.length)for(const next of byDependency.get(pending.pop())??[]){
    if(!found.has(next)){found.add(next);pending.push(next);}
  }
  found.delete(sourceId);return [...found].sort();
}

/** Inspect every candidate; neither geometric similarity nor one candidate is
 * permission to change a reference. Source/consumer/body provenance is durable. */
export function inspectMechanicalProfileRepair(history,{bodyId,consumerFeatureId},{runtime}={}){
  if(typeof runtime?.save!=='function'||typeof runtime?.inspect!=='function')fail('runtime inspection required');
  const subject=repairSubject(history,bodyId,consumerFeatureId),{snapshots,active,consumer,original,
    originalSketchFeatureId,profileKind}=subject,report=runtime.inspect(history),diagnostics=[];
  const sourceState=original?.active?status(report,originalSketchFeatureId):null;
  const sourceReady=sourceState?.status==='analytic_profile_only'&&consumer.dependsOn.includes(originalSketchFeatureId);
  let lastAuthoredShape=null;
  try{lastAuthoredShape=sourceInspection(original?.feature).shape;}catch{}
  if(!original)diagnostics.push('Original source identity has never been authored in this journal.');
  else if(!original.active)diagnostics.push('Original source sketch is removed; its semantic identity is retained.');
  else if(sourceState?.status!=='analytic_profile_only')diagnostics.push('Original source profile is not currently admitted.');
  if(!consumer.dependsOn.includes(originalSketchFeatureId))diagnostics.push('Consumer has lost its explicit source dependency.');
  const candidates=active.filter(f=>f.kind==='sketch'&&f.id!==originalSketchFeatureId&&f.payload.mechanicalProfile).map(source=>{
    const reasons=[];let shape=null,sketchSignature=null;
    try{const inspected=sourceInspection(source);shape=inspected.shape;sketchSignature=inspected.sourceSignature;}
    catch(error){reasons.push(String(error.message||error));}
    if(shape?.kind!==profileKind)reasons.push('Profile family differs from original semantic intent.');
    const p=source.payload.mechanicalReplacement;
    if(p?.format!==REPLACEMENT_FORMAT||p.version!==1||p.bodyId!==bodyId||
      p.consumerFeatureId!==consumerFeatureId||p.originalSketchFeatureId!==originalSketchFeatureId)
      reasons.push('Candidate lacks matching explicit source, consumer and body ownership.');
    const owners=snapshots.filter(s=>s.feature.id!==consumerFeatureId&&
      s.feature.payload.sourceSketchId===source.id).map(s=>s.feature.id);
    if(owners.length)reasons.push('Source is already owned by other operations: '+owners.join(', '));
    if(source.dependsOn.length)reasons.push('Replacement source must be independently authored.');
    if(status(report,source.id)?.status!=='analytic_profile_only')reasons.push('Candidate has no current admitted analytic profile.');
    return {sketchFeatureId:source.id,shape,sketchSignature,eligible:reasons.length===0,diagnostics:reasons};
  });
  const eligible=candidates.filter(c=>c.eligible);
  if(eligible.length>1)diagnostics.push('Several eligible source profiles remain ambiguous; choose one explicitly.');
  return {bodyId,consumerFeatureId,originalSketchFeatureId,profileKind,lastAuthoredShape,
    sourceState:original?(original.active?(sourceReady?'ready':'invalid'):'removed'):'missing',
    dependentFeatureIds:dependentClosure(active,originalSketchFeatureId),
    sourceFence:runtime.save(history),status:sourceReady?'not_needed':eligible.length>1?'ambiguous':'repair_required',
    candidates,diagnostics,exactAuthority:false};
}

/** Author a candidate without altering the broken consumer or original source. */
export function createMechanicalProfileCandidate(history,request,services){
  const {runtime,features}=context(history,request,services),subject=repairSubject(history,request.bodyId,request.consumerFeatureId);
  const inspection=inspectMechanicalProfileRepair(history,request,services);
  if(inspection.status==='not_needed')fail('source is already admitted; explicit replacement is not a broken-reference repair');
  const shape=normalizeMechanicalShape(request.shape);
  if(shape.kind!==subject.profileKind)fail('replacement profile family differs from original semantic intent');
  freshIds(features,[request.sketchFeatureId]);
  const profile=createMechanicalProfile(request.sketchFeatureId,shape);
  const next=runtime.commit(history,[created(request.eventPrefix+'.candidate',{id:request.sketchFeatureId,kind:'sketch',
    dependsOn:[],writeTargets:[],payload:{...sketchPayload(profile),mechanicalReplacement:{format:REPLACEMENT_FORMAT,
      version:1,bodyId:request.bodyId,consumerFeatureId:request.consumerFeatureId,
      originalSketchFeatureId:subject.originalSketchFeatureId}}})],request.expectedRevision);
  return committed(history,next,runtime,request.bodyId);
}

/** One explicit, source-fenced undo frame. Other references and candidates stay
 * authored unchanged, including equal-looking and retired source geometry. */
export function repairMechanicalProfile(history,request,services){
  const {runtime}=context(history,request,services),inspection=inspectMechanicalProfileRepair(history,request,services);
  if(inspection.sourceFence!==request.sourceFence)fail('stale source-profile repair inspection');
  if(inspection.status==='not_needed')fail('source is already admitted');
  const replacement=inspection.candidates.find(c=>c.sketchFeatureId===request.replacementSketchFeatureId);
  if(!replacement?.eligible||!replacement.sketchSignature||replacement.sketchSignature!==request.expectedReplacementSignature)
    fail('explicit replacement candidate is unavailable, incompatible, owned elsewhere or stale');
  const {consumer}=repairSubject(history,request.bodyId,request.consumerFeatureId);
  const dependsOn=[...new Set(consumer.dependsOn.map(dep=>dep===inspection.originalSketchFeatureId?
    replacement.sketchFeatureId:dep).concat(replacement.sketchFeatureId))];
  const next=runtime.commit(history,[{eventId:request.eventPrefix+'.repair',type:'feature.edit',featureId:consumer.id,
    patch:{dependsOn,payload:{...consumer.payload,sourceSketchId:replacement.sketchFeatureId,
      mechanicalAuthoring:authoring(inspection.profileKind)}}}],request.expectedRevision);
  const nextReport=runtime.inspect(next),nextState=status(nextReport,consumer.id);
  // A later cut remains pending behind a native-only earlier cut. Its source
  // can still be repaired semantically; that must not fabricate exact geometry
  // or require discarding the earlier writer to unblock the repair command.
  const sourceAdmitted=status(nextReport,replacement.sketchFeatureId)?.status==='analytic_profile_only';
  const cutReady=consumer.kind==='cut'&&sourceAdmitted&&
    planProject(next.document).features.find(f=>f.feature.id===consumer.id)?.status==='ready'&&
    inspectBodyCutChain(next.document,request.bodyId).status==='ready';
  if(nextState?.status!=='preview_only'&&!cutReady)fail('replacement did not repair selected consumer dependencies');
  return committed(history,next,runtime,request.bodyId);
}

/** Explicit advanced edit for exercising/recovering broken dependencies. The
 * reviewed archive fence and dependent list are required; it never cascades. */
export function removeMechanicalProfileSource(history,request,services){
  const {runtime}=context(history,request,services),inspection=inspectMechanicalProfileRepair(history,request,services),
    {consumer,original,active}=repairSubject(history,request.bodyId,request.consumerFeatureId);
  if(inspection.sourceFence!==request.sourceFence)fail('stale source removal inspection');
  if(!original?.active)fail('source is already removed or unavailable');
  const affected=dependentClosure(active,original.feature.id);
  if(!Array.isArray(request.confirmedDependentFeatureIds)||
    JSON.stringify([...request.confirmedDependentFeatureIds].sort())!==JSON.stringify(affected))
    fail('source removal requires exact affected dependent acknowledgement');
  if(!affected.includes(consumer.id))fail('selected consumer no longer depends on source');
  const next=runtime.commit(history,[{eventId:request.eventPrefix+'.remove-source',type:'feature.remove',featureId:original.feature.id}],
    request.expectedRevision);
  return committed(history,next,runtime,request.bodyId);
}
