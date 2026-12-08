/** Native contract qualification fixtures; these are NOT workbench-authored specimens. */
import {mkdir,readFile,writeFile,stat} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {execFileSync} from 'node:child_process';
import {resolve,join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {runPinnedOcct8AnalyticProfile} from '../src/local-occt8-analytic-profile-provider.mjs';
import {parseOcct8AnalyticProfileRequest,expectedOcct8AnalyticProfileMetrics} from '../src/occt8-analytic-profile-v7.mjs';
const [workerArg,outputArg]=process.argv.slice(2);
if(!workerArg||!outputArg)throw new Error('usage: node pinned-occt8-analytic-profile.mjs /exact/worker /new/evidence-directory');
const worker=resolve(workerArg),output=resolve(outputArg),root=resolve(dirname(fileURLToPath(import.meta.url)),'../../..');
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
await mkdir(output,{recursive:false});
const sourceCommit=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim();
const sourceDirty=execFileSync('git',['status','--porcelain'],{cwd:root,encoding:'utf8'}).trim();
const report={format:'intuit3d.native-analytic-qualification',version:1,status:'RUNNING',sourceCommit,sourceDirty,platform:process.platform,node:process.version,workerSha256:digest(await readFile(worker)),authority:'native-contract-fixtures-not-workbench-authoring',independentInteroperability:false,cases:[],resilience:[],timings:{}};
report.sourceFiles=Object.fromEntries(await Promise.all(['native/occt8/plate_worker.cpp','native/occt8/analytic_profile_v7.hxx','native/occt8/CMakeLists.txt','native/occt8_bridge.py','native/occt8_analytic_contract.py'].map(async path=>[path,digest(await readFile(join(root,path)))])));
const names=['occt8-circular-adaptor','occt8-obround-mount','occt8-stepped-support-voids','occt8-stepped-bearing-collar'];
for(const name of names){
 const base=JSON.parse(await readFile(join(root,'native/examples',name+'.request.json'),'utf8'));
 for(const stage of ['initial','retrospective-depth']){
  const q=structuredClone(base);if(stage!=='initial'){const before=q.profile.thickness;q.profile.thickness+=5;q.revision++;for(const c of q.cuts)if(c.cutDepthMm===before)c.cutDepthMm=q.profile.thickness;}
  parseOcct8AnalyticProfileRequest(q);
  const stem=name+'-'+stage,requestBytes=JSON.stringify(q,null,2)+'\n';await writeFile(join(output,stem+'.request.json'),requestBytes);
  const started=performance.now(),result=await runPinnedOcct8AnalyticProfile(q,{workerExecutable:worker,readCurrentRevision:()=>q.revision,stepOutput:join(output,stem+'.step'),timeoutMs:30000}),elapsedMs=performance.now()-started;
  if(result.kind!=='experimental_report'||!result.artifact)throw new Error(stem+' failed: '+JSON.stringify(result));
  const actual=await readFile(result.artifact.path);if(digest(actual)!==result.artifact.sha256)throw new Error('original STEP bytes digest mismatch');
  await writeFile(join(output,stem+'.receipt.json'),JSON.stringify(result,null,2)+'\n');
  report.cases.push({name,stage,revision:q.revision,requestSha256:digest(requestBytes),stepSha256:digest(actual),stepBytes:actual.length,elapsedMs,expected:expectedOcct8AnalyticProfileMetrics(q),observed:result.observed});
 }
 const request=structuredClone(base);request.exportStep=false;const elapsed=[];
 for(let i=0;i<12;i++){
  request.revision++;request.profile.thickness+=.25;for(const c of request.cuts)if(c.cutDepthMm===request.profile.thickness-.25)c.cutDepthMm=request.profile.thickness;
  const start=performance.now();const result=await runPinnedOcct8AnalyticProfile(request,{workerExecutable:worker,readCurrentRevision:()=>request.revision,timeoutMs:30000});elapsed.push(performance.now()-start);
  if(result.kind!=='experimental_report')throw new Error('repeat native failure '+JSON.stringify(result));
 }
 const sorted=[...elapsed].sort((a,b)=>a-b);report.timings[name]={count:elapsed.length,p50Ms:sorted[Math.floor(sorted.length*.5)],p95Ms:sorted[Math.floor(sorted.length*.95)],minMs:sorted[0],maxMs:sorted.at(-1),samplesMs:elapsed};
}
const q=JSON.parse(await readFile(join(root,'native/examples',names[0]+'.request.json'),'utf8'));
const stalePath=join(output,'must-not-exist-stale.step');let lookups=0;
const stale=await runPinnedOcct8AnalyticProfile(q,{workerExecutable:worker,readCurrentRevision:()=>++lookups===1?q.revision:q.revision+1,stepOutput:stalePath});
if(stale.code!=='stale_revision'||await stat(stalePath).then(()=>true,()=>false))throw new Error('stale native result leaked STEP');
report.resilience.push({case:'superseded_revision',status:'PASS',code:stale.code});
const abort=new AbortController();abort.abort();const cancelled=await runPinnedOcct8AnalyticProfile(q,{workerExecutable:worker,readCurrentRevision:()=>q.revision,stepOutput:join(output,'must-not-exist-cancelled.step'),signal:abort.signal});if(cancelled.code!=='cancelled')throw new Error('cancel did not fence');report.resilience.push({case:'pre_cancelled',status:'PASS',code:cancelled.code});
const existing=join(output,names[0]+'-initial.step'),originalDigest=digest(await readFile(existing));
const duplicate=await runPinnedOcct8AnalyticProfile(q,{workerExecutable:worker,readCurrentRevision:()=>q.revision,stepOutput:existing});
if(duplicate.kind!=='unresolved'||digest(await readFile(existing))!==originalDigest)throw new Error('existing STEP overwritten');report.resilience.push({case:'exclusive_export',status:'PASS',code:duplicate.code});
report.status='NATIVE_EXPERIMENTAL_PASS';await writeFile(join(output,'qualification.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({status:report.status,sourceCommit,workerSha256:report.workerSha256,cases:report.cases.length,resilience:report.resilience,timings:Object.fromEntries(Object.entries(report.timings).map(([n,v])=>[n,{count:v.count,p50Ms:v.p50Ms,p95Ms:v.p95Ms}]))},null,2));
