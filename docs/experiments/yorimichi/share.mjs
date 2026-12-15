// Local consent-bound snapshot; no X credentials or external API.
export function sharePolicy({now,id}){
 function enabled(room){return !!room&&room.members.every(k=>room.shareOpt?.has(k));}
 function current(room){if(!room)return null;if(!enabled(room)||!room.share||room.share.until<=now()){delete room.share;return null;}return room.share;}
 function opt(room,actor,value){if(!room.members.includes(actor)||typeof value!=="boolean")return "INVALID";room.shareOpt??=new Set();if(value)room.shareOpt.add(actor);else{room.shareOpt.delete(actor);delete room.share;}return null;}
 function propose(room,actor){if(!enabled(room)||!room.members.includes(actor))return "SHARE_DISABLED";if(current(room))return "SHARE_PENDING";const messages=room.messages.filter(m=>m.kind!=="photo").slice(-4);if(!room.members.every(k=>messages.some(m=>m.by===k)))return "SHARE_NEEDS_BOTH";const first=messages[0].by;const text=messages.map(m=>(m.by===first?"A":"B")+"："+m.text).join("\n")+"\n#よりみち";
 if([...text].length>130||/[@＠]|https?:|www\.|[０-９0-9]{3,}|[\u0000-\u0009\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/iu.test(text))return "SHARE_REVIEW_REQUIRED";
 room.share={id:id(),text,until:now()+120000,approved:new Set()};return null;}
 function decide(room,actor,shareId,approved){const s=current(room);if(!s||s.id!==shareId||!room.members.includes(actor))return "SHARE_STALE";if(approved===false){delete room.share;return null;}if(approved!==true)return "INVALID";s.approved.add(actor);return null;}
 function view(room,actor){const s=current(room);return {shareOpt:room?.shareOpt?.has(actor)??false,shareEnabled:enabled(room),share:s&&room.members.includes(actor)?{id:s.id,text:s.text,approved:s.approved.has(actor),ready:room.members.every(k=>s.approved.has(k)),until:s.until}:null};}
 function exportText(room,actor,shareId){const s=current(room);return s&&s.id===shareId&&room.members.includes(actor)&&room.members.every(k=>s.approved.has(k))?s.text:null;}
 return {opt,propose,decide,view,exportText};
}
export function shareChecks(makeChat){
 let t=0,n=0;const c=makeChat({now:()=>t,id:()=>`s-${++n}`,choose:()=>0});
 const p={mode:"random",region:"none",sameRegion:false,language:"ja",interests:[],intent:"any"};
 const rows=[];const ck=(name,ok)=>rows.push({name,ok:!!ok});
 const a=c.session(true,p).token,b=c.session(true,p).token,z=c.session(true,p).token;
 c.act(a,{action:"join"});const rid=c.act(b,{action:"join"}).roomId;
 const act=(u,action,extra={})=>c.act(u,{action,roomId:rid,...extra});
 ck("private by default",!act(a,"status").shareEnabled&&act(a,"sharePropose").error==="SHARE_DISABLED");
 act(a,"shareOpt",{enabled:true});ck("one opt-in insufficient",act(a,"sharePropose").error==="SHARE_DISABLED");
 act(b,"shareOpt",{enabled:true});ck("both opted in",act(a,"status").shareEnabled);
 ck("empty denied",act(a,"sharePropose").error==="SHARE_NEEDS_BOTH");
 act(a,"send",{text:"こんにちは"});ck("one speaker denied",act(a,"sharePropose").error==="SHARE_NEEDS_BOTH");
 act(b,"send",{text:"こんばんは"});const s=act(a,"sharePropose").share;
 ck("preview exact",s.text==="A：こんにちは\nB：こんばんは\n#よりみち"&&!s.ready&&!s.approved);
 ck("peer sees exact preview",act(b,"status").share.text===s.text);
 ck("outside room denied",act(z,"shareExport",{shareId:s.id}).error==="STALE_ROOM");
 ck("no approval denied",act(a,"shareExport",{shareId:s.id}).error==="SHARE_NOT_READY");
 act(a,"shareDecide",{shareId:s.id,approved:true});ck("unilateral denied",act(a,"shareExport",{shareId:s.id}).error==="SHARE_NOT_READY");
 act(b,"shareDecide",{shareId:s.id,approved:true});ck("both approve",act(a,"shareExport",{shareId:s.id}).shareText===s.text);
 t+=1000;act(a,"send",{text:"追加の会話"});ck("new messages not included",act(a,"shareExport",{shareId:s.id}).shareText===s.text);
 act(b,"shareOpt",{enabled:false});ck("opt out invalidates",act(a,"shareExport",{shareId:s.id}).error==="SHARE_NOT_READY");
 act(b,"shareOpt",{enabled:true});const s2=act(a,"sharePropose").share;ck("fresh consent required",s2.id!==s.id&&!s2.ready);
 ck("stale consent denied",act(b,"shareDecide",{shareId:s.id,approved:true}).error==="SHARE_STALE");
 act(b,"shareDecide",{shareId:s2.id,approved:false});ck("decline clears",!act(a,"status").share);
 const s3=act(a,"sharePropose").share;
 for(let i=0;i<5;i++){t+=25000;act(a,"status");act(b,"status");}
 ck("expiry",act(a,"shareExport",{shareId:s3.id}).error==="SHARE_NOT_READY");
 t+=1000;act(b,"send",{text:"@example"});ck("contact prefilter",act(a,"sharePropose").error==="SHARE_REVIEW_REQUIRED");
 ck("report removed",act(a,"report",{reason:"spam"}).error==="INVALID");
 ck("no report store",!Object.hasOwn(c.stats(),"reports"));
 act(a,"exit");ck("exit destroys snapshot",act(b,"shareExport",{shareId:s3.id}).error==="STALE_ROOM"&&act(b,"status").share===null);
 return {total:rows.length,passed:rows.filter(v=>v.ok).length,failed:rows.filter(v=>!v.ok)};
}
