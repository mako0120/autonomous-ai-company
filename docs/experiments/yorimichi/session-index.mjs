// Single-process reference indexes; not distributed coordination.
export function makeSessionIndex(){
 const expiry=new Map(),buckets=new Map(),counts={expiryProbes:0,expired:0,bucketVisits:0,candidateVisits:0,blockCleanupVisits:0};
 const key=p=>`${p.language}|${p.region}|${p.sameRegion}`;
 function touch(u,t){expiry.delete(u.key);expiry.set(u.key,t);}
 function expire(t,ttl,remove){for(const [k,seen] of expiry){counts.expiryProbes++;if(t-seen<=ttl)break;expiry.delete(k);counts.expired++;remove(k);}}
 function enqueue(u){const k=key(u.profile);let b=buckets.get(k);if(!b){const {language,region,sameRegion}=u.profile;b={profile:{language,region,sameRegion},members:new Set()};buckets.set(k,b);}b.members.add(u);u.wait=true;}
 function dequeue(u){if(!u.wait)return;const k=key(u.profile),b=buckets.get(k);if(b){b.members.delete(u);if(!b.members.size)buckets.delete(k);}u.wait=false;}
 function coarse(x,y){return (!(x.sameRegion||y.sameRegion)||(x.region!=="none"&&x.region===y.region))&&(x.language==="any"||y.language==="any"||x.language===y.language);}
 function candidates(u,compatible){const result=[];for(const b of buckets.values()){counts.bucketVisits++;if(!coarse(u.profile,b.profile))continue;for(const p of b.members){counts.candidateVisits++;if(compatible(u,p))result.push(p);}}return result.sort((a,b)=>a.seq-b.seq);}
 function blockCleanup(){counts.blockCleanupVisits++;}
 function metrics(){return {...counts,expiryEntries:expiry.size,waitingBuckets:buckets.size,waitingEntries:[...buckets.values()].reduce((n,b)=>n+b.members.size,0)};}
 return {touch,expire,enqueue,dequeue,candidates,blockCleanup,metrics};
}
export function scaleChecks(makeChat,count=100000){
 if(!Number.isSafeInteger(count)||count<2||count>100000||count%2)throw Error("even synthetic session count 2..100000");
 let t=0,seq=0;const p={mode:"personal",region:"kinki",sameRegion:true,language:"ja",interests:["music"],intent:"vent"};
 const c=makeChat({now:()=>t,id:()=>`scale-${++seq}`,choose:()=>0,limit:count});
 const rows=[],ck=(name,ok)=>rows.push({name,ok:!!ok});
 const ids=Array.from({length:count},()=>c.session(true,p).token);
 ck("admission cap",ids.every(Boolean)&&c.session(true,p).error==="CAPACITY"&&c.stats().sessions===count);
 let pairs=0,delivered=0,isolated=0;
 for(let i=0;i<count;i+=2){const a=ids[i],b=ids[i+1];const w=c.act(a,{action:"join"}),v=c.act(b,{action:"join"});if(w.state==="waiting"&&v.state==="matched"&&v.roomId===c.act(a,{action:"status"}).roomId)pairs++;const s=c.act(a,{action:"send",roomId:v.roomId,text:"synthetic "+i});const peer=c.act(b,{action:"status"});if(!s.error&&peer.messages.length===1&&peer.messages[0].text==="synthetic "+i&&!peer.messages[0].mine)delivered++;if(i+2<count&&c.act(ids[i+2],{action:"send",roomId:v.roomId,text:"foreign"}).error==="STALE_ROOM")isolated++;}
 ck("all pairs matched once",pairs===count/2&&c.stats().rooms===count/2);
 ck("one text per room received",delivered===count/2);
 ck("cross-room send denied",isolated===count/2-1);
 const before=c.metrics();ck("one expiry entry per active session",before.expiryEntries===count);
 ck("no waiting residue",before.waitingEntries===0);
 ck("one candidate per pair",before.candidateVisits===count/2);
 t=30000;for(const id of ids)c.touch(id);
 const after=c.metrics();ck("heartbeat probes only oldest valid entry",after.expiryProbes-before.expiryProbes===count);
 t=76000;const stats=c.stats(),end=c.metrics();
 ck("mass expiry removes all rooms",stats.sessions===0&&stats.rooms===0&&stats.photoEncodedBytes===0);
 ck("expiry index empty",end.expiryEntries===0&&end.waitingEntries===0&&end.expired===count);
 ck("no all-user block cleanup scan",end.blockCleanupVisits===0);
 // Separate adversarial cases: incompatible queue, expiry, blocks, clock rollback.
 t=0;const d=makeChat({now:()=>t,id:()=>`edge-${++seq}`,choose:()=>0});
 const a=d.session(true,p).token,b=d.session(true,{...p,region:"kanto"}).token;
 d.act(a,{action:"join"});d.act(b,{action:"join"});
 ck("incompatible buckets not scanned",d.metrics().candidateVisits===0&&d.metrics().waitingEntries===2);
 t=1500;d.act(b,{action:"exit"});ck("cancel removes waiting index",d.metrics().waitingEntries===1);
 d.act(b,{action:"profile",profile:p});const rid=d.act(b,{action:"join"}).roomId;
 ck("reindexed changed profile",!!rid&&d.metrics().waitingEntries===0);
 d.act(a,{action:"block",roomId:rid});t=3000;d.act(a,{action:"join"});d.act(b,{action:"join"});
 ck("mutual block preserved",d.stats().rooms===0&&d.metrics().waitingEntries===2);
 t=40000;d.touch(a);t=49000;d.stats();
 ck("expired blocked peer removed",d.stats().sessions===1&&d.metrics().blockCleanupVisits===1&&d.metrics().waitingEntries===1);
 t=1000;ck("clock rollback cannot revive expired peer",d.touch(b)===null);
 t=86000;ck("last expiry removes waiting bucket",d.stats().sessions===0&&d.metrics().waitingBuckets===0);
 return {count,pairs,delivered,isolated,metricsBeforeExpiry:after,metricsAfterExpiry:end,total:rows.length,passed:rows.filter(x=>x.ok).length,failed:rows.filter(x=>!x.ok)};
}
