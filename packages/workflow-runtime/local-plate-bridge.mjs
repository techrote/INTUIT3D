/**
 * Node-only, loopback-only gateway between the browser model archive and
 * the real experimental Node/OCP plate workflow. No arbitrary path API.
 * This is NOT a production exact or independently qualified STEP provider.
 */
import {createServer} from 'node:http';
import {createHash, randomBytes} from 'node:crypto';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,isAbsolute} from 'node:path';
import {createExperimentalPlateWorkflow} from './experimental-plate.mjs';
import {createAnalyticBodyWorkflow,ANALYTIC_BODY_STEP_VERIFICATION} from './analytic-body.mjs';

export const LOCAL_PLATE_BRIDGE_FORMAT = 'intuit3d.local-plate-bridge';
export const LOCAL_PLATE_BRIDGE_VERSION = 1;
/** Authenticated, browser-consumable provider identity. This is configuration,
 * NOT a native execution/self-test or a production/exactness certificate. */
export const LOCAL_PLATE_CAPABILITY_FORMAT = 'intuit3d.local-plate-bridge-capability';
export const LOCAL_PLATE_CAPABILITY_VERSION = 1;
const IDENTITIES=Object.freeze({
  ocp:Object.freeze({backend:'OCP-python-prototype',occtVersion:'7.9.3.1',
    stepVerification:'same_engine_step_readback'}),
  occt8:Object.freeze({backend:'OCCT-cxx-8.0.1',occtVersion:'8.0.1',
    stepVerification:'occt8_part21_plate_subset'}),
});
const MAX_ARCHIVE_BYTES = 2 * 1024 * 1024;
const MAX_STEP_BYTES = 8 * 1024 * 1024;
const ID = /^[A-Za-z][A-Za-z0-9_.:-]{0,127}$/;

function unresolved(code, reason) {
  return {kind:'unresolved', code, reason, artifact:null,
    exactAuthority:false, independentInteroperability:false};
}
function sha256(bytes) { return createHash('sha256').update(bytes).digest('hex'); }
function validBody(value,bodyRoute=false) {
  const targetKey=bodyRoute?'targetBodyId':'cutFeatureId';
  return value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === 4 &&
    ['archive',targetKey,'requestId','exportStep'].every(k=>Object.hasOwn(value,k)) &&
    typeof value.archive === 'string' && value.archive.length > 0 &&
    Buffer.byteLength(value.archive,'utf8') <= MAX_ARCHIVE_BYTES &&
    typeof value[targetKey] === 'string' && ID.test(value[targetKey]) &&
    typeof value.requestId === 'string' && ID.test(value.requestId) &&
    typeof value.exportStep === 'boolean';
}

/**
 * The host and provider are trusted local Node code. Untrusted HTTP clients can
 * send only a bounded authoritative archive and semantic cut/request IDs.
 * The host chooses all native filesystem paths, never the browser.
 *
 * Browser-side revision changes cannot be observed by a stateless HTTP server.
 * Its companion browser client MUST recheck the authoritative live archive
 * after the request before exposing any result or STEP bytes.
 */
