import {useEffect,useState} from 'react';
import {
  appendMechanicalCut,createMechanicalBody,editMechanicalBody,editMechanicalCut,
  type MechanicalBodyInspection,type MechanicalCutInspection,
} from '@intuit3d/workflow-runtime/mechanical-authoring/v1';
import {commitUndoableParameterAuthoring} from '@intuit3d/model/parameter-authoring';
import {runtime,serializeModelSession,type ModelSession} from './runtimeSession';
import {ParameterFormulaTable} from './ParameterFormulaTable';
import {draftFromShape,initialMechanicalDraft,mechanicalLabelId,mechanicalNumber,
  shapeFromDraft,type MechanicalShapeDraft} from './mechanicalDraft';

const KIND_LABEL={circle:'Circular boss',annulus:'Ring / shaft collar',rectangle:'Rectangular profile',obround:'Obround / rounded slot'};
type ShapeField=Exclude<keyof MechanicalShapeDraft,'kind'>;
const FIELD_LABEL:Record<ShapeField,string>={centerXmm:'Centre X',centerYmm:'Centre Y',
  outerDiameterMm:'Outer diameter',innerDiameterMm:'Bore diameter',widthMm:'Overall width',heightMm:'Overall height'};
export function MechanicalShapeFields({draft,onChange,prefix,disabled=false,cut=false,lockKind=false}:{
  draft:MechanicalShapeDraft;onChange:(draft:MechanicalShapeDraft)=>void;prefix:string;disabled?:boolean;cut?:boolean;lockKind?:boolean;
}){
  const fields:ShapeField[]=['centerXmm','centerYmm',
    ...(draft.kind==='circle'||draft.kind==='annulus'?['outerDiameterMm' as const]:['widthMm' as const,'heightMm' as const]),
    ...(draft.kind==='annulus'?['innerDiameterMm' as const]:[])];
  return <>
    <label className="mechanical-field"><span>Profile</span>
      <select data-testid={prefix+'-kind'} aria-label={prefix+' profile type'} disabled={disabled||lockKind}
        value={draft.kind} onChange={e=>onChange({...draft,kind:e.target.value as MechanicalShapeDraft['kind']})}>
        {(cut?['circle','rectangle'] as const:['circle','annulus','rectangle','obround'] as const).map(kind=>
          <option key={kind} value={kind}>{cut&&kind==='circle'?'Round hole / recess':KIND_LABEL[kind]}</option>)}
      </select></label>
    <div className="mechanical-field-grid">
      {fields.map(field=><label className="mechanical-field" key={field}>
        <span>{FIELD_LABEL[field]} <small>mm</small></span>
        <input type="number" step="any" data-testid={prefix+'-'+field} aria-label={prefix+' '+FIELD_LABEL[field]}
          value={draft[field]} disabled={disabled} onChange={e=>onChange({...draft,[field]:e.target.value})}/>
      </label>)}
    </div>
  </>;
}
interface BodyEditor {source:ModelSession;bodyId:string;signature:string;shape:MechanicalShapeDraft;depthMm:string}
interface CutEditor {source:ModelSession;bodyId:string;cutFeatureId:string;signature:string;
  shape:MechanicalShapeDraft;mode:'blind'|'through_all';depthMm:string}

