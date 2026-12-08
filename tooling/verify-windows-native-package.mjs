#!/usr/bin/env node
/**
 * Independently import ORIGINAL Windows STEP captures. No OCCT execution,
 * regeneration, mesh substitution, or refitting of a source-dimensional oracle.
 *
 * node tooling/verify-windows-native-package.mjs INPUT_DIRECTORY NEW_OUTPUT
 * Required environment pins: INTUIT3D_EXPECTED_SOURCE_COMMIT,
 * INTUIT3D_OCCT8_WORKER_SHA256, INTUIT3D_ANVIL_STEP_PROBE,
 * INTUIT3D_ANVIL_PROBE_SHA256. Optional INTUIT3D_WINDOWS_NATIVE_WORKER binds
 * the producer identity to preserved executable bytes without executing them.
 */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync,spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync,lstatSync,realpathSync,readdirSync} from 'node:fs';
import {resolve,join,dirname,isAbsolute,relative,sep} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {runtime} from './mechanical-specimens.mjs';
import {materialWitness as materialWitnessV2} from './mechanical-oracle.mjs';
import {inspectMechanicalBodies} from '@intuit3d/workflow-runtime/mechanical-authoring/v1';
import {requestFromRuntimeAnalyticBody} from '@intuit3d/workflow-runtime/analytic-body/v1';
import * as contract from '@intuit3d/kernel-contract/occt8-analytic-profile-v7';

const ROOT=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const SHA=/^[a-f0-9]{64}$/,COMMIT=/^[a-f0-9]{40}$/;
const STAGES=['initial','edited','reopened'];
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const canonical=value=>JSON.parse(JSON.stringify(value));
const utf8=bytes=>new TextDecoder('utf-8',{fatal:true}).decode(bytes);
const json=bytes=>JSON.parse(utf8(bytes));
const fixedIntervals={volumeRelative:0.003,areaRelative:0.003,centroidMm:0.12,
  covarianceAbsoluteMm2:0.05,covarianceRelative:0.005};

function readBounded(path,maximum){
  const stat=lstatSync(path);
  assert.ok(stat.isFile()&&!stat.isSymbolicLink(),'regular original file required: '+path);
  assert.ok(stat.size>0&&stat.size<=maximum,'missing/oversized original file: '+path);
  const bytes=readFileSync(path);assert.equal(bytes.length,stat.size,'file changed during read: '+path);
  return bytes;
}
function keys(value,expected,label){
  assert.ok(value&&typeof value==='object'&&!Array.isArray(value),label+' object required');
  assert.deepEqual(Object.keys(value).sort(),[...expected].sort(),label+' fields');
}
function pinExecutable(path,digest,label){
  assert.ok(path&&isAbsolute(path)&&realpathSync(path)===path,label+' requires a canonical absolute path');
  assert.match(digest??'',SHA,label+' immutable SHA-256 required');
  assert.equal(hash(readBounded(path,150_000_000)),digest,label+' executable identity mismatch');
}
function fixedWitness(witness){
  const e=witness.expected,interval=(value,delta)=>`${(value-delta).toFixed(9)} ${(value+delta).toFixed(9)}`;
  // These are the existing V2 limits. Changes to the shared oracle must not
  // silently enlarge this separately reviewed interoperability gate.
  assert.deepEqual(witness.text.split('\n').slice(0,5),[
    'INTUIT3D_3D_WITNESS_V2',
    'VOLUME '+interval(e.volumeMm3,e.volumeMm3*fixedIntervals.volumeRelative),
    'AREA '+interval(e.surfaceAreaMm2,e.surfaceAreaMm2*fixedIntervals.areaRelative),
    'CENTROID '+e.centroid.map(v=>interval(v,fixedIntervals.centroidMm)).join(' '),
    'COVARIANCE '+e.covariance.map(v=>interval(v,Math.max(fixedIntervals.covarianceAbsoluteMm2,
      Math.abs(v)*fixedIntervals.covarianceRelative))).join(' '),
  ],'fixed materialWitnessV2 tolerances changed');
  assert.ok(witness.rays.length>=8&&witness.rays.length<=256);
}
function sourceFiles(){
  const names=['tooling/verify-windows-native-package.mjs','tooling/mechanical-specimens.mjs',
    'tooling/mechanical-oracle.mjs','packages/workflow-runtime/analytic-body.mjs',
    'packages/workflow-runtime/mechanical-authoring.mjs','packages/sketch/analytic-profile.mjs',
    'packages/kernel-contract/src/occt8-analytic-profile-v7.mjs'];
  return Object.fromEntries(names.map(name=>[name,hash(readBounded(join(ROOT,name),2_000_000))]));
}
function gitHead(){
  try{return execFileSync('git',['rev-parse','HEAD'],{cwd:ROOT,encoding:'utf8',timeout:5000,stdio:['ignore','pipe','ignore']}).trim();}
  catch{return null;}
}

