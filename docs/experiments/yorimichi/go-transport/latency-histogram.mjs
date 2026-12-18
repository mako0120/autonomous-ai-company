// Constant-memory histogram for long-running local WebSocket load tests.
// Millisecond buckets 0..59999, with a separate >=60000ms overflow bucket.
// Quantiles are rounded to 1ms; overflow quantiles are reported as >=60000.
export class LatencyHistogram {
  constructor() {this.buckets=new Uint32Array(60001);this.count=0;this.overflow=0;}
  record(ms) {
    if(!Number.isFinite(ms)||ms<0)throw new RangeError('invalid latency');
    // The overflow boundary uses the unrounded observation; 59999.9ms is not >=60s.
    const overflow=ms>=60000;
    const bucket=overflow?60000:Math.min(59999,Math.round(ms));
    if(this.buckets[bucket]===0xffffffff)throw new RangeError('bucket counter overflow');
    this.buckets[bucket]++;this.count++;
    if(overflow)this.overflow++;
  }
  percentile(p) {
    if(this.count===0||!Number.isFinite(p)||p<0||p>1)throw new RangeError('invalid percentile');
    const rank=Math.max(1,Math.ceil(p*this.count));
    let cumulative=0;
    for(let i=0;i<this.buckets.length;i++){cumulative+=this.buckets[i];if(cumulative>=rank)return i;}
    throw new Error('histogram inconsistent');
  }
  summary(){return {count:this.count,p50:this.percentile(.5),p95:this.percentile(.95),p99:this.percentile(.99),overflow:this.overflow,precisionMs:1};}
}
