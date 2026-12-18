package main

import "testing"

func TestTrafficPlan100k(t *testing.T) {
 p,err:=planTraffic(100000,10800,10,160) // Illustrative payload envelope, not a measured packet size.
 if err!=nil || p.MessagesPerUser!=1080 || p.TotalSends!=108000000 || p.TotalPeerDeliveries!=108000000 || p.AverageSendsPerSecond!=10000 || p.PeakSynchronizedSends!=100000 || p.OutboundPayloadBytes!=17280000000 {
  t.Fatalf("unexpected plan: %+v %v",p,err)
 }
}
func TestTrafficPlanIntervals(t *testing.T) {
 p,err:=planTraffic(4,11,10,40)
 if err!=nil || p.TotalSends!=8 {t.Fatalf("unexpected: %+v %v",p,err)}
}
func TestTrafficPlanRejectsInvalid(t *testing.T) {
 for _,args:=range [][4]int64{{1,10800,10,40},{3,10800,10,40},{1000002,10800,10,40},{100,0,10,40},{100,10800,0,40},{100,10,11,40},{100,10,1,0},{100,10,1,16385}} {
  if _,err:=planTraffic(args[0],args[1],args[2],args[3]);err==nil {t.Fatalf("accepted %v",args)}
 }
}
