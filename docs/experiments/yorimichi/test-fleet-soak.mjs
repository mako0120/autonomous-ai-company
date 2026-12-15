// Real local chat HTTP/SSE integration, two independent worker processes.
import assert from 'node:assert/strict';
import {get} from 'node:http';
import {setTimeout as sleep} from 'node:timers/promises';
import {readFileSync} from 'node:fs';
import {startFleet,fleetConfig} from './local-fleet.mjs';
const cfg=fleetConfig({YORIMICHI_SHARDS:'4',YORIMICHI_MAX_SESSIONS:'1000',YORIMICHI_BASE_PORT:'18850',YORIMICHI_GATEWAY_PORT:'18849'});
const f=await startFleet({config:cfg,restartMs:2500});
const base='http://127.0.0.1:'+cfg.gatewayPort, origin=i=>'http://127.0.0.1:'+(cfg.basePort+i);
const profile={mode:'random',region:'none',sameRegion:false,language:'ja',interests:[],intent:'any'};
const text='あ'.repeat(40),photo=readFileSync(new URL('./photo.txt',import.meta.url),'utf8').trim();
let checks=0,requests=0,denials=0,unexpected5xx=0,expected503=0,cycles=0,sends=0,acks=0,noticeChecks=0,peakStreams=0,streamOpens=0,photoCycles=0;
const streams=new Set(),start=performance.now();
function ck(v,name){checks++;assert.ok(v,name);}
async function until(fn,name,timeout=10000){const end=Date.now()+timeout;while(Date.now()<end){if(await fn())return;await sleep(20);}throw Error('timeout '+name);}
async function mapLimit(arr,fn,limit=32){let i=0;await Promise.all(Array.from({length:Math.min(limit,arr.length)},async()=>{while(i<arr.length){const j=i++;await fn(arr[j],j);}}));}
async function req(url,body,token,{redirect='error',full=false}={}){requests++;const r=await fetch(url,{method:body?'POST':'GET',headers:body?{'Content-Type':'application/json',Origin:new URL(url).origin,...(token?{Authorization:'Bearer '+token}:{})}:{},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(10000),redirect});if(r.status>=500){if(r.status===503&&full)expected503++;else unexpected5xx++;}return r;}
async function act(u,action,extra={},expected=null){const r=await req(origin(u.shard)+'/action',{action,...extra},u.token),v=await r.json();if(expected){ck(v.error===expected&&r.status>=400&&r.status<500,action+' expected '+expected+' got '+JSON.stringify(v));denials++;}else ck(r.status===200&&!v.error,action+' '+JSON.stringify(v));return v;}
async function status(){return (await req(base+'/status')).json();}
async function session(shard){const r=await req(origin(shard)+'/session',{adult:true,profile}),v=await r.json();ck(r.status===200&&!!v.token,'session');return {shard,token:v.token};}
function openStream(u){return new Promise((resolve,reject)=>{const s={changes:0,closed:false,buf:'',req:null};let timer=setTimeout(()=>{s.req?.destroy();reject(Error('SSE first frame timeout'));},10000);s.req=get(origin(u.shard)+'/events',{agent:false,headers:{Authorization:'Bearer '+u.token}},res=>{try{ck(res.statusCode===200,'SSE authorized');res.setEncoding('utf8');res.on('data',chunk=>{s.buf+=chunk;let i;while((i=s.buf.indexOf('\n\n'))>=0){const frame=s.buf.slice(0,i);s.buf=s.buf.slice(i+2);if(frame.startsWith('event: change\n')){s.changes++;if(s.changes===1){clearTimeout(timer);u.stream=s;streams.add(s);streamOpens++;peakStreams=Math.max(peakStreams,streams.size);resolve(s);}}}});const closed=()=>{s.closed=true;streams.delete(s);};res.on('end',closed);res.on('close',closed);res.on('error',closed);}catch(e){clearTimeout(timer);reject(e);}});s.req.on('error',e=>{clearTimeout(timer);s.closed=true;streams.delete(s);reject(e);});});}
async function makePairs(users){const pairs=[];for(let i=0;i<users.length;i+=2){const a=users[i],b=users[i+1];const w=await act(a,'join'),m=await act(b,'join');ck(w.state==='waiting'&&m.state==='matched'&&!m.messages.length,'fresh match');ck((await act(a,'status')).roomId===m.roomId,'reciprocal');pairs.push({a,b,rid:m.roomId});}return pairs;}
async function sendPair(x,round){const {a,b,rid}=x;const sa=a.stream.changes,sb=b.stream.changes;const v=await act(a,'send',{roomId:rid,text,cursor:{roomId:rid,seq:round*2}});sends++;ck(v.messages.at(-1)?.text===text&&v.messages.at(-1)?.mine,'sender response');await until(()=>b.stream.changes>sb,'peer notice');noticeChecks++;const q=await act(b,'status',{cursor:{roomId:rid,seq:round*2}});ck(q.messages.at(-1)?.text===text&&!q.messages.at(-1)?.mine,'peer text');await act(b,'ack',{roomId:rid,through:q.receiveThrough,compact:true});acks++;const t=await act(b,'send',{roomId:rid,text:'返'.repeat(40),cursor:{roomId:rid,seq:q.receiveThrough}});sends++;ck(t.messages.at(-1)?.text==='返'.repeat(40),'reply');await until(()=>a.stream.changes>sa,'reply notice');noticeChecks++;const z=await act(a,'status',{cursor:{roomId:rid,seq:v.receiveThrough}});ck(z.messages.at(-1)?.text==='返'.repeat(40)&&!z.messages.at(-1)?.mine,'reply received');const ack=await act(a,'ack',{roomId:rid,through:z.receiveThrough,compact:true});acks++;ck(ack.ackThrough===z.receiveThrough,'compact ack');}
async function closePair(x){const v=await act(x.a,'exit',{roomId:x.rid}),w=await act(x.b,'status');ck(v.state==='idle'&&w.state==='idle'&&!w.messages.length&&!w.share&&!w.photoReady,'both clear');await act(x.b,'send',{roomId:x.rid,text:'old'},'STALE_ROOM');cycles++;}
// Six real-time 10s rounds: all 4k clients maintain real SSE streams.
const rounds=6,latencies=[],roundTimes=[];let maxRssKiB=0;
const readRss=()=>{let total=0;for(const pid of [process.pid,...[0,1,2,3].map(i=>f.workerPid(i))]){try{const row=readFileSync('/proc/'+pid+'/status','utf8').match(/^VmRSS:\s+(\d+)/m);total+=Number(row?.[1]??0);}catch{}}maxRssKiB=Math.max(total,maxRssKiB);return total;};
try{
 await until(async()=> (await status()).complete,'ready');
 const users=[[],[],[],[]];await Promise.all(users.map(async (list,shard)=>{await mapLimit(Array.from({length:1000}),async(_,i)=>{list[i]=await session(shard);},24);}));
 ck((await status()).onlineSessions===4000,'4000 admitted');
 await mapLimit(users.flat(),openStream,80);ck(streams.size===4000,'4000 simultaneous streams');
 const pairs=(await Promise.all(users.map(makePairs))).flat();ck(new Set(pairs.map(x=>x.rid)).size===2000,'2000 distinct rooms');
 console.log('READY',JSON.stringify({sessions:4000,rooms:2000,streams:streams.size,elapsedMs:Math.round(performance.now()-start)}));
 const soakStart=performance.now();
 for(let round=0;round<rounds;round++){
   const scheduled=soakStart+round*10000;await sleep(Math.max(0,scheduled-performance.now()));const tick=performance.now();
   await mapLimit(pairs,async x=>{const t=performance.now();await sendPair(x,round);latencies.push(performance.now()-t);},96);
   const state=await status();ck(state.complete&&state.onlineSessions===4000&&streams.size===4000,'stable all active');
   const ms=performance.now()-tick;roundTimes.push(Math.round(ms));readRss();
   console.log('ROUND',JSON.stringify({round:round+1,sends,acks,noticeChecks,activeStreams:streams.size,elapsedMs:Math.round(ms),scheduleLagMs:Math.round(tick-scheduled),aggregateRssMiB:Math.round(maxRssKiB/1024)}));
 }
 await sleep(Math.max(0,soakStart+60000-performance.now()));const soakMs=performance.now()-soakStart;
 ck(sends===24000&&acks===24000&&noticeChecks===24000&&unexpected5xx===0,'all messages checked');
 await mapLimit(pairs,closePair,96);ck(cycles===2000,'all exited');
 latencies.sort((a,b)=>a-b);const q=p=>Math.round(latencies[Math.ceil(p*latencies.length)-1]);
 console.log('RESULT',JSON.stringify({sessions:4000,rooms:2000,rounds,soakMs:Math.round(soakMs),checks,requests,sends,acks,noticeChecks,cycles,denials,unexpected5xx,peakStreams,roundTimes,pairTransactionP50Ms:q(.5),pairTransactionP95Ms:q(.95),pairTransactionP99Ms:q(.99),aggregatePeakSampledRssMiB:Math.round(maxRssKiB/1024),elapsedMs:Math.round(performance.now()-start)}));
}finally{for(const s of streams)s.req.destroy();await f.stop();}
