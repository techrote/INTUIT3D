import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';

const root=fileURLToPath(new URL('../../packages/workflow-runtime/evidence/intent-first-002/mechanical-topology/',import.meta.url));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
test('checked-out original native topology evidence retains every recorded STEP and semantic archive byte',()=>{
  const report=JSON.parse(readFileSync(join(root,'qualification.json'),'utf8'));
  assert.equal(report.directNativeExecutions,9);assert.equal(report.records.length,9);
  for(const entry of report.records){
    assert.match(entry.label,/^[a-z][a-z-]+$/);
    assert.equal(hash(readFileSync(join(root,entry.label+'.step'))),entry.stepSha256,
      entry.label+' original STEP was changed, including possible checkout newline conversion');
    assert.equal(hash(readFileSync(join(root,entry.label+'.model.json'))),entry.archiveSha256,
      entry.label+' semantic archive was changed');
    const evaluation=JSON.parse(readFileSync(join(root,entry.label+'.evaluation.json'),'utf8'));
    assert.equal(evaluation.artifact.sha256,entry.stepSha256);
    assert.equal(evaluation.revision,entry.revision);
  }
});
