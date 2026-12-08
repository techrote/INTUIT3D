import test from 'node:test';
import assert from 'node:assert/strict';
import {specimens,sourceReplay,refuseCrossing,assertSpecimenProbeLayout} from '../cad-specimens.mjs';

test('catalogue has eight distinct authored engineering parts',()=>{
  assert.equal(specimens.length,8);
  assert.equal(new Set(specimens.map(s=>s.id)).size,8);
});
for(const spec of specimens)test('from-empty, retrospective width, undo/redo, reopen: '+spec.id,()=>{
  const run=sourceReplay(spec);
  assert.notEqual(run.initial,run.edited);
  assert.ok(run.expectedEdited.volumeMm3>run.expectedInitial.volumeMm3);
});
test('self-crossing contour refuses atomically without native publication',()=>refuseCrossing());

for(const spec of specimens)test('independent fixed material/void ray layout: '+spec.id,()=>{
  assertSpecimenProbeLayout(spec,false);
  assertSpecimenProbeLayout(spec,true);
});