function reconstruct(input,entry,sourceCommit){
  keys(entry,['id','stage','archiveSha256','stepFile','stepSha256','witnessFile','witnessSha256','expected','elapsedMs'],'capture');
  assert.match(entry.id,/^[a-z][a-z0-9-]{0,63}$/);assert.ok(STAGES.includes(entry.stage));
  assert.ok(Number.isFinite(entry.elapsedMs)&&entry.elapsedMs>=0);
  for(const key of ['archiveSha256','stepSha256','witnessSha256'])assert.match(entry[key],SHA,key);
  const label=entry.id+'-'+entry.stage;
  assert.equal(entry.stepFile,label+'.step');assert.equal(entry.witnessFile,label+'.witness.txt');
  const names={archive:label+'.i3d-model.json',receipt:label+'.receipt.json',step:entry.stepFile,witness:entry.witnessFile};
  const original={archive:readBounded(join(input,names.archive),10_000_000),
    receipt:readBounded(join(input,names.receipt),1_000_000),step:readBounded(join(input,names.step),50_000_000),
    witness:readBounded(join(input,names.witness),100_000)};
  assert.equal(hash(original.archive),entry.archiveSha256,label+' original archive identity');
  assert.equal(hash(original.step),entry.stepSha256,label+' original STEP identity');
  assert.equal(hash(original.witness),entry.witnessSha256,label+' original witness identity');
  const receipt=json(original.receipt),result=receipt.result;
  assert.equal(receipt.format,'intuit3d.source-bound-step-receipt');assert.equal(receipt.version,1);
  assert.equal(receipt.sourceCommit,sourceCommit);assert.equal(receipt.exactAuthority,false);
  assert.equal(receipt.independentInteroperability,false);
  assert.equal(receipt.producer.backend,'OCCT-cxx-8.0.1');assert.equal(receipt.producer.occtVersion,'8.0.1');
  assert.equal(receipt.producer.scope,'selected_body');assert.deepEqual(receipt.producer.excludedBodyIds,[]);
  assert.equal(receipt.producer.requestId,'windows.package.'+label);
  assert.equal(receipt.source.archiveSha256,entry.archiveSha256);
  assert.equal(receipt.step.sha256,entry.stepSha256);assert.equal(receipt.step.filename,'body.step');
  assert.equal(receipt.step.verification,'occt8_same_engine_step_readback');
  const history=runtime.reopen(utf8(original.archive));
  assert.equal(runtime.save(history),utf8(original.archive),label+' canonical archive reconstruction');
  assert.equal(history.document.projectId,'mechanical.'+entry.id);
  assert.equal(history.document.projectId,receipt.source.projectId);
  assert.equal(history.document.revision,receipt.source.revision);
  const bodies=inspectMechanicalBodies(history,{runtime});assert.equal(bodies.length,1,label+' explicit single-body source');
  const body=bodies[0];assert.equal(body.bodyId,receipt.producer.targetBodyId);assert.ok(body.shape&&body.profile);
  const request=requestFromRuntimeAnalyticBody(history,body.bodyId,{runtime,contract,
    requestId:receipt.producer.requestId,exportStep:true});
  assert.equal(result.format,'intuit3d.workflow-analytic-body');assert.equal(result.version,1);
  assert.equal(result.kind,'experimental_body_evaluated');assert.equal(result.projectId,history.document.projectId);
  assert.equal(result.revision,history.document.revision);assert.equal(result.requestId,request.requestId);
  assert.equal(result.targetBodyId,body.bodyId);assert.equal(result.bodyId,body.bodyId);
  assert.deepEqual(result.selection,{scope:'selected_body',targetBodyId:body.bodyId,excludedBodyIds:[]});
  assert.equal(result.backend,'OCCT-cxx-8.0.1');assert.equal(result.occtVersion,'8.0.1');
  assert.equal(result.exactAuthority,false);assert.equal(result.independentInteroperability,false);
  assert.deepEqual(result.intendedProfile,canonical(request.profile));assert.deepEqual(result.intendedCuts,canonical(request.cuts));
  assert.deepEqual(result.expectedMetrics,canonical(contract.expectedOcct8AnalyticProfileMetrics(request)));
  assert.equal(result.artifact.sha256,entry.stepSha256);assert.equal(result.artifact.bytes,original.step.length);
  assert.equal(result.artifact.verification,'occt8_same_engine_step_readback');
  // Revalidate the STORED observation fields through their original contract.
  // This is receipt consistency, not a fresh native execution or an oracle.
  const assessment=contract.assessOcct8AnalyticProfileResponse(request,{
    protocol:request.protocol,requestId:request.requestId,featureId:body.bodyId,revision:request.revision,
    backend:result.backend,occtVersion:result.occtVersion,status:'validated_exact',units:'mm',
    source:result.observed.source,stepReadback:result.observed.stepReadback,stepWritten:true,
    stepPath:join(input,names.step),stepSha256:entry.stepSha256,stepVerification:'occt-8.0.1-same-engine',
  },{currentRevision:history.document.revision});
  assert.equal(assessment.kind,'experimental_report');
  // Expected material is derived ONLY from the reopened semantic body. Neither
  // receipt.expected nor a measured native value is an input to this oracle.
  const definition={id:entry.id,shape:body.shape,depthMm:body.depthMm,
    cuts:body.cuts.map(cut=>({shape:cut.shape,extent:cut.extent}))};
  const witness=materialWitnessV2(definition);fixedWitness(witness);
  assert.deepEqual(entry.expected,canonical(witness.expected),label+' manifest oracle disagrees with source');
  assert.deepEqual(receipt.expected,canonical(witness.expected),label+' receipt oracle disagrees with source');
  assert.equal(witness.text,utf8(original.witness),label+' preserved witness differs from semantic reconstruction');
  const identities=Object.fromEntries(Object.entries(original).map(([kind,bytes])=>[kind,
    {file:names[kind],bytes:bytes.length,sha256:hash(bytes)}]));
  return {id:entry.id,stage:entry.stage,label,identities,definition,witness,
    source:{projectId:history.document.projectId,revision:history.document.revision,bodyId:body.bodyId,
      terminalFeatureId:body.terminalFeatureId,requestId:request.requestId},
    requestSha256:hash(JSON.stringify(request))};
}

