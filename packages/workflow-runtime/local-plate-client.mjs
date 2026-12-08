/**
 * Browser-safe companion for the trusted localhost-only Node experimental OCP
 * bridge. Authoritative model state is re-fenced after every asynchronous step.
 * No browser direct subprocess, kernel import, or exact-authority promotion.
 */
export const LOCAL_PLATE_CLIENT_FORMAT='intuit3d.local-plate-bridge';
export const LOCAL_PLATE_CLIENT_VERSION=1;
export const LOCAL_PLATE_CAPABILITY_FORMAT='intuit3d.local-plate-bridge-capability';
export const LOCAL_PLATE_CAPABILITY_VERSION=1;
const MAX_STEP_BYTES=8*1024*1024;
const BODY_VERIFICATION='occt8_same_engine_step_readback';
const ID=/^[A-Za-z][A-Za-z0-9_.:-]{0,127}$/;
// Only pinned backend/version/provenance pairs are admitted. The model never
// selects an arbitrary provider; even OCCT8+Part21 is experimental authority.
const PROVIDERS=Object.freeze({
  'OCP-python-prototype':{version:'7.9.3.1',verification:'same_engine_step_readback'},
  'OCCT-cxx-8.0.1':{version:'8.0.1',verification:'occt8_part21_plate_subset'},
});
const hashHex=bytes=>[...bytes].map(x=>x.toString(16).padStart(2,'0')).join('');
function unresolved(code,reason) {
  return {kind:'unresolved',code,reason,artifact:null,
    exactAuthority:false,independentInteroperability:false};
}
function baseUrl(url) {
  const parsed=new URL(url);
  if (parsed.protocol!=='http:' || !['127.0.0.1','localhost','[::1]'].includes(parsed.hostname) ||
      parsed.username || parsed.password || parsed.search || parsed.hash ||
      (parsed.pathname!=='/' && parsed.pathname!==''))
    throw new TypeError('local plate client requires uncredentialed loopback HTTP base URL');
  return parsed.origin;
}

/**
 * Pair with a trusted, loopback-only native host before requesting a specific
 * provider. This only establishes which backend the host is CONFIGURED for;
 * it is not a binary availability check, an executed native test or exactness.
 * The capability route is authenticated with the same per-launch secret and
 * contains no worker paths or filesystem information.
 */
export async function inspectLocalPlateBridge({
  url,token,signal,fetchImpl=globalThis.fetch,
}={}) {
  const endpoint=baseUrl(url);
  if(!/^[a-f0-9]{64}$/.test(token||'') || typeof fetchImpl!=='function')
    throw new TypeError('native bridge identity requires paired token and fetch');
  if(signal?.aborted) return unresolved('cancelled','native bridge pairing cancelled');
  let envelope;
  try {
    const response=await fetchImpl(endpoint+'/v1/plate/capabilities',{
      method:'GET',headers:{'x-intuit3d-token':token},signal,
      mode:'cors',credentials:'omit',cache:'no-store',
    });
    envelope=await response.json();
    if(signal?.aborted)return unresolved('cancelled','native bridge pairing cancelled');
    if(!response.ok)
      return unresolved(envelope?.code||'host_failure',
        envelope?.reason||'local native bridge rejected pairing');
  } catch {
    return unresolved(signal?.aborted?'cancelled':'host_unreachable',
      signal?.aborted?'native bridge pairing cancelled':'local native bridge unavailable');
  }
  const expected=PROVIDERS[envelope?.backend];
  if(envelope?.format!==LOCAL_PLATE_CAPABILITY_FORMAT ||
      envelope.version!==LOCAL_PLATE_CAPABILITY_VERSION ||
      !expected || envelope.occtVersion!==expected.version ||
      envelope.stepVerification!==expected.verification ||
      envelope.exactAuthority!==false ||
      envelope.independentInteroperability!==false)
    return unresolved('invalid_host_reply','local native provider identity is unrecognized');
  return Object.freeze({kind:'paired',backend:envelope.backend,
    occtVersion:expected.version,stepVerification:expected.verification,
    ...(envelope.analyticProfileVersion===7?{analyticProfileVersion:7}:{}),
    exactAuthority:false,independentInteroperability:false});
}

