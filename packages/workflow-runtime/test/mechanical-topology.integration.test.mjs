import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import * as model from '@intuit3d/model';
import * as transactions from '@intuit3d/model/transactions';
import * as bindings from '@intuit3d/model/dimension-bindings';
import * as dimensions from '@intuit3d/model/dimension-batch-edit';
import * as archive from '@intuit3d/model/archive';
import {moveHistoryFeature} from '@intuit3d/model/history-move';
import * as sketch from '@intuit3d/sketch';
import * as discovery from '@intuit3d/sketch/profile-discovery/v1';
import {createArcSketch} from '@intuit3d/sketch/arc-constraints/v1';
import {createMechanicalProfile} from '@intuit3d/sketch/analytic-profile/v1';
import {parseAnalyticTopologyReference} from '@intuit3d/model/analytic-topology-reference/v1';
import * as contract from '@intuit3d/kernel-contract/occt8-analytic-profile-v7';
import {runPinnedOcct8AnalyticProfile} from '@intuit3d/kernel-contract/local-occt8-analytic-profile-provider';
import {createWorkflowRuntime} from '../index.mjs';
import {createAnalyticBodyWorkflow,requestFromRuntimeAnalyticBody} from '../analytic-body.mjs';
import {createMechanicalBody,editMechanicalBody,appendMechanicalCut,editMechanicalCut,inspectMechanicalBodies,
  inspectMechanicalProfileRepair,removeMechanicalProfileSource,createMechanicalProfileCandidate,repairMechanicalProfile} from '../mechanical-authoring.mjs';
import {createMechanicalTopologyObservation,inspectMechanicalTopologyRoles,inspectMechanicalTopologyReferences,
  createMechanicalTopologyReference,repairMechanicalTopologyReference,matchCylindricalSupports} from '../mechanical-topology.mjs';

const runtime=createWorkflowRuntime({model,transactions,bindings,dimensions,archive,sketch,discovery});
const services={runtime},bodyId='body.part';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const shape={kind:'annulus',centerXmm:0,centerYmm:0,outerRadiusMm:30,innerRadiusMm:12};
const common=(h,p)=>({projectId:h.document.projectId,expectedRevision:h.document.revision,eventPrefix:p});
function start(which=shape){
  const h=transactions.startUndoHistory(model.newProject('topology.campaign'));
  return createMechanicalBody(h,{...common(h,'create'),bodyId,sketchFeatureId:'source.profile',extrudeFeatureId:'extrude.part',
    name:'Topology specimen',shape:which,depthMm:16},services).history;
}
function edit(h,which,depthMm=16){const row=inspectMechanicalBodies(h,services)[0];
  return editMechanicalBody(h,{...common(h,'edit.'+h.document.revision),bodyId,shape:which,depthMm,
    expectedSketchSignature:row.sketchSignature},services).history;}
function addCut(h,which,extent={kind:'blind',depthMm:6}){const row=inspectMechanicalBodies(h,services)[0];
  return appendMechanicalCut(h,{...common(h,'cut'),bodyId,afterBodyWriterId:row.terminalFeatureId,
    sketchFeatureId:'tool.profile',cutFeatureId:'cut.part',shape:which,extent},services).history;}
const q=h=>requestFromRuntimeAnalyticBody(h,bodyId,{runtime,contract,requestId:'topology.request',exportStep:false});

/** Synthetic native data ONLY for correspondence/control-flow unit tests.
 * Actual pinned B-rep execution is separately exercised below. */
