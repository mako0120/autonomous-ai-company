package main

import "testing"

func TestPlanShards(t *testing.T) {
 cases:=[]struct{users,cap,active,total int}{
  {100000,5000,20,21}, {100000,1000,100,101},
  {100000,3000,34,35}, {1,1,1,2}, {5000,5000,1,2},
 }
 for _,tc:=range cases {
  p,err:=planShards(tc.users,tc.cap)
  if err!=nil || p.ActiveGateways!=tc.active || p.TotalGateways!=tc.total || p.MaxUsersAfterOneGatewayFailure<tc.users {
   t.Fatalf("%+v => %+v %v",tc,p,err)
  }
 }
}
func TestPlanShardsRejectsInvalid(t *testing.T) {
 for _,tc:=range [][2]int{{0,5000},{100000,0},{-1,1},{1,-1},{100000001,1},{1,100000001}} {
  if _,err:=planShards(tc[0],tc[1]);err==nil {t.Fatalf("accepted %v",tc)}
 }
}
