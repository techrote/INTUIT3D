import test from 'node:test';
import assert from 'node:assert/strict';
import {mechanicalSpecimens,createMechanicalSpecimen,exerciseMechanicalHistory,assertMechanicalSource,runtime}
  from '../mechanical-specimens.mjs';
import {mechanicalOracle,materialWitness,occupancy,section} from '../mechanical-oracle.mjs';

test('independent analytic cylinder, annulus and off-centre blind material moments',()=>{
  const shape={kind:'circle',centerXmm:0,centerYmm:0,outerRadiusMm:10};
  const full=mechanicalOracle({shape,depthMm:6,cuts:[]});
  assert.ok(Math.abs(full.volumeMm3-600*Math.PI)<1e-9);
  assert.deepEqual(full.centroid,[0,0,3]);
  assert.ok(Math.abs(full.covariance[0]-25)<1e-10&&Math.abs(full.covariance[2]-3)<1e-10);
  const spec={shape,depthMm:6,cuts:[{shape:{...shape,centerXmm:4,outerRadiusMm:2},extent:{kind:'blind',depthMm:3}}]};
  const result=mechanicalOracle(spec);
  assert.ok(result.centroid[0]<0&&result.centroid[2]<3&&result.covariance[4]<0);
  assert.equal(occupancy(spec,4,0,1),true);assert.equal(occupancy(spec,4,0,5),false);
});

test('obround analytic moments agree with independent one-dimensional strip integration',()=>{
  const shape={kind:'obround',centerXmm:0,centerYmm:0,widthMm:100,heightMm:30},exact=section(shape);
  let area=0,xx=0,yy=0;const count=100000,dx=shape.widthMm/count,r=shape.heightMm/2,l=(shape.widthMm-shape.heightMm)/2;
  for(let i=0;i<count;i++){
    const x=-shape.widthMm/2+(i+0.5)*dx,h=Math.sqrt(Math.max(0,r*r-Math.max(Math.abs(x)-l,0)**2));
    area+=2*h*dx;xx+=x*x*2*h*dx;yy+=2*h**3/3*dx;
  }
  for(const [got,want] of [[area,exact.a],[xx,exact.xx],[yy,exact.yy]])assert.ok(Math.abs(got-want)<Math.abs(want)*1e-6);
});

for(const spec of mechanicalSpecimens)test(spec.id+': empty document, retrospective intent, reorder, repair, undo/redo and reopen',()=>{
  const s=createMechanicalSpecimen(spec);
  try{
    assertMechanicalSource(s.history,spec);const initial=s.session.save();
    const edited=exerciseMechanicalHistory(s,spec);
    assert.notEqual(edited.archive,initial);
    assertMechanicalSource(runtime.reopen(edited.archive),edited.definition);
    for(const definition of [spec,edited.definition]){
      const witness=materialWitness(definition);assert.ok(witness.rays.length>=8);
      assert.ok(witness.rays.some(r=>r.material)&&witness.rays.some(r=>!r.material));
      assert.ok(witness.text.includes('COVARIANCE'));
    }
  }finally{s.session.cancel();}
});
