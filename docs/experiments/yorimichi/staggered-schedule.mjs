// Pure deterministic schedule. Integer microseconds avoid floating-point drift.
// Not a real-time timer or a WebSocket benchmark.
export function staggeredSchedule({users=100000, pairs=10, intervalSeconds=10, gapMicroseconds=100, durationSeconds=10800}={}) {
  for (const [name,value] of Object.entries({users,pairs,intervalSeconds,gapMicroseconds,durationSeconds})) {
    if (!Number.isSafeInteger(value) || value<=0) throw new RangeError(`${name} must be a positive safe integer`);
  }
  if(users%2 || pairs*2>users) throw new RangeError('users must be even and pairs must fit');
  const periodUs=BigInt(intervalSeconds)*1000000n;
  const gapUs=BigInt(gapMicroseconds);
  if(BigInt(users)*gapUs!==periodUs) throw new RangeError('uniform staggering of all users must fill one period exactly');
  if(durationSeconds%intervalSeconds) throw new RangeError('duration must be divisible by interval');
  const rounds=BigInt(durationSeconds/intervalSeconds);
  const messages=BigInt(users)*rounds;
  const firstPairs=Array.from({length:pairs},(_,pair)=>({pair:pair+1,users:[2*pair,2*pair+1].map(index=>({user:index+1,offsetMicroseconds:(BigInt(index)*gapUs).toString()}))}));
  const offsetOf=userIndex=>{
    if(!Number.isSafeInteger(userIndex)||userIndex<0||userIndex>=users)throw new RangeError('user index');
    return BigInt(userIndex)*gapUs;
  };
  const eventAt=(userIndex,roundIndex)=>{
    if(!Number.isSafeInteger(roundIndex)||roundIndex<0||BigInt(roundIndex)>=rounds)throw new RangeError('round index');
    return (BigInt(roundIndex)*periodUs+offsetOf(userIndex)).toString();
  };
  return {users,pairs,intervalSeconds,gapMicroseconds,durationSeconds,rounds:rounds.toString(),messages:messages.toString(),eventsPerSecond:(BigInt(users)/BigInt(intervalSeconds)).toString(),firstPairs,offsetOf,eventAt,note:'Analytical ideal schedule only. 100 microsecond real-time timer precision is NOT guaranteed by Node.js, OS or networks.'};
}
