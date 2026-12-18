package main
import "testing"
func TestConfiguration(t *testing.T){
 values:=map[string]string{"YORIMICHI_COORDINATOR_ADMIN_KEY":"abcdefghijklmnop","YORIMICHI_GATEWAY_KEYS":"gw1=abcdefghijklmnop,gw2=qrstuvwxyzabcdef"}
 get:=func(k string)string{return values[k]}
 address,handler,err:=configuration(get)
 if err!=nil||address!="127.0.0.1:8797"||handler==nil{t.Fatal(address,err)}
 for _,bad:=range []string{"0.0.0.0:8797",":8797","192.0.2.1:8797","example.com:8797"}{
  values["YORIMICHI_COORDINATOR_ADDR"]=bad
  if _,_,err:=configuration(get);err==nil{t.Fatal("accepted",bad)}
 }
 values["YORIMICHI_COORDINATOR_ADDR"]="127.0.0.1:8797"
 values["YORIMICHI_GATEWAY_KEYS"]="gw1=abcdefghijklmnop,gw1=qrstuvwxyzabcdef"
 if _,_,err:=configuration(get);err==nil{t.Fatal("accepted duplicate")}
 values["YORIMICHI_GATEWAY_KEYS"]="gw1=abcdefghijklmnop"
 values["YORIMICHI_COORDINATOR_ADMIN_KEY"]="short"
 if _,_,err:=configuration(get);err==nil{t.Fatal("accepted weak admin key")}
}
