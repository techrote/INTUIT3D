/** Model-only repair of an explicitly mismatched cut payload. This is NOT a
 * face/edge continuity guess or a native geometry provider. */
import * as model from '@intuit3d/model';
import {inspectFencedSelectionInventory,SELECTION_INVENTORY_FENCED_FORMAT}
  from '@intuit3d/model/selection-repair';
import {runtime,serializeModelSession,type ModelSession} from './runtimeSession.ts';

export function currentTopologyInventory(history:ModelSession){
  const doc=history.document;
  return inspectFencedSelectionInventory(doc,{
    format:SELECTION_INVENTORY_FENCED_FORMAT,version:2,
    expectedProjectId:doc.projectId,expectedRevision:doc.revision,
    expectedDocumentFence:model.serializeProject(doc),
  });
}
export function explicitCutTargetRepair(history:ModelSession,cutId:string){
  const features=model.featuresOf(history.document);
  const cut=features.find(f=>f.id===cutId);
  if(cut?.kind!=='cut'||cut.writeTargets.length!==1||
    cut.payload.targetBodyId===cut.writeTargets[0])return null;
  const report=runtime.inspect(history);
  if(report.features.find(f=>f.featureId===cutId)?.status!=='invalid_feature')return null;
  const bodyId=cut.writeTargets[0];
  const writers=features.filter(f=>cut.dependsOn.includes(f.id)&&f.writeTargets.includes(bodyId));
  if(writers.length!==1)return null;
  return {cutId,bodyId,writerId:writers[0].id,
    oldBodyId:typeof cut.payload.targetBodyId==='string'?cut.payload.targetBodyId:'(missing)',
    expectedArchive:serializeModelSession(history)};
}
export function repairExplicitCutTarget(history:ModelSession,request:{
  cutId:string;bodyId:string;writerId:string;expectedArchive:string;
}):ModelSession {
  if(serializeModelSession(history)!==request.expectedArchive)throw Error('Stale repair source; reselect current cut.');
  const candidate=explicitCutTargetRepair(history,request.cutId);
  if(!candidate||candidate.bodyId!==request.bodyId||candidate.writerId!==request.writerId)
    throw Error('No unique matching authored body writer; repair refused.');
  const cut=model.featuresOf(history.document).find(f=>f.id===request.cutId)!;
  const next=runtime.commit(history,[{
    eventId:'workbench.cut.repair.'+history.document.revision,
    type:'feature.edit',featureId:cut.id,
    patch:{payload:{...cut.payload,targetBodyId:request.bodyId}},
  }],history.document.revision);
  if(runtime.inspect(next).features.find(f=>f.featureId===cut.id)?.status!=='pending_exact_provider')
    throw Error('Repaired intent is not admissible; original journal retained.');
  return next;
}
