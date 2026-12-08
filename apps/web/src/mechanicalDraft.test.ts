import test from 'node:test';
import assert from 'node:assert/strict';
import {draftFromShape,initialMechanicalDraft,mechanicalNumber,mechanicalShapeBounds,shapeFromDraft} from './mechanicalDraft.ts';
test('mechanical entry preserves signed centres and exact requested dimensions',()=>{
  const shape=shapeFromDraft({...initialMechanicalDraft(),centerXmm:'-12.125',centerYmm:'8.5',outerDiameterMm:'60.125',innerDiameterMm:'20.25'});
  assert.deepEqual(shape,{kind:'annulus',centerXmm:-12.125,centerYmm:8.5,outerRadiusMm:30.0625,innerRadiusMm:10.125});
  assert.deepEqual(shapeFromDraft(draftFromShape(shape)),shape);
  assert.deepEqual(mechanicalShapeBounds(shape),{minX:-42.1875,maxX:17.9375,minY:-21.5625,maxY:38.5625});
});
test('invalid entry is rejected instead of clamped or silently rounded',()=>{
  for(const value of ['', ' ', 'Infinity','NaN','10001','0','-1'])assert.throws(()=>mechanicalNumber(value,'Depth',true));
  assert.throws(()=>shapeFromDraft({...initialMechanicalDraft(),innerDiameterMm:'60'}),/smaller/);
  assert.throws(()=>shapeFromDraft({...initialMechanicalDraft(),outerDiameterMm:'0'}),/positive/);
});
test('rectangular and obround profiles keep independent axes through drafts',()=>{
  for(const kind of ['rectangle','obround'] as const){
    const shape={kind,centerXmm:8,centerYmm:-4,widthMm:12.5,heightMm:72.125};
    assert.deepEqual(shapeFromDraft(draftFromShape(shape)),shape);
    assert.deepEqual(mechanicalShapeBounds(shape),{minX:1.75,maxX:14.25,minY:-40.0625,maxY:32.0625});
  }
});
