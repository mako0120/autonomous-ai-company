package routing

import (
 "errors"
 "unicode/utf8"
)

var ErrBackpressure = errors.New("destination inbox full")
var ErrPayload = errors.New("invalid text payload")

type Delivery struct {
 Epoch uint64
 From Endpoint
 Text string
}

// Inbox is an in-memory bounded reference queue, not a distributed transport.
// All operations use Directory.mu so Leave and route validation are atomic.
func (d *Directory) Send(source Endpoint, epoch uint64, text string) error {
 if text == "" || !utf8.ValidString(text) || utf8.RuneCountInString(text) > 40 || len(text) > 160 {
  return ErrPayload
 }
 d.mu.Lock()
 defer d.mu.Unlock()
 r, ok := d.routes[source.Session]
 if !ok || !valid(source) || r.owner != source || r.epoch != epoch { return ErrStale }
 reverse, ok := d.routes[r.peer.Session]
 if !ok || reverse.peer != source || reverse.epoch != epoch { return ErrStale }
 if d.inbox == nil { d.inbox = make(map[string][]Delivery) }
 if len(d.inbox[r.peer.Session]) >= 32 { return ErrBackpressure }
 d.inbox[r.peer.Session] = append(d.inbox[r.peer.Session], Delivery{Epoch:epoch, From:source, Text:text})
 return nil
}

// Drain validates the destination owner and epoch. It consumes messages once.
func (d *Directory) Drain(destination Endpoint, epoch uint64) ([]Delivery,error) {
 d.mu.Lock()
 defer d.mu.Unlock()
 r, ok := d.routes[destination.Session]
 if !ok || !valid(destination) || r.owner != destination || r.epoch != epoch {return nil,ErrStale}
 out := d.inbox[destination.Session]
 delete(d.inbox,destination.Session)
 return out,nil
}
