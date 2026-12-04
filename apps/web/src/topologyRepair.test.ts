import test from 'node:test';
import assert from 'node:assert/strict';
import * as model from '@intuit3d/model';
import {newModelPlateSession,runtime,serializeModelSession} from './runtimeSession.ts';
import {currentTopologyInventory,explicitCutTargetRepair,repairExplicitCutTarget} from './topologyRepair.ts';

test('explicit body repair is one journal frame, fenced and pending native',()=>{
  const original=newModelPlateSession();
  assert.equal(explicitCutTargetRepair(original,'cut'),null);
  const feature=model.featuresOf(original.document).find(f=>f.id==='cut')!;
  const wrong=runtime.commit(original,[{
    type:'feature.edit',eventId:'test.wrong.cut.target',featureId:'cut',
    patch:{payload:{...feature.payload,targetBodyId:'body.unrelated'}},
  }],original.document.revision);
  const saved=serializeModelSession(wrong);
  const reopened=runtime.reopen(saved);
  const candidate=explicitCutTargetRepair(reopened,'cut')!;
  assert.ok(candidate);
  assert.equal(candidate.bodyId,'body.plate');
  assert.equal(candidate.writerId,'plate');
  assert.equal(runtime.inspect(reopened).features.find(f=>f.featureId==='cut')?.status,'invalid_feature');
  assert.throws(()=>repairExplicitCutTarget(reopened,{...candidate,bodyId:'body.unrelated'}));
  const alternate=runtime.commit(original,[{
    type:'feature.edit',eventId:'test.alternate.cut.target',featureId:'cut',
    patch:{payload:{...feature.payload,targetBodyId:'body.alternate'}},
  }],original.document.revision);
  assert.equal(alternate.document.revision,reopened.document.revision);
  assert.throws(()=>repairExplicitCutTarget(alternate,candidate),/Stale repair source/);
  const next=repairExplicitCutTarget(reopened,candidate);
  assert.equal(next.undoStack.length,reopened.undoStack.length+1);
  assert.equal(serializeModelSession(reopened),saved);
  assert.equal(runtime.inspect(next).features.find(f=>f.featureId==='cut')?.status,'pending_exact_provider');
  assert.equal(runtime.inspect(next).exactGeometryAvailable,false);
  assert.equal(currentTopologyInventory(next).exactGeometryAuthority,false);
  const undone=runtime.undo(next,['test.undo.cut.repair']);
  assert.ok(explicitCutTargetRepair(undone,'cut'));
  const redone=runtime.redo(undone,['test.redo.cut.repair']);
  assert.equal(explicitCutTargetRepair(redone,'cut'),null);
  assert.equal(runtime.inspect(runtime.reopen(serializeModelSession(redone))).features
    .find(f=>f.featureId==='cut')?.status,'pending_exact_provider');
});
