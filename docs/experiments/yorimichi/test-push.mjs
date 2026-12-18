import {createServer} from 'node:http';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import {createPush} from './push.mjs';
const live=new Set(['A','B','C']);
const hub=createPush({status:t=>live.has(t)?{onlineSessions:live.size}:null,heartbeatMs:60000,maxStreams:2});
const server=createServer((req,res)=>{if(!hub.attach(req.headers.authorization,res)){res.writeHead(403);res.end();}});
server.listen(0,'127.0.0.1');await once(server,'listening');
const url=`http://127.0.0.1:${server.address().port}`;
const clients=[];let count=0;
function ok(name,condition){assert.ok(condition,name);count++;console.log('PASS',name);}
async function open(token){const abort=new AbortController();clients.push(abort);return fetch(url,{headers:{Authorization:token},signal:abort.signal});}
async function frame(reader){let value='';const deadline=new Promise((_,reject)=>{const t=setTimeout(()=>reject(Error('read timeout')),2000);t.unref();});while(!value.includes('\n\n')){const part=await Promise.race([reader.read(),deadline]);if(part.done)break;value+=new TextDecoder().decode(part.value);}return value;}
try{
 const no=await open('bad');ok('invalid token denied',no.status===403);await no.text();
 const a=await open('A'),b=await open('B');ok('two real HTTP streams',a.status===200&&b.status===200&&hub.size()===2);
 const ar=a.body.getReader(),br=b.body.getReader();ok('initial change A',(await frame(ar)).includes('event: change'));ok('initial change B',(await frame(br)).includes('event: change'));
 const c=await open('C');ok('stream cap denied',c.status===403);await c.text();
 hub.notify(['A','A']);ok('targeted notification',(await frame(ar))==='event: change\ndata: {}\n\n');
 hub.heartbeat();ok('presence A',(await frame(ar)).includes('"onlineSessions":3'));ok('B did not receive A notification',(await frame(br)).startsWith('event: presence'));
 const replacement=await open('A');const rr=replacement.body.getReader();ok('replacement stream opened',(await frame(rr)).includes('event: change'));ok('old stream closed',(await ar.read()).done);ok('no duplicate count',hub.size()===2);
 live.delete('B');hub.heartbeat();ok('expired session event',(await frame(br)).includes('event: expired'));ok('expired stream closed',(await br.read()).done);ok('expired removed',hub.size()===1);
 ok('remaining presence updated',(await frame(rr)).includes('"onlineSessions":2'));
 hub.stop();ok('shutdown closes stream',(await rr.read()).done);ok('shutdown count zero',hub.size()===0);
 console.log(`${count}/${count} HTTP assertions passed`);
}finally{hub.stop();for(const c of clients)c.abort();server.closeAllConnections();await new Promise(r=>server.close(r));}
