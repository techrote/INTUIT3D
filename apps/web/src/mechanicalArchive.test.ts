import test from 'node:test';
import assert from 'node:assert/strict';
import * as model from '@intuit3d/model';
import {startUndoHistory} from '@intuit3d/model/transactions';
import {commitUndoableParameterAuthoring} from '@intuit3d/model/parameter-authoring';
import {
  createMechanicalBody,appendMechanicalCut,inspectMechanicalBodies,
  inspectMechanicalProfileRepair,removeMechanicalProfileSource,
  createMechanicalProfileCandidate,repairMechanicalProfile,inspectMechanicalBodyNativeReadiness,
} from '@intuit3d/workflow-runtime/mechanical-authoring/v1';
import {inspectMechanicalTopologyRoles,createMechanicalTopologyReference,inspectMechanicalTopologyReferences}
  from '@intuit3d/workflow-runtime/mechanical-topology/v1';
import {
  runtime,reopenModelSession,serializeModelSession,modelHoleValues,modelSketchHasPlateDimensions,
  modelSketchIsEmpty,undoModelSession,redoModelSession,type ModelSession,
} from './runtimeSession.ts';

const common=(h:ModelSession,prefix:string)=>({projectId:h.document.projectId,
  expectedRevision:h.document.revision,eventPrefix:prefix});
const subject={bodyId:'body.collar',consumerFeatureId:'extrude.collar'};
const shape={kind:'annulus' as const,centerXmm:0,centerYmm:0,outerRadiusMm:30,innerRadiusMm:18};
function collar(){
  const empty=startUndoHistory(model.newProject('workbench.mechanical.archive'));
  return createMechanicalBody(empty,{...common(empty,'create'),...subject,
    sketchFeatureId:'source.collar',extrudeFeatureId:subject.consumerFeatureId,name:'Editable collar',shape,depthMm:16},{runtime}).history;
}

test('ordinary workbench reopens pure mechanical source, blind cuts and named depth without inventing a legacy fixture',()=>{
  let h=collar();
  h=appendMechanicalCut(h,{...common(h,'recess'),bodyId:subject.bodyId,afterBodyWriterId:subject.consumerFeatureId,
    sketchFeatureId:'source.recess',cutFeatureId:'cut.recess',
    shape:{kind:'circle',centerXmm:24,centerYmm:0,outerRadiusMm:3},extent:{kind:'blind',depthMm:4}},{runtime}).history;
  h=commitUndoableParameterAuthoring(h,{format:'intuit3d.parameter-authoring',version:1,
    expectedRevision:h.document.revision,admission:'require_admissible',parameter:{eventId:'name.depth',
      featureId:'parameter.depth',name:'collarHeight',unit:'mm',expression:{op:'literal',value:16,unit:'mm'}},
    bindings:[{eventId:'bind.depth',featureId:subject.consumerFeatureId,field:'thicknessMm'}]});
  const source=serializeModelSession(h),opened=reopenModelSession(source);
  assert.equal(serializeModelSession(opened),source);
  assert.equal(model.featuresOf(opened.document).some(f=>f.id==='sketch.plate'),false);
  assert.equal(modelSketchHasPlateDimensions(opened),false);
  assert.equal(modelSketchIsEmpty(opened),false);
  assert.deepEqual(modelHoleValues(opened),{});
  const body=inspectMechanicalBodies(opened,{runtime})[0];
  assert.equal(body.parameterBoundDepth,true);assert.equal(body.depthMm,16);
  assert.deepEqual(body.cuts[0].extent,{kind:'blind',depthMm:4});
  assert.equal(inspectMechanicalBodyNativeReadiness(opened,subject.bodyId,{runtime}).kind,'ready_for_native');
});

