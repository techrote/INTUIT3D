#!/usr/bin/env node
/** Actual Windows execution from an extracted portable package; no CAD admission shortcut. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import * as model from '@intuit3d/model';
import * as plateContract from '@intuit3d/kernel-contract/plate-v1';
import * as analyticProfileContract from '@intuit3d/kernel-contract/occt8-analytic-profile-v7';
import {runPinnedOcct8Plate} from '@intuit3d/kernel-contract/local-occt8-provider';
import {runPinnedOcct8AnalyticProfile} from '@intuit3d/kernel-contract/local-occt8-analytic-profile-provider';
import {startLocalPinnedOcct8Bridge} from '@intuit3d/workflow-runtime/local-plate-bridge';
import {runtime,mechanicalSpecimens,assertMechanicalSource,editedDefinition,live} from '../tooling/mechanical-specimens.mjs';
import {materialWitness} from '../tooling/mechanical-oracle.mjs';
import {nativePackageEnvironment} from './launch-native.mjs';
const identity=nativePackageEnvironment(),output=resolve(process.argv[2]||'');
assert.ok(process.argv.length===3&&output!==identity.root,'provide a new external evidence directory');
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const write=(file,data)=>{writeFileSync(join(output,file),data,{flag:'wx'});return hash(data);};
const json=(file,data)=>write(file,JSON.stringify(data,null,2)+'\n');
mkdirSync(output,{recursive:false});
process.env.PYTHONDONTWRITEBYTECODE='1';
const host=await startLocalPinnedOcct8Bridge({runtime,model,plateContract,analyticProfileContract,
  workerExecutable:identity.worker,port:0,timeoutMs:60000,
  runPinnedOcct8Plate:(q,o)=>runPinnedOcct8Plate(q,{...o,pythonExecutable:identity.python}),
  runPinnedOcct8AnalyticProfile:(q,o)=>runPinnedOcct8AnalyticProfile(q,{...o,pythonExecutable:identity.python})});
const entries=[],failures=[];
const report={format:'intuit3d.extracted-windows-native-package/v1',status:'RUNNING',
  sourceCommit:identity.sourceCommit,nativeWorkerSha256:hash(readFileSync(identity.worker)),
  nodeSha256:hash(readFileSync(identity.node)),pythonSha256:hash(readFileSync(identity.python)),
  platform:process.platform,arch:process.arch,node:process.version,extractedPath:identity.root,
  nativeCppExecuted:false,independentCadInteroperability:false,ownerAccepted:false,entries,failures};
try{
  for(const spec of mechanicalSpecimens)for(const stage of ['initial','edited','reopened']){
    const prefix=spec.id+'-'+stage,definition=stage==='initial'?spec:editedDefinition(spec);
    let s;
    try{
      const source=readFileSync(join(identity.root,'Mechanical-Projects',spec.id+'-'+(stage==='initial'?'initial':'edited')+'.i3d-model.json'),'utf8');
      s=live(runtime.reopen(source));assert.equal(s.session.save(),source);
      const want=assertMechanicalSource(s.history,definition),witness=materialWitness(definition);
      const archiveSha256=write(prefix+'.i3d-model.json',source),witnessSha256=write(prefix+'.witness.txt',witness.text);
      const start=performance.now();
      const result=await s.session.evaluate({url:host.url,token:host.token,targetBodyId:'body.part',
        requestId:'windows.package.'+prefix,exportStep:true,requiredBackend:'OCCT-cxx-8.0.1',deadlineMs:90000});
      assert.equal(result.kind,'experimental_body_evaluated',JSON.stringify(result));
      assert.equal(result.source.archiveSha256,archiveSha256);
      assert.equal(result.result.backend,'OCCT-cxx-8.0.1');
      for(const observed of Object.values(result.result.observed)){
        assert.equal(observed.solidCount,1);assert.equal(observed.shellCount,1);
        for(const key of ['volumeMm3','surfaceAreaMm2'])assert.ok(Math.abs(observed[key]-want[key])<Math.max(1e-7,want[key]*1e-9));
        for(const [key,value]of Object.entries(want.bounds))assert.ok(Math.abs(observed.boundsMm[key]-value)<1e-7);
      }
      const captured=s.session.captureCurrentStepEvidence({targetBodyId:'body.part'});assert.ok(captured);
      assert.equal(captured.archive,source);assert.equal(hash(captured.stepBytes),result.step.sha256);
      assert.equal(s.session.currentStep({targetBodyId:'body.wrong'}),null);
      const stepFile=prefix+'.step';assert.equal(write(stepFile,captured.stepBytes),captured.receipt.step.sha256);
      json(prefix+'.receipt.json',{...captured.receipt,result:result.result,expected:want,sourceCommit:identity.sourceCommit});
      entries.push({id:spec.id,stage,archiveSha256,stepFile,stepSha256:result.step.sha256,
        witnessFile:prefix+'.witness.txt',witnessSha256,expected:want,elapsedMs:performance.now()-start});
      console.log('EXTRACTED_WINDOWS_NATIVE_STEP '+prefix);
    }catch(error){failures.push({id:spec.id,stage,error:String(error?.stack??error)});console.error('EXTRACTED_WINDOWS_NATIVE_FAILURE',prefix,error);}
    finally{s?.session.cancel();}
  }
  assert.equal(failures.length,0);assert.equal(entries.length,30);
  report.nativeCppExecuted=true;report.status='EXTRACTED_WINDOWS_NATIVE_PASS';
}finally{
  await host.close();json('NATIVE-PACKAGE-RESULTS.json',report);
}
console.log('EXTRACTED_WINDOWS_NATIVE_PASS source='+identity.sourceCommit+' original_STEP='+entries.length);
