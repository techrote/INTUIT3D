import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,writeFile,readFile,mkdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import * as model from '@intuit3d/model';
import * as transactions from '@intuit3d/model/transactions';
import * as bindings from '@intuit3d/model/dimension-bindings';
import * as dimensions from '@intuit3d/model/dimension-batch-edit';
import * as archive from '@intuit3d/model/archive';
import * as sketch from '@intuit3d/sketch';
import * as discovery from '@intuit3d/sketch/profile-discovery/v1';
import * as contract from '@intuit3d/kernel-contract/occt8-analytic-profile-v7';
import * as plateContract from '@intuit3d/kernel-contract/plate-v1';
import {runPinnedOcct8AnalyticProfile} from '@intuit3d/kernel-contract/local-occt8-analytic-profile-provider';
import {createWorkflowRuntime} from '../index.mjs';
import {createMechanicalBody,appendMechanicalCut,editMechanicalBody,inspectMechanicalBodies} from '../mechanical-authoring.mjs';
import {requestFromRuntimeAnalyticBody,createAnalyticBodyWorkflow,ANALYTIC_BODY_STEP_VERIFICATION} from '../analytic-body.mjs';
import {startLocalPinnedOcct8Bridge} from '../local-plate-bridge.mjs';
import {evaluateLocalPlate} from '../local-plate-client.mjs';
import {createLivePlateSession} from '../live-plate-session.mjs';

const runtime=createWorkflowRuntime({model,transactions,bindings,dimensions,archive,sketch,discovery});
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const shapes=[
  {kind:'circle',centerXmm:0,centerYmm:0,outerRadiusMm:25},
  {kind:'annulus',centerXmm:0,centerYmm:0,outerRadiusMm:25,innerRadiusMm:10},
  {kind:'rectangle',centerXmm:0,centerYmm:0,widthMm:70,heightMm:40},
  {kind:'obround',centerXmm:0,centerYmm:0,widthMm:70,heightMm:30},
];
const common=(h,prefix)=>({projectId:h.document.projectId,expectedRevision:h.document.revision,eventPrefix:prefix});
function addBody(h,shape,i=0){return createMechanicalBody(h,{...common(h,'create.'+i),bodyId:'body.'+i,
  sketchFeatureId:'sketch.'+i,extrudeFeatureId:'extrude.'+i,name:shape.kind,shape,depthMm:12},{runtime}).history;}
function start(shape=shapes[1]){return addBody(transactions.startUndoHistory(model.newProject('analytic.campaign')),shape);}
function cut(h,shape,extent={kind:'blind',depthMm:4},index=0){
  const row=inspectMechanicalBodies(h,{runtime})[0];
  return appendMechanicalCut(h,{...common(h,'cut.'+index),bodyId:'body.0',afterBodyWriterId:row.terminalFeatureId,
    sketchFeatureId:'tool.'+index,cutFeatureId:'cut.'+index,shape,extent},{runtime}).history;
}
const mapped=(h,requestId='map.request',targetBodyId='body.0')=>
  requestFromRuntimeAnalyticBody(h,targetBodyId,{runtime,contract,requestId});

test('actual source-authored profiles map to explicit exact curves, voids and top-down cut depths',()=>{
  const h=cut(start(),{kind:'circle',centerXmm:17,centerYmm:0,outerRadiusMm:2},{kind:'through_all'});
  const q=mapped(h);
  assert.equal(q.profile.boundary[0].kind,'circle');
  assert.equal(q.profile.holes[0].radiusMm,10);
  assert.equal(q.cuts[0].cutDepthMm,12);
  const expected=contract.expectedOcct8AnalyticProfileMetrics(q);
  assert.ok(Math.abs(expected.volumeMm3-Math.PI*(625-100-4)*12)<1e-8);
  for(const shape of shapes){
    const request=mapped(start(shape));
    assert.equal(request.featureId,'body.0');
    assert.ok(contract.expectedOcct8AnalyticProfileMetrics(request).volumeMm3>0);
  }
  const slot=cut(start(shapes[3]),{kind:'rectangle',centerXmm:0,centerYmm:0,widthMm:12,heightMm:8});
  assert.equal(mapped(slot).profile.boundary.filter(c=>c.kind==='arc').length,2);
  assert.equal(mapped(slot).cuts[0].cutDepthMm,4);
});

