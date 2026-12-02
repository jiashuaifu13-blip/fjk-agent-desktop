// fjk-remote relay：部署在 VPS 上的透明中继。
//
// 职责很窄：
//   1. PC 主动连上来（/remote/agent，长连接 + 心跳）
//   2. 手机连上来（/remote/client，用一次性配对码换到的 deviceToken 鉴权）
//   3. 手机连上时，让 PC 临时为它开一条到 Gateway 的新连接（/remote/agent/session）
//      然后在这两条 WebSocket 之间原样转发消息
//
// 为什么是「每个手机会话一条网关连接」而不是共用一条：
// Gateway 一建立连接就发 connect.challenge，共用连接时这条挑战早就被前一个会话消费掉了，
// 后连上的手机永远等不到挑战。每会话新开连接最干净，代价只是多一次本地 WS 握手。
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

type Device struct {
	Label    string `json:"label"`
	IssuedAt int64  `json:"issuedAt"`
}

type State struct {
	Devices map[string]Device `json:"devices"`
}

func loadConfig(path string) (*Config, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}

	var cfg Config
	if err := json.Unmarshal(raw, &cfg); err != nil {
		return nil, err
	}

	if cfg.Listen == "" {
		cfg.Listen = "127.0.0.1:18791"
	}
	if cfg.AgentKey == "" || cfg.Secret == "" {
		return nil, errors.New("config needs agentKey and secret")
	}
	if cfg.StateFile == "" {
		cfg.StateFile = filepath.Join(filepath.Dir(path), "state.json")
	}

	return &cfg, nil
}

func randomHex(n int) string {
	buf := make([]byte, n)
	if _, err := rand.Read(buf); err != nil {
		panic(err)
	}
	return hex.EncodeToString(buf)
}

// ---------- 配对码与设备令牌 ----------

const pairWindow = 10 * time.Minute

func pairCode(secret string, at time.Time) string {
	window := at.Unix() / int64(pairWindow.Seconds())
	mac := hmac.New(sha256.New, []byte(secret))
	fmt.Fprintf(mac, "pair:%d", window)
	sum := mac.Sum(nil)
	value := int64(sum[0])<<16 | int64(sum[1])<<8 | int64(sum[2])
	return fmt.Sprintf("%06d", value%1000000)
}

// issueToken 生成自描述设备令牌：deviceID.issuedAt.signature
// 把签发时间写进令牌，校验时直接重算签名即可，不必枚举时间窗口。
func issueToken(secret, deviceID string, issuedAt int64) string {
	mac := hmac.New(sha256.New, []byte(secret))
	fmt.Fprintf(mac, "token:%s:%d", deviceID, issuedAt)
	signature := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
	return fmt.Sprintf("%s.%d.%s", deviceID, issuedAt, signature)
}

const tokenTTL = 90 * 24 * time.Hour

func parseToken(secret, token string) (string, error) {
	parts := strings.Split(token, ".")
	if len(parts) != 3 {
		return "", errors.New("malformed token")
	}

	deviceID := parts[0]

	issuedAt, err := strconv.ParseInt(parts[1], 10, 64)
	if err != nil {
		return "", errors.New("malformed token")
	}

	if time.Since(time.Unix(issuedAt, 0)) > tokenTTL {
		return "", errors.New("token expired")
	}

	expected := issueToken(secret, deviceID, issuedAt)
	if !hmac.Equal([]byte(expected), []byte(token)) {
		return "", errors.New("invalid token")
	}

	return deviceID, nil
}

func loadState(path string) (*State, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		if os.IsNotExist(err) {
			return &State{Devices: map[string]Device{}}, nil
		}
		return nil, err
	}

	var state State
	if err := json.Unmarshal(raw, &state); err != nil {
		return nil, err
	}
	if state.Devices == nil {
		state.Devices = map[string]Device{}
	}

	return &state, nil
}

func saveState(path string, state *State) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return err
	}

	raw, err := json.MarshalIndent(state, "", "  ")
	if err != nil {
		return err
	}

	return os.WriteFile(path, raw, 0o600)
}

// ---------- 中继核心 ----------

type pending struct {
	conn     *ws.Conn
	attached chan struct{}
}

