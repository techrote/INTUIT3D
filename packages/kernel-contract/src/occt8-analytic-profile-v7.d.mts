export declare const OCCT8_ANALYTIC_PROFILE_PROTOCOL:'intuit3d/kernel/analytic-profile-v7';
export declare const ANALYTIC_CONTACT_UNCERTAINTY_MM:0.000001;
export type AnalyticPoint=Readonly<{x:number;y:number}>;
export type AnalyticCurve=Readonly<{id:string;kind:'line';start:AnalyticPoint;end:AnalyticPoint}>|
 Readonly<{id:string;kind:'arc';start:AnalyticPoint;end:AnalyticPoint;center:AnalyticPoint;radiusMm:number;startAngleRad:number;sweepRad:number}>|
 Readonly<{id:string;kind:'circle';center:AnalyticPoint;radiusMm:number}>;
export type Occt8AnalyticProfileRequest=Readonly<{
 protocol:typeof OCCT8_ANALYTIC_PROFILE_PROTOCOL;requestId:string;featureId:string;revision:number;units:'mm';exportStep:boolean;
 profile:Readonly<{profileId:string;thickness:number;boundary:readonly AnalyticCurve[];holes:readonly Readonly<{id:string;x:number;y:number;radiusMm:number}>[]}>;
 cuts:readonly import('./occt8-mixed-cut-v2.mjs').Occt8MixedCut[];
}>;
export type AnalyticProfileMetrics=Readonly<{volumeMm3:number;surfaceAreaMm2:number;solidCount:1;shellCount:1;faceCount:number;boundsMm:Readonly<{xmin:number;xmax:number;ymin:number;ymax:number;zmin:number;zmax:number}>;cylindricalWalls:readonly Readonly<{x:number;y:number;radius:number}>[]}>;
export type Occt8AnalyticAssessment=Readonly<{kind:'experimental_report';requestId:string;featureId:string;profileId:string;cutFeatureIds:readonly string[];revision:number;backend:'OCCT-cxx-8.0.1';occtVersion:'8.0.1';expectedMetrics:AnalyticProfileMetrics;exactAuthority:false;independentInteroperability:false;artifactSha256:string|null;step:'same_engine_readback_reported'|'not_requested'}>|
 Readonly<{kind:'unresolved';requestId:string;featureId:string;revision:number;code:string;reason?:string}>;
export declare function parseOcct8AnalyticProfileRequest(value:unknown):Occt8AnalyticProfileRequest;
export declare function expectedOcct8AnalyticProfileMetrics(value:Occt8AnalyticProfileRequest):AnalyticProfileMetrics;
export declare function assessOcct8AnalyticProfileResponse(value:unknown,raw:unknown,options:Readonly<{currentRevision:number}>):Occt8AnalyticAssessment;
