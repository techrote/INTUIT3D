import type {UndoHistory} from '@intuit3d/model/transactions';
import type {AnalyticTopologyReference} from '@intuit3d/model/analytic-topology-reference/v1';
import type {LocalAnalyticBodyClientResult} from './local-plate-client.mjs';
import type {WorkflowRuntime} from './index.mjs';
import type {MechanicalAuthoringResult} from './mechanical-authoring.mjs';
export const MECHANICAL_TOPOLOGY_OBSERVATION_FORMAT:'intuit3d.mechanical-topology-observation';
export const MECHANICAL_TOPOLOGY_OBSERVATION_VERSION:1;
export const CYLINDRICAL_SIGNATURE_TOLERANCE_MM:1e-7;
export interface CylindricalSupport {readonly x:number;readonly y:number;readonly radius:number;readonly axisZ:number}
export interface MechanicalTopologyObservation {
  readonly format:typeof MECHANICAL_TOPOLOGY_OBSERVATION_FORMAT;readonly version:1;
  readonly projectId:string;readonly revision:number;readonly bodyId:string;readonly requestId:string;
  readonly archiveSha256:string;readonly sourceFence:string;readonly observationSha256:string;
  readonly coverage:'cylindrical_support_signatures_only';readonly provider:'OCCT-cxx-8.0.1';
  readonly cylindricalWalls:readonly CylindricalSupport[];readonly signatureToleranceMm:number;
  readonly exactAuthority:false;readonly completeFaceIdentity:false;readonly edgeIdentity:false;
}
export type MechanicalTopologyRoleStatus='source_only'|'observed_support'|'missing_native_support'|'ambiguous_support';
export interface MechanicalTopologyRole {
  readonly key:string;readonly reference:AnalyticTopologyReference;readonly label:string;
  readonly sourceGeometry:Readonly<Record<string,unknown>>;
  readonly expectedCylindricalSupport:Readonly<Omit<CylindricalSupport,'axisZ'>>|null;
  readonly status:MechanicalTopologyRoleStatus;readonly observedCandidateCount:number;
  readonly observedCandidates:readonly Readonly<{observationOrdinal:number;signature:CylindricalSupport}>[];
  readonly diagnostics:readonly string[];readonly completeFaceIdentity:false;readonly edgeIdentity:false;
}
export interface MechanicalTopologyInventory {
  readonly kind:'inspected'|'unavailable';readonly bodyId:string;readonly sourceFence:string;
  readonly observationState:'current'|'missing'|'untrusted'|'stale';readonly observationSha256?:string|null;
  readonly roles:readonly MechanicalTopologyRole[];readonly diagnostics:readonly string[];
  readonly exactAuthority:false;readonly completeFaceIdentity:false;
}
export interface MechanicalTopologyReferenceInspection {
  readonly featureId:string;readonly name:string;readonly reference:AnalyticTopologyReference|null;
  readonly status:'observed_support'|'pending_model'|'pending_native'|'requires_reconciliation'|'deleted'|'invalid_reference';
  readonly currentRole?:MechanicalTopologyRole|null;readonly candidates:readonly MechanicalTopologyRole[];
  readonly diagnostics:readonly string[];
}
export interface MechanicalTopologyServices {runtime:WorkflowRuntime;observation?:MechanicalTopologyObservation}
export interface MechanicalTopologyCommand {
  projectId:string;expectedRevision:number;expectedArchive:string;eventId:string;bodyId:string;
  referenceFeatureId:string;selectedRoleKey:string;expectedObservationSha256?:string;
  admission:'require_observed_support'|'permit_source_role';
}
export function matchCylindricalSupports(roles:readonly Pick<MechanicalTopologyRole,'key'|'expectedCylindricalSupport'>[],
  walls:readonly CylindricalSupport[]):readonly {key:string;candidateOrdinals:readonly number[];
    status:'not_cylindrical'|'unique_support'|'missing_support'|'ambiguous_support'}[];
export function createMechanicalTopologyObservation(history:UndoHistory,evaluation:LocalAnalyticBodyClientResult,
  services:Pick<MechanicalTopologyServices,'runtime'>):Promise<MechanicalTopologyObservation>;
export function inspectMechanicalTopologyRoles(history:UndoHistory,bodyId:string,
  services:MechanicalTopologyServices):MechanicalTopologyInventory;
export function inspectMechanicalTopologyReferences(history:UndoHistory,bodyId:string,
  services:MechanicalTopologyServices):MechanicalTopologyInventory&{references:readonly MechanicalTopologyReferenceInspection[]};
export function createMechanicalTopologyReference(history:UndoHistory,request:MechanicalTopologyCommand&{name:string},
  services:MechanicalTopologyServices):MechanicalAuthoringResult;
export function repairMechanicalTopologyReference(history:UndoHistory,request:MechanicalTopologyCommand&{
  expectedOriginalReference:AnalyticTopologyReference},services:MechanicalTopologyServices):MechanicalAuthoringResult;
