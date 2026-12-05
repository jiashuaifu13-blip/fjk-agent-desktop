// fjk-remote agent：跑在 PC 上的出站连接器。
//
//   - 维持一条到中继的控制连接（/remote/agent），带心跳
//   - 中继说「有个手机要连」时，为它新开一条中继会话连接（/remote/agent/session）
//     并同时连上本机 Gateway，然后把两边消息原样对拷
//
// 每个手机会话都新建一条到 Gateway 的连接：Gateway 一建立连接就发 connect.challenge，
// 共用连接会让后连上的手机永远等不到挑战。
package main

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"flag"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"fjk-remote/internal/ws"
)

type Config struct {
	RelayURL string `json:"relayURL"`
	AgentKey string `json:"agentKey"`
	Target   string `json:"target"`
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

	if cfg.RelayURL == "" {
		return nil, fmt.Errorf("config needs relayURL")
	}
	if cfg.AgentKey == "" {
		return nil, fmt.Errorf("config needs agentKey")
	}
	if cfg.Target == "" {
		cfg.Target = "ws://127.0.0.1:18789"
	}

	return &cfg, nil
}

func defaultConfigPath() string {
	appdata := os.Getenv("APPDATA")
	if appdata == "" {
		return "fjk-remote-agent.json"
	}
	return filepath.Join(appdata, "com.fjk.agent", "remote-agent.json")
}

func authHeader(cfg *Config) http.Header {
	header := http.Header{}
	header.Set("Authorization", "Bearer "+cfg.AgentKey)
	return header
}

// bridge 双向对拷，任意一侧断开就两边都关。
func bridge(a, b *ws.Conn) {
	var once sync.Once

	closeBoth := func() {
		once.Do(func() {
			a.Close()
			b.Close()
		})
	}

	done := make(chan struct{}, 2)

	pump := func(src, dst *ws.Conn) {
		defer func() {
			closeBoth()
			done <- struct{}{}
		}()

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

	go pump(a, b)
	go pump(b, a)

	<-done
	<-done
}

// runSession 处理一个手机会话：连中继的会话端点 + 连本机 Gateway，然后桥接。
func runSession(cfg *Config, sid string) {
	sessionURL := sessionEndpoint(cfg.RelayURL, sid)

	relay, err := ws.Dial(sessionURL, authHeader(cfg), 15*time.Second)
	if err != nil {
		log.Printf("session %s: dial relay: %v", sid, err)
		return
	}

	gateway, err := ws.Dial(cfg.Target, nil, 10*time.Second)
	if err != nil {
		log.Printf("session %s: dial gateway: %v", sid, err)
		relay.Close()
		return
	}

	log.Printf("session %s: bridged", sid)

	bridge(relay, gateway)

	log.Printf("session %s: closed", sid)
}

// sessionEndpoint 把控制端点地址推导成会话端点地址。
// relayURL 一般是 ws://host/remote/agent，会话端点是 ws://host/remote/agent/session。
func sessionEndpoint(relayURL, sid string) string {
	base := strings.TrimSuffix(relayURL, "/")
	if strings.HasSuffix(base, "/agent") {
		base += "/session"
	}
	return appendQuery(base, "sid", sid)
}

func appendQuery(rawURL, key, value string) string {
	separator := "?"
	if strings.Contains(rawURL, "?") {
		separator = "&"
	}
	return rawURL + separator + key + "=" + value
}

// keepalive 定时给控制连接发 ping。
func keepalive(conn *ws.Conn, stop <-chan struct{}) {
	ticker := time.NewTicker(20 * time.Second)
	defer ticker.Stop()

	for {
		select {
		case <-stop:
			return
		case <-ticker.C:
			if err := conn.WriteMessage(ws.OpPing, nil); err != nil {
				conn.Close()
				return
			}
			if err := sendControlPresence(conn); err != nil {
				conn.Close()
				return
			}
		}
	}
}

// runOnce 维持一次控制连接；期间中继发来的 open 指令会派生出会话。
func runOnce(cfg *Config) error {
	control, err := ws.Dial(cfg.RelayURL, authHeader(cfg), 15*time.Second)
	if err != nil {
		return fmt.Errorf("dial relay: %w", err)
	}
	defer control.Close()

	if err := sendControlPresence(control); err != nil {
		return fmt.Errorf("send control presence: %w", err)
	}

	log.Printf("control connected: relay=%s gateway=%s", cfg.RelayURL, cfg.Target)

	stop := make(chan struct{})
	defer close(stop)

	go keepalive(control, stop)

	for {
		opcode, payload, err := control.ReadMessage()
		if err != nil {
			return err
		}

		if opcode != ws.OpText {
			continue
		}

		var message struct {
			Ctl string `json:"ctl"`
			Sid string `json:"sid"`
		}

		if err := json.Unmarshal(payload, &message); err != nil {
			continue
		}

		if message.Ctl == "open" && message.Sid != "" {
			go runSession(cfg, message.Sid)
		}
	}
}

func main() {
	configPath := flag.String("config", defaultConfigPath(), "config file path")
	once := flag.Bool("once", false, "single connection attempt (no retry)")
	genKey := flag.Bool("gen-key", false, "print a random agent key and exit")
	flag.Parse()

	if *genKey {
		buf := make([]byte, 24)
		if _, err := rand.Read(buf); err != nil {
			log.Fatalf("rand: %v", err)
		}
		fmt.Println(hex.EncodeToString(buf))
		return
	}

	cfg, err := loadConfig(*configPath)
	if err != nil {
		log.Fatalf("load config: %v", err)
	}

	if *once {
		if err := runOnce(cfg); err != nil {
			log.Fatalf("connect: %v", err)
		}
		return
	}

	signals := make(chan os.Signal, 1)
	signal.Notify(signals, os.Interrupt)

	backoff := time.Second

	for {
		start := time.Now()

		if err := runOnce(cfg); err != nil {
			log.Printf("control connection ended: %v", err)
		}

		if time.Since(start) > time.Minute {
			backoff = time.Second
		}

		select {
		case <-signals:
			log.Printf("interrupted, exiting")
			return
		case <-time.After(backoff):
		}

		backoff *= 2
		if backoff > 30*time.Second {
			backoff = 30 * time.Second
		}
	}
}
