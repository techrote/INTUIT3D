#!/usr/bin/env node
/** Real Chromium pointer/keyboard qualification of the mechanical UI.
 * No model injection or synthetic geometry provider. Optional native endpoint
 * uses the user's/CI's already paired pinned worker; credentials are never logged.
 * Run after npm run build --workspace @intuit3d/web.
 */
import {spawn,spawnSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,existsSync,readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,basename} from 'node:path';
import {createHash} from 'node:crypto';
import {setTimeout as pause} from 'node:timers/promises';

const out=resolve(process.env.INTUIT3D_MECHANICAL_ARTIFACTS||'apps/web/browser-evidence-mechanical');
const downloads=join(out,'downloads'),profile=mkdtempSync(join(tmpdir(),'intuit3d-mechanical-browser-'));
const origin=process.env.INTUIT3D_MECHANICAL_ORIGIN||'http://127.0.0.1:4178';
const children=[],pending=new Map(),exceptions=[],checks=[],network=[],interactionSamples=[];
let socket,sequence=0,browserLog='';
const assert=(condition,message)=>{if(!condition)throw Error(message);};
const eventually=async(fn,label,attempts=100)=>{
  console.log('MECHANICAL_BROWSER_WAIT '+label);
  const deadline=Date.now()+Math.max(15000,attempts*150);
  for(let i=0;i<attempts&&Date.now()<deadline;i++){try{const result=await fn();if(result){console.log('MECHANICAL_BROWSER_READY '+label);return result;}}catch(error){if(String(error).includes('CDP timeout'))throw error;}await pause(120);}
  throw Error('Timed out: '+label);
};
const send=(method,params={})=>new Promise((resolve,reject)=>{
  const id=++sequence,timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout: '+method));},Math.min(60000,Math.max(5000,Number(process.env.INTUIT3D_BROWSER_CDP_TIMEOUT_MS)||15000)));
  pending.set(id,{resolve,reject,timer});socket.send(JSON.stringify({id,method,params}));
});
const evaluate=async(expression)=>{
  const result=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
  if(result.exceptionDetails)throw Error('Browser evaluation failed: '+JSON.stringify(result.exceptionDetails));
  return result.result?.value;
};
const selector=id=>'[data-testid='+JSON.stringify(id)+']';
const value=css=>evaluate('document.querySelector('+JSON.stringify(css)+')?.value');
const text=css=>evaluate('document.querySelector('+JSON.stringify(css)+')?.textContent');
const revision=()=>text(selector('runtime-revision'));
const coordinate=async(css)=>{
  await evaluate('document.querySelector('+JSON.stringify(css)+')?.scrollIntoView({block:"center",inline:"center",behavior:"instant"})');
  await pause(50);
  return evaluate('(()=>{const e=document.querySelector('+JSON.stringify(css)+');if(!e)return null;'+
    'const r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2,hit=document.elementFromPoint(x,y);'+
    'return {x,y,width:r.width,height:r.height,hit:!!hit&&(hit===e||e.contains(hit)),tag:hit?.tagName,css:hit?.className,disabled:!!e.disabled}})()');
};
const hit=async(css)=>{
  const p=await coordinate(css);
  assert(p&&p.width>0&&p.height>0&&p.hit,'Control is occluded or clipped: '+css+' '+JSON.stringify(p));
  return p;
};
const mouse=(type,x,y,buttons=0)=>send('Input.dispatchMouseEvent',{type,x,y,button:'left',buttons,clickCount:1});
const click=async(css)=>{
  const p=await hit(css);assert(!p.disabled,'Control disabled: '+css);
  await mouse('mouseMoved',p.x,p.y);await mouse('mousePressed',p.x,p.y,1);await mouse('mouseReleased',p.x,p.y);
};
const key=async(name,code,virtualKey,modifiers=0)=>{
  await send('Input.dispatchKeyEvent',{type:'keyDown',key:name,code,windowsVirtualKeyCode:virtualKey,modifiers});
  await send('Input.dispatchKeyEvent',{type:'keyUp',key:name,code,windowsVirtualKeyCode:virtualKey,modifiers});
};
const fill=async(css,content)=>{
  await click(css);await key('a','KeyA',65,2);
  await send('Input.insertText',{text:String(content)});await key('Tab','Tab',9);
  assert(await value(css)===String(content),'Typed value not retained: '+css);
};
const choose=async(css,desired)=>{
  const options=await evaluate('Array.from(document.querySelector('+JSON.stringify(css)+').options).filter(o=>!o.disabled).map(o=>o.value)');
  const index=options.indexOf(desired);assert(index>=0,'Choice unavailable: '+css);
  await click(css);await key('Home','Home',36);
  for(let i=0;i<index;i++)await key('ArrowDown','ArrowDown',40);
  await key('Enter','Enter',13);await key('Tab','Tab',9);
  assert(await value(css)===desired,'Keyboard selection failed: '+css);
};
const settleFrames=()=>evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(performance.now()))))');
const measureInteraction=async(label,action)=>{
  const before=await revision(),start=await evaluate('performance.now()');
  await action();const end=await settleFrames();
  assert(await revision()===before,'Viewport navigation changed semantic history');
  interactionSamples.push({label,elapsedMs:Math.round((end-start)*100)/100,
    viewport:await evaluate('({width:innerWidth,height:innerHeight})')});
};
async function stopChild(child){
  if(!child||child.exitCode!==null||child.signalCode!==null)return;
  if(process.platform==='win32')spawnSync('taskkill',['/PID',String(child.pid),'/T','/F'],{stdio:'ignore',windowsHide:true,timeout:5000});
  else child.kill('SIGTERM');
  for(let i=0;i<40&&child.exitCode===null&&child.signalCode===null;i++)await pause(100);
  if(child.exitCode===null&&child.signalCode===null)child.kill('SIGKILL');
}
const details=async(id)=>{
  const css=selector(id);
  if(!await evaluate('document.querySelector('+JSON.stringify(css)+')?.open'))await click(css+' > summary');
};
const screenshot=async(name)=>{
  const result=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
  writeFileSync(join(out,name+'.png'),Buffer.from(result.data,'base64'));
};
const changed=async(before,label)=>eventually(async()=>await revision()!==before,label);
const buttonByText=async(label)=>{
  const css=await evaluate('(()=>{const e=[...document.querySelectorAll(".toolstrip button")].find(b=>b.textContent.trim()==='+JSON.stringify(label)+');'+
    'if(!e)return null;e.setAttribute("data-cdp-action","history");return "[data-cdp-action=history]"})()');
  assert(css,'Missing action '+label);await click(css);
  await evaluate('document.querySelector("[data-cdp-action=history]")?.removeAttribute("data-cdp-action")');
};
const save=async()=>{
  const before=new Set(readdirSync(downloads));
  await click(selector('runtime-save-archive'));
  return eventually(()=>{
    const candidates=readdirSync(downloads).filter(name=>!before.has(name)&&name.endsWith('.i3d-model.json'));
    if(candidates.length!==1)return null;
    const path=join(downloads,candidates[0]);try{JSON.parse(readFileSync(path,'utf8'));return path;}catch{return null;}
  },'actual model file download');
};
const reopen=async(path)=>{
  const root=await send('DOM.getDocument',{depth:0});
  const node=await send('DOM.querySelector',{nodeId:root.root.nodeId,selector:'input[aria-label="Open INTUIT model archive"]'});
  await send('DOM.setFileInputFiles',{nodeId:node.nodeId,files:[path]});
  await eventually(()=>evaluate('!!document.querySelector('+JSON.stringify(selector('runtime-import-review-confirm'))+')'),'archive Worker review');
  await click(selector('runtime-import-review-confirm'));
  await eventually(()=>evaluate('!document.querySelector('+JSON.stringify(selector('runtime-import-review'))+')'),'archive confirmed');
};
const executable=()=>{
  if(process.env.INTUIT3D_BROWSER_EXECUTABLE)return process.env.INTUIT3D_BROWSER_EXECUTABLE;
  for(const name of ['google-chrome','chromium','chromium-browser']){
    const found=spawnSync('which',[name],{encoding:'utf8'});
    if(found.status===0&&found.stdout.trim())return found.stdout.trim();
  }throw Error('No Chromium executable installed; graphical qualification not executed');
};
const record={format:'intuit3d.mechanical-workbench-browser/v1',status:'FAILED',nativeGeometryExecuted:false,
  ownerHardwareQualified:false,checks,source:process.env.INTUIT3D_SOURCE_COMMIT||process.env.GITHUB_SHA||spawnSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).stdout?.trim()||null,
  sourceDirty:(()=>{const result=spawnSync('git',['diff','--quiet']);return result.status===0?false:result.status===1?true:null;})()};