export function MechanicalAuthoringPanel({history,bodies,selectedBodyId,disabled,onSelect,onCommit,onMessage}:{
  history:ModelSession;bodies:readonly MechanicalBodyInspection[];selectedBodyId:string;disabled:boolean;
  onSelect:(bodyId:string)=>void;onCommit:(next:ModelSession,source:ModelSession)=>boolean;onMessage:(message:string)=>void;
}){
  const [name,setName]=useState('Shaft collar');
  const [createDraft,setCreateDraft]=useState(initialMechanicalDraft);
  const [createDepth,setCreateDepth]=useState('12');
  const [editor,setEditor]=useState<BodyEditor|null>(null);
  const [cutDraft,setCutDraft]=useState<MechanicalShapeDraft>(()=>({...initialMechanicalDraft(),kind:'circle',outerDiameterMm:'8',centerXmm:'22',centerYmm:'0',widthMm:'12',heightMm:'10'}));
  const [cutMode,setCutMode]=useState<'through_all'|'blind'>('blind'),[cutDepth,setCutDepth]=useState('4');
  const [cutEditor,setCutEditor]=useState<CutEditor|null>(null);
  const [failure,setFailure]=useState<string|null>(null);
  const [parameterName,setParameterName]=useState('partHeight');
  const selected=bodies.find(body=>body.bodyId===selectedBodyId)??null;
  const currentSource=(source:ModelSession)=>serializeModelSession(source)===serializeModelSession(history);
  const stale=!!editor&&!currentSource(editor.source),cutStale=!!cutEditor&&!currentSource(cutEditor.source);
  const loadBody=(body:MechanicalBodyInspection|null)=>{
    if(!body?.shape||!body.sketchSignature||body.depthMm===null){setEditor(null);return;}
    setEditor({source:history,bodyId:body.bodyId,signature:body.sketchSignature,
      shape:draftFromShape(body.shape),depthMm:String(body.depthMm)});
  };
  useEffect(()=>{loadBody(selected);setCutEditor(null);setFailure(null);},[selectedBodyId,history.document.projectId]);
  const report=(error:unknown)=>{const text=error instanceof Error?error.message:String(error);setFailure(text);onMessage('Mechanical operation refused: '+text);};
  const publish=(next:ModelSession,source:ModelSession,label:string,bodyId:string)=>{
    if(!onCommit(next,source))throw Error('The source changed before publication. Review the current body and retry.');
    setEditor(null);setCutEditor(null);setFailure(null);onSelect(bodyId);
    onMessage(label+' · revision '+next.document.revision+'. The semantic journal changed once; native STEP must be rebuilt.');
  };
  const create=()=>{
    try{
      const label=name.trim();if(!label||label.length>80)throw Error('Choose a part name of 1–80 characters.');
      const id=mechanicalLabelId(label,history.document.revision),bodyId='body.'+id;
      const result=createMechanicalBody(history,{projectId:history.document.projectId,
        expectedRevision:history.document.revision,eventPrefix:'workbench.mechanical.'+history.document.revision,
        sketchFeatureId:'sketch.'+id,extrudeFeatureId:'extrude.'+id,bodyId,name:label,
        shape:shapeFromDraft(createDraft),depthMm:mechanicalNumber(createDepth,'Extrusion depth',true)},{runtime});
      publish(result.history,history,'Created '+label,bodyId);
    }catch(error){report(error);}
  };
  const edit=()=>{
    try{
      if(!editor||!selected||editor.bodyId!==selected.bodyId||!currentSource(editor.source))throw Error('Edit draft is stale. Reload current dimensions before applying.');
      const result=editMechanicalBody(history,{projectId:history.document.projectId,expectedRevision:history.document.revision,
        eventPrefix:'workbench.mechanical.edit.'+history.document.revision,bodyId:editor.bodyId,
        expectedSketchSignature:editor.signature,shape:shapeFromDraft(editor.shape),
        depthMm:mechanicalNumber(editor.depthMm,'Extrusion depth',true)},{runtime});
      publish(result.history,history,'Retrospectively edited '+selected.name,selected.bodyId);
    }catch(error){report(error);}
  };
  const cut=()=>{
    try{
      if(!selected?.terminalFeatureId)throw Error('Explicitly select a current body before creating a cut.');
      const id=mechanicalLabelId(selected.name+'-cut',history.document.revision);
      const result=appendMechanicalCut(history,{projectId:history.document.projectId,expectedRevision:history.document.revision,
        eventPrefix:'workbench.mechanical.cut.'+history.document.revision,bodyId:selected.bodyId,
        afterBodyWriterId:selected.terminalFeatureId,sketchFeatureId:'sketch.'+id,cutFeatureId:'cut.'+id,
        shape:shapeFromDraft(cutDraft),extent:cutMode==='through_all'?{kind:'through_all'}:
          {kind:'blind',depthMm:mechanicalNumber(cutDepth,'Cut depth',true)}},{runtime});
      publish(result.history,history,cutMode==='blind'?'Created blind pocket':'Created through cut',selected.bodyId);
    }catch(error){report(error);}
  };
  const loadCut=(cut:MechanicalCutInspection)=>{
    if(!selected||!cut.shape||!cut.sketchSignature)return;
    setCutEditor({source:history,bodyId:selected.bodyId,cutFeatureId:cut.cutFeatureId,signature:cut.sketchSignature,
      shape:draftFromShape(cut.shape),mode:cut.extent.kind,depthMm:cut.extent.kind==='blind'?String(cut.extent.depthMm):'4'});
  };
  const editCut=()=>{
    try{
      if(!cutEditor||!selected||cutEditor.bodyId!==selected.bodyId||!currentSource(cutEditor.source))throw Error('Cut draft is stale. Select the current cut again before applying.');
      const result=editMechanicalCut(history,{projectId:history.document.projectId,expectedRevision:history.document.revision,
        eventPrefix:'workbench.mechanical.cut-edit.'+history.document.revision,bodyId:cutEditor.bodyId,
        cutFeatureId:cutEditor.cutFeatureId,expectedSketchSignature:cutEditor.signature,shape:shapeFromDraft(cutEditor.shape),
        extent:cutEditor.mode==='through_all'?{kind:'through_all'}:{kind:'blind',depthMm:mechanicalNumber(cutEditor.depthMm,'Cut depth',true)}},{runtime});
      publish(result.history,history,'Retrospectively edited cut',selected.bodyId);
    }catch(error){report(error);}
  };
  const bindDepth=()=>{
    try{
      if(!selected?.editable||selected.depthMm===null||selected.parameterBoundDepth)
        throw Error('Choose an editable body with an independent extrusion depth.');
      const next=commitUndoableParameterAuthoring(history,{
        format:'intuit3d.parameter-authoring',version:1,expectedRevision:history.document.revision,
        admission:'require_admissible',parameter:{eventId:'workbench.parameter.'+history.document.revision,
          featureId:'parameter.'+mechanicalLabelId(parameterName,history.document.revision),name:parameterName.trim(),unit:'mm',
          expression:{op:'literal',value:selected.depthMm,unit:'mm'}},
        bindings:[{eventId:'workbench.parameter.bind.'+history.document.revision,
          featureId:selected.extrudeFeatureId,field:'thicknessMm'}],
      });
      publish(next,history,'Introduced named extrusion parameter',selected.bodyId);
    }catch(error){report(error);}
  };
  return <section className="inspector-section mechanical-panel" data-testid="mechanical-authoring-panel">
    <div className="section-head">MECHANICAL SOLIDS <span>XY · mm</span></div>
    <p className="mechanical-help">Create independent named bodies from dimensioned circles, rings, rectangles or obrounds. Every operation remains editable in the semantic journal.</p>
    <details open className="mechanical-tool" data-testid="mechanical-create-tool">
      <summary>New dimensioned body</summary>
      <label className="mechanical-field"><span>Part name</span><input value={name} maxLength={80}
        data-testid="mechanical-name" disabled={disabled} onChange={e=>setName(e.target.value)}/></label>
      <MechanicalShapeFields draft={createDraft} onChange={setCreateDraft} prefix="mechanical-new" disabled={disabled}/>
      <label className="mechanical-field"><span>Extrusion depth <small>mm</small></span>
        <input type="number" step="any" min="0.001" max="10000" value={createDepth} disabled={disabled}
          data-testid="mechanical-new-depth" onChange={e=>setCreateDepth(e.target.value)}/></label>
      <button type="button" className="mechanical-primary" data-testid="mechanical-create" disabled={disabled} onClick={create}>Create named body</button>
    </details>
    <label className="mechanical-field mechanical-target"><span>Selected body · explicit target</span>
      <select data-testid="mechanical-target" value={selected?.bodyId??''} disabled={disabled}
        onChange={e=>{onSelect(e.target.value);setEditor(null);setCutEditor(null);}}>
        <option value="">Choose a body…</option>
        {bodies.map(body=><option key={body.bodyId} value={body.bodyId}>{body.name} · {body.bodyId}</option>)}
      </select></label>
    {selected&&<>
      <p className="mechanical-body-state" data-testid="mechanical-selected-state"><strong>{selected.name}</strong>
        <span>{selected.status} · {selected.depthMm??'unresolved'} mm extrusion · {selected.cuts.length} cuts</span></p>
      {!!selected.diagnostics.length&&<p role="alert" className="mechanical-error">{selected.diagnostics.join('; ')}</p>}
      <details className="mechanical-tool" open data-testid="mechanical-edit-tool">
        <summary>Retrospective dimensions</summary>
        {editor?.bodyId===selected.bodyId?<>
          {stale&&<p role="alert" className="mechanical-error">This draft belongs to an earlier model state. Reload current dimensions to continue.</p>}
          <MechanicalShapeFields prefix="mechanical-edit" draft={editor.shape} disabled={disabled||stale} lockKind
            onChange={shape=>setEditor({...editor,shape})}/>
          <label className="mechanical-field"><span>Extrusion depth <small>mm</small></span>
            <input type="number" step="any" data-testid="mechanical-edit-depth" value={editor.depthMm}
              disabled={disabled||stale||selected.parameterBoundDepth} onChange={e=>setEditor({...editor,depthMm:e.target.value})}/></label>
          {selected.parameterBoundDepth&&<p className="mechanical-help">Depth is driven by a named parameter. Edit its formula in Parameters; shape dimensions remain editable here.</p>}
          <button type="button" className="mechanical-primary" data-testid="mechanical-edit-apply" disabled={disabled||stale||!selected.editable} onClick={edit}>Apply source dimensions</button>
        </>:<p className="mechanical-help">Load this body's current source dimensions to edit retrospectively.</p>}
        <button type="button" data-testid="mechanical-edit-load" disabled={disabled||!selected.editable} onClick={()=>loadBody(selected)}>Reload current dimensions</button>
      </details>
      <details className="mechanical-tool" data-testid="mechanical-parameters">
        <summary>Named parameters and formulas</summary>
        {!selected.parameterBoundDepth&&<>
          <p className="mechanical-help">Introduce a named parameter retrospectively. The current extrusion depth becomes its initial value, and the dependency remains editable after reopening.</p>
          <label className="mechanical-field"><span>Depth parameter name</span><input type="text"
            data-testid="mechanical-parameter-name" value={parameterName} disabled={disabled} maxLength={64}
            onChange={e=>setParameterName(e.target.value)}/></label>
          <button type="button" data-testid="mechanical-parameter-bind" disabled={disabled||!selected.editable}
            onClick={bindDepth}>Bind current depth to parameter</button>
        </>}
        <ParameterFormulaTable history={history} disabled={disabled}
          onCommit={next=>{if(!onCommit(next,history))report(Error('Parameter source changed before publication.'));}}
          onMessage={onMessage}/>
      </details>
      <details className="mechanical-tool" data-testid="mechanical-cut-tool">
        <summary>Hole or pocket · {selected.name}</summary>
        <p className="mechanical-help">Cut from the top face of the explicitly selected body. A blind cut retains its floor; through-all follows later extrusion-depth edits.</p>
        <MechanicalShapeFields prefix="mechanical-cut" draft={cutDraft} onChange={setCutDraft} disabled={disabled} cut/>
        <label className="mechanical-field"><span>Extent</span><select data-testid="mechanical-cut-mode" value={cutMode}
          disabled={disabled} onChange={e=>setCutMode(e.target.value as 'blind'|'through_all')}>
          <option value="blind">Blind · measured depth</option><option value="through_all">Through all</option>
        </select></label>
        {cutMode==='blind'&&<label className="mechanical-field"><span>Depth from top <small>mm</small></span>
          <input type="number" step="any" value={cutDepth} data-testid="mechanical-cut-depth" disabled={disabled} onChange={e=>setCutDepth(e.target.value)}/></label>}
        <button type="button" className="mechanical-primary" data-testid="mechanical-cut-apply" disabled={disabled||!selected.editable||!selected.terminalFeatureId} onClick={cut}>Cut selected body</button>
      </details>
      {selected.cuts.length>0&&<details className="mechanical-tool" data-testid="mechanical-cut-history">
        <summary>Existing holes and pockets · {selected.cuts.length}</summary>
        <div className="mechanical-cut-list">{selected.cuts.map(item=><button key={item.cutFeatureId} type="button"
          data-testid={'mechanical-cut-select-'+item.cutFeatureId} disabled={disabled||!item.shape||!item.sketchSignature}
          onClick={()=>loadCut(item)}>{item.cutFeatureId}<small>{item.extent.kind==='through_all'?'Through all':item.extent.depthMm+' mm blind'} · {item.status}</small></button>)}</div>
        {cutEditor&&<>
          <p className="mechanical-help">Editing {cutEditor.cutFeatureId}</p>
          {cutStale&&<p className="mechanical-error" role="alert">Model changed. Select the cut again to load the current source.</p>}
          <MechanicalShapeFields prefix="mechanical-cut-edit" draft={cutEditor.shape} disabled={disabled||cutStale} cut lockKind
            onChange={shape=>setCutEditor({...cutEditor,shape})}/>
          <label className="mechanical-field"><span>Extent</span><select data-testid="mechanical-cut-edit-mode" value={cutEditor.mode}
            disabled={disabled||cutStale} onChange={e=>setCutEditor({...cutEditor,mode:e.target.value as 'blind'|'through_all'})}>
            <option value="blind">Blind · measured depth</option><option value="through_all">Through all</option></select></label>
          {cutEditor.mode==='blind'&&<label className="mechanical-field"><span>Depth from top <small>mm</small></span>
            <input type="number" step="any" data-testid="mechanical-cut-edit-depth" value={cutEditor.depthMm} disabled={disabled||cutStale}
              onChange={e=>setCutEditor({...cutEditor,depthMm:e.target.value})}/></label>}
          <button type="button" className="mechanical-primary" data-testid="mechanical-cut-edit-apply" disabled={disabled||cutStale} onClick={editCut}>Apply cut dimensions</button>
        </>}
      </details>}
    </>}
    {failure&&<p role="alert" className="mechanical-error" data-testid="mechanical-error">{failure}</p>}
  </section>;
}
