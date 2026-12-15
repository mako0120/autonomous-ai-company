// YORIMICHI loopback experiment. No AI, external dependency or external network.
import {createServer} from "node:http";
import {randomUUID,randomInt} from "node:crypto";
import {readFileSync} from "node:fs";
import {mediaPolicy,mediaChecks} from "./media.mjs";
import {sharePolicy,shareChecks} from "./share.mjs";
import {createPush} from "./push.mjs";
import {makeSessionIndex,scaleChecks} from "./session-index.mjs";
import {capacityConfig,capacityChecks} from "./capacity-config.mjs";
import {demoChecks} from "./demo-checks.mjs";
import {mixedChecks,staleExitCheck} from "./mixed-checks.mjs";
import {memoryChecks} from "./memory-checks.mjs";
import {deliveryChecks} from "./delivery-checks.mjs";
import {enduranceChecks,deltaChecks,mergeHistory} from "./endurance-checks.mjs";
function makeChat({now:readClock=()=>Date.now(),id,choose=n=>Math.floor(Math.random()*n),limit=50,onChange=()=>{}}){
 let last=-Infinity,seq=0;const now=()=>last=Math.max(last,readClock());
 const users=new Map(),rooms=new Map(),index=makeSessionIndex(),media=mediaPolicy({sessionLimit:limit}),sharing=sharePolicy({now,id});
 const regions=["none","hokkaido","tohoku","kanto","chubu","kinki","chugoku","shikoku","kyushu","overseas"],tags=["food","travel","music","games","movies","study","work","sports","daily"],intents=["any","casual","hobby","study","listen","vent"];
 const names=["そら","つき","こもれび","みず","はな","ことり"];
 const ttl=45000;
 function parse(p){
  if(!p||typeof p!=="object"||Array.isArray(p)||Object.keys(p).some(k=>!["mode","region","sameRegion","language","interests","intent"].includes(k)))return null;
  const {mode,region,sameRegion,language,interests,intent}=p;
  if(!["random","personal"].includes(mode)||!regions.includes(region)||typeof sameRegion!=="boolean"||(sameRegion&&region==="none")||!["ja","en","any"].includes(language)||!Array.isArray(interests)||interests.length>5||new Set(interests).size!==interests.length||interests.some(x=>!tags.includes(x))||!intents.includes(intent))return null;
  return {mode,region,sameRegion,language,interests:[...interests],intent};
 }
 function compatible(a,b){const x=a.profile,y=b.profile;return a!==b&&!a.blocked.has(b.key)&&!b.blocked.has(a.key)&&(!(x.sameRegion||y.sameRegion)||(x.region!=="none"&&x.region===y.region))&&(x.language==="any"||y.language==="any"||x.language===y.language);}
 function rank(a,b){const x=a.profile,y=b.profile;return x.interests.filter(t=>y.interests.includes(t)).length*3+(x.region!=="none"&&x.region===y.region?2:0)+(x.intent!=="any"&&x.intent===y.intent?4:0);}
 function finish(u){if(!u.room){index.dequeue(u);return;}const room=rooms.get(u.room);if(room){for(const key of room.members){const p=users.get(key);if(p){p.room=null;p.wait=false;}}media.close(room);rooms.delete(room.id);onChange(room.members);}u.room=null;u.wait=false;}
 function sweep(){index.expire(now(),ttl,k=>{const u=users.get(k);if(!u)return;finish(u);users.delete(k);for(const peer of u.blocked){index.blockCleanup();users.get(peer)?.blocked.delete(k);}u.blocked.clear();});}
 function session(adult,profile){sweep();if(adult!==true)return {error:"AGE_REQUIRED"};const p=parse(profile);if(!p)return {error:"INVALID_PROFILE"};if(users.size>=limit)return {error:"CAPACITY"};const token=id();if(users.has(token))throw Error("token collision");const u={key:token,seq:seq++,alias:names[choose(names.length)],profile:p,room:null,wait:false,blocked:new Set(),lastMessage:-Infinity,lastJoin:-Infinity};users.set(token,u);index.touch(u,now());return {token};}
 function auth(token){sweep();const u=users.get(token);if(u)index.touch(u,now());return u;}
 function view(u,cursor){const room=rooms.get(u.room),p=room?users.get(room.members.find(k=>k!==u.key)):null;return {state:room?"matched":u.wait?"waiting":"idle",roomId:room?.id??null,alias:u.alias,peerAlias:p?.alias??null,commonInterests:p?u.profile.interests.filter(t=>p.profile.interests.includes(t)):[],...media.snapshot(room,u.key,cursor),receiveThrough:media.offer(room,u.key),historyTrimmed:room?.historyTrimmed??false,onlineSessions:users.size,...sharing.view(room,u.key),...media.metadata(room,u.key)};}
 function join(u){if(u.room||u.wait)return view(u);if(now()-u.lastJoin<1500)return {error:"SLOW_DOWN"};u.lastJoin=now();let candidates=index.candidates(u,compatible);if(!candidates.length){index.enqueue(u);return view(u);}if(u.profile.mode==="personal"){let best=-Infinity,top=[];for(const p of candidates){const score=rank(u,p);if(score>best){best=score;top=[p];}else if(score===best)top.push(p);}candidates=top;}const p=candidates[choose(candidates.length)],rid=id();if(rooms.has(rid))throw Error("room collision");rooms.set(rid,{id:rid,members:[u.key,p.key],messages:[],started:now()});for(const x of [u,p]){index.dequeue(x);x.room=rid;}return view(u);}
 function actRaw(token,body){const u=auth(token);if(!u)return {error:"UNAUTHENTICATED"};if(!body||typeof body!=="object"||Array.isArray(body))return {error:"INVALID"};if(body.action==="status")return view(u,body.cursor);if(body.action==="exit"){if(Object.hasOwn(body,"roomId")&&body.roomId!==u.room){if(!u.room&&!u.wait)return view(u);return {error:"STALE_ROOM"};}finish(u);return view(u);}if(body.action==="profile"){if(u.room||u.wait)return {error:"ACTIVE"};const p=parse(body.profile);if(!p)return {error:"INVALID_PROFILE"};u.profile=p;return view(u);}if(body.action==="join")return join(u);const room=rooms.get(u.room);if(!room||body.roomId!==room.id)return {error:"STALE_ROOM"};
 if(body.action==="ack"){const error=media.acknowledge(room,u.key,body.through);return error?{error}:body.compact===true?{roomId:room.id,ackThrough:body.through}:view(u);}
 if(body.action==="shareOpt"){const error=sharing.opt(room,u.key,body.enabled);return error?{error}:view(u);}
 if(body.action==="sharePropose"){const error=sharing.propose(room,u.key,body.scope);return error?{error}:view(u);}
 if(body.action==="shareCancel"){const error=sharing.cancel(room,u.key,body.shareId);return error?{error}:view(u);}
 if(body.action==="shareExport"){const shareText=sharing.exportText(room,u.key,body.shareId);return shareText?{shareText,roomId:room.id}:{error:"SHARE_NOT_READY"};}
 if(body.action==="photoConsent"){if(!media.allow(room,u.key,body.enabled))return {error:"INVALID"};return view(u);}
 if(body.action==="photoGet"){const data=media.get(room,u.key,body.photoId);return data?{photo:data,roomId:room.id}:{error:"PHOTO_UNAVAILABLE"};}
 if(body.action==="photoSend"){if(now()-u.lastMessage<800)return {error:"SLOW_DOWN"};const error=media.send(room,u.key,body.data,id());if(error)return {error};u.lastMessage=now();return view(u);}
 if(body.action==="send"){if(typeof body.text!=="string"||!body.text.trim()||[...body.text].length>500)return {error:"INVALID_TEXT"};if(now()-u.lastMessage<800)return {error:"SLOW_DOWN"};const error=media.appendText(room,{by:u.key,text:body.text.trim()});if(error)return {error};u.lastMessage=now();return view(u,body.cursor);}
 if(body.action==="block"){const peer=room.members.find(k=>k!==u.key);u.blocked.add(peer);users.get(peer)?.blocked.add(u.key);finish(u);return view(u);}
 return {error:"INVALID"};}
 function act(token,body){const result=actRaw(token,body);if(!result.error&&body&&!["status","ack","photoGet","shareExport","sharePropose","shareCancel","exit"].includes(body.action)){const room=rooms.get(users.get(token)?.room);if(room)onChange(room.members.filter(k=>k!==token));}return result;}
 function touch(token){const u=auth(token);return u?{onlineSessions:users.size}:null;}
 return {session,act,touch,metrics:index.metrics,stats:()=>{sweep();return {sessions:users.size,rooms:rooms.size,photoEncodedBytes:media.bytes(),...media.historyStats()};}};
}
function runChecks(){
 let t=0,n=0;const mk=(limit=50,choose=()=>0)=>makeChat({now:()=>t,id:()=>`synthetic-${++n}`,choose,limit});
 const p=(o={})=>({mode:"random",region:"none",sameRegion:false,language:"ja",interests:[],intent:"any",...o});
 const rows=[];const check=(name,ok)=>rows.push({name,ok:!!ok});
 const a=mk(3);check("age gate",a.session(false,p()).error==="AGE_REQUIRED");check("precise location rejected",a.session(true,p({region:"Osaka city"})).error==="INVALID_PROFILE");check("unknown property rejected",a.session(true,p({address:"x"})).error==="INVALID_PROFILE");check("strict region requires declared region",a.session(true,p({sameRegion:true})).error==="INVALID_PROFILE");check("too many interests",a.session(true,p({interests:["food","travel","music","games","movies","work"]})).error==="INVALID_PROFILE");
 const x=a.session(true,p()).token,y=a.session(true,p()).token,z=a.session(true,p()).token;
 check("capacity",a.session(true,p()).error==="CAPACITY");check("no fake partner",a.act(x,{action:"join"}).state==="waiting");check("profile immutable while waiting",a.act(x,{action:"profile",profile:p()}).error==="ACTIVE");const m=a.act(y,{action:"join"});check("two sessions match",m.state==="matched"&&a.act(x,{action:"status"}).roomId===m.roomId);
 check("third cannot send",a.act(z,{action:"send",roomId:m.roomId,text:"x"}).error==="STALE_ROOM");check("unknown token",a.act("bad",{action:"status"}).error==="UNAUTHENTICATED");
 check("message delivered",a.act(x,{action:"send",roomId:m.roomId,text:"こんにちは"}).messages[0].mine&&a.act(y,{action:"status"}).messages[0].text==="こんにちは"&&!a.act(y,{action:"status"}).messages[0].mine);
 check("rate limit",a.act(x,{action:"send",roomId:m.roomId,text:"spam"}).error==="SLOW_DOWN");check("too long",a.act(x,{action:"send",roomId:m.roomId,text:"a".repeat(501)}).error==="INVALID_TEXT");
 check("no peer private profile",!Object.keys(m).some(k=>["region","language","profile","token","peerToken"].includes(k)));
 check("immediate exit both",a.act(y,{action:"exit"}).state==="idle"&&a.act(x,{action:"status"}).state==="idle"&&a.stats().rooms===0);check("old messages removed",a.act(x,{action:"status"}).messages.length===0);
 check("stale send",a.act(x,{action:"send",roomId:m.roomId,text:"old"}).error==="STALE_ROOM");check("join cooldown",a.act(x,{action:"join"}).error==="SLOW_DOWN");
 t+=1500;check("profile change idle",a.act(x,{action:"profile",profile:p({region:"kinki",sameRegion:true})}).state==="idle");check("mutual strict region",a.act(x,{action:"join"}).state==="waiting"&&a.act(y,{action:"join"}).state==="waiting");a.act(z,{action:"profile",profile:p({region:"kinki"})});const m2=a.act(z,{action:"join"});check("same region match",m2.state==="matched"&&a.act(x,{action:"status"}).roomId===m2.roomId);
 check("report disabled",a.act(z,{action:"report",roomId:m2.roomId,reason:"fake"}).error==="INVALID");check("block ends",a.act(z,{action:"block",roomId:m2.roomId}).state==="idle"&&a.stats().rooms===0);
 t+=1500;check("block persists within session",a.act(x,{action:"join"}).state==="waiting"&&a.act(z,{action:"join"}).state==="matched"&&a.act(x,{action:"status"}).state==="waiting");
 const b=mk();const q=b.session(true,p({region:"kinki",interests:["music"],intent:"casual"})).token;const s=b.session(true,p({region:"kanto",interests:["food"],intent:"hobby",language:"en"})).token;const v=b.session(true,p({region:"kinki",interests:["music","food"],intent:"hobby",language:"en"})).token;
 b.act(q,{action:"join"});b.act(s,{action:"join"}); // Japanese and English remain waiting.
 // To build two simultaneous eligible waiting sessions without matching each other, use incompatible language.
 const w=b.session(true,p({mode:"personal",region:"kinki",interests:["music"],intent:"casual",language:"any"})).token;
 const best=b.act(w,{action:"join"});check("personal scoring picks compatible highest",best.state==="matched"&&b.act(q,{action:"status"}).roomId===best.roomId&&b.act(s,{action:"status"}).state==="waiting");check("common interests only",best.commonInterests.join(",")==="music");
 const c=mk(50,n=>n-1);const c1=c.session(true,p({language:"ja"})).token,c2=c.session(true,p({language:"en"})).token,c3=c.session(true,p({language:"any"})).token;c.act(c1,{action:"join"});c.act(c2,{action:"join"});const rnd=c.act(c3,{action:"join"});check("random selection uses eligible candidates",rnd.state==="matched"&&c.act(c2,{action:"status"}).roomId===rnd.roomId);
 const d=mk();const d1=d.session(true,p()).token;d.act(d1,{action:"join"});check("cancel waiting",d.act(d1,{action:"exit"}).state==="idle");check("idempotent exit",d.act(d1,{action:"exit"}).state==="idle");
 t+=46000;check("expired sessions removed",a.stats().sessions===0&&a.act(x,{action:"status"}).error==="UNAUTHENTICATED");check("no report store",!Object.hasOwn(a.stats(),"reports"));
 return {total:rows.length,passed:rows.filter(x=>x.ok).length,failed:rows.filter(x=>!x.ok)};
}
function newChecks(makeChat){
 let t=0,n=0;const c=makeChat({now:()=>t,id:()=>`test-${++n}`,choose:()=>0});
 const p={mode:"random",region:"none",sameRegion:false,language:"ja",interests:[],intent:"any"};
 const rows=[];const ck=(name,ok)=>rows.push({name,ok:!!ok});
 ck("empty count",c.stats().sessions===0);
 const a=c.session(true,p).token,b=c.session(true,p).token;
 ck("two active sessions",c.stats().sessions===2);
 c.act(a,{action:"join"});const rid=c.act(b,{action:"join"}).roomId;
 ck("count in room view",c.act(a,{action:"status"}).onlineSessions===2);
 c.act(a,{action:"photoConsent",roomId:rid,enabled:true});c.act(b,{action:"photoConsent",roomId:rid,enabled:true});
 ck("photo before long chat",!c.act(a,{action:"photoSend",roomId:rid,data:"/9j/AAAA"}).error);
 let accepted=0;
 for(let i=0;i<1200;i++){t+=1000;const v=c.act(b,{action:"status"});c.act(b,{action:"ack",roomId:rid,through:v.receiveThrough});const x=c.act(a,{action:"send",roomId:rid,text:"message "+i});if(!x.error)accepted++;}
 ck("1200 messages accepted",accepted===1200);
 const v=c.act(b,{action:"status"});ck("over 15 minutes still matched",v.state==="matched"&&v.roomId===rid);
 ck("bounded history",v.messages.length===200&&v.historyTrimmed===true&&v.messages[0].text==="message 1000"&&v.messages[199].text==="message 1199");
 ck("evicted photo bytes released",c.stats().photoEncodedBytes===0);
 ck("send throttle retained",c.act(a,{action:"send",roomId:rid,text:"fast"}).error==="SLOW_DOWN");
 ck("exit keeps active session",c.act(a,{action:"exit"}).onlineSessions===2&&c.stats().rooms===0);
 ck("exit clears history",c.act(b,{action:"status"}).messages.length===0);
 t+=46000;ck("expired sessions removed",c.stats().sessions===0);
 return {total:rows.length,passed:rows.filter(x=>x.ok).length,failed:rows.filter(x=>!x.ok)};
}
function notificationChecks(makeChat){let t=0,n=0,notifications=[];const chat=makeChat({now:()=>t,id:()=>`synthetic-${++n}`,choose:()=>0,onChange:ids=>notifications.push([...ids])});const p={mode:"random",region:"none",sameRegion:false,language:"ja",interests:[],intent:"any"};const a=chat.session(true,p).token,b=chat.session(true,p).token,c=chat.session(true,p).token;const rows=[],ck=(name,ok)=>rows.push({name,ok:!!ok});chat.act(a,{action:"join"});ck("waiting no notice",notifications.length===0);const rid=chat.act(b,{action:"join"}).roomId;ck("join notifies waiting peer",JSON.stringify(notifications.pop())===JSON.stringify([a]));chat.act(a,{action:"send",roomId:rid,text:"test"});ck("send only peer",JSON.stringify(notifications.pop())===JSON.stringify([b]));chat.act(a,{action:"status"});chat.touch(a);ck("reads no notification",notifications.length===0);chat.act(c,{action:"send",roomId:rid,text:"fake"});ck("invalid no notification",notifications.length===0);chat.act(a,{action:"shareOpt",roomId:rid,enabled:true});ck("consent notifies peer",JSON.stringify(notifications.pop())===JSON.stringify([b]));chat.act(a,{action:"exit"});ck("exit notifies both",notifications.pop().sort().join() === [a,b].sort().join());ck("history gone",chat.act(b,{action:"status"}).messages.length===0);t+=46000;ck("expired touch",chat.touch(a)===null);return {total:rows.length,passed:rows.filter(v=>v.ok).length,failed:rows.filter(v=>!v.ok)};}
if(process.argv.includes("--endurance-test")){const d=deltaChecks(makeChat,mergeHistory);if(d.failed.length)throw Error(JSON.stringify(d));const pos=process.argv.indexOf("--endurance-test");console.log(JSON.stringify(enduranceChecks(makeChat,mergeHistory,Number(process.argv[pos+1]??1000),Number(process.argv[pos+2]??1080)),null,2));}
else if(process.argv.includes("--delivery-test")){const result=deliveryChecks(makeChat);console.log(JSON.stringify(result,null,2));if(result.failed)process.exitCode=1;}
else if(process.argv.includes("--memory-test")){console.log(JSON.stringify(memoryChecks(makeChat),null,2));}
else if(process.argv.includes("--mixed-test")){const race=staleExitCheck(makeChat);if(!race.newRoomSurvives||race.lateError!=="STALE_ROOM")throw Error("stale exit regression");const result=mixedChecks(makeChat);console.log(JSON.stringify({race,result},null,2));}
else if(process.argv.includes("--demo-test")){const result=demoChecks(makeChat,Number(process.argv[process.argv.indexOf("--demo-test")+1]??1000));console.log(JSON.stringify(result,null,2));if(result.failed)process.exitCode=1;}
else if(process.argv.includes("--capacity-test")){const r=capacityChecks(makeChat);console.log(JSON.stringify(r,null,2));if(r.failed.length)process.exitCode=1;}
else if(process.argv.includes("--scale-test")){const result=scaleChecks(makeChat,Number(process.argv[process.argv.indexOf("--scale-test")+1]??100000));console.log(JSON.stringify(result,null,2));if(result.failed.length)process.exitCode=1;}
else if(process.argv.includes("--test")){
 const r=runChecks(),m=mediaChecks(),n=newChecks(makeChat),s=shareChecks(makeChat),p=notificationChecks(makeChat);console.log(JSON.stringify({engine:r,media:m,unlimitedPresence:n,sharing:s,notifications:p},null,2));if(r.failed.length||m.failed.length||n.failed.length||s.failed.length||p.failed.length)process.exitCode=1;
}else{
 const config=capacityConfig(process.env.YORIMICHI_MAX_SESSIONS);
 let push;
 const chat=makeChat({id:randomUUID,choose:randomInt,limit:config.sessions,onChange:tokens=>push?.notify(tokens)});
 push=createPush({status:token=>chat.touch(token),maxStreams:config.streams});
 const html=readFileSync(new URL("./index.html",import.meta.url));
 const portText=process.env.YORIMICHI_PORT??"8794";
 if(!/^[1-9][0-9]{3,4}$/.test(portText)||Number(portText)<1024||Number(portText)>65535)throw Error("Invalid local port");
 const port=Number(portText),origin="http://127.0.0.1:"+port;
 const supervised=process.env.YORIMICHI_SUPERVISED==="1";
 if(supervised){if(typeof process.send!=="function")throw Error("Missing supervisor IPC");process.on("disconnect",()=>process.exit(0));}
 const server=createServer(async(req,res)=>{
  const send=(status,body,type="application/json")=>{const data=type==="application/json"?JSON.stringify(body):body;res.writeHead(status,{"Content-Type":type+"; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","Content-Security-Policy":"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src data:; frame-ancestors 'none'; form-action 'none'; base-uri 'none'"});res.end(data);};
  if(req.headers.host!=="127.0.0.1:"+port)return send(403,{error:"HOST"});
  if(req.method==="GET"&&req.url==="/")return send(200,html,"text/html");
  if(req.method==="GET"&&req.url==="/presence")return send(200,{onlineSessions:chat.stats().sessions});
  if(req.method==="GET"&&req.url==="/events"){if(req.headers.origin&&req.headers.origin!==origin)return send(403,{error:"ORIGIN"});const auth=/^Bearer ([0-9a-f-]{36})$/.exec(req.headers.authorization??"");if(!push.attach(auth?.[1],res))return send(403,{error:"STREAM_UNAVAILABLE"});return;}
  if(req.method!=="POST"||!["/session","/action"].includes(req.url))return send(404,{error:"NOT_FOUND"});
  if(req.headers.origin!==origin||req.headers["content-type"]!=="application/json")return send(403,{error:"ORIGIN"});
  try{
   const chunks=[];let bytes=0;
   for await(const chunk of req){bytes+=chunk.length;if(bytes>140000)return send(413,{error:"TOO_LARGE"});chunks.push(chunk);}
   const body=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks)));
   if(!body||typeof body!=="object"||Array.isArray(body))return send(400,{error:"INVALID"});
   if(bytes>4096&&!(req.url==="/action"&&body.action==="photoSend"))return send(413,{error:"TOO_LARGE"});
   const auth=/^Bearer ([0-9a-f-]{36})$/.exec(req.headers.authorization??"");
   const out=req.url==="/session"?chat.session(body.adult,body.profile):chat.act(auth?.[1],body);
   send(out.error?(out.error==="UNAUTHENTICATED"?401:out.error==="CAPACITY"||out.error==="SLOW_DOWN"||out.error==="TEXT_CAPACITY"||out.error==="RECEIVER_BUSY"?429:400):200,out);
  }catch{if(!res.headersSent)send(400,{error:"INVALID"});else res.end();}
 });
 server.requestTimeout=5000;server.headersTimeout=5000;server.maxConnections=config.sockets;
 const cleanup=setInterval(()=>chat.stats(),5000);cleanup.unref();
 server.on("close",()=>push.stop());
 server.listen(port,config.bind,()=>{console.log("Local experiment: "+origin+" | sessions="+config.sessions+" streams="+config.streams+" sockets="+config.sockets);if(supervised)process.send({type:"ready",port,sessions:config.sessions});});
}
