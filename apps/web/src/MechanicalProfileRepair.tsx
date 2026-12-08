import {useEffect,useMemo,useState} from 'react';
import {
  createMechanicalProfileCandidate,inspectMechanicalProfileRepair,
  removeMechanicalProfileSource,repairMechanicalProfile,
  type MechanicalBodyInspection,
} from '@intuit3d/workflow-runtime/mechanical-authoring/v1';
import {runtime,type ModelSession} from './runtimeSession';
import {MechanicalShapeFields} from './MechanicalShapeFields';
import {draftFromShape,initialMechanicalDraft,mechanicalLabelId,shapeFromDraft} from './mechanicalDraft';

/** Source repair is an explicit semantic transaction. These fields and choices
 * are presentation state; RUNTIME keeps the original dependency until commit. */
export function MechanicalProfileRepair({history,body,disabled,onCommit,onMessage}:{
  history:ModelSession;body:MechanicalBodyInspection;disabled:boolean;
  onCommit:(next:ModelSession,source:ModelSession)=>boolean;onMessage:(message:string)=>void;
}){
  const [consumer,setConsumer]=useState(body.extrudeFeatureId);
  const [draft,setDraft]=useState(initialMechanicalDraft);
  const [replacement,setReplacement]=useState('');
  const [confirmRemoval,setConfirmRemoval]=useState(false);
  const [failure,setFailure]=useState<string|null>(null);
  const inspected=useMemo(()=>{
    try{return {value:inspectMechanicalProfileRepair(history,
      {bodyId:body.bodyId,consumerFeatureId:consumer},{runtime}),error:null};}
    catch(error){return {value:null,error:String(error instanceof Error?error.message:error)};}
  },[history,body.bodyId,consumer]);
  const inspection=inspected.value;
  useEffect(()=>{setConsumer(body.extrudeFeatureId);setFailure(null);},[body.bodyId,body.extrudeFeatureId]);
  useEffect(()=>{
    setReplacement('');setConfirmRemoval(false);setFailure(null);
    if(inspection)setDraft(inspection.lastAuthoredShape?draftFromShape(inspection.lastAuthoredShape):
      {...initialMechanicalDraft(),kind:inspection.profileKind});
  },[inspection?.sourceFence,consumer]);
  const candidate=inspection?.candidates.find(item=>item.sketchFeatureId===replacement);
  const common=()=>({projectId:history.document.projectId,expectedRevision:history.document.revision,
    eventPrefix:'workbench.profile-repair.'+history.document.revision,bodyId:body.bodyId,consumerFeatureId:consumer});
  const refused=(error:unknown)=>{
    const message=error instanceof Error?error.message:String(error);setFailure(message);
    onMessage('Profile repair refused: '+message);
  };
  const publish=(next:ModelSession,message:string)=>{
    if(!onCommit(next,history))throw Error('The model changed before this repair could be published. Review the current source and choose again.');
    setFailure(null);setReplacement('');setConfirmRemoval(false);onMessage(message);
  };
  const createCandidate=()=>{
    try{
      if(!inspection||inspection.status==='not_needed')throw Error('This operation already has a current source profile.');
      const result=createMechanicalProfileCandidate(history,{...common(),
        sketchFeatureId:'sketch.replacement.'+mechanicalLabelId(body.name,history.document.revision),
        shape:shapeFromDraft(draft)},{runtime});
      publish(result.history,'Replacement profile created. The original broken reference is preserved; explicitly choose a candidate and apply repair.');
    }catch(error){refused(error);}
  };
  const repair=()=>{
    try{
      if(!inspection||!candidate?.eligible||!candidate.sketchSignature)throw Error('Choose an eligible replacement profile explicitly.');
      const result=repairMechanicalProfile(history,{...common(),sourceFence:inspection.sourceFence,
        replacementSketchFeatureId:candidate.sketchFeatureId,
        expectedReplacementSignature:candidate.sketchSignature},{runtime});
      publish(result.history,'Source reference repaired in one undo frame. Native geometry is pending for the repaired body.');
    }catch(error){refused(error);}
  };
  const remove=()=>{
    try{
      if(!inspection||!confirmRemoval)throw Error('Review and acknowledge the dependent operations before removing this source.');
      const result=removeMechanicalProfileSource(history,{...common(),sourceFence:inspection.sourceFence,
        confirmedDependentFeatureIds:inspection.dependentFeatureIds},{runtime});
      publish(result.history,'Source profile removed. Its dependent operations remain in the journal, explicitly blocked until repaired; Undo restores the source.');
    }catch(error){refused(error);}
  };
  return <details className="mechanical-tool" data-testid="mechanical-profile-repair">
    <summary>Source references and repair</summary>
    <label className="mechanical-field"><span>Operation to inspect</span>
      <select data-testid="mechanical-repair-consumer" value={consumer} disabled={disabled}
        onChange={event=>setConsumer(event.target.value)}>
        <option value={body.extrudeFeatureId}>Base extrusion · {body.extrudeFeatureId}</option>
        {body.cuts.map(cut=><option key={cut.cutFeatureId} value={cut.cutFeatureId}>Cut · {cut.cutFeatureId}</option>)}
      </select></label>
    {inspection&&<>
      <p className="mechanical-body-state" data-testid="mechanical-repair-state">
        <strong>{inspection.status==='not_needed'?'Source resolved':inspection.status==='ambiguous'?'Several possible replacements':'Source needs repair'}</strong>
        <span>Original profile: {inspection.originalSketchFeatureId} · {inspection.sourceState}</span>
      </p>
      {!!inspection.diagnostics.length&&<p className="mechanical-help">{inspection.diagnostics.join('; ')}</p>}
      {inspection.status!=='not_needed'?<>
        <p className="mechanical-help">The original source is retained as a semantic reference. Geometry from the blocked operation cannot be presented as current. Choose an eligible profile; matching appearance never selects a replacement automatically.</p>
        <label className="mechanical-field"><span>Replacement profile · explicit choice</span>
          <select data-testid="mechanical-repair-candidate" value={replacement} disabled={disabled}
            onChange={event=>setReplacement(event.target.value)}>
            <option value="">Choose a replacement…</option>
            {inspection.candidates.map(item=><option key={item.sketchFeatureId} value={item.sketchFeatureId}
              disabled={!item.eligible}>{item.sketchFeatureId}{item.eligible?'':' · unavailable'}</option>)}
          </select></label>
        {candidate&&<p className="mechanical-help">{candidate.eligible?'Candidate is eligible for this operation.':candidate.diagnostics.join('; ')}</p>}
        <button type="button" className="mechanical-primary" data-testid="mechanical-repair-apply"
          disabled={disabled||!candidate?.eligible} onClick={repair}>Repair source with selected profile</button>
        <details className="mechanical-tool" data-testid="mechanical-replacement-tool">
          <summary>Create a replacement profile</summary>
          <p className="mechanical-help">These are explicit dimensions for a new semantic sketch. Creating it leaves the original reference broken until you choose and apply it above.</p>
          <MechanicalShapeFields prefix="mechanical-replacement" draft={draft} onChange={setDraft}
            disabled={disabled} lockKind cut={consumer!==body.extrudeFeatureId}/>
          <button type="button" data-testid="mechanical-replacement-create" disabled={disabled}
            onClick={createCandidate}>Create replacement profile</button>
        </details>
      </>:<details className="mechanical-tool" data-testid="mechanical-source-removal">
        <summary>Remove source while keeping its operations</summary>
        <p className="mechanical-help">Removing this sketch leaves these dependent operations unresolved until you repair or undo the removal:</p>
        <ul className="mechanical-dependency-list">{inspection.dependentFeatureIds.map(id=><li key={id}>{id}</li>)}</ul>
        <label className="mechanical-remove-confirm"><input type="checkbox" checked={confirmRemoval}
          disabled={disabled} data-testid="mechanical-source-remove-ack" onChange={event=>setConfirmRemoval(event.target.checked)}/>
          <span>Keep these operations with an unresolved source reference.</span></label>
        <button type="button" data-testid="mechanical-source-remove" disabled={disabled||!confirmRemoval} onClick={remove}>
          Remove source, keep operations</button>
      </details>}
    </>}
    {(failure||inspected.error)&&<p className="mechanical-error" role="alert" data-testid="mechanical-repair-error">{failure||inspected.error}</p>}
  </details>;
}
