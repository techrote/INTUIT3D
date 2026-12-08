import type {UndoHistory} from '@intuit3d/model/transactions';
import type {MechanicalShape,SelectedAnalyticProfile} from '@intuit3d/sketch/analytic-profile/v1';
import type {WorkflowRuntime,RuntimeReport,WorkflowInvalidation} from './index.mjs';
export type {MechanicalShape} from '@intuit3d/sketch/analytic-profile/v1';
export {inspectRuntimeAnalyticBody as inspectMechanicalBodyNativeReadiness} from './analytic-body.mjs';
export type MechanicalExtent={kind:'through_all'}|{kind:'blind';depthMm:number};
export interface MechanicalServices {runtime:WorkflowRuntime}
export interface MechanicalRequest {projectId:string;expectedRevision:number;eventPrefix:string}
export interface CreateMechanicalBodyRequest extends MechanicalRequest {sketchFeatureId:string;extrudeFeatureId:string;
  bodyId:string;name:string;shape:MechanicalShape;depthMm:number}
export interface EditMechanicalBodyRequest extends MechanicalRequest {bodyId:string;expectedSketchSignature:string;
  shape:MechanicalShape;depthMm:number}
export interface AppendMechanicalCutRequest extends MechanicalRequest {bodyId:string;afterBodyWriterId:string;
  sketchFeatureId:string;cutFeatureId:string;shape:MechanicalShape;extent:MechanicalExtent}
export interface EditMechanicalCutRequest extends MechanicalRequest {bodyId:string;cutFeatureId:string;
  expectedSketchSignature:string;shape:MechanicalShape;extent:MechanicalExtent}
export interface MechanicalAuthoringResult {kind:'committed';history:UndoHistory;report:RuntimeReport;
  invalidation:WorkflowInvalidation;bodyId:string;exactAuthority:false;independentInteroperability:false}
export interface MechanicalCutInspection {cutFeatureId:string;sketchFeatureId:string;afterBodyWriterId:string|null;
  shape:MechanicalShape|null;extent:MechanicalExtent;sketchSignature:string|null;
  profile:SelectedAnalyticProfile|null;status:string;diagnostics:string[]}
export interface MechanicalBodyInspection {bodyId:string;name:string;sketchFeatureId:string;extrudeFeatureId:string;
  terminalFeatureId:string|null;shape:MechanicalShape|null;depthMm:number|null;sketchSignature:string|null;
  profile:SelectedAnalyticProfile|null;cuts:MechanicalCutInspection[];status:string;diagnostics:string[];
  parameterBoundDepth:boolean;editable:boolean}
export function createMechanicalBody(history:UndoHistory,request:CreateMechanicalBodyRequest,services:MechanicalServices):MechanicalAuthoringResult;
export function editMechanicalBody(history:UndoHistory,request:EditMechanicalBodyRequest,services:MechanicalServices):MechanicalAuthoringResult;
export function appendMechanicalCut(history:UndoHistory,request:AppendMechanicalCutRequest,services:MechanicalServices):MechanicalAuthoringResult;
export function editMechanicalCut(history:UndoHistory,request:EditMechanicalCutRequest,services:MechanicalServices):MechanicalAuthoringResult;
export function inspectMechanicalBodies(history:UndoHistory,services:MechanicalServices):MechanicalBodyInspection[];
export interface MechanicalProfileRepairSubject {bodyId:string;consumerFeatureId:string}
export interface MechanicalProfileRepairCandidate {sketchFeatureId:string;shape:MechanicalShape|null;
  sketchSignature:string|null;eligible:boolean;diagnostics:string[]}
export interface MechanicalProfileRepairInspection extends MechanicalProfileRepairSubject {
  originalSketchFeatureId:string;profileKind:MechanicalShape['kind'];lastAuthoredShape:MechanicalShape|null;
  sourceState:'ready'|'invalid'|'removed'|'missing';dependentFeatureIds:string[];sourceFence:string;
  status:'not_needed'|'repair_required'|'ambiguous';candidates:MechanicalProfileRepairCandidate[];
  diagnostics:string[];exactAuthority:false;
}
export interface CreateMechanicalProfileCandidateRequest extends MechanicalRequest,MechanicalProfileRepairSubject {
  sketchFeatureId:string;shape:MechanicalShape;
}
export interface RepairMechanicalProfileRequest extends MechanicalRequest,MechanicalProfileRepairSubject {
  sourceFence:string;replacementSketchFeatureId:string;expectedReplacementSignature:string;
}
export interface RemoveMechanicalProfileSourceRequest extends MechanicalRequest,MechanicalProfileRepairSubject {
  sourceFence:string;confirmedDependentFeatureIds:string[];
}
export function inspectMechanicalProfileRepair(history:UndoHistory,subject:MechanicalProfileRepairSubject,
  services:MechanicalServices):MechanicalProfileRepairInspection;
export function createMechanicalProfileCandidate(history:UndoHistory,request:CreateMechanicalProfileCandidateRequest,
  services:MechanicalServices):MechanicalAuthoringResult;
export function repairMechanicalProfile(history:UndoHistory,request:RepairMechanicalProfileRequest,
  services:MechanicalServices):MechanicalAuthoringResult;
export function removeMechanicalProfileSource(history:UndoHistory,request:RemoveMechanicalProfileSourceRequest,
  services:MechanicalServices):MechanicalAuthoringResult;