function unchanged(input,capture){
  for(const identity of Object.values(capture.identities)){
    const bytes=readBounded(join(input,identity.file),50_000_000);
    assert.equal(bytes.length,identity.bytes);assert.equal(hash(bytes),identity.sha256,'original changed: '+identity.file);
  }
}
function fields(line,prefix){
  assert.ok(line.startsWith(prefix+' '),'missing independent receipt '+prefix);
  const pairs=line.slice(prefix.length+1).split(' ').map(value=>value.split('='));
  assert.ok(pairs.every(pair=>pair.length===2));assert.equal(new Set(pairs.map(pair=>pair[0])).size,pairs.length);
  return Object.fromEntries(pairs);
}
function importOriginal(probe,input,output,capture,desired=capture){
  unchanged(input,capture);
  const negative=capture!==desired,label=negative?capture.label+'-as-'+desired.stage:capture.label;
  const witnessPath=join(output,desired.label+'.witness.txt');
  assert.equal(hash(readBounded(witnessPath,100_000)),desired.identities.witness.sha256);
  const start=performance.now(),result=spawnSync(probe,['--witness-3d',join(input,capture.identities.step.file),witnessPath],
    {encoding:'utf8',timeout:60000,maxBuffer:4*1024*1024,windowsHide:true});
  const log=(result.stdout??'')+(result.stderr??'');writeFileSync(join(output,label+'.anvil.log'),log,{flag:'wx'});
  assert.equal(result.error,undefined,label+' independent process failure');assert.equal(result.signal,null,label+' process signal');
  assert.equal(result.status,negative?3:0,label+' independent exit');
  unchanged(input,capture);
  if(negative){
    assert.match(result.stderr,/NOT_QUALIFIED: WITNESS_GEOMETRY:/,'wrong solid must fail a physical predicate');
    assert.doesNotMatch(result.stdout,/WITNESS_ACCEPT/);
    return {wrong:capture.label,desired:desired.label,status:'PASS',exitCode:result.status,
      originalStepSha256:capture.identities.step.sha256,desiredArchiveSha256:desired.identities.archive.sha256,
      desiredWitnessSha256:desired.identities.witness.sha256,logFile:label+'.anvil.log',logSha256:hash(log),
      diagnostic:result.stderr.trim(),elapsedMs:performance.now()-start};
  }
  assert.equal(result.stderr.trim(),'','unexpected independent stderr');
  const lines=result.stdout.trim().split(/\r?\n/),rayLines=lines.filter(line=>line.startsWith('WITNESS_RAY '));
  assert.equal(rayLines.length,desired.witness.rays.length);
  for(const [i,line]of rayLines.entries()){
    const wanted=desired.witness.rays[i],parts=line.split(' ');
    assert.equal(parts.length,4);assert.equal(parts[1],wanted.id);assert.equal(parts[2],wanted.material?'material':'void');
    assert.match(parts[3],/^intersections=\d+$/);assert.equal(Number(parts[3].split('=')[1])%2,wanted.material?1:0);
  }
  const accepts=lines.filter(line=>line.startsWith('WITNESS_ACCEPT ')),moments=lines.filter(line=>line.startsWith('WITNESS_MOMENTS '));
  assert.equal(accepts.length,1);assert.equal(moments.length,1);assert.equal(lines.length,rayLines.length+2);
  const accepted=fields(accepts[0],'WITNESS_ACCEPT'),observedMoments=fields(moments[0],'WITNESS_MOMENTS');
  keys(accepted,['solids','imported_exact','warnings','rays','triangles','volume_mm3','area_mm2'],'independent import');
  keys(observedMoments,['centroid_x_mm','centroid_y_mm','centroid_z_mm','cov_xx_mm2','cov_yy_mm2',
    'cov_zz_mm2','cov_xy_mm2','cov_xz_mm2','cov_yz_mm2'],'independent moments');
  assert.equal(accepted.solids,'1');assert.equal(accepted.imported_exact,'true');assert.equal(accepted.warnings,'0');
  assert.equal(Number(accepted.rays),desired.witness.rays.length);
  assert.ok(Number.isSafeInteger(Number(accepted.triangles))&&Number(accepted.triangles)>=8);
  for(const value of [accepted.volume_mm3,accepted.area_mm2,...Object.values(observedMoments)])assert.ok(Number.isFinite(Number(value)));
  return {status:'PASS',exitCode:0,elapsedMs:performance.now()-start,materialRays:rayLines.length,
    triangleCount:Number(accepted.triangles),volumeMm3:Number(accepted.volume_mm3),surfaceAreaMm2:Number(accepted.area_mm2),
    moments:Object.fromEntries(Object.entries(observedMoments).map(([key,value])=>[key,Number(value)])),
    importedExactBrep:true,closedOrientedMesh:true,logFile:label+'.anvil.log',logSha256:hash(log)};
}

