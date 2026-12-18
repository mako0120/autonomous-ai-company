package routing

import (
 "errors"
 "sync"
)

var ErrStale = errors.New("stale or unauthorized route")
var ErrBusy = errors.New("endpoint already paired")
var ErrInvalid = errors.New("invalid endpoint")

// Endpoint is an opaque server-assigned session identity and gateway location.
type Endpoint struct { Session string; Gateway string }
type route struct { owner Endpoint; peer Endpoint; epoch uint64 }
// Directory is a single-process reference model. A distributed implementation
// requires atomic shared coordination and authenticated gateway-to-gateway RPC.
type Directory struct { mu sync.Mutex; routes map[string]route; next uint64; inbox map[string][]Delivery }
func New() *Directory {return &Directory{routes:make(map[string]route)}}
func valid(e Endpoint) bool {return e.Session!="" && e.Gateway!=""}
// Pair atomically binds both endpoints and returns a fencing epoch.
func (d *Directory) Pair(a,b Endpoint)(uint64,error){
 if !valid(a)||!valid(b)||a.Session==b.Session{return 0,ErrInvalid}
 d.mu.Lock();defer d.mu.Unlock()
 if _,ok:=d.routes[a.Session];ok{return 0,ErrBusy}
 if _,ok:=d.routes[b.Session];ok{return 0,ErrBusy}
 d.next++
 d.routes[a.Session]=route{owner:a,peer:b,epoch:d.next}
 d.routes[b.Session]=route{owner:b,peer:a,epoch:d.next}
 return d.next,nil
}
// Resolve never accepts a client-supplied peer destination.
func (d *Directory) Resolve(source Endpoint,epoch uint64)(Endpoint,error){
 d.mu.Lock();defer d.mu.Unlock()
 r,ok:=d.routes[source.Session]
 if !ok||!valid(source)||r.owner!=source||r.epoch!=epoch{return Endpoint{},ErrStale}
 reverse,ok:=d.routes[r.peer.Session]
 if !ok||reverse.peer!=source||reverse.epoch!=epoch{return Endpoint{},ErrStale}
 return r.peer,nil
}
// Leave uses fencing to avoid stale disconnects tearing down a new pair.
func (d *Directory) Leave(source Endpoint,epoch uint64)error{
 d.mu.Lock();defer d.mu.Unlock()
 r,ok:=d.routes[source.Session]
 if !ok||!valid(source)||r.owner!=source||r.epoch!=epoch{return ErrStale}
 reverse,ok:=d.routes[r.peer.Session]
 if !ok||reverse.peer!=source||reverse.epoch!=epoch{return ErrStale}
 delete(d.routes,source.Session);delete(d.routes,r.peer.Session)
 delete(d.inbox,source.Session);delete(d.inbox,r.peer.Session)
 return nil
}
func (d *Directory) ActivePairs()int{d.mu.Lock();defer d.mu.Unlock();return len(d.routes)/2}
