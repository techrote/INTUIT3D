import test from 'node:test';
import assert from 'node:assert/strict';
import * as model from '@intuit3d/model';
import * as transactions from '@intuit3d/model/transactions';
import * as bindings from '@intuit3d/model/dimension-bindings';
import * as dimensions from '@intuit3d/model/dimension-batch-edit';
import * as archive from '@intuit3d/model/archive';
import * as sketch from '@intuit3d/sketch';
import * as discovery from '@intuit3d/sketch/profile-discovery/v1';
import * as contract from '@intuit3d/kernel-contract/occt8-analytic-profile-v7';
import {createWorkflowRuntime} from '../index.mjs';
import {createMechanicalBody,appendMechanicalCut,inspectMechanicalBodies,
  inspectMechanicalProfileRepair,createMechanicalProfileCandidate,repairMechanicalProfile,
  removeMechanicalProfileSource} from '../mechanical-authoring.mjs';
import {requestFromRuntimeAnalyticBody,inspectRuntimeAnalyticBody} from '../analytic-body.mjs';

const runtime=createWorkflowRuntime({model,transactions,bindings,dimensions,archive,sketch,discovery});
const services={runtime};
const shape={kind:'circle',centerXmm:0,centerYmm:0,outerRadiusMm:30};
const subject={bodyId:'body.main',consumerFeatureId:'extrude.main'};
const common=(h,p)=>({projectId:h.document.projectId,expectedRevision:h.document.revision,eventPrefix:p});
const inspect=h=>inspectMechanicalProfileRepair(h,subject,services);
function start(){
  let h=transactions.startUndoHistory(model.newProject('repair.campaign'));
  for(const name of ['main','independent'])h=createMechanicalBody(h,{...common(h,'create.'+name),
    sketchFeatureId:'source.'+name,extrudeFeatureId:'extrude.'+name,bodyId:'body.'+name,name,
    shape:{...shape,centerXmm:name==='main'?0:90},depthMm:12},services).history;
  return h;
}
function broken(h=start()){
  const review=inspect(h);
  return removeMechanicalProfileSource(h,{...common(h,'remove.source'),...subject,sourceFence:review.sourceFence,
    confirmedDependentFeatureIds:review.dependentFeatureIds},services).history;
}
function candidate(h,id='replacement.one',which=subject){return createMechanicalProfileCandidate(h,{
  ...common(h,'candidate.'+id),...which,sketchFeatureId:id,shape},services).history;}
function repaired(h,id='replacement.one',which=subject){
  const review=inspectMechanicalProfileRepair(h,which,services),selected=review.candidates.find(c=>c.sketchFeatureId===id);
  return repairMechanicalProfile(h,{...common(h,'repair.'+id),...which,sourceFence:review.sourceFence,
    replacementSketchFeatureId:id,expectedReplacementSignature:selected.sketchSignature},services);
}

test('removed source stays as blocked body and semantic tombstone, with no current preview',()=>{
  const original=start(),review=inspect(original),saved=runtime.save(original);
  assert.equal(review.status,'not_needed');
  assert.deepEqual(review.dependentFeatureIds,['extrude.main']);
  assert.throws(()=>removeMechanicalProfileSource(original,{...common(original,'bad.remove'),...subject,
    sourceFence:review.sourceFence,confirmedDependentFeatureIds:[]},services),/exact affected/);
  assert.equal(runtime.save(original),saved);
  const h=broken(original),rows=inspectMechanicalBodies(h,services);
  assert.equal(rows.length,2);
  assert.equal(rows[0].sketchFeatureId,'source.main');
  assert.equal(rows[0].status,'pending_intent');
  assert.match(rows[0].diagnostics.join(' '),/missing|unresolved|dependency|editable/i);
  assert.equal(rows[0].profile,null);assert.equal(rows[0].shape,null);assert.equal(rows[0].editable,false);
  assert.equal(rows[1].status,'preview_only');
  const tombstone=model.featureSnapshotsOf(h.document).find(s=>s.feature.id==='source.main');
  assert.equal(tombstone.active,false);
  assert.equal(tombstone.feature.payload.mechanicalProfile.kind,'circle');
  const pending=inspect(runtime.reopen(runtime.save(h)));
  assert.equal(pending.status,'repair_required');assert.equal(pending.sourceState,'removed');
  assert.deepEqual(pending.lastAuthoredShape,shape);
  assert.deepEqual(pending.candidates.filter(c=>c.eligible),[]);
});

