#!/usr/bin/env node
/** Actual pointer-authored mechanical history → pinned local host → STEP custody.
 * Pairing credentials exist only in private pipes and the browser child's env.
 * The test does not manufacture geometry, bypass pairing or change worker identity.
 */
import {spawn,spawnSync} from 'node:child_process';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {setTimeout as pause} from 'node:timers/promises';

const root=fileURLToPath(new URL('../../../',import.meta.url));
const output=resolve(process.env.INTUIT3D_MECHANICAL_ARTIFACTS||join(root,'apps/web/browser-evidence-mechanical-native'));
const origin=process.env.INTUIT3D_MECHANICAL_ORIGIN||'http://127.0.0.1:4178';
const hostScript=resolve(process.env.INTUIT3D_NATIVE_HOST_SCRIPT||join(root,'tooling/local-pinned-host.mjs'));
const expected=process.env.INTUIT3D_OCCT8_WORKER_SHA256;
const record={format:'intuit3d.mechanical-native-browser-launch/v1',status:'FAILED',
  source:process.env.INTUIT3D_SOURCE_COMMIT||process.env.GITHUB_SHA||spawnSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).stdout?.trim()||null,
  sourceDirty:(()=>{const result=spawnSync('git',['diff','--quiet'],{cwd:root});return result.status===0?false:result.status===1?true:null;})(),expectedWorkerSha256:expected??null,
  pairingTokenPersisted:false,ownerHardwareQualified:false};
let host,browser,token='';
const safeError=error=>String(error instanceof Error?error.message:error)
  .replace(/LOCAL_PAIRING_TOKEN=[^\r\n]*/g,'LOCAL_PAIRING_TOKEN=[redacted]')
  .split(token||'\0').join(token?'[redacted]':'\0');
async function stop(child){
  if(!child||child.exitCode!==null||child.signalCode!==null)return;
  if(process.platform==='win32')spawnSync('taskkill',['/PID',String(child.pid),'/T','/F'],{stdio:'ignore',windowsHide:true,timeout:5000});
  else child.kill('SIGTERM');
  for(let i=0;i<30&&child.exitCode===null&&child.signalCode===null;i++)await pause(100);
  if(child.exitCode===null&&child.signalCode===null)child.kill('SIGKILL');
}
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>{
  record.interrupted=signal;void stop(browser).then(()=>stop(host));
});
try{
  if(!expected||!/^[a-f0-9]{64}$/.test(expected))throw Error('An explicit pinned-worker SHA-256 is required.');
  const web=new URL(origin);
  if(web.protocol!=='http:'||web.hostname!=='127.0.0.1'||web.username||web.password||web.search||web.hash||web.pathname!=='/')
    throw Error('The browser campaign requires an explicit plain loopback origin.');
  record.hostScriptSha256=createHash('sha256').update(await readFile(hostScript)).digest('hex');
  host=spawn(process.execPath,[hostScript],{cwd:root,stdio:['ignore','pipe','pipe'],
    env:{...process.env,INTUIT3D_WEB_ORIGIN:origin}});
  // Never forward host stdout/stderr: the trusted host intentionally prints a
  // pairing token for interactive users, which this wrapper must keep private.
  let input='',hostError='';
  host.stderr.on('data',chunk=>{hostError=(hostError+chunk).slice(-8000);});
  const paired=await new Promise((resolve,reject)=>{
    let url='',worker='';
    const timer=setTimeout(()=>reject(Error('Pinned host did not pair within 20 seconds.')),20000);
    const fail=error=>{clearTimeout(timer);reject(error);};
    host.once('error',fail);
    host.once('exit',code=>fail(Error('Pinned host exited before pairing, code '+code+'. '+safeError(hostError))));
    host.stdout.on('data',chunk=>{
      input+=String(chunk);
      if(input.length>16384){fail(Error('Pinned host startup output exceeded its bound.'));return;}
      let end;
      while((end=input.indexOf('\n'))!==-1){
        const line=input.slice(0,end).trim();input=input.slice(end+1);
        if(line.startsWith('LOCAL_PROVIDER_URL='))url=line.slice('LOCAL_PROVIDER_URL='.length);
        if(line.startsWith('LOCAL_WORKER_SHA256='))worker=line.slice('LOCAL_WORKER_SHA256='.length);
        if(line.startsWith('LOCAL_PAIRING_TOKEN='))token=line.slice('LOCAL_PAIRING_TOKEN='.length);
      }
      if(!url||!worker||!token)return;
      if(worker!==expected||!/^[a-f0-9]{64}$/.test(token)){fail(Error('Pinned host identity or pairing format mismatch.'));return;}
      try{const target=new URL(url);if(target.protocol!=='http:'||target.hostname!=='127.0.0.1'||target.username||target.password||target.search||target.hash)throw Error('Pinned host returned a non-loopback endpoint.');}
      catch(error){fail(error);return;}
      clearTimeout(timer);resolve({url,worker});
    });
  });
  record.observedWorkerSha256=paired.worker;
  console.log('MECHANICAL_NATIVE_BROWSER_HOST_READY workerSha256='+paired.worker);
  browser=spawn(process.execPath,[join(root,'apps/web/scripts/mechanical-workbench-smoke.mjs')],{
    cwd:root,stdio:'inherit',env:{...process.env,INTUIT3D_NATIVE_URL:paired.url,
      INTUIT3D_NATIVE_TOKEN:token,INTUIT3D_MECHANICAL_ARTIFACTS:output},
  });
  const code=await new Promise((resolve,reject)=>{browser.once('error',reject);browser.once('exit',(code,signal)=>resolve(code??(signal?1:0)));});
  record.browserExitCode=code;
  if(code!==0)throw Error('The real mechanical native browser campaign failed; inspect its report and screenshots.');
  const result=JSON.parse(await readFile(join(output,'report.json'),'utf8'));
  if(result.status!=='PASS'||result.nativeGeometryExecuted!==true||!result.nativeEvidence?.sha256)
    throw Error('Browser did not return genuine native STEP evidence custody.');
  record.status='PASS';record.nativeEvidence=result.nativeEvidence;
  console.log('MECHANICAL_NATIVE_BROWSER_PASS '+JSON.stringify(record));
}catch(error){
  record.failure=safeError(error);console.error('MECHANICAL_NATIVE_BROWSER_FAIL '+record.failure);process.exitCode=1;
}finally{
  await stop(browser);await stop(host);token='';
  await mkdir(output,{recursive:true});await writeFile(join(output,'native-launch.json'),JSON.stringify(record,null,2)+'\n');
}
