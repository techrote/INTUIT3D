import type {UndoHistory} from '@intuit3d/model/transactions';
import type {WorkflowRuntime} from './index.mjs';
import type {Occt8AnalyticProfileRequest,AnalyticProfileMetrics} from '@intuit3d/kernel-contract/occt8-analytic-profile-v7';
export const ANALYTIC_BODY_WORKFLOW_FORMAT:'intuit3d.workflow-analytic-body';
export const ANALYTIC_BODY_WORKFLOW_VERSION:1;
export const ANALYTIC_BODY_STEP_VERIFICATION:'occt8_same_engine_step_readback';
export interface AnalyticProfileContract {parseOcct8AnalyticProfileRequest(raw:unknown):Occt8AnalyticProfileRequest}
export interface AnalyticBodyOptions {targetBodyId:string;requestId:string;readCurrentHistory:()=>UndoHistory;
  exportStep?:boolean;stepOutput?:string;timeoutMs?:number;signal?:AbortSignal}
export type AnalyticBodyWorkflowResult=
  {kind:'unresolved';code:string;reason:string;artifact:null;exactAuthority:false;independentInteroperability:false}|
  {format:typeof ANALYTIC_BODY_WORKFLOW_FORMAT;version:1;kind:'experimental_body_evaluated';
   projectId:string;revision:number;targetBodyId:string;bodyId:string;requestId:string;
   selection:{scope:'selected_body';targetBodyId:string;excludedBodyIds:string[]};
   intendedProfile:Occt8AnalyticProfileRequest['profile'];intendedCuts:Occt8AnalyticProfileRequest['cuts'];
   backend:'OCCT-cxx-8.0.1';occtVersion:'8.0.1';observed:unknown;expectedMetrics:AnalyticProfileMetrics;
   artifact:{path?:string;sha256:string;bytes:number;verification:typeof ANALYTIC_BODY_STEP_VERIFICATION}|null;
   exactAuthority:false;independentInteroperability:false;note:string};
export function requestFromRuntimeAnalyticBody(history:UndoHistory,targetBodyId:string,options:{runtime:Pick<WorkflowRuntime,'inspect'>;
  requestId:string;exportStep?:boolean;contract:AnalyticProfileContract}):Occt8AnalyticProfileRequest;
export function inspectRuntimeAnalyticBody(history:UndoHistory,targetBodyId:string,options:{
  runtime:Pick<WorkflowRuntime,'inspect'>;contract?:AnalyticProfileContract}):
  {kind:'ready_for_native';targetBodyId:string;request:Occt8AnalyticProfileRequest;
    exactAuthority:false;independentInteroperability:false}|
  {kind:'unresolved';targetBodyId:string;code:string;reason:string;artifact:null;
    exactAuthority:false;independentInteroperability:false};
export function createAnalyticBodyWorkflow(options:{runtime:Pick<WorkflowRuntime,'inspect'|'save'>;contract:AnalyticProfileContract;
  runPinnedOcct8AnalyticProfile:(request:Occt8AnalyticProfileRequest,options:{readCurrentRevision:()=>number;stepOutput?:string;
    timeoutMs:number;signal?:AbortSignal})=>Promise<unknown>}):{
  evaluate(history:UndoHistory,options:AnalyticBodyOptions):Promise<AnalyticBodyWorkflowResult>};