test('equal-looking replacement sources remain ambiguous until explicit choice; repair undo/redo survives archive',()=>{
  let h=candidate(candidate(broken()),'replacement.two');
  h=runtime.reopen(runtime.save(h));
  const review=inspect(h),original=runtime.save(h),depth=h.undoStack.length;
  assert.equal(review.status,'ambiguous');
  assert.equal(review.candidates.filter(c=>c.eligible).length,2);
  assert.equal(model.featuresOf(h.document).find(f=>f.id===subject.consumerFeatureId).payload.sourceSketchId,'source.main');
  assert.throws(()=>repairMechanicalProfile(h,{...common(h,'no.choice'),...subject,sourceFence:review.sourceFence,
    replacementSketchFeatureId:'not-selected',expectedReplacementSignature:''},services),/explicit replacement/);
  assert.equal(runtime.save(h),original);
  const result=repaired(h,'replacement.two'),next=result.history;
  assert.equal(next.undoStack.length,depth+1);
  const consumer=model.featuresOf(next.document).find(f=>f.id===subject.consumerFeatureId);
  assert.equal(consumer.payload.sourceSketchId,'replacement.two');
  assert.deepEqual(consumer.dependsOn,['replacement.two']);
  assert.equal(inspectMechanicalBodies(next,services)[0].status,'preview_only');
  assert.equal(model.featureSnapshotsOf(next.document).find(s=>s.feature.id==='source.main').active,false);
  assert.ok(model.featuresOf(next.document).some(f=>f.id==='replacement.one'));
  assert.equal(result.invalidation.invalidatedFeatureIds.includes('extrude.independent'),false);
  const undone=runtime.undo(next,['undo.profile.repair']);
  assert.equal(inspect(undone).status,'ambiguous');
  assert.equal(model.featuresOf(undone.document).find(f=>f.id===subject.consumerFeatureId).payload.sourceSketchId,'source.main');
  const redone=runtime.redo(runtime.reopen(runtime.save(undone)),['redo.profile.repair']);
  assert.equal(inspect(redone).status,'not_needed');
  assert.equal(requestFromRuntimeAnalyticBody(redone,'body.main',{runtime,contract,requestId:'after.repair'}).profile.profileId,'replacement.two');
});

test('profile family and body ownership are stronger than visual similarity, even with forged candidate provenance',()=>{
  let h=broken(),before=runtime.save(h);
  assert.throws(()=>createMechanicalProfileCandidate(h,{...common(h,'wrong.family'),...subject,
    sketchFeatureId:'wrong.family',shape:{kind:'annulus',centerXmm:0,centerYmm:0,outerRadiusMm:30,innerRadiusMm:5}},services),/profile family/);
  assert.equal(runtime.save(h),before);
  const foreign=model.featuresOf(h.document).find(f=>f.id==='source.independent');
  h=runtime.commit(h,[{eventId:'forge.candidate',type:'feature.edit',featureId:foreign.id,patch:{payload:{...foreign.payload,
    mechanicalReplacement:{format:'intuit3d.mechanical-profile-replacement',version:1,...subject,
      originalSketchFeatureId:'source.main'}}}}]);
  const review=inspect(h),entry=review.candidates.find(c=>c.sketchFeatureId===foreign.id);
  assert.equal(entry.eligible,false);
  assert.match(entry.diagnostics.join(' '),/already owned/);
  assert.throws(()=>repairMechanicalProfile(h,{...common(h,'wrong.owner'),...subject,sourceFence:review.sourceFence,
    replacementSketchFeatureId:entry.sketchFeatureId,expectedReplacementSignature:entry.sketchSignature},services),/owned elsewhere/);
});

test('equal-revision divergent source and changed candidate invalidate the exact repair fence',()=>{
  const h=candidate(broken()),review=inspect(h);
  const other=candidate(broken(),'replacement.different');
  assert.equal(h.document.revision,other.document.revision);
  assert.throws(()=>repairMechanicalProfile(other,{...common(other,'stale.branch'),...subject,sourceFence:review.sourceFence,
    replacementSketchFeatureId:'replacement.different',expectedReplacementSignature:'stale'},services),/stale source-profile/);
  const next=runtime.commit(h,[{eventId:'candidate.constraint.changed',type:'feature.edit',featureId:'replacement.one',
    patch:{payload:{...model.featuresOf(h.document).find(f=>f.id==='replacement.one').payload,additionalIntent:'retained'}}}]);
  assert.throws(()=>repairMechanicalProfile(next,{...common(next,'stale.candidate'),...subject,sourceFence:review.sourceFence,
    replacementSketchFeatureId:'replacement.one',expectedReplacementSignature:review.candidates.find(c=>c.eligible).sketchSignature},services),/stale source-profile/);
});

test('cut source repair preserves explicit predecessor and target body and maps fresh native input',()=>{
  let h=start();
  h=appendMechanicalCut(h,{...common(h,'cut'),bodyId:'body.main',afterBodyWriterId:'extrude.main',
    sketchFeatureId:'tool.source',cutFeatureId:'cut.main',shape:{...shape,outerRadiusMm:3},extent:{kind:'blind',depthMm:4}},services).history;
  const target={bodyId:'body.main',consumerFeatureId:'cut.main'},review=inspectMechanicalProfileRepair(h,target,services);
  h=removeMechanicalProfileSource(h,{...common(h,'remove.tool'),...target,sourceFence:review.sourceFence,
    confirmedDependentFeatureIds:review.dependentFeatureIds},services).history;
  h=createMechanicalProfileCandidate(h,{...common(h,'tool.candidate'),...target,sketchFeatureId:'tool.replacement',
    shape:{...shape,outerRadiusMm:4}},services).history;
  const next=repaired(h,'tool.replacement',target).history;
  const cut=model.featuresOf(next.document).find(f=>f.id==='cut.main');
  assert.deepEqual(cut.dependsOn,['extrude.main','tool.replacement']);
  assert.equal(cut.payload.targetBodyId,'body.main');assert.deepEqual(cut.writeTargets,['body.main']);
  assert.equal(inspectMechanicalBodies(next,services)[1].status,'preview_only');
  const q=requestFromRuntimeAnalyticBody(next,'body.main',{runtime,contract,requestId:'repaired.cut'});
  assert.equal(q.cuts[0].radius,4);assert.equal(q.cuts[0].cutDepthMm,4);
});

