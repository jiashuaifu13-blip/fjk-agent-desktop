package main

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestPresenceRestartAndFlush(t *testing.T) {
	path := filepath.Join(t.TempDir(), "presence.json")
	p, err := openPresence(path)
	if err != nil {
		t.Fatal(err)
	}
	if !p.lastSeen().IsZero() {
		t.Fatal("unexpected initial observation")
	}
	first := time.Now().UTC().Truncate(time.Second)
	if err := p.observe(first, false); err != nil {
		t.Fatal(err)
	}
	second := first.Add(time.Second)
	if err := p.observe(second, false); err != nil {
		t.Fatal(err)
	}
	q, err := openPresence(path)
	if err != nil {
		t.Fatal(err)
	}
	if !q.lastSeen().Equal(first) {
		t.Fatal("write coalescing failed")
	}
	if err := p.observe(time.Time{}, true); err != nil {
		t.Fatal(err)
	}
	q, err = openPresence(path)
	if err != nil {
		t.Fatal(err)
	}
	if !q.lastSeen().Equal(second) {
		t.Fatal("flush not recovered")
	}
	if err := p.observe(first, true); err != nil {
		t.Fatal(err)
	}
	if !p.lastSeen().Equal(second) {
		t.Fatal("timestamp regressed")
	}
}

func TestPresenceCorruptFile(t *testing.T) {
	path := filepath.Join(t.TempDir(), "presence.json")
	if err := os.WriteFile(path, []byte("{"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := openPresence(path); err == nil {
		t.Fatal("corrupt file silently accepted")
	}
}
