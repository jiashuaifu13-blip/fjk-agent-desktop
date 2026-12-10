// FJK relay: one authenticated mobile session, with same-device takeover.
package main

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"fjk-remote/internal/ws"
)

type Config struct {
	Listen    string `json:"listen"`
	AgentKey  string `json:"agentKey"`
	Secret    string `json:"secret"`
	StateFile string `json:"stateFile"`
}
type pairLimitEntry struct {
	start time.Time
	count int
}
type pairLimiter struct {
	mu      sync.Mutex
	limit   int
	window  time.Duration
	entries map[string]pairLimitEntry
}

func newPairLimiter() *pairLimiter {
	n := 10
	if v, err := strconv.Atoi(os.Getenv("FJK_RELAY_PAIR_RATE_PER_MIN")); err == nil && v > 0 {
		n = v
	}
	return &pairLimiter{limit: n, window: time.Minute, entries: map[string]pairLimitEntry{}}
}
func (l *pairLimiter) allow(ip string, now time.Time) (bool, int) {
	l.mu.Lock()
	defer l.mu.Unlock()
	for k, e := range l.entries {
		if now.Sub(e.start) >= l.window {
			delete(l.entries, k)
		}
	}
	e := l.entries[ip]
	if e.start.IsZero() || now.Sub(e.start) >= l.window {
		e = pairLimitEntry{start: now}
	}
	if e.count >= l.limit {
		retry := int((l.window - now.Sub(e.start) + time.Second - 1) / time.Second)
		if retry < 1 {
			retry = 1
		}
		l.entries[ip] = e
		return false, retry
	}
	e.count++
	l.entries[ip] = e
	return true, 0
}
// requestIP 返回用于限流的客户端 IP。
//
// 默认只看 TCP 对端（RemoteAddr）。当部署在反向代理 / CDN 之后时，对端永远是代理地址，
// 所有访客会被合并成同一个桶，导致正常用户被误伤——此时把 FJK_RELAY_TRUST_PROXY
// 设为代理注入的请求头名（如 X-Real-IP），中继才采信。
//
// 安全边界：该开关默认关闭。只有在「中继只监听 127.0.0.1、且请求必然经过可信代理」时
// 才应打开；否则客户端可以自行伪造该请求头来绕过限流。
func requestIP(r *http.Request) string {
	if header := strings.TrimSpace(os.Getenv("FJK_RELAY_TRUST_PROXY")); header != "" {
		if v := strings.TrimSpace(r.Header.Get(header)); v != "" {
			// 只接受合法 IP，避免把任意字符串当成 key 撑爆 entries。
			if net.ParseIP(v) != nil {
				return v
			}
		}
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err == nil {
		return host
	}
	return r.RemoteAddr
}

type Device struct {
	Label    string `json:"label"`
	IssuedAt int64  `json:"issuedAt"`
}
type State struct {
	Devices map[string]Device `json:"devices"`
}

func loadConfig(path string) (*Config, error) {
	b, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	c := &Config{}
	if err = json.Unmarshal(b, c); err != nil {
		return nil, err
	}
	if c.AgentKey == "" || c.Secret == "" {
		return nil, errors.New("config needs agentKey and secret")
	}
	if c.Listen == "" {
		c.Listen = "127.0.0.1:18791"
	}
	if c.StateFile == "" {
		c.StateFile = filepath.Join(filepath.Dir(path), "state.json")
	}
	return c, nil
}
func randomHex(n int) string {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return hex.EncodeToString(b)
}

const pairWindow = 10 * time.Minute
const tokenTTL = 90 * 24 * time.Hour

func digest(secret, message string) []byte {
	m := hmac.New(sha256.New, []byte(secret))
	_, _ = m.Write([]byte(message))
	return m.Sum(nil)
}
func pairCode(secret string, at time.Time) string {
	sum := digest(secret, fmt.Sprintf("pair:%d", at.Unix()/int64(pairWindow/time.Second)))
	n := int(sum[0])*65536 + int(sum[1])*256 + int(sum[2])
	return fmt.Sprintf("%06d", n%1000000)
}
func issueToken(secret, id string, issued int64) string {
	sig := base64.RawURLEncoding.EncodeToString(digest(secret, fmt.Sprintf("token:%s:%d", id, issued)))
	return fmt.Sprintf("%s.%d.%s", id, issued, sig)
}
func parseToken(secret, token string) (string, error) {
	fields := strings.Split(token, ".")
	if len(fields) != 3 || fields[0] == "" {
		return "", errors.New("malformed token")
	}
	issued, err := strconv.ParseInt(fields[1], 10, 64)
	if err != nil || time.Since(time.Unix(issued, 0)) > tokenTTL {
		return "", errors.New("invalid or expired token")
	}
	if !hmac.Equal([]byte(token), []byte(issueToken(secret, fields[0], issued))) {
		return "", errors.New("invalid token")
	}
	return fields[0], nil
}
func loadState(path string) (*State, error) {
	s := &State{Devices: map[string]Device{}}
	b, err := os.ReadFile(path)
	if os.IsNotExist(err) {
		return s, nil
	}
	if err != nil {
		return nil, err
	}
	if err = json.Unmarshal(b, s); err != nil {
		return nil, err
	}
	if s.Devices == nil {
		s.Devices = map[string]Device{}
	}
	return s, nil
}
func saveState(path string, s *State) error {
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		return err
	}
	b, err := json.MarshalIndent(s, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(path, b, 0600)
}
func agentAuthorized(c *Config, r *http.Request) bool {
	key := strings.TrimSpace(strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer "))
	if key == "" {
		key = r.URL.Query().Get("key")
	}
	return hmac.Equal([]byte(key), []byte(c.AgentKey))
}

const (
	pingEvery     = 15 * time.Second
	readIdle      = 45 * time.Second
	writeTimeout  = 10 * time.Second
	attachTimeout = 20 * time.Second
)

// All ownership and session fields are guarded by hub.mu. No independent
// counter exists. Closing sockets is safe under this lock; no network writes
// or waits are performed while holding it.
type session struct {
	id, device    string
	client, agent *ws.Conn
	ready, done   chan struct{}
	ended         bool
}
type hub struct {
	mu       sync.Mutex
	control  *ws.Conn
	current  *session
	presence controlPresence
}

func newHub() *hub { return &hub{} }
func (h *hub) endLocked(s *session, reason string) {
	if s == nil || s.ended {
		return
	}
	s.ended = true
	if h.current == s {
		h.current = nil
	}
	if s.client != nil {
		_ = s.client.Close()
	}
	if s.agent != nil {
		_ = s.agent.Close()
	}
	close(s.done)
	log.Printf("session=%s closed reason=%s", s.id, reason)
}
func (h *hub) end(s *session, reason string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.endLocked(s, reason)
}
func (h *hub) replaceControlRaw(c *ws.Conn) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.control != nil {
		_ = h.control.Close()
		h.endLocked(h.current, "control replaced")
	}
	h.control = c
}
func (h *hub) clearControlRaw(c *ws.Conn) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.control == c {
		h.control = nil
		h.endLocked(h.current, "control lost")
	}
	_ = c.Close()
}
func (h *hub) reserve(device string, c *ws.Conn) (*session, *ws.Conn, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.control == nil || h.control.Closed() {
		return nil, nil, errors.New("agent offline")
	}
	if h.current != nil {
		if h.current.device != device {
			return nil, nil, errors.New("another device is connected")
		}
		h.endLocked(h.current, "same device takeover")
	}
	s := &session{id: randomHex(8), device: device, client: c, ready: make(chan struct{}), done: make(chan struct{})}
	h.current = s
	log.Printf("session=%s waiting", s.id)
	return s, h.control, nil
}
func (h *hub) waiting(id string) *session {
	h.mu.Lock()
	defer h.mu.Unlock()
	s := h.current
	if s == nil || s.id != id || s.agent != nil || s.ended {
		return nil
	}
	return s
}
func (h *hub) attach(s *session, c *ws.Conn) bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.current != s || s.ended || s.agent != nil {
		return false
	}
	s.agent = c
	close(s.ready)
	log.Printf("session=%s active", s.id)
	return true
}
func (h *hub) expireWaiting(s *session) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.current == s && s.agent == nil {
		h.endLocked(s, "attach timeout")
	}
}
func (h *hub) health() map[string]any {
	h.mu.Lock()
	defer h.mu.Unlock()
	state := "idle"
	if h.current != nil {
		state = "waiting"
		if h.current.agent != nil {
			state = "active"
		}
	}
	return map[string]any{"ok": true, "agentOnline": h.control != nil && !h.control.Closed(), "clientOnline": state == "active", "clientState": state}
}
func upgrade(w http.ResponseWriter, r *http.Request) (*ws.Conn, error) {
	c, err := ws.Upgrade(w, r)
	if err != nil {
		return nil, err
	}
	if err = c.EnableRelayLiveness(readIdle, writeTimeout); err != nil {
		c.Close()
		return nil, err
	}
	return c, nil
}
func heartbeat(c *ws.Conn, done <-chan struct{}) {
	t := time.NewTicker(pingEvery)
	defer t.Stop()
	for {
		select {
		case <-done:
			return
		case <-t.C:
			if err := c.WriteMessage(ws.OpPing, nil); err != nil {
				c.Close()
				return
			}
		}
	}
}
func pump(src, dst *ws.Conn) error {
	for {
		op, b, err := src.ReadMessage()
		if err != nil {
			return err
		}
		if err = dst.WriteMessage(op, b); err != nil {
			return err
		}
	}
}
func newHandler(cfg *Config, h *hub) http.Handler {
	mux := http.NewServeMux()
	var stateMu sync.Mutex
	limiter := newPairLimiter()
	limited := func(next http.HandlerFunc) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			if ok, retry := limiter.allow(requestIP(r), time.Now()); !ok {
				w.Header().Set("Retry-After", strconv.Itoa(retry))
				http.Error(w, "rate limit exceeded", http.StatusTooManyRequests)
				return
			}
			next(w, r)
		}
	}
	mux.HandleFunc("/remote/agent/paircode", limited(agentPairCodeHandler(cfg)))
	mux.HandleFunc("/remote/agent", func(w http.ResponseWriter, r *http.Request) {
		if !agentAuthorized(cfg, r) {
			http.Error(w, "unauthorized", 401)
			return
		}
		c, err := upgrade(w, r)
		if err != nil {
			return
		}
		h.replaceControl(c)
		done := make(chan struct{})
		defer close(done)
		defer h.clearControl(c)
		go heartbeat(c, done)
		log.Print("agent control connected")
		for {
			op, payload, err := c.ReadMessage()
			if err != nil {
				log.Print("agent control read ended")
				return
			}
			if op == ws.OpText && isControlPresence(payload) {
				h.observeControlPresence(c, time.Now())
			}
		}
	})
	mux.HandleFunc("/remote/client", func(w http.ResponseWriter, r *http.Request) {
		device, err := parseToken(cfg.Secret, clientRequestToken(r))
		if err != nil {
			http.Error(w, "unauthorized", 401)
			return
		}
		// Early rejection is only an optimization; reserve rechecks under lock.
		h.mu.Lock()
		offline := h.control == nil || h.control.Closed()
		busy := h.current != nil && h.current.device != device
		h.mu.Unlock()
		if offline {
			http.Error(w, "agent offline", 503)
			return
		}
		if busy {
			http.Error(w, "device busy", 409)
			return
		}
		c, err := upgrade(w, r)
		if err != nil {
			return
		}
		s, control, err := h.reserve(device, c)
		if err != nil {
			c.Close()
			return
		}
		command, _ := json.Marshal(map[string]string{"ctl": "open", "sid": s.id})
		if err = control.WriteMessage(ws.OpText, command); err != nil {
			h.end(s, "control write failed")
			h.clearControl(control)
			return
		}
		t := time.NewTimer(attachTimeout)
		defer t.Stop()
		select {
		case <-s.ready:
		case <-s.done:
		case <-t.C:
			h.expireWaiting(s)
		}
	})
	mux.HandleFunc("/remote/agent/session", func(w http.ResponseWriter, r *http.Request) {
		if !agentAuthorized(cfg, r) {
			http.Error(w, "unauthorized", 401)
			return
		}
		s := h.waiting(r.URL.Query().Get("sid"))
		if s == nil {
			http.Error(w, "unknown or expired session", 404)
			return
		}
		c, err := upgrade(w, r)
		if err != nil {
			return
		}
		if !h.attach(s, c) {
			c.Close()
			return
		}
		defer h.end(s, "session handler exit")
		go heartbeat(c, s.done)
		go heartbeat(s.client, s.done)
		done := make(chan struct{}, 2)
		go func() { _ = pump(s.client, c); h.end(s, "client direction ended"); done <- struct{}{} }()
		go func() { _ = pump(c, s.client); h.end(s, "agent direction ended"); done <- struct{}{} }()
		<-done
		<-done
	})
	mux.HandleFunc("/remote/pair", limited(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			http.Error(w, "method not allowed", 405)
			return
		}
		var body struct {
			Code  string `json:"code"`
			Label string `json:"label"`
		}
		if json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&body) != nil {
			http.Error(w, "bad request", 400)
			return
		}
		now := time.Now()
		if body.Code != pairCode(cfg.Secret, now) && body.Code != pairCode(cfg.Secret, now.Add(-pairWindow)) {
			http.Error(w, "invalid or expired code", 401)
			return
		}
		stateMu.Lock()
		defer stateMu.Unlock()
		state, err := loadState(cfg.StateFile)
		if err != nil {
			http.Error(w, "state error", 500)
			return
		}
		id := randomHex(8)
		if body.Label == "" {
			body.Label = "device"
		}
		state.Devices[id] = Device{Label: body.Label, IssuedAt: now.Unix()}
		if saveState(cfg.StateFile, state) != nil {
			http.Error(w, "state error", 500)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]string{"token": issueToken(cfg.Secret, id, now.Unix()), "deviceId": id})
	}))
	mux.HandleFunc("/remote/health", func(w http.ResponseWriter, r *http.Request) {
		// 桌面端 WebView 会直接 fetch 这个接口，需要 CORS；响应不含任何凭据。
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Methods", "GET, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
		w.Header().Set("Cache-Control", "no-store")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(h.health())
	})
	return mux
}
func serve(cfg *Config) error {
	p, err := openPresence(cfg.StateFile + ".presence.json")
	if err != nil {
		return fmt.Errorf("open presence: %w", err)
	}
	h := newHub()
	h.presence.store = p
	log.Printf("relay listening on %s", cfg.Listen)
	return (&http.Server{Addr: cfg.Listen, Handler: newHandler(cfg, h), ReadHeaderTimeout: 10 * time.Second}).ListenAndServe()
}
func main() {
	fs := flag.NewFlagSet("fjk-remote", flag.ExitOnError)
	path := fs.String("config", "config.json", "config file path")
	_ = fs.Parse(os.Args[1:])
	cmd := "serve"
	if fs.NArg() > 0 {
		cmd = fs.Arg(0)
	}
	cfg, err := loadConfig(*path)
	if err != nil {
		log.Fatalf("load config: %v", err)
	}
	switch cmd {
	case "serve":
		if err = serve(cfg); err != nil {
			log.Fatal(err)
		}
	case "pair":
		now := time.Now()
		fmt.Printf("配对码: %s（约 %d 分钟内有效）\n", pairCode(cfg.Secret, now), (int64(pairWindow/time.Second)-now.Unix()%int64(pairWindow/time.Second))/60+1)
	case "token":
		s, e := loadState(cfg.StateFile)
		if e != nil {
			log.Fatal(e)
		}
		id := randomHex(8)
		now := time.Now().Unix()
		s.Devices[id] = Device{Label: "cli", IssuedAt: now}
		if e = saveState(cfg.StateFile, s); e != nil {
			log.Fatal(e)
		}
		fmt.Println(issueToken(cfg.Secret, id, now))
	case "devices":
		s, e := loadState(cfg.StateFile)
		if e != nil {
			log.Fatal(e)
		}
		for id, d := range s.Devices {
			fmt.Printf("%s  %-12s  %s\n", id, d.Label, time.Unix(d.IssuedAt, 0).Format(time.RFC3339))
		}
	default:
		fmt.Fprintln(os.Stderr, "unknown command (serve|pair|token|devices)")
		os.Exit(2)
	}
}
