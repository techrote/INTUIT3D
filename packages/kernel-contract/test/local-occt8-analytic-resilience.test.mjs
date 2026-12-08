/** POSIX process recovery with real pinned geometry; injected wrappers only hold or crash. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,stat,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {performance} from 'node:perf_hooks';
import {counterboreRequest} from './analytic-profile-fixtures.mjs';
import {runPinnedOcct8AnalyticProfile} from '../src/local-occt8-analytic-profile-provider.mjs';

const worker=process.env.INTUIT3D_OCCT8_WORKER;
const retained=process.env.INTUIT3D_ANALYTIC_RESILIENCE_EVIDENCE;
const exists=path=>stat(path).then(()=>true,()=>false);
const digest=data=>createHash('sha256').update(data).digest('hex');
async function ready(path){
 const deadline=performance.now()+5000;
 while(performance.now()<deadline){
  try{return JSON.parse(await readFile(path,'utf8'));}catch(error){if(error.code!=='ENOENT'&&!(error instanceof SyntaxError))throw error;}
  await delay(10);
 }
 throw new Error('instrumented native worker never reached its physical STEP checkpoint');
}

test('real analytic STEP is withheld on repeated cancellation, timeout and stale revision; native recovers after crashes',
 {skip:!worker||process.platform==='win32',timeout:120000},async()=>{
 const folder=retained?resolve(retained):await mkdtemp(join(tmpdir(),'intuit3d-v7-resilience-'));
 if(retained)await mkdir(folder,{recursive:false});
 const report={format:'intuit3d.analytic-native-resilience',version:1,platform:process.platform,
  workerSha256:digest(await readFile(worker)),authority:'real-native-execution-with-explicit-process-fault-injection',cases:[]};
 const q=counterboreRequest({exportStep:true});
 const crash=join(folder,'crash-worker.py');
 await writeFile(crash,'#!/usr/bin/env python3\nimport os\nos._exit(86)\n',{mode:0o700});
 try{
  for(let cycle=0;cycle<3;cycle++){
   q.revision++;q.requestId='recovery.'+cycle;
   const crashedPath=join(folder,'must-not-exist-crash-'+cycle+'.step');
   const crashed=await runPinnedOcct8AnalyticProfile(q,{workerExecutable:crash,
    readCurrentRevision:()=>q.revision,stepOutput:crashedPath});
   assert.equal(crashed.code,'worker_crash');assert.equal(crashed.artifact,null);assert.equal(await exists(crashedPath),false);
   report.cases.push({cycle,fault:'worker_exit_86',code:crashed.code});

   for(const fault of ['cancelled','timeout','stale_revision']){
    const stem=cycle+'-'+fault,marker=join(folder,stem+'.ready.json'),release=join(folder,stem+'.release');
    const wrapper=join(folder,stem+'.worker.py'),output=join(folder,'must-not-exist-'+stem+'.step');
    // Produce genuine geometry first, then hold the completed child at the
    // supervisor boundary. This deterministically tests custody of existing
    // exact STEP bytes while the overall evaluation is still pending.
    await writeFile(wrapper,'#!/usr/bin/env python3\nimport json,os,pathlib,subprocess,sys,time\n'+
     'r=subprocess.run(['+JSON.stringify(resolve(worker))+',*sys.argv[1:]])\n'+
     'pathlib.Path('+JSON.stringify(marker)+').write_text(json.dumps({"returncode":r.returncode,"privateStep":sys.argv[3],"cwd":os.getcwd()}))\n'+
     'while not pathlib.Path('+JSON.stringify(release)+').exists(): time.sleep(.01)\n'+
     'sys.exit(r.returncode)\n',{mode:0o700});
    const abort=new AbortController();let revision=q.revision;
    const start=performance.now();
    const pending=runPinnedOcct8AnalyticProfile(q,{workerExecutable:wrapper,
     readCurrentRevision:()=>revision,stepOutput:output,timeoutMs:fault==='timeout'?3000:10000,signal:abort.signal});
    let held;
    try{
     held=await ready(marker);assert.equal(held.returncode,0,'actual pinned worker must finish valid geometry');
     const original=await readFile(held.privateStep);assert.ok(original.includes(Buffer.from('ISO-10303-21;')));
     assert.equal(await exists(output),false,'private STEP may not publish while receipt is pending');
     if(fault==='cancelled')abort.abort();
     if(fault==='stale_revision'){revision++;await writeFile(release,'release');}
     const result=await pending;
     assert.equal(result.code,fault,JSON.stringify(result));assert.equal(result.artifact,null);
     assert.equal(await exists(output),false);assert.equal(await exists(held.privateStep),false);
     assert.equal(await exists(held.cwd),false,'native temporary work directory must be removed');
     report.cases.push({cycle,fault,code:result.code,privateGeometryProduced:true,
      originalStepSha256:digest(original),elapsedMs:performance.now()-start,temporaryWorkRemoved:true});
    }finally{abort.abort();await pending;}
   }

   const output=join(folder,'recovered-'+cycle+'.step'),start=performance.now();
   const recovered=await runPinnedOcct8AnalyticProfile(q,{workerExecutable:worker,
    readCurrentRevision:()=>q.revision,stepOutput:output});
   assert.equal(recovered.kind,'experimental_report',JSON.stringify(recovered));
   assert.equal(recovered.revision,q.revision);assert.equal(recovered.observed.source.solidCount,1);
   assert.equal(digest(await readFile(output)),recovered.artifact.sha256);
   report.cases.push({cycle,fault:'none',code:'recovered',stepSha256:recovered.artifact.sha256,
    elapsedMs:performance.now()-start,source:recovered.observed.source,stepReadback:recovered.observed.stepReadback});
  }
  report.status='PASS';
 }catch(error){report.status='FAIL';report.error=String(error);throw error;}
 finally{
  if(retained)await writeFile(join(folder,'qualification.json'),JSON.stringify(report,null,2)+'\n');
  else await rm(folder,{recursive:true,force:true});
 }
});