/** Verify actual bytes before offering a STEP download to the UI. */
export async function decodeVerifiedLocalStep(step) {
  const permitted=step?.filename==='body.step'?step.verification===BODY_VERIFICATION:
    step?.filename==='plate.step'&&Object.values(PROVIDERS).some(p=>p.verification===step.verification);
  if (!step || !permitted ||
      !Number.isSafeInteger(step.bytes) || step.bytes<1 || step.bytes>MAX_STEP_BYTES ||
      !/^[a-f0-9]{64}$/.test(step.sha256||'') ||
      typeof step.base64!=='string' || step.base64.length>4*Math.ceil(MAX_STEP_BYTES/3)+4 ||
      !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(step.base64))
    throw new TypeError('local STEP envelope invalid');
  if (!globalThis.crypto?.subtle?.digest || typeof globalThis.atob!=='function')
    throw new Error('SHA-256 and base64 decoders unavailable');
  const binary=atob(step.base64);
  if (binary.length!==step.bytes) throw new Error('STEP byte length disagrees with host');
  const bytes=Uint8Array.from(binary,c=>c.charCodeAt(0));
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  const hash=hashHex(digest);
  if (hash!==step.sha256) throw new Error('STEP SHA-256 disagrees with host');
  return {filename:step.filename,bytes,sha256:hash,
    verification:step.verification};
}

/**
 * Use readCurrentHistory (e.g. React state ref), never an old event-handler
 * closure. Caller may save verified STEP bytes only if this result remains
 * current at the moment the UI actually offers the download.
 */
