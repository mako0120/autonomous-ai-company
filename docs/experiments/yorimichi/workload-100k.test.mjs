import {test} from 'node:test';
import assert from 'node:assert/strict';
import {workload} from './workload-100k.mjs';
test('100k users each send 40 chars every 10 seconds for 3h',()=>{
 const r=workload();
 assert.equal(r.rooms,50000);
 assert.equal(r.rounds,'1080');
 assert.equal(r.messages,'108000000');
 assert.equal(r.messagesPerSecond,'10000');
 assert.equal(r.peerDeliveries,'108000000');
 assert.equal(r.payloadBytesPerMessage,'120');
 assert.equal(r.assumedOutboundBytesPerDelivery,'256');
 assert.equal(r.outboundBytes,'27648000000');
});
test('sender echo doubles outbound deliveries, not authored messages',()=>{
 const r=workload({echoToSender:true});
 assert.equal(r.messages,'108000000');
 assert.equal(r.outboundDeliveries,'216000000');
 assert.equal(r.outboundBytes,'55296000000');
});
test('reject invalid work and unsafe values',()=>{
 for(const opts of [{users:99999},{intervalSeconds:0},{seconds:10801},{chars:-1},{users:Number.MAX_SAFE_INTEGER+1},{echoToSender:'yes'}])assert.throws(()=>workload(opts));
});
test('unicode assumption is explicit and configurable',()=>{
 const r=workload({users:4,seconds:20,intervalSeconds:10,chars:40,bytesPerChar:1,outboundOverheadBytes:0});
 assert.equal(r.messages,'8');assert.equal(r.outboundBytes,'320');
});