test('invalid contact, wrong-body claims and missing dependencies refuse before native execution',()=>{
  const h=cut(start(),{kind:'circle',centerXmm:0,centerYmm:0,outerRadiusMm:2});
  assert.throws(()=>mapped(h),/outside material|touching or overlapping/);
  const good=cut(start(shapes[0]),{kind:'circle',centerXmm:0,centerYmm:0,outerRadiusMm:2});
  const c=model.featuresOf(good.document).find(f=>f.id==='cut.0');
  const wrong=runtime.commit(good,[{eventId:'wrong.body',type:'feature.edit',featureId:c.id,
    patch:{payload:{...c.payload,targetBodyId:'body.other'}}}]);
  assert.throws(()=>mapped(wrong),/terminal|dependency|body/);
  const missing=runtime.commit(good,[{eventId:'missing.source',type:'feature.edit',featureId:c.id,
    patch:{dependsOn:['extrude.0']}}]);
  assert.throws(()=>mapped(missing),/dependency/);
});

/** Transport fixture only: text below is intentionally NOT STEP/native geometry. */
async function syntheticNative(request,options){
  const expectedMetrics=contract.expectedOcct8AnalyticProfileMetrics(request);
  let artifact=null;
  if(request.exportStep){
    const bytes=Buffer.from('SYNTHETIC TRANSPORT FIXTURE '+request.featureId+' '+request.revision);
    await writeFile(options.stepOutput,bytes,{flag:'wx'});
    artifact={path:options.stepOutput,bytes:bytes.length,sha256:digest(bytes),verification:ANALYTIC_BODY_STEP_VERIFICATION};
  }
  return {kind:'experimental_report',requestId:request.requestId,featureId:request.featureId,revision:request.revision,
    backend:'OCCT-cxx-8.0.1',occtVersion:'8.0.1',exactAuthority:false,independentInteroperability:false,
    expectedMetrics,observed:{source:expectedMetrics,stepReadback:request.exportStep?expectedMetrics:null},artifact,
    artifactSha256:artifact?.sha256??null};
}
const host=provider=>startLocalPinnedOcct8Bridge({runtime,model,plateContract,analyticProfileContract:contract,
  workerExecutable:fileURLToPath(import.meta.url),runPinnedOcct8Plate:async()=>{throw new Error('legacy provider must not run');},
  runPinnedOcct8AnalyticProfile:provider,timeoutMs:2000});

test('selected-body loopback transport verifies bytes, preserves export scope and fences session downloads',async()=>{
  let current=addBody(start(shapes[0]),{...shapes[1],centerXmm:80},1);
  const bridge=await host(syntheticNative);
  const session=createLivePlateSession({runtime,readCurrentHistory:()=>current,publishHistory:h=>{current=h;}});
  try{
    const reply=await session.evaluate({url:bridge.url,token:bridge.token,targetBodyId:'body.0',requestId:'body.first'});
    assert.equal(reply.kind,'experimental_body_evaluated');
    assert.deepEqual(reply.result.selection,{scope:'selected_body',targetBodyId:'body.0',excludedBodyIds:['body.1']});
    assert.equal(session.currentStep({targetBodyId:'body.1'}),null);
    assert.equal(session.currentStepReceipt({targetBodyId:'body.1'}),null);
    const evidence=session.captureCurrentStepEvidence({targetBodyId:'body.0'});
    assert.equal(evidence.receipt.producer.targetBodyId,'body.0');
    assert.equal(evidence.receipt.step.filename,'body.step');
    assert.equal(digest(evidence.stepBytes),evidence.receipt.step.sha256);
    const next=await session.evaluate({url:bridge.url,token:bridge.token,targetBodyId:'body.1',requestId:'body.second'});
    assert.equal(next.kind,'experimental_body_evaluated');
    assert.equal(session.currentStep({targetBodyId:'body.0'}),null);
    const row=inspectMechanicalBodies(current,{runtime})[1];
    session.applyEdit(h=>editMechanicalBody(h,{...common(h,'edit.height'),bodyId:row.bodyId,
      expectedSketchSignature:row.sketchSignature,shape:row.shape,depthMm:14},{runtime}));
    assert.equal(session.currentStep({targetBodyId:'body.1'}),null);
    const forbidden=await fetch(bridge.url+'/v1/body/evaluate',{method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({archive:runtime.save(current),targetBodyId:'body.1',requestId:'forbidden',exportStep:false})});
    assert.equal(forbidden.status,403);
  }finally{await bridge.close();}
});

