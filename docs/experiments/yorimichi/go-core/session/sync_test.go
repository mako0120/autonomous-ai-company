package session

import (
 "errors"
 "testing"
 "time"
)

func TestAtomicSync1000(t *testing.T) {
 h,_:=New(4);now:=time.Now();h.now=func()time.Time{return now}
 ids:=make([]string,4);for i:=range ids {var e error;ids[i],e=h.Connect();if e!=nil{t.Fatal(e)}}
 call:=func(i int,method string,q Request)Result{t.Helper();r,e:=h.Call(ids[i],method,q);if e!=nil{t.Fatal(method,e)};return r}
 for i:=0;i<1000;i++ {
  now=now.Add(2*time.Second)
  a:=call(0,"join",Request{}).State.Scope
  idle:=call(2,"sync",Request{Scope:a,After:99});if idle.State.Phase!="idle"||len(idle.Messages)!=0{t.Fatal("idle leaked")}
  waiting:=call(0,"sync",Request{});if waiting.State.Phase!="waiting"||len(waiting.Messages)!=0{t.Fatal("waiting")}
  ab:=call(1,"join",Request{}).State.Scope
  call(2,"join",Request{});cd:=call(3,"join",Request{}).State.Scope
  call(0,"send",Request{Scope:ab,Text:"own room"});call(2,"send",Request{Scope:cd,Text:"other room"})
  r:=call(1,"sync",Request{Scope:a,After:99});if !r.Reset||r.State.Scope!=ab||r.Through!=1||len(r.Messages)!=1||r.Messages[0].Text!="own room"{t.Fatal("stale scope",r)}
  if _,e:=h.Call(ids[1],"sync",Request{Scope:ab,After:2});!errors.Is(e,ErrDenied){t.Fatal("future cursor",e)}
  call(1,"ack",Request{Scope:ab,Through:1})
  r=call(1,"sync",Request{Scope:ab,After:1});if r.Reset||len(r.Messages)!=0||r.Through!=1{t.Fatal("empty delta",r)}
  r=call(3,"sync",Request{Scope:ab,After:1});if !r.Reset||r.State.Scope!=cd||len(r.Messages)!=1||r.Messages[0].Text!="other room"{t.Fatal("cross room",r)}
  call(0,"leave",Request{Scope:ab});r=call(1,"sync",Request{Scope:ab,After:1});if r.State.Phase!="idle"||len(r.Messages)!=0||r.Through!=0{t.Fatal("exit",r)}
  call(2,"leave",Request{Scope:cd});rooms,n,b:=h.engine.Stats();if rooms+n+b!=0{t.Fatal("retained")}
 }
}
