import {test} from 'node:test';
import assert from 'node:assert/strict';
import {arrivalHistogram} from './arrival-burst.mjs';
test('perfect staggering is 10 arrivals per 1ms bucket',()=>{const x=arrivalHistogram({jitterMicroseconds:0});assert.equal(x.totalArrivals,100000);assert.equal(x.maxPerBucket,10);assert.equal(x.p99PerBucket,10);assert.equal(x.buckets,10000);});
test('5ms jitter preserves messages but creates variable arrival density',()=>{const x=arrivalHistogram();assert.equal(x.totalArrivals,100000);assert.equal(x.meanPerBucket,10);assert.ok(x.maxPerBucket>10);assert.ok(x.p99PerBucket>=10);assert.deepEqual(x,arrivalHistogram());});
test('10 pairs have 20 arrivals per period',()=>{const x=arrivalHistogram({users:20,intervalSeconds:1,gapMicroseconds:50000,bucketMicroseconds:100000,jitterMicroseconds:0});assert.equal(x.totalArrivals,20);assert.equal(x.maxPerBucket,2);});
test('invalid configs fail closed',()=>{for(const opts of [{users:99999},{gapMicroseconds:101},{bucketMicroseconds:3000},{jitterMicroseconds:5000000},{seed:-1}])assert.throws(()=>arrivalHistogram(opts));});
