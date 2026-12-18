package session

import (
 "sync"
 "testing"
)

func TestSnapshotLifecycleAndPrivacy(t *testing.T) {
 h,err:=New(4);if err!=nil{t.Fatal(err)}
 check:=func(connected,waiting,matched,pairs,idle int){
  t.Helper()
  s:=h.Snapshot()
  if s.Connected!=connected||s.Waiting!=waiting||s.MatchedUsers!=matched||s.ActivePairs!=pairs||s.Idle!=idle||s.Capacity!=4 {
   t.Fatalf("unexpected snapshot: %+v",s)
  }
 }
 check(0,0,0,0,0)
 a,_:=h.Connect();b,_:=h.Connect()
 check(2,0,0,0,2)
 if _,err:=h.Call(a,"join",Request{});err!=nil{t.Fatal(err)}
 check(2,1,0,0,1)
 if _,err:=h.Call(b,"join",Request{});err!=nil{t.Fatal(err)}
 check(2,0,2,1,0)
 if err:=h.Disconnect(a);err!=nil{t.Fatal(err)}
 check(1,0,0,0,1)
 if err:=h.Disconnect(b);err!=nil{t.Fatal(err)}
 check(0,0,0,0,0)
}
func TestSnapshotConcurrent(t *testing.T) {
 h,err:=New(100);if err!=nil{t.Fatal(err)}
 var wg sync.WaitGroup
 for i:=0;i<100;i++ {
  wg.Add(1)
  go func(){
   defer wg.Done()
   id,err:=h.Connect();if err!=nil{t.Error(err);return}
   if _,err:=h.Call(id,"join",Request{});err!=nil{t.Error(err)}
   s:=h.Snapshot()
   if s.Connected<0||s.Connected>100||s.Waiting<0||s.Waiting>s.Connected||s.MatchedUsers%2!=0||s.Connected!=s.Idle+s.Waiting+s.MatchedUsers {
    t.Errorf("inconsistent snapshot %+v",s)
   }
   if err:=h.Disconnect(id);err!=nil{t.Error(err)}
  }()
 }
 wg.Wait()
 if s:=h.Snapshot();s.Connected!=0||s.Waiting!=0||s.ActivePairs!=0 {t.Fatalf("leaked %+v",s)}
}