function fixtureReply(h){
  const request=q(h),expectedMetrics=contract.expectedOcct8AnalyticProfileMetrics(request),
    metrics={...structuredClone(expectedMetrics),valid:true,
      cylindricalWalls:expectedMetrics.cylindricalWalls.map(w=>({...w,axisZ:1}))};
  return {kind:'experimental_body_evaluated',source:{projectId:h.document.projectId,revision:h.document.revision,
    archiveSha256:hash(runtime.save(h))},result:{kind:'experimental_body_evaluated',projectId:h.document.projectId,
      revision:h.document.revision,bodyId,targetBodyId:bodyId,requestId:request.requestId,
      selection:{scope:'selected_body',targetBodyId:bodyId,excludedBodyIds:[]},intendedProfile:request.profile,
      intendedCuts:request.cuts,backend:'OCCT-cxx-8.0.1',occtVersion:'8.0.1',expectedMetrics,
      observed:{source:metrics,stepReadback:null},artifact:null,exactAuthority:false,independentInteroperability:false},
    step:null,exactAuthority:false,independentInteroperability:false};
}
const observe=h=>createMechanicalTopologyObservation(h,fixtureReply(h),services);
const inventory=(h,o)=>inspectMechanicalTopologyRoles(h,bodyId,{runtime,observation:o});
const refs=(h,o)=>inspectMechanicalTopologyReferences(h,bodyId,{runtime,observation:o});
function nameRole(h,role,observation,admission='require_observed_support',id='reference.wall'){
  return createMechanicalTopologyReference(h,{projectId:h.document.projectId,expectedRevision:h.document.revision,
    expectedArchive:runtime.save(h),eventId:'name.'+id,bodyId,referenceFeatureId:id,name:id,
    selectedRoleKey:role.key,expectedObservationSha256:observation?.observationSha256,admission},{runtime,observation}).history;
}
function quarterCircle(){
  const points=[{id:'center',x:0,y:0},{id:'east',x:20,y:0},{id:'north',x:0,y:20},
    {id:'west',x:-20,y:0},{id:'south',x:0,y:-20}],rim=points.slice(1);
  const source=createArcSketch({format:'intuit3d.arc-sketch',version:1,units:'mm',points,lines:[],circles:[],
    arcs:rim.map((p,i)=>({id:'quarter.'+i,center:'center',start:p.id,end:rim[(i+1)%4].id,direction:'ccw'})),
    constraints:points.map(p=>({id:'fix.'+p.id,kind:'fixed',point:p.id,x:p.x,y:p.y}))});
  let h=transactions.startUndoHistory(model.newProject('topology.quarters'));
  return runtime.commit(h,[{eventId:'source.create',type:'feature.create',feature:{id:'source.profile',kind:'sketch',dependsOn:[],writeTargets:[],
    payload:{sketch:source,analyticProfileSelection:{format:'intuit3d.sketch.analytic-profile-selection',version:1,
      kind:'arc',boundaryIds:source.arcs.map(a=>a.id),holeCircleIds:[]}}}},
    {eventId:'extrude.create',type:'feature.create',feature:{id:'extrude.part',kind:'extrude',dependsOn:['source.profile'],
      writeTargets:[bodyId],payload:{sourceSketchId:'source.profile',thicknessMm:16,units:'mm',frame:'local_xy',operation:'new_body'}}}]);
}

test('source-owned roles distinguish unique observed cylinders from unobserved planar faces and edges',async()=>{
  const h=start(),o=await observe(h),view=inventory(h,o);
  assert.equal(view.observationState,'current');assert.equal(view.exactAuthority,false);
  assert.equal(view.roles.filter(r=>r.status==='observed_support').length,2);
  for(const role of view.roles.filter(r=>r.reference.anchor.kind==='edge'||r.sourceGeometry.kind==='plane')){
    assert.equal(role.status,'source_only');assert.equal(role.completeFaceIdentity,false);assert.equal(role.edgeIdentity,false);
  }
  assert.equal(inventory(h,JSON.parse(JSON.stringify(o))).observationState,'untrusted');
  assert.throws(()=>{o.cylindricalWalls[0].radius=999;},TypeError);
});

