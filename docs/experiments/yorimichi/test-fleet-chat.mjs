// Real local chat HTTP/SSE integration, two independent worker processes.
import assert from 'node:assert/strict';
import {get} from 'node:http';
import {setTimeout as sleep} from 'node:timers/promises';
import {readFileSync} from 'node:fs';
import {startFleet,fleetConfig} from './local-fleet.mjs';
const cfg=fleetConfig({YORIMICHI_SHARDS:'2',YORIMICHI_MAX_SESSIONS:'1000',YORIMICHI_BASE_PORT:'18820',YORIMICHI_GATEWAY_PORT:'18819'});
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
try{
 await until(async()=> (await status()).complete,'both ready');const original=[f.workerPid(0),f.workerPid(1)];ck(original[0]&&original[1]&&original[0]!==original[1],'independent PIDs');
 for(let j=0;j<2;j++){const r=await req(base+'/',null,null,{redirect:'manual'});ck(r.status===302&&[18820,18821].includes(Number(new URL(r.headers.get('location')).port)),'gateway redirect');}
 const users=[[],[]];await Promise.all([0,1].map(async shard=>{await mapLimit(Array.from({length:1000}),async(_,i)=>{users[shard][i]=await session(shard);});}));
 let state=await status();ck(state.complete&&state.onlineSessions===2000&&state.availableCapacity===0,'aggregate 2000');
 for(let j=0;j<2;j++){const r=await req(origin(j)+'/session',{adult:true,profile});ck(r.status===429&&(await r.json()).error==='CAPACITY','worker capacity');denials++;}
 ck((await req(base+'/',null,null,{redirect:'manual',full:true})).status===503,'gateway full');
 await mapLimit(users.flat(),openStream,80);ck(streams.size===2000,'2000 simultaneous SSE streams');
 const pairs=await Promise.all(users.map(makePairs));ck(new Set(pairs.flat().map(x=>x.rid)).size===1000,'1000 unique rooms');
 await mapLimit(pairs.flat(),x=>sendPair(x,0));console.log('INITIAL',JSON.stringify({requests,checks,sends,acks,peakStreams,rooms:1000}));
 await act({shard:1,token:users[0][0].token},'status',{},'UNAUTHENTICATED');
 await sleep(850);for(const x of [pairs[0][0],pairs[1][0]]){const {a,b,rid}=x;await act(a,'photoConsent',{roomId:rid,enabled:true});await act(b,'photoConsent',{roomId:rid,enabled:true});const v=await act(a,'photoSend',{roomId:rid,data:photo});const id=v.messages.find(m=>m.kind==='photo').id;ck((await act(b,'photoGet',{roomId:rid,photoId:id})).photo===photo,'photo roundtrip');await act(b,'photoConsent',{roomId:rid,enabled:false});await act(a,'photoGet',{roomId:rid,photoId:id},'PHOTO_UNAVAILABLE');const own=(await act(a,'sharePropose',{roomId:rid,scope:'own'})).share;ck(own.ready&&(await act(a,'shareExport',{roomId:rid,shareId:own.id})).shareText===own.text,'share export');photoCycles++;}
 process.kill(original[0],'SIGKILL');await until(async()=>!(await status()).complete,'partial outage',2000);
 state=await status();ck(state.onlineSessions===null&&state.knownOnlineSessions===1000,'partial presence');const keep=await act(pairs[1][0].b,'status');ck(keep.roomId===pairs[1][0].rid&&keep.messages.length===2,'survivor preserved');
 await until(()=>users[0].every(x=>x.stream.closed),'lost streams closed');ck(streams.size===1000,'only failed sockets closed');
 await sleep(850);await mapLimit(pairs[1],x=>sendPair(x,1));
 await until(async()=>{const s=await status();return s.complete&&s.shards[0].generation===2;},'worker restart');
 state=await status();ck(f.workerPid(0)!==original[0]&&f.workerPid(1)===original[1]&&state.onlineSessions===1000&&state.shards[0].onlineSessions===0,'only failed worker reset');
 await mapLimit(users[0],x=>act(x,'status',{},'UNAUTHENTICATED'));ck(streams.size===1000,'healthy streams still connected');
 const r=await req(base+'/',null,null,{redirect:'manual'});ck(r.status===302&&new URL(r.headers.get('location')).port==='18820','route to recovered');
 const fresh=[];await mapLimit(Array.from({length:1000}),async(_,i)=>{fresh[i]=await session(0);});await mapLimit(fresh,openStream,80);ck(streams.size===2000,'2000 streams restored');
 const recovered=await makePairs(fresh);await mapLimit(recovered,x=>sendPair(x,0));
 await mapLimit([...pairs[1],...recovered],closePair);
 await sleep(1600);const rotated=users[1].slice(1).concat(users[1][0]),rematched=await makePairs(rotated);await mapLimit(rematched,x=>sendPair(x,0));
 await act(pairs[1][0].a,'exit',{roomId:pairs[1][0].rid},'STALE_ROOM');await mapLimit(rematched,closePair);
 state=await status();ck(state.complete&&state.onlineSessions===2000,'sessions retained after exits');
 ck(cycles===1500&&unexpected5xx===0&&noticeChecks===5000,'clean cycles and no unexpected 5xx');
 console.log('RESULT',JSON.stringify({checks,requests,expectedDenials:denials,expected503,unexpected5xx,normalExitCycles:cycles,initialRooms:1000,crashEndedRooms:500,survivingRooms:500,recoveredRooms:500,rematchedRooms:500,peakStreams,streamOpens,sends,acks,noticeChecks,photoCycles,elapsedMs:Math.round(performance.now()-start)}));
}finally{for(const s of streams)s.req.destroy();await f.stop();}
