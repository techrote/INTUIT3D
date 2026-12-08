/** Actual pinned child observation and recovery; Windows claims require a Windows run. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,mkdir,writeFile,readFile,stat,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,dirname,basename} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {performance} from 'node:perf_hooks';
import {counterboreRequest} from './analytic-profile-fixtures.mjs';
import {runPinnedOcct8AnalyticProfile} from '../src/local-occt8-analytic-profile-provider.mjs';

const root=fileURLToPath(new URL('../../..',import.meta.url));
const observer=join(root,'native/tests/native_process_observer.py');
const worker=process.env.INTUIT3D_OCCT8_WORKER;
const retained=process.env.INTUIT3D_NATIVE_PROCESS_EVIDENCE;
const python=process.env.PYTHON || (process.platform==='win32'?'python':'python3');
const execute=promisify(execFile);
const exists=path=>stat(path).then(()=>true,()=>false);
const digest=data=>createHash('sha256').update(data).digest('hex');

function substantialRequest(){
 const q=counterboreRequest({exportStep:true});
 const points=[[-200,-200],[200,-200],[200,200],[-200,200]];
 q.profile={profileId:'sketch.recovery-array',thickness:20,
  boundary:points.map((p,i)=>({id:'edge.'+i,kind:'line',start:{x:p[0],y:p[1]},
   end:{x:points[(i+1)%4][0],y:points[(i+1)%4][1]}})),holes:[]};
 for(let y=0;y<8;y++)for(let x=0;x<8;x++)q.profile.holes.push({id:'void.'+x+'.'+y,x:-154+x*44,y:-154+y*44,radiusMm:5});
 q.cuts=[];
 for(let y=0;y<4;y++)for(let x=0;x<4;x++)q.cuts.push({featureId:'pocket.'+x+'.'+y,kind:'circle',x:-132+x*88,y:-132+y*88,radius:8,cutDepthMm:5});
 return q;
}
async function ready(path){
 const deadline=performance.now()+15000;
 while(performance.now()<deadline){
  try{return JSON.parse(await readFile(path,'utf8'));}catch(error){if(error.code!=='ENOENT'&&!(error instanceof SyntaxError))throw error;}
  await delay(10);
 }
 throw new Error('actual pinned worker observation was not produced');
}
async function probe(held,action='probe',waitMs=0){
 const {stdout}=await execute(python,[observer,action,'--pid',String(held.pid),
  '--creation-token',held.creationToken,'--image',resolve(worker),'--wait-ms',String(waitMs)],
  {windowsHide:true,timeout:7000,maxBuffer:65536});
 return JSON.parse(stdout);
}

test('actual pinned worker cancellation, deadline, forced crash and fresh recovery preserve custody and clean processes',
 {skip:!worker||!['linux','win32'].includes(process.platform),timeout:180000},async()=>{
 const folder=retained?resolve(retained):await mkdtemp(join(tmpdir(),'intuit3d-native-processes-'));
 if(retained)await mkdir(folder,{recursive:false});
 const previous=process.env.INTUIT3D_NATIVE_PROCESS_OBSERVATION;
 const report={format:'intuit3d.actual-native-process-recovery',version:1,platform:process.platform,
  workerSha256:digest(await readFile(worker)),authority:'observed_actual_pinned_child_with_explicit_process_fault_injection',
  sourceFiles:{},cases:[],failures:[]};
 for(const name of ['native/process_supervision.py','native/occt8_bridge.py','native/tests/native_process_observer.py',
  'packages/kernel-contract/src/local-plate-provider.mjs','packages/kernel-contract/test/local-occt8-native-processes.test.mjs'])
  report.sourceFiles[name]=digest(await readFile(join(root,name)));
 const q=substantialRequest();await writeFile(join(folder,'bounded-array.request.json'),JSON.stringify(q,null,2)+'\n');
 try{
  // First establish that this substantial request is legitimate exact geometry.
  const baselinePath=join(folder,'bounded-array.step'),start=performance.now();
  const baseline=await runPinnedOcct8AnalyticProfile(q,{workerExecutable:worker,pythonExecutable:python,
   readCurrentRevision:()=>q.revision,stepOutput:baselinePath,timeoutMs:60000});
  assert.equal(baseline.kind,'experimental_report',JSON.stringify(baseline));
  assert.equal(digest(await readFile(baselinePath)),baseline.artifact.sha256);
  report.cases.push({fault:'none',case:'substantial-control',elapsedMs:performance.now()-start,result:baseline});
  for(let cycle=0;cycle<2;cycle++){
   for(const fault of ['cancelled','timeout','worker_crash']){
    const label=cycle+'-'+fault,marker=join(folder,label+'.child.json'),output=join(folder,'must-not-exist-'+label+'.step');
    process.env.INTUIT3D_NATIVE_PROCESS_OBSERVATION=marker;
    q.requestId='native-process.'+label;q.revision++;
    const abort=new AbortController(),started=performance.now();let held;
    const record={cycle,fault,requestId:q.requestId,revision:q.revision};report.cases.push(record);
    const pending=runPinnedOcct8AnalyticProfile(q,{workerExecutable:worker,pythonExecutable:python,nativeSupervisor:observer,
     readCurrentRevision:()=>q.revision,stepOutput:output,timeoutMs:fault==='timeout'?300:30000,signal:abort.signal})
     .catch(error=>({kind:'transport_error',error:String(error)}));
    try{
     held=await ready(marker);record.observation=held;
     assert.equal(held.nativeExecutableSha256,report.workerSha256);
     // The supervisor records the live native process before starting its
     // deadline wait. A second Python startup must not consume that deadline.
     const before=fault==='timeout'?held:await probe(held);record.beforeFault=before;
     assert.equal(fault==='timeout'?before.running:before.ownedProcessRunning,true,
      'fault must follow observation of the actual live pinned C++ process');
     assert.equal(await exists(output),false);
     if(fault==='cancelled')abort.abort();
     if(fault==='worker_crash')record.injectedTermination=await probe(held,'terminate');
     record.result=await pending;
     record.after=await probe(held,'probe',500);
     record.elapsedMs=performance.now()-started;
     record.destinationAbsent=!await exists(output);
     record.nativeDirectoryRemoved=!await exists(held.cwd);
     assert.equal(record.result.code,fault,JSON.stringify(record.result));
     assert.equal(record.result.artifact,null);assert.equal(record.destinationAbsent,true);
     assert.equal(record.after.ownedProcessRunning,false,'actual pinned child survived completion of its cancelled/deadline/crashed job');
     assert.equal(record.nativeDirectoryRemoved,true,'native private directory survived rejected evaluation');
     record.status='PASS';
    }catch(error){record.status='FAIL';record.error=String(error);report.failures.push(label+': '+error);}
    finally{
     abort.abort();await pending;
     if(held){
      // Cleanup follows observation; it cannot turn an observed leak into PASS.
      const state=await probe(held);record.cleanupObservation=state;
      if(state.ownedProcessRunning)record.testCleanup=await probe(held,'terminate');
      if(resolve(held.cwd)===dirname(resolve(held.arguments[1]))&&basename(held.cwd).startsWith('.intuit3d-occt8-')&&
         basename(dirname(held.cwd)).startsWith('intuit3d-local-plate-'))
       await rm(dirname(held.cwd),{recursive:true,force:true,maxRetries:5,retryDelay:100});
     }
    }
   }
   delete process.env.INTUIT3D_NATIVE_PROCESS_OBSERVATION;
   const recovery=counterboreRequest({exportStep:true});recovery.requestId='native-process.recovered.'+cycle;recovery.revision=q.revision+1;
   const output=join(folder,'recovered-'+cycle+'.step');
   const result=await runPinnedOcct8AnalyticProfile(recovery,{workerExecutable:worker,pythonExecutable:python,
    readCurrentRevision:()=>recovery.revision,stepOutput:output,timeoutMs:30000});
   assert.equal(result.kind,'experimental_report',JSON.stringify(result));assert.equal(digest(await readFile(output)),result.artifact.sha256);
   report.cases.push({cycle,fault:'none',case:'fresh-recovery',result});
  }
  assert.equal(digest(await readFile(worker)),report.workerSha256,'native executable changed during qualification');
  report.status=report.failures.length?'FAIL':'PASS';
  assert.deepEqual(report.failures,[]);
 }catch(error){report.status='FAIL';report.error=String(error);throw error;}
 finally{
  if(previous===undefined)delete process.env.INTUIT3D_NATIVE_PROCESS_OBSERVATION;else process.env.INTUIT3D_NATIVE_PROCESS_OBSERVATION=previous;
  if(retained)await writeFile(join(folder,'qualification.json'),JSON.stringify(report,null,2)+'\n');
  else await rm(folder,{recursive:true,force:true,maxRetries:5,retryDelay:100});
 }
});