export function verifyWindowsNativePackage({input,output,expectedSource,expectedWorker,probe,probeSha,workerPath}={}){
  assert.match(expectedSource??'',COMMIT,'external full source commit pin required');
  assert.match(expectedWorker??'',SHA,'external Windows worker SHA-256 pin required');
  pinExecutable(probe,probeSha,'Anvil probe');
  if(workerPath)pinExecutable(workerPath,expectedWorker,'preserved Windows worker');
  input=resolve(input);output=resolve(output);
  assert.equal(realpathSync(input),input,'canonical original evidence directory required');
  const rel=relative(input,output);assert.ok(rel.split(sep)[0]==='..'||isAbsolute(rel),'output must be outside original evidence');
  mkdirSync(output,{recursive:false});
  const codeIdentities=sourceFiles(),records=[],negativeControls=[];
  const report={format:'intuit3d.windows-package-independent-solid-import/v1',status:'REJECTED',
    originalSourceCommit:expectedSource,nativeWorkerSha256:expectedWorker,workerBytesIndependentlyHashed:!!workerPath,
    probeSha256:probeSha,anvilSourcePin:'50c053840933c92d598976e837e63ccd7626c312',
    verifierSourceCommit:gitHead(),verifierNode:process.version,verifierPlatform:process.platform,
    verifierSourceFiles:codeIdentities,witnessFormat:'INTUIT3D_3D_WITNESS_V2',fixedIntervals,
    nativeRegenerationExecuted:false,independentCadInteroperability:false,
    generalInteroperabilityClaim:false,completeFaceIdentity:false,edgeIdentity:false,ownerAccepted:false,
    records,negativeControls};
  let phase='original_manifest';
  try{
    const manifestBytes=readBounded(join(input,'NATIVE-PACKAGE-RESULTS.json'),2_000_000),manifest=json(manifestBytes);
    report.originalManifestSha256=hash(manifestBytes);
    assert.equal(manifest.format,'intuit3d.extracted-windows-native-package/v1');
    assert.equal(manifest.status,'EXTRACTED_WINDOWS_NATIVE_PASS');assert.equal(manifest.platform,'win32');
    assert.equal(manifest.arch,'x64');assert.equal(manifest.sourceCommit,expectedSource);
    assert.equal(manifest.nativeWorkerSha256,expectedWorker);assert.equal(manifest.nativeCppExecuted,true);
    assert.equal(manifest.independentCadInteroperability,false);assert.equal(manifest.ownerAccepted,false);
    assert.deepEqual(manifest.failures,[]);assert.equal(manifest.entries.length,30);
    assert.match(manifest.nodeSha256,SHA);assert.match(manifest.pythonSha256,SHA);
    report.producerRuntimeIdentities={nodeSha256:manifest.nodeSha256,pythonSha256:manifest.pythonSha256,
      node:manifest.node,platform:manifest.platform,arch:manifest.arch};
    phase='semantic_reconstruction';
    const captures=manifest.entries.map(entry=>reconstruct(input,entry,expectedSource));
    assert.equal(new Set(captures.map(c=>c.label)).size,30,'duplicate capture identity');
    const ids=[...new Set(captures.map(c=>c.id))].sort();assert.equal(ids.length,10);
    for(const suffix of ['.step','.i3d-model.json','.receipt.json','.witness.txt']){
      assert.deepEqual(readdirSync(input).filter(name=>name.endsWith(suffix)).sort(),
        captures.map(c=>c.label+suffix).sort(),'unexpected or missing original '+suffix+' capture');
    }
    for(const id of ids){
      const family=captures.filter(c=>c.id===id);assert.deepEqual(family.map(c=>c.stage).sort(),[...STAGES].sort());
      const initial=family.find(c=>c.stage==='initial'),edited=family.find(c=>c.stage==='edited'),reopened=family.find(c=>c.stage==='reopened');
      assert.notEqual(initial.identities.archive.sha256,edited.identities.archive.sha256,'edit must change original source');
      assert.notDeepEqual(initial.definition,edited.definition,'edit must change semantic geometry');
      assert.equal(edited.identities.archive.sha256,reopened.identities.archive.sha256,'reopen must preserve canonical source');
      assert.deepEqual(edited.definition,reopened.definition);
    }
    for(const capture of captures)writeFileSync(join(output,capture.label+'.witness.txt'),capture.witness.text,{flag:'wx'});
    phase='independent_original_STEP_import';
    for(const capture of captures){
      const imported=importOriginal(probe,input,output,capture);
      records.push({id:capture.id,stage:capture.stage,source:capture.source,identities:capture.identities,
        requestSha256:capture.requestSha256,sourceDefinition:capture.definition,expected:capture.witness.expected,independent:imported});
      console.log('WINDOWS_ORIGINAL_STEP_INDEPENDENT_PASS '+capture.label+' rays='+imported.materialRays);
    }
    phase='wrong_history_original_solid_controls';
    for(const id of ids){
      const initial=captures.find(c=>c.id===id&&c.stage==='initial'),edited=captures.find(c=>c.id===id&&c.stage==='edited');
      negativeControls.push(importOriginal(probe,input,output,initial,edited),importOriginal(probe,input,output,edited,initial));
    }
    phase='final_identity_fence';
    assert.equal(hash(readBounded(join(input,'NATIVE-PACKAGE-RESULTS.json'),2_000_000)),report.originalManifestSha256);
    for(const capture of captures)unchanged(input,capture);
    pinExecutable(probe,probeSha,'Anvil probe');if(workerPath)pinExecutable(workerPath,expectedWorker,'preserved Windows worker');
    assert.deepEqual(sourceFiles(),codeIdentities,'verifier/oracle source changed during qualification');
    report.status='WINDOWS_ORIGINAL_STEP_INDEPENDENT_PASS';report.independentCadInteroperability=true;
    report.materialRays=records.reduce((sum,r)=>sum+r.independent.materialRays,0);
    report.originalStepCaptures=records.length;report.distinctEditableDesigns=ids.length;
    report.scope='These 30 original source-bound Windows STEP solids passed the pinned non-OCCT import, closed-solid, V2 moments and material/void witness. No general face/edge identity, unsupported operations or owner acceptance is inferred.';
  }catch(error){report.failure={phase,message:error instanceof Error?error.message:String(error)};throw error;}
  finally{writeFileSync(join(output,'INDEPENDENT-RESULT.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});}
  console.log('WINDOWS_PACKAGE_ORIGINAL_STEP_INDEPENDENT_PASS captures='+records.length+
    ' rays='+report.materialRays+' wrong_history_controls='+negativeControls.length);
  return report;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  assert.equal(process.argv.length,4,'Usage: node tooling/verify-windows-native-package.mjs INPUT_DIRECTORY NEW_OUTPUT');
  verifyWindowsNativePackage({input:process.argv[2],output:process.argv[3],
    expectedSource:process.env.INTUIT3D_EXPECTED_SOURCE_COMMIT,expectedWorker:process.env.INTUIT3D_OCCT8_WORKER_SHA256,
    probe:process.env.INTUIT3D_ANVIL_STEP_PROBE,probeSha:process.env.INTUIT3D_ANVIL_PROBE_SHA256,
    workerPath:process.env.INTUIT3D_WINDOWS_NATIVE_WORKER});
}
