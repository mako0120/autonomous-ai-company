import assert from 'node:assert/strict';
import {Chat,Wire} from './chat-client.mjs';
const scope='a'.repeat(48), state={phase:'matched',scope};
const tick=()=>new Promise(r=>setImmediate(r));
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
let checks=0;
const check=(actual,expected)=>{assert.deepEqual(actual,expected);checks++;};
for(let i=0;i<1000;i++){
  let view, wire, delayed=null, calls=[], hint, closed, phase='matched', seq=0, active=0, peak=0;
  const chat=new Chat((h,c)=>{hint=h;closed=c;return wire={connect:async()=>{},close:()=>{closed();},rpc:async(method,data)=>{
    active++;peak=Math.max(peak,active);calls.push(method);
    try {
      if(method==='sync'){if(phase==='idle')return {state:{phase:'idle'}};if(delayed)return await delayed.promise;return {state,messages:seq>data.after?[{seq,mine:false,text:'<script>あ</script>'}]:[],through:seq};}
      if(method==='send')seq++;
      return {state};
    }finally{active--;}
  }};},v=>view=v);
  await chat.start();await tick();check(view.phase,'matched');check(view.messages.length,0);
  seq=1;hint();for(let j=0;j<100;j++)hint();await tick();check(view.messages.length,1);check(view.messages[0].text,'<script>あ</script>');check(peak,1);check(calls.filter(x=>x==='sync').length,3);check(calls.filter(x=>x==='ack').length,1);check(calls.filter(x=>x==='read'||x==='status').length,0);
  delayed=deferred();hint();await tick();const before=calls.filter(x=>x==='ack').length;
  chat.exit();check(view.phase,'offline');check(view.messages,[]);
  delayed.resolve({state,messages:[{seq:2,mine:false,text:'late'}],through:2});await tick();check(view.messages,[]);check(calls.filter(x=>x==='ack').length,before);
  delayed=null;seq=0;await chat.start();await tick();check(view.messages,[]);check(view.phase,'matched');
  phase='idle';hint();await tick();check(view.phase,'offline');check(view.messages,[]);
}
// An uncertain send never triggers an automatic retry; invalid cursor closes.
let view, sent=0, corrupt=false, notify;
const chat=new Chat((h,c)=>{notify=h;return {connect:async()=>{},close:()=>c(),rpc:async method=>{
  if(method==='send'){sent++;throw new Error('unknown outcome');}
  if(method==='sync')return {state,messages:corrupt?[{seq:9,mine:true,text:'bad'}]:[],through:corrupt?9:0};
  return {state};
}};},v=>view=v);
await chat.start();await tick();check(await chat.send('test'),false);await tick();check(sent,1);corrupt=true;notify();await tick();check(view.phase,'offline');check(view.messages,[]);
// Protocol unit tests exercise actual parser against a fake EventTarget socket.
class FakeSocket extends EventTarget {
  readyState=0; sent=[];
  send(x){this.sent.push(x);}
  open(){this.readyState=1;this.dispatchEvent(new Event('open'));}
  frame(data){this.dispatchEvent(new MessageEvent('message',{data}));}
  close(){this.readyState=3;this.dispatchEvent(new Event('close'));}
}
const sock=new FakeSocket();let hints=0,closes=0;
const wire=new Wire(sock,()=>hints++,()=>closes++);
const connected=wire.connect();sock.open();await tick();check(JSON.parse(sock.sent[0]),{id:1,connect:{}});
sock.frame('{"id":1,"connect":{"client":"local"}}');await connected;
sock.frame('{}\n{"push":{"message":{"data":{"changed":true}}}}');check(hints,1);check(sock.sent.at(-1),'{}');
const rpc=wire.rpc('status');await assert.rejects(wire.rpc('status'));checks++;sock.frame('{"id":2,"rpc":{"data":{"state":{"phase":"idle"}}}}');check(await rpc,{state:{phase:'idle'}});
const bad=wire.rpc('status');sock.frame('{"id":999}');await assert.rejects(bad);checks++;check(closes,1);wire.close();check(closes,1);
console.log('CHAT_CLIENT_PASS checks='+checks+' lifecycle=1000');
