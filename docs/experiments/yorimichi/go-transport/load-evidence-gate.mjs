// Deterministic post-run evidence gate. Not a substitute for real socket testing.
export function assessLoad(result,{maxRpcP99Ms=1000,maxRoundP99Ms=10000,maxLatenessMs=1000}={}) {
 const failures=[];
 const positive=(x)=>typeof x==='number'&&Number.isFinite(x)&&x>=0;
 const integer=(x)=>Number.isSafeInteger(x)&&x>=0;
 const nearestRank=(values,p)=>[...values].sort((a,b)=>a-b)[Math.max(0,Math.ceil(p*values.length)-1)];
 if(!result||!Number.isSafeInteger(result.users)||result.users<4||result.users>5000||result.users%2)failures.push('invalid user count');
 if(!result||!Number.isSafeInteger(result.rooms)||result.rooms*2!==result.users)failures.push('invalid room count');
 if(!result||!integer(result.sends)||result.sends<1||!integer(result.reads)||!integer(result.acks)||result.reads!==result.sends||result.acks!==result.sends||result.sends%result.users!==0)failures.push('incomplete message lifecycle');
 if(!result||!Array.isArray(result.roundMs)||result.roundMs.length===0||result.roundMs.length!==result.sends/result.users||!result.roundMs.every(positive))failures.push('missing round samples');
 else if(result.roundP50Ms!==nearestRank(result.roundMs,.5)||result.roundP95Ms!==nearestRank(result.roundMs,.95)||result.roundP99Ms!==nearestRank(result.roundMs,.99))failures.push('round percentiles disagree with samples');
 for(const key of ['admissionMs','elapsedMs','roundP50Ms','roundP95Ms','roundP99Ms','maxScheduleLatenessMs']){
  if(!positive(result?.[key]))failures.push('invalid '+key);
 }
 // All timings are measured against the same monotonic clock by the load harness.
 if(positive(result?.elapsedMs)&&positive(result?.admissionMs)&&result.elapsedMs<result.admissionMs)failures.push('elapsed time shorter than admission');
 if(Array.isArray(result?.roundMs)&&result.roundMs.every(positive)&&positive(result?.elapsedMs)&&result.roundMs.some(ms=>ms>result.elapsedMs))failures.push('round duration exceeds total elapsed time');
 if(!positive(maxRpcP99Ms)||!positive(maxRoundP99Ms)||!positive(maxLatenessMs))throw new RangeError('invalid thresholds');
 if(result?.roundP50Ms>result?.roundP95Ms||result?.roundP95Ms>result?.roundP99Ms)failures.push('round percentile ordering invalid');
 if(result?.roundP99Ms>maxRoundP99Ms)failures.push('round p99 threshold exceeded');
 if(result?.maxScheduleLatenessMs>maxLatenessMs)failures.push('schedule lateness threshold exceeded');
 for(const method of ['send','read','ack']){
  const v=result?.rpcLatencyMs?.[method];
  if(!v||!integer(v.count)||v.count!==result.sends||!positive(v.p50)||!positive(v.p95)||!positive(v.p99)||!integer(v.overflow)||v.overflow>v.count||v.precisionMs!==1||v.p50>v.p95||v.p95>v.p99){
   failures.push('invalid '+method+' latency evidence');continue;
  }
  if(v.overflow>0)failures.push(method+' latency overflow');
  if(v.p99>maxRpcP99Ms)failures.push(method+' p99 threshold exceeded');
 }
 return {pass:failures.length===0,failures,users:result?.users??null,rounds:result?.roundMs?.length??null,thresholds:{maxRpcP99Ms,maxRoundP99Ms,maxLatenessMs}};
}
