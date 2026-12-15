// Local-only reference: magic/prefix check, not a full image decoder or malware scanner.
export function mediaPolicy(){
 const maxChars=136536, maxRoom=4, maxBytes=8*1024*1024;let bytes=0;
 function allow(room,actor,enabled){if(!room.photoConsent)room.photoConsent=new Set();if(enabled===true)room.photoConsent.add(actor);else if(enabled===false){room.photoConsent.delete(actor);drop(room);}else return false;return true;}
 function ready(room){return room.members.every(k=>room.photoConsent?.has(k));}
 function drop(room){for(const m of room.messages){if(m.kind==="photo")bytes-=m.data.length;}room.messages=room.messages.filter(m=>m.kind!=="photo");}
 function send(room,actor,data,id){if(!ready(room))return "PHOTO_CONSENT";if(typeof data!=="string"||data.length>maxChars||data.length%4||!/^\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(data))return "INVALID_PHOTO";
 if(room.messages.filter(m=>m.kind==="photo").length>=maxRoom||bytes+data.length>maxBytes)return "PHOTO_LIMIT";
 room.messages.push({kind:"photo",id,by:actor,data});bytes+=data.length;trim(room);return null;}
 function get(room,actor,id){if(!room.members.includes(actor)||!ready(room))return null;return room.messages.find(m=>m.kind==="photo"&&m.id===id)?.data??null;}
 function metadata(room,u){return {photoConsent:room?.photoConsent?.has(u)??false,photoReady:room?ready(room):false};}
 function trim(room){while(room.messages.length>200){const old=room.messages.shift();if(old.kind==="photo")bytes-=old.data.length;room.historyTrimmed=true;}}
 function appendText(room,message){room.messages.push(message);trim(room);}
 function entries(room,u){return room?room.messages.map(m=>m.kind==="photo"?{kind:"photo",id:m.id,mine:m.by===u}:{kind:"text",text:m.text,mine:m.by===u}):[];}
 return {allow,ready,drop,send,get,metadata,entries,appendText,bytes:()=>bytes};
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
