import test from 'node:test';
import assert from 'node:assert/strict';
import * as model from '@intuit3d/model';
import * as transactions from '@intuit3d/model/transactions';
import * as bindings from '@intuit3d/model/dimension-bindings';
import * as dimensions from '@intuit3d/model/dimension-batch-edit';
import * as archive from '@intuit3d/model/archive';
import {moveHistoryFeature} from '@intuit3d/model/history-move';
import * as sketch from '@intuit3d/sketch';
import * as discovery from '@intuit3d/sketch/profile-discovery/v1';
import {createWorkflowRuntime} from '../index.mjs';
import {createMechanicalBody,editMechanicalBody,appendMechanicalCut,editMechanicalCut,inspectMechanicalBodies}
  from '../mechanical-authoring.mjs';

const runtime=createWorkflowRuntime({model,transactions,bindings,dimensions,archive,sketch,discovery});
const services={runtime};
const empty=()=>transactions.startUndoHistory(model.newProject('mechanical.campaign'));
const shapes=[
  {kind:'circle',centerXmm:0,centerYmm:0,outerRadiusMm:20},
  {kind:'annulus',centerXmm:60,centerYmm:0,outerRadiusMm:20,innerRadiusMm:10},
  {kind:'rectangle',centerXmm:120,centerYmm:0,widthMm:50,heightMm:30},
  {kind:'obround',centerXmm:180,centerYmm:0,widthMm:60,heightMm:24},
];
const common=(h,prefix)=>({projectId:h.document.projectId,expectedRevision:h.document.revision,eventPrefix:prefix});
function add(h,shape,index=0){return createMechanicalBody(h,{...common(h,'create.'+index),
  bodyId:'body.'+index,sketchFeatureId:'sketch.'+index,extrudeFeatureId:'extrude.'+index,
  name:'Mechanical '+shape.kind,shape,depthMm:12},services).history;}
const row=(h,i=0)=>inspectMechanicalBodies(h,services).find(r=>r.bodyId==='body.'+i);

test('four distinct mechanical profiles author from empty, solve, preserve analytic curves and reopen',()=>{
  let h=empty();
  for(const [i,shape] of shapes.entries())h=add(h,shape,i);
  const rows=inspectMechanicalBodies(h,services);
  assert.equal(rows.length,4);
  assert.deepEqual(rows.map(r=>r.status),Array(4).fill('preview_only'));
  assert.deepEqual(rows.map(r=>r.shape),shapes);
  assert.equal(rows[0].profile.analyticBoundary[0].kind,'circle');
  assert.equal(rows[1].profile.holes.length,1);
  assert.equal(rows[2].profile.outer.length,4);
  assert.equal(rows[3].profile.analyticBoundary.filter(e=>e.kind==='arc').length,2);
  assert.ok(Math.abs(rows[1].profile.areaMm2-Math.PI*300)<1e-9);
  assert.equal(runtime.save(runtime.reopen(runtime.save(h))),runtime.save(h));
  assert.deepEqual(inspectMechanicalBodies(runtime.reopen(runtime.save(h)),services),rows);
  assert.equal(runtime.inspect(h).exactGeometryAvailable,false);
});

test('retrospective profile/depth edit is one undo transaction and invalidates only its body',()=>{
  let h=add(add(empty(),shapes[0]),shapes[3],1);
  const r=row(h),source=runtime.save(h);
  const result=editMechanicalBody(h,{...common(h,'resize'),bodyId:r.bodyId,expectedSketchSignature:r.sketchSignature,
    shape:{...r.shape,outerRadiusMm:25},depthMm:15},services);
  assert.equal(runtime.save(h),source);
  assert.ok(result.invalidation.invalidatedFeatureIds.includes('extrude.0'));
  assert.ok(!result.invalidation.invalidatedFeatureIds.includes('extrude.1'));
  assert.equal(row(result.history).shape.outerRadiusMm,25);
  assert.equal(row(result.history).depthMm,15);
  const undone=runtime.undo(result.history,['undo.depth','undo.sketch']);
  assert.equal(row(undone).shape.outerRadiusMm,20);
  assert.equal(row(undone).depthMm,12);
  const redone=runtime.redo(undone,['redo.sketch','redo.depth']);
  assert.equal(row(runtime.reopen(runtime.save(redone))).shape.outerRadiusMm,25);
});

