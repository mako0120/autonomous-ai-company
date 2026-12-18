// Local-only, 1000 complete conversation cycles over actual HTTP; 1000 reusable synthetic sessions.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {readFileSync} from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';
const root=new URL('./',import.meta.url), origin='http://127.0.0.1:8794';
const photo=readFileSync(new URL('./photo.txt',root),'utf8').trim();
const p={mode:'personal',region:'kinki',sameRegion:true,language:'ja',interests:['music'],intent:'vent'};
let requests=0,checks=0,cycles=0,expectedDenials=0,serverErrors=0;
const start=performance.now();
const child=spawn(process.execPath,[new URL('./server.mjs',root).pathname],{env:{...process.env,YORIMICHI_MAX_SESSIONS:'1000'},stdio:['ignore','pipe','inherit']});
const exited=once(child,'exit');
function ck(value,name){checks++;assert.ok(value,name);}
async function request(path,body,token){requests++;const r=await fetch(origin+path,{method:body?'POST':'GET',headers:body?{'Content-Type':'application/json',Origin:origin,...(token?{Authorization:'Bearer '+token}:{})}:{},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(10000)});if(r.status>=500)serverErrors++;return {status:r.status,data:await r.json()};}
async function good(token,action,extra={}){const r=await request('/action',{action,...extra},token);ck(r.status===200&&!r.data.error,action+': '+JSON.stringify(r.data));return r.data;}
async function denied(token,action,extra,code){const r=await request('/action',{action,...extra},token);ck(r.status===400||r.status===401||r.status===429,action+' unexpected status');ck(r.data.error===code,action+' expected '+code+' got '+r.data.error);expectedDenials++;}
async function mapLimit(arr,fn,limit=32){let index=0;await Promise.all(Array.from({length:Math.min(limit,arr.length)},async()=>{while(index<arr.length){const i=index++;await fn(arr[i],i);}}));}
try{
 let output='';await Promise.race([new Promise((resolve,reject)=>{child.stdout.on('data',b=>{output+=b.toString();if(output.includes('sessions=1000'))resolve();});child.on('error',reject);child.on('exit',()=>reject(Error('server exited before ready')));}),sleep(5000).then(()=>{throw Error('startup timeout');})]);
 const ids=Array(1000);await mapLimit(ids,async(_,i)=>{const r=await request('/session',{adult:true,profile:p});ck(r.status===200&&!!r.data.token,'session '+i);ids[i]=r.data.token;});ck(new Set(ids).size===1000,'unique tokens');
 const overflow=await request('/session',{adult:true,profile:p});ck(overflow.status===429&&overflow.data.error==='CAPACITY','capacity denial');expectedDenials++;
 ck((await request('/presence')).data.onlineSessions===1000,'presence 1000');
 const pairs=Array.from({length:500},(_,i)=>({a:ids[i*2],b:ids[i*2+1]}));
 for(let round=0;round<2;round++){
  // Join serially so the test controls partner identity rather than guessing randomly matched pairs.
  for(const pair of pairs){const {a,b}=pair;ck((await good(a,'join')).state==='waiting','wait');const v=await good(b,'join');ck(v.state==='matched'&&v.messages.length===0&&!v.shareEnabled&&!v.photoReady,'fresh room');pair.room=v.roomId;ck((await good(a,'status')).roomId===pair.room,'same room');}
  ck(new Set(pairs.map(x=>x.room)).size===500,'500 unique rooms');
  await mapLimit(pairs,async({a,b,room},i)=>{const extra={roomId:room};await good(a,'send',{...extra,text:'こんにちは'});await good(b,'send',{...extra,text:'こんばんは'});const v=await good(a,'status');ck(v.messages.length===2&&v.messages[1].text==='こんばんは'&&!v.messages[1].mine,'peer text');await denied(ids[(i*2+2)%1000],'send',{...extra,text:'foreign'},'STALE_ROOM');await good(a,'photoConsent',{...extra,enabled:true});ck(!(await good(a,'status')).photoReady,'unilateral photo');await good(b,'photoConsent',{...extra,enabled:true});const own=(await good(a,'sharePropose',{...extra,scope:'own'})).share;ck(own.ready&&!own.text.includes('こんばんは'),'own share private');ck((await good(a,'shareExport',{...extra,shareId:own.id})).shareText===own.text,'own export');await denied(b,'shareExport',{...extra,shareId:own.id},'SHARE_NOT_READY');await denied(a,'sharePropose',{...extra,scope:'both'},'SHARE_DISABLED');await good(a,'shareOpt',{...extra,enabled:true});await good(b,'shareOpt',{...extra,enabled:true});const both=(await good(a,'sharePropose',{...extra,scope:'both'})).share;ck(both.ready&&both.text.includes('こんばんは'),'shared mode');ck((await good(a,'shareExport',{...extra,shareId:both.id})).shareText===both.text,'share export');await good(b,'shareOpt',{...extra,enabled:false});await denied(a,'shareExport',{...extra,shareId:both.id},'SHARE_NOT_READY');});
  await sleep(850);
  await mapLimit(pairs,async({a,b,room},i)=>{const extra={roomId:room};const v=await good(a,'photoSend',{...extra,data:photo});const id=v.messages.find(x=>x.kind==='photo')?.id;ck(!!id,'photo metadata');ck(!JSON.stringify(await good(b,'status')).includes(photo),'no photo bytes in status');ck((await good(b,'photoGet',{...extra,photoId:id})).photo===photo,'actual JPEG byte roundtrip');await denied(ids[(i*2+2)%1000],'photoGet',{...extra,photoId:id},'STALE_ROOM');await good(b,'photoConsent',{...extra,enabled:false});await denied(b,'photoGet',{...extra,photoId:id},'PHOTO_UNAVAILABLE');});
  await mapLimit(pairs,async({a,b,room})=>{ck((await good(a,'exit')).state==='idle','exit');const v=await good(b,'status');ck(v.state==='idle'&&v.messages.length===0&&v.share===null&&!v.photoReady,'peer cleanup');await denied(b,'send',{roomId:room,text:'stale'},'STALE_ROOM');cycles++;});
  console.log('completed round',round+1,'cycles',cycles,'requests',requests);
  if(round===0)await sleep(1600);
 }
 ck(cycles===1000&&serverErrors===0,'1000 cycles, zero server errors');
 console.log(JSON.stringify({cycles,requests,checks,expectedDenials,serverErrors,elapsedMs:Math.round(performance.now()-start),sessions:1000,roomsPerRound:500,rounds:2}));
}finally{child.kill('SIGTERM');await exited;}
