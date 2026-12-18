package main

import "fmt"

// TrafficPlan estimates message count and application payload only; it excludes
// WebSocket/TLS framing, keepalives, signaling, retries and media traffic.
type TrafficPlan struct {
 Users int64
 DurationSeconds int64
 IntervalSeconds int64
 MessagesPerUser int64
 TotalSends int64
 TotalPeerDeliveries int64
 OutboundPayloadBytes int64
 AverageSendsPerSecond int64
 PeakSynchronizedSends int64
}

// planTraffic assumes every connected user sends once per interval, starting
// at t=0 and excluding the duration endpoint. This is a planning scenario,
// not an observed workload or a billing estimate.
func planTraffic(users, durationSeconds, intervalSeconds, payloadBytes int64) (TrafficPlan, error) {
 if users < 2 || users > 1000000 || users%2 != 0 || durationSeconds < 1 || durationSeconds > 86400 || intervalSeconds < 1 || intervalSeconds > durationSeconds || payloadBytes < 1 || payloadBytes > 16384 {
  return TrafficPlan{}, fmt.Errorf("invalid traffic scenario")
 }
 rounds := 1 + (durationSeconds-1)/intervalSeconds
 sends := users*rounds
 return TrafficPlan{
  Users: users, DurationSeconds: durationSeconds, IntervalSeconds: intervalSeconds,
  MessagesPerUser: rounds, TotalSends: sends, TotalPeerDeliveries: sends,
  OutboundPayloadBytes: sends*payloadBytes,
  AverageSendsPerSecond: sends/durationSeconds,
  PeakSynchronizedSends: users,
 }, nil
}
