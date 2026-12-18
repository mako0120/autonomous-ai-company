package session

// Snapshot contains only aggregate session counts. It never exposes session
// identifiers, pair scopes, peer identifiers or message content.
type Snapshot struct {
 Connected int `json:"connected"`
 Waiting int `json:"waiting"`
 MatchedUsers int `json:"matchedUsers"`
 ActivePairs int `json:"activePairs"`
 Idle int `json:"idle"`
 Capacity int `json:"capacity"`
}

// Snapshot acquires the same lock used for joins, leaves and disconnects,
// so its counts describe one consistent point in time.
func (h *Hub) Snapshot() Snapshot {
 h.mu.Lock()
 defer h.mu.Unlock()
 s:=Snapshot{Connected:len(h.members),Capacity:h.capacity,Waiting:h.waiting.Len()}
 for _,m:=range h.members {
  switch m.state.Phase {
  case "idle":s.Idle++
  case "matched":s.MatchedUsers++
  }
 }
 s.ActivePairs=s.MatchedUsers/2
 return s
}
