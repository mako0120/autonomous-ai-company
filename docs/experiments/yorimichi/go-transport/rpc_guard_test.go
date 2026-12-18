package main

import (
 "sync"
 "testing"
)

func TestParseRPCLimit(t *testing.T) {
 for _,tc:=range []struct{raw string;want int}{{"",256},{"1",1},{"256",256},{"4096",4096},{"0",0},{"4097",0},{"-1",0},{"01",0},{"+1",0},{" 1",0},{"abc",0}} {
  n,err:=parseRPCLimit(tc.raw)
  if n!=tc.want || (err!=nil)!=(tc.want==0) {t.Fatalf("%q => %d, %v",tc.raw,n,err)}
 }
}
func TestRPCGuardCapacityAndRelease(t *testing.T) {
 g,err:=newRPCGuard(2);if err!=nil{t.Fatal(err)}
 if !g.tryAcquire()||!g.tryAcquire()||g.tryAcquire(){t.Fatal("capacity violated")}
 active,peak,rejected:=g.snapshot()
 if active!=2||peak!=2||rejected!=1{t.Fatalf("snapshot %d %d %d",active,peak,rejected)}
 g.release()
 if !g.tryAcquire(){t.Fatal("released capacity not reused")}
 g.release();g.release()
 active,peak,rejected=g.snapshot()
 if active!=0||peak!=2||rejected!=1{t.Fatalf("final snapshot %d %d %d",active,peak,rejected)}
}
func TestRPCGuardConcurrentBurst(t *testing.T) {
 g,_:=newRPCGuard(8)
 const clients=1000
 start:=make(chan struct{})
 hold:=make(chan struct{})
 var wg sync.WaitGroup
 var attempts sync.WaitGroup
 wg.Add(clients)
 attempts.Add(clients)
 for i:=0;i<clients;i++ {go func(){
  defer wg.Done()
  <-start
  accepted:=g.tryAcquire()
  attempts.Done()
  if accepted{<-hold;g.release()}
 }()}
 close(start)
 // All 1000 attempts happen before any accepted operation is released.
 attempts.Wait()
 _,held,rejectedAtPeak:=g.snapshot()
 if held!=8||rejectedAtPeak!=clients-8{t.Fatalf("burst accepted %d rejected %d",held,rejectedAtPeak)}
 close(hold)
 wg.Wait()
 active,peak,rejected:=g.snapshot()
 if active!=0||peak>8||peak<1||rejected>clients{t.Fatalf("burst snapshot %d %d %d",active,peak,rejected)}
}
func TestRPCGuardInvalidLimit(t *testing.T) {
 for _,n:=range []int{0,-1,4097} {if _,err:=newRPCGuard(n);err==nil{t.Fatalf("accepted %d",n)}}
}
