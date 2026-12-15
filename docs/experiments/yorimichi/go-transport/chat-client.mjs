// Local prototype. No storage, auto-reconnect, or automatic send retries.
export class Wire {
  constructor(socket, changed, closed) {
    this.socket = socket; this.seq = 0; this.pending = null; this.dead = false;
    this.ready = new Promise((resolve,reject) => {
      this.openReject = reject;
      socket.addEventListener('open', resolve, {once:true});
    });
    this.ready.catch(()=>{});
    this.timer = setTimeout(()=>this.close(),5000);
    const finish = () => { if (this.dead) return; this.dead=true; clearTimeout(this.timer);
      this.openReject(new Error('closed')); if(this.pending) {clearTimeout(this.pending.timer);this.pending.reject(new Error('closed'));this.pending=null;} closed(); };
    this.finish = finish;
    socket.addEventListener('close',finish);
    socket.addEventListener('error',()=>this.close());
    socket.addEventListener('message',({data})=>{
      if(this.dead)return;
      try {
        if(typeof data!=='string'||data.length>65536)throw new Error('frame');
        for(const line of data.split('\n').filter(Boolean)) {
          const r=JSON.parse(line);
          if(Object.keys(r).length===0){socket.send('{}');continue;}
          if(r.push?.message?.data?.changed===true){changed();continue;}
          if(!this.pending||r.id!==this.pending.id)throw new Error('unexpected reply');
          const p=this.pending;this.pending=null;clearTimeout(p.timer);
          if(r.error)p.reject(new Error('rejected'));else p.resolve(r);
        }
      } catch {this.close();}
    });
  }
  async connect(){await this.ready;clearTimeout(this.timer);if(!(await this.command({connect:{}})).connect){this.close();throw new Error('connect');}}
  command(body){
    if(this.dead||this.pending||this.socket.readyState!==1)return Promise.reject(new Error('unavailable'));
    const id=++this.seq;
    return new Promise((resolve,reject)=>{
      this.pending={id,resolve,reject,timer:setTimeout(()=>this.close(),5000)};
      try{this.socket.send(JSON.stringify({id,...body}));}catch{this.close();}
    });
  }
  async rpc(method,data={}){return (await this.command({rpc:{method,data}})).rpc.data;}
  close(){this.finish();try{this.socket.close();}catch{}}
}
export class Chat {
  constructor(factory, render) {
    this.factory=factory;this.render=render;this.epoch=0;this.wire=null;this.busy=false;this.dirty=false;
    this.state={phase:'offline'};this.messages=[];this.through=0;this.error='';
  }
  view(){this.render({phase:this.state.phase,messages:this.messages.slice(),busy:this.busy,error:this.error});}
  reset(phase){this.state={phase};this.messages=[];this.through=0;}
  exit(){const old=this.wire;this.epoch++;this.wire=null;this.busy=false;this.dirty=false;this.error='';this.reset('offline');this.view();old?.close();}
  fail(epoch){if(epoch!==this.epoch)return;this.exit();this.error='接続が終了しました。もう一度開始してください。';this.view();}
  async start(){
    if(this.wire||this.busy)return;
    const epoch=++this.epoch;this.busy=true;this.error='';this.reset('connecting');this.view();
    try {
      const w=this.factory(()=>this.hint(epoch),()=>this.fail(epoch));this.wire=w;
      await w.connect();if(epoch!==this.epoch)return;
      await w.rpc('join');if(epoch!==this.epoch)return;
      this.dirty=true;
    }catch{this.fail(epoch);}finally{this.finish(epoch);}
  }
  finish(epoch){if(epoch!==this.epoch)return;this.busy=false;this.view();if(this.dirty)void this.sync(epoch);}
  hint(epoch=this.epoch){if(epoch!==this.epoch||!this.wire)return;this.dirty=true;if(!this.busy)void this.sync(epoch);}
  async sync(epoch){
    if(epoch!==this.epoch||this.busy||!this.wire)return;
    this.busy=true;this.dirty=false;
    const w=this.wire;
    try {
      const {state}=await w.rpc('status');if(epoch!==this.epoch)return;
      if(!['idle','waiting','matched'].includes(state?.phase)|| (state.phase!=='idle'&&!/^[a-f0-9]{48}$/.test(state.scope)))throw new Error('state');
      if(state.phase==='idle'){this.exit();return;}
      if(state.scope!==this.state.scope)this.reset(state.phase);
      this.state=state;
      if(state.phase!=='matched')return;
      let result;
      try{result=await w.rpc('read',{scope:state.scope,after:this.through});}catch{if(epoch===this.epoch)this.exit();return;}
      if(epoch!==this.epoch)return;
      const incoming=result.messages??[], through=result.through??0;
      if(result.state?.scope!==state.scope||result.state?.phase!=='matched'||!Array.isArray(incoming)||incoming.length>21||!Number.isSafeInteger(through)||through<0||through<this.through)throw new Error('history');
      let seq=result.reset?(incoming[0]?.seq??1)-1:this.through;
      for(const m of incoming){if(!Number.isSafeInteger(m.seq)||m.seq!==++seq||typeof m.mine!=='boolean'||typeof m.text!=='string'||[...m.text].length>500)throw new Error('message');}
      if(seq!==through)throw new Error('cursor');
      this.messages=[...(result.reset?[]:this.messages),...incoming].slice(-200);this.through=through;this.view();
      if(through)await w.rpc('ack',{scope:state.scope,through});
    }catch{this.fail(epoch);}finally{this.finish(epoch);}
  }
  async send(text){
    if(this.busy||this.state.phase!=='matched'||!this.wire||!text.trim()||[...text].length>500)return false;
    const epoch=this.epoch,w=this.wire;this.busy=true;this.error='';this.view();
    try{await w.rpc('send',{scope:this.state.scope,text});if(epoch!==this.epoch)return false;this.dirty=true;return true;}
    catch{if(epoch===this.epoch){this.error='送信を確認できませんでした。自動再送はしません。';this.dirty=true;}return false;}
    finally{this.finish(epoch);}
  }
}
