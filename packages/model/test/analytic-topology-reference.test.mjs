import test from 'node:test';
import assert from 'node:assert/strict';
import {parseAnalyticTopologyReference,analyticTopologyReferenceKey} from '../src/analytic-topology-reference.ts';
const reference={format:'intuit3d.analytic-topology-reference',version:1,projectId:'project.one',atRevision:2,
  bodyId:'body.one',anchor:{featureId:'extrude.one',roleId:'wall.outer',kind:'face'},
  provenance:{sourceSketchId:'source.one',sourceEntityIds:['source.outer'],origin:'outer_wall'}};

test('analytic topology intent is a closed semantic source reference with detached values',()=>{
  const parsed=parseAnalyticTopologyReference(reference);
  assert.deepEqual(parsed,reference);assert.notEqual(parsed,reference);
  assert.notEqual(parsed.provenance.sourceEntityIds,reference.provenance.sourceEntityIds);
  assert.equal(analyticTopologyReferenceKey(parsed),'face|extrude.one|wall.outer');
  for(const extra of ['kernelFaceIndex','signature','observationOrdinal','cylindricalWalls','stepSha256'])
    assert.throws(()=>parseAnalyticTopologyReference({...reference,[extra]:1}),/closed versioned/);
});

test('body/source bounds and role kind cannot be invented by imported intent',()=>{
  const wrong=[{...reference,bodyId:''},{...reference,atRevision:-1},{...reference,version:2},
    {...reference,provenance:{...reference.provenance,sourceSketchId:'bad source'}},
    {...reference,provenance:{...reference.provenance,sourceEntityIds:[]}},
    {...reference,provenance:{...reference.provenance,sourceEntityIds:['same','same']}},
    {...reference,provenance:{...reference.provenance,sourceEntityIds:['a','b','c','d','e']}},
    {...reference,provenance:{...reference.provenance,origin:'unknown'}},
    {...reference,anchor:{...reference.anchor,kind:'edge'}}];
  for(const raw of wrong)assert.throws(()=>parseAnalyticTopologyReference(raw));
  const edge={...reference,anchor:{...reference.anchor,kind:'edge'},
    provenance:{...reference.provenance,origin:'upper_edge'}};
  assert.equal(parseAnalyticTopologyReference(edge).anchor.kind,'edge');
  const top={...reference,provenance:{...reference.provenance,sourceEntityIds:[],origin:'top_face'}};
  assert.deepEqual(parseAnalyticTopologyReference(top).provenance.sourceEntityIds,[]);
});
