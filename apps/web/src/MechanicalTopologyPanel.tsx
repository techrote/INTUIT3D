import {useEffect,useMemo,useState} from 'react';
import {
  createMechanicalTopologyReference,inspectMechanicalTopologyReferences,repairMechanicalTopologyReference,
  type MechanicalTopologyObservation,type MechanicalTopologyRole,type MechanicalTopologyReferenceInspection,
} from '@intuit3d/workflow-runtime/mechanical-topology/v1';
import {runtime,type ModelSession} from './runtimeSession';

type ReviewedChoice={key:string;sourceFence:string;observationSha256:string|null};
const roleState=(role:MechanicalTopologyRole)=>role.status==='observed_support'
  ?'Current cylinder support observed · face identity unverified'
  :role.status==='ambiguous_support'?'Ambiguous native support · source bookmark only'
  :role.status==='missing_native_support'?'Native support missing · source bookmark only'
  :'Source bookmark · native face or edge identity unverified';
const referenceState=(row:MechanicalTopologyReferenceInspection)=>({
  observed_support:'Current cylinder support observed · face identity unverified',
  pending_model:'Source blocked · repair its profile first',
  pending_native:'Source bookmark · native identity unverified',
  requires_reconciliation:'Continuity lost or ambiguous · explicit repair required',
  deleted:'Original role absent · reference preserved',
  invalid_reference:'Reference ownership invalid',
}[row.status]);

