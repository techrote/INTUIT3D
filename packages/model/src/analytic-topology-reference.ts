/** Durable application-owned analytic topology intent. No native observation,
 * face index, tessellation or geometric signature is authoritative here. */
import {ProjectFormatError} from './index.ts';
import {parseSemanticTopologyReference} from './topology.ts';
import type {TopologyAnchor} from './topology.ts';

export const ANALYTIC_TOPOLOGY_REFERENCE_FORMAT='intuit3d.analytic-topology-reference' as const;
export const ANALYTIC_TOPOLOGY_REFERENCE_VERSION=1 as const;
export const ANALYTIC_TOPOLOGY_ORIGINS=[
  'outer_wall','inner_wall','cut_wall','top_face','bottom_face','cut_floor',
  'upper_edge','lower_edge','cut_rim','cut_floor_edge','counterbore_inner_edge',
] as const;
export type AnalyticTopologyOrigin=typeof ANALYTIC_TOPOLOGY_ORIGINS[number];
export interface AnalyticTopologyProvenance {
  readonly sourceSketchId:string;
  readonly sourceEntityIds:readonly string[];
  readonly origin:AnalyticTopologyOrigin;
}
export interface AnalyticTopologyReference {
  readonly format:typeof ANALYTIC_TOPOLOGY_REFERENCE_FORMAT;
  readonly version:1;
  readonly projectId:string;
  readonly atRevision:number;
  readonly bodyId:string;
  readonly anchor:TopologyAnchor;
  readonly provenance:AnalyticTopologyProvenance;
}
const ID=/^[A-Za-z][A-Za-z0-9_.:-]{0,127}$/;
function fail(message:string):never{throw new ProjectFormatError('analytic topology reference: '+message);}
function plain(v:unknown):v is Record<string,unknown>{
  return !!v&&typeof v==='object'&&!Array.isArray(v)&&
    (Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
}
function exact(v:Record<string,unknown>,keys:readonly string[]):boolean{
  return Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
}
export function parseAnalyticTopologyReference(raw:unknown):AnalyticTopologyReference{
  if(!plain(raw)||!exact(raw,['format','version','projectId','atRevision','bodyId','anchor','provenance'])||
    raw.format!==ANALYTIC_TOPOLOGY_REFERENCE_FORMAT||raw.version!==1||typeof raw.bodyId!=='string'||!ID.test(raw.bodyId))
    fail('closed versioned reference and explicit body identity required');
  const generic=parseSemanticTopologyReference({format:'intuit3d.semantic-topology-reference',version:1,
    projectId:raw.projectId,atRevision:raw.atRevision,anchor:raw.anchor});
  const p=raw.provenance;
  if(!plain(p)||!exact(p,['sourceSketchId','sourceEntityIds','origin'])||
    typeof p.sourceSketchId!=='string'||!ID.test(p.sourceSketchId)||
    !Array.isArray(p.sourceEntityIds)||p.sourceEntityIds.length>4||
    p.sourceEntityIds.some(id=>typeof id!=='string'||!ID.test(id))||
    new Set(p.sourceEntityIds).size!==p.sourceEntityIds.length||
    !ANALYTIC_TOPOLOGY_ORIGINS.includes(p.origin as AnalyticTopologyOrigin))fail('semantic source provenance required');
  const origin=p.origin as AnalyticTopologyOrigin;
  const edge=['upper_edge','lower_edge','cut_rim','cut_floor_edge','counterbore_inner_edge'].includes(origin);
  if(generic.anchor.kind!==(edge?'edge':'face'))fail('role origin and topology kind disagree');
  if(!['top_face','bottom_face'].includes(origin)&&p.sourceEntityIds.length===0)
    fail('profile entity identity required for this role');
  return {format:ANALYTIC_TOPOLOGY_REFERENCE_FORMAT,version:1,projectId:generic.projectId,
    atRevision:generic.atRevision,bodyId:raw.bodyId,anchor:generic.anchor,
    provenance:{sourceSketchId:p.sourceSketchId,sourceEntityIds:[...p.sourceEntityIds] as string[],origin}};
}
export function analyticTopologyReferenceKey(reference:AnalyticTopologyReference):string{
  const r=parseAnalyticTopologyReference(reference);
  return r.anchor.kind+'|'+r.anchor.featureId+'|'+r.anchor.roleId;
}
