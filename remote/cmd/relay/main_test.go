package main

import (
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"fjk-remote/internal/ws"
)

func testDial(t *testing.T, base, path string, header http.Header) *ws.Conn {
	t.Helper()
	c, err := ws.Dial("ws"+strings.TrimPrefix(base, "http")+path, header, 3*time.Second)
	if err != nil {
		t.Fatalf("dial %s failed: %v", strings.Split(path, "?")[0], err)
	}
	t.Cleanup(func() { c.Close() })
	if err = c.SetReadDeadline(time.Now().Add(4 * time.Second)); err != nil {
		t.Fatal(err)
	}
	return c
}
func testOpen(t *testing.T, c *ws.Conn) string {
	t.Helper()
	op, b, err := c.ReadMessage()
	if err != nil || op != ws.OpText {
		t.Fatalf("control open: %v", err)
	}
	var msg map[string]string
	if err = json.Unmarshal(b, &msg); err != nil || msg["ctl"] != "open" || msg["sid"] == "" {
		t.Fatalf("bad open frame: %v", err)
	}
	return msg["sid"]
}
func assertClosed(t *testing.T, c *ws.Conn) {
	t.Helper()
	_ = c.SetReadDeadline(time.Now().Add(3 * time.Second))
	_, _, err := c.ReadMessage()
	if err == nil {
		t.Fatal("expected a closed socket")
	}
	var ne net.Error
	if errors.As(err, &ne) && ne.Timeout() {
		t.Fatal("socket still open until deadline")
	}
}
func awaitState(t *testing.T, h *hub, want string) {
	t.Helper()
	end := time.Now().Add(3 * time.Second)
	for time.Now().Before(end) {
		if h.health()["clientState"] == want {
			return
		}
		time.Sleep(5 * time.Millisecond)
	}
	t.Fatalf("want %s, health=%v", want, h.health())
}
func rejectDial(t *testing.T, base, path string, header http.Header) {
	t.Helper()
	c, err := ws.Dial("ws"+strings.TrimPrefix(base, "http")+path, header, 3*time.Second)
	if err == nil {
		c.Close()
		t.Fatal("unexpected successful upgrade")
	}
}
func assertForward(t *testing.T, src, dst *ws.Conn, text string) {
	t.Helper()
	if err := src.WriteMessage(ws.OpText, []byte(text)); err != nil {
		t.Fatal(err)
	}
	op, b, err := dst.ReadMessage()
	if err != nil || op != ws.OpText || string(b) != text {
		t.Fatalf("forward: op=%d text=%q err=%v", op, b, err)
	}
}

// Real loopback WebSocket integration: pending replacement, stale SID, active
// replacement, different device rejection, agent/client first close, recovery.
func TestRelayOwnershipAndRecovery(t *testing.T) {
	cfg := &Config{AgentKey: "test-agent-key", Secret: "test-secret", StateFile: filepath.Join(t.TempDir(), "state.json")}
	h := newHub()
	server := httptest.NewServer(newHandler(cfg, h))
	defer server.Close()
	header := http.Header{"Authorization": []string{"Bearer " + cfg.AgentKey}}
	control := testDial(t, server.URL, "/remote/agent", header)
	defer control.Close()
	end := time.Now().Add(3 * time.Second)
	for h.health()["agentOnline"] != true && time.Now().Before(end) {
		time.Sleep(time.Millisecond)
	}
	if h.health()["agentOnline"] != true {
		t.Fatal("agent not online")
	}
	token := issueToken(cfg.Secret, "device-a", time.Now().Unix())
	other := issueToken(cfg.Secret, "device-b", time.Now().Unix())
	mobilePath := "/remote/client?token=" + token
	rejectDial(t, server.URL, "/remote/client?token=bad", nil)
	first := testDial(t, server.URL, mobilePath, nil)
	sid1 := testOpen(t, control)
	old := h.waiting(sid1)
	if old == nil {
		t.Fatal("missing pending session")
	}
	awaitState(t, h, "waiting")
	second := testDial(t, server.URL, mobilePath, nil)
	sid2 := testOpen(t, control)
	assertClosed(t, first)
	rejectDial(t, server.URL, "/remote/agent/session?sid="+sid1, header)
	h.end(old, "late old cleanup")
	awaitState(t, h, "waiting")
	agent2 := testDial(t, server.URL, "/remote/agent/session?sid="+sid2, header)
	awaitState(t, h, "active")
	assertForward(t, agent2, second, "challenge")
	assertForward(t, second, agent2, "request")
	rejectDial(t, server.URL, "/remote/client?token="+other, nil)
	awaitState(t, h, "active")
	h.mu.Lock()
	activeOld := h.current
	h.mu.Unlock()
	third := testDial(t, server.URL, mobilePath, nil)
	sid3 := testOpen(t, control)
	assertClosed(t, second)
	assertClosed(t, agent2)
	h.end(activeOld, "late active cleanup")
	agent3 := testDial(t, server.URL, "/remote/agent/session?sid="+sid3, header)
	awaitState(t, h, "active")
	assertForward(t, agent3, third, "new challenge")
	agent3.Close()
	assertClosed(t, third)
	awaitState(t, h, "idle")
	fourth := testDial(t, server.URL, mobilePath, nil)
	sid4 := testOpen(t, control)
	agent4 := testDial(t, server.URL, "/remote/agent/session?sid="+sid4, header)
	awaitState(t, h, "active")
	fourth.Close()
	assertClosed(t, agent4)
	awaitState(t, h, "idle")
	// Another device may connect only when there is no current owner.
	fifth := testDial(t, server.URL, "/remote/client?token="+other, nil)
	sid5 := testOpen(t, control)
	pending := h.waiting(sid5)
	if pending == nil {
		t.Fatal("missing pending owner")
	}
	h.expireWaiting(pending)
	assertClosed(t, fifth)
	awaitState(t, h, "idle")
	sixth := testDial(t, server.URL, mobilePath, nil)
	sid6 := testOpen(t, control)
	agent6 := testDial(t, server.URL, "/remote/agent/session?sid="+sid6, header)
	awaitState(t, h, "active")
	control.Close()
	assertClosed(t, sixth)
	assertClosed(t, agent6)
	awaitState(t, h, "idle")
}

func TestTokenCompatibility(t *testing.T) {
	now := time.Now().Unix()
	token := issueToken("secret", "id", now)
	if id, err := parseToken("secret", token); err != nil || id != "id" {
		t.Fatalf("token: %q %v", id, err)
	}
	if _, err := parseToken("wrong", token); err == nil {
		t.Fatal("accepted wrong signature")
	}
	if _, err := parseToken("secret", issueToken("secret", "id", now-int64(tokenTTL/time.Second)-60)); err == nil {
		t.Fatal("accepted expired token")
	}
}
