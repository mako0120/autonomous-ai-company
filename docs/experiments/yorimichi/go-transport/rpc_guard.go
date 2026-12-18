package main

import (
 "fmt"
 "strconv"
 "sync/atomic"
)

// rpcGuard bounds concurrent RPC execution. Rejected calls are not queued,
// retried, or reported as delivered. This protects local experiments only.
type rpcGuard struct {
 slots chan struct{}
 active atomic.Int64
 rejected atomic.Uint64
 peak atomic.Int64
}

func newRPCGuard(limit int) (*rpcGuard,error) {
 if limit<1 || limit>4096 {return nil,fmt.Errorf("RPC limit must be 1..4096")}
 return &rpcGuard{slots:make(chan struct{},limit)},nil
}
func parseRPCLimit(raw string) (int,error) {
 if raw=="" {return 256,nil}
 n,err:=strconv.Atoi(raw)
 if err!=nil || strconv.Itoa(n)!=raw {return 0,fmt.Errorf("YORIMICHI_RPC_INFLIGHT must be 1..4096")}
 if n<1 || n>4096 {return 0,fmt.Errorf("YORIMICHI_RPC_INFLIGHT must be 1..4096")}
 return n,nil
}
func (g *rpcGuard) tryAcquire() bool {
 select {
 case g.slots<-struct{}{}:
  n:=g.active.Add(1)
  for {p:=g.peak.Load();if n<=p || g.peak.CompareAndSwap(p,n) {break}}
  return true
 default:
  g.rejected.Add(1)
  return false
 }
}
func (g *rpcGuard) release() {
 <-g.slots
 g.active.Add(-1)
}
func (g *rpcGuard) snapshot() (active,peak int64,rejected uint64) {
 return g.active.Load(),g.peak.Load(),g.rejected.Load()
}
