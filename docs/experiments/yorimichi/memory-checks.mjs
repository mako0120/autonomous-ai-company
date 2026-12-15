// Logical budget stress test, no network.
export function memoryChecks(makeChat){
 let t=0,n=0,checks=0,sent=0,completed=0;
 const count=100000,c=makeChat({now:()=>t,id:()=>`mem-${++n}`,choose:()=>0,limit:count}),p={mode:"random",region:"none",sameRegion:false,language:"ja",interests:[],intent:"any"};
 const heavy="😀".repeat(500),medium="x".repeat(480),wHeavy=2128,wMedium=1088;
 const roomWeight=2*wHeavy+wMedium,all=[];
 const ck=(name,v)=>{checks++;if(!v)throw Error(name+" cycle="+completed);};
 const ids=Array.from({length:count},()=>c.session(true,p).token);
 ck("admission 100k",ids.every(Boolean)&&new Set(ids).size===count&&c.session(true,p).error==="CAPACITY");
 function match(a,b){const x=c.act(a,{action:"join"}),y=c.act(b,{action:"join"});ck("match",x.state==="waiting"&&y.state==="matched"&&y.messages.length===0);return {a,b,rid:y.roomId};}
 function send(pair,who,text){const v=c.act(pair[who],{action:"send",roomId:pair.rid,text});ck("message accepted",!v.error&&v.messages.at(-1)?.text===text);sent++;const peer=who==="a"?pair.b:pair.a;const received=c.act(peer,{action:"status"});c.act(peer,{action:"ack",roomId:pair.rid,through:received.receiveThrough});return v;}
 for(let i=0;i<count;i+=2){const pair=match(ids[i],ids[i+1]);send(pair,"a",heavy);send(pair,"b",heavy);all.push(pair);}
 t=1000;
 for(const pair of all)send(pair,"a",medium);
 const saturated=c.stats();
 ck("50k rooms at near-budget occupancy",saturated.sessions===100000&&saturated.rooms===50000&&saturated.textEntries===150000&&saturated.textAccountedBytes===50000*roomWeight&&saturated.textAccountedBytes<=saturated.textBudgetBytes);
 ck("per room budget safe for maximal text",saturated.roomTextBudgetBytes>=roomWeight&&saturated.roomTextBudgetBytes<roomWeight+wHeavy);
 t=2000;
 for(const pair of all){const v=send(pair,"b",heavy);ck("oldest evicted within room",v.historyTrimmed&&v.messages.length===3&&v.messages[0].text===heavy&&v.messages[0].mine&&v.messages[1].text===medium);}
 ck("all continued sending at near cap",c.stats().textAccountedBytes===saturated.textAccountedBytes&&c.stats().textEntries===150000);
 // 1000 distinct four-person groups; two rooms leave and switch partners each round.
 let expected=saturated.textAccountedBytes,entries=150000;
 for(let i=0;i<1000;i++){
  t=3000+i;
  const x=all[i*2],y=all[i*2+1];
  const target=all[49999],targetBefore=c.act(target.a,{action:"status"}).messages;
  for(const old of [x,y]){const v=c.act(old.a,{action:"exit",roomId:old.rid});ck("exit frees history",v.state==="idle"&&v.messages.length===0&&c.act(old.b,{action:"status"}).messages.length===0);}
  expected-=2*roomWeight;entries-=6;
  const freed=c.stats();ck("exact immediate reclaim",freed.textAccountedBytes===expected&&freed.textEntries===entries&&freed.rooms===49998);
  const one=match(x.a,y.a),two=match(x.b,y.b);
  for(const pair of [one,two]){send(pair,"a",heavy);send(pair,"b",heavy);}
  expected+=4*wHeavy;entries+=4;
  const s=c.stats();ck("budget after rematch",s.textAccountedBytes===expected&&s.textEntries===entries&&s.rooms===50000&&s.sessions===100000&&s.textAccountedBytes<=s.textBudgetBytes);
  ck("stale exit rejected",c.act(x.a,{action:"exit",roomId:x.rid}).error==="STALE_ROOM");
  ck("stale send rejected",c.act(y.b,{action:"send",roomId:y.rid,text:"old"}).error==="STALE_ROOM");
  ck("unrelated room unaffected",JSON.stringify(c.act(target.a,{action:"status"}).messages)===JSON.stringify(targetBefore));
  ck("fresh rooms survive",c.act(one.a,{action:"status"}).roomId===one.rid&&c.act(two.a,{action:"status"}).roomId===two.rid);
  all[i*2]=one;all[i*2+1]=two;completed++;
 }
 const finalLive=c.stats();
 t+=46000;const expired=c.stats();
 ck("mass expiry zero accounting",expired.sessions===0&&expired.rooms===0&&expired.textAccountedBytes===0&&expired.textEntries===0&&expired.photoEncodedBytes===0);
 // Direct budget edge: photo revocation does not release text; repeated close safe.
 const m=mediaPolicy({sessionLimit:100000}),room={members:["a","b"],messages:[]};
 m.allow(room,"a",true);m.allow(room,"b",true);m.appendText(room,{by:"a",text:heavy});m.send(room,"b","/9j/AAAA","p");
 ck("photo separately accounted",m.bytes()===8&&m.historyStats().textAccountedBytes===wHeavy);
 m.allow(room,"b",false);ck("revoke photo only",m.bytes()===0&&m.historyStats().textAccountedBytes===wHeavy&&room.messages.length===1);
 m.close(room);m.close(room);ck("double close safe",m.historyStats().textAccountedBytes===0&&m.historyStats().textEntries===0);
 // Unlimited sends with small budget: count continues, old history rolls over.
 const rolling={members:["a","b"],messages:[]};let accepted=0;
 for(let i=0;i<1000;i++)if(m.appendText(rolling,{by:"a",text:heavy})===null){accepted++;m.acknowledge(rolling,"b",m.offer(rolling,"b"));}
 ck("1000 rolling sends",accepted===1000&&rolling.messages.length===2&&rolling.historyTrimmed&&m.historyStats().textAccountedBytes===2*wHeavy);
 m.close(rolling);ck("rolling release",m.historyStats().textAccountedBytes===0&&m.historyStats().textEntries===0);
 return {count,rooms:50000,rounds:1000,completed,checks,sent,saturated,finalLive,expired,rollingAccepted:accepted};
}
