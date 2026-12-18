// Offline deterministic worst-case admission/processing envelope. No sockets.
export function burstEnvelope({users=100000, windowMs=1, processingPerSecond=10000, maxQueue=20000, maxWaitMs=2000, duplicateFactor=1, reconnects=0}={}) {
  for (const [name,n] of Object.entries({users,windowMs,processingPerSecond,maxQueue,maxWaitMs,duplicateFactor,reconnects})) {
    if (!Number.isSafeInteger(n) || n<0) throw new RangeError(name);
  }
  if(users<2 || users%2 || !windowMs || !processingPerSecond || !duplicateFactor || !maxWaitMs) throw new RangeError('invalid workload');
  const attempted=BigInt(users)*BigInt(duplicateFactor)+BigInt(reconnects);
  if(attempted>BigInt(Number.MAX_SAFE_INTEGER))throw new RangeError('too many events');
  // Assume all attempts arrive at the same instant: strict upper burst bound.
  const capacityByWait=Math.floor(processingPerSecond*maxWaitMs/1000);
  const accepted=Math.min(Number(attempted),maxQueue,capacityByWait);
  const rejected=Number(attempted)-accepted;
  const drainMs=Math.ceil(accepted*1000/processingPerSecond);
  const unboundedDrainMs=Math.ceil(Number(attempted)*1000/processingPerSecond);
  return {users,windowMs,attempted:Number(attempted),accepted,rejected,drainMs,unboundedDrainMs,
    capacityByWait,maxQueue,processingPerSecond,
    note:'Worst-case simultaneous burst analytical queue envelope, not measured network throughput. Rejection requires explicit retry/backoff and idempotency.'};
}
export function requiredRate({users=100000,deadlineMs=1000}={}) {
  if(!Number.isSafeInteger(users)||users<2||users%2||!Number.isSafeInteger(deadlineMs)||deadlineMs<=0)throw new RangeError('invalid');
  return Math.ceil(users*1000/deadlineMs);
}
