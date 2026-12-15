package session

// signal is called only while the hub mutex is held. A notice contains no
// scope, message, or identity. At most one unread hint is kept per connection.
func signal(m *member) {
 if m==nil{return}
 select {case m.notice<-struct{}{}:default:}
}

// Watch returns a connection-scoped invalidation stream for one internal
// transport consumer. It closes on disconnect. Hints may coalesce; consumers
// must fetch current state, never infer a message count from hints.
func (h *Hub) Watch(id string) (<-chan struct{},error) {
 h.mu.Lock();defer h.mu.Unlock()
 m:=h.members[id];if m==nil{return nil,ErrDenied}
 return m.notice,nil
}
