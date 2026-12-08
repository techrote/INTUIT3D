#!/usr/bin/env node
/** Independently import original ordinary-workbench bytes; never regenerate STEP. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync,spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync,realpathSync,statSync,existsSync} from 'node:fs';
import {resolve,join,basename,isAbsolute} from 'node:path';
import {runtime} from './mechanical-specimens.mjs';
import {materialWitness} from './mechanical-oracle.mjs';
import {inspectMechanicalBodies} from '@intuit3d/workflow-runtime/mechanical-authoring/v1';

const [browserRaw,outputRaw,negativeRaw]=process.argv.slice(2);
assert.equal(process.argv.length,5,'Usage: node tooling/verify-mechanical-browser-step.mjs BROWSER_DIRECTORY NEW_OUTPUT WRONG_ORIGINAL_STEP');
const browser=resolve(browserRaw),output=resolve(outputRaw),negative=resolve(negativeRaw);
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const readJson=file=>JSON.parse(readFileSync(file,'utf8'));
const report=readJson(join(browser,'report.json'));
const packaged=existsSync(join(browser,'launcher-browser.json'));
const launch=readJson(join(browser,packaged?'launcher-browser.json':'native-launch.json'));
assert.equal(report.status,'PASS');assert.equal(report.nativeGeometryExecuted,true);
assert.equal(launch.status,'PASS');assert.equal(launch.pairingTokenPersisted,false);
assert.equal(launch.source,report.source);assert.match(report.source,/^[a-f0-9]{40}$/);
let workerSha;
if(packaged){
  assert.equal(launch.format,'intuit3d.extracted-native-launcher-browser/v1');
  assert.equal(launch.separateProviderStarted,false);assert.equal(launch.origin,'http://127.0.0.1:5173');
  workerSha=launch.workerSha256;
}else{
  assert.equal(launch.format,'intuit3d.mechanical-native-browser-launch/v1');
  assert.equal(launch.expectedWorkerSha256,launch.observedWorkerSha256);workerSha=launch.observedWorkerSha256;
}
assert.match(workerSha,/^[a-f0-9]{64}$/);
if(process.env.INTUIT3D_OCCT8_WORKER_SHA256)assert.equal(workerSha,process.env.INTUIT3D_OCCT8_WORKER_SHA256);
assert.equal(basename(report.nativeEvidence.file),report.nativeEvidence.file);
const original=join(browser,'downloads',report.nativeEvidence.file),bytes=readFileSync(original);
assert.equal(bytes.length,report.nativeEvidence.bytes);assert.equal(hash(bytes),report.nativeEvidence.sha256);
const probe=process.env.INTUIT3D_ANVIL_STEP_PROBE,probeSha=process.env.INTUIT3D_ANVIL_PROBE_SHA256;
assert.ok(probe&&isAbsolute(probe)&&realpathSync(probe)===probe&&statSync(probe).isFile());
assert.match(probeSha??'',/^[a-f0-9]{64}$/);assert.equal(hash(readFileSync(probe)),probeSha);
mkdirSync(output,{recursive:false});
// Reject duplicate, compressed, unexpected and oversized members before any
// extraction. The browser's evidence format deliberately stores three files.
execFileSync(process.env.PYTHON||'python3',['-c',`
import pathlib,sys,zipfile
source,target=map(pathlib.Path,sys.argv[1:])
with zipfile.ZipFile(source) as z:
    entries=z.infolist()
    assert [i.filename for i in entries]==['current.archive.json','current.receipt.json','current.step']
    assert sum(i.file_size for i in entries)<50_000_000
    for i in entries:
        assert i.compress_type==zipfile.ZIP_STORED and i.file_size>0
        with (target/i.filename).open('xb') as f: f.write(z.read(i))
`,original,output],{stdio:'pipe',timeout:30000});
const archiveBytes=readFileSync(join(output,'current.archive.json'));
const receipt=readJson(join(output,'current.receipt.json')),step=readFileSync(join(output,'current.step'));
assert.equal(receipt.format,'intuit3d.source-bound-step-receipt');assert.equal(receipt.version,1);
assert.equal(receipt.exactAuthority,false);assert.equal(receipt.independentInteroperability,false);
assert.equal(receipt.producer.backend,'OCCT-cxx-8.0.1');assert.equal(receipt.producer.occtVersion,'8.0.1');
assert.equal(receipt.producer.scope,'selected_body');assert.match(receipt.producer.requestId,/^workbench\.step\./);
assert.equal(receipt.step.verification,'occt8_same_engine_step_readback');
assert.equal(receipt.source.archiveSha256,hash(archiveBytes));assert.equal(receipt.step.sha256,hash(step));
assert.equal(report.archive.sha256,hash(archiveBytes));assert.equal(report.archive.bytes,archiveBytes.length);
const history=runtime.reopen(archiveBytes.toString());assert.equal(runtime.save(history),archiveBytes.toString());
assert.equal(history.document.projectId,receipt.source.projectId);assert.equal(history.document.revision,receipt.source.revision);
const bodies=inspectMechanicalBodies(history,{runtime}),selected=bodies.find(b=>b.bodyId===receipt.producer.targetBodyId);
assert.equal(bodies.length,2);assert.ok(selected);assert.equal(report.expected.authoredBodyCount,2);
assert.equal(report.expected.stepSolidCount,1);assert.equal(report.expected.targetBodyId,selected.bodyId);
const excluded=bodies.filter(b=>b.bodyId!==selected.bodyId).map(b=>b.bodyId).sort();
assert.deepEqual([...receipt.producer.excludedBodyIds].sort(),excluded);
assert.deepEqual([...report.expected.excludedBodyIds].sort(),excluded);
// This is the predetermined mechanical browser journey, independently checked
// against source intent before comparing any native geometry measurements.
const definition={id:'browser-collar',shape:{kind:'annulus',centerXmm:0,centerYmm:0,outerRadiusMm:30,innerRadiusMm:18},
  depthMm:16,cuts:[
    {shape:{kind:'circle',centerXmm:24,centerYmm:0,outerRadiusMm:3},extent:{kind:'blind',depthMm:4}},
    {shape:{kind:'circle',centerXmm:-24,centerYmm:0,outerRadiusMm:2.5},extent:{kind:'through_all'}},
  ]};
assert.deepEqual(selected.shape,definition.shape);assert.equal(selected.depthMm,definition.depthMm);
assert.deepEqual(selected.cuts.map(c=>({shape:c.shape,extent:c.extent})),definition.cuts);
const witness=materialWitness(definition),witnessPath=join(output,'current.witness.txt');
writeFileSync(witnessPath,witness.text,{flag:'wx'});
function run(path,name,exitCode){
  const result=spawnSync(probe,['--witness-3d',path,witnessPath],{encoding:'utf8',timeout:60000,maxBuffer:4*1024*1024});
  writeFileSync(join(output,name),(result.stdout??'')+(result.stderr??''),{flag:'wx'});
  assert.equal(result.error,undefined);assert.equal(result.signal,null);assert.equal(result.status,exitCode,name);
  return result.stdout;
}
assert.match(run(join(output,'current.step'),'anvil-import.log',0),/WITNESS_ACCEPT solids=1 imported_exact=true warnings=0/);
assert.notEqual(hash(readFileSync(negative)),receipt.step.sha256);
run(negative,'wrong-original-solid.log',3);
assert.equal(hash(readFileSync(join(output,'current.step'))),receipt.step.sha256);
const result={status:'BROWSER_MULTIBODY_SELECTED_STEP_INDEPENDENT_PASS',sourceCommit:report.source,
  originalZipSha256:hash(bytes),archiveSha256:hash(archiveBytes),stepSha256:hash(step),
  probeSha256:probeSha,nativeWorkerSha256:workerSha,source:receipt.source,producer:receipt.producer,
  sourceBodyCount:bodies.length,exportedBodyCount:1,expected:witness.expected,materialRays:witness.rays.length,
  importedExactBrep:true,generalInteroperabilityClaim:false,
  negativeControl:{case:'different original native solid',sha256:hash(readFileSync(negative)),exitCode:3,status:'PASS'}};
writeFileSync(join(output,'INDEPENDENT-RESULT.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx'});
console.log('MECHANICAL_BROWSER_ORIGINAL_STEP_INDEPENDENT_PASS rays='+witness.rays.length+' wrong_solid=REJECT');