test('semantic ownership survives radius changes that would mislead old-signature matching',async()=>{
  let h=start(),o=await observe(h),outer=inventory(h,o).roles.find(r=>r.reference.provenance.origin==='outer_wall');
  const oldSignature=outer.expectedCylindricalSupport;
  h=nameRole(h,outer,o);h=edit(h,{...shape,outerRadiusMm:35,innerRadiusMm:30});
  const next=await observe(h),view=refs(h,next),row=view.references[0];
  assert.equal(row.status,'observed_support');assert.equal(row.currentRole.reference.provenance.origin,'outer_wall');
  assert.equal(row.currentRole.expectedCylindricalSupport.radius,35);
  assert.equal(next.cylindricalWalls.filter(w=>w.radius===oldSignature.radius).length,1,
    'old numeric signature now describes the WRONG inner wall');
  assert.equal(view.roles.find(r=>r.expectedCylindricalSupport?.radius===oldSignature.radius).reference.provenance.origin,'inner_wall');
  assert.equal(inventory(h,o).observationState,'stale');
  const saved=runtime.save(h);assert.equal(saved.includes('cylindricalWalls'),false);assert.equal(saved.includes('observationOrdinal'),false);
  const reopened=runtime.reopen(saved);assert.equal(refs(reopened).references[0].status,'pending_native');
  assert.equal(refs(reopened,await observe(reopened)).references[0].status,'observed_support');
});

test('coincident-support four-arc sketch remains refused; synthetic split/merge matching never chooses arbitrarily',()=>{
  const h=quarterCircle(),report=runtime.inspect(h);
  assert.equal(report.features.find(f=>f.featureId==='source.profile').status,'invalid_profile');
  assert.match(report.features[0].diagnostics.join(' '),/coincident or numerically ambiguous/);
  assert.equal(inventory(h).kind,'unavailable');assert.throws(()=>q(h),/dependency unavailable/);
  // Explicit synthetic support data tests the matcher only. It is never
  // branded as an observation or claimed to be a v7-supported native shape.
  const support={x:0,y:0,radius:20},wall={...support,axisZ:1},
    roles=[0,1,2,3].map(i=>({key:'face|extrude.part|quarter.'+i,expectedCylindricalSupport:support}));
  const split=matchCylindricalSupports(roles.slice(0,1),[wall,wall]);
  assert.equal(split[0].status,'ambiguous_support');assert.deepEqual(split[0].candidateOrdinals,[0,1]);
  const merged=matchCylindricalSupports(roles,[wall]);
  assert.ok(merged.every(r=>r.status==='ambiguous_support'&&r.candidateOrdinals.length===1));
  assert.ok(matchCylindricalSupports(roles,roles.map(()=>wall)).every(r=>r.status==='ambiguous_support'&&r.candidateOrdinals.length===4));
  assert.equal(matchCylindricalSupports(roles.slice(0,1),[{...wall,radius:21}])[0].status,'missing_support');
});

test('thickness edits preserve support intent but always require current source evidence',async()=>{
  let h=start(),o=await observe(h),inner=inventory(h,o).roles.find(r=>r.reference.provenance.origin==='inner_wall');
  h=nameRole(h,inner,o);h=edit(h,shape,24);
  assert.equal(refs(h,o).references[0].status,'pending_native');
  const next=await observe(h),row=refs(h,next).references[0];
  assert.equal(row.status,'observed_support');assert.equal(row.currentRole.sourceGeometry.zmax,24);
  assert.equal(row.currentRole.completeFaceIdentity,false);
});