test('missing semantic source and invalid selected curve retain original references until chosen repair',()=>{
  for(const failure of ['missing','invalid']){
    let h=start();
    const source=model.featuresOf(h.document).find(f=>f.id==='source.main'),
      consumer=model.featuresOf(h.document).find(f=>f.id==='extrude.main');
    h=runtime.commit(h,[failure==='missing'?{eventId:'break.'+failure,type:'feature.edit',featureId:consumer.id,
      patch:{dependsOn:['never.created'],payload:{...consumer.payload,sourceSketchId:'never.created'}}}:
      {eventId:'break.'+failure,type:'feature.edit',featureId:source.id,patch:{payload:{...source.payload,
        analyticProfileSelection:{...source.payload.analyticProfileSelection,outerCircleId:'deleted.selected.circle'}}}}]);
    const originalId=failure==='missing'?'never.created':'source.main';
    assert.equal(inspect(h).sourceState,failure);
    assert.equal(inspectMechanicalBodies(h,services)[0].profile,null);
    h=candidate(h);
    assert.equal(model.featuresOf(h.document).find(f=>f.id===consumer.id).payload.sourceSketchId,originalId);
    const next=repaired(runtime.reopen(runtime.save(h))).history;
    assert.equal(inspect(next).status,'not_needed');
    assert.equal(inspect(runtime.undo(next,['undo.'+failure])).sourceState,failure);
  }
});

test('source removal inspection includes transitive dependent cuts without deleting any operation',()=>{
  let h=start();
  h=appendMechanicalCut(h,{...common(h,'cut'),bodyId:'body.main',afterBodyWriterId:'extrude.main',
    sketchFeatureId:'cut.source',cutFeatureId:'cut.main',shape:{...shape,outerRadiusMm:3},extent:{kind:'blind',depthMm:4}},services).history;
  const review=inspect(h);
  assert.deepEqual(review.dependentFeatureIds,['cut.main','extrude.main']);
  const next=broken(h);
  assert.ok(model.featuresOf(next.document).some(f=>f.id==='cut.main'));
  assert.ok(model.featuresOf(next.document).some(f=>f.id==='extrude.main'));
  assert.equal(inspectMechanicalBodies(next,services)[0].cuts.length,1);
});

test('repairing a later native-only cut preserves the earlier pending writer and all tool intent',()=>{
  let h=start();
  for(let i=0;i<2;i++)h=appendMechanicalCut(h,{...common(h,'cut.'+i),bodyId:'body.main',
    afterBodyWriterId:i===0?'extrude.main':'cut.0',sketchFeatureId:'tool.'+i,cutFeatureId:'cut.'+i,
    shape:{...shape,centerXmm:i===0?-10:10,outerRadiusMm:3},extent:{kind:'through_all'}},services).history;
  const target={bodyId:'body.main',consumerFeatureId:'cut.1'},review=inspectMechanicalProfileRepair(h,target,services);
  h=removeMechanicalProfileSource(h,{...common(h,'remove.second.tool'),...target,sourceFence:review.sourceFence,
    confirmedDependentFeatureIds:review.dependentFeatureIds},services).history;
  assert.equal(inspectRuntimeAnalyticBody(h,'body.main',{runtime,contract}).kind,'unresolved');
  h=createMechanicalProfileCandidate(h,{...common(h,'second.tool.replacement'),...target,
    sketchFeatureId:'replacement.tool',shape:{...shape,centerXmm:10,outerRadiusMm:4}},services).history;
  const next=repaired(h,'replacement.tool',target).history;
  assert.equal(runtime.inspect(next).features.find(f=>f.featureId==='cut.1').status,'blocked_dependency');
  const q=requestFromRuntimeAnalyticBody(next,'body.main',{runtime,contract,requestId:'repaired.late.cut'});
  assert.equal(q.cuts.length,2);assert.equal(q.cuts[0].radius,3);assert.equal(q.cuts[1].radius,4);
  assert.deepEqual(model.featuresOf(next.document).find(f=>f.id==='cut.1').dependsOn,['cut.0','replacement.tool']);
  const readiness=inspectRuntimeAnalyticBody(next,'body.main',{runtime,contract});
  assert.equal(readiness.kind,'ready_for_native');assert.equal(readiness.exactAuthority,false);
  assert.equal(readiness.request.exportStep,false);
});
