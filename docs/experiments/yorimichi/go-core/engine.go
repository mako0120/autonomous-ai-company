// Package core is a transport-neutral, in-memory two-person room experiment.
package core

import (
	"errors"
	"sync"
	"unicode/utf8"
)

const (
	MaxRooms   = 50000
	ShardCount = 256
	RoomBytes  = 5368
	MaxEntries = 21
)

var (
	ErrRoom = errors.New("stale or invalid room")
	ErrBusy = errors.New("recipient has not acknowledged oldest message")
	ErrText = errors.New("invalid text")
	ErrAck  = errors.New("invalid acknowledgement")
	ErrFull = errors.New("room slots full")
)

// Handle is internal routing state, NOT a public authentication credential.
type Handle struct {
	Slot       int
	Generation uint64
	Seat       uint8
}
type Message struct {
	Seq    uint64
	Seat   uint8
	Text   string
	weight int
}
type room struct {
	generation        uint64
	open              bool
	next              uint64
	offered, acked    [2]uint64
	head, size, bytes int
	messages          [MaxEntries]Message
}
type shard struct{ mu sync.Mutex }
type Engine struct {
	shards [ShardCount]shard
	rooms  []room
}

func New(slots int) (*Engine, error) {
	if slots < 1 || slots > MaxRooms {
		return nil, ErrFull
	}
	return &Engine{rooms: make([]room, slots)}, nil
}
func (e *Engine) lock(slot int) (*room, func(), error) {
	if slot < 0 || slot >= len(e.rooms) {
		return nil, nil, ErrRoom
	}
	m := &e.shards[slot%ShardCount].mu
	m.Lock()
	return &e.rooms[slot], m.Unlock, nil
}
func (e *Engine) Open(slot int) ([2]Handle, error) {
	r, unlock, err := e.lock(slot)
	if err != nil {
		return [2]Handle{}, err
	}
	defer unlock()
	if r.open || r.generation == ^uint64(0) {
		return [2]Handle{}, ErrFull
	}
	g := r.generation + 1
	*r = room{generation: g, open: true}
	return [2]Handle{{slot, g, 0}, {slot, g, 1}}, nil
}
func (e *Engine) with(h Handle) (*room, func(), error) {
	r, unlock, err := e.lock(h.Slot)
	if err != nil {
		return nil, nil, err
	}
	if h.Seat > 1 || !r.open || r.generation != h.Generation {
		unlock()
		return nil, nil, ErrRoom
	}
	return r, unlock, nil
}
func textWeight(s string) (int, error) {
	if len(s) == 0 || len(s) > 2000 || !utf8.ValidString(s) {
		return 0, ErrText
	}
	n, units := 0, 0
	for _, v := range s {
		n++
		units++
		if v > 0xffff {
			units++
		}
	}
	if n > 500 {
		return 0, ErrText
	}
	b := len(s)
	if units*2 > b {
		b = units * 2
	}
	return 128 + b, nil
}
func (e *Engine) Send(h Handle, text string) (uint64, error) {
	w, err := textWeight(text)
	if err != nil {
		return 0, err
	}
	r, unlock, err := e.with(h)
	if err != nil {
		return 0, err
	}
	defer unlock()
	if r.next == ^uint64(0) {
		return 0, ErrFull
	}
	// Plan all eviction before mutating; only recipient-acknowledged entries can be dropped.
	count, remaining := 0, r.bytes
	for r.size-count >= MaxEntries || remaining+w > RoomBytes {
		old := r.messages[(r.head+count)%MaxEntries]
		if r.acked[1-old.Seat] < old.Seq {
			return 0, ErrBusy
		}
		count++
		remaining -= old.weight
	}
	for i := 0; i < count; i++ {
		r.messages[r.head] = Message{}
		r.head = (r.head + 1) % MaxEntries
		r.size--
	}
	r.next++
	r.messages[(r.head+r.size)%MaxEntries] = Message{r.next, h.Seat, text, w}
	r.size++
	r.bytes = remaining + w
	return r.next, nil
}

// Read copies at most 21 messages. A cursor older than retained history returns a full snapshot.
func (e *Engine) Read(h Handle, after uint64, dst []Message) (out []Message, through uint64, reset bool, err error) {
	r, unlock, err := e.with(h)
	if err != nil {
		return nil, 0, false, err
	}
	defer unlock()
	if after > r.next || (r.size > 0 && after < r.messages[r.head].Seq-1) {
		after = 0
		reset = true
	}
	out = dst[:0]
	for i := 0; i < r.size; i++ {
		m := r.messages[(r.head+i)%MaxEntries]
		if m.Seq > after {
			out = append(out, m)
		}
	}
	r.offered[h.Seat] = r.next
	return out, r.next, reset, nil
}
func (e *Engine) Ack(h Handle, through uint64) error {
	r, unlock, err := e.with(h)
	if err != nil {
		return err
	}
	defer unlock()
	if through > r.offered[h.Seat] {
		return ErrAck
	}
	if through > r.acked[h.Seat] {
		r.acked[h.Seat] = through
	}
	return nil
}
func (e *Engine) Close(h Handle) error {
	r, unlock, err := e.with(h)
	if err != nil {
		return err
	}
	defer unlock()
	g := r.generation
	*r = room{generation: g}
	return nil
}

// Stats is a diagnostic snapshot, not a transactional cross-shard read.
func (e *Engine) Stats() (rooms, entries, bytes int) {
	for i := range e.shards {
		e.shards[i].mu.Lock()
	}
	defer func() {
		for i := len(e.shards) - 1; i >= 0; i-- {
			e.shards[i].mu.Unlock()
		}
	}()
	for i := range e.rooms {
		r := &e.rooms[i]
		if r.open {
			rooms++
			entries += r.size
			bytes += r.bytes
		}
	}
	return
}
