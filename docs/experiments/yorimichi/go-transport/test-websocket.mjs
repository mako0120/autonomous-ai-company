// Node 22+; real loopback WebSocket test. No npm packages or external network.
import assert from 'node:assert/strict';
const endpoint = 'ws://127.0.0.1:8796/connection/websocket';
const clients = [];
const sleep = ms => new Promise(r => setTimeout(r, ms));
let checks = 0;
function check(v) { assert.ok(v); checks++; }
class Peer {
  constructor() {
    this.ws = new WebSocket(endpoint);
    this.pending = new Map(); this.seq = 0; this.notices = 0;
    clients.push(this);
    this.ws.addEventListener('message', ({data}) => {
      for (const line of String(data).split('\n').filter(Boolean)) {
        const reply = JSON.parse(line);
        if (Object.keys(reply).length === 0) { this.ws.send('{}'); continue; }
        if (reply.push?.message?.data?.changed === true) { this.notices++; continue; }
        const item = this.pending.get(reply.id);
        if (!item) continue;
        this.pending.delete(reply.id); clearTimeout(item.timer);
        if (reply.error) item.reject(new Error('protocol:' + reply.error.code));
        else item.resolve(reply);
      }
    });
    this.ws.addEventListener('close', () => {
      for (const item of this.pending.values()) { clearTimeout(item.timer); item.reject(new Error('closed')); }
      this.pending.clear();
    });
  }
  async open() {
    await new Promise((resolve,reject) => {
      const timer = setTimeout(() => reject(new Error('open timeout')),5000);
      this.ws.addEventListener('open', () => {clearTimeout(timer);resolve();},{once:true});
      this.ws.addEventListener('error', () => {clearTimeout(timer);reject(new Error('websocket error'));},{once:true});
    });
    check(Boolean((await this.command({connect:{}})).connect));
  }
  command(body) {
    const id = ++this.seq;
    return new Promise((resolve,reject) => {
      const timer=setTimeout(()=>{this.pending.delete(id);reject(new Error('command timeout'));},5000);
      this.pending.set(id,{resolve,reject,timer});
      try { this.ws.send(JSON.stringify({id,...body})); }
      catch(e) {clearTimeout(timer);this.pending.delete(id);reject(e);}
    });
  }
  async rpc(method,data={}) { return (await this.command({rpc:{method,data}})).rpc.data; }
  close() { if(this.ws.readyState<2)this.ws.close(); }
}
async function until(fn) {
  for(let i=0;i<100;i++) { if(fn())return; await sleep(50); }
  throw new Error('notice timeout');
}
async function denied(promise) { await assert.rejects(promise,/protocol:103/); checks++; }
try {
  const health=await fetch('http://127.0.0.1:8796/health',{signal:AbortSignal.timeout(5000)});
  check(health.ok && await health.text()==='yorimichi-local-v1');
  const [a,b,c,d]=Array.from({length:4},()=>new Peer());
  await Promise.all([a,b,c,d].map(p=>p.open()));
  const old=(await a.rpc('join')).state.scope;
  const ab=(await b.rpc('join')).state.scope;
  await c.rpc('join'); const cd=(await d.rpc('join')).state.scope;
  check(old!==ab && cd!==ab && (await a.rpc('status')).state.scope===ab);
  await denied(a.rpc('leave',{scope:old}));
  await denied(c.rpc('read',{scope:ab}));
  await denied(c.rpc('send',{scope:ab,text:'forged'}));
  await denied(a.command({subscribe:{channel:'other'}}));
  await denied(a.command({publish:{channel:'other',data:{text:'forged'}}}));
  // Match hints must arrive before testing a separate send hint.
  await until(()=>a.notices>=1 && b.notices>=1 && c.notices>=1 && d.notices>=1);
  await sleep(300);
  const before=[a,b,c,d].map(p=>p.notices);
  await a.rpc('send',{scope:ab,text:'日本語テスト'});
  await until(()=>a.notices>before[0] && b.notices>before[1]);
  await sleep(200);
  check(c.notices===before[2] && d.notices===before[3]);
  await denied(b.rpc('ack',{scope:ab,through:1}));
  await denied(b.rpc('read',{scope:ab,after:1}));
  const message=await b.rpc('read',{scope:ab});
  check(message.messages.length===1 && message.messages[0].text==='日本語テスト' && !message.messages[0].mine && message.through===1);
  await b.rpc('ack',{scope:ab,through:1});
  check(!(await d.rpc('read',{scope:cd})).messages?.length);
  // Atomic status + read cannot use a supplied scope to select another room.
  const snapshot=await b.rpc('sync',{scope:cd,after:999});
  check(snapshot.state.scope===ab && snapshot.reset===true && snapshot.through===1 && snapshot.messages.length===1 && snapshot.messages[0].text==='日本語テスト');
  const delta=await b.rpc('sync',{scope:ab,after:1});
  check(delta.state.scope===ab && !delta.reset && !delta.messages?.length && delta.through===1);
  await denied(b.rpc('sync',{scope:ab,after:2}));
  await a.rpc('leave',{scope:ab});
  await denied(b.rpc('read',{scope:ab}));
  const ended=await b.rpc('sync',{scope:ab,after:1});
  check(ended.state.phase==='idle' && !ended.messages?.length && !ended.through);
  const beforeClose=d.notices;
  c.close();
  await until(()=>d.notices>beforeClose);
  let cleared=false;
  for(let i=0;i<20;i++) { if((await d.rpc('status')).state.phase==='idle'){cleared=true;break;} await sleep(100); }
  check(cleared);
  await denied(d.rpc('read',{scope:cd}));
  await sleep(1600);
  await a.rpc('join');const fresh=(await b.rpc('join')).state.scope;
  check(fresh!==ab);
  await denied(a.rpc('leave',{scope:ab}));
  check(!(await b.rpc('read',{scope:fresh})).messages?.length);
  await a.rpc('leave',{scope:fresh});
  console.log('YORIMICHI_WEBSOCKET_PASS checks='+checks);
} finally { for (const peer of clients)peer.close(); }
