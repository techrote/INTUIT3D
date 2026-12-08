/** Actual filesystem mutations exercise source custody, not Windows or CAD. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,rmSync,symlinkSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {verifyPackagedApplicationFiles,nativePackageEnvironment} from './launch-native.mjs';

const application={
  'package.json':'{"name":"@intuit3d/web","type":"module"}\n',
  'index.html':'<!doctype html><title>INTUIT3D</title>\n',
  'vite.config.ts':'export default {server:{host:"127.0.0.1"}};\n',
  'scripts/local-native-host.mjs':'// sealed local companion fixture\n',
  'scripts/mechanical-workbench-smoke.mjs':'// sealed browser campaign fixture\n',
  'scripts/extra-helper.mjs':'// also sealed; not a hard-coded entry point\n',
  'src/main.tsx':'// sealed authoritative application source fixture\n',
  'dist/index.html':'<!doctype html><title>Built INTUIT3D</title>\n',
};
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');

function fixture(){
  const root=mkdtempSync(join(tmpdir(),'intuit3d-application-guard-'));
  const packageRoot=join(root,'extracted package \u03a9'),files={};
  for(const [relative,source]of Object.entries(application)){
    for(const prefix of ['apps/web/','node_modules/@intuit3d/web/']){
      const name=prefix+relative,path=join(packageRoot,name);
      mkdirSync(dirname(path),{recursive:true});writeFileSync(path,source);
      files[name]={bytes:Buffer.byteLength(source),sha256:digest(source)};
    }
  }
  return {root,packageRoot,seal:{files}};
}
function assertCopiedAliasUnchanged(f){
  for(const [relative,source]of Object.entries(application))
    assert.equal(readFileSync(join(f.packageRoot,'node_modules/@intuit3d/web',relative),'utf8'),source);
}
function remove(f){rmSync(f.root,{recursive:true,force:true,maxRetries:5,retryDelay:100});}

test('actual application bytes pass before and after workspace alias reconstruction',()=>{
  const f=fixture();
  try{
    assert.deepEqual(verifyPackagedApplicationFiles(f.packageRoot,f.seal),{checkedFiles:Object.keys(application).length});
    assertCopiedAliasUnchanged(f);
    const alias=join(f.packageRoot,'node_modules/@intuit3d/web');
    rmSync(alias,{recursive:true});
    // This is only a local filesystem link; it does not run the Windows launcher.
    symlinkSync(join(f.packageRoot,'apps/web'),alias,process.platform==='win32'?'junction':'dir');
    assert.deepEqual(verifyPackagedApplicationFiles(f.packageRoot,f.seal),{checkedFiles:Object.keys(application).length});
  }finally{remove(f);}
});

for(const relative of ['vite.config.ts','scripts/mechanical-workbench-smoke.mjs','scripts/extra-helper.mjs',
  'index.html','package.json','src/main.tsx','dist/index.html']){
  test('first launch refuses changed actual '+relative+' while copied alias stays sealed',()=>{
    const f=fixture();
    try{
      writeFileSync(join(f.packageRoot,'apps/web',relative),'changed actual application bytes\n');
      assertCopiedAliasUnchanged(f);
      assert.throws(()=>verifyPackagedApplicationFiles(f.packageRoot,f.seal),error=>
        error.message==='Portable native launch: packaged file changed: apps/web/'+relative);
      assertCopiedAliasUnchanged(f);
    }finally{remove(f);}
  });
}

test('a required actual entry cannot be omitted from the seal or removed on disk',()=>{
  const f=fixture();
  try{
    const name='apps/web/vite.config.ts',entry=f.seal.files[name];
    delete f.seal.files[name];
    assert.throws(()=>verifyPackagedApplicationFiles(f.packageRoot,f.seal),/unsealed application entry apps\/web\/vite.config.ts/);
    f.seal.files[name]=entry;rmSync(join(f.packageRoot,name));
    assert.throws(()=>verifyPackagedApplicationFiles(f.packageRoot,f.seal),{code:'ENOENT'});
    assertCopiedAliasUnchanged(f);
  }finally{remove(f);}
});

test('application manifest paths cannot escape the package through parent components',()=>{
  const f=fixture();
  try{
    f.seal.files['apps/../outside.mjs']={sha256:'a'.repeat(64)};
    assert.throws(()=>verifyPackagedApplicationFiles(f.packageRoot,f.seal),/unsafe application path/);
  }finally{remove(f);}
});

test('cross-platform content helper leaves the native Windows execution requirement intact',
  {skip:process.platform==='win32'&&process.arch==='x64'},()=>{
    assert.throws(()=>nativePackageEnvironment(),/requires Windows x64; no cross-platform qualification implied/);
  });
