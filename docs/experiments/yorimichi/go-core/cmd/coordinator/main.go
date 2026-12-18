package main

import (
 "context"
 "errors"
 "fmt"
 "net"
 "net/http"
 "os"
 "os/signal"
 "strings"
 "syscall"
 "time"
 "yorimichi.local/core/routing"
)

func configuration(getenv func(string)string)(string,*routing.Coordinator,error){
 address:=getenv("YORIMICHI_COORDINATOR_ADDR")
 if address==""{address="127.0.0.1:8797"}
 host,_,err:=net.SplitHostPort(address)
 if err!=nil{return "",nil,fmt.Errorf("invalid address: %w",err)}
 ip:=net.ParseIP(host)
 if ip==nil||!ip.IsLoopback(){return "",nil,errors.New("coordinator must bind to an IP loopback address")}
 admin:=getenv("YORIMICHI_COORDINATOR_ADMIN_KEY")
 if len(admin)<16{return "",nil,errors.New("admin key must have at least 16 bytes")}
 keys:=make(map[string]string)
 for _,entry:=range strings.Split(getenv("YORIMICHI_GATEWAY_KEYS"),","){
  parts:=strings.SplitN(entry,"=",2)
  if len(parts)!=2||parts[0]==""||len(parts[1])<16||strings.ContainsAny(parts[0]," \r\n\t"){return "",nil,errors.New("invalid gateway key configuration")}
  if _,exists:=keys[parts[0]];exists{return "",nil,errors.New("duplicate gateway")}
  keys[parts[0]]=parts[1]
 }
 return address,&routing.Coordinator{Relay:&routing.Relay{Directory:routing.New(),GatewayKeys:keys},AdminKey:admin},nil
}
func main(){
 address,handler,err:=configuration(os.Getenv)
 if err!=nil{fmt.Fprintln(os.Stderr,err);os.Exit(1)}
 listener,err:=net.Listen("tcp",address)
 if err!=nil{fmt.Fprintln(os.Stderr,err);os.Exit(1)}
 defer listener.Close()
 srv:=&http.Server{Handler:handler,ReadHeaderTimeout:3*time.Second,ReadTimeout:5*time.Second,WriteTimeout:5*time.Second,IdleTimeout:30*time.Second,MaxHeaderBytes:4096}
 ctx,stop:=signal.NotifyContext(context.Background(),os.Interrupt,syscall.SIGTERM);defer stop()
 done:=make(chan error,1)
 go func(){done<-srv.Serve(listener)}()
 select{case err:=<-done:if err!=nil&&!errors.Is(err,http.ErrServerClosed){fmt.Fprintln(os.Stderr,err);os.Exit(1)};case <-ctx.Done():}
 shutdown,cancel:=context.WithTimeout(context.Background(),5*time.Second);defer cancel()
 if err:=srv.Shutdown(shutdown);err!=nil{fmt.Fprintln(os.Stderr,err);os.Exit(1)}
}
