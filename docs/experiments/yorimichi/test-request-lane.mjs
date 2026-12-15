// Extract the exact inline request lane from index.html and test it without browser dependencies.
import {readFileSync} from "node:fs";
const html=readFileSync(new URL("./index.html",import.meta.url),"utf8");
const start=html.indexOf("function makeRequestLane("),end=html.indexOf("\nconst lane=makeRequestLane(",start);
if(start<0||end<0)throw Error("request lane missing");
const makeRequestLane=new Function(html.slice(start,end)+"\nreturn makeRequestLane;")();
async function laneChecks(){
 const rows=[],ck=(name,ok)=>rows.push({name,ok:!!ok});
 let ctx={token:"a",epoch:0,roomId:"r1",exiting:false};
 let sleepers=[],events=[],full=0;const pause=()=>new Promise(resolve=>sleepers.push(resolve));
 const flush=async()=>{const s=sleepers;sleepers=[];s.forEach(f=>f());for(let i=0;i<8;i++)await Promise.resolve();};
 const gate=makeRequestLane({context:()=>({...ctx}),pause,limit:2,onFull:()=>full++});
 let release;const p=gate.run(async()=>{events.push("poll start");await new Promise(r=>release=r);events.push("poll end");return "poll";},{poll:true,room:false});
 const send=gate.run(async(c,f)=>{events.push("send");return f()?c.roomId:null;});
 const revoke=gate.run(async()=>{events.push("revoke");return true;});
 ck("two commands queued",gate.pending()===2&&gate.active());
 ck("poll skipped",await gate.run(async()=>{events.push("bad poll");},{poll:true})===null);
 ck("bounded queue",await gate.run(async()=>0)===null&&full===1);
 release();await p;await flush();await flush();ck("user actions not lost",await send==="r1"&&await revoke===true&&events.join(",")==="poll start,poll end,send,revoke");
 ck("lane drains",!gate.active()&&gate.pending()===0);
 let unlock;const held=gate.run(async(c,f)=>{await new Promise(r=>unlock=r);return f();},{poll:true,room:false});
 const stale=gate.run(async()=>{events.push("stale send");return true;});
 ctx={...ctx,epoch:1,exiting:true,roomId:null};unlock();ck("in-flight invalidated on exit",await held===false);await flush();ck("queued action cancelled on exit",await stale===null&&!events.includes("stale send"));
 ck("new command rejected during exit",await gate.run(async()=>true)===null);
 ctx={...ctx,exiting:false,roomId:"r2"};let finish;const poll=gate.run(async()=>{await new Promise(r=>finish=r);},{poll:true,room:false});const old=gate.run(async()=>{events.push("old room");return true;});
 ctx={...ctx,roomId:"r3"};finish();await poll;await flush();ck("old room action rejected",await old===null&&!events.includes("old room"));
 try{await gate.run(async()=>{throw Error("synthetic");});}catch{}
 ck("error releases lane",await gate.run(async()=>true)===true&&!gate.active());
 return {total:rows.length,passed:rows.filter(x=>x.ok).length,failed:rows.filter(x=>!x.ok)};
}
const r=await laneChecks();console.log(JSON.stringify(r,null,2));if(r.failed.length)process.exitCode=1;
