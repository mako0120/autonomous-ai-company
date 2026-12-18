import {test} from 'node:test';
import assert from 'node:assert/strict';
import {percentile} from './test-ws-load.mjs';

test('nearest-rank percentiles use sorted samples without mutation',()=>{
  const samples=[90,10,50,30,70];
  assert.equal(percentile(samples,.50),50);
  assert.equal(percentile(samples,.95),90);
  assert.equal(percentile(samples,.99),90);
  assert.deepEqual(samples,[90,10,50,30,70]);
});
test('reject invalid percentile and latency samples',()=>{
  for(const [values,p] of [[[],.5],[[1],-1],[[1],1.1],[[1,NaN],.5],[[-1],.5]])
    assert.throws(()=>percentile(values,p));
});
