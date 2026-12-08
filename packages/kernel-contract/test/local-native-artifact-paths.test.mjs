/** Actual pinned STEP custody across canonical aliases; no lexical path guessing. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm,symlink,stat,realpath} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {counterboreRequest} from './analytic-profile-fixtures.mjs';
import {runPinnedOcct8AnalyticProfile} from '../src/local-occt8-analytic-profile-provider.mjs';

const worker=process.env.INTUIT3D_OCCT8_WORKER;
const retained=process.env.INTUIT3D_NATIVE_PATH_EVIDENCE;
const root=fileURLToPath(new URL('../../..',import.meta.url));
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const exists=path=>stat(path).then(()=>true,()=>false);

test('actual staged STEP admits canonical directory aliases and rejects a distinct equal-byte substitute',
 {skip:!worker,timeout:60000},async()=>{
 const folder=retained?resolve(retained):await mkdtemp(join(tmpdir(),'intuit3d-path-custody-'));
 if(retained)await mkdir(folder,{recursive:false});
 const actual=join(folder,'actual-temp'),alias=join(folder,'temp-alias');await mkdir(actual);
 await symlink(actual,alias,process.platform==='win32'?'junction':'dir');
 const envNames=['TMPDIR','TEMP','TMP'],oldEnv=Object.fromEntries(envNames.map(name=>[name,process.env[name]]));
 const report={format:'intuit3d.native-artifact-path-custody',version:1,platform:process.platform,
  workerSha256:digest(await readFile(worker)),cases:[],authority:'actual_native_contract_fixture_with_observed_private_paths'};
 try{
  for(const name of envNames)process.env[name]=alias;
  for(const substitute of [false,true]){
   const name=substitute?'distinct-equal-byte-file':'canonical-alias',observation=join(folder,name+'.paths.json');
   const captured=join(folder,name+'.original.step'),observer=join(folder,name+'.observer.py');
   // Execute the actual pinned bridge, only observe the supplied/reported paths.
   // The negative control substitutes a different existing file with identical
   // original bytes, so a digest-only or basename-only shortcut cannot pass it.
   await writeFile(observer,'import sys,json,pathlib,shutil\n'+
    'sys.path.insert(0,'+JSON.stringify(join(root,'native'))+')\n'+
    'import occt8_bridge\noriginal=occt8_bridge.execute\n'+
    'def observed(*args,**kwargs):\n'+
    ' result=original(*args,**kwargs)\n'+
    ' supplied=sys.argv[sys.argv.index("--step-output")+1]\n'+
    ' if result.get("status")=="validated_exact":\n'+
    '  shutil.copyfile(result["stepPath"],'+JSON.stringify(captured)+')\n'+
    (substitute?'  result["stepPath"]='+JSON.stringify(captured)+'\n':'')+
    ' pathlib.Path('+JSON.stringify(observation)+').write_text(json.dumps({"suppliedPath":supplied,"reportedPath":result.get("stepPath"),"suppliedCanonical":str(pathlib.Path(supplied).resolve()),"reportedCanonical":str(pathlib.Path(result.get("stepPath","")).resolve()),"status":result.get("status")}),encoding="utf-8")\n'+
    ' return result\nocct8_bridge.execute=observed\nraise SystemExit(occt8_bridge.main())\n');
   const request=counterboreRequest({exportStep:true});request.requestId='path.'+name;
   const destination=join(folder,name+'.published.step');
   const result=await runPinnedOcct8AnalyticProfile(request,{workerExecutable:worker,nativeSupervisor:observer,
    readCurrentRevision:()=>request.revision,stepOutput:destination,timeoutMs:30000});
   const paths=JSON.parse(await readFile(observation,'utf8'));
   const record={case:name,paths,result,originalStepSha256:digest(await readFile(captured))};report.cases.push(record);
   assert.equal(paths.status,'validated_exact','genuine pinned worker must have constructed the original STEP');
   if(substitute){
    assert.equal(result.kind,'unresolved');assert.equal(result.reason,'native_step_path_mismatch');
    assert.notEqual(paths.reportedCanonical,paths.suppliedCanonical);assert.equal(await exists(destination),false);
   }else{
    assert.notEqual(paths.suppliedPath,paths.reportedPath,'exercise different raw spellings, not an ordinary path');
    assert.equal(paths.suppliedCanonical,paths.reportedCanonical);
    assert.equal(result.kind,'experimental_report',JSON.stringify(result));
    assert.equal(result.artifact.sha256,record.originalStepSha256);
    assert.equal(await realpath(destination),resolve(destination));
   }
  }
  report.status='PASS';
 }catch(error){report.status='FAIL';report.error=String(error);throw error;}
 finally{
  for(const name of envNames)if(oldEnv[name]===undefined)delete process.env[name];else process.env[name]=oldEnv[name];
  await rm(alias,{recursive:false,force:true});
  if(retained)await writeFile(join(folder,'qualification.json'),JSON.stringify(report,null,2)+'\n');
  else await rm(folder,{recursive:true,force:true});
 }
});
