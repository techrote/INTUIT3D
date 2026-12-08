import test from 'node:test';
import assert from 'node:assert/strict';
import {parseOcct8AnalyticProfileRequest as parse,expectedOcct8AnalyticProfileMetrics as expected,assessOcct8AnalyticProfileResponse as assess} from '../src/occt8-analytic-profile-v7.mjs';
import {circleRequest,obroundRequest,polygonRequest} from './analytic-profile-fixtures.mjs';
const copy=structuredClone;
function physical(e){return {valid:true,...copy(e),cylindricalWalls:e.cylindricalWalls.map(c=>({...c,axisZ:1}))};}
function receipt(q){return {protocol:q.protocol,requestId:q.requestId,featureId:q.featureId,revision:q.revision,backend:'OCCT-cxx-8.0.1',occtVersion:'8.0.1',status:'validated_exact',units:'mm',source:physical(expected(q)),stepReadback:null,stepWritten:false};}
for(const fixture of [circleRequest,obroundRequest,polygonRequest])test('admit exact '+fixture.name,()=>{const q=fixture();assert.deepEqual(parse(q),q);const m=expected(q);assert.ok(m.volumeMm3>0);assert.ok(m.surfaceAreaMm2>0);assert.equal(assess(q,receipt(q),{currentRevision:q.revision}).kind,'experimental_report');});
test('annular material has independently calculated volume, area, bounds and walls',()=>{
 const q=circleRequest();q.cuts=[];const m=expected(q);assert.ok(Math.abs(m.volumeMm3-Math.PI*(900-64)*12)<1e-9);assert.ok(Math.abs(m.surfaceAreaMm2-(2*Math.PI*(900-64)+2*Math.PI*38*12))<1e-9);assert.deepEqual(m.boundsMm,{xmin:-20,xmax:40,ymin:-35,ymax:25,zmin:0,zmax:12});assert.equal(m.faceCount,4);assert.equal(m.cylindricalWalls.length,2);
});
test('obround preserves analytic arcs and internal holes',()=>{const q=obroundRequest();const m=expected(q);assert.ok(Math.abs(m.volumeMm3-((1200+225*Math.PI-32*Math.PI)*8-180*3))<1e-8);assert.equal(q.profile.boundary.filter(e=>e.kind==='arc').length,2);assert.equal(m.cylindricalWalls.length,4);});
const invalid=[
 ['wrong units',q=>q.units='inch'],['bad revision',q=>q.revision=-1],['missing explicit body',q=>delete q.featureId],['body/profile collision',q=>q.featureId=q.profile.profileId],
 ['unknown operation',q=>q.operation='union'],['overdepth',q=>q.cuts[0].cutDepthMm=13],['zero depth',q=>q.cuts[0].cutDepthMm=0],['NaN radius',q=>q.profile.boundary[0].radiusMm=NaN],['duplicate cut identity',q=>q.cuts[1].featureId=q.cuts[0].featureId],['cut targets body identity',q=>q.cuts[0].featureId=q.featureId],
 ['outside hole',q=>q.profile.holes[0].x=50],['tangent hole',q=>q.profile.holes[0].x=32],['negative hole radius',q=>q.profile.holes[0].radiusMm=-1],['cut in shaft void',q=>q.cuts[0].x=10],['overlapping cuts',q=>q.cuts[1].x=q.cuts[0].x],['outside rectangle',q=>q.cuts[2].y=25],['contact refusal band',q=>q.profile.holes[0].x=32-0.5e-6],['extra hole field',q=>q.profile.holes[0].guessed=true]
];
for(const [name,mutate] of invalid)test('refuse '+name,()=>{const q=circleRequest();mutate(q);assert.throws(()=>parse(q));});
for(const [name,mutate] of [
 ['disconnected',q=>q.profile.boundary[1].start.x+=.01],['arc wrong radius',q=>q.profile.boundary[1].radiusMm=17],['arc endpoint',q=>q.profile.boundary[1].end.y=14],['full circle arc',q=>q.profile.boundary[1].sweepRad=2*Math.PI],['duplicate curve',q=>q.profile.boundary[1].id=q.profile.boundary[0].id],['arc perimeter contact',q=>q.profile.holes[0].x=-31]
])test('refuse analytic '+name,()=>{const q=obroundRequest();mutate(q);assert.throws(()=>parse(q));});
test('refuse self-crossing polygon regardless of area',()=>{const q=polygonRequest();[q.profile.boundary[1].end,q.profile.boundary[3].end]=[q.profile.boundary[3].end,q.profile.boundary[1].end];for(let i=0;i<q.profile.boundary.length;i++)q.profile.boundary[(i+1)%q.profile.boundary.length].start=copy(q.profile.boundary[i].end);assert.throws(()=>parse(q));});
for(const [name,mutate] of [
 ['string axis',r=>r.source.cylindricalWalls[0].axisZ='1'],['boolean axis',r=>r.source.cylindricalWalls[0].axisZ=true],
 ['volume',r=>r.source.volumeMm3+=1],['area',r=>r.source.surfaceAreaMm2+=1],['body count',r=>r.source.solidCount=2],['shell count',r=>r.source.shellCount=2],['face count',r=>r.source.faceCount++],['bounds',r=>r.source.boundsMm.xmin-=1],['cylinder location',r=>r.source.cylindricalWalls[0].x+=1],['cylinder count',r=>r.source.cylindricalWalls.pop()],['backend',r=>r.backend='OCP'],['revision identity',r=>r.revision++],['wrong target',r=>r.featureId='other_body']
])test('reject forged receipt '+name,()=>{const q=circleRequest(),r=receipt(q);mutate(r);assert.throws(()=>assess(q,r,{currentRevision:q.revision}));});
test('stale revision and original STEP identity are fenced',()=>{const q=circleRequest(),r=receipt(q);assert.equal(assess(q,r,{currentRevision:q.revision+1}).code,'stale_revision');q.exportStep=true;r.stepWritten=true;r.stepReadback=copy(r.source);r.stepPath='/tmp/evidence.step';r.stepSha256='a'.repeat(64);r.stepVerification='occt-8.0.1-same-engine';assert.equal(assess(q,r,{currentRevision:q.revision}).step,'same_engine_readback_reported');r.stepReadback.volumeMm3++;assert.throws(()=>assess(q,r,{currentRevision:q.revision}));});
