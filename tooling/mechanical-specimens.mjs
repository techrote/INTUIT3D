/** Real semantic authoring; no direct OCCT construction or injected meshes. */
import assert from 'node:assert/strict';
import * as model from '@intuit3d/model';
import * as transactions from '@intuit3d/model/transactions';
import * as bindings from '@intuit3d/model/dimension-bindings';
import * as dimensions from '@intuit3d/model/dimension-batch-edit';
import * as archive from '@intuit3d/model/archive';
import * as sketch from '@intuit3d/sketch';
import * as discovery from '@intuit3d/sketch/profile-discovery/v1';
import {moveHistoryFeature} from '@intuit3d/model/history-move';
import {createWorkflowRuntime} from '@intuit3d/workflow-runtime';
import {createLivePlateSession} from '@intuit3d/workflow-runtime/live-plate-session';
import {createMechanicalBody,editMechanicalBody,appendMechanicalCut,inspectMechanicalBodies}
  from '@intuit3d/workflow-runtime/mechanical-authoring/v1';
import {mechanicalOracle} from './mechanical-oracle.mjs';

export const runtime=createWorkflowRuntime({model,transactions,bindings,dimensions,archive,sketch,discovery});
const circle=(r,x=0,y=0)=>({kind:'circle',centerXmm:x,centerYmm:y,outerRadiusMm:r});
const ring=(r,h)=>({...circle(r),kind:'annulus',innerRadiusMm:h});
const rectangle=(w,h,x=0,y=0)=>({kind:'rectangle',centerXmm:x,centerYmm:y,widthMm:w,heightMm:h});
const obround=(w,h)=>({...rectangle(w,h),kind:'obround'});
const through=shape=>({shape,extent:{kind:'through_all'}});
const blind=(shape,depthMm)=>({shape,extent:{kind:'blind',depthMm}});

export const mechanicalSpecimens=Object.freeze([
  {id:'shaft-collar',name:'Shaft spacing collar',shape:ring(20,10),depthMm:15,cuts:[]},
  {id:'bearing-cup',name:'Recessed bearing cup',shape:circle(30),depthMm:14,cuts:[blind(circle(20),8)]},
  {id:'stepped-bearing-collar',name:'Counterbored bearing and shaft collar',shape:ring(30,8),depthMm:16,
    cuts:[blind(circle(18),6),through(circle(2.5,24))]},
  {id:'bolt-flange',name:'Four bolt annular flange',shape:ring(40,16),depthMm:8,
    cuts:[[28,0],[-28,0],[0,28],[0,-28]].map(([x,y])=>through(circle(3,x,y)))},
  {id:'obround-tie-link',name:'Obround mechanical tie link',shape:obround(100,30),depthMm:10,
    cuts:[through(circle(5,-35)),through(circle(5,35)),blind(rectangle(24,12),4)]},
  {id:'electronics-cradle',name:'Recessed electronics cradle',shape:obround(120,70),depthMm:18,
    cuts:[blind(rectangle(64,36),12),...[[-43,-18],[-43,18],[43,-18],[43,18]].map(([x,y])=>through(circle(3,x,y)))]},
  {id:'instrument-bezel',name:'Rectangular instrument bezel',shape:rectangle(90,60),depthMm:7,
    cuts:[through(rectangle(64,34)),...[[37,22],[-37,22],[37,-22],[-37,-22]].map(([x,y])=>through(circle(2.5,x,y)))]},
  {id:'stepped-tool-block',name:'Mixed-depth tool storage block',shape:rectangle(100,64),depthMm:24,
    cuts:[blind(rectangle(20,42,-30),8),blind(circle(10,5,13),16),blind(circle(7,31,-13),11)]},
  {id:'rotary-index-disk',name:'Six station rotary index disk',shape:circle(45),depthMm:6,
    cuts:[through(circle(6)),...Array.from({length:6},(_,i)=>through(circle(4,30*Math.cos(i*Math.PI/3),30*Math.sin(i*Math.PI/3))))]},
  {id:'recessed-sensor-carrier',name:'Offset sensor and cable carrier',shape:obround(110,48),depthMm:16,
    cuts:[blind(circle(13,-24),10),through(rectangle(16,22,22)),through(circle(3,43)),through(circle(3,-45))]},
]);

