import type {SketchDocument,SketchSolution,PlateProfile} from './index.mjs';
import type {ArcSketchDocument,ArcSketchSolution,ArcPreviewCurve} from './arc-constraints.mjs';
export const ANALYTIC_PROFILE_SELECTION_FORMAT:'intuit3d.sketch.analytic-profile-selection';
export const ANALYTIC_PROFILE_SELECTION_VERSION:1;
export type AnalyticProfileSelection={format:typeof ANALYTIC_PROFILE_SELECTION_FORMAT;version:1;holeCircleIds:string[]}&
  ({kind:'circle';outerCircleId:string}|{kind:'linear'|'arc';boundaryIds:string[]});
export type AnalyticBoundaryCurve=ArcPreviewCurve|{kind:'circle';id:string;center:{x:number;y:number};radiusMm:number};
export type SelectedAnalyticProfile=PlateProfile&{analyticBoundary?:AnalyticBoundaryCurve[];profileSelection?:AnalyticProfileSelection};
export type MechanicalShape={centerXmm:number;centerYmm:number}&(
  {kind:'circle';outerRadiusMm:number}|
  {kind:'annulus';outerRadiusMm:number;innerRadiusMm:number}|
  {kind:'rectangle'|'obround';widthMm:number;heightMm:number});
export type MechanicalProfileAuthoring={format:'intuit3d.sketch.mechanical-profile-authoring';version:1;kind:MechanicalShape['kind'];id:string};
export interface AdmittedAnalyticProfile {sourceSignature:string;solution:SketchSolution|ArcSketchSolution;
  selection:AnalyticProfileSelection;profile:SelectedAnalyticProfile}
export interface CreatedMechanicalProfile extends AdmittedAnalyticProfile {sketch:SketchDocument|ArcSketchDocument;
  authoring:MechanicalProfileAuthoring;shape:MechanicalShape}
export function parseAnalyticProfileSelection(raw:unknown):AnalyticProfileSelection;
export function admitSelectedAnalyticProfile(source:unknown,selection:unknown):AdmittedAnalyticProfile;
export function normalizeMechanicalShape(raw:unknown):MechanicalShape;
export function createMechanicalProfile(profileId:string,shape:MechanicalShape):CreatedMechanicalProfile;
export function inspectMechanicalProfile(source:unknown,selection:unknown,authoring:unknown):
  AdmittedAnalyticProfile&{shape:MechanicalShape;authoring:MechanicalProfileAuthoring};