test('body client rejects wrong body and wrong STEP identity returned by otherwise matching host',async()=>{
  const current=start(shapes[0]),bridge=await host(syntheticNative);
  try{
    for(const corrupt of ['target','bytes']){
      const fetchImpl=async(...args)=>{
        const response=await fetch(...args);
        if(!String(args[0]).endsWith('/v1/body/evaluate'))return response;
        const value=await response.json();
        if(corrupt==='target')value.result.targetBodyId='body.other';else value.result.artifact.sha256='0'.repeat(64);
        return {ok:true,json:async()=>value};
      };
      const result=await evaluateLocalPlate({url:bridge.url,token:bridge.token,runtime,readCurrentHistory:()=>current,
        targetBodyId:'body.0',requestId:'negative.'+corrupt,exportStep:true,fetchImpl});
      assert.equal(result.kind,'unresolved');assert.equal(result.code,'invalid_host_reply');
    }
  }finally{await bridge.close();}
});

test('selected-body client never admits a reply decoded after cancellation, even when fetch ignores the signal',async()=>{
  const current=start(shapes[0]);let providerCalls=0;
  const bridge=await host(async(...args)=>{providerCalls++;return syntheticNative(...args);});
  try{
    for(const [stage,exportStep] of [['pairing',false],['body',false],['body',true]]){
      const controller=new AbortController(),before=providerCalls;
      const fetchImpl=async(url,options)=>{
        // Actual authenticated HTTP transport, but deliberately noncooperative
        // cancellation after reply decoding. No native geometry is claimed.
        const response=await fetch(url,{...options,signal:undefined}),value=await response.json();
        if(stage==='pairing'?String(url).endsWith('/capabilities'):String(url).endsWith('/body/evaluate'))controller.abort();
        return {ok:response.ok,json:async()=>value};
      };
      const outcome=await evaluateLocalPlate({url:bridge.url,token:bridge.token,runtime,readCurrentHistory:()=>current,
        targetBodyId:'body.0',requestId:'cancel.'+stage+'.'+exportStep,exportStep,signal:controller.signal,fetchImpl});
      assert.equal(outcome.kind,'unresolved');assert.equal(outcome.code,'cancelled');
      assert.equal(outcome.artifact,null);
      if(stage==='pairing')assert.equal(providerCalls,before,'cancelled pairing must not dispatch a body request');
    }
  }finally{await bridge.close();}
});

test('same-revision source replacement invalidates a noncooperative native result',async()=>{
  let current=start(shapes[0]);const original=current;
  let entered,release;
  const begun=new Promise(r=>{entered=r;}),released=new Promise(r=>{release=r;});
  const workflow=createAnalyticBodyWorkflow({runtime,contract,runPinnedOcct8AnalyticProfile:async(q,options)=>{
    entered();await released;return syntheticNative(q,options);
  }});
  const pending=workflow.evaluate(original,{targetBodyId:'body.0',requestId:'stale.source',readCurrentHistory:()=>current});
  await begun;
  current=start({...shapes[0],outerRadiusMm:26});
  assert.equal(current.document.revision,original.document.revision);
  release();const result=await pending;
  assert.equal(result.kind,'unresolved');assert.equal(result.code,'stale_revision');
});

test('optional genuine pinned provider runs four authored/reopened mechanical profiles',{
  skip:!process.env.INTUIT3D_OCCT8_WORKER,
},async()=>{
  const retained=process.env.INTUIT3D_ANALYTIC_NATIVE_EVIDENCE_DIR;
  const directory=retained?retained:await mkdtemp(join(tmpdir(),'intuit3d-analytic-native-'));
  await mkdir(directory,{recursive:true});
  try{
    for(const [i,shape] of shapes.entries()){
      let h=start(shape);
      if(shape.kind!=='annulus')h=cut(h,{kind:'circle',centerXmm:0,centerYmm:0,outerRadiusMm:3});
      h=runtime.reopen(runtime.save(h));
      const q=mapped(h,'native.'+shape.kind),stepOutput=join(directory,shape.kind+'.step');
      const result=await runPinnedOcct8AnalyticProfile(q,{workerExecutable:process.env.INTUIT3D_OCCT8_WORKER,
        readCurrentRevision:()=>h.document.revision,stepOutput,timeoutMs:45000});
      assert.equal(result.kind,'experimental_report',JSON.stringify(result));
      assert.equal(result.artifact.sha256,digest(await readFile(stepOutput)));
      assert.equal(result.observed.source.solidCount,1);
      assert.ok(Math.abs(result.observed.source.volumeMm3-contract.expectedOcct8AnalyticProfileMetrics(q).volumeMm3)<1e-6);
      await writeFile(join(directory,shape.kind+'.model.json'),runtime.save(h));
      await writeFile(join(directory,shape.kind+'.request.json'),JSON.stringify(q,null,2)+'\n');
      await writeFile(join(directory,shape.kind+'.receipt.json'),JSON.stringify(result,null,2)+'\n');
    }
  }finally{if(!retained)await rm(directory,{recursive:true,force:true});}
});

