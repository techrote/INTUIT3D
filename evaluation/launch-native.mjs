#!/usr/bin/env node
/** Offline Windows launcher: verify packaged runtime identities before pairing. */
import {createHash} from 'node:crypto';
import {readFileSync,realpathSync,readdirSync,lstatSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn,spawnSync} from 'node:child_process';
import {verifyWindowsNativeManifest,assertWindowsX64Image} from '../tooling/windows-native-identity.mjs';
const root=realpathSync(resolve(dirname(fileURLToPath(import.meta.url)),'..'));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const ensure=(ok,message)=>{if(!ok)throw Error('Portable native launch: '+message);};

function checkedPackageFile(packageRoot,seal,name){
  const expected=seal.files?.[name];ensure(expected&&/^[a-f0-9]{64}$/.test(expected.sha256),'unsealed file '+name);
  const bytes=readFileSync(join(packageRoot,name));ensure(hash(bytes)===expected.sha256,'packaged file changed: '+name);return bytes;
}

/** Content-only guard, also testable without claiming Windows native execution. */
export function verifyPackagedApplicationFiles(packageRoot,seal){
  const names=Object.keys(seal.files??{}).filter(name=>name.startsWith('apps/'));
  // The first launch still has copied node_modules/@intuit3d workspaces. Verify
  // the actual application that link-workspaces will make those aliases use,
  // including Vite configuration and scripts outside src/ and dist/.
  for(const required of ['apps/web/package.json','apps/web/index.html','apps/web/vite.config.ts',
    'apps/web/scripts/local-native-host.mjs','apps/web/scripts/mechanical-workbench-smoke.mjs'])
    ensure(names.includes(required),'unsealed application entry '+required);
  for(const name of names){
    ensure(!name.includes('\\')&&name.split('/').every(part=>part&&part!=='.'&&part!=='..'),'unsafe application path');
    checkedPackageFile(packageRoot,seal,name);
  }
  return {checkedFiles:names.length};
}

export function nativePackageEnvironment(){
  ensure(process.platform==='win32'&&process.arch==='x64','requires Windows x64; no cross-platform qualification implied');
  const seal=JSON.parse(readFileSync(join(root,'EVALUATION-MANIFEST.json'),'utf8'));
  ensure(seal.schema==='intuit3d-evaluation-bundle/v1'&&/^[a-f0-9]{40}$/.test(seal.source?.commit||''),'missing exact source seal');
  const checked=name=>checkedPackageFile(root,seal,name);
  const runtime=JSON.parse(checked('runtime/PORTABLE-RUNTIMES.json'));
  ensure(runtime.schema==='intuit3d.portable-runtimes/v1'&&runtime.platform==='win32'&&runtime.arch==='x64','wrong runtime platform');
  const paths=Object.keys(runtime.files).sort();ensure(paths.length>50&&paths.length<10000,'unbounded runtime inventory');
  for(const name of paths){
    ensure(/^[A-Za-z0-9_./ -]+$/.test(name)&&name.split('/').every(p=>p&&p!=='.'&&p!=='..'),'unsafe runtime path');
    const path=resolve(root,'runtime',name);ensure(realpathSync(path)===path&&lstatSync(path).isFile(),'runtime path indirection');
    ensure(hash(checked('runtime/'+name))===runtime.files[name],'portable runtime changed: '+name);
  }
  const actual=[];function walk(dir,prefix=''){
    for(const e of readdirSync(dir,{withFileTypes:true})){
      ensure(!e.isSymbolicLink(),'runtime symbolic link');const name=prefix+e.name;
      if(e.isDirectory())walk(join(dir,e.name),name+'/');else {ensure(e.isFile(),'runtime non-file');if(name!=='PORTABLE-RUNTIMES.json')actual.push(name);}
    }
  }
  walk(join(root,'runtime'));ensure(JSON.stringify(actual.sort())===JSON.stringify(paths),'runtime inventory changed');
  const node=realpathSync(join(root,'runtime/node/node.exe')),python=realpathSync(join(root,'runtime/python/python.exe'));
  ensure(realpathSync(process.execPath)===node,'launch with the bundled Node executable');
  assertWindowsX64Image(checked('runtime/node/node.exe'),'bundled Node');assertWindowsX64Image(checked('runtime/python/python.exe'),'bundled Python');
  // Source-bound native adapter and semantic code must match the same package.
  verifyPackagedApplicationFiles(root,seal);
  for(const name of Object.keys(seal.files))if(/^(native\/|packages\/|tooling\/|evaluation\/|node_modules\/)/.test(name)||
    name==='package.json'||name==='package-lock.json')checked(name);
  const manifestPath=realpathSync(join(root,'native-runtime/NATIVE-MANIFEST.json'));
  const manifest=JSON.parse(checked('native-runtime/NATIVE-MANIFEST.json'));
  ensure(Array.isArray(manifest.protocolsExecuted)&&manifest.protocolsExecuted.includes('intuit3d/kernel/analytic-profile-v7'),
    'native package has no actual analytic-profile-v7 execution record');
  ensure(manifest.sourceFiles&&Object.keys(manifest.sourceFiles).length>=5,'native compiled source identity is missing');
  for(const [name,digest]of Object.entries(manifest.sourceFiles))ensure(seal.files?.[name]?.sha256===digest,
    'compiled native source differs from packaged source: '+name);
  const worker=realpathSync(join(root,'native-runtime',manifest.worker));
  verifyWindowsNativeManifest({manifestPath,expectedManifestSha256:seal.files['native-runtime/NATIVE-MANIFEST.json'].sha256,
    expectedWorker:worker,expectedWorkerSha256:manifest.workerSha256,expectedSourceCommit:seal.source.commit});
  const env={...process.env,PYTHON:python,PYTHONDONTWRITEBYTECODE:'1',PYTHONNOUSERSITE:'1',
    INTUIT3D_OCCT8_WORKER:worker,INTUIT3D_OCCT8_WORKER_SHA256:manifest.workerSha256,
    INTUIT3D_WINDOWS_NATIVE_MANIFEST:manifestPath,
    INTUIT3D_WINDOWS_NATIVE_MANIFEST_SHA256:seal.files['native-runtime/NATIVE-MANIFEST.json'].sha256,
    INTUIT3D_SOURCE_COMMIT:seal.source.commit};
  for(const name of ['PYTHONPATH','PYTHONHOME','NODE_OPTIONS','NODE_PATH'])delete env[name];
  return {root,node,python,worker,sourceCommit:seal.source.commit,env};
}

async function main(){
  const args=process.argv.slice(2);ensure(args.length===0||(args.length===1&&args[0]==='--smoke'),'only --smoke is accepted');
  const current=nativePackageEnvironment();
  const links=spawnSync(current.node,[join(root,'evaluation/link-workspaces.mjs')],{cwd:root,env:current.env,stdio:'inherit',windowsHide:true});
  ensure(links.status===0,'local workspace preparation failed');
  console.log('INTUIT3D portable pinned OCCT 8.0.1 · source '+current.sourceCommit.slice(0,12));
  const child=spawn(current.node,[join(root,'tooling/dev-local.mjs'),'--pinned',...args],
    {cwd:root,env:current.env,stdio:'inherit',windowsHide:true});
  for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>child.kill(signal));
  child.once('error',error=>{console.error(error.message);process.exitCode=2;});
  child.once('exit',code=>{process.exitCode=code??2;});
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))
  main().catch(error=>{console.error('PORTABLE_NATIVE_LAUNCH_FAILED '+error.message);process.exitCode=2;});
