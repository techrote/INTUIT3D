import test from 'node:test';
import assert from 'node:assert/strict';
import {createMechanicalProfile,admitSelectedAnalyticProfile,inspectMechanicalProfile} from '../analytic-profile.mjs';

test('annular analytic area and concentric void are taken from solved source constraints',()=>{
  const result=createMechanicalProfile('collar',{kind:'annulus',centerXmm:11,centerYmm:-7,outerRadiusMm:18,innerRadiusMm:8});
  assert.equal(result.solution.degreesOfFreedom,0);
  assert.ok(Math.abs(result.profile.areaMm2-Math.PI*(18**2-8**2))<1e-10);
  assert.deepEqual(result.profile.analyticBoundary[0].center,{x:11,y:-7});
  assert.equal(result.profile.holes[0].radius,8);
  const edited=structuredClone(result.sketch);
  edited.constraints.find(c=>c.id==='collar:outer-radius').value=20;
  assert.ok(Math.abs(admitSelectedAnalyticProfile(edited,result.selection).profile.areaMm2-Math.PI*(400-64))<1e-8);
});
test('circular touching/overlapping voids, missing references and forged selections are refused',()=>{
  const r=createMechanicalProfile('ring',{kind:'annulus',centerXmm:0,centerYmm:0,outerRadiusMm:10,innerRadiusMm:5});
  const invalid=structuredClone(r.sketch);invalid.constraints.find(c=>c.id==='ring:inner-radius').value=10;
  assert.throws(()=>admitSelectedAnalyticProfile(invalid,r.selection),/touches/);
  assert.throws(()=>admitSelectedAnalyticProfile(r.sketch,{...r.selection,outerCircleId:'missing'}),/missing/);
  assert.throws(()=>admitSelectedAnalyticProfile(r.sketch,{...r.selection,holeCircleIds:['ring:outer']}),/outer circle/);
  assert.throws(()=>admitSelectedAnalyticProfile(r.sketch,{...r.selection,guessed:true}),/fields/);
});
test('obround preserves two genuine analytic semicircles and two lines',()=>{
  const r=createMechanicalProfile('slot',{kind:'obround',centerXmm:15,centerYmm:5,widthMm:60,heightMm:20});
  assert.equal(r.profile.analyticBoundary.length,4);
  assert.equal(r.profile.analyticBoundary.filter(c=>c.kind==='arc').length,2);
  assert.ok(Math.abs(r.profile.areaMm2-(40*20+Math.PI*100))<1e-8);
  assert.deepEqual(inspectMechanicalProfile(r.sketch,r.selection,r.authoring).shape,r.shape);
});
test('mechanical direct edit inventory refuses independent geometry rather than dropping it',()=>{
  const r=createMechanicalProfile('disk',{kind:'circle',centerXmm:0,centerYmm:0,outerRadiusMm:10}),changed=structuredClone(r.sketch);
  changed.points.push({id:'independent.point',x:2,y:2});
  changed.constraints.push({id:'independent.fixed',kind:'fixed',point:'independent.point',x:2,y:2});
  assert.throws(()=>inspectMechanicalProfile(changed,r.selection,r.authoring),/independent source edits/);
  assert.equal(admitSelectedAnalyticProfile(changed,r.selection).profile.areaMm2,Math.PI*100);
});
