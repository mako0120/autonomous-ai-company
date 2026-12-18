// Local-only process isolation. No provider account, paid API, or public bind.
import {fork} from 'node:child_process';
import {createServer} from 'node:http';
import {pathToFileURL, fileURLToPath} from 'node:url';
const integer=(value,min,max,name)=>{if(!/^[1-9][0-9]*$/.test(String(value))||!Number.isSafeInteger(Number(value))||Number(value)<min||Number(value)>max)throw Error(name+' out of range');return Number(value);};
export function fleetConfig(env=process.env){
 const shards=integer(env.YORIMICHI_SHARDS??4,2,8,'shards');
 const sessions=integer(env.YORIMICHI_MAX_SESSIONS??1000,50,5000,'sessions');
 const basePort=integer(env.YORIMICHI_BASE_PORT??8800,1024,65535-shards,'basePort');
 const gatewayPort=integer(env.YORIMICHI_GATEWAY_PORT??8795,1024,65535,'gatewayPort');
 if(gatewayPort>=basePort&&gatewayPort<basePort+shards)throw Error('gateway overlaps shard');
 return Object.freeze({shards,sessions,basePort,gatewayPort});
}
export async function startFleet({config=fleetConfig(),workerFile=fileURLToPath(new URL('./server.mjs',import.meta.url)),restartMs=250,bootMs=5000,maxRestarts=3}={}){
 const slots=Array.from({length:config.shards},(_,i)=>({id:i,port:config.basePort+i,state:'starting',generation:0,restarts:0,child:null,retry:null}));
 let stopping=false,rotation=0;
 function launch(s){
  if(stopping)return;
  s.state='starting';const generation=++s.generation;
  const child=fork(workerFile,[],{execArgv:[],stdio:['ignore','ignore','inherit','ipc'],env:{...process.env,YORIMICHI_PORT:String(s.port),YORIMICHI_MAX_SESSIONS:String(config.sessions),YORIMICHI_SUPERVISED:'1'}});
  s.child=child;
  let ended=false;
  const timeout=setTimeout(()=>{if(s.child===child&&s.state==='starting')child.kill('SIGKILL');},bootMs);timeout.unref();
  function end(){if(ended)return;ended=true;clearTimeout(timeout);if(s.child!==child)return;s.child=null;s.state='offline';if(!stopping&&s.restarts<maxRestarts){s.restarts++;s.retry=setTimeout(()=>launch(s),restartMs);}}
  child.on('error',()=>{if(child.pid)child.kill('SIGKILL');else end();});child.once('exit',end);
  child.on('message',m=>{if(s.child===child&&s.generation===generation&&s.state==='starting'&&m?.type==='ready'&&m.port===s.port&&m.sessions===config.sessions){clearTimeout(timeout);s.state='ready';}});
 }
 async function snapshot(){
  const rows=await Promise.all(slots.map(async s=>{
   const generation=s.generation,child=s.child;
   const row={id:s.id,port:s.port,generation,state:s.state,onlineSessions:null,capacity:config.sessions};
   if(s.state!=='ready'||!child)return row;
   try{const r=await fetch('http://127.0.0.1:'+s.port+'/presence',{signal:AbortSignal.timeout(800),redirect:'error'});const v=await r.json();if(s.child===child&&s.generation===generation&&s.state==='ready'&&r.ok&&Number.isInteger(v.onlineSessions)&&v.onlineSessions>=0&&v.onlineSessions<=config.sessions)row.onlineSessions=v.onlineSessions;else row.state='unavailable';}catch{row.state='unavailable';}
   return row;
  }));
  const known=rows.filter(s=>s.onlineSessions!==null),total=known.reduce((n,s)=>n+s.onlineSessions,0);
  return {complete:known.length===rows.length,onlineSessions:known.length===rows.length?total:null,knownOnlineSessions:total,availableCapacity:known.reduce((n,s)=>n+s.capacity-s.onlineSessions,0),shards:rows};
 }
 const gateway=createServer(async(req,res)=>{
  const json=(status,data)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});res.end(JSON.stringify(data));};
  if(req.headers.host!=='127.0.0.1:'+config.gatewayPort)return json(403,{error:'HOST'});
  if(req.method!=='GET'||!['/','/status'].includes(req.url))return json(404,{error:'NOT_FOUND'});
  try{const status=await snapshot();if(req.url==='/status')return json(200,status);const ready=status.shards.filter(s=>s.onlineSessions!==null&&s.onlineSessions<s.capacity);if(!ready.length)return json(503,{error:'NO_CAPACITY'});const min=Math.min(...ready.map(s=>s.onlineSessions));const candidates=ready.filter(s=>s.onlineSessions===min);const dest=candidates[rotation++%candidates.length];res.writeHead(302,{Location:'http://127.0.0.1:'+dest.port+'/', 'Cache-Control':'no-store','Referrer-Policy':'no-referrer'});res.end();}catch{json(503,{error:'UNAVAILABLE'});}
 });
 gateway.maxConnections=128;gateway.requestTimeout=5000;gateway.headersTimeout=5000;
 // Bind gateway before starting workers; never touch an existing server.
 await new Promise((resolve,reject)=>{gateway.once('error',reject);gateway.listen(config.gatewayPort,'127.0.0.1',()=>{gateway.removeListener('error',reject);resolve();});});
 for(const s of slots)launch(s);
 async function stop(){if(stopping)return;stopping=true;for(const s of slots){clearTimeout(s.retry);s.state='offline';}const children=slots.map(s=>s.child).filter(Boolean);const exits=children.map(c=>new Promise(resolve=>{if(c.exitCode!==null||c.signalCode!==null)return resolve();c.once('exit',resolve);c.kill('SIGKILL');}));gateway.closeAllConnections();await Promise.all([...exits,new Promise(resolve=>gateway.close(resolve))]);}
 // Test-only handle is local to caller; not exposed through any HTTP route.
 return {snapshot,stop,workerPid:i=>slots[i]?.child?.pid??null};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const config=fleetConfig();const fleet=await startFleet({config});console.log('YORIMICHI local entry: http://127.0.0.1:'+config.gatewayPort+'/ | status: /status | per-shard cap '+config.sessions);
 for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>{fleet.stop().then(()=>process.exit(0),()=>process.exit(1));});
}