test('optional genuine selected-body native STEP travels through paired loopback and current session custody',{
  skip:!process.env.INTUIT3D_OCCT8_WORKER,
},async()=>{
  if(process.env.INTUIT3D_NATIVE_SOURCE_COMMIT)
    assert.match(process.env.INTUIT3D_NATIVE_SOURCE_COMMIT,/^[0-9a-f]{40}$/,'exact native source commit required');
  const workerSha256=digest(await readFile(process.env.INTUIT3D_OCCT8_WORKER));
  let current=runtime.reopen(runtime.save(cut(start(),{kind:'circle',centerXmm:17,centerYmm:0,outerRadiusMm:2},
    {kind:'through_all'})));
  const bridge=await startLocalPinnedOcct8Bridge({runtime,model,plateContract,analyticProfileContract:contract,
    workerExecutable:process.env.INTUIT3D_OCCT8_WORKER,
    runPinnedOcct8Plate:async()=>{throw new Error('selected analytic body cannot use legacy fallback');},
    runPinnedOcct8AnalyticProfile,timeoutMs:45000});
  const session=createLivePlateSession({runtime,readCurrentHistory:()=>current,publishHistory:h=>{current=h;}});
  const retained=process.env.INTUIT3D_ANALYTIC_NATIVE_EVIDENCE_DIR;
  try{
    for(const [index,depthMm] of [12,14].entries()){
      if(index){
        const body=inspectMechanicalBodies(current,{runtime})[0];
        session.applyEdit(h=>editMechanicalBody(h,{...common(h,'native.edit.depth'),bodyId:body.bodyId,
          expectedSketchSignature:body.sketchSignature,shape:body.shape,depthMm},{runtime}));
        assert.equal(session.currentStep({targetBodyId:'body.0'}),null);
      }
      const evaluation=await session.evaluate({url:bridge.url,token:bridge.token,targetBodyId:'body.0',
        requestId:'native.loopback.'+index,requiredBackend:'OCCT-cxx-8.0.1',exportStep:true,deadlineMs:60000});
      assert.equal(evaluation.kind,'experimental_body_evaluated',JSON.stringify(evaluation));
      assert.ok(Math.abs(evaluation.result.observed.source.volumeMm3-Math.PI*(625-100-4)*depthMm)<1e-6);
      const capture=session.captureCurrentStepEvidence({targetBodyId:'body.0',requiredBackend:'OCCT-cxx-8.0.1'});
      assert.ok(capture);assert.equal(capture.receipt.source.archiveSha256,digest(Buffer.from(capture.archive)));
      assert.equal(capture.receipt.step.sha256,digest(capture.stepBytes));
      assert.equal(capture.receipt.producer.targetBodyId,'body.0');
      assert.match(Buffer.from(capture.stepBytes).toString('utf8'),/^ISO-10303-21;/);
      if(retained){
        await mkdir(retained,{recursive:true});
        const prefix=join(retained,'native-loopback-'+index);
        await writeFile(prefix+'.model.json',capture.archive);
        await writeFile(prefix+'.receipt.json',JSON.stringify(capture.receipt,null,2)+'\n');
        await writeFile(prefix+'.evaluation.json',JSON.stringify(evaluation.result,null,2)+'\n');
        await writeFile(prefix+'.step',capture.stepBytes);
      }
    }
    assert.equal(digest(await readFile(process.env.INTUIT3D_OCCT8_WORKER)),workerSha256,
      'native executable identity changed during loopback qualification');
    if(retained)await writeFile(join(retained,'native-loopback-execution.json'),JSON.stringify({
      format:'intuit3d.native-loopback-execution-identity',version:1,workerSha256,
      nativeSourceCommit:process.env.INTUIT3D_NATIVE_SOURCE_COMMIT??null,
      testSourceSha256:digest(await readFile(fileURLToPath(import.meta.url))),
      authority:'experimental same-engine source/STEP evidence; independent importer remains a separate gate',
    },null,2)+'\n');
  }finally{session.cancel();await bridge.close();}
});
