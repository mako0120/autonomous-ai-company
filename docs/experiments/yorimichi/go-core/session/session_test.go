package session

import (
 "errors"
 "sync"
 "testing"
 "time"
)

func TestLifecycle1000(t *testing.T) {
 h,_:=New(4)
 now:=time.Now();h.now=func()time.Time{return now}
 call:=func(id,method string,q Request)Result{t.Helper();r,e:=h.Call(id,method,q);if e!=nil{t.Fatal(method,e)};return r}
 deny:=func(id,method string,q Request){t.Helper();if _,e:=h.Call(id,method,q);!errors.Is(e,ErrDenied){t.Fatal("expected denial",method,e)}}
 a,_:=h.Connect();b,_:=h.Connect();c,_:=h.Connect();d,_:=h.Connect()
 if _,e:=h.Connect();!errors.Is(e,ErrLimit){t.Fatal("capacity",e)}
 for i:=0;i<1000;i++ {
  now=now.Add(2*time.Second)
  waiting:=call(a,"join",Request{}).State.Scope
  ab:=call(b,"join",Request{}).State.Scope
  call(c,"join",Request{});cd:=call(d,"join",Request{}).State.Scope
  if waiting==ab||ab==cd||call(a,"status",Request{}).State.Scope!=ab{t.Fatal("scope")}
  deny(a,"leave",Request{Scope:waiting});deny(c,"read",Request{Scope:ab});deny(d,"send",Request{Scope:ab,Text:"attack"})
  call(a,"send",Request{Scope:ab,Text:"日本語"})
  if _,e:=h.Call(a,"send",Request{Scope:ab,Text:"fast"});!errors.Is(e,ErrRate){t.Fatal("rate",e)}
  deny(b,"ack",Request{Scope:ab,Through:1});deny(b,"read",Request{Scope:ab,After:1})
  result:=call(b,"read",Request{Scope:ab})
  if len(result.Messages)!=1||result.Messages[0].Text!="日本語"||result.Messages[0].Mine||result.Through!=1{t.Fatal("delivery")}
  call(b,"ack",Request{Scope:ab,Through:1})
  if r:=call(d,"read",Request{Scope:cd});len(r.Messages)!=0{t.Fatal("cross room leak")}
  call(a,"leave",Request{Scope:ab});deny(b,"read",Request{Scope:ab});deny(a,"send",Request{Scope:ab,Text:"stale"})
  if call(b,"status",Request{}).State.Phase!="idle"{t.Fatal("peer not cleared")}
  call(d,"leave",Request{Scope:cd})
  r,n,bytes:=h.engine.Stats();if r+n+bytes!=0||h.waiting.Len()!=0||len(h.free)!=2{t.Fatal("retained state")}
 }
 for _,id:=range []string{a,b,c,d}{if e:=h.Disconnect(id);e!=nil{t.Fatal(e)}}
 deny(a,"join",Request{})
}
func TestConcurrentDisconnect(t *testing.T) {
 h,_:=New(2000)
 var wg sync.WaitGroup
 for i:=0;i<2000;i++ {wg.Add(1);go func(){defer wg.Done();id,e:=h.Connect();if e!=nil{t.Error(e);return};if _,e=h.Call(id,"join",Request{});e!=nil{t.Error(e)};if e=h.Disconnect(id);e!=nil{t.Error(e)}}()}
 wg.Wait()
 r,n,b:=h.engine.Stats();if r+n+b+len(h.members)+h.waiting.Len()!=0||len(h.free)!=1000{t.Fatal("leak")}
}
func TestRPC(t *testing.T) {
 h,_:=New(2);id,_:=h.Connect()
 if _,err:=h.RPC(id,"join",[]byte("{"));!errors.Is(err,ErrDenied){t.Fatal(err)}
 if _,err:=h.RPC(id,"join",make([]byte,8193));!errors.Is(err,ErrDenied){t.Fatal(err)}
 if _,err:=h.RPC("unknown","status",nil);!errors.Is(err,ErrDenied){t.Fatal(err)}
 if _,err:=h.RPC(id,"status",nil);err!=nil{t.Fatal(err)}
}
