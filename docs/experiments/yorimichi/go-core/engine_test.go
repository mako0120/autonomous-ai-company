package core

import (
	"errors"
	"fmt"
	"os"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestLifecycle1000(t *testing.T) {
	e, _ := New(1)
	heavy := strings.Repeat("😀", 500)
	for i := 0; i < 1000; i++ {
		h, err := e.Open(0)
		if err != nil {
			t.Fatal(err)
		}
		if _, err = e.Send(h[0], heavy); err != nil {
			t.Fatal(err)
		}
		if _, err = e.Send(h[0], heavy); err != nil {
			t.Fatal(err)
		}
		if _, err = e.Send(h[0], heavy); !errors.Is(err, ErrBusy) {
			t.Fatal("unread eviction", err)
		}
		if err = e.Ack(h[1], 2); !errors.Is(err, ErrAck) {
			t.Fatal("forged ack", err)
		}
		m, n, _, err := e.Read(h[1], 0, nil)
		if err != nil || len(m) != 2 || n != 2 {
			t.Fatal("delivery", err)
		}
		if err = e.Ack(h[1], n); err != nil {
			t.Fatal(err)
		}
		if _, err = e.Send(h[0], heavy); err != nil {
			t.Fatal(err)
		}
		if err = e.Close(h[1]); err != nil {
			t.Fatal(err)
		}
		r, c, b := e.Stats()
		if r+c+b != 0 {
			t.Fatal("retained state")
		}
		fresh, err := e.Open(0)
		if err != nil {
			t.Fatal(err)
		}
		if err = e.Close(h[0]); !errors.Is(err, ErrRoom) {
			t.Fatal("stale exit", err)
		}
		if _, err = e.Send(h[0], "old"); !errors.Is(err, ErrRoom) {
			t.Fatal("stale send", err)
		}
		if err = e.Ack(h[1], 2); !errors.Is(err, ErrRoom) {
			t.Fatal("stale ack", err)
		}
		m, _, _, err = e.Read(fresh[0], 0, nil)
		if err != nil || len(m) != 0 {
			t.Fatal("fresh room leak")
		}
		if err = e.Close(fresh[0]); err != nil {
			t.Fatal(err)
		}
	}
}
func TestConcurrentClose(t *testing.T) {
	e, _ := New(128)
	var wg sync.WaitGroup
	for i := 0; i < 128; i++ {
		h, _ := e.Open(i)
		wg.Add(2)
		go func() {
			defer wg.Done()
			for j := 0; j < 100; j++ {
				_, err := e.Send(h[0], "abc")
				if err != nil && !errors.Is(err, ErrBusy) && !errors.Is(err, ErrRoom) {
					t.Error(err)
				}
			}
		}()
		go func() {
			defer wg.Done()
			if err := e.Close(h[1]); err != nil {
				t.Error(err)
			}
		}()
	}
	wg.Wait()
	r, c, b := e.Stats()
	if r+c+b != 0 {
		t.Fatal("retained")
	}
}

// Real state transitions for all 108M sends, but virtual time and no network.
func TestFullWorkload(t *testing.T) {
	if os.Getenv("YORIMICHI_FULL") != "1" {
		t.Skip("opt-in 108M in-process transitions")
	}
	ticks := 1080
	if value := os.Getenv("YORIMICHI_TICKS"); value != "" {
		n, err := strconv.Atoi(value)
		if err != nil || n < 1 || n > 1080 {
			t.Fatal("invalid ticks")
		}
		ticks = n
	}
	start := time.Now()
	e, _ := New(MaxRooms)
	handles := make([][2]Handle, MaxRooms)
	for i := range handles {
		h, err := e.Open(i)
		if err != nil {
			t.Fatal(err)
		}
		handles[i] = h
	}
	msg := strings.Repeat("あ", 40)
	var scratch [MaxEntries]Message
	var sends, receipts uint64
	for tick := 0; tick < ticks; tick++ {
		for _, h := range handles {
			for seat := 0; seat < 2; seat++ {
				n, err := e.Send(h[seat], msg)
				if err != nil {
					t.Fatal(tick, err)
				}
				sends++
				m, through, reset, err := e.Read(h[1-seat], n-1, scratch[:0])
				if err != nil || reset || len(m) != 1 || m[0].Seq != n || m[0].Text != msg || m[0].Seat != uint8(seat) || through != n {
					t.Fatal("delivery", tick, err)
				}
				if err = e.Ack(h[1-seat], through); err != nil {
					t.Fatal(err)
				}
				receipts++
			}
		}
		if tick%100 == 0 {
			r, c, b := e.Stats()
			if r != MaxRooms || c > MaxRooms*MaxEntries || b > MaxRooms*RoomBytes {
				t.Fatal("budget")
			}
			fmt.Printf("tick=%d sends=%d\n", tick+1, sends)
		}
	}
	r, c, b := e.Stats()
	expected := min(2*ticks, MaxEntries) * MaxRooms
	if sends != uint64(ticks*MaxRooms*2) || receipts != sends || r != MaxRooms || c != expected || b != expected*248 {
		t.Fatal("final accounting", sends, receipts, r, c, b)
	}
	for _, h := range handles {
		if err := e.Close(h[0]); err != nil {
			t.Fatal(err)
		}
	}
	rr, cc, bb := e.Stats()
	if rr+cc+bb != 0 {
		t.Fatal("cleanup")
	}
	fmt.Printf("RESULT sends=%d receipts=%d rooms=%d retained=%d logicalBytes=%d elapsed=%s\n", sends, receipts, r, c, b, time.Since(start))
}
