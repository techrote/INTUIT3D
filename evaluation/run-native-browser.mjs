#!/usr/bin/env node
/** Exercise the extracted package's actual persistent launcher, not another server.
 * Credentials travel from the launcher's private pipe to the browser child's env.
 * The existing mechanical campaign uses real input and the launched pinned host.
 */
import {spawn,spawnSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join,resolve,relative,isAbsolute,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {setTimeout as pause} from 'node:timers/promises';
import {nativePackageEnvironment} from './launch-native.mjs';

const origin='http://127.0.0.1:5173';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const ensure=(ok,message)=>{if(!ok)throw Error(message);};

/** Bounded private protocol reader. Never include received values in diagnostics. */
export function createLauncherHandshake(expectedWorkerSha256){
  ensure(/^[a-f0-9]{64}$/.test(expectedWorkerSha256),'Missing expected pinned worker identity');
  let buffer='',received=0;
  const fields={url:'',token:'',worker:'',ready:false};
  const assign=(name,value)=>{
    ensure(!fields[name]||fields[name]===value,'Launcher changed its '+name+' during startup');
    fields[name]=value;
  };
  return {
    push(chunk){
      buffer+=String(chunk);received+=Buffer.byteLength(chunk);
      ensure(received<=256*1024&&buffer.length<=64*1024,'Launcher output exceeded the startup bound');
      let end;
      while((end=buffer.indexOf('\n'))!==-1){
        const line=buffer.slice(0,end).trim().replace(/^\[native\]\s*/, '');
        buffer=buffer.slice(end+1);
        if(line.startsWith('LOCAL_PROVIDER_URL=')){
          const value=line.slice(19);let parsed;
          try{parsed=new URL(value);}catch{throw Error('Launcher returned an invalid provider endpoint');}
          ensure(parsed.protocol==='http:'&&parsed.hostname==='127.0.0.1'&&parsed.port&&
            !parsed.username&&!parsed.password&&!parsed.search&&!parsed.hash&&parsed.pathname==='/',
            'Launcher returned a non-loopback or decorated provider endpoint');
          assign('url',value);
        }else if(line.startsWith('LOCAL_PAIRING_TOKEN=')){
          const value=line.slice(20);
          ensure(/^[a-f0-9]{64}$/.test(value),'Launcher returned an invalid pairing credential');
          assign('token',value);
        }else if(line.startsWith('LOCAL_WORKER_SHA256=')){
          const value=line.slice(20);
          ensure(value===expectedWorkerSha256,'Launcher worker differs from the verified package');
          assign('worker',value);
        }else if(line.startsWith('LOCAL_CAD_WORKBENCH_READY ')){
          ensure(line==='LOCAL_CAD_WORKBENCH_READY '+origin,'Launcher opened an unexpected workbench origin');
          fields.ready=true;
        }
      }
      return fields.ready&&fields.url&&fields.token&&fields.worker
        ?Object.freeze({...fields}):null;
    },
  };
}

function completion(child){
  return new Promise(resolve=>{
    child.once('error',error=>resolve({code:null,signal:null,error:error.message}));
    child.once('exit',(code,signal)=>resolve({code,signal}));
  });
}

function bounded(promise,ms,label,signal){
  return new Promise((resolve,reject)=>{
    const finish=(fn,value)=>{clearTimeout(timer);signal?.removeEventListener('abort',abort);fn(value);};
    const abort=()=>finish(reject,Error('Extracted browser campaign interrupted'));
    const timer=setTimeout(()=>finish(reject,Error('Timed out: '+label)),ms);
    promise.then(value=>finish(resolve,value),error=>finish(reject,error));
    if(signal?.aborted){abort();return;}
    signal?.addEventListener('abort',abort,{once:true});
  });
}

async function stopTree(child){
  if(!child?.pid)return 'not_started';
  if(process.platform==='win32'){
    if(child.exitCode!==null||child.signalCode!==null)return 'already_exited';
    const result=spawnSync('taskkill',['/PID',String(child.pid),'/T','/F'],
      {stdio:'ignore',windowsHide:true,timeout:5000});
    if(result.status!==0)try{child.kill('SIGKILL');}catch{}
  }else{
    // Detached groups also cover grandchildren if their parent exits first.
    try{process.kill(-child.pid,'SIGTERM');}catch{}
    for(let i=0;i<20&&child.exitCode===null&&child.signalCode===null;i++)await pause(100);
    try{process.kill(-child.pid,'SIGKILL');}catch{}
  }
  for(let i=0;i<30&&child.exitCode===null&&child.signalCode===null;i++)await pause(100);
  ensure(child.exitCode!==null||child.signalCode!==null,'A launched child did not terminate within the cleanup bound');
  child.stdout?.destroy();child.stderr?.destroy();
  return 'terminated_tree';
}

/** The public entrypoint supplies an identity already checked by the package guard. */
export async function runExtractedNativeBrowser({identity,browserExecutable,output,signal,
  logger=console.log,startupTimeoutMs=90000,browserTimeoutMs=300000}){
  const target=resolve(output),location=relative(identity.root,target);
  ensure(location.startsWith('..'+sep)||location==='..'||isAbsolute(location),
    'Browser evidence must be outside the sealed package');
  await mkdir(target,{recursive:false}); // An old PASS cannot satisfy this run.
  const record={format:'intuit3d.extracted-native-launcher-browser/v1',status:'FAILED',
    source:identity.sourceCommit,origin,launcher:'evaluation/launch-native.mjs',
    applicationServer:'launcher source Vite on 5173',separateProviderStarted:false,
    workerSha256:identity.env.INTUIT3D_OCCT8_WORKER_SHA256,
    pairingTokenPersisted:false,ownerHardwareQualified:false};
  let launcher,browser,credential='',privateError='';
  const redact=value=>String(value).replace(/LOCAL_PAIRING_TOKEN=[^\r\n]*/g,'LOCAL_PAIRING_TOKEN=[redacted]')
    .split(credential||'\0').join(credential?'[redacted]':'\0');
  const environment={...identity.env,INTUIT3D_WEB_ORIGIN:origin};
  for(const name of ['INTUIT3D_MECHANICAL_ORIGIN','INTUIT3D_NATIVE_URL','INTUIT3D_NATIVE_TOKEN',
    'INTUIT3D_NATIVE_HOST_SCRIPT'])delete environment[name];
  try{
    const parser=createLauncherHandshake(record.workerSha256);
    launcher=spawn(identity.node,[join(identity.root,record.launcher)],{
      cwd:identity.root,env:environment,stdio:['ignore','pipe','pipe'],
      windowsHide:true,detached:process.platform!=='win32'});
    const launcherDone=completion(launcher);
    const pair=new Promise((resolve,reject)=>{
      launcher.stdout.on('data',chunk=>{try{const ready=parser.push(chunk);if(ready)resolve(ready);}catch(error){reject(error);}});
      // Startup output is private. Even error text is stripped of credential-like
      // hex strings before becoming a diagnostic, including before pairing.
      launcher.stderr.on('data',chunk=>{privateError=(privateError+String(chunk)).slice(-8000);});
    });
    const ready=await bounded(Promise.race([pair,launcherDone.then(result=>{
      throw Error('Packaged launcher exited before readiness (code '+result.code+'): '+
        privateError.replace(/[a-f0-9]{64}/gi,'[digest-or-credential redacted]'));
    })]),startupTimeoutMs,'actual packaged launcher',signal);
    credential=ready.token;
    logger('EXTRACTED_NATIVE_LAUNCHER_READY '+origin+' source='+identity.sourceCommit);
    browser=spawn(identity.node,[join(identity.root,'apps/web/scripts/mechanical-workbench-smoke.mjs')],{
      cwd:identity.root,stdio:['ignore','pipe','pipe'],windowsHide:true,detached:process.platform!=='win32',
      env:{...environment,INTUIT3D_MECHANICAL_ORIGIN:origin,INTUIT3D_NATIVE_URL:ready.url,
        INTUIT3D_NATIVE_TOKEN:credential,INTUIT3D_MECHANICAL_ARTIFACTS:target,
        INTUIT3D_BROWSER_EXECUTABLE:browserExecutable,INTUIT3D_SOURCE_COMMIT:identity.sourceCommit}});
    // Forward complete, redacted lines only: a credential split across writes
    // must not slip past redaction. No launcher raw stdout/stderr is persisted.
    for(const stream of [browser.stdout,browser.stderr]){
      let buffer='';
      stream.on('data',chunk=>{
        buffer+=String(chunk);let end;
        while((end=buffer.indexOf('\n'))!==-1){logger(redact(buffer.slice(0,end)));buffer=buffer.slice(end+1);}
        if(buffer.length>64*1024)buffer='[oversized browser diagnostic omitted]';
      });
      stream.on('end',()=>{if(buffer)logger(redact(buffer));});
    }
    const result=await bounded(Promise.race([completion(browser),launcherDone.then(result=>{
      throw Error('Packaged launcher stopped during browser qualification (code '+result.code+')');
    })]),browserTimeoutMs,'mechanical authoring on the actual launcher',signal);
    record.browserExitCode=result.code;
    ensure(result.code===0,'Actual extracted-launcher browser campaign failed');
    const report=JSON.parse(await readFile(join(target,'report.json'),'utf8'));
    ensure(report.status==='PASS'&&report.nativeGeometryExecuted===true&&
      report.source===identity.sourceCommit&&report.nativeEvidence?.sha256,
      'Browser did not return source-matched native evidence');
    ensure(typeof report.nativeEvidence.file==='string'&&/^[A-Za-z0-9_.-]+\.zip$/.test(report.nativeEvidence.file),
      'Browser returned an unsafe evidence filename');
    const bytes=await readFile(join(target,'downloads',report.nativeEvidence.file));
    ensure(sha(bytes)===report.nativeEvidence.sha256&&bytes.length===report.nativeEvidence.bytes,
      'Original browser STEP evidence bytes differ from its report');
    record.nativeEvidence=report.nativeEvidence;record.status='PASS';
  }catch(error){
    record.failure=redact(error instanceof Error?error.message:error);
  }finally{
    record.cleanup={};
    for(const [name,child]of [['browser',browser],['launcher',launcher]]){
      try{record.cleanup[name]=await stopTree(child);}
      catch(error){record.status='FAILED';record.cleanup[name]=redact(error.message);}
    }
    await writeFile(join(target,'launcher-browser.json'),JSON.stringify(record,null,2)+'\n',{flag:'wx'});
  }
  ensure(record.status==='PASS',record.failure||'Extracted launcher child cleanup failed');
  logger('EXTRACTED_NATIVE_LAUNCHER_BROWSER_PASS '+JSON.stringify(record));
  return record;
}

async function main(){
  ensure(process.argv.length===3,'Provide a new external browser evidence directory');
  const identity=nativePackageEnvironment();
  const chrome=[process.env.INTUIT3D_BROWSER_EXECUTABLE,
    join(process.env.ProgramFiles||'C:\\Program Files','Google/Chrome/Application/chrome.exe'),
    join(process.env['ProgramFiles(x86)']||'C:\\Program Files (x86)','Google/Chrome/Application/chrome.exe'),
  ].find(path=>path&&existsSync(path));
  ensure(chrome,'Actual Windows Chrome is unavailable; browser qualification not executed');
  const controller=new AbortController();
  for(const name of ['SIGINT','SIGTERM'])process.once(name,()=>controller.abort());
  await runExtractedNativeBrowser({identity,browserExecutable:chrome,output:process.argv[2],signal:controller.signal});
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))
  main().catch(error=>{console.error('EXTRACTED_NATIVE_LAUNCHER_BROWSER_FAILED '+error.message);process.exitCode=1;});