type hub struct {
	mu sync.Mutex

	control *ws.Conn            // PC 的控制连接（心跳 + 会话请求）
	waiting map[string]*pending // 等 PC 建会话的手机连接，key 是 sid
	active  int                 // 正在进行的会话数（不能用粘性 bool，否则第一次之后全被拒）
}

func newHub() *hub {
	return &hub{waiting: map[string]*pending{}}
}

func (h *hub) setControl(conn *ws.Conn) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.control = conn
}

func (h *hub) clearControl(conn *ws.Conn) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.control == conn {
		h.control = nil
	}
}

func (h *hub) controlConn() *ws.Conn {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.control
}

func (h *hub) takeWaiting(sid string) *pending {
	h.mu.Lock()
	defer h.mu.Unlock()

	item := h.waiting[sid]
	delete(h.waiting, sid)
	return item
}

func (h *hub) dropWaiting(sid string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	delete(h.waiting, sid)
}

// pump 把 src 的消息原样写到 dst，直到任意一侧出错。
func pump(src, dst *ws.Conn) {
	for {
		opcode, payload, err := src.ReadMessage()
		if err != nil {
			return
		}

		if err := dst.WriteMessage(opcode, payload); err != nil {
			return
		}
	}
}

type auth struct {
	cfg *Config
}

func (a *auth) isAgent(request *http.Request) bool {
	key := strings.TrimSpace(strings.TrimPrefix(request.Header.Get("Authorization"), "Bearer "))
	if key == "" {
		key = request.URL.Query().Get("key")
	}
	return hmac.Equal([]byte(key), []byte(a.cfg.AgentKey))
}

func (a *auth) device(request *http.Request) (string, bool) {
	deviceID, err := parseToken(a.cfg.Secret, request.URL.Query().Get("token"))
	return deviceID, err == nil
}

func serve(cfg *Config) error {
	h := newHub()
	gate := &auth{cfg: cfg}

	mux := http.NewServeMux()

	// PC 的控制连接：只用来接收「开一个会话」的指令
	mux.HandleFunc("/remote/agent", func(w http.ResponseWriter, r *http.Request) {
		if !gate.isAgent(r) {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}

		conn, err := ws.Upgrade(w, r)
		if err != nil {
			return
		}

		log.Printf("agent control connected from %s", r.RemoteAddr)

		if previous := h.controlConn(); previous != nil {
			previous.Close()
		}

		h.setControl(conn)

		defer func() {
			h.clearControl(conn)
			conn.Close()
			log.Printf("agent control disconnected")
		}()

		for {
			if _, _, err := conn.ReadMessage(); err != nil {
				return
			}
		}
	})

	// PC 为某个手机会话新开的连接
	mux.HandleFunc("/remote/agent/session", func(w http.ResponseWriter, r *http.Request) {
		if !gate.isAgent(r) {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}

		sid := r.URL.Query().Get("sid")

		item := h.takeWaiting(sid)
		if item == nil {
			http.Error(w, "unknown or expired session", http.StatusNotFound)
			return
		}

		conn, err := ws.Upgrade(w, r)
		if err != nil {
			item.conn.Close()
			return
		}

		// 通知等待中的手机 handler：会话已接管这条连接，你可以退场了
		close(item.attached)

		h.mu.Lock()
		h.active++
		h.mu.Unlock()

		defer func() {
			h.mu.Lock()
			h.active--
			h.mu.Unlock()
		}()

		client := item.conn

		log.Printf("agent session %s attached", sid)

		var once sync.Once
		closeBoth := func() {
			once.Do(func() {
				conn.Close()
				client.Close()
			})
		}

		done := make(chan struct{}, 2)

		go func() { pump(client, conn); closeBoth(); done <- struct{}{} }()
		go func() { pump(conn, client); closeBoth(); done <- struct{}{} }()

		<-done
		<-done

		log.Printf("agent session %s closed", sid)
	})

	// 手机连接
	mux.HandleFunc("/remote/client", func(w http.ResponseWriter, r *http.Request) {
		if _, ok := gate.device(r); !ok {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}

		control := h.controlConn()
		if control == nil {
			http.Error(w, "agent offline", http.StatusServiceUnavailable)
			return
		}

		conn, err := ws.Upgrade(w, r)
		if err != nil {
			return
		}

		sid := randomHex(8)
		item := &pending{conn: conn, attached: make(chan struct{})}

		h.mu.Lock()
		if h.active > 0 || len(h.waiting) > 0 {
			h.mu.Unlock()
			conn.Close()
			return
		}
		h.waiting[sid] = item
		h.mu.Unlock()

		log.Printf("client attached, asking agent for session %s", sid)

		request, _ := json.Marshal(map[string]string{"ctl": "open", "sid": sid})

		release := func() {
			h.dropWaiting(sid)
		}

		if err := control.WriteMessage(ws.OpText, request); err != nil {
			release()
			conn.Close()
			return
		}

		// 等待 PC 建好会话：成功后由 session handler 接管这条连接（这里不能读也不能关），
		// 超时则关掉手机连接，让它自己重试。
		select {
		case <-item.attached:
			return

		case <-time.After(20 * time.Second):
			release()
			conn.Close()
			log.Printf("session %s attach timeout", sid)
		}
	})

	mux.HandleFunc("/remote/pair", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Code  string `json:"code"`
			Label string `json:"label"`
		}

		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			http.Error(w, "bad request", http.StatusBadRequest)
			return
		}

		now := time.Now()

		if body.Code != pairCode(cfg.Secret, now) && body.Code != pairCode(cfg.Secret, now.Add(-pairWindow)) {
			http.Error(w, "invalid or expired code", http.StatusUnauthorized)
			return
		}

		state, err := loadState(cfg.StateFile)
		if err != nil {
			http.Error(w, "state error", http.StatusInternalServerError)
			return
		}

		deviceID := randomHex(8)
		label := body.Label
		if label == "" {
			label = "device"
		}

		state.Devices[deviceID] = Device{Label: label, IssuedAt: now.Unix()}

		if err := saveState(cfg.StateFile, state); err != nil {
			http.Error(w, "state error", http.StatusInternalServerError)
			return
		}

		log.Printf("paired device %s (%s)", deviceID, label)

		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]string{
			"token":    issueToken(cfg.Secret, deviceID, now.Unix()),
			"deviceId": deviceID,
		})
	})

	mux.HandleFunc("/remote/health", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"ok":           true,
			"agentOnline":  h.controlConn() != nil,
			"clientOnline": h.active > 0,
		})
	})

	log.Printf("relay listening on %s", cfg.Listen)

	server := &http.Server{
		Addr:              cfg.Listen,
		Handler:           mux,
		ReadHeaderTimeout: 10 * time.Second,
	}

	return server.ListenAndServe()
}

