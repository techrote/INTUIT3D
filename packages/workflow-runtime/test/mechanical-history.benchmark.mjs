/** Reproducible semantic/solver workload; no native or viewport speed claims.
 * node --expose-gc packages/workflow-runtime/test/mechanical-history.benchmark.mjs output.json
 */
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {cpus} from 'node:os';
import {performance} from 'node:perf_hooks';
import * as model from '@intuit3d/model';
import * as transactions from '@intuit3d/model/transactions';
import * as bindings from '@intuit3d/model/dimension-bindings';
import * as dimensions from '@intuit3d/model/dimension-batch-edit';
import * as archive from '@intuit3d/model/archive';
import * as sketch from '@intuit3d/sketch';
import * as discovery from '@intuit3d/sketch/profile-discovery/v1';
import * as contract from '@intuit3d/kernel-contract/occt8-analytic-profile-v7';
import {createWorkflowRuntime} from '../index.mjs';
import {requestFromRuntimeAnalyticBody} from '../analytic-body.mjs';

// Optional baseline is an explicitly chosen local source snapshot, never a
// geometry fallback or a production runtime option. Record its exact bytes.
const authoringUrl=process.env.INTUIT3D_BENCHMARK_AUTHORING_MODULE?
  pathToFileURL(resolve(process.env.INTUIT3D_BENCHMARK_AUTHORING_MODULE)):new URL('../mechanical-authoring.mjs',import.meta.url);
const {createMechanicalBody,editMechanicalBody,inspectMechanicalBodies}=await import(authoringUrl.href);
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');

const runtime=createWorkflowRuntime({model,transactions,bindings,dimensions,archive,sketch,discovery});
const services={runtime},common=(h,eventPrefix)=>({projectId:h.document.projectId,expectedRevision:h.document.revision,eventPrefix});
const stats=values=>{
  const sorted=[...values].sort((a,b)=>a-b);
  return {samples:values.length,minMs:sorted[0],medianMs:sorted[Math.floor(sorted.length/2)],
    p95Ms:sorted[Math.min(sorted.length-1,Math.ceil(sorted.length*.95)-1)],maxMs:sorted.at(-1)};
};
const measure=(count,action)=>{
  const values=[];for(let i=0;i<count;i++){const t=performance.now();action(i);values.push(performance.now()-t);}
  return stats(values);
};
function shape(i){
  const origin={centerXmm:i*100,centerYmm:0};
  return [{...origin,kind:'circle',outerRadiusMm:30},
    {...origin,kind:'annulus',outerRadiusMm:30,innerRadiusMm:12},
    {...origin,kind:'rectangle',widthMm:70,heightMm:40},
    {...origin,kind:'obround',widthMm:70,heightMm:30}][i%4];
}
function create(count){
  let h=transactions.startUndoHistory(model.newProject('performance.bodies.'+count));
  for(let i=0;i<count;i++)h=createMechanicalBody(h,{...common(h,'create.'+i),bodyId:'body.'+i,
    sketchFeatureId:'source.'+i,extrudeFeatureId:'extrude.'+i,name:'Mechanical '+i,shape:shape(i),depthMm:12},services).history;
  return h;
}
function changed(h,index,iteration){
  const row=inspectMechanicalBodies(h,services)[index];
  return editMechanicalBody(h,{...common(h,'edit.'+iteration),bodyId:row.bodyId,
    expectedSketchSignature:row.sketchSignature,shape:row.shape,depthMm:iteration%2?12:14},services);
}
const evidence={format:'intuit3d.semantic-history-performance',version:1,createdAt:new Date().toISOString(),
  source:{authoringSha256:sha(await readFile(authoringUrl)),runtimeSha256:sha(await readFile(new URL('../index.mjs',import.meta.url))),
    benchmarkSha256:sha(await readFile(new URL(import.meta.url))),baselineOverride:!!process.env.INTUIT3D_BENCHMARK_AUTHORING_MODULE},
  environment:{node:process.version,platform:process.platform,arch:process.arch,cpu:cpus()[0]?.model,
    availableLogicalCpus:cpus().length,explicitGc:typeof globalThis.gc==='function',
    conditions:'One benchmark Node process; shared mission executor may run other agents. Timings are observations, not isolated hardware guarantees.'},
  scope:'Executed semantic history, exact analytic sketch solving, dependency inspection and native request derivation; excludes native B-rep and viewport.',
  baseline:{},fixtures:[]};
