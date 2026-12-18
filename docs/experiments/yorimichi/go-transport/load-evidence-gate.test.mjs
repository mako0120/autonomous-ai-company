import test from 'node:test';
import assert from 'node:assert/strict';
import {assessLoad} from './load-evidence-gate.mjs';
const sample=()=>({users:4,rooms:2,sends:8,reads:8,acks:8,roundMs:[15,18],admissionMs:30,elapsedMs:20000,roundP50Ms:15,roundP95Ms:18,roundP99Ms:18,maxScheduleLatenessMs:2,rpcLatencyMs:Object.fromEntries(['send','read','ack'].map(k=>[k,{count:8,p50:1,p95:2,p99:3,overflow:0,precisionMs:1}]))});
test('complete real-socket evidence shape passes',()=>assert.equal(assessLoad(sample()).pass,true));
test('missing ACK fails closed',()=>{const r=sample();r.acks--;assert.match(assessLoad(r).failures.join(','),/incomplete/);});
test('high p99 and schedule lateness fail',()=>{const r=sample();r.rpcLatencyMs.send.p99=2000;r.maxScheduleLatenessMs=2000;assert.equal(assessLoad(r).pass,false);});
test('missing metrics and overflow fail',()=>{const r=sample();delete r.rpcLatencyMs.read;r.rpcLatencyMs.ack.overflow=1;assert.equal(assessLoad(r).pass,false);});
test('invalid thresholds rejected',()=>assert.throws(()=>assessLoad(sample(),{maxRpcP99Ms:-1}),RangeError));
test('no evidence cannot pass',()=>assert.equal(assessLoad(null).pass,false));

test('fabricated round percentile cannot pass',()=>{const r=sample();r.roundP99Ms=17;assert.match(assessLoad(r).failures.join(','),/percentiles disagree/);});
test('negative ACK and fractional RPC count fail closed',()=>{const r=sample();r.acks=-1;r.rpcLatencyMs.send.count=7.5;const failures=assessLoad(r).failures.join(',');assert.match(failures,/incomplete/);assert.match(failures,/invalid send/);});
test('fractional overflow and negative round duration fail closed',()=>{const r=sample();r.rpcLatencyMs.ack.overflow=0.5;r.roundMs[0]=-1;assert.equal(assessLoad(r).pass,false);});

test('elapsed shorter than admission cannot pass',()=>{const r=sample();r.elapsedMs=29;assert.match(assessLoad(r).failures.join(','),/shorter than admission/);});
test('round longer than total elapsed cannot pass',()=>{const r=sample();r.roundMs=[15,20001];r.roundP50Ms=15;r.roundP95Ms=20001;r.roundP99Ms=20001;assert.match(assessLoad(r).failures.join(','),/round duration exceeds/);});
