package main

import (
 "embed"
 "net/http"
)

//go:embed chat.html chat.css chat-client.mjs chat-page.mjs
var pageFiles embed.FS

// Only named assets are exposed; no filesystem or directory listing.
func registerPage(mux *http.ServeMux) {
 assets:=map[string][2]string{
  "/":{"chat.html","text/html; charset=utf-8"},
  "/chat.css":{"chat.css","text/css; charset=utf-8"},
  "/chat-client.mjs":{"chat-client.mjs","text/javascript; charset=utf-8"},
  "/chat-page.mjs":{"chat-page.mjs","text/javascript; charset=utf-8"},
 }
 mux.HandleFunc("/",func(w http.ResponseWriter,r *http.Request){
  if r.Host!="127.0.0.1:8796"{http.Error(w,"invalid host",403);return}
  asset,ok:=assets[r.URL.Path];if !ok{http.NotFound(w,r);return}
  if r.Method!="GET"&&r.Method!="HEAD"{w.Header().Set("Allow","GET, HEAD");http.Error(w,"method",405);return}
  body,err:=pageFiles.ReadFile(asset[0]);if err!=nil{http.Error(w,"asset",500);return}
  w.Header().Set("Content-Type",asset[1]);w.Header().Set("Cache-Control","no-store")
  w.Header().Set("X-Content-Type-Options","nosniff");w.Header().Set("Referrer-Policy","no-referrer")
  w.Header().Set("Content-Security-Policy","default-src 'none'; script-src 'self'; style-src 'self'; connect-src ws://127.0.0.1:8796; base-uri 'none'; frame-ancestors 'none'; form-action 'none'")
  if r.Method=="GET"{w.Write(body)}
 })
}
