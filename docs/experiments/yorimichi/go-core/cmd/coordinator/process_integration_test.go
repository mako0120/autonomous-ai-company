package main

import (
 "bytes"
 "context"
 "encoding/json"
 "fmt"
 "io"
 "net"
 "net/http"
 "os"
 "os/exec"
 "strings"
 "testing"
 "time"
 "yorimichi.local/core/routing"
)

// TestCoordinatorChildProcess is only entered by the test subprocess.
// It runs the actual configured HTTP coordinator on a real TCP listener.
func TestCoordinatorChildProcess(t *testing.T) {
 if os.Getenv("YORIMICHI_TEST_CHILD")!="1" {return}
 address,handler,err:=configuration(os.Getenv)
 if err!=nil {t.Fatal(err)}
 listener,err:=net.Listen("tcp",address)
 if err!=nil {t.Fatal(err)}
 defer listener.Close()
 fmt.Fprintln(os.Stdout,"READY")
 server:=&http.Server{Handler:handler,ReadHeaderTimeout:3*time.Second}
 if err:=server.Serve(listener);err!=nil&&err!=http.ErrServerClosed {t.Fatal(err)}
}

func TestCoordinatorSeparateProcessTwoGateways(t *testing.T) {
 // Pick an ephemeral loopback port. A concurrent port claim can fail closed.
 listener,err:=net.Listen("tcp","127.0.0.1:0")
 if err!=nil {t.Skipf("loopback TCP unavailable: %v",err)}
 address:=listener.Addr().String()
 listener.Close()
 ctx,cancel:=context.WithTimeout(context.Background(),15*time.Second)
 defer cancel()
 cmd:=exec.CommandContext(ctx,os.Args[0],"-test.run=^TestCoordinatorChildProcess$")
 cmd.Env=append(os.Environ(),
  "YORIMICHI_TEST_CHILD=1",
  "YORIMICHI_COORDINATOR_ADDR="+address,
  "YORIMICHI_COORDINATOR_ADMIN_KEY=coordinator-admin-key-123",
  "YORIMICHI_GATEWAY_KEYS=gw-a=gateway-a-secret-123,gw-b=gateway-b-secret-123",
 )
 stdout,err:=cmd.StdoutPipe();if err!=nil{t.Fatal(err)}
 var stderr bytes.Buffer;cmd.Stderr=&stderr
 if err:=cmd.Start();err!=nil{t.Fatal(err)}
 defer func(){if cmd.Process!=nil{_ =cmd.Process.Kill();_ =cmd.Wait()}}()
 ready:=make(chan error,1)
 go func(){
  buf:=make([]byte,6)
  _,err:=io.ReadFull(stdout,buf)
  if err==nil&&string(buf)!="READY\n"{err=fmt.Errorf("unexpected readiness marker")}
  ready<-err
 }()
 select{
 case err:=<-ready:if err!=nil{t.Fatalf("child not ready: %v %s",err,stderr.String())}
 case <-ctx.Done():t.Fatal("child startup timeout")
 }
 url:="http://"+address
 post:=func(path,header,key string,body any)(int,[]byte){
  t.Helper()
  raw,err:=json.Marshal(body);if err!=nil{t.Fatal(err)}
  req,err:=http.NewRequestWithContext(ctx,http.MethodPost,url+path,bytes.NewReader(raw));if err!=nil{t.Fatal(err)}
  req.Header.Set(header,key)
  response,err:=(&http.Client{Timeout:3*time.Second}).Do(req);if err!=nil{t.Fatal(err)}
  defer response.Body.Close()
  data,err:=io.ReadAll(io.LimitReader(response.Body,8192));if err!=nil{t.Fatal(err)}
  return response.StatusCode,data
 }
 a:=routing.Endpoint{Session:"alice",Gateway:"gw-a"}
 b:=routing.Endpoint{Session:"bob",Gateway:"gw-b"}
 status,data:=post("/internal/pair","X-Coordinator-Key","coordinator-admin-key-123",map[string]any{"a":a,"b":b})
 if status!=200{t.Fatalf("pair %d: %s",status,data)}
 var paired struct{Epoch uint64 `json:"epoch"`}
 if err:=json.Unmarshal(data,&paired);err!=nil||paired.Epoch==0{t.Fatalf("pair response: %v %s",err,data)}
 alice:=routing.RelayClient{BaseURL:url,Gateway:"gw-a",Key:"gateway-a-secret-123"}
 bob:=routing.RelayClient{BaseURL:url,Gateway:"gw-b",Key:"gateway-b-secret-123"}
 if err:=alice.Send(ctx,"alice",paired.Epoch,"hello");err!=nil{t.Fatal(err)}
 messages,err:=bob.Drain(ctx,"bob",paired.Epoch)
 if err!=nil||len(messages)!=1||messages[0].Text!="hello"{t.Fatalf("drain %v %+v",err,messages)}
 status,_=post("/internal/leave","X-Coordinator-Key","coordinator-admin-key-123",map[string]any{"source":a,"epoch":paired.Epoch})
 if status!=204{t.Fatalf("leave status %d",status)}
 if err:=alice.Send(ctx,"alice",paired.Epoch,"stale");err==nil||!strings.Contains(err.Error(),"409"){t.Fatalf("stale accepted: %v",err)}
}
