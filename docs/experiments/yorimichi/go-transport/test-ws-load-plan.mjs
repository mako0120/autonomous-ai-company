// Deterministic harness logic tests only, never a real-socket capacity result.
import assert from 'node:assert/strict';
import {integer,payload,runFleet} from './test-ws-load.mjs';
assert.equal(integer('',4,5000,256),256);
for(const raw of ['-4','+4',' 4','04','4.5','5001','3','NaN'])assert.throws(()=>integer(raw,4,5000,256));
assert.equal([...payload(99999)].length,40);assert.equal(Buffer.byteLength(payload(99999)),120);
assert.equal(new Set(Array.from({length:1000},(_,i)=>payload(i))).size,1000);
function fakeFleet(failAt=-1,rpcCostMs=0){
 let now=0,waiting=null,created=0,closed=0,seq=0;
 const makePeer=()=>({id:++created,dead:false,state:{phase:'idle'},room:null,async connect(){if(this.id===failAt)throw Error('connect failure');},async rpc(method,q={}){
  if(['send','read','ack'].includes(method))now+=rpcCostMs;
  if(method==='join'){if(waiting){const p=waiting;waiting=null;const room={scope:'room-'+(++seq),messages:[],peers:[p,this]};for(const peer of room.peers){peer.room=room;peer.state={phase:'matched',scope:room.scope};}}else{waiting=this;this.state={phase:'waiting',scope:'waiting-'+this.id};}return {state:this.state};}
  if(method==='status')return {state:this.state};
  if(!this.room||this.room.scope!==q.scope)throw Error('denied');
  if(method==='send'){this.room.messages.push({seq:this.room.messages.length+1,text:q.text,id:this.id});return {state:this.state};}
  if(method==='read')return {state:this.state,through:this.room.messages.length,messages:this.room.messages.filter(m=>m.seq>q.after).map(m=>({seq:m.seq,text:m.text,mine:m.id===this.id}))};
  if(method==='ack')return {state:this.state};
  if(method==='leave'){for(const p of this.room.peers){p.state={phase:'idle'};p.room=null;}return {state:this.state};}
  throw Error('method');
 },close(){if(!this.dead){this.dead=true;closed++;}}});
 return {makePeer,wait:async ms=>{now+=ms;},clock:()=>now,counts:()=>({created,closed}),log:()=>{}};
}
for(let i=0;i<100;i++){
 const f=fakeFleet();const r=await runFleet({users:8,rounds:6,...f});assert.equal(r.sends,48);assert.equal(r.reads,48);assert.equal(r.acks,48);assert.equal(r.elapsedMs,60000);for(const method of ['send','read','ack']){assert.equal(r.rpcLatencyMs[method].count,48);assert.equal(r.rpcLatencyMs[method].p50,0);assert.equal(r.rpcLatencyMs[method].p95,0);assert.equal(r.rpcLatencyMs[method].p99,0);}assert.equal(r.maxScheduleLatenessMs,0);assert.deepEqual(f.counts(),{created:8,closed:8});
}
const failure=fakeFleet(3);await assert.rejects(runFleet({users:8,rounds:1,...failure}),/connect failure/);assert.deepEqual(failure.counts(),{created:8,closed:8});
// Deadline overrun must fail and close all connected peers (not silently pass a slow round).
const slow=fakeFleet(-1,500);
await assert.rejects(runFleet({users:8,rounds:1,...slow}),{name:'AssertionError'});
assert.deepEqual(slow.counts(),{created:8,closed:8});
// Latency samples must represent the synthetic RPC clock, not the round aggregate.
const timed=fakeFleet(-1,3);
const timedResult=await runFleet({users:8,rounds:1,...timed,interval:1000});
for(const method of ['send','read','ack']){
  assert.equal(timedResult.rpcLatencyMs[method].count,8);
  assert.equal(timedResult.rpcLatencyMs[method].p50,3);
  assert.equal(timedResult.rpcLatencyMs[method].p95,3);
  assert.equal(timedResult.rpcLatencyMs[method].p99,3);
}
assert.deepEqual(timed.counts(),{created:8,closed:8});
console.log('WS_LOAD_PLAN_PASS iterations=100');
