// Offline deterministic arrival histogram: not a network or OS timing measurement.
export function arrivalHistogram({users=100000,intervalSeconds=10,gapMicroseconds=100,bucketMicroseconds=1000,jitterMicroseconds=5000,seed=1}={}) {
  for (const [name,n] of Object.entries({users,intervalSeconds,gapMicroseconds,bucketMicroseconds,jitterMicroseconds,seed})) {
    if(!Number.isSafeInteger(n)||n<0)throw new RangeError(name);
  }
  if(users<2||users%2||intervalSeconds===0||gapMicroseconds===0||bucketMicroseconds===0||users*gapMicroseconds!==intervalSeconds*1000000)throw new RangeError('invalid schedule');
  const period=intervalSeconds*1000000;
  if(period%bucketMicroseconds!==0||jitterMicroseconds>=period/2)throw new RangeError('invalid histogram');
  const bins=new Uint32Array(period/bucketMicroseconds);
  let moved=0;
  for(let i=0;i<users;i++) {
    // Stable integer hash for repeatable bounded jitter; NOT a statistical latency model.
    let x=(Math.imul(i+1,0x9e3779b1)^seed)>>>0;
    x^=x>>>16;x=Math.imul(x,0x85ebca6b)>>>0;x^=x>>>13;
    const delta=jitterMicroseconds===0?0:(x%(2*jitterMicroseconds+1))-jitterMicroseconds;
    const scheduled=i*gapMicroseconds;
    const arrival=((scheduled+delta)%period+period)%period;
    if(delta!==0)moved++;
    bins[Math.floor(arrival/bucketMicroseconds)]++;
  }
  const sorted=Array.from(bins).sort((a,b)=>a-b);
  const sum=bins.reduce((a,b)=>a+b,0);
  const percentile=p=>sorted[Math.ceil(p*sorted.length)-1];
  return {users,periodMicroseconds:period,bucketMicroseconds,buckets:bins.length,jitterMicroseconds,
    totalArrivals:sum,meanPerBucket:sum/bins.length,maxPerBucket:sorted.at(-1),p95PerBucket:percentile(.95),p99PerBucket:percentile(.99),moved,
    note:'Synthetic arrival distribution only; real socket scheduling, queueing, CPU, TLS and network delays unmeasured.'};
}
