package routing

import (
 "context"
 "net/http"
 "net/http/httptest"
 "testing"
 "time"
)

func TestRelayNeverFollowsRedirectWithSecret(t *testing.T){
 leaked:=false
 target:=httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter,r *http.Request){
  if r.Header.Get("X-Gateway-Key")!=""{leaked=true}
  w.WriteHeader(http.StatusNoContent)
 }))
 defer target.Close()
 redirect:=httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter,r *http.Request){
  http.Redirect(w,r,target.URL,http.StatusTemporaryRedirect)
 }))
 defer redirect.Close()
 shared:=&http.Client{Timeout:30*time.Second}
 c:=RelayClient{BaseURL:redirect.URL,Gateway:"gateway",Key:"top-secret",HTTP:shared}
 if err:=c.Send(context.Background(),"session",1,"test");err==nil{t.Fatal("redirect accepted")}
 if leaked{t.Fatal("gateway key leaked to redirect target")}
 if shared.Timeout!=30*time.Second||shared.CheckRedirect!=nil{t.Fatal("shared client mutated")}
}
func TestRelayRejectsSameHostRedirect(t *testing.T){
 count:=0
 server:=httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter,r *http.Request){
  count++
  http.Redirect(w,r,"/internal/send",http.StatusTemporaryRedirect)
 }))
 defer server.Close()
 c:=RelayClient{BaseURL:server.URL,Gateway:"gw",Key:"secret"}
 if err:=c.Send(context.Background(),"s",1,"hello");err==nil{t.Fatal("accepted redirect")}
 if count!=1{t.Fatalf("followed redirect %d times",count)}
}
