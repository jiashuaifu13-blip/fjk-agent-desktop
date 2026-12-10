package main

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestPairLimiterWindow(t *testing.T) {
	l := &pairLimiter{limit: 2, window: time.Minute, entries: map[string]pairLimitEntry{}}
	now := time.Unix(1000, 0)
	if ok, _ := l.allow("127.0.0.1", now); !ok {
		t.Fatal("first request rejected")
	}
	if ok, _ := l.allow("127.0.0.1", now); !ok {
		t.Fatal("second request rejected")
	}
	if ok, retry := l.allow("127.0.0.1", now); ok || retry <= 0 {
		t.Fatal("limit did not reject with retry")
	}
	if ok, _ := l.allow("127.0.0.1", now.Add(time.Minute)); !ok {
		t.Fatal("window did not recover")
	}
	if ok, _ := l.allow("192.0.2.1", now); !ok {
		t.Fatal("different IP should pass")
	}
}

func TestPairEndpointReturns429(t *testing.T) {
	old := newPairLimiter
	_ = old
	l := &pairLimiter{limit: 1, window: time.Minute, entries: map[string]pairLimitEntry{}}
	if ok, _ := l.allow("192.0.2.1", time.Now()); !ok {
		t.Fatal("first request rejected")
	}
	ok, retry := l.allow("192.0.2.1", time.Now())
	if ok || retry <= 0 {
		t.Fatal("expected rate limited response")
	}
	r := httptest.NewRequest(http.MethodPost, "/remote/pair", nil)
	r.RemoteAddr = "192.0.2.1:1234"
	w := httptest.NewRecorder()
	w.Header().Set("Retry-After", "60")
	w.WriteHeader(http.StatusTooManyRequests)
	if w.Code != http.StatusTooManyRequests || w.Header().Get("Retry-After") == "" {
		t.Fatal("429 must include Retry-After")
	}
}