export async function startLocalPlateBridge({
  runtime, model, plateContract, runExperimentalPlate, providerKind='ocp',
  analyticProfileContract,runPinnedOcct8AnalyticProfile,
  origin = 'http://127.0.0.1:5173', port = 0, timeoutMs = 25000,
} = {}) {
  if (!Object.hasOwn(IDENTITIES,providerKind))
    throw new TypeError('bridge: pinned provider kind must be ocp or occt8');
  if (typeof runtime?.reopen !== 'function' || typeof runtime?.save !== 'function' ||
      typeof runtime?.inspect !== 'function')
    throw new TypeError('bridge: real model-backed runtime required');
  if (typeof origin !== 'string' ||
      !/^http:\/\/(127\.0\.0\.1|localhost):[0-9]{1,5}$/.test(origin) ||
      !Number.isSafeInteger(port) || port < 0 || port > 65535 ||
      !Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 600000)
    throw new TypeError('bridge: loopback origin, port and bounded timeout required');

  const workflow=createExperimentalPlateWorkflow({
    runtime,model,plateContract,runExperimentalPlate,providerKind,
  });
  if((analyticProfileContract!==undefined||runPinnedOcct8AnalyticProfile!==undefined)&&
    (providerKind!=='occt8'||!analyticProfileContract||typeof runPinnedOcct8AnalyticProfile!=='function'))
    throw new TypeError('bridge: analytic bodies require a complete explicitly pinned native provider');
  const bodyWorkflow=analyticProfileContract?createAnalyticBodyWorkflow({runtime,contract:analyticProfileContract,runPinnedOcct8AnalyticProfile}):null;
  const plateVerification=providerKind==='occt8'
    ? 'occt8_part21_plate_subset' : 'same_engine_step_readback';
  const token=randomBytes(32).toString('hex');
  let active=null;
  let boundPort=0,closing=false,closePromise=null;
  const server=createServer(async (req,res)=>{
    const safeWrite=(code,obj,allowOrigin=false)=>{
      if (res.destroyed || res.writableEnded) return;
      const headers={'Content-Type':'application/json; charset=utf-8',
        'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
        'Vary':'Origin'};
      if (allowOrigin) headers['Access-Control-Allow-Origin']=origin;
      res.writeHead(code,headers);
      res.end(JSON.stringify(obj));
    };
    const sameOrigin=req.headers.origin === origin;
    if (closing) {
      safeWrite(503,unresolved('host_shutdown','local native bridge is closing'),sameOrigin);
      return;
    }
    // Reject DNS rebinding, remote origins and unsupported methods before
    // reading untrusted request bytes. An absent Origin is only for CLI clients
    // presenting the same per-host secret.
    if (req.headers.host !== '127.0.0.1:'+boundPort ||
        (req.headers.origin !== undefined && !sameOrigin)) {
      safeWrite(403,unresolved('forbidden','non-loopback host or origin')); return;
    }
    const capabilityRoute=req.url==='/v1/plate/capabilities';
    const bodyRoute=req.url==='/v1/body/evaluate';
    const requiredVerification=bodyRoute?ANALYTIC_BODY_STEP_VERIFICATION:plateVerification;
    if (req.method==='OPTIONS' &&
        (capabilityRoute||req.url==='/v1/plate/evaluate'||bodyRoute) && sameOrigin) {
      res.writeHead(204,{'Access-Control-Allow-Origin':origin,
        'Access-Control-Allow-Methods':'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers':'content-type, x-intuit3d-token',
        'Access-Control-Max-Age':'300','Vary':'Origin',
        'Cache-Control':'no-store'});
      res.end(); return;
    }
    if (capabilityRoute && req.method==='GET') {
      if (req.headers['x-intuit3d-token']!==token) {
        safeWrite(403,unresolved('forbidden','invalid bridge token'),sameOrigin);
        return;
      }
      safeWrite(200,{
        format:LOCAL_PLATE_CAPABILITY_FORMAT,
        version:LOCAL_PLATE_CAPABILITY_VERSION,
        ...IDENTITIES[providerKind],
        ...(bodyWorkflow?{analyticProfileVersion:7}:{}),
        exactAuthority:false,
        independentInteroperability:false,
        note:'Configured local provider identity only; native binary availability, execution and STEP accuracy are not proven by this handshake.',
      },sameOrigin);
      return;
    }
    if (req.method!=='POST' || (req.url!=='/v1/plate/evaluate'&&!bodyRoute)) {
      safeWrite(404,unresolved('unknown_route','unsupported route'),sameOrigin); return;
    }
    if (req.headers['x-intuit3d-token']!==token) {
      safeWrite(403,unresolved('forbidden','invalid bridge token'),sameOrigin); return;
    }
    if(bodyRoute&&!bodyWorkflow){
      safeWrite(422,unresolved('unsupported_provider','analytic body route requires configured pinned OCCT 8.0.1 v7 provider'),sameOrigin);return;
    }
    if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||'')) {
      safeWrite(415,unresolved('invalid_request','JSON content type required'),sameOrigin); return;
    }
    if (active) {
      safeWrite(409,unresolved('busy','another native evaluation is in progress'),sameOrigin); return;
    }
    let raw,bodyTimer=null;
    try {
      // The native deadline begins after admission. Bound the upload itself:
      // a partial authenticated POST must not hold a connection indefinitely.
      bodyTimer=setTimeout(()=>req.destroy(),Math.max(5000,Math.min(timeoutMs,25000)));
      const chunks=[]; let total=0;
      for await (const chunk of req) {
        total+=chunk.length;
        if (total>MAX_ARCHIVE_BYTES+8192) {
          safeWrite(413,unresolved('request_too_large','archive request exceeds limit'),sameOrigin);
          return;
        }
        chunks.push(chunk);
      }
      raw=JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (!validBody(raw,bodyRoute)) throw new TypeError('invalid envelope');
    } catch {
      safeWrite(400,unresolved('invalid_request','invalid bounded evaluation envelope'),sameOrigin);
      return;
    } finally {
      clearTimeout(bodyTimer);
    }
    let history, report;
    try {
      history=runtime.reopen(raw.archive);
      report=runtime.inspect(history);
      if (runtime.save(history)!==raw.archive)
        throw new Error('archive not in canonical representation');
    } catch {
      safeWrite(422,unresolved('invalid_archive','model archive cannot be admitted'),sameOrigin);
      return;
    }
    // A second request can finish its body while a first is still parsing.
    // Close that admission race before acquiring the single native slot.
    if (closing) {
      safeWrite(503,unresolved('host_shutdown','local native bridge is closing'),sameOrigin);
      return;
    }
    if (active) {
      safeWrite(409,unresolved('busy','another native evaluation is in progress'),sameOrigin);
      return;
    }
    const abort=new AbortController();
    // Close/cancel must free the native slot even if a trusted worker ignores
    // AbortSignal. A late reply is fenced from HTTP/STEP publication.
    let notifyDisconnect;
    const disconnected=new Promise(resolve=>{notifyDisconnect=resolve;});
    const onClose=()=>{
      if(!res.writableEnded) {
        abort.abort();
        notifyDisconnect({kind:'disconnected'});
      }
    };
    res.once('close',onClose);
    active={abort,shutdown() {
      // A graceful bridge shutdown must not wait for a stuck native adapter.
      abort.abort();
      safeWrite(503,unresolved('host_shutdown','local native bridge is closing'),sameOrigin);
      notifyDisconnect({kind:'disconnected'});
    }};
    let folder=null,watchdog=null;
    try {
      const archiveSha256=sha256(Buffer.from(raw.archive,'utf8'));
      if (raw.exportStep) folder=await mkdtemp(join(tmpdir(),'intuit3d-bridge-'));
      const filename=bodyRoute?'body.step':'plate.step';
      const output=folder?join(folder,filename):undefined;
      const nativeTask=(bodyRoute?bodyWorkflow:workflow).evaluate(history,{
        ...(bodyRoute?{targetBodyId:raw.targetBodyId}:{cutFeatureId:raw.cutFeatureId}),requestId:raw.requestId,
        readCurrentHistory:()=>history,exportStep:raw.exportStep,
        ...(output?{stepOutput:output}:{}),timeoutMs,signal:abort.signal,
      });
      // The worker's own timeout is not a sufficient host deadline: a hung
      // adapter can ignore both its timeout and AbortSignal. Promise.race
      // attaches rejection handlers to late results, while the attempt's
      // unique temporary STEP directory prevents stale artifact substitution.
      const deadline=new Promise(resolve=>{
        watchdog=setTimeout(()=>{
          abort.abort();
          resolve({kind:'native_deadline_exceeded'});
        },timeoutMs);
      });
      const outcome=await Promise.race([nativeTask,deadline,disconnected]);
      if(outcome?.kind==='disconnected') return;
      if(outcome?.kind==='native_deadline_exceeded') {
        safeWrite(504,unresolved('timeout',
          'trusted native evaluation exceeded '+timeoutMs+' ms host deadline'),sameOrigin);
        return;
      }
      const result=outcome;
      if (abort.signal.aborted) return;
      let step=null, publicResult=result;
      if (['experimental_plate_evaluated','experimental_body_evaluated'].includes(result.kind) && raw.exportStep) {
        const info=result.artifact;
        if (!info || info.path!==output || !Number.isSafeInteger(info.bytes) ||
            info.bytes<1 || info.bytes>MAX_STEP_BYTES ||
            !/^[a-f0-9]{64}$/.test(info.sha256||'') ||
            info.verification!==requiredVerification) {
          publicResult=unresolved('invalid_step','invalid native artifact report');
        } else {
          const bytes=await readFile(output);
          if (bytes.length!==info.bytes || sha256(bytes)!==info.sha256) {
            publicResult=unresolved('invalid_step','STEP bytes failed host digest verification');
          } else {
            step={filename,bytes:info.bytes,sha256:info.sha256,
              verification:requiredVerification,base64:bytes.toString('base64')};
          }
        }
      }
      if (['experimental_plate_evaluated','experimental_body_evaluated'].includes(publicResult.kind)) {
        publicResult={...publicResult,artifact:publicResult.artifact?{
          bytes:publicResult.artifact.bytes,sha256:publicResult.artifact.sha256,
          verification:publicResult.artifact.verification,
        }:null};
      }
      safeWrite(200,{
        format:LOCAL_PLATE_BRIDGE_FORMAT,version:LOCAL_PLATE_BRIDGE_VERSION,
        source:{projectId:report.projectId,revision:report.revision,archiveSha256},
        result:publicResult,step,
      },sameOrigin);
    } catch {
      safeWrite(500,unresolved('host_failure','local native bridge failed'),sameOrigin);
    } finally {
      clearTimeout(watchdog);
      active=null;
      res.off('close',onClose);
      if (folder) await rm(folder,{recursive:true,force:true});
    }
  });
  await new Promise((resolve,reject)=>{
    server.once('error',reject);
    server.listen({host:'127.0.0.1',port},()=>{
      server.off('error',reject); resolve();
    });
  });
  boundPort=server.address().port;
  return Object.freeze({
    url:'http://127.0.0.1:'+boundPort, token,
    close() {
      if (closePromise) return closePromise;
      closing=true;
      active?.shutdown();
      // server.close() cannot finish while a browser leaves a request body
      // unfinished: that request has not reached the active native slot.
      // Give in-flight replies (notably 503) a short grace period, then close
      // unfinished HTTP/1 connections. Repeat close calls share one promise.
      closePromise=new Promise((resolve,reject)=>{
        const force=setTimeout(()=>server.closeAllConnections(),300);
        force.unref();
        server.close(err=>{
          clearTimeout(force);
          if (err) reject(err);
          else resolve();
        });
      });
      return closePromise;
    },
  });
}