/** Named intent is durable; observations and reviewed UI choices are disposable. */
export function MechanicalTopologyPanel({history,bodyId,observation,observationFailure,disabled,onCommit,onMessage}:{
  history:ModelSession;bodyId:string;observation?:MechanicalTopologyObservation;
  observationFailure?:string|null;disabled:boolean;
  onCommit:(next:ModelSession,source:ModelSession)=>boolean;onMessage:(message:string)=>void;
}){
  const [name,setName]=useState('');
  const [choice,setChoice]=useState<ReviewedChoice|null>(null);
  const [repairs,setRepairs]=useState<Record<string,ReviewedChoice>>({});
  const [failure,setFailure]=useState<string|null>(null);
  const inspected=useMemo(()=>{
    try{return {value:inspectMechanicalTopologyReferences(history,bodyId,{runtime,observation}),error:null};}
    catch(error){return {value:null,error:error instanceof Error?error.message:String(error)};}
  },[history,bodyId,observation]);
  const inventory=inspected.value;
  const observedDigest=inventory?.observationSha256??null;
  useEffect(()=>{setChoice(null);setRepairs({});setFailure(null);},[bodyId,inventory?.sourceFence,observedDigest]);
  const reviewed=(key:string):ReviewedChoice=>({key,sourceFence:inventory!.sourceFence,observationSha256:observedDigest});
  const current=(value:ReviewedChoice|null|undefined)=>value&&value.sourceFence===inventory?.sourceFence&&
    value.observationSha256===observedDigest?value.key:'';
  const chosen=inventory?.roles.find(role=>role.key===current(choice));
  const refused=(error:unknown)=>{
    const message=error instanceof Error?error.message:String(error);setFailure(message);
    onMessage('Semantic bookmark refused: '+message);
  };
  const command=(role:MechanicalTopologyRole,referenceFeatureId:string)=>{
    if(!inventory)throw Error('Inspect the current source before choosing a role.');
    return {projectId:history.document.projectId,expectedRevision:history.document.revision,
      expectedArchive:inventory.sourceFence,eventId:'workbench.bookmark.'+crypto.randomUUID(),
      bodyId,referenceFeatureId,selectedRoleKey:role.key,
      admission:role.status==='observed_support'?'require_observed_support' as const:'permit_source_role' as const,
      ...(role.status==='observed_support'&&observedDigest?{expectedObservationSha256:observedDigest}:{})};
  };
  const publish=(next:ModelSession,message:string)=>{
    if(!onCommit(next,history))throw Error('The reviewed model changed. Inspect and explicitly choose the current role again.');
    setChoice(null);setRepairs({});setFailure(null);onMessage(message);
  };
  const create=()=>{
    try{
      if(!chosen||!name.trim()||name.trim().length>100)throw Error('Choose a current role and a name of 1–100 characters.');
      const result=createMechanicalTopologyReference(history,{
        ...command(chosen,'reference.'+crypto.randomUUID()),name:name.trim()},{runtime,observation});
      publish(result.history,'Named semantic bookmark saved in one undo frame. Its source intent persists; native evidence must be refreshed for the new revision.');
      setName('');
    }catch(error){refused(error);}
  };
  const repair=(row:MechanicalTopologyReferenceInspection)=>{
    try{
      const selected=row.candidates.find(role=>role.key===current(repairs[row.featureId]));
      if(!selected||!row.reference)throw Error('Explicitly choose a current replacement for the retained original reference.');
      const result=repairMechanicalTopologyReference(history,{
        ...command(selected,row.featureId),expectedOriginalReference:row.reference},{runtime,observation});
      publish(result.history,'Semantic bookmark repaired in one undo frame. No native face or edge identity is inferred from appearance.');
    }catch(error){refused(error);}
  };
  const option=(role:MechanicalTopologyRole)=><option key={role.key} value={role.key}
    data-topology-origin={role.reference.provenance.origin} data-native-support={role.status}>
    {role.label} · {role.reference.anchor.kind} · {role.status==='observed_support'?'cylinder support observed':'source role'}
  </option>;
  return <section className="inspector-section mechanical-topology" data-testid="mechanical-topology-panel">
    <div className="section-head">SEMANTIC BOOKMARKS <span>{inventory?.references.length??0}</span></div>
    <details className="mechanical-tool" data-testid="mechanical-topology-tools">
      <summary>Named surface and edge bookmarks</summary>
      <p className="mechanical-help">Name a source-owned role and keep it through edits. Bookmarks annotate design intent; they do not yet attach sketch planes, chamfers or fillets.</p>
      <p className="mechanical-help" data-testid="mechanical-topology-observation" data-state={inventory?.observationState??'missing'}>
        {inventory?.observationState==='current'?'Current native cylinder supports available. Planes and edges remain source-only.':
          'Source bookmarks only. Rebuild local solid + STEP to inspect current cylinder supports; full face and edge identity remains unverified.'}
      </p>
      {observationFailure&&<p className="mechanical-help">{observationFailure}</p>}
      {!!inventory?.diagnostics.length&&<p className="mechanical-help">{inventory.diagnostics.join('; ')}</p>}
      <label className="mechanical-field"><span>Role · explicit source choice</span>
        <select data-testid="mechanical-topology-role" value={current(choice)}
          disabled={disabled||inventory?.kind!=='inspected'} onChange={e=>setChoice(e.target.value?reviewed(e.target.value):null)}>
          <option value="">Choose a source role…</option>{inventory?.roles.map(option)}
        </select></label>
      {chosen&&<p className="mechanical-help" data-testid="mechanical-topology-role-state">{roleState(chosen)}</p>}
      <label className="mechanical-field"><span>Bookmark name</span>
        <input data-testid="mechanical-topology-name" value={name} maxLength={100} disabled={disabled}
          onChange={event=>setName(event.target.value)}/></label>
      <button type="button" className="mechanical-primary" data-testid="mechanical-topology-create"
        disabled={disabled||!chosen||!name.trim()} onClick={create}>Save named bookmark</button>
      {inventory?.references.map(row=><article className="mechanical-reference" key={row.featureId}
        data-testid="mechanical-topology-reference" data-reference-id={row.featureId} data-status={row.status}>
        <strong>{row.name}</strong><span>{referenceState(row)}</span>
        {row.reference&&<small>Original owner: {row.reference.anchor.featureId} · {row.reference.anchor.roleId}<br/>
          Source profile: {row.reference.provenance.sourceSketchId}</small>}
        {!!row.diagnostics.length&&<p className="mechanical-help">{row.diagnostics.join('; ')}</p>}
        {(row.status==='deleted'||row.status==='requires_reconciliation')&&<>
          <label className="mechanical-field"><span>Replacement role · explicit choice</span>
            <select data-testid={'mechanical-topology-repair-'+row.featureId} value={current(repairs[row.featureId])}
              disabled={disabled} onChange={event=>setRepairs(previous=>({...previous,[row.featureId]:reviewed(event.target.value)}))}>
              <option value="">Choose a replacement…</option>{row.candidates.map(option)}
            </select></label>
          <button type="button" data-testid={'mechanical-topology-repair-apply-'+row.featureId}
            disabled={disabled||!current(repairs[row.featureId])} onClick={()=>repair(row)}>Repair named bookmark</button>
        </>}
      </article>)}
      {(failure||inspected.error)&&<p className="mechanical-error" role="alert" data-testid="mechanical-topology-error">{failure||inspected.error}</p>}
    </details>
  </section>;
}
