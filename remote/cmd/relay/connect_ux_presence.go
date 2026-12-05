package main

import (
	"log"
	"sync"
	"time"

	"fjk-remote/internal/ws"
)

// The agent sends this application message after connecting and every 20s.
// Do not infer receipt of a Pong from ReadMessage or from a successful write.
const controlPresenceMessage = `{"ctl":"presence","v":1}`

func isControlPresence(payload []byte) bool {
	return string(payload) == controlPresenceMessage
}

type presenceBackend interface {
	lastSeen() time.Time
	observe(time.Time, bool) error
}

// Add this as hub.presence. Configure store before publishing the hub.
// Lock order: presence.mu -> hub.mu. Release hub.mu before store I/O.
// All control ownership changes must go through the wrappers below.
type controlPresence struct {
	mu    sync.Mutex
	store presenceBackend
}

func (h *hub) ownsControl(c *ws.Conn) bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	return c != nil && h.control == c
}

// Called only from the authenticated control reader, after a valid message.
func (h *hub) observeControlPresence(c *ws.Conn, at time.Time) {
	h.presence.mu.Lock()
	defer h.presence.mu.Unlock()
	if h.presence.store == nil || !h.ownsControl(c) {
		return
	}
	if err := h.presence.store.observe(at, false); err != nil {
		log.Print("presence: observation persistence failed")
	}
}

// Caller holds presence.mu, not hub.mu. Do not advance lastSeen on disconnect.
func (h *hub) flushControlPresence() {
	if p := h.presence.store; p != nil {
		if err := p.observe(p.lastSeen(), true); err != nil {
			log.Print("presence: flush failed")
		}
	}
}

// Rename the original hub.replaceControl to replaceControlRaw; leave its body intact.
func (h *hub) replaceControl(c *ws.Conn) {
	h.presence.mu.Lock()
	defer h.presence.mu.Unlock()
	h.mu.Lock()
	replaced := h.control != nil && h.control != c
	h.mu.Unlock()
	h.replaceControlRaw(c)
	if replaced {
		h.flushControlPresence()
	}
}

// Rename the original hub.clearControl to clearControlRaw; leave its body intact.
func (h *hub) clearControl(c *ws.Conn) {
	h.presence.mu.Lock()
	defer h.presence.mu.Unlock()
	owned := h.ownsControl(c)
	h.clearControlRaw(c)
	if owned {
		h.flushControlPresence()
	}
}