test('explicit blind and through cuts preserve independent sketch/source/target identity across edit and reopen',()=>{
  let h=add(empty(),shapes[0]);
  h=appendMechanicalCut(h,{...common(h,'cut.one'),bodyId:'body.0',afterBodyWriterId:'extrude.0',
    cutFeatureId:'cut.1',sketchFeatureId:'tool.1',shape:{kind:'circle',centerXmm:0,centerYmm:0,outerRadiusMm:5},
    extent:{kind:'blind',depthMm:4}},services).history;
  h=appendMechanicalCut(h,{...common(h,'cut.two'),bodyId:'body.0',afterBodyWriterId:'cut.1',
    cutFeatureId:'cut.2',sketchFeatureId:'tool.2',shape:{kind:'rectangle',centerXmm:10,centerYmm:0,widthMm:3,heightMm:5},
    extent:{kind:'through_all'}},services).history;
  const inspected=row(h);
  assert.equal(inspected.terminalFeatureId,'cut.2');
  assert.deepEqual(inspected.cuts.map(c=>c.afterBodyWriterId),['extrude.0','cut.1']);
  assert.deepEqual(inspected.cuts.map(c=>c.extent),[{kind:'blind',depthMm:4},{kind:'through_all'}]);
  const cut=inspected.cuts[0];
  h=editMechanicalCut(h,{...common(h,'edit.cut'),bodyId:'body.0',cutFeatureId:cut.cutFeatureId,
    expectedSketchSignature:cut.sketchSignature,shape:{...cut.shape,outerRadiusMm:6},extent:{kind:'blind',depthMm:5}},services).history;
  assert.equal(row(runtime.reopen(runtime.save(h))).cuts[0].shape.outerRadiusMm,6);
  assert.equal(row(h).cuts[1].afterBodyWriterId,'cut.1');
});

test('wrong targets, stale signatures, invalid depths and changed profile families refuse without mutation',()=>{
  const h=add(empty(),shapes[1]),original=runtime.save(h),r=row(h);
  const request={...common(h,'bad'),bodyId:r.bodyId,expectedSketchSignature:r.sketchSignature,shape:r.shape,depthMm:14};
  assert.throws(()=>editMechanicalBody(h,{...request,expectedSketchSignature:'stale'},services),/stale source/);
  assert.throws(()=>editMechanicalBody(h,{...request,shape:shapes[0]},services),/replacement requires/);
  assert.throws(()=>appendMechanicalCut(h,{...common(h,'bad.cut'),bodyId:'body.other',afterBodyWriterId:'extrude.0',
    sketchFeatureId:'cut.tool',cutFeatureId:'cut.operation',shape:shapes[0],extent:{kind:'through_all'}},services),/one explicit/);
  assert.throws(()=>appendMechanicalCut(h,{...common(h,'deep.cut'),bodyId:r.bodyId,afterBodyWriterId:r.terminalFeatureId,
    sketchFeatureId:'cut.tool',cutFeatureId:'cut.operation',shape:shapes[0],extent:{kind:'blind',depthMm:12}},services),/strictly less/);
  assert.equal(runtime.save(h),original);
});

test('deleted selected circle never guesses the surviving circle; independent body remains valid',()=>{
  let h=add(add(empty(),shapes[1]),shapes[3],1);
  const f=model.featuresOf(h.document).find(f=>f.id==='sketch.0'),payload=structuredClone(f.payload);
  payload.analyticProfileSelection.outerCircleId='deleted.outer';
  h=runtime.commit(h,[{eventId:'break.source',type:'feature.edit',featureId:f.id,patch:{payload}}]);
  const report=runtime.inspect(h);
  assert.equal(report.features.find(f=>f.featureId==='sketch.0').status,'invalid_profile');
  assert.equal(report.features.find(f=>f.featureId==='extrude.0').status,'blocked_dependency');
  assert.equal(report.features.find(f=>f.featureId==='extrude.1').status,'preview_only');
  assert.equal(row(h).profile,null);
  assert.equal(row(h).editable,false);
  const reopened=runtime.reopen(runtime.save(h));
  const repaired=runtime.commit(reopened,[{eventId:'repair.source',type:'feature.edit',featureId:f.id,patch:{payload:f.payload}}]);
  assert.equal(row(repaired).status,'preview_only');
  assert.equal(row(runtime.undo(repaired,['undo.repair'])).status,'blocked_dependency');
});

