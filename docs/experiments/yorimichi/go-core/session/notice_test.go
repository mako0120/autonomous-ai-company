package session

import (
 "errors"
 "testing"
 "time"
)

func TestNotice1000(t *testing.T) {
 h,_:=New(4)
 now:=time.Now();h.now=func()time.Time{return now}
 ids:=make([]string,4);streams:=make([]<-chan struct{},4)
 for i:=range ids {var e error;ids[i],e=h.Connect();if e!=nil{t.Fatal(e)};streams[i],e=h.Watch(ids[i]);if e!=nil{t.Fatal(e)}}
 call:=func(i int,method string,q Request)Result{t.Helper();r,e:=h.Call(ids[i],method,q);if e!=nil{t.Fatal(e)};return r}
 notice:=func(i int){t.Helper();select{case _,ok:=<-streams[i]:if !ok{t.Fatal("closed")};default:t.Fatal("missing hint",i)}}
 quiet:=func(i int){t.Helper();select{case <-streams[i]:t.Fatal("unexpected hint",i);default:}}
 for k:=0;k<1000;k++ {
  now=now.Add(2*time.Second)
  old:=call(0,"join",Request{}).State.Scope;notice(0)
  ab:=call(1,"join",Request{}).State.Scope;notice(0);notice(1)
  call(2,"join",Request{});notice(2)
  cd:=call(3,"join",Request{}).State.Scope;notice(2);notice(3)
  for j:=0;j<20;j++ {
   now=now.Add(time.Second)
   call(0,"send",Request{Scope:ab,Text:"あ"})
   r:=call(1,"read",Request{Scope:ab,After:uint64(j)});if len(r.Messages)!=1{t.Fatal("missing text")}
   call(1,"ack",Request{Scope:ab,Through:r.Through})
  }
  // No reader consumed hints while 20 messages arrived.
  notice(0);notice(1);quiet(0);quiet(1);quiet(2);quiet(3)
  if _,e:=h.Call(ids[0],"leave",Request{Scope:old});!errors.Is(e,ErrDenied){t.Fatal(e)}
  quiet(0);quiet(1)
  call(0,"leave",Request{Scope:ab});notice(0);notice(1);quiet(2);quiet(3)
  call(3,"leave",Request{Scope:cd});notice(2);notice(3)
  r,n,b:=h.engine.Stats();if r+n+b!=0{t.Fatal("leak")}
 }
 for i,id:=range ids {if e:=h.Disconnect(id);e!=nil{t.Fatal(e)};for range streams[i]{};if _,e:=h.Watch(id);!errors.Is(e,ErrDenied){t.Fatal(e)}}
}

func TestNoticeDisconnectPeer(t *testing.T) {
 h,_:=New(2);a,_:=h.Connect();b,_:=h.Connect();na,_:=h.Watch(a);nb,_:=h.Watch(b)
 h.Call(a,"join",Request{});h.Call(b,"join",Request{});<-na;<-nb
 if e:=h.Disconnect(a);e!=nil{t.Fatal(e)}
 for range na{}
 select{case <-nb:default:t.Fatal("no exit hint")}
 r,e:=h.Call(b,"status",Request{});if e!=nil||r.State.Phase!="idle"{t.Fatal(r,e)}
 if e=h.Disconnect(b);e!=nil{t.Fatal(e)};for range nb{}
}