test('counterbore trimming keeps only cylindrical-support continuity; new ledge edges stay unobserved',async()=>{
  const annulus={...shape,innerRadiusMm:8};let h=start(annulus),o=await observe(h);
  h=nameRole(h,inventory(h,o).roles.find(r=>r.reference.provenance.origin==='inner_wall'),o);
  h=nameRole(h,inventory(h).roles.find(r=>r.reference.anchor.roleId.startsWith('void.upper.')),
    undefined,'permit_source_role','reference.upper-rim');
  h=addCut(h,{kind:'circle',centerXmm:0,centerYmm:0,outerRadiusMm:18});
  const view=refs(h,await observe(h)),row=view.references[0];
  assert.equal(row.status,'observed_support');assert.equal(row.currentRole.sourceGeometry.zmax,10);
  assert.equal(row.currentRole.completeFaceIdentity,false);
  const ledge=view.roles.find(r=>r.reference.provenance.origin==='counterbore_inner_edge');
  assert.equal(ledge.status,'source_only');assert.equal(ledge.sourceGeometry.zMm,10);
  assert.equal(view.references.find(r=>r.featureId==='reference.upper-rim').status,'deleted');
  assert.equal(ledge.reference.anchor.featureId,'cut.part','new intersection edge belongs to the cut');
  assert.equal(view.roles.find(r=>r.reference.provenance.origin==='cut_floor').status,'source_only');
});

test('blind floor and rim roles become deleted under through-cut and do not silently revive after undo',async()=>{
  let h=addCut(start({kind:'circle',centerXmm:0,centerYmm:0,outerRadiusMm:30}),
    {kind:'circle',centerXmm:0,centerYmm:0,outerRadiusMm:8}),o=await observe(h);
  h=nameRole(h,inventory(h,o).roles.find(r=>r.reference.provenance.origin==='cut_floor'),o,'permit_source_role','reference.floor');
  const cut=inspectMechanicalBodies(h,services)[0].cuts[0];
  h=editMechanicalCut(h,{...common(h,'through'),bodyId,cutFeatureId:cut.cutFeatureId,shape:cut.shape,
    expectedSketchSignature:cut.sketchSignature,extent:{kind:'through_all'}},services).history;
  assert.equal(refs(h,await observe(h)).references[0].status,'deleted');
  h=runtime.undo(h,['undo.through.cut','undo.through.sketch']);
  const row=refs(h,await observe(h)).references[0];
  assert.equal(row.status,'requires_reconciliation');assert.match(row.diagnostics.join(' '),/removed or reassigned/);
});

test('identical source replacement requires explicit topology repair and keeps original through undo/redo',async()=>{
  let h=start(),o=await observe(h);
  h=nameRole(h,inventory(h,o).roles.find(r=>r.reference.provenance.origin==='outer_wall'),o);
  const subject={bodyId,consumerFeatureId:'extrude.part'},review=inspectMechanicalProfileRepair(h,subject,services);
  h=removeMechanicalProfileSource(h,{...common(h,'remove'),...subject,sourceFence:review.sourceFence,
    confirmedDependentFeatureIds:review.dependentFeatureIds},services).history;
  h=createMechanicalProfileCandidate(h,{...common(h,'candidate'),...subject,sketchFeatureId:'source.replacement',shape},services).history;
  const candidates=inspectMechanicalProfileRepair(h,subject,services),chosen=candidates.candidates.find(c=>c.eligible);
  h=repairMechanicalProfile(h,{...common(h,'repair.profile'),...subject,sourceFence:candidates.sourceFence,
    replacementSketchFeatureId:chosen.sketchFeatureId,expectedReplacementSignature:chosen.sketchSignature},services).history;
  o=await observe(h);const row=refs(h,o).references[0];assert.equal(row.status,'deleted');
  const replacement=inventory(h,o).roles.find(r=>r.reference.provenance.origin==='outer_wall'),prior=row.reference;
  const request={projectId:h.document.projectId,expectedRevision:h.document.revision,expectedArchive:runtime.save(h),
    eventId:'repair.topology',bodyId,referenceFeatureId:row.featureId,selectedRoleKey:replacement.key,
    expectedObservationSha256:o.observationSha256,expectedOriginalReference:prior,admission:'require_observed_support'};
  const next=repairMechanicalTopologyReference(h,request,{runtime,observation:o}).history;
  assert.equal(next.undoStack.length,h.undoStack.length+1);
  assert.equal(refs(next,await observe(next)).references[0].status,'observed_support');
  const undone=runtime.undo(next,['undo.topology']);assert.deepEqual(refs(undone).references[0].reference,prior);
  const redone=runtime.redo(runtime.reopen(runtime.save(undone)),['redo.topology']);
  assert.equal(refs(redone,await observe(redone)).references[0].status,'observed_support');
});

