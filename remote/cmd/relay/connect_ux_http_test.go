package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestConnectUXClientToken(t *testing.T) {
	for _, tc := range []struct {
		name, query string
		headers     []string
		want        string
	}{
		{"legacy", "?token=old", nil, "old"},
		{"header wins", "?token=old", []string{"Bearer new"}, "new"},
		{"lowercase", "", []string{"bearer new"}, "new"},
		{"invalid scheme", "?token=old", []string{"Basic new"}, ""},
		{"empty header", "?token=old", []string{""}, ""},
		{"empty bearer", "?token=old", []string{"Bearer "}, ""},
		{"duplicate header", "?token=old", []string{"Bearer a", "Bearer b"}, ""},
		{"duplicate query", "?token=a&token=b", nil, ""},
		{"absent", "", nil, ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			r := httptest.NewRequest(http.MethodGet, "/remote/client"+tc.query, nil)
			for _, v := range tc.headers {
				r.Header.Add("Authorization", v)
			}
			if got := clientRequestToken(r); got != tc.want {
				t.Fatalf("unexpected token selection")
			}
		})
	}
}

func TestConnectUXPairCodeHandler(t *testing.T) {
	cfg := &Config{AgentKey: "test-only-key", Secret: "test-only-secret"}
	for _, tc := range []struct {
		name, method, query, auth string
		want                      int
	}{
		{"missing", "POST", "", "", 401},
		{"query forbidden", "POST", "?key=test-only-key", "", 401},
		{"wrong", "POST", "?key=test-only-key", "Bearer wrong", 401},
		{"bad scheme", "POST", "", "Basic test-only-key", 401},
		{"method", "GET", "", "Bearer test-only-key", 405},
		{"valid", "POST", "", "bearer test-only-key", 200},
	} {
		t.Run(tc.name, func(t *testing.T) {
			r := httptest.NewRequest(tc.method, "/remote/agent/paircode"+tc.query, nil)
			if tc.auth != "" {
				r.Header.Set("Authorization", tc.auth)
			}
			w := httptest.NewRecorder()
			agentPairCodeHandler(cfg)(w, r)
			if w.Code != tc.want {
				t.Fatalf("status=%d want=%d", w.Code, tc.want)
			}
			if w.Header().Get("Cache-Control") != "no-store" {
				t.Fatal("missing no-store")
			}
			if tc.want == 200 {
				var reply pairCodeReply
				if err := json.Unmarshal(w.Body.Bytes(), &reply); err != nil {
					t.Fatal("invalid JSON")
				}
				if len(reply.Code) != 6 || reply.ExpiresAt <= time.Now().Unix() {
					t.Fatal("invalid reply")
				}
			}
		})
	}
}

func TestConnectUXPairExpiry(t *testing.T) {
	const secret = "test-only-secret"
	window := int64(pairWindow / time.Second)
	start := int64(3000000) * window
	for _, offset := range []int64{0, 1, window - 1} {
		now := time.Unix(start+offset, 0)
		r := currentPairCode(secret, now)
		if r.Code != pairCode(secret, now) || r.ExpiresAt != start+2*window {
			t.Fatal("incorrect window")
		}
		before := time.Unix(r.ExpiresAt-1, 0)
		if r.Code != pairCode(secret, before.Add(-pairWindow)) {
			t.Fatal("previous window mismatch")
		}
	}
}

func TestConnectUXHandlerWiring(t *testing.T) {
	cfg := &Config{AgentKey: "test-only-key", Secret: "test-only-secret"}
	handler := newHandler(cfg, newHub()) // deliberately offline; no WS upgrade
	token := issueToken(cfg.Secret, "test-device", time.Now().Unix())
	for _, tc := range []struct {
		name, method, path, auth string
		want                     int
	}{
		{"pair route", "POST", "/remote/agent/paircode", "Bearer test-only-key", 200},
		{"pair unauthorized", "POST", "/remote/agent/paircode", "", 401},
		{"header valid", "GET", "/remote/client", "Bearer " + token, 503},
		{"legacy valid", "GET", "/remote/client?token=" + token, "", 503},
		{"wrong header wins", "GET", "/remote/client?token=" + token, "Bearer wrong", 401},
		{"malformed header wins", "GET", "/remote/client?token=" + token, "Basic wrong", 401},
	} {
		t.Run(tc.name, func(t *testing.T) {
			r := httptest.NewRequest(tc.method, tc.path, nil)
			if tc.auth != "" {
				r.Header.Set("Authorization", tc.auth)
			}
			w := httptest.NewRecorder()
			handler.ServeHTTP(w, r)
			if w.Code != tc.want {
				t.Fatalf("status=%d want=%d", w.Code, tc.want)
			}
		})
	}
}
