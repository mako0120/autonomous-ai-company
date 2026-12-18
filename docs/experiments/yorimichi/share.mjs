// Private by default; own text export and optional room-wide sharing mode. No X API.
export function sharePolicy({now,id}){
 function enabled(room){return !!room&&room.members.every(k=>room.shareOpt?.has(k));}
 function current(room,actor){if(!room)return null;const s=room.shares?.get(actor);if(s&&(s.until<=now()||(s.scope==="both"&&!enabled(room)))){room.shares.delete(actor);return null;}return s??null;}
 function opt(room,actor,value){if(!room.members.includes(actor)||typeof value!=="boolean")return "INVALID";room.shareOpt??=new Set();if(value)room.shareOpt.add(actor);else{room.shareOpt.delete(actor);for(const [k,s] of room.shares??[])if(s.scope==="both")room.shares.delete(k);}return null;}
 function propose(room,actor,scope="own"){
  if(!room.members.includes(actor)||!["own","both"].includes(scope))return "INVALID";
  if(scope==="both"&&!enabled(room))return "SHARE_DISABLED";
  const messages=room.messages.filter(m=>m.kind!=="photo"&&(scope==="both"||m.by===actor)).slice(-4);
  if(!messages.length)return "SHARE_EMPTY";
  if(scope==="both"&&!room.members.every(k=>messages.some(m=>m.by===k)))return "SHARE_NEEDS_BOTH";
  const first=messages[0].by;const text=messages.map(m=>(scope==="own"?"自分":m.by===first?"A":"B")+"："+m.text).join("\n")+"\n#よりみち";
  if([...text].length>130||/[@＠]|https?:|www\.|[０-９0-9]{3,}|[\u0000-\u0009\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/iu.test(text))return "SHARE_REVIEW_REQUIRED";
  room.shares??=new Map();room.shares.set(actor,{id:id(),text,scope,until:now()+120000});return null;
 }
 function cancel(room,actor,shareId){const s=current(room,actor);if(!s||s.id!==shareId)return "SHARE_STALE";room.shares.delete(actor);return null;}
 function view(room,actor){const s=current(room,actor);return {shareOpt:room?.shareOpt?.has(actor)??false,shareEnabled:enabled(room),share:s?{...s,ready:true}:null};}
 function exportText(room,actor,shareId){const s=current(room,actor);return room.members.includes(actor)&&s&&s.id===shareId?s.text:null;}
 return {opt,propose,cancel,view,exportText};
}
export function shareChecks(makeChat){
 let t=0,n=0;const c=makeChat({now:()=>t,id:()=>`s-${++n}`,choose:()=>0});
 const p={mode:"random",region:"none",sameRegion:false,language:"ja",interests:[],intent:"any"};
 const rows=[];const ck=(name,ok)=>rows.push({name,ok:!!ok});
 const a=c.session(true,p).token,b=c.session(true,p).token,z=c.session(true,p).token;
 c.act(a,{action:"join"});const rid=c.act(b,{action:"join"}).roomId;
 const act=(u,action,extra={})=>c.act(u,{action,roomId:rid,...extra});
 ck("private default",!act(a,"status").shareEnabled&&act(a,"sharePropose",{scope:"both"}).error==="SHARE_DISABLED");
 ck("empty own denied",act(a,"sharePropose").error==="SHARE_EMPTY");
 act(a,"send",{text:"こんにちは"});act(b,"send",{text:"こんばんは"});
 const own=act(a,"sharePropose").share;
 ck("own immediate",own.ready&&own.text==="自分：こんにちは\n#よりみち");
 ck("own excludes peer",!own.text.includes("こんばんは"));
 ck("own export no consent",act(a,"shareExport",{shareId:own.id}).shareText===own.text);
 ck("snapshot private to requester",act(b,"status").share===null);
 ck("peer cannot export own snapshot",act(b,"shareExport",{shareId:own.id}).error==="SHARE_NOT_READY");
 ck("outsider denied",act(z,"shareExport",{shareId:own.id}).error==="STALE_ROOM");
 act(a,"shareOpt",{enabled:true});ck("unilateral mode denied",act(a,"sharePropose",{scope:"both"}).error==="SHARE_DISABLED");
 act(b,"shareOpt",{enabled:true});ck("both mode available",act(a,"status").shareEnabled);
 const s=act(a,"sharePropose",{scope:"both"}).share;
 ck("no per-post approval",s.ready&&s.text==="A：こんにちは\nB：こんばんは\n#よりみち"&&act(a,"shareExport",{shareId:s.id}).shareText===s.text);
 t+=1000;act(a,"send",{text:"追加の会話"});ck("snapshot immutable",act(a,"shareExport",{shareId:s.id}).shareText===s.text);
 act(b,"shareOpt",{enabled:false});ck("revocation invalidates shared",act(a,"shareExport",{shareId:s.id}).error==="SHARE_NOT_READY");
 const fresh=act(a,"sharePropose").share;ck("own still available",fresh.ready&&fresh.scope==="own");
 ck("cancel removes preview",act(a,"shareCancel",{shareId:fresh.id}).share===null);
 const exp=act(a,"sharePropose").share;for(let i=0;i<5;i++){t+=25000;act(a,"status");act(b,"status");}
 ck("expiry",act(a,"shareExport",{shareId:exp.id}).error==="SHARE_NOT_READY");
 t+=1000;act(b,"send",{text:"@example"});ck("contact prefilter",act(b,"sharePropose").error==="SHARE_REVIEW_REQUIRED");
 ck("report absent",act(a,"report").error==="INVALID");
 ck("no report store",!Object.hasOwn(c.stats(),"reports"));
 act(a,"exit");ck("exit clears",act(b,"status").share===null&&act(a,"shareExport",{shareId:exp.id}).error==="STALE_ROOM");
 return {total:rows.length,passed:rows.filter(v=>v.ok).length,failed:rows.filter(v=>!v.ok)};
}
