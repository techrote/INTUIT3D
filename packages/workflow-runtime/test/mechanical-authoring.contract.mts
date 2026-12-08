/** Actual public browser/host contract: semantic creation, edit, map and body custody. */
import type {UndoHistory} from '@intuit3d/model/transactions';
import type {WorkflowRuntime} from '../index.mjs';
import {createMechanicalBody,editMechanicalBody,appendMechanicalCut,editMechanicalCut,
  inspectMechanicalBodies,inspectMechanicalProfileRepair,createMechanicalProfileCandidate,
  repairMechanicalProfile,removeMechanicalProfileSource,type MechanicalShape} from '../mechanical-authoring.mjs';
import {requestFromRuntimeAnalyticBody,createAnalyticBodyWorkflow} from '../analytic-body.mjs';
import * as contract from '@intuit3d/kernel-contract/occt8-analytic-profile-v7';
import {runPinnedOcct8AnalyticProfile} from '@intuit3d/kernel-contract/local-occt8-analytic-profile-provider';
import {createLivePlateSession} from '../live-plate-session.mjs';
import {createMechanicalTopologyObservation,inspectMechanicalTopologyRoles,inspectMechanicalTopologyReferences,
  createMechanicalTopologyReference,repairMechanicalTopologyReference,matchCylindricalSupports} from '../mechanical-topology.mjs';

declare const runtime:WorkflowRuntime;
declare let history:UndoHistory;
const shape:MechanicalShape={kind:'annulus',centerXmm:0,centerYmm:0,outerRadiusMm:30,innerRadiusMm:12};
const common={projectId:history.document.projectId,expectedRevision:history.document.revision,eventPrefix:'type.create'};
const body=createMechanicalBody(history,{...common,sketchFeatureId:'source',extrudeFeatureId:'extrude',
  bodyId:'body',name:'Shaft collar',shape,depthMm:12},{runtime});
const rows=inspectMechanicalBodies(body.history,{runtime});
const row=rows[0];
if(row.shape&&row.sketchSignature&&row.depthMm!==null){
  const changed=editMechanicalBody(body.history,{...common,bodyId:row.bodyId,
    expectedSketchSignature:row.sketchSignature,shape:row.shape,depthMm:14},{runtime});
  const authority:false=changed.exactAuthority;
  void authority;
}
const cut=appendMechanicalCut(history,{...common,bodyId:'body',afterBodyWriterId:'extrude',
  sketchFeatureId:'cut.source',cutFeatureId:'cut',shape:{kind:'circle',centerXmm:20,centerYmm:0,outerRadiusMm:2},
  extent:{kind:'blind',depthMm:4}},{runtime});
editMechanicalCut(cut.history,{...common,bodyId:'body',cutFeatureId:'cut',expectedSketchSignature:'source',
  shape:{kind:'circle',centerXmm:20,centerYmm:0,outerRadiusMm:3},extent:{kind:'through_all'}},{runtime});
const request=requestFromRuntimeAnalyticBody(history,'body',{runtime,contract,requestId:'type.native'});
const volume:number=contract.expectedOcct8AnalyticProfileMetrics(request).volumeMm3;
const workflow=createAnalyticBodyWorkflow({runtime,contract,runPinnedOcct8AnalyticProfile:(q,options)=>
  runPinnedOcct8AnalyticProfile(q,{...options,workerExecutable:'/trusted/worker'})});
workflow.evaluate(history,{targetBodyId:'body',requestId:'type.workflow',readCurrentHistory:()=>history});
const session=createLivePlateSession({runtime,readCurrentHistory:()=>history,publishHistory:h=>{history=h;}});
session.applyEdit(h=>createMechanicalBody(h,{...common,sketchFeatureId:'next.source',extrudeFeatureId:'next.extrude',
  bodyId:'next.body',name:'Next',shape,depthMm:12},{runtime}));
async function selectedBodyExport(){
  const result=await session.evaluate({url:'http://127.0.0.1:3456',token:'0'.repeat(64),
    targetBodyId:'body',requestId:'type.session',requiredBackend:'OCCT-cxx-8.0.1'});
  if(result.kind==='experimental_body_evaluated'){
    const selected:string=result.result.selection.targetBodyId;
    const omitted:readonly string[]=result.result.selection.excludedBodyIds;
    const bytes:Uint8Array|undefined=session.currentStep({targetBodyId:selected})?.bytes;
    const receipt=session.captureCurrentStepEvidence({targetBodyId:selected});
    const observation=await createMechanicalTopologyObservation(history,result,{runtime});
    const topology=inspectMechanicalTopologyRoles(history,selected,{runtime,observation});
    const chosen=topology.roles.find(r=>r.status==='observed_support');
    if(chosen){
      const command={projectId:history.document.projectId,expectedRevision:history.document.revision,
        expectedArchive:runtime.save(history),eventId:'type.name.wall',bodyId:selected,referenceFeatureId:'named.wall',
        selectedRoleKey:chosen.key,expectedObservationSha256:observation.observationSha256,
        admission:'require_observed_support' as const};
      createMechanicalTopologyReference(history,{...command,name:'Outer wall'},{runtime,observation});
      const inspected=inspectMechanicalTopologyReferences(history,selected,{runtime,observation});
      const broken=inspected.references.find(r=>r.status==='deleted');
      if(broken?.reference)repairMechanicalTopologyReference(history,{...command,
        expectedOriginalReference:broken.reference},{runtime,observation});
      const actualFaceIdentity:false=chosen.completeFaceIdentity;
      const matches=matchCylindricalSupports(topology.roles,observation.cylindricalWalls);
      void [matches,actualFaceIdentity];
    }
    void [omitted,bytes,receipt];
  }
}
void [volume,selectedBodyExport];
const subject={bodyId:'body',consumerFeatureId:'extrude'};
const review=inspectMechanicalProfileRepair(history,subject,{runtime});
removeMechanicalProfileSource(history,{...common,...subject,sourceFence:review.sourceFence,
  confirmedDependentFeatureIds:review.dependentFeatureIds},{runtime});
createMechanicalProfileCandidate(history,{...common,...subject,sketchFeatureId:'replacement',shape},{runtime});
const selected=review.candidates.find(c=>c.eligible);
if(selected?.sketchSignature)repairMechanicalProfile(history,{...common,...subject,sourceFence:review.sourceFence,
  replacementSketchFeatureId:selected.sketchFeatureId,expectedReplacementSignature:selected.sketchSignature},{runtime});
