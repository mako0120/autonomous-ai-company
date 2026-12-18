import {Wire,Chat} from './chat-client.mjs';
const el=id=>document.getElementById(id);
const labels={offline:'接続していません',connecting:'接続中',waiting:'相手を探しています',matched:'匿名の相手と会話中'};
let lastMessages=[], lastPhase='offline';
const chat=new Chat((changed,closed)=>new Wire(new WebSocket('ws://'+location.host+'/connection/websocket'),changed,closed),v=>{
  el('phase').textContent=labels[v.phase]??'接続状態を確認中';el('error').textContent=v.error;
  el('start').disabled=v.phase!=='offline'||v.busy;el('exit').disabled=v.phase==='offline';
  el('draft').disabled=v.phase!=='matched';el('send').disabled=v.phase!=='matched'||v.busy;
  if(v.phase==='offline'&&lastPhase!=='offline')el('draft').value='';lastPhase=v.phase;
  if(lastMessages.length!==v.messages.length||lastMessages.some((m,i)=>m!==v.messages[i])){
    const nodes=v.messages.map(m=>{const p=document.createElement('p');p.className='bubble'+(m.mine?' mine':'');p.textContent=m.text;return p;});
    el('history').replaceChildren(...nodes);el('history').scrollTop=el('history').scrollHeight;lastMessages=v.messages;
  }
});
el('start').onclick=()=>void chat.start();el('exit').onclick=()=>chat.exit();
el('form').onsubmit=async e=>{e.preventDefault();const draft=el('draft'),text=draft.value,epoch=chat.epoch;if(await chat.send(text)&&epoch===chat.epoch&&draft.value===text)draft.value='';};
setInterval(()=>chat.hint(),30000);window.addEventListener('pagehide',()=>chat.exit());chat.view();
