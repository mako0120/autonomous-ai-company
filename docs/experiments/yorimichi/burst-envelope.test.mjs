import {test} from 'node:test';
import assert from 'node:assert/strict';
import {burstEnvelope,requiredRate} from './burst-envelope.mjs';
test('100k simultaneous sends cannot be served instantly at 10k/s',()=>{
 const x=burstEnvelope();assert.equal(x.attempted,100000);assert.equal(x.accepted,20000);assert.equal(x.rejected,80000);assert.equal(x.drainMs,2000);assert.equal(x.unboundedDrainMs,10000);
});
test('one-second deadline needs 100k events/s',()=>{assert.equal(requiredRate({deadlineMs:1000}),100000);assert.equal(requiredRate({deadlineMs:100}),1000000);});
test('retry storm and reconnect amplify attempts',()=>{const x=burstEnvelope({duplicateFactor:3,reconnects:100000});assert.equal(x.attempted,400000);assert.equal(x.rejected,380000);});
test('larger capacity and bounded queue can absorb 100k',()=>{const x=burstEnvelope({processingPerSecond:100000,maxQueue:100000,maxWaitMs:1000});assert.equal(x.accepted,100000);assert.equal(x.rejected,0);assert.equal(x.drainMs,1000);});
test('reject invalid and overflow',()=>{for(const opts of [{users:99999},{processingPerSecond:0},{duplicateFactor:0},{maxWaitMs:0},{users:100000,duplicateFactor:Number.MAX_SAFE_INTEGER}])assert.throws(()=>burstEnvelope(opts));});
