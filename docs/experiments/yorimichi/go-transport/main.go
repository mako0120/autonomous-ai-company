// Local-only Centrifuge adapter. Not a production admission system.
package main

import (
 "context"
 "log"
 "net/http"
 "os"
 "os/signal"
 "sync"
 "time"

 "github.com/centrifugal/centrifuge"
 "yorimichi.local/core/session"
)

const address = "127.0.0.1:8796"

func main() {
 capacity,err:=parseCapacity(os.Getenv("YORIMICHI_CAPACITY"));if err!=nil{log.Fatal(err)}
 reserve,err:=parseReserve(os.Getenv("YORIMICHI_RESERVE"),capacity);if err!=nil{log.Fatal(err)}
 hub,err:=session.New(capacity);if err!=nil{log.Fatal(err)}
 rpcLimit,err:=parseRPCLimit(os.Getenv("YORIMICHI_RPC_INFLIGHT"));if err!=nil{log.Fatal(err)}
 guard,err:=newRPCGuard(rpcLimit);if err!=nil{log.Fatal(err)}
 node,err:=centrifuge.New(centrifuge.Config{});if err!=nil{log.Fatal(err)}
 node.OnConnecting(func(_ context.Context,_ centrifuge.ConnectEvent)(centrifuge.ConnectReply,error){
  return centrifuge.ConnectReply{Credentials:&centrifuge.Credentials{}},nil
 })
 node.OnConnect(func(client *centrifuge.Client){
  id,err:=hub.Connect();if err!=nil{client.Disconnect(centrifuge.DisconnectConnectionLimit);return}
  // Context cancellation covers disconnect even if the normal event is missed.
  cleanup:=func(){if err:=hub.Disconnect(id);err!=nil{log.Print("session cleanup failed")}}
  context.AfterFunc(client.Context(),cleanup)
  client.OnDisconnect(func(_ centrifuge.DisconnectEvent){cleanup()})
  notices,err:=hub.Watch(id);if err!=nil{cleanup();client.Disconnect(centrifuge.DisconnectServerError);return}
  go func(){
   for {
    select {
    case <-client.Context().Done():return
    case _,ok:=<-notices:
     if !ok||client.Context().Err()!=nil{return}
     // A hint is not a payload. Pull the latest authorized state over RPC.
     if err:=client.Send([]byte(`{"changed":true}`));err!=nil{cleanup();client.Disconnect(centrifuge.DisconnectServerError);return}
    }
   }
  }()
  client.OnSubscribe(func(_ centrifuge.SubscribeEvent,cb centrifuge.SubscribeCallback){cb(centrifuge.SubscribeReply{},centrifuge.ErrorPermissionDenied)})
  client.OnPublish(func(_ centrifuge.PublishEvent,cb centrifuge.PublishCallback){cb(centrifuge.PublishReply{},centrifuge.ErrorPermissionDenied)})
  var mu sync.Mutex
  since:=time.Now();calls:=0
  client.OnRPC(func(e centrifuge.RPCEvent,cb centrifuge.RPCCallback){
   mu.Lock()
   if time.Since(since)>=time.Second{since=time.Now();calls=0};calls++;allowed:=calls<=30
   mu.Unlock()
   if !allowed{cb(centrifuge.RPCReply{},centrifuge.ErrorPermissionDenied);return}
   if !guard.tryAcquire(){cb(centrifuge.RPCReply{},centrifuge.ErrorInternal);return}
   defer guard.release()
   data,err:=hub.RPC(id,e.Method,e.Data)
   if err!=nil{cb(centrifuge.RPCReply{},centrifuge.ErrorPermissionDenied);return}
   cb(centrifuge.RPCReply{Data:data},nil)
  })
 })
 if err=node.Run();err!=nil{log.Fatal(err)}
 ws:=centrifuge.NewWebsocketHandler(node,centrifuge.WebsocketConfig{
  CheckOrigin:func(r *http.Request)bool{return r.Host==address&&(r.Header.Get("Origin")==""||r.Header.Get("Origin")=="http://"+address)},
  MessageSizeLimit:16384,UseWriteBufferPool:true,
 })
 // Reserve connection headroom without changing the hard upper capacity guard.
 slots:=make(chan struct{},capacity-reserve)
 mux:=http.NewServeMux();registerPage(mux)
 mux.HandleFunc("/connection/websocket",func(w http.ResponseWriter,r *http.Request){
  if r.Host!=address{http.Error(w,"invalid host",http.StatusForbidden);return}
  if !decideAdmission(len(slots),capacity,reserve,true).Allow {http.Error(w,"headroom reserved",http.StatusServiceUnavailable);return}
  select{case slots<-struct{}{}:defer func(){<-slots}();default:http.Error(w,"capacity",http.StatusServiceUnavailable);return}
  ws.ServeHTTP(w,r)
 })
 mux.HandleFunc("/health",func(w http.ResponseWriter,r *http.Request){if r.Host!=address{http.Error(w,"invalid host",403);return};w.Write([]byte("yorimichi-local-v1"))})
 srv:=&http.Server{Addr:address,Handler:mux,ReadHeaderTimeout:5*time.Second,MaxHeaderBytes:16384}
 ctx,stop:=signal.NotifyContext(context.Background(),os.Interrupt);defer stop()
 done:=make(chan error,1);go func(){done<-srv.ListenAndServe()}()
 log.Printf("local transport: http://%s capacity=%d reserve=%d rpc_inflight_limit=%d",address,capacity,reserve,rpcLimit)
 select{case err:=<-done:if err!=http.ErrServerClosed{log.Fatal(err)};case <-ctx.Done():}
 shutdown,cancel:=context.WithTimeout(context.Background(),5*time.Second);defer cancel()
 if err:=node.Shutdown(shutdown);err!=nil{log.Print(err)}
 if err:=srv.Shutdown(shutdown);err!=nil{log.Print(err)}
}
