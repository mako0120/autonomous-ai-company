// 1000 deterministic application-engine demo cycles, not browser or network test.
export function demoChecks(makeChat,count=1000){
 if(!Number.isSafeInteger(count)||count<1||count>10000)throw Error("count 1..10000");
 let t=0,seq=0,assertions=0,passed=0;const failures=[],scenarios={private:0,shared:0,blocked:0,expired:0,rematched:0,photoRevoked:0};
 const p={mode:"personal",region:"kinki",sameRegion:true,language:"ja",interests:["music"],intent:"vent"};
 for(let i=0;i<count;i++){
  let c=makeChat({now:()=>t,id:()=>`demo-${++seq}`,choose:n=>i%n,limit:4});
  const ck=(name,v)=>{assertions++;if(!v)throw Error(name);};
  try{
   const a=c.session(true,p).token,b=c.session(true,p).token,z=c.session(true,{...p,region:"kanto"}).token;
   ck("3 sessions",c.stats().sessions===3);
   ck("waiting",c.act(a,{action:"join"}).state==="waiting");
   ck("incompatible waiting",c.act(z,{action:"join"}).state==="waiting");
   const m=c.act(b,{action:"join"}),rid=m.roomId;ck("matched",m.state==="matched"&&c.act(a,{action:"status"}).roomId===rid);
   const act=(u,action,extra={})=>c.act(u,{action,roomId:rid,...extra});
   ck("private default",!m.shareEnabled&&!m.photoReady);
   ck("foreign room denied",act(z,"send",{text:"foreign"}).error==="STALE_ROOM");
   ck("send A",!act(a,"send",{text:"こんにちは"}).error);
   ck("send B",!act(b,"send",{text:"こんばんは"}).error);
   ck("received",act(a,"status").messages[1].text==="こんばんは"&&!act(a,"status").messages[1].mine);
   ck("spam refused",act(a,"send",{text:"fast"}).error==="SLOW_DOWN");
   ck("photo default denied",(t+=1000,act(a,"photoSend",{data:"/9j/AAAA"})).error==="PHOTO_CONSENT");
   act(a,"photoConsent",{enabled:true});ck("one consent insufficient",!act(a,"status").photoReady);
   act(b,"photoConsent",{enabled:true});const photo=act(a,"photoSend",{data:"/9j/AAAA"});
   ck("photo stored",!photo.error&&photo.messages.some(x=>x.kind==="photo"));
   const pid=photo.messages.find(x=>x.kind==="photo").id;
   ck("photo bytes not polled",!JSON.stringify(act(b,"status")).includes("/9j/AAAA"));
   ck("photo reveal",act(b,"photoGet",{photoId:pid}).photo==="/9j/AAAA");
   ck("foreign photo denied",act(z,"photoGet",{photoId:pid}).error==="STALE_ROOM");
   const own=act(a,"sharePropose").share;
   ck("own share direct",own.ready&&act(a,"shareExport",{shareId:own.id}).shareText===own.text&&!own.text.includes("こんばんは"));
   ck("no other user's share",act(b,"shareExport",{shareId:own.id}).error==="SHARE_NOT_READY");
   ck("private other text denied",act(a,"sharePropose",{scope:"both"}).error==="SHARE_DISABLED");
   if(i%2===0){act(a,"shareOpt",{enabled:true});act(b,"shareOpt",{enabled:true});const s=act(a,"sharePropose",{scope:"both"}).share;
    ck("both share mode direct",s.ready&&s.text.includes("こんばんは")&&act(a,"shareExport",{shareId:s.id}).shareText===s.text);
    act(b,"shareOpt",{enabled:false});ck("shared revoke",act(a,"shareExport",{shareId:s.id}).error==="SHARE_NOT_READY");scenarios.shared++;
   }else scenarios.private++;
   if(i%3===0){act(b,"photoConsent",{enabled:false});ck("photo revoked",c.stats().photoEncodedBytes===0&&act(a,"photoGet",{photoId:pid}).error==="PHOTO_UNAVAILABLE");scenarios.photoRevoked++;}
   if(i%5===0){t+=46000;c.stats();ck("all expiry",c.stats().sessions===0&&c.stats().rooms===0&&c.stats().photoEncodedBytes===0);scenarios.expired++;}
   else{const end=act(i%2?a:b,i%7===0?"block":"exit");ck("end idle",end.state==="idle");
    ck("both empty",act(a,"status").messages.length===0&&act(b,"status").messages.length===0&&c.stats().rooms===0&&c.stats().photoEncodedBytes===0);
    ck("stale share denied",act(a,"shareExport",{shareId:own.id}).error==="STALE_ROOM");
    if(i%7===0){t+=1500;c.act(a,{action:"join"});c.act(b,{action:"join"});ck("block prevents rematch",c.stats().rooms===0);scenarios.blocked++;}
    else if(i%4===0){t+=1500;c.act(a,{action:"join"});const next=c.act(b,{action:"join"});ck("fresh room",next.state==="matched"&&next.roomId!==rid&&next.messages.length===0&&!next.shareEnabled&&!next.photoReady);c.act(a,{action:"exit"});scenarios.rematched++;}
   }
   passed++;
  }catch(e){if(failures.length<20)failures.push({cycle:i+1,error:String(e)});}
  t+=2000;
 }
 return {count,passed,failed:count-passed,assertions,scenarios,failures};
}
