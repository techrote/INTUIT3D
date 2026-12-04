import {useMemo,useState} from 'react';
import {currentTopologyInventory,explicitCutTargetRepair,repairExplicitCutTarget} from './topologyRepair';
import type {ModelSession} from './runtimeSession';

export function TopologyRepairPanel({history,selected,disabled,onCommit,onMessage}:{
  history:ModelSession;selected:string;disabled:boolean;
  onCommit:(next:ModelSession,source:ModelSession)=>boolean;
  onMessage:(message:string)=>void;
}){
  const inventory=useMemo(()=>{
    try{return {value:currentTopologyInventory(history),error:null};}
    catch(error){return {value:null,error:String(error)};}
  },[history]);
  const candidate=useMemo(()=>explicitCutTargetRepair(history,selected),[history,selected]);
  const [choice,setChoice]=useState<ReturnType<typeof explicitCutTargetRepair>>(null);
  const current=choice&&candidate&&choice.expectedArchive===candidate.expectedArchive&&
    choice.cutId===candidate.cutId&&choice.bodyId===candidate.bodyId&&choice.writerId===candidate.writerId;
  return <details className="runtime-evaluation-guide" data-testid="runtime-topology-repair">
    <summary><strong>TOPOLOGY / BODY REPAIR</strong>{candidate?' · cut requires repair':''}</summary>
    {inventory.error?<p role="alert" className="microcopy">{inventory.error}</p>:<>
      {inventory.value?.selections.length?inventory.value.selections.map(row=>
        <p key={row.featureId+'.'+row.field} className="microcopy">
          <strong>{row.featureId}.{row.field}</strong> · {row.reference.anchor.kind} ·
          {' '}{row.action==='await_provider'?'Await fresh provider observation':row.status}
          {row.diagnosticCodes.length?' · '+row.diagnosticCodes.join(', '):''}
        </p>):<p className="microcopy">No persisted face/edge/body topology references in this source.</p>}
      <p className="microcopy">Native topology correspondence is not supplied by the current plate provider.
        No face or edge replacements are inferred from mesh triangles. Split/deleted reference repair requires
        fresh source-fenced provider observations.</p>
    </>}
    {candidate?<div data-testid="runtime-cut-repair">
      <p className="microcopy">Cut {candidate.cutId} names {candidate.oldBodyId}, but its
        declared body and sole dependent writer are {candidate.bodyId} / {candidate.writerId}.
        Explicitly select the intended existing body to repair only the cut payload.</p>
      <label className="runtime-scalar"><span>Choose existing body</span>
        <select aria-label="Choose existing cut body" data-testid="runtime-cut-repair-target"
          disabled={disabled} value={current?candidate.bodyId:''}
          onChange={event=>setChoice(event.target.value===candidate.bodyId?candidate:null)}>
          <option value="">Choose…</option>
          <option value={candidate.bodyId}>{candidate.bodyId} · {candidate.writerId}</option>
        </select></label>
      <button type="button" className="ribbon-button" data-testid="runtime-cut-repair-confirm"
        disabled={disabled||!current} onClick={()=>{
          if(!choice||!current)return;
          try{
            const next=repairExplicitCutTarget(history,choice);
            if(!onCommit(next,history))throw Error('Displayed source is stale; reselect.');
            setChoice(null);onMessage('Cut target repaired in one undoable journal action; native geometry remains pending.');
          }catch(error){onMessage('Cut repair refused: '+String(error));}
        }}>Confirm semantic cut repair</button>
    </div>:<p className="microcopy">Select an invalid cut in the feature tree. Repair is available only
      where one existing authored body writer establishes an unambiguous semantic target.</p>}
  </details>;
}
