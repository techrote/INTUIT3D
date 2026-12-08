/** Content custody for the packaged MSVC runtime. This is not CAD qualification. */
import {createHash} from 'node:crypto';
import {readFileSync,realpathSync,lstatSync,readdirSync} from 'node:fs';
import {dirname,resolve,join,isAbsolute} from 'node:path';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const requireValid=(ok,message)=>{if(!ok)throw Error('Windows native identity: '+message);};
const hex=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);

export function assertWindowsX64Image(bytes,label){
  requireValid(bytes.length>=256&&bytes.subarray(0,2).toString()==='MZ',label+' has no PE executable header');
  const offset=bytes.readUInt32LE(0x3c);
  requireValid(offset>=64&&offset+26<=bytes.length&&bytes.subarray(offset,offset+4).toString()==='PE\0\0'&&
    bytes.readUInt16LE(offset+4)===0x8664&&bytes.readUInt16LE(offset+24)===0x20b,label+' is not a Windows x64 PE32+ image');
}

export function verifyWindowsNativeManifest({manifestPath,expectedManifestSha256,expectedWorker,
  expectedWorkerSha256,expectedSourceCommit}){
  requireValid(isAbsolute(manifestPath||'')&&hex(expectedManifestSha256)&&hex(expectedWorkerSha256)&&
    /^[a-f0-9]{40}$/.test(expectedSourceCommit||''),'absolute path and independently supplied source/digests required');
  requireValid(realpathSync(manifestPath)===manifestPath,'manifest path is not canonical');
  const bytes=readFileSync(manifestPath);requireValid(bytes.length<1048576&&sha(bytes)===expectedManifestSha256,'manifest digest mismatch');
  const manifest=JSON.parse(bytes),root=dirname(manifestPath);
  requireValid(manifest.schema==='intuit3d.windows-native-runtime/v1'&&manifest.sourceCommit===expectedSourceCommit&&
    manifest.occtCommit==='b8f597c677811d1f9f4d8a97f5ae2825c0353a42'&&manifest.nativeCppExecuted===true,
    'manifest source, pinned OCCT or execution identity mismatch');
  requireValid(manifest.worker==='bin/intuit3d_occt8_plate.exe'&&manifest.workerSha256===expectedWorkerSha256,
    'unexpected native worker identity');
  requireValid(manifest.files&&typeof manifest.files==='object'&&!Array.isArray(manifest.files),'missing file inventory');
  const paths=Object.keys(manifest.files).sort();requireValid(paths.length>=18&&paths.length<=256,'unbounded or incomplete runtime inventory');
  for(const toolkit of ['TKernel','TKMath','TKG2d','TKG3d','TKGeomBase','TKBRep','TKGeomAlgo',
    'TKTopAlgo','TKPrim','TKBO','TKShHealing','TKDE','TKXSBase','TKDESTEP'])
    requireValid(hex(manifest.files['bin/'+toolkit+'.dll']),'missing pinned toolkit '+toolkit);
  requireValid(new Set(paths.map(p=>p.toLowerCase())).size===paths.length,'case-ambiguous runtime paths');
  for(const name of paths){
    requireValid(/^[A-Za-z0-9_./-]+$/.test(name)&&name.split('/').every(p=>p&&p!=='.'&&p!=='..')&&hex(manifest.files[name]),'unsafe runtime member');
    const path=resolve(root,name);requireValid(realpathSync(path)===path&&lstatSync(path).isFile(),'runtime indirection or non-file: '+name);
    const content=readFileSync(path);requireValid(content.length<=100*1024*1024&&sha(content)===manifest.files[name],'runtime content changed: '+name);
    if(name.startsWith('bin/')&&/\.(dll|exe)$/i.test(name))assertWindowsX64Image(content,name);
  }
  const actual=[];
  function walk(path,prefix=''){
    for(const entry of readdirSync(path,{withFileTypes:true})){
      const name=prefix+entry.name;
      requireValid(!entry.isSymbolicLink(),'runtime contains a symbolic link');
      if(entry.isDirectory())walk(join(path,entry.name),name+'/');
      else {requireValid(entry.isFile(),'runtime contains a non-file');if(name!=='NATIVE-MANIFEST.json')actual.push(name);}
    }
  }
  walk(root);requireValid(JSON.stringify(actual.sort())===JSON.stringify(paths),'runtime file inventory changed');
  const worker=realpathSync(join(root,manifest.worker));
  requireValid(worker===expectedWorker&&manifest.files[manifest.worker]===expectedWorkerSha256,'worker path/digest differs from launch request');
  return Object.freeze({worker,sourceCommit:manifest.sourceCommit,workerSha256:expectedWorkerSha256,manifestSha256:expectedManifestSha256});
}