const common=(history,eventPrefix)=>({projectId:history.document.projectId,expectedRevision:history.document.revision,eventPrefix});
const row=h=>inspectMechanicalBodies(h,{runtime}).find(b=>b.bodyId==='body.part');
export function createMechanicalSpecimen(spec){
  let history=transactions.startUndoHistory(model.newProject('mechanical.'+spec.id));
  assert.equal(model.featuresOf(history.document).length,0);
  history=createMechanicalBody(history,{...common(history,'create.stock'),name:spec.name,
    bodyId:'body.part',sketchFeatureId:'source.stock',extrudeFeatureId:'extrude.stock',
    shape:spec.shape,depthMm:spec.depthMm},{runtime}).history;
  for(const [i,cut] of spec.cuts.entries())history=appendMechanicalCut(history,{
    ...common(history,'create.tool.'+i),bodyId:'body.part',afterBodyWriterId:row(history).terminalFeatureId,
    sketchFeatureId:'source.tool.'+i,cutFeatureId:'cut.'+i,...cut},{runtime}).history;
  return live(history);
}
export function live(initial){
  let history=initial;
  const session=createLivePlateSession({runtime,readCurrentHistory:()=>history,publishHistory:next=>{history=next;}});
  return {session,get history(){return history;},set history(next){history=next;session.refresh();}};
}
export function editedDefinition(spec){
  const shape={...spec.shape};
  if(['circle','annulus'].includes(shape.kind))shape.outerRadiusMm+=4;
  else shape.widthMm+=8;
  return {...spec,shape,depthMm:spec.depthMm+3};
}
export function assertMechanicalSource(history,spec){
  const inspected=row(history),want=mechanicalOracle(spec);
  assert.ok(inspected&&inspected.profile,'selected semantic profile must remain reconstructible');
  assert.deepEqual(inspected.shape,spec.shape);
  assert.equal(inspected.depthMm,spec.depthMm);
  assert.equal(inspected.cuts.length,spec.cuts.length);
  for(const [i,cut] of inspected.cuts.entries()){
    assert.deepEqual(cut.shape,spec.cuts[i].shape);assert.deepEqual(cut.extent,spec.cuts[i].extent);
  }
  assert.equal(runtime.inspect(history).exactGeometryAvailable,false);
  return want;
}

/** Deliberate edit history, then return the actual current durable source. */
export function exerciseMechanicalHistory(s,spec){
  const nextSpec=editedDefinition(spec),initial=row(s.history);
  s.history=editMechanicalBody(s.history,{...common(s.history,'edit.early.profile'),bodyId:'body.part',
    expectedSketchSignature:initial.sketchSignature,shape:nextSpec.shape,depthMm:spec.depthMm},{runtime}).history;
  assert.equal(s.session.currentStep({targetBodyId:'body.part'}),null,'early edit must revoke previous STEP');
  s.history=runtime.commit(s.history,[{eventId:'introduce.stock.parameter',type:'feature.create',feature:{
    id:'parameter.stock',kind:'parameter',dependsOn:[],writeTargets:[],payload:{parameter:{
      name:'stock_depth',unit:'mm',expression:{op:'literal',value:nextSpec.depthMm,unit:'mm'}}}}}]);
  s.history=runtime.editDimensions(s.history,{format:dimensions.DIMENSION_BATCH_EDIT_FORMAT,version:1,
    expectedRevision:s.history.document.revision,admission:'require_admissible',edits:[{
      eventId:'bind.stock.depth',featureId:'extrude.stock',field:'thicknessMm',
      binding:{unit:'mm',expression:{op:'ref',featureId:'parameter.stock'}}}]});
  assertMechanicalSource(s.history,nextSpec);
  s.history=runtime.undo(s.history,['undo.stock.binding']);
  assert.equal(row(s.history).depthMm,spec.depthMm);
  s.history=runtime.redo(s.history,['redo.stock.binding']);
  assertMechanicalSource(s.history,nextSpec);
  const before=inspectMechanicalBodies(s.history,{runtime});
  s.history=moveHistoryFeature(s.history,{eventId:'reorder.independent.parameter',featureId:'parameter.stock',
    afterFeatureId:null,expectedProjectId:s.history.document.projectId,expectedRevision:s.history.document.revision}).history;
  assert.deepEqual(inspectMechanicalBodies(s.history,{runtime}),before,'dependency-preserving reorder changes no geometry intent');
  if(spec.cuts.length){
    const cut=model.featuresOf(s.history.document).find(f=>f.id==='cut.0');
    s.history=runtime.commit(s.history,[{eventId:'break.explicit.cut.target',type:'feature.edit',featureId:cut.id,
      patch:{payload:{...cut.payload,targetBodyId:'body.deliberately-missing'}}}]);
    assert.equal(runtime.inspect(s.history).features.find(f=>f.featureId===cut.id).status,'invalid_feature');
    assert.equal(s.session.currentStep({targetBodyId:'body.part'}),null);
    // The owner selects the original authored body and unique predecessor.
    // Preserve all other payload fields; this is the same semantic transaction
    // used by the ordinary explicit cut repair UI, never a topology guess.
    s.history=runtime.commit(s.history,[{eventId:'repair.explicit.cut.target',type:'feature.edit',featureId:cut.id,
      patch:{payload:cut.payload}}]);
    assert.equal(runtime.inspect(s.history).features.find(f=>f.featureId===cut.id).status,'pending_exact_provider');
    s.history=runtime.undo(s.history,['undo.explicit.repair']);
    assert.equal(runtime.inspect(s.history).features.find(f=>f.featureId===cut.id).status,'invalid_feature');
    s.history=runtime.redo(s.history,['redo.explicit.repair']);
  }
  assertMechanicalSource(s.history,nextSpec);
  const saved=s.session.save(),reopened=runtime.reopen(saved);
  assert.equal(runtime.save(reopened),saved,'canonical archive must reconstruct byte-identically');
  assertMechanicalSource(reopened,nextSpec);
  return {definition:nextSpec,archive:saved};
}
