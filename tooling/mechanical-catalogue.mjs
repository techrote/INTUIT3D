#!/usr/bin/env node
/** Source-authored mechanical library and original-byte independent qualification. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync,spawnSync} from 'node:child_process';
import {mkdirSync,readFileSync,writeFileSync,realpathSync,statSync,readdirSync} from 'node:fs';
import {isAbsolute,join,resolve} from 'node:path';
import * as model from '@intuit3d/model';
import * as plateContract from '@intuit3d/kernel-contract/plate-v1';
import * as analyticProfileContract from '@intuit3d/kernel-contract/occt8-analytic-profile-v7';
import {runPinnedOcct8Plate} from '@intuit3d/kernel-contract/local-occt8-provider';
import {runPinnedOcct8AnalyticProfile} from '@intuit3d/kernel-contract/local-occt8-analytic-profile-provider';
import {startLocalPinnedOcct8Bridge} from '@intuit3d/workflow-runtime/local-plate-bridge';
import {editMechanicalBody,inspectMechanicalBodies,appendMechanicalCut} from '@intuit3d/workflow-runtime/mechanical-authoring/v1';
import {mechanicalSpecimens,runtime,createMechanicalSpecimen,exerciseMechanicalHistory,
  assertMechanicalSource,editedDefinition,live} from './mechanical-specimens.mjs';
import {materialWitness} from './mechanical-oracle.mjs';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const write=(dir,file,bytes)=>{writeFileSync(join(dir,file),bytes,{flag:'wx'});return hash(bytes);};
const json=(dir,file,value)=>write(dir,file,JSON.stringify(value,null,2)+'\n');
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const [mode,raw]=process.argv.slice(2),dir=raw?resolve(raw):null;
assert.ok(['--source-only','--verify','--native'].includes(mode)&&dir&&process.argv.length===4,
  'Usage: node tooling/mechanical-catalogue.mjs --source-only|--verify|--native DIRECTORY');
const archiveName=(id,stage)=>`${id}-${stage}.i3d-model.json`;
function verify(){
  const index=JSON.parse(readFileSync(join(dir,'CATALOGUE.json'),'utf8'));
  assert.equal(index.format,'intuit3d.mechanical-specimen-library/v1');
  assert.equal(index.evidence,'source_analytic_only');
  assert.equal(index.specimens.length,mechanicalSpecimens.length);
  for(const spec of mechanicalSpecimens)for(const stage of ['initial','edited']){
    const file=archiveName(spec.id,stage),entry=index.specimens.find(x=>x.id===spec.id)[stage];
    const bytes=readFileSync(join(dir,file));assert.equal(hash(bytes),entry.sha256);assert.equal(file,entry.file);
    const expected=assertMechanicalSource(runtime.reopen(bytes.toString()),stage==='initial'?spec:editedDefinition(spec));
    assert.deepEqual(entry.expected,expected);
  }
  console.log(`MECHANICAL_SOURCE_VERIFIED specimens=${mechanicalSpecimens.length} archives=${mechanicalSpecimens.length*2}`);
}
function sourceOnly(){
  mkdirSync(dir);const specimens=[];
  for(const spec of mechanicalSpecimens){
    const s=createMechanicalSpecimen(spec),entry={id:spec.id,name:spec.name};
    const record=(stage,definition)=>{const file=archiveName(spec.id,stage);return {file,
      sha256:write(dir,file,s.session.save()),expected:assertMechanicalSource(s.history,definition)};};
    entry.initial=record('initial',spec);
    const edited=exerciseMechanicalHistory(s,spec);entry.edited=record('edited',edited.definition);
    s.session.cancel();specimens.push(entry);
  }
  const sourceCommit=process.env.INTUIT3D_SOURCE_COMMIT||git('rev-parse','HEAD');
  assert.match(sourceCommit,/^[a-f0-9]{40}$/);
  json(dir,'CATALOGUE.json',{format:'intuit3d.mechanical-specimen-library/v1',
    evidence:'source_analytic_only',sourceCommit,specimens});
  verify();
}
function pinned(path,expected,label){
  assert.ok(path&&isAbsolute(path)&&/^[a-f0-9]{64}$/.test(expected??''),label+' needs canonical absolute executable and SHA-256');
  assert.equal(realpathSync(path),path,label+' has path indirection');
  const st=statSync(path);assert.ok(st.isFile()&&(process.platform==='win32'||(st.mode&0o111)!==0));
  const bytes=readFileSync(path);assert.equal(hash(bytes),expected,label+' executable identity mismatch');
  if(process.platform==='win32')assert.equal(bytes.subarray(0,2).toString(),'MZ',label+' is not a Windows PE image');
  return path;
}
function closeNumber(got,want,label){
  assert.ok(Number.isFinite(got)&&Math.abs(got-want)<=Math.max(1e-7,Math.abs(want)*1e-9),
    `${label}: observed ${got}, independent source dimensions require ${want}`);
}
function compareNative(out,want){
  for(const [label,observed]of Object.entries(out.result.observed)){
    assert.ok(observed,label+' native report missing');
    assert.equal(observed.solidCount,1);assert.equal(observed.shellCount,1);
    closeNumber(observed.volumeMm3,want.volumeMm3,label+' volume');
    closeNumber(observed.surfaceAreaMm2,want.surfaceAreaMm2,label+' surface');
    for(const [key,value]of Object.entries(want.bounds))closeNumber(observed.boundsMm[key],value,label+' bound '+key);
  }
}
async function native(){
  const workerSha=process.env.INTUIT3D_OCCT8_WORKER_SHA256,probeSha=process.env.INTUIT3D_ANVIL_PROBE_SHA256;
  const worker=pinned(process.env.INTUIT3D_OCCT8_WORKER,workerSha,'OCCT8');
  const probe=pinned(process.env.INTUIT3D_ANVIL_STEP_PROBE,probeSha,'AnvilCAD');
  assert.equal(git('status','--porcelain','--untracked-files=no'),'','native campaign requires a clean tracked checkout');
  const sourceCommit=git('rev-parse','HEAD');assert.match(sourceCommit,/^[a-f0-9]{40}$/);
  const buildEvidence=process.env.INTUIT3D_OCCT8_BUILD_EVIDENCE;
  assert.ok(buildEvidence,'source-matched native qualification report is required');
  const nativeBuild=JSON.parse(readFileSync(buildEvidence,'utf8'));
  assert.equal(nativeBuild.status,'NATIVE_EXPERIMENTAL_PASS');
  assert.equal(nativeBuild.workerSha256,workerSha);
  assert.ok(nativeBuild.sourceFiles&&Object.keys(nativeBuild.sourceFiles).length>=5);
  for(const [file,digest]of Object.entries(nativeBuild.sourceFiles))assert.equal(hash(readFileSync(file)),digest,'native build/source mismatch: '+file);
  mkdirSync(dir);
  json(dir,'RUN.json',{format:'intuit3d.mechanical-native-campaign/v1',sourceCommit,
    workerSha256:workerSha,probeSha256:probeSha,nativeBuildEvidenceSha256:hash(readFileSync(buildEvidence)),
    nativeSourceFiles:nativeBuild.sourceFiles,anvilSourcePin:'50c053840933c92d598976e837e63ccd7626c312',
    anvilProbeSourceSha256:hash(readFileSync('conformance/external-cad/anvil_step_probe.rs')),
    oracleSha256:hash(readFileSync('tooling/mechanical-oracle.mjs')),node:process.version,platform:process.platform,
    scope:'selected single solid per archive; circles, annuli, rectangles, obrounds, disjoint pockets and explicit concentric counterbores',
    source:'ordinary semantic authoring APIs, no direct OCCT specimen construction',exactAuthority:false});
  const bridge=await startLocalPinnedOcct8Bridge({runtime,model,plateContract,analyticProfileContract,
    runPinnedOcct8Plate,runPinnedOcct8AnalyticProfile,workerExecutable:worker,port:0,timeoutMs:45000});
  const passed=[],failures=[],captures=[],negativeControls=[];
  const evaluate=(s,requestId,extra={})=>s.session.evaluate({url:bridge.url,token:bridge.token,targetBodyId:'body.part',
    requestId,exportStep:true,requiredBackend:'OCCT-cxx-8.0.1',deadlineMs:60000,...extra});
  function independent(args,log,expectedSuccess=true){
    const started=performance.now();
    const result=spawnSync(probe,args,{encoding:'utf8',timeout:60000,maxBuffer:4*1024*1024,windowsHide:true});
    write(dir,log,(result.stdout??'')+(result.stderr??''));
    assert.equal(result.error,undefined,'independent process failed: '+result.error);
    assert.equal(result.signal,null,'independent process terminated');
    if(expectedSuccess)assert.equal(result.status,0,'independent geometry rejected; see '+log);
    else assert.equal(result.status,3,'negative geometry control must be a real witness rejection');
    return {elapsedMs:performance.now()-started,stdout:result.stdout,exitCode:result.status};
  }
  async function capture(s,definition,stage){
    const prefix=definition.id+'-'+stage,source=s.session.save();
    const archiveSha256=write(dir,archiveName(definition.id,stage),source);
    const witness=materialWitness(definition),want=assertMechanicalSource(s.history,definition);
    const witnessFile=prefix+'.witness.txt',witnessSha256=write(dir,witnessFile,witness.text);
    // The independent oracle and material samples are sealed before provider dispatch.
    json(dir,prefix+'.expected.json',witness);
    const started=performance.now(),out=await evaluate(s,'mechanical.'+prefix);
    assert.equal(out.kind,'experimental_body_evaluated',JSON.stringify(out));
    assert.equal(out.result.backend,'OCCT-cxx-8.0.1');assert.equal(out.result.occtVersion,'8.0.1');
    assert.equal(out.exactAuthority,false);assert.equal(out.independentInteroperability,false);
    assert.equal(out.source.archiveSha256,archiveSha256);assert.equal(s.session.save(),source);
    assert.deepEqual(out.result.selection,{scope:'selected_body',targetBodyId:'body.part',excludedBodyIds:[]});
    assert.equal(out.step.verification,'occt8_same_engine_step_readback');compareNative(out,want);
    assert.equal(s.session.currentStep({targetBodyId:'body.wrong'}),null,'wrong body cannot download this STEP');
    const current=s.session.captureCurrentStepEvidence({targetBodyId:'body.part'});
    assert.ok(current);assert.equal(current.archive,source);assert.equal(current.receipt.producer.targetBodyId,'body.part');
    assert.equal(hash(current.stepBytes),out.step.sha256);assert.equal(current.receipt.step.sha256,out.step.sha256);
    const stepFile=prefix+'.step';assert.equal(write(dir,stepFile,current.stepBytes),out.step.sha256);
    json(dir,prefix+'.provider-receipt.json',{...current.receipt,result:out.result});
    const nativeMs=performance.now()-started;
    const sample=independent(['--witness-3d',join(dir,stepFile),join(dir,witnessFile)],prefix+'.anvil.log');
    assert.match(sample.stdout,/WITNESS_ACCEPT solids=1 imported_exact=true warnings=0/);
    assert.match(sample.stdout,/WITNESS_MOMENTS/);assert.equal(hash(readFileSync(join(dir,stepFile))),out.step.sha256);
    const preview=independent(['--mesh-stl',join(dir,stepFile),join(dir,prefix+'.derived.stl')],prefix+'.preview.log');
    assert.match(preview.stdout,/DERIVED_MESH_WRITTEN/);
    const receipt={sourceCommit,id:definition.id,stage,archiveSha256,stepSha256:out.step.sha256,witnessSha256,
      workerSha256:workerSha,probeSha256:probeSha,expected:want,observed:out.result.observed,
      independent:{status:'ACCEPT',importedExactBrep:true,materialRays:witness.rays.length,log:prefix+'.anvil.log'},
      preview:{file:prefix+'.derived.stl',sha256:hash(readFileSync(join(dir,prefix+'.derived.stl'))),authority:'derived AnvilCAD tessellation of original STEP'},
      timing:{nativeAndCustodyMs:nativeMs,independentImportMs:sample.elapsedMs,previewMs:preview.elapsedMs},
      exactAuthority:false,generalInteroperabilityClaim:false};
    json(dir,prefix+'.receipt.json',receipt);captures.push(receipt);
    console.log('MECHANICAL_NATIVE_ACCEPT '+prefix+' rays='+witness.rays.length);
    return {stepFile,witnessFile,stepSha256:out.step.sha256};
  }
  async function transportNegatives(archive){
    for(const corrupt of ['target','bytes','stale-source']){
      const s=live(runtime.reopen(archive));
      const fetchImpl=async(...args)=>{
        const response=await fetch(...args);
        if(!String(args[0]).endsWith('/v1/body/evaluate'))return response;
        const value=await response.json();assert.equal(value.result.kind,'experimental_body_evaluated');
        if(corrupt==='target')value.result.targetBodyId='body.wrong';
        else if(corrupt==='bytes')value.result.artifact.sha256='0'.repeat(64);
        else{
          const row=inspectMechanicalBodies(s.history,{runtime})[0];
          s.history=editMechanicalBody(s.history,{projectId:s.history.document.projectId,expectedRevision:s.history.document.revision,
            eventPrefix:'negative.concurrent.edit',bodyId:row.bodyId,expectedSketchSignature:row.sketchSignature,
            shape:row.shape,depthMm:row.depthMm+1},{runtime}).history;
        }
        return {ok:true,json:async()=>value};
      };
      try{const out=await evaluate(s,'negative.'+corrupt,{fetchImpl});
        assert.equal(out.kind,'unresolved');assert.ok(['invalid_host_reply','stale_revision','cancelled'].includes(out.code));
        assert.equal(s.session.currentStep({targetBodyId:'body.part'}),null);
        negativeControls.push({case:corrupt,code:out.code,actualNativeReply:true,status:'PASS'});
      }finally{s.session.cancel();}
    }
    const s=live(runtime.reopen(archive)),body=inspectMechanicalBodies(s.history,{runtime})[0];
    s.history=appendMechanicalCut(s.history,{projectId:s.history.document.projectId,expectedRevision:s.history.document.revision,
      eventPrefix:'negative.void.tool',bodyId:body.bodyId,afterBodyWriterId:body.terminalFeatureId,
      sketchFeatureId:'source.invalid',cutFeatureId:'cut.invalid',shape:{kind:'circle',centerXmm:0,centerYmm:0,outerRadiusMm:2},
      extent:{kind:'through_all'}},{runtime}).history;
    try{const out=await evaluate(s,'negative.outside.material');assert.equal(out.kind,'unresolved');
      assert.equal(out.code,'unsupported_profile');negativeControls.push({case:'tool entirely within preexisting void',code:out.code,status:'PASS'});
    }finally{s.session.cancel();}
  }
  try{
    for(const spec of mechanicalSpecimens){
      let s,reopened;
      try{
        s=createMechanicalSpecimen(spec);const initialArchive=s.session.save();
        const first=await capture(s,spec,'initial');
        if(spec.id===mechanicalSpecimens[0].id)await transportNegatives(initialArchive);
        const changed=exerciseMechanicalHistory(s,spec),second=await capture(s,changed.definition,'edited');
        assert.notEqual(first.stepSha256,second.stepSha256);
        const rejected=independent(['--witness-3d',join(dir,first.stepFile),join(dir,second.witnessFile)],spec.id+'-stale-solid-negative.log',false);
        assert.doesNotMatch(rejected.stdout??'',/WITNESS_ACCEPT/);
        negativeControls.push({case:'stale original solid against edited intent',id:spec.id,status:'PASS'});
        const disk=readFileSync(join(dir,archiveName(spec.id,'edited')),'utf8');assert.equal(disk,changed.archive);
        reopened=live(runtime.reopen(disk));assert.equal(reopened.session.currentStep({targetBodyId:'body.part'}),null);
        assert.equal(reopened.session.save(),disk);await capture(reopened,changed.definition,'reopened');passed.push(spec.id);
      }catch(error){failures.push({id:spec.id,error:String(error?.stack??error)});console.error('MECHANICAL_NATIVE_FAILED',spec.id,error);}
      finally{s?.session.cancel();reopened?.session.cancel();}
    }
  }finally{await bridge.close();}
  pinned(worker,workerSha,'OCCT8 after campaign');pinned(probe,probeSha,'AnvilCAD after campaign');
  const files=readdirSync(dir).sort().map(file=>({file,sha256:hash(readFileSync(join(dir,file)))}));
  json(dir,'RESULTS.json',{format:'intuit3d.mechanical-native-results/v1',sourceCommit,workerSha256:workerSha,probeSha256:probeSha,
    status:failures.length?'NOT_QUALIFIED':'MECHANICAL_NATIVE_INDEPENDENT_PASS',passed,failures,captures,negativeControls,files});
  assert.equal(failures.length,0,'retain original evidence: one or more mechanical designs failed qualification');
  assert.equal(passed.length,mechanicalSpecimens.length);assert.equal(captures.length,mechanicalSpecimens.length*3);
  console.log(`MECHANICAL_NATIVE_INDEPENDENT_PASS specimens=${passed.length} STEP=${captures.length} negatives=${negativeControls.length}`);
}
if(mode==='--source-only')sourceOnly();else if(mode==='--verify')verify();else await native();
