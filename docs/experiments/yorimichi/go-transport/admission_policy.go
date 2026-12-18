package main

// AdmissionDecision is a conservative signal for a gateway; it never overrides
// the existing transport's connection and RPC admission guards.
type AdmissionDecision struct {
 Allow bool
 Reason string
}

// decideAdmission requires both a healthy gateway and spare connection slots.
// The reserved headroom protects existing connections during reconnect bursts.
func decideAdmission(connected, capacity, reserve int, healthy bool) AdmissionDecision {
 if capacity < 1 || connected < 0 || reserve < 0 || reserve >= capacity || connected > capacity {
  return AdmissionDecision{Reason: "invalid_capacity"}
 }
 if !healthy { return AdmissionDecision{Reason: "unhealthy"} }
 if connected >= capacity-reserve {return AdmissionDecision{Reason: "headroom_reserved"} }
 return AdmissionDecision{Allow:true,Reason:"accepted"}
}
