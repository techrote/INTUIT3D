/** Presentation drafts only. RUNTIME/SKETCH remain the admission authority. */
export type MechanicalShapeKind='circle'|'annulus'|'rectangle'|'obround';
export interface MechanicalShapeDraft {
  kind:MechanicalShapeKind;centerXmm:string;centerYmm:string;
  outerDiameterMm:string;innerDiameterMm:string;widthMm:string;heightMm:string;
}
export type MechanicalShapeValue=
  | {kind:'circle';centerXmm:number;centerYmm:number;outerRadiusMm:number}
  | {kind:'annulus';centerXmm:number;centerYmm:number;outerRadiusMm:number;innerRadiusMm:number}
  | {kind:'rectangle'|'obround';centerXmm:number;centerYmm:number;widthMm:number;heightMm:number};
export const initialMechanicalDraft=():MechanicalShapeDraft=>({
  kind:'annulus',centerXmm:'0',centerYmm:'0',outerDiameterMm:'60',
  innerDiameterMm:'30',widthMm:'90',heightMm:'40',
});
export function mechanicalNumber(text:string,label:string,positive=false):number {
  const n=Number(text);
  if(!text.trim()||!Number.isFinite(n)||Math.abs(n)>10000||(positive&&n<=0))
    throw Error(label+' must be '+(positive?'positive and ':'')+'within 10,000 mm.');
  return n;
}
export function shapeFromDraft(draft:MechanicalShapeDraft):MechanicalShapeValue {
  const centerXmm=mechanicalNumber(draft.centerXmm,'Centre X');
  const centerYmm=mechanicalNumber(draft.centerYmm,'Centre Y');
  if(draft.kind==='circle'||draft.kind==='annulus'){
    const outerRadiusMm=mechanicalNumber(draft.outerDiameterMm,'Outer diameter',true)/2;
    if(draft.kind==='circle')return {kind:'circle',centerXmm,centerYmm,outerRadiusMm};
    const innerRadiusMm=mechanicalNumber(draft.innerDiameterMm,'Bore diameter',true)/2;
    if(innerRadiusMm>=outerRadiusMm)throw Error('Bore diameter must be smaller than the outer diameter.');
    return {kind:'annulus',centerXmm,centerYmm,outerRadiusMm,innerRadiusMm};
  }
  return {kind:draft.kind,centerXmm,centerYmm,
    widthMm:mechanicalNumber(draft.widthMm,'Width',true),
    heightMm:mechanicalNumber(draft.heightMm,'Height',true)};
}
export function draftFromShape(shape:MechanicalShapeValue):MechanicalShapeDraft {
  const draft={...initialMechanicalDraft(),kind:shape.kind,
    centerXmm:String(shape.centerXmm),centerYmm:String(shape.centerYmm)};
  if('outerRadiusMm' in shape)return {...draft,outerDiameterMm:String(shape.outerRadiusMm*2),
    innerDiameterMm:shape.kind==='annulus'?String(shape.innerRadiusMm*2):draft.innerDiameterMm};
  return {...draft,widthMm:String(shape.widthMm),heightMm:String(shape.heightMm)};
}
export function mechanicalShapeBounds(shape:MechanicalShapeValue) {
  const width='outerRadiusMm' in shape?shape.outerRadiusMm*2:shape.widthMm;
  const height='outerRadiusMm' in shape?shape.outerRadiusMm*2:shape.heightMm;
  if(![width,height,shape.centerXmm,shape.centerYmm].every(Number.isFinite)||width<=0||height<=0)
    throw Error('Cannot display an invalid mechanical profile.');
  return {minX:shape.centerXmm-width/2,maxX:shape.centerXmm+width/2,
    minY:shape.centerYmm-height/2,maxY:shape.centerYmm+height/2};
}
export function mechanicalLabelId(name:string,revision:number):string {
  const token=name.trim().toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,36)||'part';
  return token+'.r'+revision;
}
