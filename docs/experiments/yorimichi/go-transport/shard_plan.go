package main

import "fmt"

// ShardPlan is a planning estimate, not measured socket capacity.
type ShardPlan struct {
 Users int
 SafeConnectionsPerGateway int
 FailoverGateways int
 ActiveGateways int
 TotalGateways int
 MaxUsersAfterOneGatewayFailure int
}

// planShards reserves one spare gateway for a single-gateway failure.
// The capacity input must come from real load-test evidence.
func planShards(users, safeConnectionsPerGateway int) (ShardPlan, error) {
 if users < 1 || users > 100000000 || safeConnectionsPerGateway < 1 || safeConnectionsPerGateway > 100000000 {
  return ShardPlan{}, fmt.Errorf("users and safeConnectionsPerGateway must be between 1 and 100000000")
 }
 active := 1 + (users-1)/safeConnectionsPerGateway
 total := active+1
 if int64(total-1)*int64(safeConnectionsPerGateway) < int64(users) {
  return ShardPlan{}, fmt.Errorf("insufficient failover capacity")
 }
 return ShardPlan{Users:users, SafeConnectionsPerGateway:safeConnectionsPerGateway,
  FailoverGateways:1, ActiveGateways:active, TotalGateways:total,
  MaxUsersAfterOneGatewayFailure:(total-1)*safeConnectionsPerGateway}, nil
}
