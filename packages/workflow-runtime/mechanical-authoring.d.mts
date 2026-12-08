import type {UndoHistory} from '@intuit3d/model/transactions';
import type {MechanicalShape,SelectedAnalyticProfile} from '@intuit3d/sketch/analytic-profile/v1';
import type {WorkflowRuntime,RuntimeReport,WorkflowInvalidation} from './index.mjs';
export type {MechanicalShape} from '@intuit3d/sketch/analytic-profile/v1';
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
