#!/usr/bin/env node
/** Independent solid verification of the exact bytes from the topology history campaign. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync,realpathSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {resolve,join,isAbsolute} from 'node:path';
import {runtime} from './mechanical-specimens.mjs';
import {materialWitness} from './mechanical-oracle.mjs';
import {inspectMechanicalBodies} from '@intuit3d/workflow-runtime/mechanical-authoring/v1';
import {requestFromRuntimeAnalyticBody} from '@intuit3d/workflow-runtime/analytic-body/v1';
import * as contract from '@intuit3d/kernel-contract/occt8-analytic-profile-v7';
const [inputRaw,outputRaw]=process.argv.slice(2);
assert.equal(process.argv.length,4,'Usage: node tooling/verify-topology-native-evidence.mjs INPUT NEW_OUTPUT');
const input=resolve(inputRaw),output=resolve(outputRaw),hash=b=>createHash('sha256').update(b).digest('hex');
const manifest=JSON.parse(readFileSync(join(input,'qualification.json'),'utf8'));
assert.equal(manifest.directNativeExecutions,9);assert.equal(manifest.completeFaceIdentity,false);
assert.equal(manifest.edgeIdentity,false);assert.equal(manifest.records.length,9);
const probe=process.env.INTUIT3D_ANVIL_STEP_PROBE,probeSha=process.env.INTUIT3D_ANVIL_PROBE_SHA256;
assert.ok(probe&&isAbsolute(probe)&&realpathSync(probe)===probe);assert.match(probeSha??'',/^[a-f0-9]{64}$/);
assert.equal(hash(readFileSync(probe)),probeSha);
mkdirSync(output,{recursive:false});const records=[],negativeControls=[];
function invoke(step,witness,log,code){
  const result=spawnSync(probe,['--witness-3d',step,witness],{encoding:'utf8',timeout:60000,maxBuffer:4*1024*1024});
  writeFileSync(join(output,log),(result.stdout??'')+(result.stderr??''),{flag:'wx'});
  assert.equal(result.error,undefined);assert.equal(result.signal,null);assert.equal(result.status,code,log);
  if(code===0)assert.match(result.stdout,/WITNESS_ACCEPT solids=1 imported_exact=true warnings=0/);
}
for(const entry of manifest.records){
  assert.match(entry.label,/^[a-z][a-z-]+$/);
  const archive=readFileSync(join(input,entry.label+'.model.json')),
    step=join(input,entry.label+'.step'),evaluation=JSON.parse(readFileSync(join(input,entry.label+'.evaluation.json'),'utf8'));
  assert.equal(hash(archive),entry.archiveSha256);assert.equal(hash(readFileSync(step)),entry.stepSha256);
  assert.equal(evaluation.artifact.sha256,entry.stepSha256);
  const history=runtime.reopen(archive.toString());assert.equal(runtime.save(history),archive.toString());
  assert.equal(history.document.projectId,evaluation.projectId);assert.equal(history.document.revision,entry.revision);
  const bodies=inspectMechanicalBodies(history,{runtime});assert.equal(bodies.length,1);
  const body=bodies[0];assert.equal(body.bodyId,evaluation.targetBodyId);assert.ok(body.shape);
  const request=requestFromRuntimeAnalyticBody(history,body.bodyId,{runtime,contract,requestId:evaluation.requestId,exportStep:true});
  assert.deepEqual(request.profile,evaluation.intendedProfile);assert.deepEqual(request.cuts,evaluation.intendedCuts);
  const definition={id:entry.label,shape:body.shape,depthMm:body.depthMm,
    cuts:body.cuts.map(c=>({shape:c.shape,extent:c.extent}))};
  const witness=materialWitness(definition),witnessFile=join(output,entry.label+'.witness.txt');
  writeFileSync(witnessFile,witness.text,{flag:'wx'});
  invoke(step,witnessFile,entry.label+'.anvil.log',0);
  assert.equal(hash(readFileSync(step)),entry.stepSha256);
  records.push({label:entry.label,archiveSha256:entry.archiveSha256,stepSha256:entry.stepSha256,
    expected:witness.expected,materialRays:witness.rays.length,independentSolidImport:'PASS',
    completeFaceIdentity:false,edgeIdentity:false});
}
for(const [wrong,desired] of [['annulus','radius-trap'],['blind-pocket','through-pocket']]){
  invoke(join(input,wrong+'.step'),join(output,desired+'.witness.txt'),wrong+'-as-'+desired+'.negative.log',3);
  negativeControls.push({wrong,desired,status:'PASS',reason:'different original native solid refused'});
}
const report={format:'intuit3d.topology-campaign-independent-solid-import/v1',status:'PASS',
  nativeSourceCommit:manifest.nativeSourceCommit,workerSha256:manifest.workerSha256,
  originalManifestSha256:hash(readFileSync(join(input,'qualification.json'))),probeSha256:probeSha,
  anvilSourcePin:'50c053840933c92d598976e837e63ccd7626c312',records,negativeControls,
  materialRays:records.reduce((sum,r)=>sum+r.materialRays,0),
  scope:'Original STEP solid geometry independently verified; semantic role history and native face/edge identity are separate evidence.',
  completeFaceIdentity:false,edgeIdentity:false,generalInteroperabilityClaim:false};
writeFileSync(join(output,'INDEPENDENT-RESULT.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});
console.log('TOPOLOGY_ORIGINAL_STEP_INDEPENDENT_PASS captures='+records.length+' rays='+report.materialRays+' negative_controls='+negativeControls.length);
