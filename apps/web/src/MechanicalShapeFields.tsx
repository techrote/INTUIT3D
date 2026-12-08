import type {MechanicalShapeDraft} from './mechanicalDraft';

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
