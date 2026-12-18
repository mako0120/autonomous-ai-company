// Actual process/socket supervisor test using a synthetic presence worker, not chat load.
import {createServer} from 'node:http';
import {setTimeout as sleep} from 'node:timers/promises';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {startFleet,fleetConfig} from './local-fleet.mjs';
if(process.env.YORIMICHI_SUPERVISED==='1'){
 const port=Number(process.env.YORIMICHI_PORT),sessions=Number(process.env.YORIMICHI_MAX_SESSIONS);let count=0;
 const worker=createServer((req,res)=>{if(req.url==='/admit'&&count<sessions)count++;res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({onlineSessions:count,pid:process.pid}));});
 process.on('disconnect',()=>process.exit(0));worker.listen(port,'127.0.0.1',()=>process.send({type:'ready',port,sessions}));
}else{
 const cfg=fleetConfig({YORIMICHI_SHARDS:'2',YORIMICHI_MAX_SESSIONS:'1000',YORIMICHI_BASE_PORT:'18800',YORIMICHI_GATEWAY_PORT:'18795'});
 const f=await startFleet({config:cfg,workerFile:fileURLToPath(import.meta.url),restartMs:350});let checks=0,cycles=0;
 function ck(v,name){checks++;assert.ok(v,name);}
 async function until(fn){for(let i=0;i<100;i++){if(await fn())return;await sleep(50);}throw Error('timeout');}
 const url='http://127.0.0.1:'+cfg.gatewayPort,read=async()=>await(await fetch(url+'/status')).json();
 try{
 await until(async()=> (await read()).complete);
 const first=f.workerPid(0),second=f.workerPid(1);ck(first&&second&&first!==second,'two distinct child processes');
 for(let i=0;i<1000;i++){
  const result=await fetch(url+'/',{redirect:'manual'});const loc=result.headers.get('location');ck(result.status===302&&[18800,18801].includes(Number(new URL(loc).port)),'valid local redirect');
  const admitted=await(await fetch(loc+'admit')).json();ck(admitted.onlineSessions>0&&admitted.onlineSessions<=1000,'admitted by actual worker');cycles++;
 }
 let s=await read();ck(s.complete&&s.onlineSessions===1000&&s.shards.every(x=>x.onlineSessions===500),'balanced real admission');
 process.kill(first,'SIGKILL');await until(async()=>{const q=await read();return q.shards[0].onlineSessions===null;});
 s=await read();ck(!s.complete&&s.onlineSessions===null&&s.knownOnlineSessions===500,'partial count explicit');
 const loc=(await fetch(url+'/',{redirect:'manual'})).headers.get('location');ck(new URL(loc).port==='18801','route around failed child');
 await until(async()=>{const q=await read();return q.complete&&q.shards[0].generation===2;});
 s=await read();ck(f.workerPid(0)!==first&&f.workerPid(1)===second,'only crashed process replaced');ck(s.onlineSessions===500&&s.shards[0].onlineSessions===0&&s.shards[1].onlineSessions===500,'failed ephemeral state deleted, other preserved');
 for(let i=0;i<1000;i++)await fetch('http://127.0.0.1:18800/admit');for(let i=0;i<500;i++)await fetch('http://127.0.0.1:18801/admit');
 s=await read();ck(s.onlineSessions===2000&&s.availableCapacity===0,'all full');ck((await fetch(url+'/',{redirect:'manual'})).status===503,'full fleet denied');
 for(const bad of ['0','9','1e2','1.5']){let rejected=false;try{fleetConfig({YORIMICHI_SHARDS:bad});}catch{rejected=true;}ck(rejected,'reject bad shard config');}
 console.log(JSON.stringify({cycles,checks,failed:0,actualChildProcesses:2,faultsInjected:1,otherWorkerPreserved:500,fullCapacity:2000}));
 }finally{await f.stop();}
}
