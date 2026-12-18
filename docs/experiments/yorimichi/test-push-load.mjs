// Real loopback SSE sockets, synthetic sessions; not the complete chat server or cloud benchmark.
import {createServer, get} from 'node:http';
import {once} from 'node:events';
import {performance} from 'node:perf_hooks';
import assert from 'node:assert/strict';
import {createPush} from './push.mjs';
const count=Number(process.argv[2]??50);
if(!Number.isSafeInteger(count)||count<2||count>5000)throw Error('choose 2..5000 local test sockets');
const live=new Set(Array.from({length:count+1},(_,i)=>`synthetic-${i}`));
const hub=createPush({status:t=>live.has(t)?{onlineSessions:live.size}:null,heartbeatMs:60000,maxStreams:count});
const server=createServer((req,res)=>{if(!hub.attach(req.headers.authorization,res)){res.writeHead(403);res.end();}});
server.listen(0,'127.0.0.1');await once(server,'listening');
const port=server.address().port,clients=[];
const baseline=process.memoryUsage().rss,started=performance.now();
function open(token){return new Promise((resolve,reject)=>{
 const client={token,events:[],waiters:[],buf:'',closed:false};clients.push(client);
 const req=get({host:'127.0.0.1',port,agent:false,headers:{Authorization:token}},res=>{
  client.res=res;client.status=res.statusCode;res.setEncoding('utf8');
  res.on('data',chunk=>{client.buf+=chunk;assert.ok(client.buf.length<65536);let i;while((i=client.buf.indexOf('\n\n'))>=0){const event=client.buf.slice(0,i);client.buf=client.buf.slice(i+2);client.events.push({event,at:performance.now()});for(const fn of client.waiters.splice(0))fn();}});
  res.on('end',()=>{client.closed=true;for(const fn of client.waiters.splice(0))fn();});res.on('error',()=>{client.closed=true;for(const fn of client.waiters.splice(0))fn();});resolve(client);
 });client.req=req;req.on('error',reject);req.setTimeout(15000,()=>req.destroy(Error('socket timeout')));
});}
async function take(c){const deadline=performance.now()+15000;while(!c.events.length&&!c.closed){await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('frame timeout')),Math.max(1,deadline-performance.now()));c.waiters.push(()=>{clearTimeout(timer);resolve();});});}assert.ok(c.events.length,'stream closed before event');return c.events.shift();}
function pct(xs,p){const s=[...xs].sort((a,b)=>a-b);return +s[Math.ceil(p*s.length)-1].toFixed(2);}
try{
 const peers=[];for(let i=0;i<count;i+=100){const batch=await Promise.all(Array.from({length:Math.min(100,count-i)},(_,j)=>open(`synthetic-${i+j}`)));await Promise.all(batch.map(async c=>{assert.equal(c.status,200);assert.equal((await take(c)).event,'event: change\ndata: {}');}));peers.push(...batch);}
 const connectMs=performance.now()-started;assert.equal(hub.size(),count);
 const extra=await open(`synthetic-${count}`);assert.equal(extra.status,403);
 const latencies=[];
 for(let round=0;round<5;round++){
  const selected=peers.filter((_,i)=>i%2===round%2);const t=performance.now();hub.notify(selected.map(c=>c.token));
  for(const c of selected){const v=await take(c);assert.equal(v.event,'event: change\ndata: {}');latencies.push(v.at-t);}
  hub.heartbeat();for(const c of peers){const v=await take(c);assert.ok(v.event.startsWith('event: presence\n'),'non-target must not get change');assert.equal(JSON.parse(v.event.split('\ndata: ')[1]).onlineSessions,count+1);}
 }
 const original=peers[0],replacement=await open(original.token);assert.equal(replacement.status,200);assert.equal((await take(replacement)).event,'event: change\ndata: {}');assert.equal(hub.size(),count);
 live.delete(peers[1].token);hub.heartbeat();assert.equal((await take(peers[1])).event,'event: expired\ndata: {}');assert.equal(hub.size(),count-1);
 const rssMiB=(process.memoryUsage().rss-baseline)/1048576;
 const report={connections:count,connectMs:+connectMs.toFixed(2),notificationFrames:latencies.length,p50Ms:pct(latencies,.5),p95Ms:pct(latencies,.95),p99Ms:pct(latencies,.99),rssDeltaMiB:+rssMiB.toFixed(2),rounds:5,capDenied:true,targetIsolation:true,replacement:true,expiry:true};
 hub.stop();assert.equal(hub.size(),0);console.log(JSON.stringify(report));
}finally{hub.stop();for(const c of clients)c.req.destroy();server.closeAllConnections();await new Promise(r=>server.close(r));}