test('wrong archive/body, invalid solid and provider enumeration never establish authoritative references',async()=>{
  const h=start(),original=runtime.save(h);
  for(const mutate of [r=>{r.source.archiveSha256='0'.repeat(64);},r=>{r.result.bodyId='body.other';},
    r=>{r.result.observed.source.solidCount=2;},r=>{r.result.intendedProfile.thickness=99;},
    r=>{r.result.observed.source.volumeMm3*=2;},
    r=>{r.result.observed.source.cylindricalWalls[0]={...r.result.observed.source.cylindricalWalls[1]};}]){
    const reply=fixtureReply(h);mutate(reply);
    await assert.rejects(createMechanicalTopologyObservation(h,reply,services));
  }
  const o=await observe(h),role=inventory(h,o).roles.find(r=>r.status==='observed_support');
  assert.throws(()=>parseAnalyticTopologyReference({...role.reference,kernelFaceIndex:3}),/closed versioned/);
  assert.throws(()=>nameRole(edit(h,shape,18),role,o),/fresh unique native/);
  assert.equal(runtime.save(h),original);
});

test('independent body edits and timeline reorder preserve source roles without reusing stale observations',async()=>{
  let h=start(),o=await observe(h);
  h=nameRole(h,inventory(h,o).roles.find(r=>r.reference.provenance.origin==='outer_wall'),o);
  h=createMechanicalBody(h,{...common(h,'other'),bodyId:'body.other',sketchFeatureId:'source.other',
    extrudeFeatureId:'extrude.other',name:'Independent circular spacer',
    shape:{kind:'circle',centerXmm:100,centerYmm:0,outerRadiusMm:10},depthMm:8},services).history;
  h=moveHistoryFeature(h,{eventId:'move.other',featureId:'extrude.other',afterFeatureId:null,
    expectedProjectId:h.document.projectId,expectedRevision:h.document.revision}).history;
  const other=inspectMechanicalBodies(h,services).find(r=>r.bodyId==='body.other');
  h=editMechanicalBody(h,{...common(h,'other.edit'),bodyId:'body.other',expectedSketchSignature:other.sketchSignature,
    shape:other.shape,depthMm:14},services).history;
  assert.equal(refs(h,o).references[0].status,'pending_native');
  assert.equal(refs(h,await observe(h)).references[0].status,'observed_support');
  h=runtime.reopen(runtime.save(h));
  assert.equal(refs(h).references[0].reference.provenance.sourceSketchId,'source.profile');
  assert.equal(refs(h,await observe(h)).references[0].status,'observed_support');
});

test('imported references cannot forge ownership or omit explicit dependency contracts',async()=>{
  let h=start(),o=await observe(h);
  h=nameRole(h,inventory(h,o).roles.find(r=>r.reference.provenance.origin==='outer_wall'),o);
  const feature=model.featuresOf(h.document).find(f=>f.kind==='topology_reference');
  for(const patch of [{dependsOn:[]},
    {payload:{...feature.payload,topologyReference:{...feature.payload.topologyReference,atRevision:0}}},
    {payload:{...feature.payload,topologyReference:{...feature.payload.topologyReference,projectId:'project.wrong'}}},
    {payload:{...feature.payload,topologyReference:{...feature.payload.topologyReference,
      provenance:{...feature.payload.topologyReference.provenance,sourceSketchId:'source.unowned'}}}}]){
    const corrupt=runtime.commit(h,[{eventId:'forge.'+Object.keys(patch)[0],type:'feature.edit',featureId:feature.id,patch}]);
    const reopened=runtime.reopen(runtime.save(corrupt));
    assert.equal(refs(reopened,await observe(reopened)).references[0].status,'invalid_reference');
  }
  const base=model.featuresOf(h.document).find(f=>f.id==='extrude.part');
  h=runtime.commit(h,[{eventId:'break.source',type:'feature.edit',featureId:base.id,
    patch:{dependsOn:[...base.dependsOn,'source.missing']}}]);
  assert.equal(refs(h).references[0].status,'pending_model');
  h=runtime.undo(h,['undo.source']);
  assert.equal(refs(h,await observe(h)).references[0].status,'requires_reconciliation',
    'a temporarily invalid source must not silently reattest face ancestry');
});

