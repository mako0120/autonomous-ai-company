// In-process synthetic text workload and exact client merge helper.
export function mergeHistory(cache,cachedRoom,r){
 if(!Array.isArray(r.messages))throw Error("invalid snapshot");
 if(!r.delta)return r.messages;
 if(cachedRoom!==r.roomId||!Number.isSafeInteger(r.historyFrom)||!Number.isSafeInteger(r.receiveThrough))throw Error("delta base missing");
 const joined=[...cache.filter(m=>m.kind==="text"&&m.seq>=r.historyFrom),...r.messages];
 if(joined.length>200||joined.length!==r.receiveThrough-r.historyFrom+1||joined.some((m,i)=>m.kind!=="text"||m.seq!==r.historyFrom+i))throw Error("delta gap");
 return joined;
}
export function deltaChecks(makeChat,mergeHistory){
 let t=0,n=0;const c=makeChat({now:()=>t,id:()=>`d-${++n}`,choose:()=>0,limit:100000}),p={mode:"random",region:"none",sameRegion:false,language:"ja",interests:[],intent:"any"};
 const rows=[],ck=(name,x)=>rows.push({name,ok:!!x});const a=c.session(true,p).token,b=c.session(true,p).token;c.act(a,{action:"join"});const rid=c.act(b,{action:"join"}).roomId;const act=(u,action,extra={})=>c.act(u,{action,roomId:rid,...extra});
 const v=act(a,"send",{text:"hello"});ck("legacy full",v.delta===false&&v.messages.length===1);
 const x=act(b,"status",{cursor:{roomId:rid,seq:0}});ck("first delta",x.delta&&x.messages[0].text==="hello");
 ck("wrong room fallback",!act(b,"status",{cursor:{roomId:"old",seq:1}}).delta);
 ck("future cursor fallback",!act(b,"status",{cursor:{roomId:rid,seq:999}}).delta);
 const z=act(b,"status",{cursor:{roomId:rid,seq:1}});ck("empty unchanged delta",z.delta&&z.messages.length===0&&mergeHistory(x.messages,rid,z).length===1);
 let threw=false;try{mergeHistory([],"old",z);}catch{threw=true;}ck("wrong cache refused",threw);
 ck("compact ack no history",Object.keys(act(b,"ack",{through:1,compact:true})).length===2);
 act(a,"photoConsent",{enabled:true});act(b,"photoConsent",{enabled:true});t=1000;act(a,"photoSend",{data:"/9j/AAAA"});ck("photo fallback",!act(b,"status",{cursor:{roomId:rid,seq:1}}).delta);
 act(b,"photoConsent",{enabled:false});ck("photo removed from merged cache",mergeHistory([...x.messages,{kind:"photo",id:"old"}],rid,act(b,"status",{cursor:{roomId:rid,seq:1}})).every(m=>m.kind==="text"));
 t=2000;const heavy="😀".repeat(500);act(a,"send",{text:heavy});const q=act(b,"status");act(b,"ack",{through:q.receiveThrough});t=3000;act(a,"send",{text:heavy});const q2=act(b,"status");act(b,"ack",{through:q2.receiveThrough});t=4000;act(a,"send",{text:heavy});ck("evicted cursor fallback",!act(b,"status",{cursor:{roomId:rid,seq:0}}).delta);
 return {passed:rows.filter(x=>x.ok).length,total:rows.length,failed:rows.filter(x=>!x.ok)};
}
export function enduranceChecks(makeChat,mergeHistory,rooms=1000,ticks=1080){
 if(!Number.isSafeInteger(rooms)||rooms<1||rooms>50000||!Number.isSafeInteger(ticks)||ticks<1||ticks>1080)throw Error("workload bounds");
 let t=0,n=0,checks=0,sent=0,acked=0,full=0,delta=0,bytes=0,baselineBytes=0,peak=0,completed=0;
 const c=makeChat({now:()=>t,id:()=>`end-${++n}`,choose:()=>0,limit:100000});
 const p={mode:"random",region:"none",sameRegion:false,language:"ja",interests:[],intent:"any"},txt="あ".repeat(40),pairs=[];
 const ck=(x,name)=>{checks++;if(!x)throw Error(name+" tick="+completed);};
 const utf8=s=>{let n=0;for(const ch of s){const cp=ch.codePointAt(0);n+=cp<128?1:cp<2048?2:cp<65536?3:4;}return n;};
 for(let i=0;i<rooms;i++){const a=c.session(true,p).token,b=c.session(true,p).token;c.act(a,{action:"join"});const v=c.act(b,{action:"join"});ck(v.state==="matched","match");pairs.push({rid:v.roomId,a:{id:a,cache:[],seq:0},b:{id:b,cache:[],seq:0}});}
 function step(pair,u,action){
  const r=c.act(u.id,{action,roomId:pair.rid,cursor:{roomId:pair.rid,seq:u.seq},...(action==="send"?{text:txt}:{})});
  ck(!r.error,"operation "+action+" "+r.error);const cache=mergeHistory(u.cache,pair.rid,r);
  ck(cache.length<=21&&cache.every((m,i)=>m.text===txt&&(i===0||m.seq===cache[i-1].seq+1)),"history ordered");
  if(r.delta)delta++;else full++;
  // Measure JSON bytes on one representative room for every tick, then scale its trace.
  if(pair===pairs[0]){bytes+=utf8(JSON.stringify(r));baselineBytes+=utf8(JSON.stringify({...r,delta:false,historyFrom:null,messages:cache}));}
  u.cache=cache;u.seq=r.receiveThrough;
  const q=c.act(u.id,{action:"ack",roomId:pair.rid,through:u.seq,compact:true});
  ck(q.roomId===pair.rid&&q.ackThrough===u.seq&&!q.error,"compact ack");acked++;
  if(pair===pairs[0]){bytes+=utf8(JSON.stringify(q));baselineBytes+=utf8(JSON.stringify({...r,delta:false,historyFrom:null,messages:cache}));}
  if(action==="send")sent++;
 }
 for(let j=1;j<=ticks;j++){t=j*10000;for(const x of pairs){step(x,x.a,"send");step(x,x.b,"send");step(x,x.a,"status");ck(x.a.seq===2*j&&x.b.seq===2*j,"both received both sends");}const s=c.stats();ck(s.sessions===rooms*2&&s.rooms===rooms&&s.textAccountedBytes<=s.textBudgetBytes,"stable count and budget");peak=Math.max(peak,s.textAccountedBytes);completed++;}
 const live=c.stats();for(const x of pairs){c.act(x.a.id,{action:"exit",roomId:x.rid});ck(c.act(x.b.id,{action:"status"}).messages.length===0,"exit cleared");}
 ck(c.stats().textEntries===0&&c.stats().textAccountedBytes===0,"all history reclaimed");
 return {rooms,ticks,completed,virtualSeconds:t/1000,sent,acked,checks,full,delta,peak,live,representativeResponseBytes:bytes,representativeLegacyResponseBytes:baselineBytes,reductionPct:100*(1-bytes/baselineBytes)};
}
