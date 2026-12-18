// Loopback reference: authenticated SSE invalidations, not message transport.
export function createPush({status, heartbeatMs=10000, maxStreams=50}={}) {
 const streams=new Map();
 let stopped=false;
 function remove(token,entry){if(streams.get(token)===entry)streams.delete(token);}
 function close(token,entry){remove(token,entry);if(!entry.res.destroyed&&!entry.res.writableEnded)entry.res.end();}
 function emit(token,entry,event,data){
  if(entry.res.destroyed||entry.res.writableEnded){remove(token,entry);return false;}
  try{if(!entry.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)){close(token,entry);return false;}return true;}catch{close(token,entry);return false;}
 }
 function attach(token,res){
  if(stopped||!token||(!streams.has(token)&&streams.size>=maxStreams))return false;
  const snapshot=status(token);if(!snapshot||snapshot.error)return false;
  const old=streams.get(token);if(old)close(token,old);
  const entry={res};streams.set(token,entry);
  res.on('close',()=>remove(token,entry));res.on('error',()=>remove(token,entry));
  res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-store, no-transform','X-Content-Type-Options':'nosniff','X-Accel-Buffering':'no'});
  emit(token,entry,'change',{});return true;
 }
 function notify(tokens){for(const token of new Set(tokens)){const entry=streams.get(token);if(entry)emit(token,entry,'change',{});}}
 function heartbeat(){for(const [token,entry] of streams){let snapshot;try{snapshot=status(token);}catch{close(token,entry);continue;}if(!snapshot||snapshot.error){emit(token,entry,'expired',{});close(token,entry);continue;}emit(token,entry,'presence',{onlineSessions:snapshot.onlineSessions});}}
 const timer=setInterval(heartbeat,heartbeatMs);timer.unref?.();
 function stop(){stopped=true;clearInterval(timer);for(const [token,entry] of streams)close(token,entry);}
 return {attach,notify,heartbeat,stop,size:()=>streams.size};
}