func main() {
	configPath := "config.json"
	args := os.Args[1:]

	flags := flag.NewFlagSet("fjk-remote", flag.ExitOnError)
	flags.StringVar(&configPath, "config", configPath, "config file path")
	_ = flags.Parse(args)

	command := "serve"
	if flags.NArg() > 0 {
		command = flags.Arg(0)
	}

	cfg, err := loadConfig(configPath)
	if err != nil {
		log.Fatalf("load config: %v", err)
	}

	switch command {
	case "serve":
		if err := serve(cfg); err != nil {
			log.Fatalf("serve: %v", err)
		}

	case "pair":
		now := time.Now()
		secondsLeft := int64(pairWindow.Seconds()) - now.Unix()%int64(pairWindow.Seconds())
		fmt.Printf("配对码: %s（约 %d 分钟内有效）\n", pairCode(cfg.Secret, now), secondsLeft/60+1)

	case "token":
		state, err := loadState(cfg.StateFile)
		if err != nil {
			log.Fatalf("state: %v", err)
		}

		deviceID := randomHex(8)
		state.Devices[deviceID] = Device{Label: "cli", IssuedAt: time.Now().Unix()}

		if err := saveState(cfg.StateFile, state); err != nil {
			log.Fatalf("state: %v", err)
		}

		fmt.Println(issueToken(cfg.Secret, deviceID, time.Now().Unix()))

	case "devices":
		state, err := loadState(cfg.StateFile)
		if err != nil {
			log.Fatalf("state: %v", err)
		}

		for id, device := range state.Devices {
			fmt.Printf("%s  %-12s  %s\n", id, device.Label, time.Unix(device.IssuedAt, 0).Format(time.RFC3339))
		}

	default:
		fmt.Fprintf(os.Stderr, "unknown command %q (serve|pair|token|devices)\n", command)
		os.Exit(2)
	}
}
