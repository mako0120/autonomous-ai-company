package main

import "testing"

func TestParseReserve(t *testing.T){
 for _,c:=range []struct{raw string;cap,want int}{{"",5000,0},{"500",5000,500},{"0",4,0},{"2",4,2}} {
  got,err:=parseReserve(c.raw,c.cap)
  if err!=nil||got!=c.want{t.Fatalf("%+v => %d %v",c,got,err)}
 }
 for _,c:=range []struct{raw string;cap int}{{"-1",5000},{"5000",5000},{"4999",5000},{"01",5000},{" 1",5000},{"x",5000},{"0",3}}{
  if _,err:=parseReserve(c.raw,c.cap);err==nil{t.Fatalf("accepted %+v",c)}
 }
}