try{
  mkdirSync(out,{recursive:true});mkdirSync(downloads,{recursive:true});
  if(!process.env.INTUIT3D_MECHANICAL_ORIGIN){
    const vite=spawn(process.execPath,[resolve('node_modules/vite/bin/vite.js'),'preview','--host','127.0.0.1','--port','4178','--strictPort'],
      {cwd:resolve('apps/web'),stdio:['ignore','pipe','pipe']});
    // Workspace-hoisted Vite is preferred; caller can provide an existing origin.
    children.push(vite);let serverLog='';
    vite.stdout.on('data',d=>serverLog+=d);vite.stderr.on('data',d=>serverLog+=d);
    await eventually(async()=>{
      if(vite.exitCode!==null)throw Error('Vite exited: '+serverLog);
      return (await fetch(origin,{signal:AbortSignal.timeout(2000)})).ok;
    },'local preview server');
  }
  const chrome=spawn(executable(),['--headless=new','--no-sandbox','--disable-dev-shm-usage',
    '--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-background-networking',
    '--no-first-run','--no-default-browser-check','--window-size=1920,1080','--remote-debugging-port=0',
    ...(process.env.INTUIT3D_BROWSER_SINGLE_PROCESS==='1'?['--single-process','--no-zygote','--in-process-gpu']:[]),
    '--user-data-dir='+profile,'about:blank'],{stdio:['ignore','pipe','pipe']});
  children.push(chrome);
  chrome.stderr.on('data',d=>browserLog=(browserLog+d).slice(-20000));
  const active=await eventually(()=>existsSync(join(profile,'DevToolsActivePort'))&&readFileSync(join(profile,'DevToolsActivePort'),'utf8'),'Chromium CDP port');
  const port=Number(active.split('\n')[0]);
  const targets=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();
  const target=targets.find(t=>t.type==='page'&&t.webSocketDebuggerUrl);assert(target,'No Chromium page target');
  socket=new WebSocket(target.webSocketDebuggerUrl);
  socket.addEventListener('message',event=>{
    const packet=JSON.parse(event.data);if(packet.method==='Network.requestWillBeSent')network.push({event:'request',url:packet.params.request.url,id:packet.params.requestId});if(packet.method==='Network.loadingFinished'||packet.method==='Network.loadingFailed'){const item={event:packet.method,id:packet.params.requestId,error:packet.params.errorText,bytes:packet.params.encodedDataLength};network.push(item);if(process.env.INTUIT3D_BROWSER_DIAGNOSE==='1')console.log('MECHANICAL_NETWORK '+JSON.stringify(item));}if(process.env.INTUIT3D_BROWSER_DIAGNOSE==='1'&&packet.method==='Runtime.consoleAPICalled')console.log('MECHANICAL_CONSOLE '+JSON.stringify(packet.params.args.map(a=>a.value??a.description)));if(packet.method==='Runtime.exceptionThrown')exceptions.push(packet.params.exceptionDetails);
    const request=pending.get(packet.id);if(!request)return;
    pending.delete(packet.id);clearTimeout(request.timer);
    packet.error?request.reject(Error(JSON.stringify(packet.error))):request.resolve(packet.result);
  });
  await eventually(()=>socket.readyState===WebSocket.OPEN,'CDP connection');
  await send('Runtime.enable');await send('Page.enable');await send('DOM.enable');await send('Network.enable');
  record.browser=await send('Browser.getVersion');
  await send('Emulation.setDeviceMetricsOverride',{width:1920,height:1080,deviceScaleFactor:1,mobile:false});
  await send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:downloads});
  console.log('MECHANICAL_BROWSER_NAVIGATE '+origin);
  await send('Page.navigate',{url:origin});
  await eventually(()=>evaluate('!!document.querySelector("[data-testid=runtime-panel]")'),'ordinary workbench');
  // Reproduce the inherited nested-inspector hit target with genuine pointer input.
  for(const [field,v] of [['x','60'],['y','40'],['diameter','8']])await fill(selector('runtime-new-hole-'+field),v);
  let before=await revision();await click(selector('runtime-add-hole'));await changed(before,'ordinary hole authoring');
  checks.push('1920x1080 nested inspector add-hole click reaches its own control');
  console.log('MECHANICAL_BROWSER_CHECK inspector real click');
  await click(selector('runtime-new-empty-sketch'));await click(selector('runtime-import-review-confirm'));
  await eventually(()=>evaluate('!!document.querySelector("[data-testid=runtime-blank-sketch]")'),'empty source document');
  await click(selector('runtime-mechanical-tools'));
  await fill(selector('mechanical-name'),'Browser collar');
  before=await revision();await click(selector('mechanical-create'));await changed(before,'create named annulus');
  const bodyId=await eventually(()=>evaluate('document.querySelector("[data-testid=mechanical-viewport]")?.dataset.bodyId'),'selected named body');
  assert((await text(selector('mechanical-selected-state'))).includes('12 mm'),'Annular extrusion dimensions missing');
  await eventually(()=>evaluate('!!document.querySelector("[data-testid=mechanical-canvas] canvas")'),'real annular WebGL canvas');
  await click(selector('mechanical-projection'));
  await eventually(()=>evaluate('document.querySelector("[data-testid=mechanical-canvas] canvas")?.dataset.projection==="orthographic"'),'orthographic projection');
  checks.push('empty document creates a real semantic annulus and orthographic display');
  await screenshot('01-annular-body-orthographic');
  await click(selector('runtime-mode-sketch'));
  const grip=selector('mechanical-handle-bore'),p=await hit(grip);
  const destination=await evaluate('(()=>{const c=document.querySelector('+JSON.stringify(grip)+');const p=new DOMPoint(-18,0).matrixTransform(c.getScreenCTM());return {x:p.x,y:p.y}})()');
  before=await revision();await mouse('mousePressed',p.x,p.y,1);
  await mouse('mouseMoved',(p.x+destination.x)/2,(p.y+destination.y)/2,1);
  await mouse('mouseMoved',destination.x,destination.y,1);await mouse('mouseReleased',destination.x,destination.y);
  await changed(before,'source-owned bore drag');await click(selector('mechanical-edit-load'));
  assert(await value(selector('mechanical-edit-innerDiameterMm'))==='36','Direct drag failed to author diameter 36');
  await buttonByText('Undo');await click(selector('mechanical-edit-load'));
  assert(await value(selector('mechanical-edit-innerDiameterMm'))==='30','Undo did not restore bore');
  await buttonByText('Redo');await click(selector('mechanical-edit-load'));
  assert(await value(selector('mechanical-edit-innerDiameterMm'))==='36','Redo did not restore edited bore');
  checks.push('real bore handle drag commits one semantic edit and undo/redo preserves dimensions');
  await screenshot('02-semantic-bore-handle');
  await details('mechanical-cut-tool');
  for(const [field,v] of [['centerXmm','24'],['centerYmm','0'],['outerDiameterMm','6']])await fill(selector('mechanical-cut-'+field),v);
  await fill(selector('mechanical-cut-depth'),'4');
  before=await revision();await click(selector('mechanical-cut-apply'));await changed(before,'blind recess');
  await eventually(async()=>(await text(selector('mechanical-selected-state')))?.includes('1 cuts'),'one explicit body cut');
  await click(selector('runtime-mode-solid'));
  await screenshot('03-annulus-with-blind-recess');
  checks.push('explicit selected-body blind recess with retained floor display');
  await details('mechanical-cut-tool');
  await fill(selector('mechanical-cut-centerXmm'),'-24');await fill(selector('mechanical-cut-outerDiameterMm'),'5');
  await choose(selector('mechanical-cut-mode'),'through_all');
  before=await revision();await click(selector('mechanical-cut-apply'));await changed(before,'second explicit body cut');
  await eventually(async()=>(await text(selector('mechanical-selected-state')))?.includes('2 cuts'),'complete native cut chain');
  assert(await evaluate('!!document.querySelector("[data-testid=mechanical-canvas] canvas")'),'Second native-pending cut incorrectly hid the current semantic preview');
  await measureInteraction('1920 top preset',()=>click(selector('mechanical-camera-top')));
  await measureInteraction('1920 isometric preset',()=>click(selector('mechanical-camera-isometric')));
  const orbitCanvas=selector('mechanical-canvas')+' canvas',orbitPoint=await hit(orbitCanvas);
  const initialPose=await evaluate('document.querySelector('+JSON.stringify(orbitCanvas)+').dataset.cameraPosition');
  await measureInteraction('1920 pointer orbit',async()=>{
    await mouse('mouseMoved',orbitPoint.x,orbitPoint.y);await mouse('mousePressed',orbitPoint.x,orbitPoint.y,1);
    await mouse('mouseMoved',orbitPoint.x+70,orbitPoint.y+35,1);await mouse('mouseMoved',orbitPoint.x+140,orbitPoint.y+50,1);
    await mouse('mouseReleased',orbitPoint.x+140,orbitPoint.y+50);
  });
  assert(await evaluate('document.querySelector('+JSON.stringify(orbitCanvas)+').dataset.cameraPosition')!==initialPose,'Ordinary pointer orbit did not move the camera');
  await click(selector('mechanical-camera-isometric'));
  checks.push('second through cut remains visible behind pending native predecessor; ordinary orbit and presets preserve history');

  await details('mechanical-parameters');
  await fill(selector('mechanical-parameter-name'),'collarHeight');
  before=await revision();await click(selector('mechanical-parameter-bind'));await changed(before,'retrospective depth parameter');
  await fill(selector('runtime-formula-expression-0'),'16 mm');
  await click(selector('runtime-formula-preview'));await click(selector('runtime-formula-commit'));
  await eventually(async()=>(await text(selector('mechanical-selected-state')))?.includes('16 mm'),'formula-driven depth');
  assert(await evaluate('document.querySelector("[data-testid=mechanical-depth-grip]")?.disabled'),'Direct depth grip may overwrite parameter');
  checks.push('retrospective named depth and editable formula drive body regeneration');
  await click(selector('mechanical-edit-load'));
  await fill(selector('mechanical-edit-outerDiameterMm'),'30');
  before=await revision();await click(selector('mechanical-edit-apply'));
  assert(await revision()===before,'Invalid annular dimensions changed the document');
  assert((await text(selector('mechanical-error')))?.includes('smaller'),'Invalid ring lacks visible diagnostic');
  await click(selector('mechanical-edit-load'));
  await fill(selector('mechanical-edit-outerDiameterMm'),'66');await buttonByText('Undo');
  assert(await evaluate('document.querySelector("[data-testid=mechanical-edit-apply]")?.disabled'),'Stale editor can overwrite a newer model');
  await buttonByText('Redo');await click(selector('mechanical-edit-load'));
  checks.push('invalid dimensions and stale edit drafts refuse without silent overwrite');
  await details('mechanical-topology-tools');
  assert(await value(selector('mechanical-topology-role'))==='','Topology role was chosen without the user');
  const roleWithOrigin=async(css,origin)=>{
    const role=await evaluate('document.querySelector('+JSON.stringify(css+' option[data-topology-origin="'+origin+'"]')+')?.value');
    assert(role,'Missing current source role: '+origin);await choose(css,role);
  };
  await roleWithOrigin(selector('mechanical-topology-role'),'outer_wall');
  assert((await text(selector('mechanical-topology-role-state'))).includes('Source bookmark'),'Unobserved source role was promoted to native identity');
  await fill(selector('mechanical-topology-name'),'Collar outside wall');
  before=await revision();await click(selector('mechanical-topology-create'));await changed(before,'named source bookmark');
  const bookmarkId=await eventually(()=>evaluate('document.querySelector("[data-testid=mechanical-topology-reference]")?.dataset.referenceId'),'durable semantic bookmark');
  const bookmarkRow=selector('mechanical-topology-reference')+'[data-reference-id='+JSON.stringify(bookmarkId)+']';
  const bookmarkStatus=()=>evaluate('document.querySelector('+JSON.stringify(bookmarkRow)+')?.dataset.status');
  assert(await bookmarkStatus()==='pending_native','New source bookmark incorrectly claimed native evidence');
  assert(await value(selector('mechanical-topology-role'))==='','Role choice survived a source revision change');
  checks.push('ordinary named surface bookmark has explicit source ownership and unobserved native identity');
  await details('mechanical-profile-repair');await details('mechanical-source-removal');
  await click(selector('mechanical-source-remove-ack'));
  before=await revision();await click(selector('mechanical-source-remove'));await changed(before,'explicit source removal');
  await eventually(async()=>(await text(selector('mechanical-repair-state')))?.includes('Source needs repair'),'blocked source diagnostic');
  assert(await bookmarkStatus()==='pending_model','Broken source bookmark was hidden or guessed current');
  assert(!await evaluate('document.querySelector("[data-testid=mechanical-viewport]")'),'Broken source retained a current mechanical mesh');
  await details('mechanical-replacement-tool');
  before=await revision();await click(selector('mechanical-replacement-create'));await changed(before,'first replacement sketch');
  before=await revision();await click(selector('mechanical-replacement-create'));await changed(before,'second identical replacement sketch');
  await eventually(async()=>(await text(selector('mechanical-repair-state')))?.includes('Several possible replacements'),'ambiguous semantic candidates');
  assert(await value(selector('mechanical-repair-candidate'))==='','Ambiguous replacement was silently selected');
  assert(await evaluate('document.querySelector("[data-testid=mechanical-repair-apply]")?.disabled'),'Ambiguous repair is actionable without explicit choice');
  await click(selector('mechanical-repair-candidate'));await key('Home','Home',36);await key('ArrowDown','ArrowDown',40);await key('Enter','Enter',13);await key('Tab','Tab',9);
  assert(!!await value(selector('mechanical-repair-candidate')),'Replacement keyboard selection did not take effect');
  before=await revision();await click(selector('mechanical-repair-apply'));await changed(before,'explicit profile repair');
  await eventually(()=>evaluate('!!document.querySelector("[data-testid=mechanical-viewport]")'),'repaired semantic body preview');
  await buttonByText('Undo');await eventually(async()=>(await text(selector('mechanical-repair-state')))?.includes('Several possible replacements'),'repair undo restores broken original reference');
  await buttonByText('Redo');await eventually(async()=>(await text(selector('mechanical-repair-state')))?.includes('Source resolved'),'repair redo restores selected replacement');
  checks.push('broken source stays visible, identical candidates remain ambiguous, explicit repair is undoable');
  await screenshot('04-explicit-profile-repair');
  await details('mechanical-topology-tools');
  assert(['deleted','requires_reconciliation'].includes(await bookmarkStatus()),'Replaced source silently rebound its old surface bookmark');
  const bookmarkRepair=selector('mechanical-topology-repair-'+bookmarkId);
  const bookmarkApply=selector('mechanical-topology-repair-apply-'+bookmarkId);
  assert(await value(bookmarkRepair)==='','Bookmark repair candidate was selected automatically');
  assert(await evaluate('document.querySelector('+JSON.stringify(bookmarkApply)+')?.disabled'),'Bookmark repair permits an unselected candidate');
  await roleWithOrigin(bookmarkRepair,'outer_wall');
  before=await revision();await click(bookmarkApply);await changed(before,'explicit named bookmark repair');
  assert(await bookmarkStatus()==='pending_native','Explicit source repair claimed unobserved native topology');
  await buttonByText('Undo');
  assert(['deleted','requires_reconciliation'].includes(await bookmarkStatus()),'One undo did not restore the original missing bookmark');
  await buttonByText('Redo');assert(await bookmarkStatus()==='pending_native','Bookmark repair redo lost source intent');
  await screenshot('04a-explicit-named-bookmark-repair');
  checks.push('source replacement preserves the old bookmark until explicit role repair, with undo and redo');
  await details('mechanical-create-tool');
  await fill(selector('mechanical-name'),'Selection control boss');await choose(selector('mechanical-new-kind'),'circle');
  await fill(selector('mechanical-new-centerXmm'),'90');await fill(selector('mechanical-new-outerDiameterMm'),'16');
  await fill(selector('mechanical-new-depth'),'4');
  before=await revision();await click(selector('mechanical-create'));await changed(before,'second independently named body');
  const otherBodyId=await eventually(()=>evaluate('(()=>{const id=document.querySelector("[data-testid=mechanical-viewport]")?.dataset.bodyId;return id&&id!=='+JSON.stringify(bodyId)+'?id:null})()'),'explicit independent body selection');
  await click(selector('mechanical-body-'+bodyId));
  assert((await text(selector('mechanical-selected-state'))).includes('2 cuts'),'Original body lost its cut chain after another body was created');
  record.expected={targetBodyId:bodyId,excludedBodyIds:[otherBodyId],authoredBodyCount:2,stepSolidCount:1,volumeMm3:9080*Math.PI};
  checks.push('two independent named bodies retain distinct source dimensions and explicit cut targets');
  const archive=await save(),bytes=readFileSync(archive);
  record.archive={file:basename(archive),bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')};
  await reopen(archive);await click(selector('mechanical-body-'+bodyId));
  assert((await text(selector('mechanical-selected-state'))).includes('16 mm'),'Reopened body lost named parameter');
  await details('mechanical-cut-history');
  assert((await text(selector('mechanical-cut-history'))).includes('4 mm blind'),'Reopened cut lost blind extent');
  assert((await text(selector('mechanical-cut-history'))).includes('Through all'),'Reopened cut chain lost through-all extent');
  assert(await evaluate('!!document.querySelector('+JSON.stringify(selector('mechanical-body-'+otherBodyId))+')'),'Reopening discarded an independent named body');
  await details('mechanical-topology-tools');
  assert((await text(bookmarkRow))?.includes('Collar outside wall'),'Worker reopen discarded the named semantic reference');
  assert(await bookmarkStatus()==='pending_native','Archive reopening restored disposable native topology evidence');
  checks.push('Worker archive reopening preserves repaired bookmarks without manufacturing native observations');
  checks.push('actual downloaded model archive reopens through isolated Worker with body, parameter and cut');
  for(const [width,height] of [[1280,800],[960,720]]){
    await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});await pause(100);
    await click(selector('mechanical-edit-load'));await hit(selector('mechanical-edit-outerDiameterMm'));
    await details('mechanical-cut-tool');await hit(selector('mechanical-cut-apply'));
    const dimensions=await evaluate('({width:innerWidth,scroll:document.documentElement.scrollWidth})');
    assert(dimensions.scroll<=dimensions.width+1,'Workbench overflows viewport at '+width);
    await measureInteraction(width+' top preset',()=>click(selector('mechanical-camera-top')));
    await measureInteraction(width+' isometric preset',()=>click(selector('mechanical-camera-isometric')));
    await screenshot('04-layout-'+width+'x'+height);checks.push(width+'x'+height+' visible controls pass actual hit testing');
  }
  if(process.env.INTUIT3D_NATIVE_URL&&process.env.INTUIT3D_NATIVE_TOKEN){
    await fill(selector('runtime-native-url'),process.env.INTUIT3D_NATIVE_URL);
    await fill(selector('runtime-native-token'),process.env.INTUIT3D_NATIVE_TOKEN);
    const old=new Set(readdirSync(downloads));
    await click(selector('runtime-native-build-pinned-evidence'));
    const zip=await eventually(()=>readdirSync(downloads).find(name=>!old.has(name)&&name.endsWith('.zip')),'actual pinned body STEP evidence download',500);
    const zipBytes=readFileSync(join(downloads,zip));record.nativeGeometryExecuted=true;
    record.nativeEvidence={file:zip,sha256:createHash('sha256').update(zipBytes).digest('hex'),bytes:zipBytes.length};
    checks.push('same-revision explicit-body pinned native STEP evidence downloaded through ordinary UI');
    await details('mechanical-topology-tools');
    await eventually(async()=>await bookmarkStatus()==='observed_support','fresh source-fenced native cylinder support');
    assert((await text(bookmarkRow)).includes('face identity unverified'),'Observed cylinder support was promoted to complete face identity');
    assert(await evaluate('document.querySelector("[data-testid=mechanical-topology-role] option[data-topology-origin=top_face]")?.dataset.nativeSupport==="source_only"'),'Native cylinder evidence incorrectly qualified a plane');
    checks.push('actual pinned receipt supports the current named cylinder while planes and edges remain source-only');
    await screenshot('05a-current-native-cylinder-bookmark');
    await screenshot('05-native-selected-body-result');
    const exportedRevision=await revision();await click(selector('mechanical-body-'+otherBodyId));
    await eventually(()=>evaluate('document.querySelector("[data-testid=mechanical-viewport]")?.dataset.bodyId==='+JSON.stringify(otherBodyId)),'switch selected native body');
    assert(await revision()===exportedRevision,'Body selection changed the model archive');
    assert(await evaluate('document.querySelector("[data-testid=runtime-native-download-cached]")?.disabled'),'Wrong selected body can download previous STEP');
    assert(await evaluate('document.querySelector("[data-testid=runtime-native-evidence-zip]")?.disabled'),'Wrong selected body retained pinned evidence readiness');
    await click(selector('mechanical-body-'+bodyId));
    assert(await evaluate('document.querySelector("[data-testid=runtime-native-download-cached]")?.disabled'),'Body reselection revived a revoked native receipt');
    assert(await bookmarkStatus()==='pending_native','Body reselection revived stale topology observations');
    checks.push('same-revision body switches revoke cached STEP and pinned evidence readiness');
  }
  const geometrySamples=[];const beforeSwitches=await revision();
  for(let cycle=0;cycle<6;cycle++){
    for(const target of [otherBodyId,bodyId]){await click(selector('mechanical-body-'+target));await settleFrames();
      geometrySamples.push(Number(await evaluate('document.querySelector("[data-testid=mechanical-canvas] canvas")?.dataset.geometryCount')));}
  }
  assert(await revision()===beforeSwitches,'Repeated inspection altered authoritative history');
  assert(geometrySamples.every(n=>Number.isFinite(n)&&n>0&&n<=3),'Disposable viewport geometries accumulate across selected-body switches');
  record.viewport={method:'Host-observed real pointer/keyboard action plus two animation-frame settlement; includes CDP overhead; software rendering, not owner hardware.',
    interactionSamples,selectedBodySwitches:geometrySamples.length,geometrySamples,
    minMs:Math.min(...interactionSamples.map(x=>x.elapsedMs)),maxMs:Math.max(...interactionSamples.map(x=>x.elapsedMs))};
  checks.push('twelve source-neutral body switches keep disposable viewport geometry allocations bounded');
  assert(exceptions.length===0,'Unexpected browser exceptions: '+JSON.stringify(exceptions));
  record.status='PASS';record.checkCount=checks.length;
}catch(error){
  record.failure=String(error?.stack||error);console.error('MECHANICAL_WORKBENCH_BROWSER_FAIL '+record.failure);
  if(socket?.readyState===WebSocket.OPEN){try{await screenshot('failure');}catch{}}
  process.exitCode=1;
}finally{
  if(socket?.readyState===WebSocket.OPEN){try{await Promise.race([send('Browser.close').catch(()=>{}),pause(2000)]);}catch{}}
  for(const request of pending.values()){clearTimeout(request.timer);request.reject(Error('Browser qualification finished'));}
  pending.clear();try{socket?.close();}catch{}
  for(const child of children.reverse()){try{await stopChild(child);}catch{}}
  try{await rm(profile,{recursive:true,force:true,maxRetries:12,retryDelay:100});record.profileCleanup='removed';}
  catch(error){record.status='FAILED';record.cleanupFailure=String(error?.message||error);process.exitCode=1;}
  record.exceptions=exceptions;mkdirSync(out,{recursive:true});
  writeFileSync(join(out,'report.json'),JSON.stringify(record,null,2)+'\n');
  writeFileSync(join(out,'browser.log'),browserLog);
  writeFileSync(join(out,'network.json'),JSON.stringify(network,null,2)+'\n');
  if(record.status==='PASS')console.log('MECHANICAL_WORKBENCH_BROWSER_PASS '+JSON.stringify(record));
}
