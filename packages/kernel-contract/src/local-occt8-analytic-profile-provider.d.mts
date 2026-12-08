import type {Occt8AnalyticProfileRequest,Occt8AnalyticAssessment,AnalyticProfileMetrics} from './occt8-analytic-profile-v7.mjs';
export declare function runPinnedOcct8AnalyticProfile(request:Occt8AnalyticProfileRequest,options:Readonly<{
 workerExecutable:string;readCurrentRevision:()=>number;stepOutput?:string;pythonExecutable?:string;nativeSupervisor?:string;timeoutMs?:number;signal?:AbortSignal;
}>):Promise<Occt8AnalyticAssessment & Readonly<{artifact?:Readonly<{path:string;sha256:string;bytes:number;verification:'occt8_same_engine_step_readback'}>|null;observed?:Readonly<{source:AnalyticProfileMetrics;stepReadback:AnalyticProfileMetrics|null}>}>>;