test('temporary wrong-body claims are part of continuity even when their write target is forged',async()=>{
  let h=start(),o=await observe(h);
  h=nameRole(h,inventory(h,o).roles.find(r=>r.reference.provenance.origin==='outer_wall'),o);
  h=runtime.commit(h,[{eventId:'wrong.claim',type:'feature.create',feature:{id:'cut.wrong',kind:'cut',
    dependsOn:['extrude.part','source.profile'],writeTargets:['body.other'],payload:{targetBodyId:bodyId,
      sourceSketchId:'source.profile',units:'mm',frame:'local_xy',extent:{kind:'through_all'}}}}]);
  assert.equal(refs(h).references[0].status,'pending_model');
  h=runtime.commit(h,[{eventId:'remove.claim',type:'feature.remove',featureId:'cut.wrong'}]);
  assert.equal(refs(h,await observe(h)).references[0].status,'requires_reconciliation');
});

test('retrospective named parameter expressions preserve source roles and expose invalid intervals',async()=>{
  let h=start(),o=await observe(h);
  h=nameRole(h,inventory(h,o).roles.find(r=>r.reference.provenance.origin==='outer_wall'),o);
  h=runtime.commit(h,[{eventId:'parameter.create',type:'feature.create',feature:{id:'parameter.depth',kind:'parameter',
    dependsOn:[],writeTargets:[],payload:{parameter:{name:'depth',unit:'mm',expression:{op:'literal',value:18,unit:'mm'}}}}}]);
  h=runtime.editDimensions(h,{format:dimensions.DIMENSION_BATCH_EDIT_FORMAT,version:1,expectedRevision:h.document.revision,
    admission:'require_admissible',edits:[{eventId:'parameter.bind',featureId:'extrude.part',field:'thicknessMm',
      binding:{unit:'mm',expression:{op:'ref',featureId:'parameter.depth'}}}]});
  let current=refs(h,await observe(h)).references[0];assert.equal(current.status,'observed_support');
  assert.equal(current.currentRole.sourceGeometry.zmax,18);
  const parameter=model.featuresOf(h.document).find(f=>f.id==='parameter.depth');
  h=runtime.commit(h,[{eventId:'parameter.invalid',type:'feature.edit',featureId:parameter.id,
    patch:{payload:{...parameter.payload,parameter:{...parameter.payload.parameter,expression:{op:'literal',value:-2,unit:'mm'}}}}}]);
  assert.equal(refs(h).references[0].status,'pending_model');
  h=runtime.undo(h,['parameter.undo']);
  current=refs(h,await observe(h)).references[0];assert.equal(current.status,'requires_reconciliation');
  assert.equal(current.currentRole.sourceGeometry.zmax,18);
});

