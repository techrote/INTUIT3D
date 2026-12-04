#!/usr/bin/env node
/**
 * Integration-owned source archive generation and opt-in physical qualification.
 * Source-only mode never contacts a provider or emits STEP. Native mode uses
 * the accepted authenticated loopback bridge and independent non-OCCT probe.
 */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdirSync,readFileSync,writeFileSync,realpathSync,statSync} from 'node:fs';
import {isAbsolute,join,resolve} from 'node:path';
import {specimens,runtime,dependencies,sourceReplay,expected,authorSpecimen,
  editSpecimen,undoRedoSpecimen,reopenSpecimen,assertPlate} from './cad-specimens.mjs';
import {startLocalPinnedOcct8Bridge} from '@intuit3d/workflow-runtime/local-plate-bridge';
import {verifyCurrentLivePlateStep} from '@intuit3d/workflow-runtime/nonocct-step-probe';
import {runPinnedOcct8Plate} from '@intuit3d/kernel-contract/local-occt8-provider';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const write=(dir,file,data)=>{writeFileSync(join(dir,file),data,{flag:'wx'});return hash(data);};
const json=(dir,file,data)=>write(dir,file,JSON.stringify(data,null,2)+'\n');
const name=(spec,stage)=>spec.id+'-'+stage+'.i3d-model.json';
const [mode,raw]=process.argv.slice(2);
if(!['--source-only','--verify','--native'].includes(mode)||!raw||process.argv.length!==4)
  throw Error('Usage: node tooling/cad-specimen-catalogue.mjs --source-only|--verify|--native NEW_OR_EXISTING_DIRECTORY');
