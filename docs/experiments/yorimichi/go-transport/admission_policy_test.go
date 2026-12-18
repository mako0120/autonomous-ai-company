package main
import "testing"
func TestAdmissionHeadroom(t *testing.T) {
 cases:=[]struct{connected,capacity,reserve int;healthy,allow bool;reason string}{
  {0,5000,500,true,true,"accepted"},
  {4499,5000,500,true,true,"accepted"},
  {4500,5000,500,true,false,"headroom_reserved"},
  {4999,5000,500,true,false,"headroom_reserved"},
  {0,5000,500,false,false,"unhealthy"},
  {0,5000,5000,true,false,"invalid_capacity"},
  {-1,5000,500,true,false,"invalid_capacity"},
  {5001,5000,500,true,false,"invalid_capacity"},
  {0,0,0,true,false,"invalid_capacity"},
 }
 for _,c:=range cases { got:=decideAdmission(c.connected,c.capacity,c.reserve,c.healthy);if got.Allow!=c.allow||got.Reason!=c.reason {t.Fatalf("%+v => %+v",c,got)} }
}