test('optional pinned native regeneration independently reports source-owned cylinder supports and lost floor',{
  skip:!process.env.INTUIT3D_OCCT8_WORKER,
},async()=>{
  const retained=process.env.INTUIT3D_TOPOLOGY_NATIVE_EVIDENCE_DIR,
    directory=retained??await mkdtemp(join(tmpdir(),'intuit3d-topology-native-')),
    executable=process.env.INTUIT3D_OCCT8_WORKER,
    workerSha256=hash(await readFile(executable)),records=[];
  await mkdir(directory,{recursive:true});
  const workflow=createAnalyticBodyWorkflow({runtime,contract,runPinnedOcct8AnalyticProfile:(request,options)=>
    runPinnedOcct8AnalyticProfile(request,{...options,workerExecutable:executable})});
  async function execute(h,label){
    // This is an actual saved/reopened semantic project. The B-rep is built
    // exclusively by the public RUNTIME mapper and isolated pinned provider.
    h=runtime.reopen(runtime.save(h));
    const before=runtime.save(h),path=join(directory,label+'.step'),requestId='topology.native.'+label,
      result=await workflow.evaluate(h,{targetBodyId:bodyId,requestId,readCurrentHistory:()=>h,
        exportStep:true,stepOutput:path,timeoutMs:45000});
    assert.equal(result.kind,'experimental_body_evaluated',JSON.stringify(result));
    const bytes=await readFile(path);assert.equal(result.artifact.sha256,hash(bytes));
    const reply={kind:'experimental_body_evaluated',source:{projectId:h.document.projectId,
      revision:h.document.revision,archiveSha256:hash(before)},result,step:null,
      exactAuthority:false,independentInteroperability:false};
    const observation=await createMechanicalTopologyObservation(h,reply,services),view=refs(h,observation);
    assert.equal(view.observationState,'current');
    assert.equal(runtime.save(h),before,'native observations must never mutate the semantic document');
    await writeFile(join(directory,label+'.model.json'),before);
    await writeFile(join(directory,label+'.evaluation.json'),JSON.stringify(result,null,2)+'\n');
    const record={label,revision:h.document.revision,archiveSha256:hash(before),stepSha256:hash(bytes),
      volumeMm3:result.observed.source.volumeMm3,faceCount:result.observed.source.faceCount,
      actualCylindricalWalls:result.observed.source.cylindricalWalls,
      referenceStatuses:view.references.map(r=>({featureId:r.featureId,status:r.status})),
      roleStatuses:view.roles.map(r=>({key:r.key,origin:r.reference.provenance.origin,
        status:r.status,observedCandidateCount:r.observedCandidateCount,sourceGeometry:r.sourceGeometry})),
      coverage:observation.coverage,completeFaceIdentity:false,edgeIdentity:false};
    records.push(record);return {history:h,observation,view,record};
  }
  try{
    let h=start(),first=await execute(h,'annulus');
    h=nameRole(h,first.view.roles.find(r=>r.reference.provenance.origin==='outer_wall'),first.observation);
    h=edit(h,{...shape,outerRadiusMm:35,innerRadiusMm:30});
    const changed=await execute(h,'radius-trap');
    assert.equal(changed.view.references[0].status,'observed_support');
    assert.equal(changed.view.references[0].currentRole.expectedCylindricalSupport.radius,35);
    assert.equal(changed.observation.cylindricalWalls.filter(w=>Math.abs(w.radius-30)<1e-9).length,1);
    h=edit(h,{...shape,outerRadiusMm:35,innerRadiusMm:30},24);
    const thick=await execute(h,'thickness');assert.equal(thick.view.references[0].status,'observed_support');
    assert.equal(thick.view.references[0].currentRole.sourceGeometry.zmax,24);
    assert.equal(inventory(h,changed.observation).observationState,'stale');

    let bored=start({...shape,innerRadiusMm:8}),before=await execute(bored,'counterbore-before');
    bored=nameRole(bored,before.view.roles.find(r=>r.reference.provenance.origin==='inner_wall'),before.observation);
    bored=nameRole(bored,inventory(bored).roles.find(r=>r.reference.anchor.roleId.startsWith('void.upper.')),
      undefined,'permit_source_role','reference.upper-rim');
    bored=addCut(bored,{kind:'circle',centerXmm:0,centerYmm:0,outerRadiusMm:18});
    const after=await execute(bored,'counterbore-after');
    assert.equal(after.view.references[0].status,'observed_support');
    assert.equal(after.view.references[0].currentRole.sourceGeometry.zmax,10);
    assert.equal(after.view.references.find(r=>r.featureId==='reference.upper-rim').status,'deleted');
    assert.ok(after.view.roles.filter(r=>r.reference.anchor.kind==='edge').every(r=>r.status==='source_only'));

    let pocket=addCut(start({kind:'circle',centerXmm:0,centerYmm:0,outerRadiusMm:30}),
      {kind:'circle',centerXmm:0,centerYmm:0,outerRadiusMm:8}),blind=await execute(pocket,'blind-pocket');
    pocket=nameRole(pocket,blind.view.roles.find(r=>r.reference.provenance.origin==='cut_floor'),
      blind.observation,'permit_source_role','reference.floor');
    const cut=inspectMechanicalBodies(pocket,services)[0].cuts[0];
    pocket=editMechanicalCut(pocket,{...common(pocket,'through.native'),bodyId,cutFeatureId:cut.cutFeatureId,
      shape:cut.shape,expectedSketchSignature:cut.sketchSignature,extent:{kind:'through_all'}},services).history;
    const through=await execute(pocket,'through-pocket');assert.equal(through.view.references[0].status,'deleted');
    assert.equal(through.record.faceCount,blind.record.faceCount-1);
    pocket=runtime.undo(pocket,['native.undo.cut','native.undo.tool']);
    const undo=await execute(pocket,'undo-through');assert.equal(undo.view.references[0].status,'requires_reconciliation');
    const repairRole=undo.view.roles.find(r=>r.reference.provenance.origin==='cut_floor');
    pocket=repairMechanicalTopologyReference(pocket,{projectId:pocket.document.projectId,
      expectedRevision:pocket.document.revision,expectedArchive:runtime.save(pocket),eventId:'native.repair.floor',bodyId,
      referenceFeatureId:'reference.floor',selectedRoleKey:repairRole.key,
      expectedOriginalReference:undo.view.references[0].reference,admission:'permit_source_role'},
      {runtime,observation:undo.observation}).history;
    const repaired=await execute(pocket,'repaired-floor');
    assert.equal(repaired.view.references[0].status,'pending_native','current v7 receipt cannot observe planar floor identity');
    assert.equal(hash(await readFile(executable)),workerSha256,'native binary changed during qualification');
    const sourceFiles=['packages/model/src/analytic-topology-reference.ts','packages/workflow-runtime/mechanical-topology.mjs',
      'packages/workflow-runtime/analytic-body.mjs','packages/workflow-runtime/mechanical-authoring.mjs',
      'packages/kernel-contract/src/occt8-analytic-profile-v7.mjs'];
    const sourceSha256=Object.fromEntries(await Promise.all(sourceFiles.map(async path=>[path,hash(await readFile(path))])));
    await writeFile(join(directory,'qualification.json'),JSON.stringify({
      format:'intuit3d.mechanical-topology-native-campaign',version:1,workerSha256,
      nativeSourceCommit:process.env.INTUIT3D_NATIVE_SOURCE_COMMIT??null,
      testSourceSha256:hash(await readFile(fileURLToPath(import.meta.url))),sourceSha256,records,
      directNativeExecutions:records.length,semanticSourcesReopened:true,
      coverage:'source-owned cylindrical support signatures, source continuity and explicit reference repair only',
      completeFaceIdentity:false,edgeIdentity:false,independentInteroperability:false,
      caveats:['Native cylindrical supports do not observe trimming or face ancestry.',
        'Plane and edge roles remain source-only; no full face/edge inventory exists.',
        'Split/merge equality is tested with synthetic matcher data; coincident-arc native requests stay refused.',
        'STEP hashes bind original provider bytes; independent importer qualification is separate.'],
    },null,2)+'\n');
  }finally{if(!retained)await rm(directory,{recursive:true,force:true});}
});
