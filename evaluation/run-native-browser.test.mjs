/** Synthetic process fixtures test launcher custody/cleanup, never native CAD. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createLauncherHandshake,runExtractedNativeBrowser} from './run-native-browser.mjs';

const worker='f'.repeat(64),token='a'.repeat(64),source='1'.repeat(40);
const handshake='[native] LOCAL_WORKER_SHA256='+worker+'\n'+
  '[native] LOCAL_PROVIDER_URL=http://127.0.0.1:4189\n'+
  '[native] LOCAL_PAIRING_TOKEN='+token+'\n'+
  'LOCAL_CAD_WORKBENCH_READY http://127.0.0.1:5173\n';

test('private launcher protocol handles split writes and exact origin/worker identity',()=>{
  const parser=createLauncherHandshake(worker);let result=null;
  for(const char of handshake)result=parser.push(char);
  assert.equal(result.url,'http://127.0.0.1:4189');
  assert.equal(result.token,token);assert.equal(result.worker,worker);assert.equal(result.ready,true);
});

test('wrong host, credential, worker, workbench origin and changed pairing fail closed',()=>{
  for(const bad of [
    handshake.replace('http://127.0.0.1:4189','https://example.invalid:4189'),
    handshake.replace('http://127.0.0.1:4189','http://127.0.0.1:4189/?token='+token),
    handshake.replace(token,'short'),handshake.replace(worker,'e'.repeat(64)),
    handshake.replace('5173','4178'),handshake+'[native] LOCAL_PAIRING_TOKEN='+'b'.repeat(64)+'\n',
  ])assert.throws(()=>createLauncherHandshake(worker).push(bad),error=>{
    assert.equal(error.message.includes(token),false);return true;
  });
  assert.throws(()=>createLauncherHandshake(worker).push('x'.repeat(65537)),/bound/);
});

async function fixture(mode){
  const home=await mkdtemp(join(tmpdir(),'intuit3d-launcher-fixture-')),root=join(home,'sealed package');
  await mkdir(join(root,'evaluation'),{recursive:true});
  await mkdir(join(root,'apps/web/scripts'),{recursive:true});
  await writeFile(join(root,'evaluation/fixture-server.mjs'),`
    import {createServer} from 'node:http';
    import {writeFileSync} from 'node:fs';
    const server=createServer((q,r)=>r.end('synthetic process fixture only'));
    server.listen(0,'127.0.0.1',()=>writeFileSync('fixture-server.json',JSON.stringify({port:server.address().port})));
    process.on('SIGTERM',()=>{});
  `);
  await writeFile(join(root,'evaluation/launch-native.mjs'),`
    import {spawn} from 'node:child_process';
    import {existsSync} from 'node:fs';
    import {setTimeout as pause} from 'node:timers/promises';
    if(process.env.INTUIT3D_WEB_ORIGIN!=='http://127.0.0.1:5173')throw Error('wrong origin');
    if(process.env.INTUIT3D_NATIVE_HOST_SCRIPT||process.env.INTUIT3D_NATIVE_TOKEN||process.env.INTUIT3D_MECHANICAL_ORIGIN)throw Error('ambient provider override survived');
    spawn(process.execPath,['evaluation/fixture-server.mjs'],{stdio:'ignore'});
    while(!existsSync('fixture-server.json'))await pause(20);
    const output=${JSON.stringify(handshake)};
    process.stdout.write(output.slice(0,123));setTimeout(()=>process.stdout.write(output.slice(123)),20);
    setInterval(()=>{},1000);
  `);
  await writeFile(join(root,'apps/web/scripts/mechanical-workbench-smoke.mjs'),`
    import assert from 'node:assert/strict';
    import {mkdirSync,writeFileSync} from 'node:fs';
    import {join} from 'node:path';
    import {createHash} from 'node:crypto';
    assert.equal(process.env.INTUIT3D_MECHANICAL_ORIGIN,'http://127.0.0.1:5173');
    assert.equal(process.env.INTUIT3D_NATIVE_URL,'http://127.0.0.1:4189');
    assert.equal(process.env.INTUIT3D_NATIVE_TOKEN,${JSON.stringify(token)});
    assert.equal(process.env.INTUIT3D_SOURCE_COMMIT,${JSON.stringify(source)});
    const output=process.env.INTUIT3D_MECHANICAL_ARTIFACTS;
    if(${JSON.stringify(mode)}==='timeout'){setInterval(()=>{},1000);}
    else {
      mkdirSync(join(output,'downloads'));
      const bytes=Buffer.from('SYNTHETIC PROCESS FIXTURE, NOT STEP OR NATIVE CAD');
      writeFileSync(join(output,'downloads/fixture.zip'),bytes);
      writeFileSync(join(output,'report.json'),JSON.stringify({status:'PASS',nativeGeometryExecuted:true,
        source:${JSON.stringify(mode==='wrong-source'?'2'.repeat(40):source)},
        nativeEvidence:{file:'fixture.zip',sha256:createHash('sha256').update(bytes).digest('hex'),bytes:bytes.length}}));
      // Deliberately split a fake credential across writes to exercise redaction.
      process.stdout.write('fixture diagnostic '+process.env.INTUIT3D_NATIVE_TOKEN.slice(0,17));
      setTimeout(()=>process.stdout.write(process.env.INTUIT3D_NATIVE_TOKEN.slice(17)+'\\n'),20);
    }
  `);
  return {home,root,output:join(home,'evidence'),identity:{root,node:process.execPath,sourceCommit:source,
    env:{...process.env,INTUIT3D_OCCT8_WORKER_SHA256:worker,INTUIT3D_NATIVE_HOST_SCRIPT:'ambient-wrong-host',
      INTUIT3D_NATIVE_TOKEN:'ambient-wrong-token',INTUIT3D_MECHANICAL_ORIGIN:'http://127.0.0.1:9999'}}};
}

async function assertStopped(f){
  const {port}=JSON.parse(await readFile(join(f.root,'fixture-server.json'),'utf8'));
  await assert.rejects(fetch('http://127.0.0.1:'+port,{signal:AbortSignal.timeout(1500)}));
}

test('synthetic subprocess campaign uses actual launcher path, private env and cleans descendants',async()=>{
  const f=await fixture('pass'),logs=[];
  try{
    const result=await runExtractedNativeBrowser({...f,browserExecutable:process.execPath,logger:line=>logs.push(line),startupTimeoutMs:10000,browserTimeoutMs:10000});
    assert.equal(result.status,'PASS');assert.equal(result.separateProviderStarted,false);
    assert.equal(result.origin,'http://127.0.0.1:5173');
    assert.equal(logs.join('\n').includes(token),false);assert.match(logs.join('\n'),/\[redacted\]/);
    const record=await readFile(join(f.output,'launcher-browser.json'),'utf8');
    assert.equal(record.includes(token),false);
    await assertStopped(f);
    await assert.rejects(runExtractedNativeBrowser({...f,browserExecutable:process.execPath}),/EEXIST/);
  }finally{await rm(f.home,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
});

test('source mismatch and browser timeout refuse and close the launcher descendants',async()=>{
  for(const mode of ['wrong-source','timeout']){
    const f=await fixture(mode);
    try{
      await assert.rejects(runExtractedNativeBrowser({...f,browserExecutable:process.execPath,logger:()=>{},
        startupTimeoutMs:10000,browserTimeoutMs:mode==='timeout'?400:10000}),
        mode==='timeout'?/Timed out/:/source-matched/);
      await assertStopped(f);
      const record=JSON.parse(await readFile(join(f.output,'launcher-browser.json'),'utf8'));
      assert.equal(record.status,'FAILED');assert.equal(JSON.stringify(record).includes(token),false);
    }finally{await rm(f.home,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
  }
});

test('interruption at launcher readiness closes both process trees without exposing credentials',async()=>{
  const f=await fixture('timeout'),controller=new AbortController();
  try{
    await assert.rejects(runExtractedNativeBrowser({...f,browserExecutable:process.execPath,
      signal:controller.signal,startupTimeoutMs:10000,
      logger:line=>{assert.equal(line.includes(token),false);if(line.startsWith('EXTRACTED_NATIVE_LAUNCHER_READY'))controller.abort();}}),/interrupted/);
    await assertStopped(f);
    const record=JSON.parse(await readFile(join(f.output,'launcher-browser.json'),'utf8'));
    assert.equal(record.status,'FAILED');assert.equal(JSON.stringify(record).includes(token),false);
  }finally{await rm(f.home,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
});
