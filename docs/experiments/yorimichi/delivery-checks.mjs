// Deterministic simulated disconnect/reconnect and bounded history pressure.
export function deliveryChecks(makeChat){
 let clock=0,seq=0,checks=0,completed=0,rejected=0,recovered=0,stale=0;const failures=[];
 const p={mode:"random",region:"none",sameRegion:false,language:"ja",interests:[],intent:"any"},heavy="😀".repeat(500);
 for(let i=0;i<1000;i++){const c=makeChat({now:()=>clock,id:()=>`delivery-${++seq}`,choose:()=>0,limit:100000});
 const ck=(name,v)=>{checks++;if(!v)throw Error(name);};
 try{
 const [a,b,z]=Array.from({length:3},()=>c.session(true,p).token);
 c.act(a,{action:"join"});const rid=c.act(b,{action:"join"}).roomId;
 const act=(u,action,extra={})=>c.act(u,{action,roomId:rid,...extra});
 ck("first text",!act(a,"send",{text:heavy}).error);clock+=1000;ck("second text",!act(a,"send",{text:heavy}).error);
 const prior=c.stats();
 ck("unoffered ack rejected",act(b,"ack",{through:2}).error==="INVALID_ACK");
 clock+=1000;ck("backpressure when receiver unavailable",act(a,"send",{text:"😃".repeat(500)}).error==="RECEIVER_BUSY");rejected++;
 ck("rejection atomic",c.stats().textEntries===2&&c.stats().textAccountedBytes===prior.textAccountedBytes);
 clock+=10000;const v=act(b,"status");ck("reconnected receiver sees both",v.messages.length===2&&v.receiveThrough===2&&v.messages.every(m=>m.text===heavy));
 ck("future ack invalid",act(b,"ack",{through:3}).error==="INVALID_ACK");
 ck("outside room invalid",act(z,"ack",{through:2}).error==="STALE_ROOM");
 ck("first receipt accepted",!act(b,"ack",{through:1}).error);
 ck("replayed ack accepted",!act(b,"ack",{through:0}).error);
 ck("send resumes",!act(a,"send",{text:"😃".repeat(500)}).error);recovered++;
 const again=act(b,"status");ck("only received oldest evicted",again.messages.map(m=>m.seq).join()==="2,3"&&again.historyTrimmed);
 clock+=1000;ck("second unread still protected",act(a,"send",{text:heavy}).error==="RECEIVER_BUSY");rejected++;
 ck("second ack accepted",!act(b,"ack",{through:3}).error);
 ck("send resumes again",!act(a,"send",{text:heavy}).error);recovered++;
 ck("exit discards unacked",act(a,"exit").state==="idle"&&c.stats().textEntries===0&&c.stats().textAccountedBytes===0);
 clock+=1500;c.act(a,{action:"join"});const next=c.act(z,{action:"join"}).roomId;
 ck("old ack rejected",act(a,"ack",{through:3}).error==="STALE_ROOM");stale++;
 ck("new room unaffected",c.act(z,{action:"status"}).roomId===next&&c.act(z,{action:"status"}).messages.length===0);
 clock+=46000;ck("expiry cleanup",c.stats().sessions===0&&c.stats().textEntries===0);
 completed++;
 }catch(e){if(failures.length<10)failures.push({cycle:i,error:String(e)});}
 clock+=1000;
 }
 return {completed,failed:1000-completed,checks,rejected,recovered,stale,failures};
}
