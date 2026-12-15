package session

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"runtime"
	"sync"
	"testing"
	"time"
)

// Opt-in full admission and JSON RPC workload; virtual time, not network.
func TestFleet100k(t *testing.T) {
	if os.Getenv("YORIMICHI_FLEET") != "1" {
		t.Skip("opt-in 100k session RPC fleet")
	}
	const users = 100000
	const rounds = 6
	const workers = 8
	start := time.Now()
	h, err := New(users)
	if err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	h.now = func() time.Time { return now }
	type pair struct {
		ids     [2]string
		scope   string
		notices [2]<-chan struct{}
	}
	pairs := make([]pair, users/2)
	scopes := make(map[string]bool, users/2)
	rpc := func(id, method string, q Request) (Result, error) {
		b, e := json.Marshal(q)
		if e != nil {
			return Result{}, e
		}
		raw, e := h.RPC(id, method, b)
		if e != nil {
			return Result{}, e
		}
		var out Result
		e = json.Unmarshal(raw, &out)
		return out, e
	}
	for i := range pairs {
		p := &pairs[i]
		for j := 0; j < 2; j++ {
			p.ids[j], err = h.Connect()
			if err != nil {
				t.Fatal(err)
			}
			p.notices[j], err = h.Watch(p.ids[j])
			if err != nil {
				t.Fatal(err)
			}
			r, e := rpc(p.ids[j], "join", Request{})
			if e != nil {
				t.Fatal(e)
			}
			if j == 1 {
				p.scope = r.State.Scope
			}
		}
		r, e := rpc(p.ids[0], "status", Request{})
		if e != nil || r.State.Phase != "matched" || r.State.Scope != p.scope || len(p.scope) != 48 || scopes[p.scope] {
			t.Fatal("pair", i, r, e)
		}
		scopes[p.scope] = true
	}
	if _, e := h.Connect(); !errors.Is(e, ErrLimit) {
		t.Fatal("admission limit", e)
	}
	for i, p := range pairs {
		if _, e := rpc(p.ids[0], "read", Request{Scope: pairs[(i+1)%len(pairs)].scope}); !errors.Is(e, ErrDenied) {
			t.Fatal("cross scope", i, e)
		}
	}
	admitted := time.Since(start)
	fmt.Printf("FLEET_ADMITTED users=%d rooms=%d cross_scope_denials=%d elapsed=%s\n", users, len(pairs), len(pairs), admitted)
	// Distinct 40-codepoint, 120-byte Japanese messages; no shared payload string.
	payload := func(n int) string {
		var a [40]rune
		for i := range a {
			a[i] = 'あ' + rune(n%64)
			n /= 64
		}
		return string(a[:])
	}
	drain := func(ch <-chan struct{}) error {
		select {
		case _, ok := <-ch:
			if !ok {
				return errors.New("closed")
			}
		default:
			return errors.New("missing hint")
		}
		select {
		case <-ch:
			return errors.New("extra hint")
		default:
			return nil
		}
	}
	for tick := 0; tick < rounds; tick++ {
		now = now.Add(10 * time.Second)
		ts := time.Now()
		var wg sync.WaitGroup
		errs := make(chan error, workers)
		for w := 0; w < workers; w++ {
			wg.Add(1)
			go func(w int) {
				defer wg.Done()
				run := func() error {
					for i := w; i < len(pairs); i += workers {
						p := pairs[i]
						texts := [2]string{payload(tick*users + 2*i), payload(tick*users + 2*i + 1)}
						for j := 0; j < 2; j++ {
							if _, e := rpc(p.ids[j], "send", Request{Scope: p.scope, Text: texts[j]}); e != nil {
								return e
							}
						}
						for j := 0; j < 2; j++ {
							v, e := rpc(p.ids[j], "read", Request{Scope: p.scope, After: uint64(tick * 2)})
							if e != nil {
								return e
							}
							if v.Reset || v.State.Scope != p.scope || v.Through != uint64(tick*2+2) || len(v.Messages) != 2 {
								return fmt.Errorf("bad read %d/%d", tick, i)
							}
							for k, m := range v.Messages {
								if m.Seq != uint64(tick*2+k+1) || m.Text != texts[k] || m.Mine != (j == k) {
									return fmt.Errorf("bad delivery %d/%d", tick, i)
								}
							}
							if _, e = rpc(p.ids[j], "ack", Request{Scope: p.scope, Through: v.Through}); e != nil {
								return e
							}
							if e = drain(p.notices[j]); e != nil {
								return e
							}
						}
					}
					return nil
				}
				errs <- run()
			}(w)
		}
		wg.Wait()
		close(errs)
		for e := range errs {
			if e != nil {
				t.Fatal(e)
			}
		}
		r, n, b := h.engine.Stats()
		if r != users/2 || n != (tick+1)*users || b != n*248 {
			t.Fatal("budget", r, n, b)
		}
		fmt.Printf("FLEET_ROUND %d sends=%d rpc=%d elapsed=%s\n", tick+1, (tick+1)*users, (tick+1)*users*3, time.Since(ts))
	}
	var mem runtime.MemStats
	runtime.ReadMemStats(&mem)
	for _, p := range pairs {
		if e := h.Disconnect(p.ids[0]); e != nil {
			t.Fatal(e)
		}
		if _, e := rpc(p.ids[1], "read", Request{Scope: p.scope}); !errors.Is(e, ErrDenied) {
			t.Fatal("stale scope", e)
		}
		if e := h.Disconnect(p.ids[1]); e != nil {
			t.Fatal(e)
		}
	}
	r, n, b := h.engine.Stats()
	if r+n+b+len(h.members)+h.waiting.Len() != 0 || len(h.free) != users/2 {
		t.Fatal("cleanup", r, n, b)
	}
	fmt.Printf("FLEET_PASS users=%d rooms=%d sends=%d reads=%d acks=%d deliveries=%d heap_alloc_sample=%d total_elapsed=%s\n", users, users/2, rounds*users, rounds*users, rounds*users, rounds*users*2, mem.HeapAlloc, time.Since(start))
}
