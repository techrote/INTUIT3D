/**
 * Integration-owned authored engineering specimens. Uses only accepted
 * INTENT/SKETCH/RUNTIME commands; no second model, solver, or mock provider.
 * The dimensions below are independent input/analytic witnesses, not B-reps.
 */
import assert from 'node:assert/strict';
import * as model from '@intuit3d/model';
import * as transactions from '@intuit3d/model/transactions';
import * as bindings from '@intuit3d/model/dimension-bindings';
import * as dimensions from '@intuit3d/model/dimension-batch-edit';
import * as archive from '@intuit3d/model/archive';
import * as sketch from '@intuit3d/sketch';
import * as discovery from '@intuit3d/sketch/profile-discovery/v1';
import * as plateContract from '@intuit3d/kernel-contract/plate-v1';
import {createClosedContour,editClosedContourVertices} from '@intuit3d/sketch/closed-contour-authoring/v1';
import {createWorkflowRuntime,CLOSED_CONTOUR_TRANSACTION_FORMAT} from '@intuit3d/workflow-runtime';
import {createLivePlateSession} from '@intuit3d/workflow-runtime/live-plate-session';
import {rectanglePlateFromProfile} from '@intuit3d/workflow-runtime/experimental-plate';

export const runtime=createWorkflowRuntime({model,transactions,bindings,dimensions,archive,sketch,discovery});
export const dependencies={model,plateContract};
const specs=[
  ['mounting-plate',120,80,8,[[35,40,6],[85,40,6]]],
  ['motor-foot-adapter',140,90,10,[[30,45,7],[110,45,7]]],
  ['fixture-plate',150,100,12,[[30,25,5],[120,25,5],[30,75,5],[120,75,5]]],
  ['instrument-panel',160,80,3,[[40,40,10],[120,40,8]]],
  ['spacer-plate',80,50,15,[[20,25,4],[60,25,4]]],
  ['bearing-retainer',100,70,6,[[25,35,8],[75,35,8]]],
  ['cable-gland-panel',120,60,4,[[30,30,9],[100,30,12]]],
  ['sensor-mount',90,60,5,[[20,30,3],[70,30,5]]],
];
export const specimens=Object.freeze(specs.map(([id,width,depth,thickness,holes])=>
  Object.freeze({id,width,depth,thickness,editedWidth:width+10,
    holes:Object.freeze(holes.map(([x,y,radius])=>Object.freeze({x,y,radius})))})));
const create=(eventId,feature)=>({eventId,type:'feature.create',feature});
const send=(s,kind,payload)=>{
  const state=s.session.refresh();
  return s.session.applyCommand({kind,projectId:state.projectId,expectedRevision:state.revision,...payload});
};
const commit=(s,kind,payload)=>{
  const result=send(s,kind,payload);
  assert.equal(result.kind,'committed',JSON.stringify(result));
  return result;
};
const vertices=(w,d)=>[{x:0,y:0},{x:w,y:0},{x:w,y:d},{x:0,y:d}];
function sketchOf(s){
  return sketch.validateSketch(model.featuresOf(s.history.document)
    .find(f=>f.id==='sketch.plate').payload.sketch);
}
function live(initial){
  let history=initial;
  return {session:createLivePlateSession({runtime,readCurrentHistory:()=>history,
    publishHistory:next=>{history=next;}}),get history(){return history;}};
}
function blank(spec){
  const seed=runtime.commit(transactions.startUndoHistory(model.newProject('specimen.'+spec.id)),[
    create('seed.sketch',{id:'sketch.plate',kind:'sketch',dependsOn:[],writeTargets:[],
      payload:{sketch:sketch.validateSketch({version:1,units:'mm',points:[],lines:[],circles:[],constraints:[]})}}),
  ]);
  return live(transactions.startUndoHistory(seed.document));
}
function contour(s,spec,selection){
  const doc=sketchOf(s),stamp=sketch.serializeSketch(doc);
  const operation=selection?'edit':'create';
  const chosen=selection?{...selection,sourceSignature:stamp}:undefined;
  const command=selection?{kind:'edit-closed-contour-vertices',version:1,sourceSignature:stamp,
    contourId:'user.rectangle',changes:[{index:1,xMm:spec.editedWidth,yMm:0},
      {index:2,xMm:spec.editedWidth,yMm:spec.depth}]}:
    {kind:'create-closed-contour',version:1,sourceSignature:stamp,
      contourId:'user.rectangle',vertices:vertices(spec.width,spec.depth)};
  const acceptance=selection?editClosedContourVertices(doc,chosen,command):createClosedContour(doc,command);
  assert.equal(acceptance.kind,'accepted',JSON.stringify(acceptance));
  return commit(s,'sketch.contour/v1',{request:{
    format:CLOSED_CONTOUR_TRANSACTION_FORMAT,version:1,
    expectedArchive:s.session.save(),expectedSketchSignature:stamp,
    sketchFeatureId:'sketch.plate',eventId:'contour.'+operation,
    operation,command,acceptance,...(chosen?{selection:chosen}:{})
  }});
}
export function expected(spec,edited=false){
  const width=edited?spec.editedWidth:spec.width;
  return {width,depth:spec.depth,thickness:spec.thickness,bodyCount:1,
    holes:spec.holes.map(h=>({x:h.x-width/2,y:h.y-spec.depth/2,radius:h.radius})),
    volumeMm3:(width*spec.depth-spec.holes.reduce((sum,h)=>sum+Math.PI*h.radius*h.radius,0))*spec.thickness};
}