test('independent authoring reordering preserves dependency semantics and all circular profile references',()=>{
  const h=add(add(empty(),shapes[0]),shapes[1],1);
  const moved=moveHistoryFeature(h,{eventId:'move.later.sketch',featureId:'sketch.1',afterFeatureId:null,
    expectedProjectId:h.document.projectId,expectedRevision:h.document.revision}).history;
  const original=inspectMechanicalBodies(h,services).sort((a,b)=>a.bodyId.localeCompare(b.bodyId));
  assert.deepEqual(inspectMechanicalBodies(moved,services).sort((a,b)=>a.bodyId.localeCompare(b.bodyId)),original);
  assert.equal(runtime.inspect(moved).authoredOrder[0],'sketch.1');
});

test('depth-only intent edits retain the identical source and append only the changed semantic event',()=>{
  const h=add(empty(),shapes[0]),r=row(h),source=model.featuresOf(h.document).find(f=>f.id===r.sketchFeatureId);
  // Field order in a UI-generated value is not a change to engineering intent.
  const reordered={outerRadiusMm:r.shape.outerRadiusMm,centerYmm:r.shape.centerYmm,kind:r.shape.kind,centerXmm:r.shape.centerXmm};
  const next=editMechanicalBody(h,{...common(h,'depth.only'),bodyId:r.bodyId,
    expectedSketchSignature:r.sketchSignature,shape:reordered,depthMm:18},services);
  assert.equal(next.history.document.revision,h.document.revision+1);
  assert.equal(next.history.document.journal.at(-1).featureId,r.extrudeFeatureId);
  assert.deepEqual(model.featuresOf(next.history.document).find(f=>f.id===r.sketchFeatureId),source);
  assert.deepEqual(next.invalidation.invalidatedFeatureIds,[r.extrudeFeatureId]);
  assert.equal(row(runtime.undo(next.history,['undo.depth.only'])).depthMm,12);
});

test('retrospective named expression controls body height without rewriting fallback and cannot be erased by direct edit',()=>{
  let h=add(empty(),shapes[0]);
  h=runtime.commit(h,[{eventId:'create.parameter',type:'feature.create',feature:{id:'parameter.height',kind:'parameter',
    dependsOn:[],writeTargets:[],payload:{parameter:{name:'height',unit:'mm',expression:{op:'literal',value:18,unit:'mm'}}}}}]);
  h=runtime.editDimensions(h,{format:dimensions.DIMENSION_BATCH_EDIT_FORMAT,version:1,expectedRevision:h.document.revision,
    admission:'require_admissible',edits:[{eventId:'bind.height',featureId:'extrude.0',field:'thicknessMm',
      binding:{unit:'mm',expression:{op:'ref',featureId:'parameter.height'}}}]});
  assert.equal(row(h).depthMm,18);
  assert.equal(row(h).parameterBoundDepth,true);
  assert.equal(model.featuresOf(h.document).find(f=>f.id==='extrude.0').payload.thicknessMm,12);
  const r=row(h);
  assert.throws(()=>editMechanicalBody(h,{...common(h,'overwrite'),bodyId:r.bodyId,expectedSketchSignature:r.sketchSignature,
    shape:{...r.shape,outerRadiusMm:22},depthMm:14},services),/parameter-bound/);
  h=editMechanicalBody(h,{...common(h,'preserve'),bodyId:r.bodyId,expectedSketchSignature:r.sketchSignature,
    shape:{...r.shape,outerRadiusMm:22},depthMm:18},services).history;
  assert.equal(row(runtime.reopen(runtime.save(h))).depthMm,18);
  assert.equal(row(h).parameterBoundDepth,true);
});
