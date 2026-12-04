#!/usr/bin/env node
/** Explicit negative fixture for a real browser repair journey. Never produces STEP. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import * as model from '@intuit3d/model';
import {runtime} from './cad-specimens.mjs';
const [mode,path,out]=process.argv.slice(2);
assert.ok(path&&['--wrong','--check-ready'].includes(mode));
const text=readFileSync(path,'utf8'),history=runtime.reopen(text);
assert.equal(runtime.save(history),text,'canonical archive required');
const inspect=h=>runtime.inspect(h).features.find(f=>f.featureId==='cut')?.status;
assert.equal(inspect(history),'pending_exact_provider');
const cut=model.featuresOf(history.document).find(f=>f.id==='cut');
assert.equal(cut?.payload.targetBodyId,'body.plate');
assert.equal(cut?.writeTargets.length,1);
if(mode==='--wrong'){
  assert.ok(out);
  const wrong=runtime.commit(history,[{
    eventId:'evaluation.wrong.cut.'+history.document.revision,
    type:'feature.edit',featureId:'cut',
    patch:{payload:{...cut.payload,targetBodyId:'body.unrelated'}},
  }],history.document.revision);
  assert.equal(inspect(wrong),'invalid_feature');
  writeFileSync(out,runtime.save(wrong),{flag:'wx'});
}else assert.equal(out,undefined);
console.log('CANONICAL_BROWSER_ARCHIVE_'+(mode==='--wrong'?'NEGATIVE_FIXTURE_CREATED':'READY_VERIFIED'));