let old=transactions.startUndoHistory(model.newProject('performance.existing.plate'));
old=runtime.commit(old,[{eventId:'plate.source',type:'feature.create',feature:{id:'sketch.plate',kind:'sketch',dependsOn:[],
  writeTargets:[],payload:{sketch:sketch.plateSketchFixture()}}},
  {eventId:'plate.extrude',type:'feature.create',feature:{id:'plate',kind:'extrude',dependsOn:['sketch.plate'],
    writeTargets:['body.plate'],payload:{sourceSketchId:'sketch.plate',thicknessMm:8}}}]);
runtime.inspect(old);
evidence.baseline={name:'existing two-hole constrained plate',journalEvents:old.document.journal.length,
  sketchSolve:measure(20,()=>{assert.equal(sketch.solveSketch(sketch.plateSketchFixture()).status,'solved');}),
  inspect:measure(15,()=>runtime.inspect(old)),saveAndReopen:measure(15,()=>runtime.reopen(runtime.save(old)))};
for(const count of [1,8,24]){
  globalThis.gc?.();const before=process.memoryUsage(),begun=performance.now();let h=create(count);
  const buildMs=performance.now()-begun;
  runtime.inspect(h); // one stated warm-up, no discarded failing operations
  const inspect=measure(12,()=>runtime.inspect(h)),inventory=measure(6,()=>inspectMechanicalBodies(h,services)),
    nativeMap=measure(6,()=>requestFromRuntimeAnalyticBody(h,'body.0',{runtime,contract,requestId:'bench.map',exportStep:false}));
  const invalidation=[],edit=measure(8,i=>{
    const result=changed(h,0,i);h=result.history;invalidation.push(result.invalidation.invalidatedFeatureIds);
    assert.ok(!result.invalidation.invalidatedFeatureIds.some(id=>/^extrude\./.test(id)&&id!=='extrude.0'));
  });
  const firstJournal=h.document.journal.length;
  const repeatedEdit=measure(40,i=>{h=changed(h,0,i+8).history;});
  const archiveBytes=Buffer.byteLength(runtime.save(h));
  const canonical=runtime.save(h),reopen=measure(16,()=>{h=runtime.reopen(canonical);assert.equal(runtime.save(h),canonical);});
  const profiles=inspectMechanicalBodies(h,services);assert.equal(profiles.length,count);
  assert.ok(profiles.every(p=>p.status==='preview_only'));
  globalThis.gc?.();const after=process.memoryUsage();
  const result={bodyCount:count,buildMs,journalEvents:h.document.journal.length,undoFrames:h.undoStack.length,archiveBytes,
    inspect,inventory,nativeMap,edit,repeatedEdit,reopen,repeatedEditJournalGrowth:h.document.journal.length-firstJournal,
    invalidation,retainedHeapBytesAfterGc:after.heapUsed-before.heapUsed,rssBytes:after.rss};
  evidence.fixtures.push(result);
  if(process.argv[2])await writeFile(process.argv[2],JSON.stringify(evidence,null,2)+'\n');
  process.stderr.write(JSON.stringify({completedBodyCount:count,inspectMedianMs:inspect.medianMs,
    editMedianMs:edit.medianMs,repeatedEditMedianMs:repeatedEdit.medianMs,reopenMedianMs:reopen.medianMs})+'\n');
}
if(process.argv[2])await writeFile(process.argv[2],JSON.stringify(evidence,null,2)+'\n');
else process.stdout.write(JSON.stringify(evidence,null,2)+'\n');