export async function evaluateLocalPlate({
  url,token,runtime,readCurrentHistory,cutFeatureId,targetBodyId,requestId,
  exportStep=false,signal,fetchImpl=globalThis.fetch,requiredBackend,
}={}) {
  const endpoint=baseUrl(url);
  const bodyRoute=targetBodyId!==undefined;
  if(bodyRoute){
    if(!ID.test(targetBodyId||''))throw new TypeError('explicit valid target body required');
    if(requiredBackend!==undefined&&requiredBackend!=='OCCT-cxx-8.0.1')
      throw new TypeError('analytic body requires pinned OCCT 8.0.1');
    requiredBackend='OCCT-cxx-8.0.1';
  }
  if(requiredBackend!==undefined && !Object.hasOwn(PROVIDERS,requiredBackend))
    throw new TypeError('local plate client requires a recognized pinned backend');
  if (!/^[a-f0-9]{64}$/.test(token||'') ||
      typeof runtime?.save!=='function' || typeof runtime?.inspect!=='function' ||
      typeof readCurrentHistory!=='function' || typeof fetchImpl!=='function')
    throw new TypeError('local plate client requires token, model runtime, history reader and fetch');
  let archive, report;
  try {
    const history=readCurrentHistory();
    archive=runtime.save(history);
    report=runtime.inspect(history);
  } catch {return unresolved('invalid_archive','current model archive is unavailable');}
  const stillCurrent=()=>{
    try {return runtime.save(readCurrentHistory())===archive;}
    catch {return false;}
  };
  if (!stillCurrent()) return unresolved('stale_revision','model edited before HTTP dispatch');
  if (signal?.aborted) return unresolved('cancelled','request cancelled before dispatch');
  if(requiredBackend!==undefined) {
    // A pinned-native UI command must NOT silently launch the experimental OCP
    // provider. Check before dispatch, and check the actual reply again below.
    const paired=await inspectLocalPlateBridge({url,token,signal,fetchImpl});
    if(signal?.aborted)return unresolved('cancelled','request cancelled during native provider pairing');
    if(paired.kind!=='paired') return paired;
    if(paired.backend!==requiredBackend)
      return unresolved('provider_mismatch',
        'paired host is '+paired.backend+', not required '+requiredBackend);
    if(bodyRoute&&paired.analyticProfileVersion!==7)
      return unresolved('unsupported_provider','paired pinned host does not provide analytic-profile-v7');
    if(!stillCurrent())
      return unresolved('stale_revision','model edited during native provider pairing');
  }
  let envelope;
  try {
    const response=await fetchImpl(endpoint+(bodyRoute?'/v1/body/evaluate':'/v1/plate/evaluate'),{
      method:'POST',headers:{'content-type':'application/json','x-intuit3d-token':token},
      body:JSON.stringify({archive,...(bodyRoute?{targetBodyId}:{cutFeatureId}),requestId,exportStep}),signal,
      mode:'cors',credentials:'omit',cache:'no-store',
    });
    envelope=await response.json();
    if(signal?.aborted)return unresolved('cancelled','request cancelled during native evaluation');
    if (!response.ok) {
      return unresolved(envelope?.code||'host_failure',
        envelope?.reason||'local plate host rejected request');
    }
  } catch(error) {
    return unresolved(signal?.aborted?'cancelled':'host_unreachable',
      signal?.aborted?'request cancelled':'local plate host unavailable');
  }
  if (!stillCurrent()) return unresolved('stale_revision','model edited during native evaluation');
  if (envelope?.format!==LOCAL_PLATE_CLIENT_FORMAT ||
      envelope.version!==LOCAL_PLATE_CLIENT_VERSION ||
      envelope.source?.projectId!==report.projectId ||
      envelope.source?.revision!==report.revision ||
      envelope.result?.exactAuthority!==false ||
      envelope.result?.independentInteroperability!==false ||
      !['unresolved',bodyRoute?'experimental_body_evaluated':'experimental_plate_evaluated'].includes(envelope.result.kind))
    return unresolved('invalid_host_reply','host reply has no admissible experimental provenance');
  // Bind host evidence to the exact document bytes, not just project/revision.
  if(!/^[a-f0-9]{64}$/.test(envelope.source?.archiveSha256||'')||
      !globalThis.crypto?.subtle?.digest)
    return unresolved('invalid_host_reply','source archive digest absent');
  const sourceHash=hashHex(new Uint8Array(
    await crypto.subtle.digest('SHA-256',new TextEncoder().encode(archive))));
  if(signal?.aborted)return unresolved('cancelled','request cancelled while verifying native source');
  if(sourceHash!==envelope.source.archiveSha256)
    return unresolved('invalid_host_reply','host evaluated a different archive');
  if(!stillCurrent()) return unresolved('stale_revision','model edited while verifying native source');
  if (envelope.result.kind==='unresolved') return envelope.result;
  if (envelope.result.projectId!==report.projectId ||
      envelope.result.revision!==report.revision ||
      (bodyRoute?envelope.result.targetBodyId!==targetBodyId:envelope.result.cutFeatureId!==cutFeatureId) ||
      envelope.result.requestId!==requestId ||
      (exportStep? !envelope.step : envelope.step!==null))
    return unresolved('invalid_host_reply','host response does not match authored request');
  const provider=PROVIDERS[envelope.result.backend];
  const verification=bodyRoute?BODY_VERIFICATION:provider?.verification;
  if(bodyRoute&&(envelope.result.selection?.scope!=='selected_body'||
    envelope.result.selection.targetBodyId!==targetBodyId||envelope.result.bodyId!==targetBodyId||
    !Array.isArray(envelope.result.selection.excludedBodyIds)||
    envelope.result.selection.excludedBodyIds.some(id=>!ID.test(id)||id===targetBodyId)||
    new Set(envelope.result.selection.excludedBodyIds).size!==envelope.result.selection.excludedBodyIds.length))
    return unresolved('invalid_host_reply','selected-body export scope is absent or mismatched');
  if(!provider||
      (requiredBackend!==undefined && envelope.result.backend!==requiredBackend)||
      envelope.result.occtVersion!==provider.version||
      (exportStep
        ? envelope.step?.verification!==verification||
          envelope.result.artifact?.verification!==verification||
          envelope.step?.filename!==(bodyRoute?'body.step':'plate.step')
        : envelope.result.artifact!==null))
    return unresolved('invalid_host_reply','native result has mismatched pinned provider provenance');
  let step=null;
  if (exportStep) {
    try {step=await decodeVerifiedLocalStep(envelope.step);}
    catch {return unresolved('invalid_step','STEP payload verification failed');}
    if(signal?.aborted)return unresolved('cancelled','request cancelled while verifying STEP bytes');
    if(envelope.result.artifact?.sha256!==step.sha256||envelope.result.artifact?.bytes!==step.bytes.length)
      return unresolved('invalid_host_reply','native artifact receipt differs from verified STEP bytes');
    if(!bodyRoute&&provider===PROVIDERS['OCCT-cxx-8.0.1'] &&
       (envelope.result.part21Audit?.kind!=='part21-plate-structural-v1' ||
        envelope.result.part21Audit.sha256!==step.sha256))
      return unresolved('invalid_host_reply','native Part21 audit does not match verified STEP bytes');
    if (!stillCurrent()) return unresolved('stale_revision','model edited while decoding STEP bytes');
  }
  return {kind:bodyRoute?'experimental_body_evaluated':'experimental_plate_evaluated',source:envelope.source,
    result:envelope.result,step,exactAuthority:false,
    independentInteroperability:false,
    note:bodyRoute?'Pinned OCCT8 selected analytic body and same-engine STEP readback; independent interoperability remains separate.':provider===PROVIDERS['OCCT-cxx-8.0.1']
      ? 'Pinned OCCT8 with separate plate-subset Part21 audit; not general STEP interoperability or production exact authority.'
      : 'Experimental Node/OCP only. This is not independent STEP interoperability.'};
}
