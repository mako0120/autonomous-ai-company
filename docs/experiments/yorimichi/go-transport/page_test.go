package main

import (
 "net/http"
 "net/http/httptest"
 "strings"
 "testing"
)

func TestPageAssets(t *testing.T) {
 mux:=http.NewServeMux();registerPage(mux)
 for _,tc:=range []struct{path,host,method,body string;status int}{
  {"/","127.0.0.1:8796","GET","YORIMICHI",200},
  {"/chat.css","127.0.0.1:8796","GET",".bubble",200},
  {"/chat-client.mjs","127.0.0.1:8796","GET","export class Chat",200},
  {"/chat-page.mjs","127.0.0.1:8796","GET","textContent",200},
  {"/","127.0.0.1:8796","HEAD","",200},
  {"/","127.0.0.1:8796","POST","method",405},
  {"/","example.org","GET","invalid host",403},
  {"/go.mod","127.0.0.1:8796","GET","404",404},
  {"/unknown","127.0.0.1:8796","GET","404",404},
 } {
  r:=httptest.NewRequest(tc.method,"http://"+tc.host+tc.path,nil);w:=httptest.NewRecorder();mux.ServeHTTP(w,r)
  if w.Code!=tc.status||!strings.Contains(w.Body.String(),tc.body){t.Fatalf("%+v got %d",tc,w.Code)}
  if tc.status==200&&(w.Header().Get("Cache-Control")!="no-store"||!strings.Contains(w.Header().Get("Content-Security-Policy"),"frame-ancestors 'none'")){t.Fatal("headers")}
  if tc.method=="HEAD"&&w.Body.Len()!=0{t.Fatal("HEAD body")}
 }
}
