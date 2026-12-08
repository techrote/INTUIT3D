import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync,realpathSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {assertWindowsX64Image,verifyWindowsNativeManifest} from '../windows-native-identity.mjs';
const hash=b=>createHash('sha256').update(b).digest('hex');
// Header-only synthetic custody fixtures; these are never executed or labelled native geometry.
function fixture(){
  const root=realpathSync(mkdtempSync(join(tmpdir(),'intuit-windows-custody-')));mkdirSync(join(root,'bin'));mkdirSync(join(root,'licenses'));
  const image=Buffer.alloc(256);image.write('MZ');image.writeUInt32LE(128,0x3c);image.write('PE\0\0',128);image.writeUInt16LE(0x8664,132);image.writeUInt16LE(0x20b,152);
  const files={};
  for(const name of ['intuit3d_occt8_plate.exe',...['TKernel','TKMath','TKG2d','TKG3d','TKGeomBase','TKBRep','TKGeomAlgo',
    'TKTopAlgo','TKPrim','TKBO','TKShHealing','TKDE','TKXSBase','TKDESTEP','msvcp140','vcruntime140'].map(n=>n+'.dll')]){
    writeFileSync(join(root,'bin',name),image);files['bin/'+name]=hash(image);
  }
  writeFileSync(join(root,'licenses/notice.txt'),'synthetic test');files['licenses/notice.txt']=hash('synthetic test');
  const manifest={schema:'intuit3d.windows-native-runtime/v1',sourceCommit:'a'.repeat(40),
    occtCommit:'b8f597c677811d1f9f4d8a97f5ae2825c0353a42',nativeCppExecuted:true,
    worker:'bin/intuit3d_occt8_plate.exe',workerSha256:hash(image),files};
  const path=join(root,'NATIVE-MANIFEST.json');writeFileSync(path,JSON.stringify(manifest));
  return {root,image,manifest,path,args:{manifestPath:path,expectedManifestSha256:hash(readFileSync(path)),
    expectedWorker:join(root,manifest.worker),expectedWorkerSha256:manifest.workerSha256,expectedSourceCommit:manifest.sourceCommit}};
}

test('Windows custody refuses changed DLL, unexpected loader member and wrong source before startup',()=>{
  const f=fixture();try{
    assert.equal(verifyWindowsNativeManifest(f.args).sourceCommit,'a'.repeat(40));
    assert.throws(()=>verifyWindowsNativeManifest({...f.args,expectedSourceCommit:'b'.repeat(40)}),/source/);
    const dll=join(f.root,'bin/TKernel.dll');writeFileSync(dll,Buffer.concat([f.image,Buffer.from('tampered')]));
    assert.throws(()=>verifyWindowsNativeManifest(f.args),/content changed/);writeFileSync(dll,f.image);
    writeFileSync(join(f.root,'bin/unexpected.dll'),f.image);assert.throws(()=>verifyWindowsNativeManifest(f.args),/inventory changed/);
  }finally{rmSync(f.root,{recursive:true,force:true});}
});

test('Windows custody rejects malicious manifest paths and non-x64 image headers',()=>{
  const f=fixture();try{
    f.manifest.files['../outside.dll']=hash(f.image);writeFileSync(f.path,JSON.stringify(f.manifest));
    assert.throws(()=>verifyWindowsNativeManifest({...f.args,expectedManifestSha256:hash(readFileSync(f.path))}),/unsafe runtime member/);
    const x86=Buffer.from(f.image);x86.writeUInt16LE(0x14c,132);assert.throws(()=>assertWindowsX64Image(x86,'fixture'),/not a Windows x64/);
    const oversized=Buffer.from(f.image);oversized.writeUInt32LE(0xffffff,0x3c);assert.throws(()=>assertWindowsX64Image(oversized,'fixture'),/not a Windows x64/);
  }finally{rmSync(f.root,{recursive:true,force:true});}
});
