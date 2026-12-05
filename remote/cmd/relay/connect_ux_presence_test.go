package main

import (
	"testing"
	"time"

	"fjk-remote/internal/ws"
)

type testControlPresence struct {
	h              *hub
	t              *testing.T
	last           time.Time
	calls, flushes int
}

func (p *testControlPresence) lastSeen() time.Time { return p.last }
func (p *testControlPresence) observe(at time.Time, force bool) error {
	if !p.h.mu.TryLock() {
		p.t.Fatal("hub.mu held during presence I/O")
	}
	p.h.mu.Unlock()
	p.calls++
	if force {
		p.flushes++
	}
	if at.After(p.last) {
		p.last = at
	}
	return nil
}

func TestConnectUXPresenceOwnership(t *testing.T) {
	h := newHub()
	p := &testControlPresence{h: h, t: t}
	h.presence.store = p
	old, current := new(ws.Conn), new(ws.Conn)
	at := time.Unix(100, 0)
	// No real socket operations: simulate ownership under the same lock order.
	h.presence.mu.Lock()
	h.mu.Lock()
	h.control = old
	h.mu.Unlock()
	h.presence.mu.Unlock()
	h.observeControlPresence(old, at)
	if p.calls != 1 || !p.last.Equal(at) {
		t.Fatal("current observation lost")
	}
	h.presence.mu.Lock()
	h.mu.Lock()
	h.control = current
	h.mu.Unlock()
	h.presence.mu.Unlock()
	h.observeControlPresence(old, at.Add(time.Minute))
	if p.calls != 1 {
		t.Fatal("stale observation accepted")
	}
	h.observeControlPresence(current, at.Add(time.Second))
	if p.calls != 2 {
		t.Fatal("new observation lost")
	}
	h.presence.mu.Lock()
	h.flushControlPresence()
	h.presence.mu.Unlock()
	if p.flushes != 1 || !p.last.Equal(at.Add(time.Second)) {
		t.Fatal("flush changed observation time")
	}
}

func TestConnectUXPresenceWire(t *testing.T) {
	if !isControlPresence([]byte(`{"ctl":"presence","v":1}`)) {
		t.Fatal("wire message rejected")
	}
	for _, bad := range []string{"", `{"ctl":"open"}`, `{"ctl":"presence","v":2}`} {
		if isControlPresence([]byte(bad)) {
			t.Fatal("invalid presence accepted")
		}
	}
}

func TestConnectUXPresenceRealStore(t *testing.T) {
	path := t.TempDir() + "/presence.json"
	p, err := openPresence(path)
	if err != nil {
		t.Fatal(err)
	}
	h := newHub()
	h.presence.store = p
	c := new(ws.Conn)
	h.mu.Lock()
	h.control = c
	h.mu.Unlock()
	at := time.Unix(1000, 0)
	h.observeControlPresence(c, at)
	h.observeControlPresence(c, at.Add(time.Second))
	h.presence.mu.Lock()
	h.flushControlPresence()
	h.presence.mu.Unlock()
	reopened, err := openPresence(path)
	if err != nil {
		t.Fatal(err)
	}
	if !reopened.lastSeen().Equal(at.Add(time.Second)) {
		t.Fatal("forced flush did not persist latest evidence")
	}
}
