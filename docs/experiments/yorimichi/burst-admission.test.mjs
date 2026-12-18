import test from 'node:test';
import assert from 'node:assert/strict';
import {simulateAdmission,simultaneous,staggered} from './burst-admission.mjs';

test('100k simultaneous messages respect 20k queue and 2s deadline',()=>{
  const r=simulateAdmission({arrivals:[...simultaneous(100000)]});
  assert.equal(r.attempted,100000);
  assert.equal(r.admitted,20000);
  assert.equal(r.rejectedCapacity,80000);
  assert.equal(r.rejectedDeadline,0);
  assert.equal(r.maxBacklog,20000);
  assert.equal(r.lastCompletionMs,2000);
});
test('100-microsecond staggered 100k arrivals fit nominal 10k/s rate',()=>{
  const r=simulateAdmission({arrivals:[...staggered(100000,0.1)]});
  assert.equal(r.admitted,100000);
  assert.equal(r.rejectedCapacity+r.rejectedDeadline,0);
  assert.ok(r.maxBacklog <= 2);
});
test('strict deadline rejects even when queue has space',()=>{
  const r=simulateAdmission({arrivals:[0,0,0],ratePerSecond:1,maxQueued:10,maxWaitMs:1500});
  assert.deepEqual([r.admitted,r.rejectedDeadline,r.rejectedCapacity],[1,2,0]);
});
test('completed slots are released for later arrivals',()=>{
  const r=simulateAdmission({arrivals:[0,0,1000,1000],ratePerSecond:2,maxQueued:2,maxWaitMs:1000});
  assert.equal(r.admitted,4);
});
test('invalid configurations and out-of-order arrival fail closed',()=>{
  assert.throws(()=>simulateAdmission({arrivals:[1,0]}),RangeError);
  assert.throws(()=>simulateAdmission({arrivals:[NaN]}),RangeError);
  assert.throws(()=>simulateAdmission({arrivals:[0],ratePerSecond:0}),RangeError);
  assert.throws(()=>simulateAdmission({arrivals:[0],maxQueued:0}),RangeError);
  assert.throws(()=>simulateAdmission({arrivals:[0],maxWaitMs:-1}),RangeError);
});

test('burst with constrained deadline sheds excess without claiming delivery',()=>{
  const r=simulateAdmission({arrivals:[...simultaneous(100000)],ratePerSecond:10000,maxQueued:20000,maxWaitMs:500});
  assert.equal(r.admitted,5000);
  assert.equal(r.rejectedDeadline,95000);
  assert.equal(r.rejectedCapacity,0);
  assert.equal(r.lastCompletionMs,500);
});
test('retry storm remains bounded even when offered load exceeds service rate',()=>{
  const arrivals=Array.from({length:100000},(_,i)=>Math.floor(i/1000));
  const r=simulateAdmission({arrivals,ratePerSecond:10000,maxQueued:20000,maxWaitMs:2000});
  assert.equal(r.attempted,100000);
  assert.equal(r.admitted+r.rejectedCapacity+r.rejectedDeadline,100000);
  assert.ok(r.maxBacklog<=20000);
  assert.ok(r.maxWaitObservedMs<=2000);
  assert.ok(r.admitted<r.attempted);
});