test('workbench Worker adapter preserves removed source, ambiguous replacements and undoable explicit repair across reopening',()=>{
  let h=collar();let inspection=inspectMechanicalProfileRepair(h,subject,{runtime});
  h=removeMechanicalProfileSource(h,{...common(h,'remove'),...subject,sourceFence:inspection.sourceFence,
    confirmedDependentFeatureIds:inspection.dependentFeatureIds},{runtime}).history;
  h=reopenModelSession(serializeModelSession(h));
  assert.equal(inspectMechanicalBodies(h,{runtime})[0].shape,null);
  assert.equal(inspectMechanicalBodyNativeReadiness(h,subject.bodyId,{runtime}).kind,'unresolved');
  for(const id of ['replacement.one','replacement.two'])h=createMechanicalProfileCandidate(h,{
    ...common(h,id),...subject,sketchFeatureId:id,shape},{runtime}).history;
  h=reopenModelSession(serializeModelSession(h));
  inspection=inspectMechanicalProfileRepair(h,subject,{runtime});
  assert.equal(inspection.status,'ambiguous');
  const candidate=inspection.candidates.find(c=>c.sketchFeatureId==='replacement.two')!;
  h=repairMechanicalProfile(h,{...common(h,'repair'),...subject,sourceFence:inspection.sourceFence,
    replacementSketchFeatureId:candidate.sketchFeatureId,expectedReplacementSignature:candidate.sketchSignature!},{runtime}).history;
  const reopened=reopenModelSession(serializeModelSession(h));
  assert.equal(inspectMechanicalProfileRepair(reopened,subject,{runtime}).originalSketchFeatureId,'replacement.two');
  const undone=undoModelSession(reopened);
  assert.equal(inspectMechanicalProfileRepair(undone,subject,{runtime}).status,'ambiguous');
  const redone=redoModelSession(reopenModelSession(serializeModelSession(undone)));
  assert.equal(inspectMechanicalBodyNativeReadiness(redone,subject.bodyId,{runtime}).kind,'ready_for_native');
});

test('mechanical archive admission still refuses unrelated unsupported operations and preview JSON',()=>{
  const h=runtime.commit(collar(),[{eventId:'unknown.operation',type:'feature.create',feature:{
    id:'unknown.mesh',kind:'mesh.import',dependsOn:[],writeTargets:['body.mesh'],payload:{vertices:[0,0,0]}}}]);
  assert.throws(()=>reopenModelSession(serializeModelSession(h)),/outside the supported/);
  assert.throws(()=>reopenModelSession(JSON.stringify({name:'display mesh',vertices:[0,0,0]})));
});

test('workbench reopening preserves a source-owned topology bookmark through a deliberately broken dependency',()=>{
  let h=collar();
  const inventory=inspectMechanicalTopologyRoles(h,subject.bodyId,{runtime});
  const chosen=inventory.roles.find(r=>r.reference.provenance.origin==='outer_wall')!;
  h=createMechanicalTopologyReference(h,{projectId:h.document.projectId,expectedRevision:h.document.revision,
    expectedArchive:runtime.save(h),eventId:'bookmark.create',bodyId:subject.bodyId,
    referenceFeatureId:'reference.outer',name:'Outer collar wall',selectedRoleKey:chosen.key,
    admission:'permit_source_role'},{runtime}).history;
  let reopened=reopenModelSession(serializeModelSession(h));
  assert.equal(inspectMechanicalTopologyReferences(reopened,subject.bodyId,{runtime}).references[0].status,'pending_native');
  const repair=inspectMechanicalProfileRepair(h,subject,{runtime});
  h=removeMechanicalProfileSource(h,{...common(h,'break.bookmark'),...subject,sourceFence:repair.sourceFence,
    confirmedDependentFeatureIds:repair.dependentFeatureIds},{runtime}).history;
  reopened=reopenModelSession(serializeModelSession(h));
  assert.equal(inspectMechanicalTopologyReferences(reopened,subject.bodyId,{runtime}).references[0].status,'pending_model');
  assert.deepEqual(model.featuresOf(reopened.document).find(f=>f.id==='reference.outer')!.payload,
    model.featuresOf(h.document).find(f=>f.id==='reference.outer')!.payload);
  const forged=runtime.commit(reopened,[{eventId:'bookmark.forged-write',type:'feature.edit',featureId:'reference.outer',
    patch:{writeTargets:[subject.bodyId]}}]);
  assert.throws(()=>reopenModelSession(serializeModelSession(forged)),/outside the supported/);
  for(const extra of ['kernelFaceIndex','cylindricalWalls']){
    const feature=model.featuresOf(reopened.document).find(f=>f.id==='reference.outer')!;
    const cached=runtime.commit(reopened,[{eventId:'bookmark.forged-cache.'+extra,type:'feature.edit',featureId:feature.id,
      patch:{payload:{...feature.payload,[extra]:0}}}]);
    assert.throws(()=>reopenModelSession(serializeModelSession(cached)),/outside the supported/);
  }
});
