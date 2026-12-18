// Package session provides connection-bound anonymous pairing above the room core.
package session

import (
 "container/list"
 "crypto/rand"
 "encoding/hex"
 "encoding/json"
 "errors"
 "sync"
 "time"
 core "yorimichi.local/core"
)

var ErrDenied = errors.New("denied or stale scope")
var ErrLimit = errors.New("capacity reached")
var ErrRate = errors.New("rate limited")

type State struct {
 Phase string `json:"phase"`
 Scope string `json:"scope,omitempty"`
}
type Message struct {
 Seq uint64 `json:"seq"`
 Mine bool `json:"mine"`
 Text string `json:"text"`
}
type Result struct {
 State State `json:"state"`
 Messages []Message `json:"messages,omitempty"`
 Through uint64 `json:"through,omitempty"`
 Reset bool `json:"reset,omitempty"`
}
type Request struct {
 Scope string `json:"scope"`
 Text string `json:"text"`
 After uint64 `json:"after"`
 Through uint64 `json:"through"`
}
type member struct {
 id string
 state State
 queued *list.Element
 handle core.Handle
 peer *member
 offered uint64
 lastSend time.Time
 lastJoin time.Time
 notice chan struct{}
}
type Hub struct {
 mu sync.Mutex
 engine *core.Engine
 members map[string]*member
 waiting list.List
 free []int
 capacity int
 now func() time.Time
}

func New(capacity int) (*Hub,error) {
 if capacity < 2 || capacity > 100000 { return nil,ErrLimit }
 engine,err:=core.New(capacity/2); if err!=nil{return nil,err}
 h:=&Hub{engine:engine,members:make(map[string]*member),capacity:capacity,now:time.Now}
 for i:=capacity/2-1;i>=0;i-- {h.free=append(h.free,i)}
 return h,nil
}
func nonce() (string,error) {
 var b [24]byte
 if _,err:=rand.Read(b[:]);err!=nil{return "",err}
 return hex.EncodeToString(b[:]),nil
}
// Connect returns an internal opaque identifier. Never accept it from RPC data.
func (h *Hub) Connect() (string,error) {
 h.mu.Lock();defer h.mu.Unlock()
 if len(h.members)>=h.capacity{return "",ErrLimit}
 id,err:=nonce();if err!=nil{return "",err}
 if h.members[id]!=nil{return "",ErrDenied}
 h.members[id]=&member{id:id,state:State{Phase:"idle"},notice:make(chan struct{},1)}
 return id,nil
}
func (h *Hub) clear(m *member) {
 if m.queued!=nil {h.waiting.Remove(m.queued);m.queued=nil}
 m.state=State{Phase:"idle"};m.peer=nil;m.handle=core.Handle{};m.offered=0;m.lastSend=time.Time{}
}
func (h *Hub) leave(m *member) error {
 if m.peer!=nil {
  p:=m.peer
  if err:=h.engine.Close(m.handle);err!=nil{return err}
  h.free=append(h.free,m.handle.Slot)
  h.clear(p);signal(p)
 }
 h.clear(m);signal(m)
 return nil
}
func (h *Hub) Disconnect(id string) error {
 h.mu.Lock();defer h.mu.Unlock()
 m:=h.members[id];if m==nil{return nil}
 if err:=h.leave(m);err!=nil{return err}
 close(m.notice);delete(h.members,id);return nil
}
// Call is serialized with disconnect and room reuse; no network I/O under the lock.
func (h *Hub) Call(id,method string,q Request) (Result,error) {
 h.mu.Lock();defer h.mu.Unlock()
 m:=h.members[id];if m==nil{return Result{},ErrDenied}
 out:=func()Result{return Result{State:m.state}}
 switch method {
 case "status":return out(),nil
 case "sync":
  // Read state and delta under the same lock. Only the bound member's
  // current room can be read; an old scope never selects a room.
  if m.state.Phase!="matched" {return out(),nil}
  changed:=q.Scope!=m.state.Scope
  if changed {q.After=0}
  r,err:=h.read(m,q.After);if err!=nil{return Result{},err}
  r.Reset=r.Reset||changed;return r,nil
 case "join":
  if m.state.Phase!="idle" {return out(),nil}
  now:=h.now();if !m.lastJoin.IsZero()&&now.Sub(m.lastJoin)<1500*time.Millisecond{return Result{},ErrRate}
  scope,err:=nonce();if err!=nil{return Result{},err}
  if first:=h.waiting.Front();first!=nil {
   if len(h.free)==0{return Result{},ErrLimit}
   p:=first.Value.(*member);slot:=h.free[len(h.free)-1]
   handles,err:=h.engine.Open(slot);if err!=nil{return Result{},err}
   h.free=h.free[:len(h.free)-1];h.waiting.Remove(first);p.queued=nil
   m.state=State{Phase:"matched",Scope:scope};p.state=m.state
   m.handle=handles[1];p.handle=handles[0];m.peer=p;p.peer=m;signal(p)
  } else {
   m.state=State{Phase:"waiting",Scope:scope};m.queued=h.waiting.PushBack(m)
  }
  m.lastJoin=now;signal(m);return out(),nil
 }
 if q.Scope==""||q.Scope!=m.state.Scope{return Result{},ErrDenied}
 if method=="leave" {if err:=h.leave(m);err!=nil{return Result{},err};return out(),nil}
 if m.state.Phase!="matched" {return Result{},ErrDenied}
 switch method {
 case "send":
  now:=h.now();if !m.lastSend.IsZero()&&now.Sub(m.lastSend)<800*time.Millisecond{return Result{},ErrRate}
  if _,err:=h.engine.Send(m.handle,q.Text);err!=nil{return Result{},err}
  m.lastSend=now;signal(m);signal(m.peer);return out(),nil
 case "read":
  return h.read(m,q.After)
 case "ack":
  if q.Through>m.offered{return Result{},ErrDenied}
  if err:=h.engine.Ack(m.handle,q.Through);err!=nil{return Result{},err};return out(),nil
 default:return Result{},ErrDenied
 }
}
// read requires the hub lock and an already matched member.
func (h *Hub) read(m *member,after uint64) (Result,error) {
 if after>m.offered{return Result{},ErrDenied}
 entries,through,reset,err:=h.engine.Read(m.handle,after,nil);if err!=nil{return Result{},err}
 m.offered=through;r:=Result{State:m.state,Through:through,Reset:reset}
 for _,entry:=range entries {r.Messages=append(r.Messages,Message{entry.Seq,entry.Seat==m.handle.Seat,entry.Text})}
 return r,nil
}
// RPC uses only the server-bound connection identity; client input cannot select a member.
func (h *Hub) RPC(id,method string,data []byte) ([]byte,error) {
 if len(data)>8192{return nil,ErrDenied}
 var q Request
 if len(data)>0 {if err:=json.Unmarshal(data,&q);err!=nil{return nil,ErrDenied}}
 r,err:=h.Call(id,method,q);if err!=nil{return nil,err}
 return json.Marshal(r)
}
