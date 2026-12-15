// Local-only reference: magic/prefix check, not a full image decoder or malware scanner.
export function mediaPolicy({sessionLimit=50}={}){
 if(!Number.isSafeInteger(sessionLimit)||sessionLimit<2||sessionLimit>100000)throw Error("sessionLimit 2..100000");
 const maxChars=136536,maxRoom=4,maxBytes=8*1024*1024,textBudget=256*1024*1024;
 const roomTextBudget=Math.min(64*1024,Math.floor(textBudget/Math.floor(sessionLimit/2)));
 let bytes=0,textUsed=0,textEntries=0;
 function weight(text){let utf8=0;for(const ch of text){const cp=ch.codePointAt(0);utf8+=cp<=0x7f?1:cp<=0x7ff?2:cp<=0xffff?3:4;}return 128+Math.max(text.length*2,utf8);}
 function release(room,m){if(m.kind==="photo")bytes-=m.data.length;else{room.textWeight=(room.textWeight??0)-m.textWeight;textUsed-=m.textWeight;textEntries--;}}
 function allow(room,actor,enabled){if(!room.photoConsent)room.photoConsent=new Set();if(enabled===true)room.photoConsent.add(actor);else if(enabled===false){room.photoConsent.delete(actor);drop(room);}else return false;return true;}
 function ready(room){return room.members.every(k=>room.photoConsent?.has(k));}
 function drop(room){for(const m of room.messages)if(m.kind==="photo")release(room,m);room.messages=room.messages.filter(m=>m.kind!=="photo");}
 function close(room){for(const m of room.messages)release(room,m);room.messages=[];room.textWeight=0;room.offered?.clear();room.acked?.clear();}
 function evictable(room,m){return m.kind==="photo"||room.members.every(k=>k===m.by||(room.acked?.get(k)??0)>=m.seq);}
 function offer(room,actor){if(!room)return 0;const last=room.messages.reduce((n,m)=>Math.max(n,m.seq??0),0);room.offered??=new Map();room.offered.set(actor,Math.max(last,room.offered.get(actor)??0));return last;}
 function acknowledge(room,actor,through){if(!room.members.includes(actor)||!Number.isSafeInteger(through)||through<0||through>(room.offered?.get(actor)??0))return "INVALID_ACK";room.acked??=new Map();room.acked.set(actor,Math.max(through,room.acked.get(actor)??0));return null;}
 function evict(room){release(room,room.messages.shift());room.historyTrimmed=true;}
 function trim(room){while(room.messages.length>200)evict(room);}
 function send(room,actor,data,id){if(!ready(room))return "PHOTO_CONSENT";if(typeof data!=="string"||data.length>maxChars||data.length%4||!/^\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(data))return "INVALID_PHOTO";
 if(room.messages.filter(m=>m.kind==="photo").length>=maxRoom||bytes+data.length>maxBytes)return "PHOTO_LIMIT";
 if(room.messages.length>=200&&!evictable(room,room.messages[0]))return "RECEIVER_BUSY";room.messages.push({kind:"photo",id,by:actor,data});bytes+=data.length;trim(room);return null;}
 function get(room,actor,id){if(!room.members.includes(actor)||!ready(room))return null;return room.messages.find(m=>m.kind==="photo"&&m.id===id)?.data??null;}
 function metadata(room,u){return {photoConsent:room?.photoConsent?.has(u)??false,photoReady:room?ready(room):false};}
 function appendText(room,message){
  const w=weight(message.text);if(w>roomTextBudget)return "TEXT_CAPACITY";
  let remaining=room.textWeight??0,remove=0,reclaim=0;
  while(room.messages.length-remove>=200||remaining+w>roomTextBudget){
   const old=room.messages[remove++];if(!old)return "TEXT_CAPACITY";if(!evictable(room,old))return "RECEIVER_BUSY";
   if(old.kind!=="photo"){remaining-=old.textWeight;reclaim+=old.textWeight;}
  }
  if(textUsed-reclaim+w>textBudget)return "TEXT_CAPACITY";
  while(remove-->0)evict(room);
  room.nextSeq=(room.nextSeq??0)+1;room.messages.push({...message,textWeight:w,seq:room.nextSeq});room.textWeight=(room.textWeight??0)+w;textUsed+=w;textEntries++;return null;
 }
 function entries(room,u,after=0){return room?room.messages.filter(m=>m.kind==="photo"||m.seq>after).map(m=>m.kind==="photo"?{kind:"photo",id:m.id,mine:m.by===u}:{kind:"text",text:m.text,mine:m.by===u,seq:m.seq}):[];}
 function snapshot(room,u,cursor){const first=room?.messages[0]?.seq,last=room?.nextSeq??0;const delta=!!room&&Number.isSafeInteger(cursor?.seq)&&cursor.roomId===room.id&&cursor.seq>=0&&cursor.seq<=last&&Number.isSafeInteger(first)&&cursor.seq>=first-1&&room.messages.every(m=>m.kind!=="photo");return {messages:entries(room,u,delta?cursor.seq:0),delta,historyFrom:delta?first:null};}
 function historyStats(){return {textAccountedBytes:textUsed,textEntries,textBudgetBytes:textBudget,roomTextBudgetBytes:roomTextBudget};}
 return {allow,ready,drop,close,send,get,metadata,entries,appendText,historyStats,offer,acknowledge,snapshot,bytes:()=>bytes};
}
export function mediaChecks(){
 const m=mediaPolicy(),room={members:["a","b"],messages:[]},sample="/9j/AAAA",rows=[];
 const check=(name,ok)=>rows.push({name,ok:!!ok});
 check("default deny",m.send(room,"a",sample,"1")==="PHOTO_CONSENT");
 m.allow(room,"a",true);check("unilateral consent denied",m.send(room,"a",sample,"1")==="PHOTO_CONSENT");
 m.allow(room,"b",true);check("mutual consent",m.ready(room));
 check("bad type",m.send(room,"a","data:image/svg+xml,x","1")==="INVALID_PHOTO");
 check("large image denied",m.send(room,"a","/9j/"+"A".repeat(140000),"1")==="INVALID_PHOTO");
 check("photo admitted",m.send(room,"a",sample,"1")===null);
 check("poll omits bytes",!JSON.stringify(m.entries(room,"b")).includes(sample));
 check("peer reveal",m.get(room,"b","1")===sample);
 check("outside room denied",m.get(room,"c","1")===null);
 check("unknown photo denied",m.get(room,"a","other")===null);
 for(let i=2;i<=4;i++)m.send(room,"a",sample,String(i));
 check("four photo cap",m.send(room,"a",sample,"5")==="PHOTO_LIMIT");
 check("accounting",m.bytes()===sample.length*4);
 m.allow(room,"b",false);check("revocation removes all photos",room.messages.length===0&&m.bytes()===0&&m.get(room,"a","1")===null);
 m.allow(room,"b",true);m.send(room,"a",sample,"6");m.drop(room);check("exit frees memory",m.bytes()===0);
 return {total:rows.length,passed:rows.filter(x=>x.ok).length,failed:rows.filter(x=>!x.ok)};
}
