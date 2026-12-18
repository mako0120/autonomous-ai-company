import test from 'node:test';
import assert from 'node:assert/strict';
import {LatencyHistogram} from './latency-histogram.mjs';
test('nearest rank quantiles use one-millisecond buckets',()=>{
 const h=new LatencyHistogram();
 for(const n of [1,2,3,4,5,6,7,8,9,10])h.record(n);
 assert.deepEqual(h.summary(),{count:10,p50:5,p95:10,p99:10,overflow:0,precisionMs:1});
});
test('saturates latency reporting at 60s and counts overflow',()=>{
 const h=new LatencyHistogram();
 h.record(60000);h.record(120000);h.record(0);
 assert.equal(h.summary().overflow,2);
 assert.equal(h.percentile(1),60000);
});
test('rejects invalid latency and empty quantiles',()=>{
 const h=new LatencyHistogram();
 assert.throws(()=>h.percentile(.5),RangeError);
 for(const n of [NaN,Infinity,-1])assert.throws(()=>h.record(n),RangeError);
 h.record(1);
 for(const p of [-1,1.1,NaN])assert.throws(()=>h.percentile(p),RangeError);
});
test('large workload does not grow memory with number of samples',()=>{
 const h=new LatencyHistogram();
 const bytes=h.buckets.byteLength;
 for(let i=0;i<1000000;i++)h.record(i%100);
 assert.equal(h.count,1000000);
 assert.equal(h.buckets.byteLength,bytes);
 assert.equal(h.percentile(.99),98);
});

test('sub-60s values never count as overflow after rounding',()=>{
 const h=new LatencyHistogram();
 h.record(59999.49);h.record(59999.5);h.record(59999.999);
 assert.equal(h.count,3);
 assert.equal(h.overflow,0);
 assert.equal(h.percentile(1),59999);
 h.record(60000);
 assert.equal(h.overflow,1);
 assert.equal(h.percentile(1),60000);
});
