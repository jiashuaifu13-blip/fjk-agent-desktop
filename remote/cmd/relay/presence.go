package main

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"sync"
	"time"
)

// presenceStore retains the last confirmed observation, never an online flag.
// The caller must supply observations from the current authenticated control connection.
type presenceStore struct {
	mu        sync.Mutex
	path      string
	last      time.Time
	persisted time.Time
	lastWrite time.Time
}

type presenceRecord struct {
	LastSeenAt time.Time `json:"lastSeenAt"`
}

func openPresence(path string) (*presenceStore, error) {
	p := &presenceStore{path: path}
	b, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return p, nil
	}
	if err != nil {
		return nil, err
	}
	var record presenceRecord
	if err := json.Unmarshal(b, &record); err != nil {
		return nil, err
	}
	p.last = record.LastSeenAt.UTC()
	p.persisted = p.last
	return p, nil
}

func (p *presenceStore) lastSeen() time.Time {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.last
}

// observe records a confirmed observation; force flushes pending data on disconnect.
// Do not use a successful ping write alone as evidence of peer liveness.
func (p *presenceStore) observe(at time.Time, force bool) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	if at.After(p.last) {
		p.last = at.UTC()
	}
	if !p.last.After(p.persisted) {
		return nil
	}
	now := time.Now()
	if !force && !p.lastWrite.IsZero() && now.Sub(p.lastWrite) < time.Minute {
		return nil
	}
	if err := writePresence(p.path, presenceRecord{LastSeenAt: p.last}); err != nil {
		return err
	}
	p.persisted = p.last
	p.lastWrite = now
	return nil
}

func writePresence(path string, record presenceRecord) error {
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0700); err != nil {
		return err
	}
	f, err := os.CreateTemp(dir, ".presence-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	defer f.Close()
	if err = json.NewEncoder(f).Encode(record); err != nil {
		return err
	}
	if err = f.Sync(); err != nil {
		return err
	}
	if err = f.Close(); err != nil {
		return err
	}
	if err = os.Rename(f.Name(), path); err != nil {
		return err
	}
	// Windows 不允许对目录句柄调用 Sync（返回 Access is denied），
	// 而 relay 实际部署在 Linux（目录 fsync 用于保证 rename 落盘）。
	// 因此仅在非 Windows 平台上做目录同步，保证本地可测试、线上仍有持久性保证。
	if runtime.GOOS == "windows" {
		return nil
	}
	d, err := os.Open(dir)
	if err != nil {
		return err
	}
	defer d.Close()
	return d.Sync()
}
