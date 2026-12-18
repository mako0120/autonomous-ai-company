// Explicit loopback capacity, not a measured end-to-end limit. No automatic escalation.
export function capacityConfig(raw){
 const defaultSessions=1000,maximumSessions=5000;
 if(raw!==undefined&&(typeof raw!=="string"||!/^[1-9][0-9]{0,3}$/.test(raw)))throw Error("YORIMICHI_MAX_SESSIONS must be an integer from 50 to 5000");
 const sessions=raw===undefined?defaultSessions:Number(raw);
 if(!Number.isSafeInteger(sessions)||sessions<50||sessions>maximumSessions)throw Error("YORIMICHI_MAX_SESSIONS must be an integer from 50 to 5000");
 return Object.freeze({sessions,streams:sessions,sockets:sessions*3+64,maxRooms:Math.floor(sessions/2),bind:"127.0.0.1"});
}
export function capacityChecks(makeChat){
 const rows=[],ck=(name,ok)=>rows.push({name,ok:!!ok});
 const d=capacityConfig();ck("default 1000",d.sessions===1000&&d.streams===1000&&d.sockets===3064&&d.maxRooms===500&&d.bind==="127.0.0.1");
 const high=capacityConfig("5000");ck("opt-in 5000",high.sessions===5000&&high.streams===5000&&high.sockets===15064&&high.maxRooms===2500);
 ck("50 available for constrained machine",capacityConfig("50").sessions===50);
 for(const input of ["0","49","5001","100000","-1","1.5","1e3"," 1000","0100","",null,1000]){let rejected=false;try{capacityConfig(input);}catch{rejected=true;}ck("invalid "+String(input),rejected);}
 for(const cap of [1000,5000]){
  let t=0,n=0;const c=makeChat({now:()=>t,id:()=>`cap-${cap}-${++n}`,choose:()=>0,limit:capacityConfig(String(cap)).sessions});
  const p={mode:"random",region:"none",sameRegion:false,language:"ja",interests:[],intent:"any"};
  const ids=Array.from({length:cap},()=>c.session(true,p).token);
  ck(cap+" admitted",ids.every(Boolean)&&c.stats().sessions===cap);
  ck(cap+" overflow denied",c.session(true,p).error==="CAPACITY");
  let delivered=0;
  for(let i=0;i<cap;i+=2){c.act(ids[i],{action:"join"});const room=c.act(ids[i+1],{action:"join"}).roomId;const out=c.act(ids[i],{action:"send",roomId:room,text:"synthetic"});if(!out.error&&c.act(ids[i+1],{action:"status"}).messages[0]?.text==="synthetic")delivered++;}
  ck(cap+" pairs and text",delivered===cap/2&&c.stats().rooms===cap/2);
  t=30000;c.touch(ids[0]);t=46000;
  ck(cap+" expired slots reclaimed",c.stats().sessions===1&&c.stats().rooms===0&&c.stats().photoEncodedBytes===0);
  ck(cap+" readmission after expiry",!!c.session(true,p).token&&c.stats().sessions===2);
 }
 return {total:rows.length,passed:rows.filter(x=>x.ok).length,failed:rows.filter(x=>!x.ok)};
}
