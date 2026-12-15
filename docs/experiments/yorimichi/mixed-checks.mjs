// In-process synthetic mixed workload.
export function staleExitCheck(makeChat){
 let t=0,n=0;const c=makeChat({now:()=>t,id:()=>`race-${++n}`,choose:()=>0});
 const p={mode:"random",region:"none",sameRegion:false,language:"ja",interests:[],intent:"any"};
 const [a,b,d]=Array.from({length:3},()=>c.session(true,p).token);
 c.act(a,{action:"join"});const old=c.act(b,{action:"join"}).roomId;
 c.act(a,{action:"exit",roomId:old});t+=1500;c.act(a,{action:"join"});const next=c.act(d,{action:"join"}).roomId;
 c.act(a,{action:"send",roomId:next,text:"new"});
 const late=c.act(a,{action:"exit",roomId:old});
 return {old,next,lateError:late.error??null,newRoomSurvives:c.act(d,{action:"status"}).roomId===next};
}
export function mixedChecks(makeChat,rounds=1000){
 if(rounds!==1000)throw Error("fixed workload: 1000 rounds");
 let t=0,n=0,checks=0,completed=0,heartbeats=0,sent=0,roomsCreated=0,roomsClosed=0,staleExitDenied=0,staleSendDenied=0,photoCycles=0,peakRooms=0,peakSessions=0;
 const c=makeChat({now:()=>t,id:()=>`mixed-${++n}`,choose:()=>0,limit:50000}),p={mode:"random",region:"none",sameRegion:false,language:"ja",interests:[],intent:"any"};
 const ck=(name,v)=>{checks++;if(!v)throw Error(name+" round="+completed);};
 const ids=Array.from({length:50000},()=>c.session(true,p).token);
 ck("50k active unique",new Set(ids).size===50000&&ids.every(Boolean));
 const longs=[],groups=[];
 function create(a,b){const wa=c.act(a,{action:"join"}),m=c.act(b,{action:"join"});ck("waiting then matched",wa.state==="waiting"&&m.state==="matched");const rid=m.roomId;ck("fresh room",m.messages.length===0&&!m.photoReady&&!m.shareEnabled&&m.share===null);ck("reciprocal",c.act(a,{action:"status"}).roomId===rid);roomsCreated++;return {a,b,rid};}
 function say(pair,text="こんにちは"){const {a,b,rid}=pair;const x=c.act(a,{action:"send",roomId:rid,text}),y=c.act(b,{action:"send",roomId:rid,text:"こんばんは"});ck("both send",!x.error&&!y.error);ck("recipient text",y.messages.at(-2)?.text===text&&!y.messages.at(-2)?.mine);sent+=2;const av=c.act(a,{action:"status"});c.act(a,{action:"ack",roomId:rid,through:av.receiveThrough});c.act(b,{action:"ack",roomId:rid,through:y.receiveThrough});}
 for(let i=0;i<20000;i+=2){const pair=create(ids[i],ids[i+1]);say(pair);longs.push(pair);}
 for(let i=20000;i<50000;i+=4){const members=ids.slice(i,i+4),pairs=[create(members[0],members[1]),create(members[2],members[3])];for(const x of pairs)say(x);groups.push({members,pairs,phase:0});}
 ck("all initially conversed",sent===50000&&c.stats().rooms===25000);
 function close(pair){const {a,b,rid}=pair;const v=c.act(a,{action:"exit",roomId:rid}),w=c.act(b,{action:"status"});ck("exit clears both",v.state==="idle"&&w.state==="idle"&&!v.messages.length&&!w.messages.length&&!w.share&& !w.photoReady);roomsClosed++;}
 function churn(g,withPhoto){
  const old=g.pairs.slice();
  if(withPhoto){const {a,b,rid}=old[0];c.act(a,{action:"photoConsent",roomId:rid,enabled:true});c.act(b,{action:"photoConsent",roomId:rid,enabled:true});
   const x=c.act(a,{action:"photoSend",roomId:rid,data:"/9j/AAAA"});ck("photo admitted",!x.error);const pid=x.messages.find(v=>v.kind==="photo").id;ck("photo retrieved",c.act(b,{action:"photoGet",roomId:rid,photoId:pid}).photo==="/9j/AAAA");photoCycles++;
  }
  old.forEach(close);
  const [a,b,d,e]=g.members;
  g.phase=(g.phase+1)%3;
  const layout=g.phase===0?[[a,b],[d,e]]:g.phase===1?[[a,d],[b,e]]:[[a,e],[b,d]];
  g.pairs=layout.map(([u,v])=>create(u,v));
  // If a photo was sent by the first actor during this tick, do not violate 800ms pacing.
  for(const x of g.pairs){const v=c.act(x.b,{action:"send",roomId:x.rid,text:"新しい会話"});ck("fresh recipient sends",!v.error);sent++;}
  for(const pair of old){const late=c.act(pair.a,{action:"exit",roomId:pair.rid});ck("old exit denied",late.error==="STALE_ROOM");staleExitDenied++;const out=c.act(pair.b,{action:"send",roomId:pair.rid,text:"stale"});ck("old send denied",out.error==="STALE_ROOM");staleSendDenied++;}
  for(const x of g.pairs){const v=c.act(x.a,{action:"status"});ck("new room survives",v.roomId===x.rid&&v.messages.length===1&&v.messages[0].text==="新しい会話");}
 }
 for(let step=1;step<=rounds;step++){
  t=step*3600;
  // Each active participant refreshes every 36s, below the 45s lease.
  const offset=((step-1)%10)*5000;
  for(let j=offset;j<offset+5000;j++){if(!c.touch(ids[j]))throw Error("unexpected lease expiry");heartbeats++;}
  // 20,000 people keep the original partners throughout the hour.
  for(let j=0;j<250;j++){const x=longs[((step-1)*250+j)%longs.length];say(x);}
  // 40 hot users leave and rematch every 3.6 virtual seconds.
  for(let j=0;j<10;j++)churn(groups[j],j===0);
  // 160 additional users cycle through the rest of the short-chat pool.
  const touched=new Set();
  for(let j=0;j<40;j++){const k=10+(((step-1)*40+j)%(groups.length-10));touched.add(k);churn(groups[k],false);}
  // Messages in other short rooms, excluding freshly re-matched rooms.
  for(let j=0;j<125;j++){const k=10+(((step-1)*125+j)%(groups.length-10));if(!touched.has(k))for(const x of groups[k].pairs)say(x);}
  const stats=c.stats();peakRooms=Math.max(peakRooms,stats.rooms);peakSessions=Math.max(peakSessions,stats.sessions);
  ck("stable population and room count",stats.sessions===50000&&stats.rooms===25000&&stats.photoEncodedBytes===0);
  ck("no queue residue",c.metrics().waitingEntries===0);
  completed++;
 }
 const seen=new Set();
 for(const x of [...longs,...groups.flatMap(g=>g.pairs)]){const a=c.act(x.a,{action:"status"}),b=c.act(x.b,{action:"status"});ck("final reciprocal and exclusive",a.roomId===x.rid&&b.roomId===x.rid&&!seen.has(x.rid)&&a.messages.length===b.messages.length&&a.messages.length<=200);seen.add(x.rid);}
 ck("all 25k rooms still unique",seen.size===25000);
 const liveAtHour=c.stats(),indexAtHour=c.metrics();
 t+=46000;const final=c.stats();ck("mass expiry cleanup",final.sessions===0&&final.rooms===0&&final.photoEncodedBytes===0&&c.metrics().waitingEntries===0&&c.metrics().expiryEntries===0);
 return {rounds,completed,virtualSeconds:3600,checks,peakSessions,peakRooms,longSessionUsers:20000,fastUsers:40,heartbeats,sent,roomsCreated,roomsClosed,staleExitDenied,staleSendDenied,photoCycles,liveAtHour,indexAtHour,final};
}
