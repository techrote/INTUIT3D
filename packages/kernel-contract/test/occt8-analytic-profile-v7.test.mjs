import test from 'node:test';
import assert from 'node:assert/strict';
import {parseOcct8AnalyticProfileRequest as parse,expectedOcct8AnalyticProfileMetrics as expected,assessOcct8AnalyticProfileResponse as assess} from '../src/occt8-analytic-profile-v7.mjs';
import {circleRequest,obroundRequest,polygonRequest,counterboreRequest} from './analytic-profile-fixtures.mjs';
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

for(const kind of ['circle','rectangle'])test(kind+' blind floor uses the fixed contact refusal band without converting to through',()=>{
 const q=circleRequest();q.cuts=[q.cuts.find(c=>c.kind===kind)];
 for(const floor of [0.9e-6,1e-7,1e-8]){
  q.cuts[0].cutDepthMm=q.profile.thickness-floor;
  assert.throws(()=>parse(q),/blind cut leaves less/);
 }
 for(const floor of [0,1.1e-6,2e-6]){
  q.cuts[0].cutDepthMm=q.profile.thickness-floor;
  assert.equal(parse(q).cuts[0].cutDepthMm,q.cuts[0].cutDepthMm,'never adjust semantic depth');
 }
});

test('concentric blind counterbore removes annular material and retains the shaft wall',()=>{
 const q=counterboreRequest(),m=expected(q);assert.deepEqual(parse(q),q);
 const stock=Math.PI*(30**2-8**2)*16,removed=Math.PI*(18**2-8**2)*6+Math.PI*2.5**2*16;
 assert.ok(Math.abs(m.volumeMm3-(stock-removed))<1e-8);
 const area=2*Math.PI*(30**2-8**2)+2*Math.PI*(30+8)*16+2*Math.PI*(18-8)*6+2*Math.PI*2.5*16-2*Math.PI*2.5**2;
 assert.ok(Math.abs(m.surfaceAreaMm2-area)<1e-8);assert.equal(m.faceCount,7);assert.equal(m.cylindricalWalls.length,4);
});
for(const [name,change] of [
 ['offset centre',q=>q.cuts[0].x=0.000001],['microscopic offset',q=>q.cuts[0].x=1e-12],['through extent',q=>q.cuts[0].cutDepthMm=16],
 ['zero remaining floor',q=>q.cuts[0].cutDepthMm=16-0.5e-6],['equal bore radius',q=>q.cuts[0].radius=8],['undersize cutter',q=>q.cuts[0].radius=7],
 ['contact bore radius',q=>q.cuts[0].radius=8+0.5e-6],['partial overlap',q=>q.cuts[0].x=12],['outside stock',q=>q.cuts[0].radius=30],
 ['overlapping second counterbore',q=>q.cuts.push({...q.cuts[0],featureId:'overlap'})],
 ['encloses another void',q=>q.profile.holes.push({id:'other_void',x:13,y:0,radiusMm:2})]
])test('counterbore refuses '+name,()=>{const q=counterboreRequest();change(q);assert.throws(()=>parse(q));});
