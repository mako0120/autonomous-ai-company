// Opt-in local real-socket load test; no external target or npm dependency.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {Wire} from './chat-client.mjs';
import {LatencyHistogram} from './latency-histogram.mjs';
import {assessLoad} from './load-evidence-gate.mjs';
const endpoint='ws://127.0.0.1:8796/connection/websocket';
const health='http://127.0.0.1:8796/health';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
export function percentile(values,p) {
  if(!Array.isArray(values)||!values.length||!Number.isFinite(p)||p<0||p>1||values.some(v=>!Number.isFinite(v)||v<0))throw new Error('invalid latency sample');
  const sorted=[...values].sort((a,b)=>a-b);
  return Math.round(sorted[Math.max(0,Math.ceil(p*sorted.length)-1)]);
}
export function integer(raw, min, max, fallback) {
  if(raw===undefined||raw==='')return fallback;
  if(!/^(0|[1-9]\d*)$/.test(raw))throw new Error('invalid integer');
  const n=Number(raw);if(!Number.isSafeInteger(n)||n<min||n>max)throw new Error('out of range');return n;
}
export function payload(n) {
  let text='';for(let i=0;i<40;i++){text+=String.fromCodePoint(0x3042+n%64);n=Math.floor(n/64);}return text;
}
async function batches(count,concurrency,fn) {
  for(let i=0;i<count;i+=concurrency){const results=await Promise.allSettled(Array.from({length:Math.min(concurrency,count-i)},(_,j)=>fn(i+j)));for(const result of results)if(result.status==='rejected')throw result.reason;}
}
export async function runFleet({users,rounds,makePeer,wait=sleep,clock=()=>performance.now(),interval=10000,log=console.log}) {
  if(!Number.isInteger(users)||users<4||users>5000||users%2||!Number.isInteger(rounds)||rounds<1||rounds>1080)throw new Error('invalid workload');
  const peers=[],pairs=[];let sends=0,reads=0,acks=0,checks=0;
  const rpcLatency={send:new LatencyHistogram(),read:new LatencyHistogram(),ack:new LatencyHistogram()};
  const measuredRpc=async(peer,method,args)=>{
    const began=clock();
    try {return await peer.rpc(method,args);} finally {rpcLatency[method].record(Math.max(0,clock()-began));}
  };
  const check=(x)=>{assert.ok(x);checks++;};
  const start=clock();
  try {
    await batches(users,32,async i=>{const peer=makePeer();peers[i]=peer;await peer.connect();});
    // Pair creation is deliberately sequential: concurrent joins need not pair by input order.
    for(let i=0;i<users;i+=2){const a=peers[i],b=peers[i+1];const old=(await a.rpc('join')).state;const s=(await b.rpc('join')).state;const fresh=(await a.rpc('status')).state;check(old.phase==='waiting'&&s.phase==='matched'&&fresh.scope===s.scope&&old.scope!==s.scope);pairs.push({a,b,scope:s.scope});}
    check(new Set(pairs.map(p=>p.scope)).size===pairs.length);
    const admission=clock()-start;log('WS_ADMITTED users='+users+' rooms='+pairs.length+' elapsed_ms='+Math.round(admission));
    const began=clock(), durations=[], lateness=[];
    for(let t=0;t<rounds;t++){
      const planned=began+t*interval;await wait(Math.max(0,planned-clock()));const ts=clock();lateness.push(Math.max(0,ts-planned));
      // Fixed wall-clock round cadence. A slow round is a failure, not silently rescheduled.
      await batches(pairs.length,32,async i=>{
        const {a,b,scope}=pairs[i], ps=[a,b],texts=[payload(t*users+2*i),payload(t*users+2*i+1)];
        for(let j=0;j<2;j++){await measuredRpc(ps[j],'send',{scope,text:texts[j]});sends++;}
        for(let j=0;j<2;j++){
          const r=await measuredRpc(ps[j],'read',{scope,after:2*t});reads++;
          check(r.state?.scope===scope&&!r.reset&&r.through===2*t+2&&r.messages?.length===2);
          for(let k=0;k<2;k++)check(r.messages[k].seq===2*t+k+1&&r.messages[k].text===texts[k]&&r.messages[k].mine===(j===k));
          await measuredRpc(ps[j],'ack',{scope,through:r.through});acks++;
        }
      });
      const duration=clock()-ts;durations.push(Math.round(duration));
      check(clock()<=planned+interval);check(peers.every(p=>!p.dead));
      log('WS_ROUND '+(t+1)+' sends='+sends+' elapsed_ms='+Math.round(duration));
    }
    await wait(Math.max(0,began+rounds*interval-clock()));check(peers.every(p=>!p.dead));
    check(sends===users*rounds&&reads===sends&&acks===sends);
    // Explicit leave verifies both peers lose room access before socket teardown.
    await batches(pairs.length,32,async i=>{const {a,b,scope}=pairs[i];await a.rpc('leave',{scope});const state=(await b.rpc('status')).state;check(state.phase==='idle'&&!state.scope);await assert.rejects(b.rpc('read',{scope}));checks++;});
    return {users,rooms:pairs.length,sends,reads,acks,checks,admissionMs:Math.round(admission),roundMs:durations,roundP50Ms:percentile(durations,.50),roundP95Ms:percentile(durations,.95),roundP99Ms:percentile(durations,.99),maxScheduleLatenessMs:Math.round(Math.max(...lateness)),rpcLatencyMs:Object.fromEntries(Object.entries(rpcLatency).map(([method,histogram])=>[method,histogram.summary()])),elapsedMs:Math.round(clock()-start)};
  }finally{for(const p of peers)p?.close();}
}
async function main(){
  const users=integer(process.env.YORIMICHI_LOAD_CLIENTS,4,5000,256),rounds=integer(process.env.YORIMICHI_LOAD_ROUNDS,1,1080,6);
  if(users%2)throw new Error('even clients required');
  const r=await fetch(health,{signal:AbortSignal.timeout(5000)});assert.ok(r.ok&&await r.text()==='yorimichi-local-v1');
  const result=await runFleet({users,rounds,makePeer:()=>new Wire(new WebSocket(endpoint),()=>{},()=>{})});
  const gate=assessLoad(result);
  console.log('YORIMICHI_WS_LOAD_EVIDENCE '+JSON.stringify({result,gate}));
  assert.ok(gate.pass,'load evidence gate failed: '+gate.failures.join('; '));
  console.log('YORIMICHI_WS_LOAD_PASS '+JSON.stringify(result));
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)await main();