// Explicit, trusted Node-only path to the real KERNEL OCCT 8.0.1 provider.
// The browser never supplies worker paths, native settings or backend identity.
export async function startLocalPinnedOcct8Bridge({
  workerExecutable,runPinnedOcct8Plate,pythonExecutable,
  runPinnedOcct8AnalyticProfile,
  crossVersionStepAudit=false,...options
}={}) {
  if(typeof workerExecutable!=='string'||!isAbsolute(workerExecutable)||
      typeof runPinnedOcct8Plate!=='function'||
      (pythonExecutable!==undefined&&
        (typeof pythonExecutable!=='string'||!pythonExecutable))||
      typeof crossVersionStepAudit!=='boolean')
    throw new TypeError('pinned OCCT8 bridge needs an absolute worker path and native provider');
  if(Object.hasOwn(options,'runExperimentalPlate')||
      Object.hasOwn(options,'providerKind'))
    throw new TypeError('pinned OCCT8 bridge must not override provider identity');
  return startLocalPlateBridge({
    ...options,providerKind:'occt8',
    ...(runPinnedOcct8AnalyticProfile?{runPinnedOcct8AnalyticProfile:(request,nativeOptions)=>runPinnedOcct8AnalyticProfile(request,{
      ...nativeOptions,workerExecutable,...(pythonExecutable?{pythonExecutable}:{}),
    })}:{}),
    runExperimentalPlate:(request,nativeOptions)=>runPinnedOcct8Plate(request,{
      ...nativeOptions,workerExecutable,part21StepAudit:true,
      crossVersionStepAudit,
      ...(pythonExecutable?{pythonExecutable}:{}),
    }),
  });
}