/** Independent analytic classification of the fixed V1 AnvilCAD sample rays.
 * This tests the specimen design, not native geometry or the importer. Never
 * loosen the physical probe or relabel a material ray to accommodate a bore. */
export function assertSpecimenProbeLayout(spec,edited=false){
  const p=expected(spec,edited);
  const material=(x,y)=>Math.abs(x)<p.width/2 && Math.abs(y)<p.depth/2 &&
    p.holes.every(h=>Math.hypot(x-h.x,y-h.y)>h.radius);
  const probes=[[-p.width/6,-p.depth/6],[p.width/6,-p.depth/6],
    [-p.width/6,p.depth/6],[p.width/6,p.depth/6]];
  if(!p.holes.some(h=>Math.abs(h.x)<1e-9&&Math.abs(h.y)<1e-9))probes.push([0,0]);
  for(const [x,y] of probes)assert.ok(material(x,y),spec.id+' fixed material ray enters void at '+x+','+y);
  for(const h of p.holes){
    assert.ok(!material(h.x,h.y),spec.id+' bore centre must be void');
    const delta=Math.min(h.radius*0.15,0.75);
    for(const [dx,dy] of [[1,0],[-1,0],[0,-1],[0,1]]){
      const point=r=>[h.x+dx*r,h.y+dy*r];
      assert.ok(!material(...point(h.radius-delta)),spec.id+' inner bore ray must be void');
      assert.ok(material(...point(h.radius+delta)),spec.id+' outer bore ray must be material');
    }
  }
  assert.ok(!material(p.width/2+10,0),spec.id+' exterior ray must be void');
}

function near(a,b){assert.ok(Number.isFinite(a)&&Math.abs(a-b)<=Math.max(1e-7,Math.abs(b)*1e-9),
  'dimension mismatch: '+a+' != '+b);}
