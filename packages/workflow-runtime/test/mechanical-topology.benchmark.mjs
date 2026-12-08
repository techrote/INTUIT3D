/** Measure actual source-continuity inspections, never native/viewport speed.
 * node --expose-gc .../mechanical-topology.benchmark.mjs output.json
 * Optional explicitly identified local baseline module only for paired runs. */
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {cpus} from 'node:os';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import * as model from '@intuit3d/model';
import * as transactions from '@intuit3d/model/transactions';
import * as bindings from '@intuit3d/model/dimension-bindings';
import * as dimensions from '@intuit3d/model/dimension-batch-edit';
import * as archive from '@intuit3d/model/archive';
import * as sketch from '@intuit3d/sketch';
import * as discovery from '@intuit3d/sketch/profile-discovery/v1';
import {createWorkflowRuntime} from '../index.mjs';
import {createMechanicalBody,editMechanicalBody,inspectMechanicalBodies} from '../mechanical-authoring.mjs';

const topologyUrl=process.env.INTUIT3D_BENCHMARK_TOPOLOGY_MODULE?
  pathToFileURL(resolve(process.env.INTUIT3D_BENCHMARK_TOPOLOGY_MODULE)):new URL('../mechanical-topology.mjs',import.meta.url);
const {inspectMechanicalTopologyRoles,inspectMechanicalTopologyReferences,createMechanicalTopologyReference}=await import(topologyUrl.href);
const sha=x=>createHash('sha256').update(x).digest('hex');
const delegate=createWorkflowRuntime({model,transactions,bindings,dimensions,archive,sketch,discovery});
let inspectionCalls=0;
const runtime={...delegate,inspect:(...args)=>{inspectionCalls++;return delegate.inspect(...args);}},services={runtime};
const common=(h,eventPrefix)=>({projectId:h.document.projectId,expectedRevision:h.document.revision,eventPrefix});
const stats=values=>{const a=[...values].sort((x,y)=>x-y);return {samples:a.length,minMs:a[0],medianMs:a[Math.floor(a.length/2)],maxMs:a.at(-1)};};
function namedHistory(count){
  let h=transactions.startUndoHistory(model.newProject('topology.benchmark.'+count));
  for(let i=0;i<count;i++)h=createMechanicalBody(h,{...common(h,'create.'+i),bodyId:'body.'+i,
    sketchFeatureId:'source.'+i,extrudeFeatureId:'extrude.'+i,name:'Independent body '+i,
    shape:{kind:'annulus',centerXmm:i*100,centerYmm:0,outerRadiusMm:30,innerRadiusMm:12},depthMm:16},services).history;
  const keys=inspectMechanicalTopologyRoles(h,'body.0',services).roles.map(r=>r.key);
  assert.equal(keys.length,8);
  for(const [i,key] of keys.entries())h=createMechanicalTopologyReference(h,{projectId:h.document.projectId,
    expectedRevision:h.document.revision,expectedArchive:runtime.save(h),bodyId:'body.0',eventId:'name.'+i,
    referenceFeatureId:'reference.'+i,name:'Source role '+i,selectedRoleKey:key,admission:'permit_source_role'},services).history;
  return h;
}
function depth(h,index,iteration){
  const row=inspectMechanicalBodies(h,services).find(r=>r.bodyId==='body.'+index);
  return editMechanicalBody(h,{...common(h,'edit.'+iteration),bodyId:row.bodyId,
    expectedSketchSignature:row.sketchSignature,shape:row.shape,depthMm:iteration%2?16:18},services).history;
}
const evidence={format:'intuit3d.topology-continuity-performance',version:1,createdAt:new Date().toISOString(),
  source:{topologySha256:sha(await readFile(topologyUrl)),benchmarkSha256:sha(await readFile(new URL(import.meta.url))),
    runtimeSha256:sha(await readFile(new URL('../index.mjs',import.meta.url))),baselineOverride:!!process.env.INTUIT3D_BENCHMARK_TOPOLOGY_MODULE},
  environment:{node:process.version,platform:process.platform,arch:process.arch,cpu:cpus()[0]?.model,
    availableLogicalCpus:cpus().length,explicitGc:typeof globalThis.gc==='function',
    conditions:'One benchmark process on shared mission executor; observations are not isolated hardware guarantees.'},
  scope:'Semantic source continuity over real authored histories, without native geometry or viewport timing.',fixtures:[]};
for(const count of [1,8]){
  let h=namedHistory(count);
  for(let i=0;i<16;i++)h=depth(h,0,i);
  if(count>1)for(let i=16;i<48;i++)h=depth(h,7,i);
  h=runtime.reopen(runtime.save(h));
  inspectMechanicalTopologyReferences(h,'body.0',services); // one warm-up
  globalThis.gc?.();const before=process.memoryUsage(),values=[],calls=[];let semanticDigest;
  for(let i=0;i<5;i++){
    inspectionCalls=0;const start=performance.now(),view=inspectMechanicalTopologyReferences(h,'body.0',services);
    values.push(performance.now()-start);calls.push(inspectionCalls);
    assert.equal(view.references.length,8);assert.ok(view.references.every(r=>r.status==='pending_native'));
    const signature=sha(JSON.stringify(view.references.map(r=>({reference:r.reference,status:r.status,
      currentGeometry:r.currentRole.sourceGeometry,candidates:r.candidates.map(c=>c.key)}))));
    if(semanticDigest)assert.equal(signature,semanticDigest);semanticDigest=signature;
  }
  globalThis.gc?.();const after=process.memoryUsage();
  const row={bodyCount:count,referenceCount:8,relevantDepthEdits:16,independentDepthEdits:count===1?0:32,
    journalEvents:h.document.journal.length,archiveBytes:Buffer.byteLength(runtime.save(h)),
    inspection:stats(values),runtimeInspectionCalls:calls,semanticDigest,
    retainedHeapBytesAfterGc:after.heapUsed-before.heapUsed,rssBytes:after.rss};
  evidence.fixtures.push(row);
  if(process.argv[2])await writeFile(process.argv[2],JSON.stringify(evidence,null,2)+'\n');
  process.stderr.write(JSON.stringify(row)+'\n');
}
if(!process.argv[2])process.stdout.write(JSON.stringify(evidence,null,2)+'\n');
