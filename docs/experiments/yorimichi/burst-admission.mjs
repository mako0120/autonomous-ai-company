// Pure, deterministic capacity model. No sockets, external targets, or timers.
// A slot is one completed message operation; this is NOT proof of delivery.
export function simulateAdmission({arrivals, ratePerSecond=10000, maxQueued=20000, maxWaitMs=2000}) {
  if (!Array.isArray(arrivals) || !Number.isSafeInteger(ratePerSecond) || ratePerSecond < 1 ||
      !Number.isSafeInteger(maxQueued) || maxQueued < 1 ||
      !Number.isFinite(maxWaitMs) || maxWaitMs < 0) throw new RangeError('invalid configuration');
  let previous=-Infinity, nextAvailable=0, head=0, admitted=0, rejectedCapacity=0, rejectedDeadline=0;
  let maxBacklog=0, maxWaitObservedMs=0;
  // Pending completion times are tracked only for bounded, accepted work.
  const completions=[];
  const serviceMs=1000/ratePerSecond;
  for (const arrival of arrivals) {
    if (!Number.isFinite(arrival) || arrival < 0 || arrival < previous) throw new RangeError('arrivals must be nonnegative, finite, sorted milliseconds');
    previous=arrival;
    while (head < completions.length && completions[head] <= arrival) head++;
    // Compact occasionally; never retain all historical completions for long runs.
    if (head > 4096 && head * 2 >= completions.length) { completions.splice(0,head); head=0; }
    const backlog=completions.length-head;
    if (backlog >= maxQueued) { rejectedCapacity++; continue; }
    const finish=Math.max(arrival,nextAvailable)+serviceMs;
    const wait=finish-arrival;
    if (wait > maxWaitMs + 1e-9) { rejectedDeadline++; continue; }
    completions.push(finish);
    nextAvailable=finish;
    admitted++;
    if (backlog+1 > maxBacklog) maxBacklog=backlog+1;
    if (wait > maxWaitObservedMs) maxWaitObservedMs=wait;
  }
  return {attempted:arrivals.length,admitted,rejectedCapacity,rejectedDeadline,
    maxBacklog,maxWaitObservedMs:Number(maxWaitObservedMs.toFixed(6)),
    lastCompletionMs:admitted ? Number(nextAvailable.toFixed(6)) : null};
}
export function* simultaneous(count) {
  if (!Number.isSafeInteger(count) || count < 0) throw new RangeError('count');
  for(let i=0;i<count;i++) yield 0;
}
export function* staggered(count, spacingMs) {
  if (!Number.isSafeInteger(count) || count < 0 || !Number.isFinite(spacingMs) || spacingMs < 0) throw new RangeError('schedule');
  for(let i=0;i<count;i++) yield i*spacingMs;
}