const dir=resolve(raw);
function verify(){
  const index=JSON.parse(readFileSync(join(dir,'CATALOGUE.json'),'utf8'));
  assert.equal(index.format,'intuit3d.specimen-catalogue/v1');
  assert.equal(index.evidence,'source_analytic_only');
  assert.equal(index.specimens.length,specimens.length);
  for(const spec of specimens){
    const entry=index.specimens.find(x=>x.id===spec.id);
    assert.ok(entry);
    for(const [stage,edited] of [['initial',false],['edited',true]]){
      const filename=name(spec,stage),bytes=readFileSync(join(dir,filename));
      assert.equal(entry[stage].file,filename);
      assert.equal(hash(bytes),entry[stage].sha256);
      assert.deepEqual(entry[stage].expected,expected(spec,edited));
      const s=reopenSpecimen(bytes.toString('utf8'),spec,edited);
      s.session.cancel();
    }
  }
  console.log('CAD_SPECIMEN_ARCHIVES_VERIFIED source_analytic_only count='+specimens.length*2);
}
function generate(){
  mkdirSync(dir);
  const entries=[];
  for(const spec of specimens){
    const r=sourceReplay(spec),entry={id:spec.id};
    for(const [stage,source,want] of [['initial',r.initial,r.expectedInitial],['edited',r.edited,r.expectedEdited]]){
      const file=name(spec,stage);
      entry[stage]={file,sha256:write(dir,file,source),expected:want};
    }
    entries.push(entry);
  }
  json(dir,'CATALOGUE.json',{format:'intuit3d.specimen-catalogue/v1',
    evidence:'source_analytic_only',specimens:entries});
  verify();
}
function pinned(path,sha,label){
  assert.ok(path&&isAbsolute(path)&&/^[a-f0-9]{64}$/.test(sha??''),label+' requires absolute path and expected lowercase SHA-256');
  assert.equal(realpathSync(path),path,label+' requires canonical path');
  const st=statSync(path);
  assert.ok(st.isFile()&&(st.mode&0o111)!==0,label+' must be an executable regular file');
  assert.equal(hash(readFileSync(path)),sha,label+' SHA-256 mismatch');
  return path;
}
async function native(){
  assert.equal(process.platform,'linux','Windows native OCCT is not qualified by this runner');
  const workerSha=process.env.INTUIT3D_OCCT8_WORKER_SHA256,probeSha=process.env.INTUIT3D_ANVIL_PROBE_SHA256;
  const worker=pinned(process.env.INTUIT3D_OCCT8_WORKER,workerSha,'OCCT8');
  const probe=pinned(process.env.INTUIT3D_ANVIL_STEP_PROBE,probeSha,'AnvilCAD');
  const sourceCommit=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
  assert.match(sourceCommit,/^[a-f0-9]{40}$/);
  assert.equal(execFileSync('git',['status','--porcelain','--untracked-files=no'],{encoding:'utf8'}).trim(),'',
    'native evidence requires a clean tracked checkout');
  mkdirSync(dir);
  json(dir,'RUN.json',{format:'intuit3d.native-specimen-run/v1',sourceCommit,
    workerSha256:workerSha,probeSha256:probeSha,node:process.version,platform:process.platform,
    arch:process.arch,scope:'single-body rectangular through-bore specimens only'});
  const host=await startLocalPinnedOcct8Bridge({runtime,...dependencies,
    workerExecutable:worker,runPinnedOcct8Plate,port:0,timeoutMs:120000});
  const failures=[],passed=[];
  async function capture(s,spec,stage,edited){
    const prefix=spec.id+'-'+stage;
    const source=s.session.save();
    const archiveSha256=write(dir,prefix+'.i3d-model.json',source);
    const nativeStarted=performance.now();
    const out=await s.session.evaluate({url:host.url,token:host.token,
      requestId:'specimen.'+prefix,exportStep:true,requiredBackend:'OCCT-cxx-8.0.1',deadlineMs:120000});
    assert.equal(out.kind,'experimental_plate_evaluated',JSON.stringify(out.kind==='unresolved'?out:{kind:out.kind}));
    assert.equal(out.result.backend,'OCCT-cxx-8.0.1');
    assert.equal(out.result.occtVersion,'8.0.1');
    assert.equal(out.exactAuthority,false);
    assert.equal(out.independentInteroperability,false);
    assert.equal(out.source.archiveSha256,archiveSha256);
    assert.equal(s.session.save(),source);
    assert.ok(out.step);
    assert.equal(s.session.currentStep()?.sha256,out.step.sha256);
    assert.equal(out.step.verification,'occt8_part21_plate_subset');
    assert.equal(write(dir,prefix+'.step',out.step.bytes),out.step.sha256);
    const want=assertPlate(out.result.intendedPlate,spec,edited);
    const volume=out.result.observed.source.volumeMm3;
    assert.ok(Number.isFinite(volume)&&Math.abs(volume-want.volumeMm3)<=Math.max(1e-7,want.volumeMm3*1e-9));
    const nativeElapsedMs=performance.now()-nativeStarted;
    const independentStarted=performance.now();
    const independent=await verifyCurrentLivePlateStep({session:s.session,evaluation:out,
      probeExecutable:probe,expectedProbeSha256:probeSha});
    json(dir,prefix+'.receipt.json',{sourceCommit,archiveSha256,stepSha256:out.step.sha256,
      backend:out.result.backend,expected:want,observedVolumeMm3:volume,
      nativePart21Audit:out.result.part21Audit,independent,
      timing:{nativeAndCustodyMs:nativeElapsedMs,independentImportMs:performance.now()-independentStarted},
      exactAuthority:false,generalInteroperabilityClaim:false});
    return out.step.sha256;
  }
  try{
    for(const spec of specimens){
      let s,reopened;
      try{
        const authored=authorSpecimen(spec);s=authored.s;
        const first=await capture(s,spec,'initial',false);
        editSpecimen(s,spec,authored.selection);
        const second=await capture(s,spec,'edited',true);
        assert.notEqual(first,second);
        const editedArchive=s.session.save();
        undoRedoSpecimen(s,spec);
        // Reopen the original on-disk edited archive, not an in-memory substitute.
        const disk=readFileSync(join(dir,name(spec,'edited')),'utf8');
        assert.equal(disk,editedArchive);
        reopened=reopenSpecimen(disk,spec,true);
        await capture(reopened,spec,'reopened',true);
        passed.push(spec.id);
      }catch(error){
        failures.push({id:spec.id,error:String(error?.message??error)});
        console.error('CAD_SPECIMEN_FAILED',spec.id,error);
      }finally{reopened?.session.cancel();s?.session.cancel();}
    }
  }finally{await host.close();}
  json(dir,'RESULTS.json',{sourceCommit,workerSha256:workerSha,probeSha256:probeSha,passed,failures});
  assert.equal(failures.length,0,'one or more physical specimens failed; retain evidence directory');
  assert.equal(passed.length,specimens.length);
}
if(mode==='--source-only')generate();
else if(mode==='--verify')verify();
else await native();