const ordered=holes=>[...holes].sort((a,b)=>a.x-b.x||a.y-b.y||a.radius-b.radius);
export function assertPlate(actual,spec,edited=false){
  const want=expected(spec,edited);
  for(const k of ['width','depth','thickness'])near(actual[k],want[k]);
  assert.equal(actual.holes.length,want.holes.length);
  const a=ordered(actual.holes),b=ordered(want.holes);
  for(let i=0;i<a.length;i++)for(const k of ['x','y','radius'])near(a[i][k],b[i][k]);
  return want;
}
export function inspectSpecimen(s,spec,edited=false){
  const report=runtime.inspect(s.history);
  assert.equal(report.features.find(f=>f.featureId==='sketch.plate').status,'analytic_profile_only');
  assert.equal(report.features.find(f=>f.featureId==='cut').status,'pending_exact_provider');
  const plate=report.features.find(f=>f.featureId==='plate');
  assert.equal(plate.status,'preview_only');
  const features=model.featuresOf(s.history.document);
  assert.deepEqual([...new Set(features.flatMap(f=>f.writeTargets??[]))],['body.plate']);
  assert.equal(features.find(f=>f.id==='cut').payload.targetBodyId,'body.plate');
  const actual=rectanglePlateFromProfile(plate.profile,plate.thicknessMm);
  const want=assertPlate(actual,spec,edited);
  // Exercise the real public kernel request validator without contacting a provider.
  plateContract.parsePlateRequest({protocol:plateContract.PLATE_PROTOCOL,
    requestId:'specimen.inspect',featureId:'cut',revision:report.revision,units:'mm',
    plate:actual,exportStep:true});
  assert.equal(s.session.currentStep(),null);
  return want;
}
export function authorSpecimen(spec){
  const s=blank(spec);
  try{
    assert.equal(sketchOf(s).lines.length,0);
    assert.equal(sketchOf(s).circles.length,0);
    assert.equal(s.history.undoStack.length,0);
    const selection=contour(s,spec).contourReceipt.selection;
    // Each bore is a real solver-admitted transaction, not baked geometry.
    for(const [i,h] of spec.holes.entries())commit(s,'sketch.holes',{request:{
      sketchFeatureId:'sketch.plate',eventId:'bore.add.'+i,admission:'require_admissible',
      operations:[{kind:'add',id:'bore.'+i,...h}],
    }});
    commit(s,'model.events',{events:[
      create('extrude.create',{id:'plate',kind:'extrude',dependsOn:['sketch.plate'],
        writeTargets:['body.plate'],payload:{sourceSketchId:'sketch.plate',thicknessMm:spec.thickness}}),
      create('cut.create',{id:'cut',kind:'cut',dependsOn:['plate'],writeTargets:['body.plate'],
        payload:{sourceSketchId:'sketch.plate',targetBodyId:'body.plate'}}),
    ]});
    inspectSpecimen(s,spec);
    return {s,selection};
  }catch(error){s.session.cancel();throw error;}
}
export function editSpecimen(s,spec,selection){
  const result=contour(s,spec,selection);
  assert.deepEqual(result.invalidation.invalidatedFeatureIds,['sketch.plate','plate','cut']);
  inspectSpecimen(s,spec,true);
}
export function undoRedoSpecimen(s,spec){
  commit(s,'model.undo',{eventIds:['undo.specimen.width']});
  inspectSpecimen(s,spec);
  commit(s,'model.redo',{eventIds:['redo.specimen.width']});
  inspectSpecimen(s,spec,true);
}
export function reopenSpecimen(serialized,spec,edited=false){
  const s=live(runtime.reopen(serialized));
  try{
    assert.equal(s.session.save(),serialized);
    inspectSpecimen(s,spec,edited);
    return s;
  }catch(error){s.session.cancel();throw error;}
}
export function sourceReplay(spec){
  const {s,selection}=authorSpecimen(spec);
  try{
    const initial=s.session.save();
    editSpecimen(s,spec,selection);
    const edited=s.session.save();
    assert.notEqual(initial,edited);
    undoRedoSpecimen(s,spec);
    for(const [source,changed] of [[initial,false],[edited,true]]){
      const reopened=reopenSpecimen(source,spec,changed);
      reopened.session.cancel();
    }
    // Keep the pre-undo/redo edited archive for clean retrospective history.
    return {initial,edited,expectedInitial:expected(spec),expectedEdited:expected(spec,true)};
  }finally{s.session.cancel();}
}
export function refuseCrossing(spec=specimens[0]){
  const s=blank(spec);
  try{
    const doc=sketchOf(s),stamp=sketch.serializeSketch(doc),before=s.session.save();
    const command={kind:'create-closed-contour',version:1,sourceSignature:stamp,
      contourId:'crossing',vertices:[{x:0,y:0},{x:120,y:80},{x:0,y:80},{x:120,y:0}]};
    const acceptance=createClosedContour(doc,command);
    assert.equal(acceptance.kind,'refused');
    const result=send(s,'sketch.contour/v1',{request:{
      format:CLOSED_CONTOUR_TRANSACTION_FORMAT,version:1,expectedArchive:before,
      expectedSketchSignature:stamp,sketchFeatureId:'sketch.plate',eventId:'crossing.refused',
      operation:'create',command,acceptance,
    }});
    assert.equal(result.kind,'refused');
    assert.equal(s.session.save(),before);
    assert.equal(s.session.currentStep(),null);
  }finally{s.session.cancel();}
}
